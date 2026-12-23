// Fichas de corte (D-128, D-130): lo que la app muestra de cada corte recomendable. Salen del
// diccionario de cortes; aqui no se escribe ningun texto.
import { type CodigoEstiloCorte, ESTILOS_CORTE } from '../contrato';
import { cortePorCodigo } from './diccionario';

export interface FichaCorte {
  semanasMantenimiento: number;
  minutosPeinado: number;
  // Que pedirle al barbero cuando la respuesta de la IA no sirve: hasta 160 caracteres y sin medidas.
  indicacionBase: string;
}

function fichaDe(codigo: CodigoEstiloCorte): FichaCorte {
  const corte = cortePorCodigo(codigo);
  // El esquema del diccionario ya lo garantiza; esto solo estrecha los tipos.
  if (!corte?.mantenimientoSemanas || !corte.peinadoMinutos) {
    throw new Error(`Falta la ficha del corte ${codigo}`);
  }
  return {
    semanasMantenimiento: corte.mantenimientoSemanas,
    minutosPeinado: corte.peinadoMinutos,
    indicacionBase: corte.indicacionBarbero,
  };
}

// Los de catalogo (D-131) no tienen ficha: el asesor nunca los recomienda.
export const FICHAS_CORTE: Partial<Record<CodigoEstiloCorte, FichaCorte>> = Object.fromEntries(
  ESTILOS_CORTE.filter((estilo) => estilo.recomendable).map(({ codigo }) => [
    codigo,
    fichaDe(codigo),
  ]),
);
