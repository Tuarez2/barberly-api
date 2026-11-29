// ProveedorAsesorEstilo (DERCAS §8.7, D-23): analiza la foto del rostro en memoria y propone
// servicios del catalogo de la barberia. La imagen nunca se guarda ni se registra (RN-27).
// Implementaciones: ProveedorGemini (IA_PROVEEDOR=gemini, D-39) y ProveedorSimulado (pruebas y
// desarrollo). Las pruebas fijan un doble con fijarProveedorAsesorEstilo().
import { configuracion } from '../configuracion';
import { ProveedorGemini } from './proveedor-gemini';
import { ProveedorSimulado } from './proveedor-simulado';

export type TipoImagenAsesor = 'image/jpeg' | 'image/png';

export interface ServicioCatalogoAsesor {
  id: string;
  nombre: string;
  descripcion?: string;
  etiquetasEstilo?: string;
}

export interface EntradaAsesorEstilo {
  imagen: Buffer;
  tipoMime: TipoImagenAsesor;
  catalogo: ServicioCatalogoAsesor[];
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
  recomendaciones: { servicioId: string; motivo: string }[];
}

// La salida no es de fiar: quien llama la valida con esquemaSalidaAsesorEstilo (salida.ts).
export interface ProveedorAsesorEstilo {
  analizar(entrada: EntradaAsesorEstilo): Promise<SalidaAsesorEstilo>;
}

function crearProveedor(): ProveedorAsesorEstilo {
  if (configuracion.IA_PROVEEDOR === 'gemini') {
    // exigirClaveGemini (variables.ts) impide arrancar sin la clave.
    return new ProveedorGemini(configuracion.GEMINI_API_KEY ?? '', configuracion.GEMINI_MODELO);
  }
  return new ProveedorSimulado();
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
