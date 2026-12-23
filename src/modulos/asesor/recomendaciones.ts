// Saneamiento de lo que recomienda la IA (RN-30, D-49, D-128), sin base de datos: lo usan el servicio
// y la herramienta local de evaluacion (D-130), para que se pruebe lo mismo que se usa.
import { MAXIMO_INDICACION_BARBERO } from '../../compartido/contrato';
import { indicacionSegura } from '../../compartido/fichas-corte/indicacion';
import type { Cambio, SalidaValidadaAsesorEstilos } from '../../compartido/proveedores-ia/salida';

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

// Por que no sale una candidata; la herramienta local lo explica.
export type MotivoDescarte = 'invalida' | 'repetida' | 'poco' | 'sobra';

// RN-30, D-134: fuera las invalidas y las repetidas; despues las «poco», si queda alguna que se note
// (si todas son «poco», solo la primera), y al final las 3 primeras. `descartadas` cuenta solo las
// quitadas por «poco»; `motivos` va en el orden de las candidatas (null: elegida).
export function seleccionarRecomendaciones<Candidata extends { cambio: Cambio }, Clave>(
  candidatas: readonly Candidata[],
  claveDe: (candidata: Candidata) => Clave | null,
) {
  const motivos: (MotivoDescarte | null)[] = candidatas.map(() => null);
  const vistas = new Set<Clave>();
  const validas: { indice: number; clave: Clave; candidata: Candidata }[] = [];
  candidatas.forEach((candidata, indice) => {
    const clave = claveDe(candidata);
    if (clave === null) motivos[indice] = 'invalida';
    else if (vistas.has(clave)) motivos[indice] = 'repetida';
    else {
      vistas.add(clave);
      validas.push({ indice, clave, candidata });
    }
  });
  const notorias = validas.filter(({ candidata }) => candidata.cambio !== 'poco');
  const quedan = notorias.length > 0 ? notorias : validas.slice(0, 1);
  for (const valida of validas) {
    if (!quedan.includes(valida)) motivos[valida.indice] = 'poco';
  }
  for (const { indice } of quedan.slice(MAXIMO_RECOMENDACIONES)) motivos[indice] = 'sobra';
  return {
    elegidas: quedan.slice(0, MAXIMO_RECOMENDACIONES),
    descartadas: validas.length - quedan.length,
    motivos,
  };
}

// Solo codigos validos, en el orden del proveedor, hasta 3 (sin rellenar) y con el motivo recortado.
// D-128: la indicacion es la de la IA si sirve y, si no, la base del corte.
export function filtrarEstilosRecomendados<Codigo extends string>(
  recomendaciones: SalidaValidadaAsesorEstilos['recomendaciones'],
  esCodigo: (codigo: string) => codigo is Codigo,
  indicacionBase: (codigo: Codigo) => string,
) {
  const { elegidas, descartadas, motivos } = seleccionarRecomendaciones(
    recomendaciones,
    (recomendacion) => {
      const codigo = recomendacion.codigoEstilo.trim().toLowerCase();
      return esCodigo(codigo) ? codigo : null;
    },
  );
  return {
    elegidas: elegidas.map(({ clave, candidata }): EstiloElegido<Codigo> => ({
      codigoEstilo: clave,
      motivo: recortarMotivo(candidata.motivo),
      indicacionBarbero:
        indicacionSegura(candidata.indicacionBarbero, MAXIMO_INDICACION_BARBERO) ??
        indicacionBase(clave),
    })),
    descartadas,
    motivos,
  };
}
