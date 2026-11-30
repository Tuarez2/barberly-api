// Banderas de funcionalidad (D-36, D-25; asesor.md, Modelo): "Pruebatelo" (IA-10) va detras de la
// bandera `pruebatelo`. Implementaciones: BanderasPosthog (posthog-node; solo en produccion con
// POSTHOG_API_KEY) y BanderasMemoria (desarrollo, pruebas y sin clave), que lee BANDERAS_ACTIVAS.
// Las pruebas fijan un doble con fijarBanderas(), con el mismo patron de ProveedorAsesorEstilo.
import { PostHog } from 'posthog-node';

import { configuracion } from './configuracion';
import { registro } from './registro';

export type NombreBandera = 'pruebatelo';

export interface Banderas {
  // Si la bandera esta encendida para ese usuario. Nunca lanza: ante cualquier fallo, apagada.
  activa(nombre: NombreBandera, usuarioId: string): Promise<boolean>;
}

// Encendidas para todos los usuarios las que vienen en la lista; el resto, apagadas.
export class BanderasMemoria implements Banderas {
  private readonly encendidas: ReadonlySet<string>;

  constructor(encendidas: readonly string[]) {
    this.encendidas = new Set(encendidas);
  }

  activa(nombre: NombreBandera): Promise<boolean> {
    return Promise.resolve(this.encendidas.has(nombre));
  }
}

const TIEMPO_MAXIMO_BANDERAS_MS = 3000;

// Solo se envian la clave de la bandera y el id del usuario (UUID): sin correo ni otros datos.
export class BanderasPosthog implements Banderas {
  private readonly cliente: PostHog;

  constructor(clave: string, host?: string) {
    this.cliente = new PostHog(clave, {
      ...(host ? { host } : {}),
      featureFlagsRequestTimeoutMs: TIEMPO_MAXIMO_BANDERAS_MS,
      disableGeoip: true,
    });
  }

  async activa(nombre: NombreBandera, usuarioId: string): Promise<boolean> {
    try {
      // Sin eventos $feature_flag_called: no queda nada en cola que vaciar al cerrar.
      const valor = await this.cliente.isFeatureEnabled(nombre, usuarioId, {
        sendFeatureFlagEvents: false,
      });
      return valor === true;
    } catch (error) {
      registro.warn(
        { bandera: nombre, error: error instanceof Error ? error.message : 'desconocido' },
        'No se pudo consultar la bandera en PostHog; se toma como apagada',
      );
      return false;
    }
  }
}

function crearBanderas(): Banderas {
  if (configuracion.NODE_ENV === 'production' && configuracion.POSTHOG_API_KEY) {
    return new BanderasPosthog(configuracion.POSTHOG_API_KEY, configuracion.POSTHOG_HOST);
  }
  return new BanderasMemoria(configuracion.BANDERAS_ACTIVAS);
}

let predeterminadas: Banderas | undefined;
let fijadas: Banderas | undefined;

export function banderas(): Banderas {
  if (fijadas) return fijadas;
  predeterminadas ??= crearBanderas();
  return predeterminadas;
}

export function fijarBanderas(nuevas: Banderas): void {
  fijadas = nuevas;
}

export function restaurarBanderas(): void {
  fijadas = undefined;
}
