// Doble de VerificadorFirebase (D-40; AGENTS.md: servicios externos detras de interfaces propias).
// Sustituye a firebase-admin verifyIdToken: cada idToken registrado devuelve su identidad y el resto
// se rechaza, como un token mal formado, vencido o de otro proyecto. Nunca llama a Firebase.
// Se instala con el mismo patron de EnvioCorreo (fijarEnvioCorreo/restaurarEnvioCorreo).
//
// Contrato esperado en src/compartido/verificador-firebase.ts:
//   interface IdentidadFirebase { uid: string; correo?: string; correoVerificado: boolean; nombre?: string }
//   interface VerificadorFirebase { verificarIdToken(idToken: string): Promise<IdentidadFirebase> }
//     (rechaza la promesa si el token no es valido; el servicio responde AUTENTICACION_REQUERIDA)
//   verificadorFirebase(), fijarVerificadorFirebase(verificador), restaurarVerificadorFirebase()
import {
  fijarVerificadorFirebase,
  type IdentidadFirebase,
  restaurarVerificadorFirebase,
  type VerificadorFirebase,
} from '../compartido/verificador-firebase';

// Motivos con los que firebase-admin rechaza un token; el servicio no debe distinguirlos (D-02).
export type MotivoRechazoFirebase = 'mal-formado' | 'vencido' | 'otro-proyecto' | 'revocado';

const MENSAJES_RECHAZO: Record<MotivoRechazoFirebase, string> = {
  'mal-formado': 'auth/argument-error: Decoding Firebase ID token failed',
  vencido: 'auth/id-token-expired: Firebase ID token has expired',
  'otro-proyecto': 'auth/argument-error: Firebase ID token has incorrect "aud" (audience) claim',
  revocado: 'auth/id-token-revoked: The Firebase ID token has been revoked',
};

class VerificadorFirebaseDePrueba implements VerificadorFirebase {
  // Todos los idToken que llegaron al verificador, en orden.
  readonly verificados: string[] = [];
  private readonly identidades = new Map<string, IdentidadFirebase>();
  private readonly rechazos = new Map<string, MotivoRechazoFirebase>();
  private demoraMs = 0;

  async verificarIdToken(idToken: string): Promise<IdentidadFirebase> {
    this.verificados.push(idToken);
    if (this.demoraMs > 0) await new Promise((resolver) => setTimeout(resolver, this.demoraMs));
    const identidad = this.identidades.get(idToken);
    if (!identidad) {
      throw new Error(MENSAJES_RECHAZO[this.rechazos.get(idToken) ?? 'mal-formado']);
    }
    return { ...identidad };
  }

  // Ese idToken pasa la verificacion y devuelve la identidad dada.
  registrar(idToken: string, identidad: IdentidadFirebase): string {
    this.rechazos.delete(idToken);
    this.identidades.set(idToken, identidad);
    return idToken;
  }

  // Ese idToken se rechaza con el motivo dado (sin registrar, se rechaza como mal formado).
  rechazar(idToken: string, motivo: MotivoRechazoFirebase): string {
    this.identidades.delete(idToken);
    this.rechazos.set(idToken, motivo);
    return idToken;
  }

  // Cada verificacion tarda esos milisegundos: ayuda a que dos canjes se solapen.
  demorar(milisegundos: number): void {
    this.demoraMs = milisegundos;
  }

  reiniciar(): void {
    this.verificados.length = 0;
    this.identidades.clear();
    this.rechazos.clear();
    this.demoraMs = 0;
  }
}

export const verificadorFirebaseDePrueba = new VerificadorFirebaseDePrueba();

export function instalarVerificadorFirebaseDePrueba(): void {
  verificadorFirebaseDePrueba.reiniciar();
  fijarVerificadorFirebase(verificadorFirebaseDePrueba);
}

export function desinstalarVerificadorFirebaseDePrueba(): void {
  verificadorFirebaseDePrueba.reiniciar();
  restaurarVerificadorFirebase();
}
