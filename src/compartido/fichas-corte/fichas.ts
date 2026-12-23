// Fichas de corte (D-128, D-130): lo que la app muestra de cada estilo de ESTILOS_CORTE. Salen del
// diccionario de cortes; aqui no se escribe ningun texto.
import { type CodigoEstiloCorte, ESTILOS_CORTE } from '../contrato';
import { cortePorCodigo } from './diccionario';

export interface FichaCorte {
  semanasMantenimiento: number;
  minutosPeinado: number;
  // Que pedirle al barbero cuando la respuesta de la IA no sirve: hasta 160 caracteres y sin medidas.
  indicacionBase: string;
  // Como es el corte, para la IA (recomendar y dibujar).
  laterales: string;
  parteSuperior: string;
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
    laterales: corte.laterales,
    parteSuperior: corte.arriba,
  };
}

export const FICHAS_CORTE = Object.fromEntries(
  ESTILOS_CORTE.map(({ codigo }) => [codigo, fichaDe(codigo)]),
) as Record<CodigoEstiloCorte, FichaCorte>;
