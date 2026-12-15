// Esquemas Zod y limpieza de salida de ProveedorIaAsistida (D-77, I1): claves extra o tipos
// distintos rechazan la respuesta y terminan en IA_NO_DISPONIBLE (sin descontar limite). La
// descripcion resultante se entrega siempre como texto plano sin HTML, enlaces ni caracteres de
// control, recortada al maximo permitido por el campo destino.
import { z } from 'zod';

export const MAXIMO_DESCRIPCION_PORTAFOLIO = 120;
export const MAXIMO_DESCRIPCION_SERVICIO = 300;
export const MAXIMO_DESCRIPCION_BARBERIA = 500;

export const esquemaSalidaAnalisisPortafolio = z.strictObject({
  estilo: z.string().trim().max(80).nullable(),
  descripcion: z.string().trim().max(500).nullable(),
  confianza: z.enum(['alta', 'media', 'baja']),
  rostroFrontal: z.boolean(),
});

export type SalidaValidadaAnalisisPortafolio = z.infer<typeof esquemaSalidaAnalisisPortafolio>;

export const esquemaSalidaSugerenciaTexto = z.strictObject({
  descripcion: z.string().trim().min(1).max(1500),
});

export type SalidaValidadaSugerenciaTexto = z.infer<typeof esquemaSalidaSugerenciaTexto>;

// D-85: resumen semanal del propietario. Se limpia y recorta despues (600 y 200 caracteres).
export {
  MAXIMO_RECOMENDACION_RESUMEN_SEMANAL as MAXIMO_RECOMENDACION_RESUMEN,
  MAXIMO_TEXTO_RESUMEN_SEMANAL as MAXIMO_TEXTO_RESUMEN,
} from '../contrato';

export const esquemaSalidaResumenSemanal = z.strictObject({
  texto: z.string().trim().min(1).max(1500),
  recomendacion: z.string().trim().min(1).max(600),
});

export type SalidaValidadaResumenSemanal = z.infer<typeof esquemaSalidaResumenSemanal>;

// Recorta al maximo en el ultimo espacio disponible para no partir palabras a la mitad.
function recortarSinCortarPalabra(texto: string, maximo: number): string {
  if (texto.length <= maximo) return texto;
  const base = texto.slice(0, maximo);
  if (texto[maximo] === ' ') return base.trimEnd();
  const ultimoEspacio = base.lastIndexOf(' ');
  const corte = ultimoEspacio > 0 ? base.slice(0, ultimoEspacio) : base;
  return corte.trimEnd();
}

// Convierte texto generado por la IA en texto plano seguro: quita bloques <script>/<style>,
// etiquetas HTML, enlaces Markdown, URLs/dominios y caracteres de control/formato (U+202E, etc.),
// colapsa espacios y recorta al maximo del campo. Devuelve null si no queda contenido util.
export function limpiarTextoPlanoIa(texto: string, maximo: number): string | null {
  const sinScripts = texto
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, ' ')
    .replace(/(?:https?|ftp|mailto|tel|javascript|data):[^\s)]*/gi, ' ')
    .replace(/\bwww\.[^\s)]+/gi, ' ')
    .replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\/[^\s)]*/gi, ' ')
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!sinScripts) return null;
  const recortado = recortarSinCortarPalabra(sinScripts, maximo);
  return recortado.length > 0 ? recortado : null;
}
