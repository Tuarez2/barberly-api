// Generacion de enlaces de accion de Firebase Authentication detras de una interfaz propia (D-81).
// A diferencia de verifyIdToken (D-40), generateEmailVerificationLink y generatePasswordResetLink
// requieren cuenta de servicio: lee FIREBASE_CUENTA_SERVICIO_JSON (raw o base64, util en Railway)
// o applicationDefault() (GOOGLE_APPLICATION_CREDENTIALS en local o ADC en GCP). Nunca registra
// el enlace, el oobCode ni la credencial.
import {
  type App,
  applicationDefault,
  cert,
  getApps,
  initializeApp,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

import { configuracion } from './configuracion';

export interface GeneradorEnlacesFirebase {
  // Devuelve la URL generada por Firebase Admin; el servicio extrae solo oobCode.
  generarEnlaceVerificacion(correo: string): Promise<string>;
  // Devuelve null si Firebase responde auth/user-not-found (sin revelar la cuenta).
  generarEnlaceRecuperacion(correo: string): Promise<string | null>;
  // D-139: enlace al correo nuevo; el correo cambia solo al abrirlo. Devuelve null si ese correo ya
  // tiene cuenta (sin revelarlo).
  generarEnlaceCambioCorreo(correoActual: string, correoNuevo: string): Promise<string | null>;
}

// Falla tecnica al hablar con Firebase Admin. Solo lleva el codigo: nunca credenciales ni oobCode.
export class FalloEnlacesFirebase extends Error {
  constructor(readonly codigo: string) {
    super('No se pudo generar el enlace en Firebase');
    this.name = 'FalloEnlacesFirebase';
  }
}

export type ModoAccionCuenta = 'verifyEmail' | 'resetPassword' | 'verifyAndChangeEmail';

// Toma exclusivamente oobCode de la URL devuelta por Firebase (ignora apiKey, dominio y continueUrl).
export function extraerOobCode(enlaceFirebase: string): string {
  let url: URL;
  try {
    url = new URL(enlaceFirebase);
  } catch {
    throw new FalloEnlacesFirebase('enlace-invalido');
  }
  const oobCode = url.searchParams.get('oobCode')?.trim() ?? '';
  if (!oobCode) throw new FalloEnlacesFirebase('sin-oob-code');
  return oobCode;
}

// Construye la URL hacia el panel web usando exclusivamente URL_PANEL de configuracion (nunca Host/Origin).
export function construirEnlaceAccionCuenta(
  modo: ModoAccionCuenta,
  oobCode: string,
  urlPanel = configuracion.URL_PANEL,
): string {
  const base = urlPanel.replace(/\/+$/, '');
  const destino = new URL('/accion-cuenta', `${base}/`);
  destino.searchParams.set('mode', modo);
  destino.searchParams.set('oobCode', oobCode);
  return destino.toString();
}

const NOMBRE_APP_ENLACES = 'barberly-enlaces';

function parsearCuentaServicio(valor: string): ServiceAccount {
  const texto = valor.trim().startsWith('{')
    ? valor.trim()
    : Buffer.from(valor.trim(), 'base64').toString('utf8');
  return JSON.parse(texto) as ServiceAccount;
}

export function appConCredenciales(): App {
  const existente = getApps().find((app) => app.name === NOMBRE_APP_ENLACES);
  if (existente) return existente;

  const credencial = configuracion.FIREBASE_CUENTA_SERVICIO_JSON
    ? cert(parsearCuentaServicio(configuracion.FIREBASE_CUENTA_SERVICIO_JSON))
    : applicationDefault();

  return initializeApp(
    {
      credential: credencial,
      projectId: configuracion.FIREBASE_PROYECTO_ID,
    },
    NOMBRE_APP_ENLACES,
  );
}

export function codigoDeErrorFirebase(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
  ) {
    return error.code;
  }
  return 'desconocido';
}

const CODIGOS_CUENTA_INEXISTENTE = new Set(['auth/user-not-found']);

const generadorReal: GeneradorEnlacesFirebase = {
  async generarEnlaceVerificacion(correo) {
    try {
      return await getAuth(appConCredenciales()).generateEmailVerificationLink(correo);
    } catch (error: unknown) {
      throw new FalloEnlacesFirebase(codigoDeErrorFirebase(error));
    }
  },
  async generarEnlaceRecuperacion(correo) {
    try {
      return await getAuth(appConCredenciales()).generatePasswordResetLink(correo);
    } catch (error: unknown) {
      const codigo = codigoDeErrorFirebase(error);
      if (CODIGOS_CUENTA_INEXISTENTE.has(codigo)) return null;
      throw new FalloEnlacesFirebase(codigo);
    }
  },
  async generarEnlaceCambioCorreo(correoActual, correoNuevo) {
    try {
      return await getAuth(appConCredenciales()).generateVerifyAndChangeEmailLink(
        correoActual,
        correoNuevo,
      );
    } catch (error: unknown) {
      const codigo = codigoDeErrorFirebase(error);
      if (codigo === 'auth/email-already-exists') return null;
      throw new FalloEnlacesFirebase(codigo);
    }
  },
};

let generadorFijado: GeneradorEnlacesFirebase | null = null;

export function generadorEnlacesFirebase(): GeneradorEnlacesFirebase {
  return generadorFijado ?? generadorReal;
}

export function fijarGeneradorEnlacesFirebase(generador: GeneradorEnlacesFirebase): void {
  generadorFijado = generador;
}

export function restaurarGeneradorEnlacesFirebase(): void {
  generadorFijado = null;
}
