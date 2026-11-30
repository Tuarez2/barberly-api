import type { Request, Response } from 'express';

import { ErrorNegocio } from '../../compartido/errores';
import type { ConsultaAgenda, RespuestaAgenda } from './esquemas';
import * as servicio from './servicio';

// AGE-01 a AGE-03: agenda diaria o de un rango para el personal de la barberia.
export async function agenda(req: Request, res: Response<RespuestaAgenda>): Promise<void> {
  // autenticar y contextoBarberia van antes en la ruta; esto solo protege si alguien los quita.
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  if (!req.contextoBarberia) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso');
  }
  const datos = await servicio.agenda(
    { usuarioId: req.usuario.id, ...req.contextoBarberia },
    req.validado as ConsultaAgenda,
  );
  res.status(200).json({ datos });
}
