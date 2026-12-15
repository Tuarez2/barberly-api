import { configuracion } from '../../compartido/configuracion';
// Reglas y anticipo de una barberia (T9.11, ADM-10, ADM-15, D-61 a D-65, RN-13). Las usan
// PATCH /barberias/:id/reglas y GET /barberias/:id (publicas o completas segun quien llama).
import type { ReglasBarberia, ReglasPublicas } from '../../compartido/contrato';
import type { Prisma } from '../../generado/prisma/client';

export function anticipoDisponible(fila: FilaReglas): boolean {
  if (configuracion.PASARELA_PAGOS === 'desactivada') return false;
  if (
    configuracion.NODE_ENV !== 'test' &&
    (!configuracion.PAGOS_CLAVE_CIFRADO ||
      (configuracion.PASARELA_PAGOS === 'simulada' && !configuracion.PAGOS_SECRETO_WEBHOOK))
  )
    return false;
  return fila.cuentasPagos.some(
    (cuenta) =>
      cuenta.proveedor === configuracion.PASARELA_PAGOS &&
      cuenta.versionClave === configuracion.PAGOS_VERSION_CLAVE,
  );
}

export const SELECCION_REGLAS = {
  minutosMinCancelacion: true,
  minutosMinAnticipacion: true,
  diasMaxAnticipacion: true,
  maxCitasActivas: true,
  cuentasPagos: { where: { activa: true }, select: { proveedor: true, versionClave: true } },
  anticipoActivo: true,
  tipoAnticipo: true,
  montoAnticipo: true,
  porcentajeAnticipo: true,
  minutosPagoAnticipo: true,
  alcanceAnticipo: true,
  modoBloqueos: true,
} satisfies Prisma.BarberiaSelect;

export type FilaReglas = Prisma.BarberiaGetPayload<{ select: typeof SELECCION_REGLAS }>;

export function reglasPublicas(fila: ReglasPublicas): ReglasPublicas {
  return {
    minutosMinCancelacion: fila.minutosMinCancelacion,
    minutosMinAnticipacion: fila.minutosMinAnticipacion,
    diasMaxAnticipacion: fila.diasMaxAnticipacion,
    maxCitasActivas: fila.maxCitasActivas,
  };
}

// Sin anticipoDisponible: es lo que se guarda y se audita.
export function reglasGuardadas(
  fila: FilaReglas,
  serviciosSinAnticipo: string[],
): Omit<ReglasBarberia, 'anticipoDisponible'> {
  return {
    ...reglasPublicas(fila),
    anticipoActivo: fila.anticipoActivo,
    tipoAnticipo: fila.tipoAnticipo,
    montoAnticipo: fila.montoAnticipo ? fila.montoAnticipo.toFixed(2) : null,
    porcentajeAnticipo: fila.porcentajeAnticipo,
    minutosPagoAnticipo: fila.minutosPagoAnticipo,
    alcanceAnticipo: fila.alcanceAnticipo,
    serviciosSinAnticipo,
    modoBloqueos: fila.modoBloqueos,
  };
}

export function reglasCompletas(fila: FilaReglas, serviciosSinAnticipo: string[]): ReglasBarberia {
  return {
    ...reglasGuardadas(fila, serviciosSinAnticipo),
    anticipoDisponible: anticipoDisponible(fila),
  };
}
