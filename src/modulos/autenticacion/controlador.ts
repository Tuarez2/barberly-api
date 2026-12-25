import type { Request, Response } from 'express';

import type { RespuestaExito } from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { leerImagenCompleta, limpiarImagenEnMemoria } from '../../compartido/imagen-subida';
import { borrarCookiePanel, escribirCookiePanel, leerCookiePanel } from './cookie-panel';
import type {
  DatosCambioCorreoSolicitado,
  DatosCorreoConfirmado,
  DatosRecuperacionSolicitada,
  DatosRenovacion,
  DatosRenovacionPanel,
  DatosSesionFirebase,
  DatosSesionPanel,
  DatosTerminosAceptados,
  EntradaAceptarTerminos,
  EntradaCambioCorreo,
  EntradaCanjeFirebase,
  EntradaCerrarSesiones,
  EntradaCorreoVerificacion,
  EntradaEdicionPerfil,
  EntradaEliminarCuenta,
  EntradaRecuperarClave,
  EntradaRespuestaInvitacion,
  EntradaTokenSesion,
  FotoPerfil,
  Invitacion,
  InvitacionRespondida,
  MetodosAcceso,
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

// D-81: 204 inmediato tras validar token y cuota; el enlace y envio SMTP corren en segundo plano.
export async function solicitarCorreoVerificacion(req: Request, res: Response): Promise<void> {
  await servicio.solicitarCorreoVerificacion(req.validado as EntradaCorreoVerificacion);
  res.status(204).end();
}

// AUT-07, D-81: 202 neutro inmediato exista o no la cuenta; el enlace y envio corren en segundo plano.
export function solicitarRecuperacionClave(
  req: Request,
  res: Response<RespuestaExito<DatosRecuperacionSolicitada>>,
): void {
  const datos = servicio.solicitarRecuperacionClave(req.validado as EntradaRecuperarClave);
  res.status(202).json({ datos });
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

// D-149 (T10.332): rutas del panel web con cookie HttpOnly (sin tokenRenovacion en cuerpo).
export async function canjearFirebasePanel(
  req: Request,
  res: Response<RespuestaExito<DatosSesionPanel>>,
): Promise<void> {
  const { datos, tokenRenovacion, expiraEn } = await servicio.canjearFirebasePanel(
    req.validado as EntradaCanjeFirebase,
  );
  escribirCookiePanel(res, tokenRenovacion, expiraEn);
  res.status(200).json({ datos });
}

export async function renovarPanel(
  req: Request,
  res: Response<RespuestaExito<DatosRenovacionPanel>>,
): Promise<void> {
  try {
    const resultado = await servicio.renovarPanel(leerCookiePanel(req));
    if (resultado.rotarCookie) {
      escribirCookiePanel(res, resultado.tokenRenovacion, resultado.expiraEn);
    }
    res.status(200).json({ datos: resultado.datos });
  } catch (error) {
    if (error instanceof ErrorNegocio && error.codigo === 'AUTENTICACION_REQUERIDA') {
      borrarCookiePanel(res);
    }
    throw error;
  }
}

export async function cerrarSesionPanel(req: Request, res: Response): Promise<void> {
  await servicio.cerrarSesionPanel(leerCookiePanel(req));
  borrarCookiePanel(res);
  res.status(204).end();
}

// D-149 (T10.334): cerrar otras sesiones (autenticado) o todas tras restablecer clave (publico).
export async function cerrarOtrasSesiones(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  await servicio.cerrarOtrasSesiones(
    req.usuario.id,
    req.usuario.sesionId,
    req.validado as EntradaCerrarSesiones,
  );
  res.status(204).end();
}

export async function cerrarTodasSesiones(req: Request, res: Response): Promise<void> {
  await servicio.cerrarTodasSesiones(req.validado as EntradaCerrarSesiones);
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

// D-139: como entra la cuenta; solo lee.
export async function consultarMetodosAcceso(
  req: Request,
  res: Response<RespuestaExito<MetodosAcceso>>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.consultarMetodosAcceso(req.usuario.id);
  res.status(200).json({ datos });
}

// D-139: 202 igual aunque el correo ya este en uso; el envio corre en segundo plano.
export async function solicitarCambioCorreo(
  req: Request,
  res: Response<RespuestaExito<DatosCambioCorreoSolicitado>>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.solicitarCambioCorreo(
    req.usuario.id,
    req.validado as EntradaCambioCorreo,
  );
  res.status(202).json({ datos });
}

export async function confirmarCorreo(
  req: Request,
  res: Response<RespuestaExito<DatosCorreoConfirmado>>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.confirmarCorreo(req.usuario.id);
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

// E4B.E (D-56): multipart campo `imagen` (hasta 5 MB, JPEG o PNG por contenido); devuelve urlFoto temporal.
export async function actualizarFotoPerfil(
  req: Request,
  res: Response<RespuestaExito<FotoPerfil>>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  try {
    const lectura = await leerImagenCompleta(req, res);
    if (lectura.conexionCortada) return;
    const { imagen } = lectura.imagen();
    const datos = await servicio.actualizarFotoPerfil(req.usuario.id, imagen);
    res.status(200).json({ datos });
  } finally {
    limpiarImagenEnMemoria(req);
  }
}

// E4B.E (D-56): 204 idempotente tambien si el usuario no tenia foto.
export async function eliminarFotoPerfil(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  await servicio.eliminarFotoPerfil(req.usuario.id);
  res.status(204).end();
}

// E4B.E (D-56, RNF-22, RN-CTA-B, RN-CTA-C): elimina y anonimiza la cuenta tras reautenticacion reciente.
export async function eliminarCuenta(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  await servicio.eliminarCuenta(req.usuario.id, req.validado as EntradaEliminarCuenta);
  res.status(204).end();
}
