// Doble de DirectorioFirebase (D-139): cuentas en memoria por uid. Nunca llama a Firebase.
import {
  type CuentaFirebase,
  type DirectorioFirebase,
  FalloDirectorioFirebase,
  fijarDirectorioFirebase,
  restaurarDirectorioFirebase,
} from '../compartido/directorio-firebase';

class DirectorioFirebaseDePrueba implements DirectorioFirebase {
  private readonly cuentas = new Map<string, CuentaFirebase>();
  // Correos restaurados, en orden.
  readonly restaurados: { uid: string; correo: string }[] = [];
  falloConsulta = false;
  falloRestaurar = false;

  async consultarCuenta(uid: string): Promise<CuentaFirebase | null> {
    if (this.falloConsulta) throw new FalloDirectorioFirebase('auth/internal-error');
    const cuenta = this.cuentas.get(uid);
    return cuenta ? { ...cuenta, proveedores: [...cuenta.proveedores] } : null;
  }

  async restaurarCorreo(uid: string, correo: string): Promise<void> {
    if (this.falloRestaurar) throw new FalloDirectorioFirebase('auth/internal-error');
    this.restaurados.push({ uid, correo });
    this.registrar(uid, correo);
  }

  // Registra la cuenta o cambia su correo sin tocar las formas de entrar.
  registrar(uid: string, correo: string, proveedores?: string[], correoVerificado = true): void {
    this.cuentas.set(uid, {
      correo,
      correoVerificado,
      proveedores: proveedores ?? this.cuentas.get(uid)?.proveedores ?? ['password'],
    });
  }

  reiniciar(): void {
    this.cuentas.clear();
    this.restaurados.length = 0;
    this.falloConsulta = false;
    this.falloRestaurar = false;
  }
}

export const directorioFirebaseDePrueba = new DirectorioFirebaseDePrueba();

export function instalarDirectorioFirebaseDePrueba(): void {
  directorioFirebaseDePrueba.reiniciar();
  fijarDirectorioFirebase(directorioFirebaseDePrueba);
}

export function desinstalarDirectorioFirebaseDePrueba(): void {
  directorioFirebaseDePrueba.reiniciar();
  restaurarDirectorioFirebase();
}
