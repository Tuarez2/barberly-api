// Purga diaria de notificaciones (T8.9, E4B.D, D-54, RN-NOT-C) y tokens de renovacion vencidos
// (E4D.BP, D-149, T10.332). Funcion pura llamada por el trabajo periodico `limpiar-notificaciones`
// en pg-boss (0 8 * * * UTC, 03:00 America/Guayaquil). Borra fisicamente las notificaciones con
// `creadoEn < ahora - 60 dias` y los tokens con `expiraEn < ahora - 1 dia`.
import { DateTime } from 'luxon';

import { baseDatos } from '../compartido/base-datos';
import { registro } from '../compartido/registro';
import { ahora } from '../compartido/reloj';

export const DIAS_RETENCION_NOTIFICACIONES = 60;
export const DIAS_RETENCION_TOKENS_VENCIDOS = 1;

export interface ResultadoLimpiarNotificaciones {
  eliminadas: number;
  tokensEliminados: number;
}

export async function limpiarNotificaciones(): Promise<ResultadoLimpiarNotificaciones> {
  const instante = DateTime.fromJSDate(ahora(), { zone: 'utc' });
  const corte = instante.minus({ days: DIAS_RETENCION_NOTIFICACIONES }).toJSDate();
  const corteTokens = instante.minus({ days: DIAS_RETENCION_TOKENS_VENCIDOS }).toJSDate();

  const [{ count }, { count: tokensEliminados }] = await Promise.all([
    baseDatos.notificacion.deleteMany({
      where: { creadoEn: { lt: corte } },
    }),
    baseDatos.tokenRenovacion.deleteMany({
      where: { expiraEn: { lt: corteTokens } },
    }),
  ]);

  if (count > 0 || tokensEliminados > 0) {
    registro.info(
      { tarea: 'limpiar-notificaciones', eliminadas: count, tokensEliminados },
      'Notificaciones y tokens vencidos eliminados',
    );
  }
  return { eliminadas: count, tokensEliminados };
}
