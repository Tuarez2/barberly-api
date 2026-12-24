// Consulta y correccion de la cuenta de Firebase por uid (D-139), con la cuenta de servicio de D-81.
// Nunca registra el uid ni el correo: un fallo solo lleva el codigo (RNF-17). Las pruebas lo
// reemplazan con fijarDirectorioFirebase().
import { getAuth } from 'firebase-admin/auth';

import { appConCredenciales, codigoDeErrorFirebase } from './enlaces-firebase';

export interface CuentaFirebase {
  correo: string | null;
  correoVerificado: boolean;
  // providerId de cada forma de entrar: 'password', 'google.com'...
  proveedores: string[];
}

export interface DirectorioFirebase {
  consultarCuenta(uid: string): Promise<CuentaFirebase | null>;
  // Devuelve la cuenta a su correo anterior, ya verificado.
  restaurarCorreo(uid: string, correo: string): Promise<void>;
}

export class FalloDirectorioFirebase extends Error {
  constructor(readonly codigo: string) {
    super('No se pudo consultar la cuenta en Firebase');
    this.name = 'FalloDirectorioFirebase';
  }
}

const directorioReal: DirectorioFirebase = {
  async consultarCuenta(uid) {
    try {
      const cuenta = await getAuth(appConCredenciales()).getUser(uid);
      return {
        correo: cuenta.email ?? null,
        correoVerificado: cuenta.emailVerified,
        proveedores: cuenta.providerData.map((proveedor) => proveedor.providerId),
      };
    } catch (error: unknown) {
      const codigo = codigoDeErrorFirebase(error);
      if (codigo === 'auth/user-not-found') return null;
      throw new FalloDirectorioFirebase(codigo);
    }
  },
  async restaurarCorreo(uid, correo) {
    try {
      await getAuth(appConCredenciales()).updateUser(uid, { email: correo, emailVerified: true });
    } catch (error: unknown) {
      throw new FalloDirectorioFirebase(codigoDeErrorFirebase(error));
    }
  },
};

let directorioFijado: DirectorioFirebase | null = null;

export function directorioFirebase(): DirectorioFirebase {
  return directorioFijado ?? directorioReal;
}

export function fijarDirectorioFirebase(directorio: DirectorioFirebase): void {
  directorioFijado = directorio;
}

export function restaurarDirectorioFirebase(): void {
  directorioFijado = null;
}
