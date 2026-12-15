// Trabajo periodico: "Ya te toca cortarte" (E4D.B, T10.7, D-68, D-69, D-70, NOT-07, RN-NOT-D).
// Corre cada hora en punto UTC via pg-boss; funcion pura probada con fijarAhora() sin arrancar pg-boss.
// Solo envia a clientes activos con preferencia volver = true, sin cita futura activa en esa barberia,
// cuando diasSinVenir >= intervalo habitual y en horario local 9 <= hora < 20 de la barberia.
// Reclamo atomico previo en `recordatorios_volver` para evitar duplicados en el mismo ciclo.
import { baseDatos } from '../compartido/base-datos';
import { esDuplicado } from '../compartido/errores-base-datos';
import { filtroBarberiaAceptaReservas } from '../compartido/publicacion';
import { registro } from '../compartido/registro';
import { ahora } from '../compartido/reloj';
import {
  calcularIntervaloDias,
  diasSinVenir,
  enHorarioAvisoVolver,
  MAX_CITAS_INTERVALO,
} from '../compartido/retencion';
import { enviarAvisoAUsuario } from '../modulos/notificaciones/servicio';

export interface ResultadoRecordarVolver {
  enviadas: number;
}

// Reclamo atomico por (usuarioId, barberiaId, ultimaCitaId):
// - Si ya existe fila con otra ultimaCitaId (nuevo ciclo), updateMany la actualiza y devuelve true.
// - Si no existe fila (primer ciclo), create la inserta y devuelve true.
// - Si ya se envio para esa misma ultimaCitaId o un worker paralelo gano, devuelve false.
async function reclamarCicloVolver(
  usuarioId: string,
  barberiaId: string,
  ultimaCitaId: string,
  instante: Date,
): Promise<boolean> {
  const { count } = await baseDatos.recordatorioVolver.updateMany({
    where: {
      usuarioId,
      barberiaId,
      ultimaCitaId: { not: ultimaCitaId },
    },
    data: {
      ultimaCitaId,
      enviadoEn: instante,
    },
  });
  if (count === 1) return true;

  try {
    await baseDatos.recordatorioVolver.create({
      data: {
        usuarioId,
        barberiaId,
        ultimaCitaId,
        enviadoEn: instante,
      },
    });
    return true;
  } catch (error) {
    if (esDuplicado(error)) return false;
    throw error;
  }
}

export async function recordarVolver(): Promise<ResultadoRecordarVolver> {
  const instante = ahora();

  const barberias = await baseDatos.barberia.findMany({
    where: filtroBarberiaAceptaReservas(instante),
    select: { id: true, nombre: true, zonaHoraria: true },
    orderBy: { id: 'asc' },
  });
  const enVentana = barberias.filter((barberia) =>
    enHorarioAvisoVolver(instante, barberia.zonaHoraria),
  );
  if (enVentana.length === 0) return { enviadas: 0 };

  const barberiasPorId = new Map(enVentana.map((b) => [b.id, b]));
  const idsBarberias = enVentana.map((b) => b.id);

  const [completadas, futurasActivas] = await Promise.all([
    baseDatos.cita.findMany({
      where: {
        barberiaId: { in: idsBarberias },
        estado: 'COMPLETADA',
        clienteId: { not: null },
        cliente: {
          activo: true,
          preferenciaNotificacion: { is: { volver: true } },
        },
      },
      select: {
        id: true,
        barberiaId: true,
        clienteId: true,
        perfilBarberoId: true,
        servicioId: true,
        iniciaEn: true,
      },
      orderBy: [{ iniciaEn: 'desc' }, { id: 'desc' }],
    }),
    baseDatos.cita.findMany({
      where: {
        barberiaId: { in: idsBarberias },
        clienteId: { not: null },
        estado: { in: ['PENDIENTE', 'CONFIRMADA'] },
        NOT: { estado: 'PENDIENTE', anticipoVenceEn: { lte: instante } },
        iniciaEn: { gte: instante },
      },
      select: { clienteId: true, barberiaId: true },
    }),
  ]);

  const conFutura = new Set(futurasActivas.map((fila) => `${fila.clienteId}|${fila.barberiaId}`));

  type CitaCompletada = (typeof completadas)[number];
  const porPar = new Map<string, CitaCompletada[]>();
  for (const cita of completadas) {
    if (!cita.clienteId) continue;
    const clave = `${cita.clienteId}|${cita.barberiaId}`;
    if (conFutura.has(clave)) continue;
    const lista = porPar.get(clave);
    if (!lista) {
      porPar.set(clave, [cita]);
    } else if (lista.length < MAX_CITAS_INTERVALO) {
      lista.push(cita);
    }
  }

  let enviadas = 0;
  for (const citasPar of porPar.values()) {
    const ultima = citasPar[0];
    if (!ultima || !ultima.clienteId) continue;
    const barberia = barberiasPorId.get(ultima.barberiaId);
    if (!barberia) continue;

    const intervalo = calcularIntervaloDias(
      citasPar.map((c) => c.iniciaEn),
      barberia.zonaHoraria,
    );
    const dias = diasSinVenir(ultima.iniciaEn, instante, barberia.zonaHoraria);
    if (dias < intervalo) continue;

    const reclamado = await reclamarCicloVolver(
      ultima.clienteId,
      ultima.barberiaId,
      ultima.id,
      instante,
    );
    if (!reclamado) continue;

    try {
      await enviarAvisoAUsuario(ultima.clienteId, {
        titulo: '¿Ya te toca cortarte?',
        cuerpo: `Hace ${dias} días fue tu último corte en ${barberia.nombre}. Reserva en un toque.`,
        datos: {
          tipo: 'TOCA_VOLVER',
          barberiaId: ultima.barberiaId,
          barberoId: ultima.perfilBarberoId,
          servicioId: ultima.servicioId,
        },
      });
      enviadas += 1;
    } catch (error) {
      registro.error(
        {
          tarea: 'recordar-volver',
          barberiaId: ultima.barberiaId,
          error: error instanceof Error ? error.message : 'desconocido',
        },
        'No se pudo enviar el recordatorio para volver',
      );
    }
  }

  return { enviadas };
}
