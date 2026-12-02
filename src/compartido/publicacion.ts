// Recalculo del estado de publicacion de una barberia (D-07, D-33, RN-ADM-B, ADM-13, T2.7).
// Una sola fuente de verdad llamada dentro de la transaccion de cada mutacion que afecta la regla:
// crear o PATCH de servicio (activo), PUT horarios general, PATCH personal (estado, serviciosIds),
// PATCH /invitaciones/:id al aceptar y la desactivacion de la barberia.
import type { Prisma } from '../generado/prisma/client';

// D-07: una barberia se publica solo si esta activa y tiene al menos un servicio activo, un dia con
// HorarioAtencion general (perfilBarberoId nulo) y un barbero con membresia ACTIVO (y usuario
// activo, D-33) que ofrezca al menos un servicio activo.
// Toma FOR NO KEY UPDATE sobre la barberia (idempotente si la transaccion ya lo tiene; no choca con
// FOR KEY SHARE de reservas) para serializar cambios concurrentes sobre `publicada`.
export async function recalcularPublicada(
  tx: Prisma.TransactionClient,
  barberiaId: string,
): Promise<boolean> {
  await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${barberiaId}::uuid FOR NO KEY UPDATE`;
  const barberia = await tx.barberia.findUnique({
    where: { id: barberiaId },
    select: { activo: true, publicada: true },
  });
  if (!barberia) return false;

  let debePublicarse = false;
  if (barberia.activo) {
    const [horarioGeneral, barberoConServicioActivo] = await Promise.all([
      tx.horarioAtencion.findFirst({
        where: { barberiaId, perfilBarberoId: null },
        select: { id: true },
      }),
      tx.perfilBarbero.findFirst({
        where: {
          barberiaId,
          membresia: {
            barberiaId,
            rol: 'BARBERO',
            estado: 'ACTIVO',
            usuario: { activo: true },
          },
          servicios: { some: { barberiaId, servicio: { barberiaId, activo: true } } },
        },
        select: { id: true },
      }),
    ]);
    debePublicarse = horarioGeneral !== null && barberoConServicioActivo !== null;
  }

  if (debePublicarse !== barberia.publicada) {
    await tx.barberia.update({
      where: { id: barberiaId },
      data: { publicada: debePublicarse },
    });
  }
  return debePublicarse;
}
