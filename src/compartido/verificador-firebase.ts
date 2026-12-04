// Verificacion del ID token de Firebase detras de una interfaz propia (D-40, AGENTS.md). La real usa
// firebase-admin verifyIdToken solo con el projectId (FIREBASE_PROYECTO_ID): las claves publicas de
// Google bastan para comprobar la firma, sin cuenta de servicio ni credenciales. Las pruebas la
// reemplazan con fijarVerificadorFirebase(), igual que el reloj (fijarAhora).
import { type App, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

import { configuracion } from './configuracion';

// Lo unico que la API toma del token. Nunca se registra (RNF-17, D-40, D-56).
export interface IdentidadFirebase {
  uid: string;
  correo?: string;
  correoVerificado: boolean;
  nombre?: string;
  // Segundos Unix en los que el usuario se autentico en Firebase (auth_time); exigido por DELETE /usuarios/yo.
  authTime?: number;
}

export interface VerificadorFirebase {
  // Rechaza la promesa si el token no es valido (mal formado, vencido, de otro proyecto...); el
  // servicio responde AUTENTICACION_REQUERIDA sin distinguir la causa (D-02). Si la falla no es del
  // token (red, claves publicas de Google), rechaza con FalloVerificadorFirebase.
  verificarIdToken(idToken: string): Promise<IdentidadFirebase>;
}

// Falla del servicio de verificacion, no del token. Solo lleva el codigo de firebase-admin: nunca el
// token, el uid ni el mensaje original (RNF-17).
export class FalloVerificadorFirebase extends Error {
  constructor(readonly codigo: string) {
    super('No se pudo verificar el token de Firebase');
    this.name = 'FalloVerificadorFirebase';
  }
}

// Codigos con los que firebase-admin rechaza el token mismo.
const CODIGOS_RECHAZO = new Set([
  'auth/argument-error',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/invalid-id-token',
  'auth/user-disabled',
  'auth/user-not-found',
  'auth/tenant-id-mismatch',
]);

// firebase-admin entrega la falla al descargar las claves publicas de Google como auth/argument-error;
// solo el mensaje la distingue. El mensaje se usa para clasificar y nunca se registra.
const MENSAJE_FALLO_CLAVES = /fetching public keys|Error while making request/i;

function clasificarFallo(error: unknown): unknown {
  const codigo =
    typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
      ? error.code
      : 'desconocido';
  const mensaje = error instanceof Error ? error.message : '';
  if (CODIGOS_RECHAZO.has(codigo) && !MENSAJE_FALLO_CLAVES.test(mensaje)) return error;
  return new FalloVerificadorFirebase(codigo);
}

const NOMBRE_APP = 'barberly';

// Se inicializa en el primer canje: arrancar la API (o las pruebas) no toca firebase-admin.
function appFirebase(): App {
  return (
    getApps().find((app) => app.name === NOMBRE_APP) ??
    initializeApp({ projectId: configuracion.FIREBASE_PROYECTO_ID }, NOMBRE_APP)
  );
}

const verificadorReal: VerificadorFirebase = {
  async verificarIdToken(idToken) {
    // Sin checkRevoked: revisar la revocacion exige credenciales (D-40, sin cuenta de servicio).
    const decodificado = await getAuth(appFirebase())
      .verifyIdToken(idToken)
      .catch((error: unknown) => {
        throw clasificarFallo(error);
      });
    const nombre: unknown = decodificado.name;
    const authTime: unknown = decodificado.auth_time;
    return {
      uid: decodificado.uid,
      correo: decodificado.email,
      correoVerificado: decodificado.email_verified === true,
      nombre: typeof nombre === 'string' ? nombre : undefined,
      authTime: typeof authTime === 'number' ? authTime : undefined,
    };
  },
};

let verificadorFijado: VerificadorFirebase | null = null;

export function verificadorFirebase(): VerificadorFirebase {
  return verificadorFijado ?? verificadorReal;
}

export function fijarVerificadorFirebase(verificador: VerificadorFirebase): void {
  verificadorFijado = verificador;
}

export function restaurarVerificadorFirebase(): void {
  verificadorFijado = null;
}
