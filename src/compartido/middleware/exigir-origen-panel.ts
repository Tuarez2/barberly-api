// D-149 (T10.332): las rutas de sesion del panel usan cookie HttpOnly y exigen un Origin exacto de
// ORIGENES_CORS (sin comodin) como defensa adicional frente a CSRF.
import type { NextFunction, Request, Response } from 'express';

import { configuracion } from '../configuracion';
import { ErrorNegocio } from '../errores';

export function exigirOrigenPanel(req: Request, _res: Response, next: NextFunction): void {
  const origen = req.headers.origin;
  if (
    typeof origen !== 'string' ||
    origen === '' ||
    origen === '*' ||
    !configuracion.ORIGENES_CORS.includes(origen)
  ) {
    throw new ErrorNegocio('ACCESO_DENEGADO', 403, 'Origen no permitido');
  }
  next();
}
