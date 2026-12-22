import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';

import { baseDatos } from '../base-datos';
import { configuracion } from '../configuracion';
import { VERSION_TERMINOS_VIGENTE } from '../contrato';
import { ErrorNegocio } from '../errores';

const tokenInvalido = () =>
  new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');

const terminosPendientes = () =>
  new ErrorNegocio(
    'TERMINOS_PENDIENTES',
    403,
    'Debes aceptar los Términos de uso y la Política de privacidad vigentes para continuar',
  );

function leerUsuarioDelToken(req: Request): string {
  const [esquema, token] = (req.headers.authorization ?? '').split(' ');
  if (esquema !== 'Bearer' || !token) throw tokenInvalido();

  try {
    const contenido = jwt.verify(token, configuracion.JWT_SECRETO, { algorithms: ['HS256'] });
    if (typeof contenido === 'string' || !contenido.sub) throw tokenInvalido();
    return contenido.sub;
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new ErrorNegocio('TOKEN_VENCIDO', 401, 'Tu sesión venció');
    }
    throw tokenInvalido();
  }
}

async function verificarUsuario(req: Request, exigirTerminos: boolean): Promise<void> {
  const usuarioId = leerUsuarioDelToken(req);
  const usuario = await baseDatos.usuario.findUnique({
    where: { id: usuarioId },
    select: { activo: true, versionTerminos: true },
  });
  if (!usuario?.activo) throw tokenInvalido();
  if (exigirTerminos && usuario.versionTerminos !== VERSION_TERMINOS_VIGENTE) {
    throw terminosPendientes();
  }

  req.usuario = { id: usuarioId };
}

// SEG-02, D-05, D-18, D-53, RN-CTA-A: ademas del JWT y usuario activo, exige haber aceptado la
// version vigente de Terminos y Politica de privacidad.
export async function autenticar(req: Request, _res: Response, next: NextFunction): Promise<void> {
  await verificarUsuario(req, true);
  next();
}

// D-115: lectura publica sin sesion. Sin cabecera Authorization sigue como invitado (sin
// req.usuario). Con cabecera, cualquiera que sea su valor, se comporta EXACTAMENTE como `autenticar`
// (TOKEN_VENCIDO, usuario inactivo, TERMINOS_PENDIENTES): un token malo nunca se degrada a invitado.
export async function autenticarOpcional(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  if (req.headers.authorization === undefined) {
    next();
    return;
  }
  await verificarUsuario(req, true);
  next();
}

// D-53, RN-CTA-A: lista blanca para las rutas que deben responder aun con terminos pendientes
// (GET /usuarios/yo, POST /usuarios/yo/aceptar-terminos, POST /autenticacion/cerrar-sesion,
// DELETE /usuarios/yo/token-push y DELETE /usuarios/yo).
export async function autenticarSinExigirTerminos(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  await verificarUsuario(req, false);
  next();
}
