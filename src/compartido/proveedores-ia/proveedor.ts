// ProveedorAsesorEstilo (DERCAS §8.7, D-23, D-76): analiza de 1 a 3 fotos del rostro en memoria y propone
// servicios del catalogo de la barberia; con generarPruebatelo simula el servicio sobre la foto
// (IA-10, D-36). Ni la foto ni la imagen generada se guardan ni se registran (RN-27, RN-IA-B).
// Implementaciones: ProveedorGemini (IA_PROVEEDOR=gemini, D-39) y ProveedorSimulado (pruebas y
// desarrollo). Las pruebas fijan un doble con fijarProveedorAsesorEstilo().
import { configuracion } from '../configuracion';
import type { EstiloCorte } from '../contrato';
import type { TipoCabello } from '../fichas-corte/diccionario';
import { ProveedorGemini } from './proveedor-gemini';
import { ProveedorSimulado } from './proveedor-simulado';

export type TipoImagenAsesor = 'image/jpeg' | 'image/png';

export interface ServicioCatalogoAsesor {
  id: string;
  nombre: string;
  descripcion?: string;
  etiquetasEstilo?: string;
}

// D-76: de 1 a 3 fotos de la misma persona en una sola consulta; frente siempre va primero.
export type RolFotoAsesor = 'frente' | 'perfil' | 'nuca';

export interface FotoAsesorEstilo {
  rol: RolFotoAsesor;
  imagen: Buffer;
  tipoMime: TipoImagenAsesor;
}

export interface EntradaAsesorEstilo {
  fotos: readonly FotoAsesorEstilo[];
  catalogo: ServicioCatalogoAsesor[];
}

// Lo que el proveedor necesita saber de un corte; el resto lo saca del diccionario por su codigo.
export type EstiloPedido = Pick<EstiloCorte, 'codigo' | 'nombre' | 'descripcion'>;

export interface EntradaAsesorEstilos {
  fotos: readonly FotoAsesorEstilo[];
  estilos: readonly EstiloPedido[];
}

export interface RasgosAsesorEstilo {
  formaRostro: string;
  tipoCabello: string;
  largoCabello: string;
  notas?: string;
}

export interface SalidaAsesorEstilo {
  imagenUtil: boolean;
  rasgos: RasgosAsesorEstilo;
  // D-134: corteActual y cambio se validan en salida.ts, que nunca falla por ellos.
  corteActual?: unknown;
  recomendaciones: {
    servicioId: string;
    motivo: string;
    indicacionBarbero?: unknown;
    cambio?: unknown;
  }[];
}

export interface SalidaAsesorEstilos {
  imagenUtil: boolean;
  rasgos: RasgosAsesorEstilo;
  corteActual?: unknown;
  recomendaciones: {
    codigoEstilo: string;
    motivo: string;
    indicacionBarbero?: unknown;
    cambio?: unknown;
  }[];
}

// IA-10 (D-36, D-50): la foto y el estilo elegido de ESTILOS_CORTE (D-49).
export interface EntradaPruebatelo {
  imagen: Buffer;
  tipoMime: TipoImagenAsesor;
  estilo: EstiloPedido;
  // D-130: el que vio el analisis; sin el, el pedido va sin la frase del cabello.
  tipoCabello?: TipoCabello | null;
}

// tipoMime en texto: la salida no es de fiar y se valida con esquemaSalidaPruebatelo (salida.ts).
export interface SalidaPruebatelo {
  imagen: Buffer;
  tipoMime: string;
}

export interface OpcionesLlamadaAsesor {
  // D-129: se aborta si el cliente cierra la conexion antes de tener la respuesta.
  senal?: AbortSignal;
}

// La salida no es de fiar: quien llama la valida con los esquemas de salida.ts.
export interface ProveedorAsesorEstilo {
  analizar(
    entrada: EntradaAsesorEstilo,
    opciones?: OpcionesLlamadaAsesor,
  ): Promise<SalidaAsesorEstilo>;
  analizarEstilos(
    entrada: EntradaAsesorEstilos,
    opciones?: OpcionesLlamadaAsesor,
  ): Promise<SalidaAsesorEstilos>;
  generarPruebatelo(entrada: EntradaPruebatelo): Promise<SalidaPruebatelo>;
}

function crearProveedor(): ProveedorAsesorEstilo {
  if (configuracion.IA_PROVEEDOR === 'gemini') {
    // exigirClaveGemini (variables.ts) impide arrancar sin la clave.
    return new ProveedorGemini(
      configuracion.GEMINI_API_KEY ?? '',
      configuracion.GEMINI_MODELO,
      configuracion.GEMINI_MODELO_IMAGEN,
      { modeloRespaldo: configuracion.GEMINI_MODELO_RESPALDO },
    );
  }
  return new ProveedorSimulado({ demoraMs: configuracion.IA_SIMULADO_DEMORA_MS });
}

let predeterminado: ProveedorAsesorEstilo | undefined;
let fijado: ProveedorAsesorEstilo | undefined;

export function proveedorAsesorEstilo(): ProveedorAsesorEstilo {
  if (fijado) return fijado;
  predeterminado ??= crearProveedor();
  return predeterminado;
}

export function fijarProveedorAsesorEstilo(proveedor: ProveedorAsesorEstilo): void {
  fijado = proveedor;
}

export function restaurarProveedorAsesorEstilo(): void {
  fijado = undefined;
}
