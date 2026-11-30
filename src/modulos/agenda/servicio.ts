// Agenda del personal (T4.2, AGE-01 a AGE-03, AGE-11, HU-AGE-01, RN-18, RN-20, D-18, D-41, SEG-05).
// Solo lee. La membresia ACTIVO ya la verifico contextoBarberia (D-18); aqui se resuelve que barbero
// se consulta segun el rol (§2.4) y se arma un dia por fecha local de la barberia.
// RNF-01: barberia y barbero, luego citas y bloqueos del rango (y, con barbero, horarios, bloqueos y
// citas activas para los huecos) en paralelo; el reparto por dia se hace en memoria.
import { DateTime, IANAZone } from 'luxon';

import { baseDatos } from '../../compartido/base-datos';
import type { RolMembresia } from '../../compartido/contrato';
import { MAXIMO_DIAS_AGENDA } from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { ahora } from '../../compartido/reloj';
import type { Prisma } from '../../generado/prisma/client';
import { clienteDeCita, huecosDeBarbero, pendienteDeCierre } from '../reservas/servicio';
import type { Agenda, Bloqueo, CitaAgenda, ConsultaAgenda, DiaAgenda } from './esquemas';

export interface ContextoAgenda {
  usuarioId: string;
  barberiaId: string;
  rol: RolMembresia;
}

const noEncontrado = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso');

// §2.4, D-41: el propietario consulta cualquier barbero de su barberia (o todos, sin barberoId); el
// barbero solo su propia agenda: sin barberoId se toma el suyo y otro (companero, de otra barberia o
// inexistente) responde NO_ENCONTRADO. Devuelve el PerfilBarbero consultado o null (todos).
async function barberoConsultado(
  contexto: ContextoAgenda,
  barberoId: string | undefined,
): Promise<string | null> {
  if (contexto.rol === 'BARBERO') {
    const propio = await baseDatos.perfilBarbero.findFirst({
      where: {
        barberiaId: contexto.barberiaId,
        membresia: { usuarioId: contexto.usuarioId, barberiaId: contexto.barberiaId },
      },
      select: { id: true },
    });
    if (!propio) throw noEncontrado();
    if (barberoId !== undefined && barberoId.toLowerCase() !== propio.id) throw noEncontrado();
    return propio.id;
  }
  if (barberoId === undefined) return null;
  const perfil = await baseDatos.perfilBarbero.findFirst({
    where: { id: barberoId.toLowerCase(), barberiaId: contexto.barberiaId },
    select: { id: true },
  });
  if (!perfil) throw noEncontrado();
  return perfil.id;
}

// Fechas locales AAAA-MM-DD de desde a hasta, inclusive (acotado tambien por MAXIMO_DIAS_AGENDA).
function fechasDelRango(desde: string, hasta: string, zona: string): string[] {
  const fechas: string[] = [];
  for (
    let dia = DateTime.fromISO(desde, { zone: zona });
    dia.isValid && (dia.toISODate() ?? '') <= hasta && fechas.length < MAXIMO_DIAS_AGENDA;
    dia = dia.plus({ days: 1 })
  ) {
    fechas.push(dia.toISODate() ?? '');
  }
  return fechas;
}

// RNF-17: select explicito; del cliente solo nombre y telefono.
const SELECCION_CITA_AGENDA = {
  id: true,
  estado: true,
  iniciaEn: true,
  terminaEn: true,
  nombreCliente: true,
  telefonoCliente: true,
  cliente: { select: { nombre: true, telefono: true } },
  servicio: { select: { id: true, nombre: true } },
  perfilBarbero: { select: { id: true, nombreVisible: true } },
} satisfies Prisma.CitaSelect;

type FilaCitaAgenda = Prisma.CitaGetPayload<{ select: typeof SELECCION_CITA_AGENDA }>;

function aCitaAgenda(fila: FilaCitaAgenda, instante: Date): CitaAgenda {
  return {
    id: fila.id,
    estado: fila.estado,
    iniciaEn: fila.iniciaEn.toISOString(),
    terminaEn: fila.terminaEn.toISOString(),
    pendienteDeCierre: pendienteDeCierre(fila.estado, fila.terminaEn, instante),
    cliente: clienteDeCita(fila),
    servicio: fila.servicio,
    barbero: fila.perfilBarbero,
  };
}

// AGE-01 a AGE-03, HU-AGE-01. Un dia por fecha: citas cuyo iniciaEn local cae ese dia, en todos los
// estados y por iniciaEn ascendente (totalCitas sin CANCELADA); bloqueos que tocan el dia, incluidos
// los de toda la barberia; huecos solo al consultar un barbero (si no, null).
export async function agenda(contexto: ContextoAgenda, consulta: ConsultaAgenda): Promise<Agenda> {
  // La validacion garantiza fecha, o desde y hasta.
  const desde = consulta.fecha ?? consulta.desde ?? '';
  const hasta = consulta.fecha ?? consulta.hasta ?? '';

  const [barberia, perfilId] = await Promise.all([
    baseDatos.barberia.findFirst({
      where: { id: contexto.barberiaId },
      select: { id: true, zonaHoraria: true },
    }),
    barberoConsultado(contexto, consulta.barberoId),
  ]);
  if (!barberia) throw noEncontrado();
  if (!IANAZone.isValidZone(barberia.zonaHoraria)) {
    // Dato interno corrupto: 500 INTERNO, el detalle va al log.
    throw new Error(`Zona horaria no valida en la barberia ${barberia.id}`);
  }
  const zona = barberia.zonaHoraria;
  const fechas = fechasDelRango(desde, hasta, zona);
  const inicio = DateTime.fromISO(desde, { zone: zona }).startOf('day').toJSDate();
  const fin = DateTime.fromISO(hasta, { zone: zona }).plus({ days: 1 }).startOf('day').toJSDate();
  const instante = ahora();

  // Bloqueos del barbero consultado y de toda la barberia; sin barbero, todos los de la barberia.
  const alcanceBloqueos: Prisma.BloqueoWhereInput =
    perfilId === null ? {} : { OR: [{ perfilBarberoId: null }, { perfilBarberoId: perfilId }] };
  const [citas, bloqueos, huecos] = await Promise.all([
    baseDatos.cita.findMany({
      where: {
        barberiaId: barberia.id,
        ...(perfilId === null ? {} : { perfilBarberoId: perfilId }),
        iniciaEn: { gte: inicio, lt: fin },
      },
      orderBy: [{ iniciaEn: 'asc' }, { id: 'asc' }],
      select: SELECCION_CITA_AGENDA,
    }),
    baseDatos.bloqueo.findMany({
      where: {
        barberiaId: barberia.id,
        ...alcanceBloqueos,
        iniciaEn: { lt: fin },
        terminaEn: { gt: inicio },
      },
      orderBy: [{ iniciaEn: 'asc' }, { id: 'asc' }],
      select: { id: true, perfilBarberoId: true, iniciaEn: true, terminaEn: true, motivo: true },
    }),
    perfilId === null
      ? Promise.resolve(null)
      : huecosDeBarbero(barberia, perfilId, fechas, instante),
  ]);

  const dias: DiaAgenda[] = fechas.map((fecha) => {
    const inicioDia = DateTime.fromISO(fecha, { zone: zona }).startOf('day');
    const desdeMs = inicioDia.toMillis();
    const hastaMs = inicioDia.plus({ days: 1 }).startOf('day').toMillis();
    const delDia = citas.filter((cita) => {
      const ms = cita.iniciaEn.getTime();
      return ms >= desdeMs && ms < hastaMs;
    });
    const bloqueosDelDia: Bloqueo[] = bloqueos
      .filter(
        (bloqueo) => bloqueo.iniciaEn.getTime() < hastaMs && bloqueo.terminaEn.getTime() > desdeMs,
      )
      .map((bloqueo) => ({
        id: bloqueo.id,
        barberoId: bloqueo.perfilBarberoId,
        iniciaEn: bloqueo.iniciaEn.toISOString(),
        terminaEn: bloqueo.terminaEn.toISOString(),
        motivo: bloqueo.motivo,
      }));
    return {
      fecha,
      totalCitas: delDia.filter((cita) => cita.estado !== 'CANCELADA').length,
      citas: delDia.map((cita) => aCitaAgenda(cita, instante)),
      bloqueos: bloqueosDelDia,
      huecos: huecos ? (huecos.get(fecha) ?? []) : null,
    };
  });
  return { desde, hasta, dias };
}
