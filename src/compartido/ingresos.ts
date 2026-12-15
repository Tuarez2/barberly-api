// Ingresos de un rango (RN-37, RN-38, PNL-02, EST-01/T6.2, E4D.A/T10.1): se calculan con pagos
// registrados y anticipos conservados, nunca con el precio de las citas. Una sola regla compartida
// para el Resumen, las ganancias del barbero en Agenda y las estadisticas.
import { DateTime } from 'luxon';

import { Prisma } from '../generado/prisma/client';

type ClientePagos = Pick<Prisma.TransactionClient, 'pago'>;

// Pago APROBADO de citas cuyo inicio cae en [desde, hasta): FINAL siempre; ANTICIPO solo si la cita
// ya no sigue en curso (COMPLETADA, o CANCELADA o AUSENTE con el anticipo conservado). El
// REEMBOLSADO, PENDIENTE y FALLIDO no suman. Si se pasa `perfilBarberoId`, filtra por ese barbero.
function whereIngresos(
  barberiaId: string,
  desde: Date,
  hasta: Date,
  perfilBarberoId?: string,
): Prisma.PagoWhereInput {
  return {
    barberiaId,
    estado: 'APROBADO',
    cita: {
      barberiaId,
      ...(perfilBarberoId === undefined ? {} : { perfilBarberoId }),
      iniciaEn: { gte: desde, lt: hasta },
    },
    OR: [
      { tipo: 'FINAL' },
      {
        tipo: 'ANTICIPO',
        devolucionEstado: null,
        cita: { estado: { in: ['COMPLETADA', 'CANCELADA', 'AUSENTE'] } },
      },
    ],
  };
}

export async function sumarIngresos(
  cliente: ClientePagos,
  barberiaId: string,
  desde: Date,
  hasta: Date,
  perfilBarberoId?: string,
): Promise<Prisma.Decimal> {
  const resultado = await cliente.pago.aggregate({
    where: whereIngresos(barberiaId, desde, hasta, perfilBarberoId),
    _sum: { monto: true },
  });
  return resultado._sum.monto ?? new Prisma.Decimal(0);
}

export interface IngresosRango {
  porDia: Map<string, Prisma.Decimal>;
  total: Prisma.Decimal;
}

// Una sola lectura para todo el rango [desde, hasta), agrupando cada pago por el dia LOCAL de la
// barberia (zonaHoraria, RN-38) de `cita.iniciaEn`, nunca por el dia UTC.
export async function ingresosPorDia(
  cliente: ClientePagos,
  barberiaId: string,
  desde: Date,
  hasta: Date,
  zonaHoraria: string,
  perfilBarberoId?: string,
): Promise<IngresosRango> {
  const filas = await cliente.pago.findMany({
    where: whereIngresos(barberiaId, desde, hasta, perfilBarberoId),
    select: { monto: true, cita: { select: { iniciaEn: true } } },
  });
  const porDia = new Map<string, Prisma.Decimal>();
  let total = new Prisma.Decimal(0);
  for (const fila of filas) {
    const fechaLocal = DateTime.fromJSDate(fila.cita.iniciaEn, { zone: zonaHoraria }).toISODate();
    if (!fechaLocal) continue;
    const acumulado = porDia.get(fechaLocal) ?? new Prisma.Decimal(0);
    porDia.set(fechaLocal, acumulado.plus(fila.monto));
    total = total.plus(fila.monto);
  }
  return { porDia, total };
}
