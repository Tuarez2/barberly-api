// Opciones de `npm run evaluar:cortes` (D-130). Ningun mensaje repite una ruta.
import { parseArgs } from 'node:util';

import {
  type CorteDiccionario,
  cortePorCodigo,
  DICCIONARIO,
  type TipoCabello,
  TIPOS_CABELLO,
} from '../../compartido/fichas-corte/diccionario';
import type { RazonamientoImagen } from '../../compartido/proveedores-ia/proveedor-gemini';
import { MODELO_DE_IMAGEN } from '../../compartido/proveedores-ia/variables';

export const MAXIMO_IMAGENES = 12;

// Con «-s --logs-max=0», npm no repite la ruta de la foto en la consola ni la apunta en sus logs.
export const AYUDA = `Uso: npm run -s --logs-max=0 evaluar:cortes -- --foto <ruta> [opciones]
  --foto <ruta>          Foto de frente (obligatoria)
  --perfil <ruta>        Foto de perfil: cada corte usa la vista que dice el diccionario
  --vista <vista>        frente o perfil, para todos los cortes (perfil pide --perfil)
  --cortes <a,b,c>       Códigos del diccionario (máximo ${MAXIMO_IMAGENES})
  --grupo <grupo>        corto, medio o largo: el largo que YA tiene la persona de la foto
  --analisis             Una llamada de análisis con todos los cortes recomendables
  --cabello <tipo>       liso, ondulado, rizado o afro; sin esto, el que vea --analisis
  --modelo-imagen <m>    Otro modelo de imagen (-image o gemini-nano-banana-…) para esta ejecución
  --razonamiento <n>     minimo o alto para el modelo de imagen; sin esto, no se pide
  --confirmar            Sin esto no se llama a nadie`;

// Error de como se llamo al comando: su mensaje se muestra tal cual.
export class ErrorUso extends Error {}

export interface Opciones {
  foto: string;
  perfil: string | null;
  // null: la de cada corte.
  vista: 'frente' | 'perfil' | null;
  cortes: CorteDiccionario[];
  analisis: boolean;
  confirmar: boolean;
  // null: el que vea el analisis o, sin analisis, ninguno.
  cabello: TipoCabello | null;
  // null: el de GEMINI_MODELO_IMAGEN.
  modeloImagen: string | null;
  // null: no se manda nada (D-133).
  razonamiento: RazonamientoImagen | null;
}

function leerArgumentos(argv: readonly string[]) {
  try {
    return parseArgs({
      args: [...argv],
      options: {
        foto: { type: 'string' },
        perfil: { type: 'string' },
        vista: { type: 'string' },
        cortes: { type: 'string' },
        grupo: { type: 'string' },
        cabello: { type: 'string' },
        'modelo-imagen': { type: 'string' },
        razonamiento: { type: 'string' },
        analisis: { type: 'boolean', default: false },
        confirmar: { type: 'boolean', default: false },
      },
    }).values;
  } catch {
    // El mensaje de parseArgs repite lo escrito, que puede ser una ruta.
    throw new ErrorUso('Hay una opción desconocida o sin valor');
  }
}

function codigosPedidos(cortes: string | undefined, grupo: string | undefined): string[] {
  if (cortes !== undefined && grupo !== undefined) {
    throw new ErrorUso('Usa --cortes o --grupo, no los dos');
  }
  if (grupo !== undefined) {
    if (grupo !== 'corto' && grupo !== 'medio' && grupo !== 'largo') {
      throw new ErrorUso('--grupo debe ser corto, medio o largo');
    }
    return DICCIONARIO.pruebaInicial[grupo];
  }
  const lista = (cortes ?? '')
    .split(',')
    .map((codigo) => codigo.trim().toLowerCase())
    .filter((codigo) => codigo !== '');
  if (cortes !== undefined && lista.length === 0) throw new ErrorUso('--cortes está vacío');
  return [...new Set(lista)];
}

// La regla de la configuracion, y solo caracteres de nombre de modelo: el valor va en la URL de
// Google y en el informe, asi que ahi nunca cabe una ruta.
function leerModeloImagen(modelo: string | undefined): string | null {
  if (modelo === undefined) return null;
  if (!/^[a-z0-9._-]{1,80}$/i.test(modelo) || !MODELO_DE_IMAGEN.test(modelo)) {
    throw new ErrorUso(
      '--modelo-imagen debe ser un modelo de imagen (termina en -image o es gemini-nano-banana-…)',
    );
  }
  return modelo;
}

function leerRazonamiento(razonamiento: string | undefined): RazonamientoImagen | null {
  if (razonamiento === undefined) return null;
  if (razonamiento !== 'minimo' && razonamiento !== 'alto') {
    throw new ErrorUso('--razonamiento debe ser minimo o alto');
  }
  return razonamiento;
}

function leerCabello(cabello: string | undefined): TipoCabello | null {
  if (cabello === undefined) return null;
  const tipo = TIPOS_CABELLO.find((uno) => uno === cabello);
  if (!tipo) throw new ErrorUso('--cabello debe ser liso, ondulado, rizado o afro');
  return tipo;
}

function leerVista(vista: string | undefined, hayPerfil: boolean): Opciones['vista'] {
  if (vista === undefined) return null;
  if (vista !== 'frente' && vista !== 'perfil') {
    throw new ErrorUso('--vista debe ser frente o perfil');
  }
  if (vista === 'perfil' && !hayPerfil) throw new ErrorUso('--vista perfil pide --perfil');
  return vista;
}

export function leerOpciones(argv: readonly string[]): Opciones {
  const valores = leerArgumentos(argv);
  if (!valores.foto) throw new ErrorUso('Falta --foto');
  const codigos = codigosPedidos(valores.cortes, valores.grupo);
  if (codigos.length === 0 && !valores.analisis) {
    throw new ErrorUso('Indica --cortes, --grupo o --analisis');
  }
  if (codigos.length > MAXIMO_IMAGENES) {
    throw new ErrorUso(`Máximo ${MAXIMO_IMAGENES} imágenes por ejecución`);
  }
  const cortes = codigos.map((codigo) => {
    const corte = cortePorCodigo(codigo);
    // El codigo se repite solo si tiene forma de codigo, nunca si parece una ruta.
    const nombrado = /^[a-z0-9-]{1,40}$/.test(codigo) ? `«${codigo}»` : 'indicado';
    if (!corte) throw new ErrorUso(`El corte ${nombrado} no existe en el diccionario`);
    if (corte.usoAsesor !== 'recomendar') {
      throw new ErrorUso(`El corte ${nombrado} es de catálogo: no se recomienda ni se simula`);
    }
    return corte;
  });
  return {
    foto: valores.foto,
    perfil: valores.perfil ?? null,
    vista: leerVista(valores.vista, Boolean(valores.perfil)),
    cortes,
    analisis: valores.analisis,
    confirmar: valores.confirmar,
    cabello: leerCabello(valores.cabello),
    modeloImagen: leerModeloImagen(valores['modelo-imagen']),
    razonamiento: leerRazonamiento(valores.razonamiento),
  };
}
