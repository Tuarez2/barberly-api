// Purga diaria de la bandeja de notificaciones (T8.9, E4B.D, D-54, RN-NOT-C).
// Funcion pura llamada por el trabajo periodico `limpiar-notificaciones` en pg-boss (0 8 * * * UTC,
// 03:00 America/Guayaquil). Borra fisicamente las filas con `creadoEn < ahora - 60 dias`.
import { DateTime } from 'luxon';

import { baseDatos } from '../compartido/base-datos';
import { registro } from '../compartido/registro';
import { ahora } from '../compartido/reloj';

export const DIAS_RETENCION_NOTIFICACIONES = 60;

export interface ResultadoLimpiarNotificaciones {
  eliminadas: number;
}

export async function limpiarNotificaciones(): Promise<ResultadoLimpiarNotificaciones> {
  const corte = DateTime.fromJSDate(ahora(), { zone: 'utc' })
    .minus({ days: DIAS_RETENCION_NOTIFICACIONES })
    .toJSDate();

  const { count } = await baseDatos.notificacion.deleteMany({
    where: { creadoEn: { lt: corte } },
  });

  if (count > 0) {
    registro.info(
      { tarea: 'limpiar-notificaciones', eliminadas: count },
      'Notificaciones antiguas eliminadas',
    );
  }
  return { eliminadas: count };
}
