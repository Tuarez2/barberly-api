import type { NextFunction, Request, Response } from 'express';

// D-115: la respuesta de una lectura publica cambia segun haya o no Authorization (esFavorita, barberia
// propia sin publicar), asi que ninguna cache compartida la guarda. Va ANTES de autenticarOpcional para
// que la cabecera tambien salga en los 401, 403, 404 y 429.
export function sinCache(_req: Request, res: Response, next: NextFunction): void {
  res.set('Cache-Control', 'private, no-store');
  next();
}
