import type { Request, Response } from 'express';

import { ErrorNegocio } from '../../compartido/errores';
import type { EntradaBorrarTokenPush, EntradaRegistroTokenPush } from './esquemas';
import * as servicio from './servicio';

export async function registrarTokenPush(req: Request, res: Response): Promise<void> {
  // autenticar va antes en la ruta; esto solo protege si alguien la quita.
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  await servicio.registrarTokenPush(req.usuario.id, req.validado as EntradaRegistroTokenPush);
  res.status(204).end();
}

export async function borrarTokenPush(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  await servicio.borrarTokenPush(req.usuario.id, req.validado as EntradaBorrarTokenPush);
  res.status(204).end();
}
