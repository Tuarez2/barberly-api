// Diccionario de cortes (D-130): la unica fuente de textos de corte. El JSON es copia identica del
// archivo del equipo (aqui no se reescribe) y se valida al cargar: si no cumple, la API no arranca.
import { z } from 'zod';

import { ESTILOS_CORTE, FAMILIAS_CORTE, MAXIMO_INDICACION_BARBERO } from '../contrato';
import datos from './diccionario-cortes.json' with { type: 'json' };
import { indicacionSegura } from './indicacion';

export const LARGOS_CABELLO = ['rapado', 'corto', 'medio', 'largo'] as const;

export const TIPOS_CABELLO = ['liso', 'ondulado', 'rizado', 'afro'] as const;
export type TipoCabello = (typeof TIPOS_CABELLO)[number];

// Los huecos de plantillaImagen: cada uno se rellena con el campo del corte de igual nombre, salvo
// {cabello}, que lleva la frase de frasesCabello.
export const HUECOS_PLANTILLA = [
  'nombre',
  'laterales',
  'nuca',
  'arriba',
  'frente',
  'debeVerse',
  'cabello',
] as const;

const texto = z.string().min(1);
const codigo = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

const esquemaCorte = z.strictObject({
  codigo,
  nombre: texto,
  otrosNombres: z.array(texto),
  familia: z.enum(FAMILIAS_CORTE),
  clasificacion: z.enum([
    'acabado',
    'combinacion',
    'corte',
    'peinado',
    'recogido',
    'tecnica',
    'tratamiento',
    'trenzado',
    'variante',
  ]),
  corteBase: codigo.nullable(),
  enLaApp: z.boolean(),
  usoAsesor: z.enum(['recomendar', 'catalogo']),
  laterales: texto,
  nuca: texto,
  arriba: texto,
  frente: texto,
  indicacionBarbero: texto.refine(
    (valor) => indicacionSegura(valor, MAXIMO_INDICACION_BARBERO) === valor,
    `Indicación de más de ${MAXIMO_INDICACION_BARBERO} caracteres, con medidas o con formato`,
  ),
  debeVerse: texto,
  variantes: z.array(texto),
  tiposCabello: z.array(z.enum(TIPOS_CABELLO)).min(1),
  largoNecesario: z.enum(LARGOS_CABELLO),
  rostrosFavorece: z.array(
    z.enum(['ovalado', 'redondo', 'cuadrado', 'alargado', 'diamante', 'triangular']),
  ),
  pensarloSi: texto,
  mantenimientoSemanas: z.number().int().positive().nullable(),
  peinadoMinutos: z.number().int().min(0).nullable(),
  revisadoPorBarbero: z.boolean(),
  motivoCatalogo: texto.optional(),
  cuidado: texto.optional(),
  // D-131: que foto usa la simulacion.
  vistaSimulacion: z.enum(['frente', 'perfil']),
});

export const esquemaDiccionario = z
  .strictObject({
    version: texto,
    fecha: z.iso.date(),
    estado: texto,
    notas: z.array(texto),
    modificadores: z.array(z.strictObject({ codigo, nombre: texto, opciones: z.array(texto) })),
    plantillaImagen: z.strictObject({
      instruccion: texto.refine(
        (valor) =>
          HUECOS_PLANTILLA.every((hueco) => valor.includes(`{${hueco}}`)) &&
          [...valor.matchAll(/\{([^}]*)\}/g)].every(([, hueco]) =>
            (HUECOS_PLANTILLA as readonly string[]).includes(hueco ?? ''),
          ),
        `La plantilla debe tener exactamente los huecos ${HUECOS_PLANTILLA.join(', ')}`,
      ),
      notas: z.array(texto),
      frasesCabello: z.record(z.enum(TIPOS_CABELLO), texto),
    }),
    evaluacion: z.strictObject({ criterios: z.array(texto).min(1), aprobar: texto }),
    pruebaInicial: z.strictObject({
      corto: z.array(codigo),
      medio: z.array(codigo),
      largo: z.array(codigo),
      nota: texto,
    }),
    largos: z.strictObject({
      medirPor: texto,
      rapado: texto,
      corto: texto,
      medio: texto,
      largo: texto,
    }),
    fuentes: z.array(z.strictObject({ id: texto, fuente: texto, tema: texto, url: z.url() })),
    cortes: z.array(esquemaCorte),
    // D-131: «Los mas pedidos», en orden.
    populares: z.array(codigo),
  })
  .superRefine((diccionario, contexto) => {
    const fallo = (ruta: (string | number)[], mensaje: string) =>
      contexto.addIssue({ code: 'custom', path: ruta, message: mensaje });
    const porCodigo = new Map(diccionario.cortes.map((corte) => [corte.codigo, corte]));
    const delContrato = new Set<string>(ESTILOS_CORTE.map((estilo) => estilo.codigo));

    const vistos = new Set<string>();
    diccionario.cortes.forEach((corte, i) => {
      if (vistos.has(corte.codigo))
        fallo(['cortes', i, 'codigo'], `Código repetido ${corte.codigo}`);
      vistos.add(corte.codigo);
      const { corteBase } = corte;
      if (corteBase !== null && (corteBase === corte.codigo || !porCodigo.has(corteBase))) {
        fallo(['cortes', i, 'corteBase'], `corteBase inexistente ${corteBase}`);
      }
      if (!delContrato.has(corte.codigo)) {
        fallo(['cortes', i, 'codigo'], `El corte no está en el contrato: ${corte.codigo}`);
      }
      // La app muestra mantenimiento y peinado de todo corte que el asesor pueda recomendar.
      if (
        corte.usoAsesor === 'recomendar' &&
        (!corte.mantenimientoSemanas || !corte.peinadoMinutos)
      ) {
        fallo(['cortes', i], `Ficha incompleta para la app: ${corte.codigo}`);
      }
    });
    diccionario.populares.forEach((pedido, i) => {
      if (porCodigo.get(pedido)?.usoAsesor !== 'recomendar') {
        fallo(['populares', i], `No es un corte recomendable: ${pedido}`);
      }
      if (diccionario.populares.indexOf(pedido) !== i) {
        fallo(['populares', i], `Popular repetido ${pedido}`);
      }
    });
    for (const delApp of delContrato) {
      if (!porCodigo.has(delApp)) fallo(['cortes'], `Falta el corte del contrato ${delApp}`);
    }
    for (const grupo of ['corto', 'medio', 'largo'] as const) {
      for (const pedido of diccionario.pruebaInicial[grupo]) {
        if (porCodigo.get(pedido)?.usoAsesor !== 'recomendar') {
          fallo(['pruebaInicial', grupo], `No es un corte recomendable: ${pedido}`);
        }
      }
    }
  });

export type Diccionario = z.infer<typeof esquemaDiccionario>;
export type CorteDiccionario = Diccionario['cortes'][number];

export const DICCIONARIO: Diccionario = esquemaDiccionario.parse(datos);

const CORTES_POR_CODIGO = new Map(DICCIONARIO.cortes.map((corte) => [corte.codigo, corte]));

export function cortePorCodigo(buscado: string): CorteDiccionario | undefined {
  return CORTES_POR_CODIGO.get(buscado);
}

// Los unicos que el asesor puede sugerir o simular; los de «catalogo» nunca.
export const CORTES_RECOMENDABLES: readonly CorteDiccionario[] = DICCIONARIO.cortes.filter(
  (corte) => corte.usoAsesor === 'recomendar',
);
