// Recalculo del estado de publicacion de una barberia (D-07, D-33, RN-ADM-B, ADM-13, T2.7).
// Una sola fuente de verdad llamada dentro de la transaccion de cada mutacion que afecta la regla:
// crear o PATCH de servicio (activo), PUT horarios general, PATCH personal (estado, serviciosIds),
// PATCH /invitaciones/:id al aceptar y la desactivacion de la barberia.
import type { Prisma } from '../generado/prisma/client';

// Los cuatro pasos requeridos de D-07, en el orden de "Configura tu barberia" (PNL-03, ADM-13).
export interface EvaluacionPublicacion {
  activo: boolean;
  publicada: boolean; // valor guardado
  datos: boolean;
  servicios: boolean;
  horario: boolean;
  equipo: boolean;
  debePublicarse: boolean;
}

type ClienteLectura = Pick<
  Prisma.TransactionClient,
  'barberia' | 'servicio' | 'horarioAtencion' | 'perfilBarbero'
>;

// Barbero con membresia ACTIVO y usuario activo (D-33): la base de EQUIPO y de HORARIO_BARBEROS.
export const filtroBarberoActivo = (barberiaId: string): Prisma.PerfilBarberoWhereInput => ({
  barberiaId,
  membresia: { barberiaId, rol: 'BARBERO', estado: 'ACTIVO', usuario: { activo: true } },
});

// D-07: una barberia se publica solo si esta activa y tiene al menos un servicio activo, un dia con
// HorarioAtencion general (perfilBarberoId nulo) y un barbero con membresia ACTIVO (y usuario
// activo, D-33) que ofrezca al menos un servicio activo. Unica fuente de la regla: la usan
// recalcularPublicada y GET /configuracion (ADM-13), asi que nunca discrepan. Devuelve null si la
// barberia no existe.
export async function evaluarPublicacion(
  cliente: ClienteLectura,
  barberiaId: string,
): Promise<EvaluacionPublicacion | null> {
  const barberia = await cliente.barberia.findUnique({
    where: { id: barberiaId },
    select: { activo: true, publicada: true, nombre: true, direccion: true, telefono: true },
  });
  if (!barberia) return null;

  const [servicioActivo, horarioGeneral, barberoConServicioActivo] = await Promise.all([
    cliente.servicio.findFirst({ where: { barberiaId, activo: true }, select: { id: true } }),
    cliente.horarioAtencion.findFirst({
      where: { barberiaId, perfilBarberoId: null },
      select: { id: true },
    }),
    cliente.perfilBarbero.findFirst({
      where: {
        ...filtroBarberoActivo(barberiaId),
        servicios: { some: { barberiaId, servicio: { barberiaId, activo: true } } },
      },
      select: { id: true },
    }),
  ]);
  const horario = horarioGeneral !== null;
  const equipo = barberoConServicioActivo !== null;
  return {
    activo: barberia.activo,
    publicada: barberia.publicada,
    datos: [barberia.nombre, barberia.direccion, barberia.telefono].every((v) => v.trim() !== ''),
    servicios: servicioActivo !== null,
    horario,
    equipo,
    // Un barbero con servicio activo implica un servicio activo: DATOS y SERVICIOS no cambian el
    // resultado historico (activo, horario general y equipo).
    debePublicarse: barberia.activo && horario && equipo,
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

  if (evaluacion.debePublicarse !== evaluacion.publicada) {
    await tx.barberia.update({
      where: { id: barberiaId },
      data: { publicada: evaluacion.debePublicarse },
    });
  }
  return evaluacion.debePublicarse;
}
