// D-118: abreEn, la proxima apertura de una barberia cerrada (BUS-01). Mismo criterio que sqlAbierta:
// horario general (sin barbero) del dia local (0 = domingo), apertura inclusive, cierre y pausa
// exclusivos, y los Bloqueo de toda la barberia (cualquier estado, como sqlAbierta) empujan la
// apertura a su fin. El calculo es puro; el cargador trae todo por lote para las barberias de la pagina.
import { DateTime } from 'luxon';

import { baseDatos } from '../../compartido/base-datos';

// Horizonte: si no abre dentro de estos dias (inclusive), abreEn es null.
export const DIAS_HORIZONTE_APERTURA = 7;
const MS_DIA = 24 * 60 * 60 * 1000;

export interface HorarioGeneral {
  diaSemana: number;
  horaApertura: string;
  horaCierre: string;
  inicioPausa: string | null;
  finPausa: string | null;
}

export interface BloqueoBarberia {
  iniciaEn: Date;
  terminaEn: Date;
}

// Tramos abiertos del dia como pares "HH:MM": antes y despues de la pausa si la hay.
function tramosDelDia(horario: HorarioGeneral): [string, string][] {
  if (horario.inicioPausa !== null && horario.finPausa !== null) {
    return [
      [horario.horaApertura, horario.inicioPausa],
      [horario.finPausa, horario.horaCierre],
    ];
  }
  return [[horario.horaApertura, horario.horaCierre]];
}

function instanteLocal(dia: DateTime, hora: string): Date {
  const [horas, minutos] = hora.split(':').map(Number) as [number, number];
  return dia.set({ hour: horas, minute: minutos, second: 0, millisecond: 0 }).toJSDate();
}

// Primer instante desde `desde` que no cae dentro de un bloqueo: encadena los seguidos.
function salirDeBloqueos(desde: Date, bloqueos: BloqueoBarberia[]): Date {
  let t = desde;
  let avanzo = true;
  while (avanzo) {
    avanzo = false;
    for (const bloqueo of bloqueos) {
      if (bloqueo.iniciaEn <= t && t < bloqueo.terminaEn) {
        t = bloqueo.terminaEn;
        avanzo = true;
      }
    }
  }
  return t;
}

// Proxima apertura despues de `ahora` (ISO UTC en el contrato), o null si no abre en los proximos
// DIAS_HORIZONTE_APERTURA dias. Solo tiene sentido para una barberia cerrada y visible.
export function calcularAbreEn(
  ahora: Date,
  zonaHoraria: string,
  horarios: HorarioGeneral[],
  bloqueos: BloqueoBarberia[],
): Date | null {
  const limite = new Date(ahora.getTime() + DIAS_HORIZONTE_APERTURA * MS_DIA);
  const hoy = DateTime.fromJSDate(ahora, { zone: zonaHoraria }).startOf('day');
  const porDia = new Map(horarios.map((horario) => [horario.diaSemana, horario]));
  // Un dia mas que el horizonte: el limite (ahora + 7 dias) puede caer en el octavo dia local.
  for (let desplazamiento = 0; desplazamiento <= DIAS_HORIZONTE_APERTURA + 1; desplazamiento += 1) {
    const dia = hoy.plus({ days: desplazamiento });
    const horario = porDia.get(dia.weekday % 7);
    if (!horario) continue;
    for (const [desde, hasta] of tramosDelDia(horario)) {
      const apertura = instanteLocal(dia, desde);
      const cierre = instanteLocal(dia, hasta);
      const inicio = apertura > ahora ? apertura : ahora;
      if (cierre <= inicio) continue;
      const abre = salirDeBloqueos(inicio, bloqueos);
      if (abre < cierre) return abre <= limite ? abre : null;
    }
  }
  return null;
}

// abreEn de cada barberia dada (id y zona): dos consultas por lote, sin una por barberia.
export async function proximasAperturas(
  barberias: { id: string; zonaHoraria: string }[],
  ahora: Date,
): Promise<Map<string, string | null>> {
  if (barberias.length === 0) return new Map();
  const ids = barberias.map((barberia) => barberia.id);
  const limite = new Date(ahora.getTime() + (DIAS_HORIZONTE_APERTURA + 1) * MS_DIA);
  const [horarios, bloqueos] = await Promise.all([
    baseDatos.horarioAtencion.findMany({
      where: { barberiaId: { in: ids }, perfilBarberoId: null },
      select: {
        barberiaId: true,
        diaSemana: true,
        horaApertura: true,
        horaCierre: true,
        inicioPausa: true,
        finPausa: true,
      },
    }),
    baseDatos.bloqueo.findMany({
      where: {
        barberiaId: { in: ids },
        perfilBarberoId: null,
        terminaEn: { gt: ahora },
        iniciaEn: { lte: limite },
      },
      select: { barberiaId: true, iniciaEn: true, terminaEn: true },
      orderBy: { iniciaEn: 'asc' },
    }),
  ]);
  const horariosPor = new Map<string, HorarioGeneral[]>();
  for (const horario of horarios) {
    horariosPor.set(horario.barberiaId, [...(horariosPor.get(horario.barberiaId) ?? []), horario]);
  }
  const bloqueosPor = new Map<string, BloqueoBarberia[]>();
  for (const bloqueo of bloqueos) {
    bloqueosPor.set(bloqueo.barberiaId, [...(bloqueosPor.get(bloqueo.barberiaId) ?? []), bloqueo]);
  }
  return new Map(
    barberias.map(({ id, zonaHoraria }) => {
      const abre = calcularAbreEn(
        ahora,
        zonaHoraria,
        horariosPor.get(id) ?? [],
        bloqueosPor.get(id) ?? [],
      );
      return [id, abre ? abre.toISOString() : null] as const;
    }),
  );
}
