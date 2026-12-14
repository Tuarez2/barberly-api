// Minutos laborables de un barbero (PNL-02, EST-04, RN-EST-B, D-85): una sola regla para el Resumen y
// las estadisticas. Horario propio del dia local menos la pausa y los bloqueos (APROBADO y PENDIENTE,
// D-80) que lo tocan; las estadisticas ademas lo recortan a los intervalos en que el barbero estuvo
// ACTIVO (ver actividad-barberos.ts).
import type { DateTime } from 'luxon';

export const MINUTO_MS = 60_000;

// [inicio, fin) en milisegundos desde la epoca.
export type Intervalo = [number, number];

export interface HorarioDia {
  horaApertura: string;
  horaCierre: string;
  inicioPausa: string | null;
  finPausa: string | null;
}

// Instante de una hora "HH:mm" en el dia local ya fijado en la zona de la barberia.
export function instanteLocal(dia: DateTime, hora: string): number {
  const [horas, minutos] = hora.split(':').map(Number) as [number, number];
  return dia.set({ hour: horas, minute: minutos, second: 0, millisecond: 0 }).toMillis();
}

export function restarIntervalo(tramos: Intervalo[], quitar: Intervalo): Intervalo[] {
  const [desde, hasta] = quitar;
  return tramos.flatMap(([inicio, fin]): Intervalo[] => {
    if (hasta <= inicio || desde >= fin) return [[inicio, fin]];
    const restos: Intervalo[] = [];
    if (desde > inicio) restos.push([inicio, desde]);
    if (hasta < fin) restos.push([hasta, fin]);
    return restos;
  });
}

// Parte de los tramos que cae dentro de alguno de los intervalos (que no se solapan entre si).
export function intersectarIntervalos(tramos: Intervalo[], dentro: Intervalo[]): Intervalo[] {
  const resultado: Intervalo[] = [];
  for (const [inicio, fin] of tramos) {
    for (const [desde, hasta] of dentro) {
      const a = Math.max(inicio, desde);
      const b = Math.min(fin, hasta);
      if (a < b) resultado.push([a, b]);
    }
  }
  return resultado;
}

export function sumarMinutos(tramos: Intervalo[]): number {
  return tramos.reduce((suma, [inicio, fin]) => suma + (fin - inicio) / MINUTO_MS, 0);
}

// Tramos laborables de un barbero en el dia: su horario propio menos la pausa y los bloqueos.
export function tramosLaborables(
  dia: DateTime,
  horario: HorarioDia,
  bloqueos: { iniciaEn: Date; terminaEn: Date }[],
): Intervalo[] {
  let tramos: Intervalo[] = [
    [instanteLocal(dia, horario.horaApertura), instanteLocal(dia, horario.horaCierre)],
  ];
  if (horario.inicioPausa !== null && horario.finPausa !== null) {
    tramos = restarIntervalo(tramos, [
      instanteLocal(dia, horario.inicioPausa),
      instanteLocal(dia, horario.finPausa),
    ]);
  }
  for (const bloqueo of bloqueos) {
    tramos = restarIntervalo(tramos, [bloqueo.iniciaEn.getTime(), bloqueo.terminaEn.getTime()]);
  }
  return tramos;
}

export function minutosLaborables(
  dia: DateTime,
  horario: HorarioDia,
  bloqueos: { iniciaEn: Date; terminaEn: Date }[],
): number {
  return sumarMinutos(tramosLaborables(dia, horario, bloqueos));
}
