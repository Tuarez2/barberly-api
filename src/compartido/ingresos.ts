// Ingresos de un rango (RN-37, PNL-02, EST-01/T6.2): se calculan con pagos registrados y anticipos
// conservados, nunca con el precio de las citas. Una sola funcion para el Resumen y las estadisticas.
import { Prisma } from '../generado/prisma/client';

type ClientePagos = Pick<Prisma.TransactionClient, 'pago'>;

// Pago APROBADO de citas cuyo inicio cae en [desde, hasta): FINAL siempre; ANTICIPO solo si la cita
// ya no sigue en curso (COMPLETADA, o CANCELADA o AUSENTE con el anticipo conservado). El
// REEMBOLSADO, PENDIENTE y FALLIDO no suman.
export async function sumarIngresos(
  cliente: ClientePagos,
  barberiaId: string,
  desde: Date,
  hasta: Date,
): Promise<Prisma.Decimal> {
  const resultado = await cliente.pago.aggregate({
    where: {
      barberiaId,
      estado: 'APROBADO',
      cita: { barberiaId, iniciaEn: { gte: desde, lt: hasta } },
      OR: [
        { tipo: 'FINAL' },
        { tipo: 'ANTICIPO', cita: { estado: { in: ['COMPLETADA', 'CANCELADA', 'AUSENTE'] } } },
      ],
    },
    _sum: { monto: true },
  });
  return resultado._sum.monto ?? new Prisma.Decimal(0);
}
