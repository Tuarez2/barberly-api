// Manejo de la cookie de renovacion del panel web (D-149, T10.332) sin dependencias externas.
// HttpOnly, SameSite=Strict, Path=/api/v1/autenticacion/panel y sin Domain. En produccion lleva
// Secure y el prefijo `__Secure-`. El valor nunca va en el cuerpo ni en los registros.
import type { Request, Response } from 'express';

import { configuracion } from '../../compartido/configuracion';
import { esquemaTokenSesion } from '../../compartido/contrato';
import { ahora } from '../../compartido/reloj';

export const RUTA_COOKIE_PANEL = '/api/v1/autenticacion/panel';
export const NOMBRE_COOKIE_PANEL_DEV = 'barlis_panel';
export const NOMBRE_COOKIE_PANEL_PROD = '__Secure-barlis_panel';

export function nombreCookiePanel(): string {
  return configuracion.NODE_ENV === 'production'
    ? NOMBRE_COOKIE_PANEL_PROD
    : NOMBRE_COOKIE_PANEL_DEV;
}

function esProduccion(): boolean {
  return configuracion.NODE_ENV === 'production';
}

export function leerCookiePanel(req: Request): string | null {
  const cabecera = req.headers.cookie;
  if (!cabecera) return null;
  const buscado = nombreCookiePanel();
  for (const parte of cabecera.split(';')) {
    const indice = parte.indexOf('=');
    if (indice <= 0) continue;
    const nombre = parte.slice(0, indice).trim();
    if (nombre !== buscado) continue;
    const valorCrudo = parte.slice(indice + 1).trim();
    let valor: string;
    try {
      valor = decodeURIComponent(valorCrudo);
    } catch {
      return null;
    }
    const validado = esquemaTokenSesion.safeParse({ tokenRenovacion: valor });
    return validado.success ? validado.data.tokenRenovacion : null;
  }
  return null;
}

export function escribirCookiePanel(res: Response, tokenRenovacion: string, expiraEn: Date): void {
  const maxAge = Math.max(0, expiraEn.getTime() - ahora().getTime());
  res.cookie(nombreCookiePanel(), tokenRenovacion, {
    httpOnly: true,
    sameSite: 'strict',
    path: RUTA_COOKIE_PANEL,
    secure: esProduccion(),
    maxAge,
  });
}

export function borrarCookiePanel(res: Response): void {
  res.clearCookie(nombreCookiePanel(), {
    httpOnly: true,
    sameSite: 'strict',
    path: RUTA_COOKIE_PANEL,
    secure: esProduccion(),
  });
}
