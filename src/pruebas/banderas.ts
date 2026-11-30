// Doble en memoria de Banderas (D-36, asesor.md: "Bandera de PostHog `pruebatelo`"). Decide por
// usuario y nunca llama a PostHog. Se instala con el mismo patron de ProveedorAsesorEstilo.
// Se fija con fijarBanderas() de src/compartido/banderas.ts y se quita con restaurarBanderas().
import {
  type Banderas,
  fijarBanderas,
  type NombreBandera,
  restaurarBanderas,
} from '../compartido/banderas';

export interface LlamadaBandera {
  nombre: string;
  usuarioId: string;
}

class BanderasDePrueba implements Banderas {
  readonly llamadas: LlamadaBandera[] = [];
  // nombre → encendida para todos (true) o solo para esos usuarios.
  private readonly encendidas = new Map<string, true | Set<string>>();

  activa(nombre: NombreBandera, usuarioId: string): Promise<boolean> {
    this.llamadas.push({ nombre, usuarioId });
    const valor = this.encendidas.get(nombre);
    return Promise.resolve(valor === true || (valor?.has(usuarioId) ?? false));
  }

  // Sin usuarios: encendida para todos.
  encender(nombre: string, usuarioIds?: string[]): void {
    this.encendidas.set(nombre, usuarioIds ? new Set(usuarioIds) : true);
  }

  apagar(nombre: string): void {
    this.encendidas.delete(nombre);
  }

  reiniciar(): void {
    this.llamadas.length = 0;
    this.encendidas.clear();
  }
}

export const banderasDePrueba = new BanderasDePrueba();

// Todas apagadas por defecto.
export function instalarBanderasDePrueba(): void {
  banderasDePrueba.reiniciar();
  fijarBanderas(banderasDePrueba);
}

export function desinstalarBanderasDePrueba(): void {
  banderasDePrueba.reiniciar();
  restaurarBanderas();
}
