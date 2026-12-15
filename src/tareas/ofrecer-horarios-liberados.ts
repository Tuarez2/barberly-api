// Lista de espera: aviso periodico de horarios liberados (NOT-04, D-21, D-22, D-52, RN-NOT-A).
// Funcion pura: se prueba sin arrancar pg-boss. Toma las inscripciones vigentes, ignora clientes
// que ya tienen cita activa ese dia en esa barberia, agrupa por (barberia, servicio, barbero, fecha)
// y consulta la disponibilidad real. Si el recurso dejo de estar vigente (NO_ENCONTRADO,
// RECURSO_INACTIVO o SERVICIO_NO_OFRECIDO), descarta el grupo sin avisar ni registrar error.
// Si hay al menos un horario libre, borra atomicamente cada inscripcion antes de enviar el push.
import { DateTime } from 'luxon';

import { funcionalidadDisponible } from '../compartido/plan';
import { baseDatos } from '../compartido/base-datos';
import type { AvisoPush } from '../compartido/envio-notificaciones';
import { ErrorNegocio } from '../compartido/errores';
import { registro } from '../compartido/registro';
import { ahora } from '../compartido/reloj';
import { diaLocalTexto, enviarAvisoAUsuario, hoyLocalDe } from '../modulos/notificaciones/servicio';
import { disponibilidad } from '../modulos/reservas/servicio';

const ERRORES_RECURSO_NO_VIGENTE = new Set([
  'NO_ENCONTRADO',
  'RECURSO_INACTIVO',
  'SERVICIO_NO_OFRECIDO',
]);

export interface ResultadoHorariosLiberados {
  avisados: number;
  descartados: number;
}

export async function ofrecerHorariosLiberados(): Promise<ResultadoHorariosLiberados> {
  const instante = ahora();
  // Margen de 1 dia hacia atras en UTC para cubrir cualquier zona horaria antes del filtro exacto.
  const pisoUtc = DateTime.fromJSDate(instante, { zone: 'UTC' }).minus({ days: 1 }).toISODate()!;

  const filas = await baseDatos.listaEspera.findMany({
    where: { fecha: { gte: pisoUtc } },
    orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      barberiaId: true,
      clienteId: true,
      servicioId: true,
      perfilBarberoId: true,
      fecha: true,
      barberia: { select: { nombre: true, zonaHoraria: true } },
      servicio: { select: { nombre: true } },
    },
  });

  const permitidas = new Set<string>();
  for (const id of new Set(filas.map((fila) => fila.barberiaId))) {
    if (await funcionalidadDisponible(id, 'LISTA_ESPERA')) permitidas.add(id);
  }
  const vigentes = filas.filter(
    (fila) =>
      permitidas.has(fila.barberiaId) &&
      fila.fecha >= hoyLocalDe(instante, fila.barberia.zonaHoraria),
  );
  if (vigentes.length === 0) return { avisados: 0, descartados: 0 };

  // Clientes que ya tienen una cita activa (PENDIENTE vigente o CONFIRMADA) ese dia en esa barberia.
  const clienteIds = [...new Set(vigentes.map((fila) => fila.clienteId))];
  const barberiaIds = [...new Set(vigentes.map((fila) => fila.barberiaId))];
  const zonas = new Map(vigentes.map((fila) => [fila.barberiaId, fila.barberia.zonaHoraria]));
  let minInicio = Infinity;
  let maxFin = -Infinity;
  for (const fila of vigentes) {
    const inicioDia = DateTime.fromISO(fila.fecha, { zone: fila.barberia.zonaHoraria }).startOf(
      'day',
    );
    if (!inicioDia.isValid) continue;
    minInicio = Math.min(minInicio, inicioDia.toMillis());
    maxFin = Math.max(maxFin, inicioDia.plus({ days: 1 }).startOf('day').toMillis());
  }

  const citasActivas =
    Number.isFinite(minInicio) && Number.isFinite(maxFin)
      ? await baseDatos.cita.findMany({
          where: {
            barberiaId: { in: barberiaIds },
            clienteId: { in: clienteIds },
            iniciaEn: { gte: new Date(minInicio), lt: new Date(maxFin) },
            OR: [
              { estado: 'CONFIRMADA' },
              {
                estado: 'PENDIENTE',
                OR: [{ anticipoVenceEn: null }, { anticipoVenceEn: { gt: instante } }],
              },
            ],
          },
          select: { barberiaId: true, clienteId: true, iniciaEn: true },
        })
      : [];

  const conCitaEseDia = new Set<string>();
  for (const cita of citasActivas) {
    if (cita.clienteId === null) continue;
    const zona = zonas.get(cita.barberiaId);
    if (!zona) continue;
    const fechaCita = DateTime.fromJSDate(cita.iniciaEn, { zone: zona }).toISODate() ?? '';
    conCitaEseDia.add(`${cita.barberiaId}|${cita.clienteId}|${fechaCita}`);
  }

  const elegibles = vigentes.filter(
    (fila) => !conCitaEseDia.has(`${fila.barberiaId}|${fila.clienteId}|${fila.fecha}`),
  );
  if (elegibles.length === 0) return { avisados: 0, descartados: 0 };

  // Agrupa por (barberiaId, servicioId, perfilBarberoId ?? null, fecha) para calcular una sola vez.
  type FilaElegible = (typeof elegibles)[number];
  const grupos = new Map<
    string,
    {
      barberiaId: string;
      servicioId: string;
      perfilBarberoId: string | null;
      fecha: string;
      filas: FilaElegible[];
    }
  >();
  for (const fila of elegibles) {
    const clave = `${fila.barberiaId}|${fila.servicioId}|${fila.perfilBarberoId ?? ''}|${fila.fecha}`;
    const grupo = grupos.get(clave);
    if (grupo) grupo.filas.push(fila);
    else {
      grupos.set(clave, {
        barberiaId: fila.barberiaId,
        servicioId: fila.servicioId,
        perfilBarberoId: fila.perfilBarberoId,
        fecha: fila.fecha,
        filas: [fila],
      });
    }
  }

  let avisados = 0;
  let descartados = 0;

  for (const grupo of grupos.values()) {
    let horariosLibres: number;
    try {
      const resultado = await disponibilidad(grupo.barberiaId, {
        servicioId: grupo.servicioId,
        ...(grupo.perfilBarberoId ? { barberoId: grupo.perfilBarberoId } : {}),
        fecha: grupo.fecha,
      });
      horariosLibres = resultado.horarios.length;
    } catch (error) {
      // O4 (D-83): en pausa temporal no ofrece reservar ni borra las inscripciones del cliente.
      if (error instanceof ErrorNegocio && error.codigo === 'BARBERIA_PAUSADA') {
        continue;
      }
      // D-52: recurso no vigente (barberia no publicada/inactiva, servicio o barbero inactivo o sin
      // ese servicio): borra las inscripciones del grupo sin avisar ni registrar error.
      if (error instanceof ErrorNegocio && ERRORES_RECURSO_NO_VIGENTE.has(error.codigo)) {
        const { count } = await baseDatos.listaEspera.deleteMany({
          where: { id: { in: grupo.filas.map((fila) => fila.id) } },
        });
        descartados += count;
        continue;
      }
      registro.error(
        {
          barberiaId: grupo.barberiaId,
          servicioId: grupo.servicioId,
          fecha: grupo.fecha,
          error: error instanceof Error ? error.message : 'desconocido',
        },
        'Error al evaluar disponibilidad para lista de espera',
      );
      continue;
    }

    if (horariosLibres === 0 || !(await funcionalidadDisponible(grupo.barberiaId, 'LISTA_ESPERA')))
      continue;

    for (const fila of grupo.filas) {
      try {
        // Borrado atomico antes de enviar: envia solo si count === 1 (evita duplicados).
        const { count } = await baseDatos.listaEspera.deleteMany({ where: { id: fila.id } });
        if (count !== 1) continue;

        const aviso: AvisoPush = {
          titulo: 'Se liberó un horario',
          cuerpo: `Hay espacio para ${fila.servicio.nombre} en ${fila.barberia.nombre}, ${diaLocalTexto(fila.fecha, fila.barberia.zonaHoraria)}`,
          datos: {
            tipo: 'HORARIO_LIBERADO',
            barberiaId: fila.barberiaId,
            servicioId: fila.servicioId,
            fecha: fila.fecha,
            ...(fila.perfilBarberoId ? { barberoId: fila.perfilBarberoId } : {}),
          },
        };
        await enviarAvisoAUsuario(fila.clienteId, aviso);
        avisados += 1;
      } catch (error) {
        // RN-NOT-A: un fallo de Expo se registra y no frena los demas avisos.
        registro.error(
          {
            tipo: 'HORARIO_LIBERADO',
            barberiaId: fila.barberiaId,
            fecha: fila.fecha,
            error: error instanceof Error ? error.message : 'desconocido',
          },
          'No se pudo enviar el aviso de horario liberado',
        );
      }
    }
  }

  return { avisados, descartados };
}
