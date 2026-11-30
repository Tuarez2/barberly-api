import type { Request, Response } from 'express';

import type { RespuestaExito } from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import type {
  DatosRenovacion,
  DatosSesionFirebase,
  EntradaCanjeFirebase,
  EntradaEdicionPerfil,
  EntradaTokenSesion,
  PerfilUsuario,
  UsuarioSesion,
} from './esquemas';
import * as servicio from './servicio';

// D-40: canje del ID token de Firebase; 200 porque puede vincular o reusar un usuario existente.
export async function canjearFirebase(
  req: Request,
  res: Response<RespuestaExito<DatosSesionFirebase>>,
): Promise<void> {
  const datos = await servicio.canjearFirebase(req.validado as EntradaCanjeFirebase);
  res.status(200).json({ datos });
}

export async function renovar(
  req: Request,
  res: Response<RespuestaExito<DatosRenovacion>>,
): Promise<void> {
  const datos = await servicio.renovar(req.validado as EntradaTokenSesion);
  res.status(200).json({ datos });
}

export async function cerrarSesion(req: Request, res: Response): Promise<void> {
  // autenticar va antes en la ruta; esto solo protege si alguien la quita.
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  await servicio.cerrarSesion(req.usuario.id, req.validado as EntradaTokenSesion);
  res.status(204).end();
}

export async function consultarPerfil(
  req: Request,
  res: Response<RespuestaExito<PerfilUsuario>>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.consultarPerfil(req.usuario.id);
  res.status(200).json({ datos });
}

export async function editarPerfil(
  req: Request,
  res: Response<RespuestaExito<UsuarioSesion>>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.editarPerfil(req.usuario.id, req.validado as EntradaEdicionPerfil);
  res.status(200).json({ datos });
}
