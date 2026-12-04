import type { Request, Response } from 'express';

import type { RespuestaExito } from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import type {
  DatosRenovacion,
  DatosSesionFirebase,
  DatosTerminosAceptados,
  EntradaAceptarTerminos,
  EntradaCanjeFirebase,
  EntradaEdicionPerfil,
  EntradaRespuestaInvitacion,
  EntradaTokenSesion,
  Invitacion,
  InvitacionRespondida,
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

// D-53, RN-CTA-A: 200 tras registrar la aceptacion de terminos vigentes.
export async function aceptarTerminos(
  req: Request,
  res: Response<RespuestaExito<DatosTerminosAceptados>>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.aceptarTerminos(
    req.usuario.id,
    req.validado as EntradaAceptarTerminos,
  );
  res.status(200).json({ datos });
}

// ADM-04, CU-20: 200 con las invitaciones pendientes del usuario autenticado.
export async function listarInvitaciones(
  req: Request,
  res: Response<RespuestaExito<Invitacion[]>>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.listarInvitaciones(req.usuario.id);
  res.status(200).json({ datos });
}

// CU-20, D-06: 200 con la invitacion respondida. La ruta ya valido que :id es un UUID.
export async function responderInvitacion(
  req: Request,
  res: Response<RespuestaExito<InvitacionRespondida>>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const id = typeof req.params.id === 'string' ? req.params.id : '';
  const datos = await servicio.responderInvitacion(
    req.usuario.id,
    id,
    req.validado as EntradaRespuestaInvitacion,
  );
  res.status(200).json({ datos });
}
