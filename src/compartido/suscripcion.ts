import { DateTime } from 'luxon';

import type { EstadoSuscripcion, PlanSuscripcion, Prisma } from '../generado/prisma/client';
import { configuracion } from './configuracion';
import { ahora } from './reloj';

export const MS_DIA = 86_400_000;

export const SELECCION_ESTADO_SUSCRIPCION = {
  estado: true,
  plan: true,
  pruebaVenceEn: true,
  periodoVenceEn: true,
  graciaVenceEn: true,
} satisfies Prisma.SuscripcionSelect;

type EstadoGuardado = Prisma.SuscripcionGetPayload<{ select: typeof SELECCION_ESTADO_SUSCRIPCION }>;

export function estadoSuscripcion(fila: EstadoGuardado, instante: Date): EstadoSuscripcion {
  if (fila.estado === 'SUSPENDIDA' || instante >= fila.graciaVenceEn) return 'SUSPENDIDA';
  if (instante >= (fila.periodoVenceEn ?? fila.pruebaVenceEn)) return 'GRACIA';
  return fila.periodoVenceEn ? 'ACTIVA' : 'PRUEBA';
}

export function planEfectivo(fila: EstadoGuardado): PlanSuscripcion {
  return fila.periodoVenceEn ? fila.plan : 'PRO';
}

export function limiteBarberos(plan: PlanSuscripcion) {
  return plan === 'PRO' ? 10 : 3;
}

export function agregarDias(instante: Date, dias: number) {
  return new Date(instante.getTime() + dias * MS_DIA);
}

export function agregarMes(instante: Date, zona: string) {
  return DateTime.fromJSDate(instante, { zone: zona }).plus({ months: 1 }).toJSDate();
}

export function nuevaPrueba(instante = ahora()) {
  const pruebaVenceEn = agregarDias(instante, configuracion.SUSCRIPCION_DIAS_PRUEBA);
  return {
    plan: 'PRO',
    estado: 'PRUEBA',
    pruebaInicioEn: instante,
    pruebaVenceEn,
    graciaDias: configuracion.SUSCRIPCION_DIAS_GRACIA,
    graciaVenceEn: agregarDias(pruebaVenceEn, configuracion.SUSCRIPCION_DIAS_GRACIA),
  } satisfies Prisma.SuscripcionCreateWithoutBarberiaInput;
}
