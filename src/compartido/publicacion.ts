import { Prisma } from '../generado/prisma/client';
import { ErrorNegocio } from './errores';
import { ahora } from './reloj';

// D-83 y D-96: la misma regla de visibilidad y disponibilidad en memoria, Prisma y SQL.
type VigenciaReservas = { estado: string; graciaVenceEn: Date };
export interface EstadoReservasBarberia {
  activo: boolean;
  publicada: boolean;
  visibleParaClientes: boolean;
  suscripcion: VigenciaReservas | null;
}

export const SELECCION_VIGENCIA_RESERVAS = { estado: true, graciaVenceEn: true } as const;

function vigenciaPermiteReservas(suscripcion: VigenciaReservas | null, instante: Date) {
  return (
    suscripcion !== null &&
    suscripcion.estado !== 'SUSPENDIDA' &&
    instante < suscripcion.graciaVenceEn
  );
}

export function barberiaAceptaReservas(
  barberia: EstadoReservasBarberia,
  instante = ahora(),
): boolean {
  return (
    barberia.activo &&
    barberia.publicada &&
    barberia.visibleParaClientes &&
    vigenciaPermiteReservas(barberia.suscripcion, instante)
  );
}

export function filtroSuscripcionVigente(instante = ahora()) {
  return {
    is: { estado: { not: 'SUSPENDIDA' }, graciaVenceEn: { gt: instante } },
  } satisfies Prisma.SuscripcionNullableScalarRelationFilter;
}

export function filtroBarberiaAceptaReservas(instante = ahora()): Prisma.BarberiaWhereInput {
  return {
    activo: true,
    publicada: true,
    visibleParaClientes: true,
    suscripcion: filtroSuscripcionVigente(instante),
  };
}

export function sqlSuscripcionPermiteReservas(instanteIso: string) {
  return Prisma.sql`EXISTS (
    SELECT 1 FROM suscripciones su WHERE su."barberiaId" = b."id"
      AND su.estado <> 'SUSPENDIDA' AND su."graciaVenceEn" > ${instanteIso}::timestamptz
  )`;
}

export function sqlBarberiaAceptaReservas(instanteIso: string) {
  return Prisma.sql`b."activo" AND b."publicada" AND b."visibleParaClientes" AND ${sqlSuscripcionPermiteReservas(instanteIso)}`;
}

export function errorBarberiaPausada(
  barberia: { suscripcion: VigenciaReservas | null; fechaRegresoEn: Date | null },
  instante = ahora(),
): ErrorNegocio {
  const fechaRegresoEn = vigenciaPermiteReservas(barberia.suscripcion, instante)
    ? barberia.fechaRegresoEn
    : null;
  return new ErrorNegocio(
    'BARBERIA_PAUSADA',
    409,
    'Esta barbería está cerrada temporalmente y no acepta reservas nuevas',
    { fechaRegresoEn: fechaRegresoEn ? fechaRegresoEn.toISOString() : null },
  );
}

type ClienteLectura = Pick<
  Prisma.TransactionClient,
  'barberia' | 'servicio' | 'horarioAtencion' | 'perfilBarbero'
>;

export const filtroBarberoActivo = (barberiaId: string): Prisma.PerfilBarberoWhereInput => ({
  barberiaId,
  atiende: true,
  membresia: { barberiaId, estado: 'ACTIVO', usuario: { activo: true } },
});

// D-152: la regla de permanencia de D-07 se aplica cuando el estado guardado es publicado.
export async function evaluarPublicacion(cliente: ClienteLectura, barberiaId: string) {
  const barberia = await cliente.barberia.findUnique({
    where: { id: barberiaId },
    select: {
      activo: true,
      publicada: true,
      nombre: true,
      direccion: true,
      telefono: true,
      latitud: true,
      longitud: true,
      archivoPortada: true,
      visibleParaClientes: true,
      fechaRegresoEn: true,
    },
  });
  if (!barberia) return null;

  const [servicioActivo, horarioGeneral, barberos] = await Promise.all([
    cliente.servicio.findFirst({ where: { barberiaId, activo: true }, select: { id: true } }),
    cliente.horarioAtencion.findFirst({
      where: { barberiaId, perfilBarberoId: null },
      select: { id: true },
    }),
    cliente.perfilBarbero.findMany({
      where: filtroBarberoActivo(barberiaId),
      orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
      select: {
        membresiaId: true,
        servicios: {
          where: { barberiaId, servicio: { barberiaId, activo: true } },
          select: { servicioId: true },
          take: 1,
        },
        horariosAtencion: { where: { barberiaId }, select: { id: true }, take: 1 },
      },
    }),
  ]);

  const datos = [barberia.nombre, barberia.direccion, barberia.telefono].every(
    (v) => v.trim() !== '',
  );
  const ubicacion = barberia.latitud !== null && barberia.longitud !== null;
  const horario = horarioGeneral !== null;
  const conServicio = barberos.find((barbero) => barbero.servicios.length > 0);
  const listo = barberos.find(
    (barbero) => barbero.servicios.length > 0 && barbero.horariosAtencion.length > 0,
  );
  const equipo = conServicio !== undefined;
  const horarioBarberos = listo !== undefined;
  const sinHorario = barberos.filter((barbero) => barbero.horariosAtencion.length === 0);
  return {
    barberia,
    datos,
    ubicacion,
    servicios: servicioActivo !== null,
    horario,
    equipo,
    horarioBarberos,
    cantidadSinHorario: sinHorario.length,
    membresiaEquipo: (barberos.find((barbero) => barbero.servicios.length === 0) ?? conServicio)
      ?.membresiaId,
    membresiaHorario: (
      sinHorario.find((barbero) => barbero.servicios.length > 0) ??
      sinHorario[0] ??
      listo ??
      barberos[0]
    )?.membresiaId,
    debePublicarse:
      barberia.activo &&
      horario &&
      equipo &&
      (barberia.publicada || (datos && ubicacion && horarioBarberos)),
  };
}

// Toma FOR NO KEY UPDATE sobre la barberia (idempotente si la transaccion ya lo tiene; no choca con
// FOR KEY SHARE de reservas) para serializar cambios concurrentes sobre `publicada`.
export async function recalcularPublicada(
  tx: Prisma.TransactionClient,
  barberiaId: string,
): Promise<boolean> {
  await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${barberiaId}::uuid FOR NO KEY UPDATE`;
  const evaluacion = await evaluarPublicacion(tx, barberiaId);
  if (!evaluacion) return false;

  if (evaluacion.debePublicarse !== evaluacion.barberia.publicada) {
    await tx.barberia.update({
      where: { id: barberiaId },
      data: { publicada: evaluacion.debePublicarse },
    });
  }
  return evaluacion.debePublicarse;
}
