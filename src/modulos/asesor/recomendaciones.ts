// Saneamiento de lo que recomienda la IA (RN-30, D-49, D-128), sin base de datos: lo usan el servicio
// y la herramienta local de evaluacion (D-130), para que se pruebe lo mismo que se usa.
import { MAXIMO_INDICACION_BARBERO } from '../../compartido/contrato';
import { indicacionSegura } from '../../compartido/fichas-corte/indicacion';
import type { SalidaValidadaAsesorEstilos } from '../../compartido/proveedores-ia/salida';

// RN-30, T5.13
export const MAXIMO_RECOMENDACIONES = 3;
const MAXIMO_MOTIVO = 120;

// Recorta a 120 caracteres en el ultimo espacio y agrega "…" sin cortar palabras a la mitad.
export function recortarMotivo(motivo: string): string {
  const limpio = motivo.trim();
  if (limpio.length <= MAXIMO_MOTIVO) return limpio.replace(/\p{Cs}/gu, '');
  const base = limpio.slice(0, MAXIMO_MOTIVO - 1);
  const ultimoEspacio = limpio[MAXIMO_MOTIVO - 1] === ' ' ? base.length : base.lastIndexOf(' ');
  const corte = ultimoEspacio > 0 ? base.slice(0, ultimoEspacio) : base;
  // El corte por longitud no puede dejar medio emoji: la base no lo guarda.
  return `${corte.replace(/\p{Cs}/gu, '').trimEnd()}…`;
}

// Alias y no interfaz: se guarda tal cual en una columna Json.
export type EstiloElegido<Codigo extends string> = {
  codigoEstilo: Codigo;
  motivo: string;
  indicacionBarbero: string;
};

// Solo codigos validos, sin repetidos, en el orden del proveedor, hasta 3 (sin rellenar) y con el
// motivo recortado. D-128: la indicacion es la de la IA si sirve y, si no, la base del corte.
export function filtrarEstilosRecomendados<Codigo extends string>(
  recomendaciones: SalidaValidadaAsesorEstilos['recomendaciones'],
  esCodigo: (codigo: string) => codigo is Codigo,
  indicacionBase: (codigo: Codigo) => string,
): EstiloElegido<Codigo>[] {
  const elegidas: EstiloElegido<Codigo>[] = [];
  for (const recomendacion of recomendaciones) {
    if (elegidas.length === MAXIMO_RECOMENDACIONES) break;
    const codigo = recomendacion.codigoEstilo.trim().toLowerCase();
    if (!esCodigo(codigo)) continue;
    if (elegidas.some((elegida) => elegida.codigoEstilo === codigo)) continue;
    elegidas.push({
      codigoEstilo: codigo,
      motivo: recortarMotivo(recomendacion.motivo),
      indicacionBarbero:
        indicacionSegura(recomendacion.indicacionBarbero, MAXIMO_INDICACION_BARBERO) ??
        indicacionBase(codigo),
    });
  }
  return elegidas;
}
