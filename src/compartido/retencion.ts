// Calculos de retencion de clientes (E4D.B, D-69, D-70): intervalo habitual por barberia
// (ultimas 5 citas COMPLETADA, default 28 dias, acotado entre 7 y 90 dias), dias sin venir en
// zona horaria local, umbral de inactividad (max(30, round(1.5 * intervalo))) y ventana 09:00-19:59.
import { DateTime } from 'luxon';

export const MAX_CITAS_INTERVALO = 5;
export const INTERVALO_DEFECTO_DIAS = 28;
export const INTERVALO_MIN_DIAS = 7;
export const INTERVALO_MAX_DIAS = 90;
export const FACTOR_INACTIVO = 1.5;
export const MIN_DIAS_INACTIVO = 30;
export const HORA_INICIO_AVISO_VOLVER = 9;
export const HORA_FIN_AVISO_VOLVER = 20; // exclusivo: 9 <= hora < 20 (D-70)

// Diferencia en dias calendario locales en la zona de la barberia (siempre >= 0).
export function diasEntreLocal(desde: Date, hasta: Date, zonaHoraria: string): number {
  const inicio = DateTime.fromJSDate(desde, { zone: zonaHoraria }).startOf('day');
  const fin = DateTime.fromJSDate(hasta, { zone: zonaHoraria }).startOf('day');
  if (!inicio.isValid || !fin.isValid) return 0;
  return Math.max(0, Math.round(fin.diff(inicio, 'days').days));
}

// D-69: promedio redondeado de dias entre visitas consecutivas (hasta las 5 ultimas citas
// COMPLETADA ordenadas descendente); con 1 sola cita devuelve 28 dias. Limite: [7, 90].
export function calcularIntervaloDias(
  fechasCompletadasDesc: readonly Date[],
  zonaHoraria: string,
): number {
  const muestra = fechasCompletadasDesc.slice(0, MAX_CITAS_INTERVALO);
  if (muestra.length <= 1) return INTERVALO_DEFECTO_DIAS;

  let sumaDias = 0;
  for (let i = 0; i < muestra.length - 1; i += 1) {
    const reciente = muestra[i]!;
    const anterior = muestra[i + 1]!;
    sumaDias += diasEntreLocal(anterior, reciente, zonaHoraria);
  }
  const promedio = Math.round(sumaDias / (muestra.length - 1));
  return Math.min(INTERVALO_MAX_DIAS, Math.max(INTERVALO_MIN_DIAS, promedio));
}

export function diasSinVenir(ultimaCita: Date, instante: Date, zonaHoraria: string): number {
  return diasEntreLocal(ultimaCita, instante, zonaHoraria);
}

// D-69: "cliente que no vuelve" = sin cita completada desde hace max(30, round(1.5 * intervalo)).
export function umbralInactivoDias(intervaloDias: number): number {
  return Math.max(MIN_DIAS_INACTIVO, Math.round(intervaloDias * FACTOR_INACTIVO));
}

// D-70: ventana horaria local de 09:00 a 19:59 (9 <= hora < 20, sin incluir las 20:00).
export function enHorarioAvisoVolver(instante: Date, zonaHoraria: string): boolean {
  const local = DateTime.fromJSDate(instante, { zone: zonaHoraria });
  if (!local.isValid) return false;
  return local.hour >= HORA_INICIO_AVISO_VOLVER && local.hour < HORA_FIN_AVISO_VOLVER;
}

// Barbero mas frecuente entre las ultimas citas completadas (descendente); en empate gana el mas reciente.
export function barberoHabitualDe<T extends { id: string }>(barberosDesc: readonly T[]): T {
  const muestra = barberosDesc.slice(0, MAX_CITAS_INTERVALO);
  const conteos = new Map<string, { item: T; total: number }>();
  for (const barbero of muestra) {
    const actual = conteos.get(barbero.id);
    if (actual) {
      actual.total += 1;
    } else {
      conteos.set(barbero.id, { item: barbero, total: 1 });
    }
  }
  let ganador = muestra[0]!;
  let maxConteo = 0;
  for (const entrada of conteos.values()) {
    if (entrada.total > maxConteo) {
      maxConteo = entrada.total;
      ganador = entrada.item;
    }
  }
  return ganador;
}
