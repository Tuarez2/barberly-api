// Doble de EnvioNotificaciones (D-21, D-30; AGENTS.md: servicios externos detras de interfaces propias).
// Captura los avisos push en memoria para que las pruebas los inspeccionen; nunca envia.
// Se instala con el mismo patron de EnvioCorreo (fijarEnvioCorreo/restaurarEnvioCorreo).
//
// Contrato esperado en src/compartido/envio-notificaciones.ts:
//   interface AvisoPush { titulo: string; cuerpo: string; datos: { tipo: 'CITA_CREADA' | 'CITA_CANCELADA'; citaId: string } }
//   interface ResultadoEnvioPush { tokensInvalidos: string[] }   // los que Expo marca DeviceNotRegistered
//   interface EnvioNotificaciones { enviar(tokens: string[], aviso: AvisoPush): Promise<ResultadoEnvioPush> }
//   envioNotificaciones(), fijarEnvioNotificaciones(envio), restaurarEnvioNotificaciones()
import {
  type AvisoPush,
  type EnvioNotificaciones,
  fijarEnvioNotificaciones,
  type ResultadoEnvioPush,
  restaurarEnvioNotificaciones,
} from '../compartido/envio-notificaciones';

export interface EnvioPushCapturado {
  tokens: string[];
  aviso: AvisoPush;
}

// Como falla el proveedor simulado: rechaza la promesa o lanza antes de devolverla.
export type FalloEnvioNotificaciones = 'rechazo' | 'excepcion';

const PAUSA_MS = 10;
const ESPERA_MAXIMA_MS = 2_000;
// Margen tras la espera para comprobar que no llega un aviso de mas (el envio va sin esperar).
const MARGEN_SILENCIO_MS = 150;

const dormir = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

class EnvioNotificacionesDePrueba implements EnvioNotificaciones {
  readonly enviados: EnvioPushCapturado[] = [];
  private fallo: FalloEnvioNotificaciones | null = null;
  private readonly invalidos = new Set<string>();
  private observador: ((envio: EnvioPushCapturado) => Promise<unknown>) | null = null;
  // Resultados del observador, uno por envio, para inspeccionarlos al final de la prueba.
  readonly observaciones: Promise<unknown>[] = [];

  enviar(tokens: string[], aviso: AvisoPush): Promise<ResultadoEnvioPush> {
    // Copias: el servicio no debe poder cambiar lo capturado despues.
    const envio = { tokens: [...tokens], aviso: structuredClone(aviso) };
    this.enviados.push(envio);
    if (this.observador) this.observaciones.push(this.observador(envio));
    if (this.fallo === 'excepcion') throw new Error('Proveedor de push simulado caido');
    if (this.fallo === 'rechazo') {
      return Promise.reject(new Error('Proveedor de push simulado caido'));
    }
    return Promise.resolve({
      tokensInvalidos: tokens.filter((token) => this.invalidos.has(token)),
    });
  }

  // Los envios siguientes fallan; los avisos se siguen capturando.
  fallar(fallo: FalloEnvioNotificaciones | null): void {
    this.fallo = fallo;
  }

  // Se llama en el momento de cada envio (p. ej. para leer la base y comprobar que ya hubo commit).
  alEnviar(observador: ((envio: EnvioPushCapturado) => Promise<unknown>) | null): void {
    this.observador = observador;
  }

  // Simula que Expo responde DeviceNotRegistered para esos tokens.
  marcarNoRegistrados(...tokens: string[]): void {
    for (const token of tokens) this.invalidos.add(token);
  }

  // Avisos que incluyeron ese token entre sus destinos.
  // Sin notificacionId (E4B.L): las pruebas comparan los datos minimos del aviso; el id se prueba
  // aparte con los envios capturados.
  avisosA(token: string): AvisoPush[] {
    return this.enviados
      .filter((envio) => envio.tokens.includes(token))
      .map((envio) => {
        const datos = { ...envio.aviso.datos };
        delete datos.notificacionId;
        return { ...envio.aviso, datos };
      });
  }

  // Espera a que se cumpla la condicion (el servicio envia sin esperar) y deja un margen para que
  // aparezca cualquier envio de mas. Falla si no se cumple a tiempo.
  async esperar(condicion: () => boolean, descripcion = 'los avisos esperados'): Promise<void> {
    const limite = Date.now() + ESPERA_MAXIMA_MS;
    while (!condicion() && Date.now() < limite) await dormir(PAUSA_MS);
    await dormir(MARGEN_SILENCIO_MS);
    if (!condicion()) {
      throw new Error(
        `EnvioNotificaciones no recibio ${descripcion}; capturados: ${JSON.stringify(this.enviados)}`,
      );
    }
  }

  // Para los casos en que no debe llegar nada: deja pasar el margen del envio sin esperar.
  async esperarSilencio(): Promise<void> {
    await dormir(MARGEN_SILENCIO_MS);
  }

  reiniciar(): void {
    this.enviados.length = 0;
    this.fallo = null;
    this.invalidos.clear();
    this.observador = null;
    this.observaciones.length = 0;
  }
}

export const envioNotificacionesDePrueba = new EnvioNotificacionesDePrueba();

export function instalarEnvioNotificacionesDePrueba(): void {
  envioNotificacionesDePrueba.reiniciar();
  fijarEnvioNotificaciones(envioNotificacionesDePrueba);
}

export function desinstalarEnvioNotificacionesDePrueba(): void {
  envioNotificacionesDePrueba.reiniciar();
  restaurarEnvioNotificaciones();
}
