import type { Request, Response } from 'express';

import type { RespuestaExito } from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import type {
  DatosRecuperarClave,
  DatosRenovacion,
  DatosSesion,
  DatosSesionFirebase,
  EntradaCambioClave,
  EntradaCanjeFirebase,
  EntradaEdicionPerfil,
  EntradaInicioSesion,
  EntradaRecuperarClave,
  EntradaRegistro,
  EntradaRestablecerClave,
  EntradaTokenSesion,
  PerfilUsuario,
  UsuarioSesion,
} from './esquemas';
import * as servicio from './servicio';

// AUT-07: 202 con el mismo mensaje exista o no el correo.
export async function recuperarClave(
  req: Request,
  res: Response<RespuestaExito<DatosRecuperarClave>>,
): Promise<void> {
  const datos = await servicio.recuperarClave(req.validado as EntradaRecuperarClave);
  res.status(202).json({ datos });
}

export async function restablecerClave(req: Request, res: Response): Promise<void> {
  await servicio.restablecerClave(req.validado as EntradaRestablecerClave);
  res.status(204).end();
}

export async function registrar(
  req: Request,
  res: Response<RespuestaExito<DatosSesion>>,
): Promise<void> {
  const datos = await servicio.registrar(req.validado as EntradaRegistro);
  res.status(201).json({ datos });
}

export async function iniciarSesion(
  req: Request,
  res: Response<RespuestaExito<DatosSesion>>,
): Promise<void> {
  const datos = await servicio.iniciarSesion(req.validado as EntradaInicioSesion);
  res.status(200).json({ datos });
}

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

export async function cambiarClave(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  await servicio.cambiarClave(req.usuario.id, req.validado as EntradaCambioClave);
  res.status(204).end();
}
