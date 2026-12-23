// El tipo de cabello que vio la IA es texto libre: aqui se convierte a uno de los cuatro del
// diccionario (D-130). A Gemini solo llega la frase del diccionario, nunca ese texto.
import type { TipoCabello } from './diccionario';

// «lacio» es como tambien se dice «liso». Si aparecen varios, gana el primero.
const PALABRA = /\b(?:(lis|laci|ondulad|rizad)[oa]s?|afro)\b/;

const TIPO_POR_RAIZ: Record<string, TipoCabello> = {
  lis: 'liso',
  laci: 'liso',
  ondulad: 'ondulado',
  rizad: 'rizado',
};

export function tipoCabelloDe(texto: unknown): TipoCabello | null {
  if (typeof texto !== 'string') return null;
  const sinTildes = texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  const hallado = PALABRA.exec(sinTildes);
  if (!hallado) return null;
  return TIPO_POR_RAIZ[hallado[1] ?? ''] ?? 'afro';
}
