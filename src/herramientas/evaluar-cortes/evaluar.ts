// `npm run evaluar:cortes` (D-130): prueba el analisis y la simulacion con una foto real usando el
// mismo ProveedorGemini, las mismas instrucciones y el mismo saneamiento que la API. Herramienta
// local: no toca la base de datos ni los limites. Nada de lo que imprime lleva fotos, rutas ni la
// clave, y los mensajes de error ajenos no se muestran porque podrian traerlas.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

import { DateTime } from 'luxon';

import {
  CORTES_RECOMENDABLES,
  type CorteDiccionario,
  cortePorCodigo,
  DICCIONARIO,
  type TipoCabello,
} from '../../compartido/fichas-corte/diccionario';
import { tipoCabelloDe } from '../../compartido/fichas-corte/tipo-cabello';
import { tipoPorContenido } from '../../compartido/imagen-subida';
import {
  tipoCabelloUsado,
  VERSION_INSTRUCCIONES,
} from '../../compartido/proveedores-ia/instrucciones-asesor';
import type {
  FotoAsesorEstilo,
  ProveedorAsesorEstilo,
} from '../../compartido/proveedores-ia/proveedor';
import {
  ErrorGemini,
  type MotivoFalloGemini,
  type RazonamientoImagen,
  type UsoGemini,
} from '../../compartido/proveedores-ia/proveedor-gemini';
import {
  esquemaSalidaAsesorEstilos,
  esquemaSalidaPruebatelo,
} from '../../compartido/proveedores-ia/salida';
import { ahora } from '../../compartido/reloj';
import { filtrarEstilosRecomendados } from '../../modulos/asesor/recomendaciones';
import { dentroDeRepositorio, prepararFoto } from './archivos';
import {
  type DatosInforme,
  type FotoUsada,
  generarInforme,
  type ResultadoAnalisis,
  type ResultadoCorte,
} from './informe';
import { AYUDA, ErrorUso, leerOpciones, type Opciones } from './opciones';

// Tiempo propio por llamada, mas largo que el de la API para poder medir cuanto tarda de verdad.
export const TIEMPO_MAXIMO_EVALUACION_MS = 60_000;

export interface Dependencias {
  argv: readonly string[];
  entorno: { NODE_ENV?: string | undefined };
  configuracion: {
    IA_PROVEEDOR: 'simulado' | 'gemini';
    GEMINI_MODELO: string;
    GEMINI_MODELO_IMAGEN: string;
    IA_TIEMPO_MAXIMO_MS: number;
  };
  // Carpeta donde se crea una subcarpeta por ejecucion.
  carpetaBase: string;
  // Desde donde se resuelven las rutas relativas de --foto y --perfil.
  directorioActual: string;
  escribir: (linea: string) => void;
  crearProveedor: (
    alUsar: (uso: UsoGemini) => void,
    modeloImagen: string,
    razonamiento: RazonamientoImagen | null,
  ) => ProveedorAsesorEstilo;
}

const MOTIVOS: Record<MotivoFalloGemini, string> = {
  tiempo: `Tiempo agotado (${TIEMPO_MAXIMO_EVALUACION_MS / 1000} s)`,
  seguridad: 'Bloqueado por seguridad',
  sin_imagen: 'Gemini no devolvió una imagen',
  cuota: 'Cuota agotada',
  clave: 'Clave no válida o sin permiso',
  servicio: 'Error del servicio',
};

// Con estos, seguir solo acumularia fallos.
const DETIENEN = new Set<MotivoFalloGemini>(['cuota', 'clave']);
const DETENIDA = 'No se intentó: la tanda se detuvo';
// D-133: con --razonamiento, un 400 antes de la primera imagen es el modelo que no lo admite.
const SALTADA = 'Google rechazó la solicitud con razonamiento (400): variante saltada';

class SalidaNoValida extends Error {}

interface Fallo {
  texto: string;
  detiene: boolean;
  rechazo: boolean;
}

function describirFallo(error: unknown): Fallo {
  if (error instanceof ErrorGemini) {
    const { codigoHttp, estadoGoogle } = error.detalle;
    const codigo = [codigoHttp, estadoGoogle].filter((parte) => parte !== null).join(' ');
    return {
      texto: codigo ? `${MOTIVOS[error.motivo]} (${codigo})` : MOTIVOS[error.motivo],
      detiene: DETIENEN.has(error.motivo),
      rechazo: error.motivo === 'servicio' && codigoHttp === 400,
    };
  }
  const texto = error instanceof SalidaNoValida ? error.message : 'Respuesta no válida de Gemini';
  return { texto, detiene: false, rechazo: false };
}

type Medida<T> = { duracionMs: number } & (
  { valor: T; fallo: null } | { valor: null; fallo: Fallo }
);

async function medir<T>(llamada: () => Promise<T>): Promise<Medida<T>> {
  const inicio = performance.now();
  const transcurrido = () => Math.round(performance.now() - inicio);
  try {
    const valor = await llamada();
    return { valor, fallo: null, duracionMs: transcurrido() };
  } catch (error) {
    return { valor: null, fallo: describirFallo(error), duracionMs: transcurrido() };
  }
}

async function analizar(proveedor: ProveedorAsesorEstilo, fotos: readonly FotoAsesorEstilo[]) {
  const salida = await proveedor.analizarEstilos({
    fotos,
    estilos: CORTES_RECOMENDABLES.map(({ codigo, nombre }) => ({
      codigo,
      nombre,
      descripcion: '',
    })),
  });
  const resultado = esquemaSalidaAsesorEstilos.safeParse(salida);
  if (!resultado.success) throw new SalidaNoValida('Gemini devolvió una salida fuera del esquema');
  if (!resultado.data.imagenUtil) {
    throw new SalidaNoValida('No encontró un solo rostro reconocible en la foto');
  }
  const recomendables = new Set(CORTES_RECOMENDABLES.map((corte) => corte.codigo));
  const filtradas = filtrarEstilosRecomendados(
    resultado.data.recomendaciones,
    (codigo): codigo is string => recomendables.has(codigo),
    (codigo) => cortePorCodigo(codigo)?.indicacionBarbero ?? '',
  );
  const nombreDe = (codigo: string) => cortePorCodigo(codigo)?.nombre ?? codigo;
  const elegidos = filtradas.elegidas.map(({ codigoEstilo, motivo, indicacionBarbero }) => ({
    codigo: codigoEstilo,
    nombre: nombreDe(codigoEstilo),
    motivo,
    indicacionBarbero,
  }));
  // D-134: todo lo que propuso la IA, y por que la API quitaria cada una.
  const candidatas = resultado.data.recomendaciones.map(({ codigoEstilo, cambio }, indice) => {
    const codigo = codigoEstilo.trim().toLowerCase();
    return {
      codigo,
      nombre: nombreDe(codigo),
      cambio,
      descarte: filtradas.motivos[indice] ?? null,
    };
  });
  const { formaRostro, tipoCabello, largoCabello, notas } = resultado.data.rasgos;
  return {
    elegidos,
    candidatas,
    corteActual: resultado.data.corteActual ?? null,
    rasgos: { formaRostro, tipoCabello, largoCabello, ...(notas ? { notas } : {}) },
  };
}

async function simular(
  proveedor: ProveedorAsesorEstilo,
  imagen: Buffer,
  corte: { codigo: string; nombre: string },
  tipoCabello: TipoCabello | null,
) {
  const salida = await proveedor.generarPruebatelo({
    imagen,
    tipoMime: 'image/jpeg',
    estilo: { codigo: corte.codigo, nombre: corte.nombre, descripcion: '' },
    tipoCabello,
  });
  const resultado = esquemaSalidaPruebatelo.safeParse(salida);
  if (!resultado.success || tipoPorContenido(resultado.data.imagen) !== resultado.data.tipoMime) {
    throw new SalidaNoValida('Gemini devolvió algo que no es una imagen válida');
  }
  return resultado.data;
}

async function leerFotos(opciones: Opciones, directorio: string) {
  const leer = async (ruta: string, opcion: string) => {
    try {
      return await prepararFoto(resolve(directorio, ruta));
    } catch {
      throw new ErrorUso(`No pude leer la foto de ${opcion} (usa JPEG o PNG)`);
    }
  };
  const frente = await leer(opciones.foto, '--foto');
  const perfil = opciones.perfil === null ? null : await leer(opciones.perfil, '--perfil');
  return { frente, perfil };
}

// Como la app (D-131): cada corte usa su vista; sin foto de perfil, siempre la de frente.
function fotoDe(corte: CorteDiccionario, opciones: Opciones): FotoUsada {
  const vista = opciones.vista ?? corte.vistaSimulacion;
  return vista === 'perfil' && opciones.perfil !== null ? 'perfil' : 'frente';
}

function anunciar(dependencias: Dependencias, opciones: Opciones, modeloImagen: string): void {
  const { configuracion, escribir } = dependencias;
  const { cortes, analisis } = opciones;
  escribir(`Diccionario ${DICCIONARIO.version} · instrucciones ${VERSION_INSTRUCCIONES}`);
  if (analisis) {
    escribir(
      `Análisis: ${configuracion.GEMINI_MODELO}, ${CORTES_RECOMENDABLES.length} cortes, 1 llamada`,
    );
  }
  if (cortes.length > 0) {
    escribir(`Imágenes: ${modeloImagen}`);
    escribir(`Razonamiento de la imagen: ${opciones.razonamiento ?? 'sin pedir'}`);
    for (const corte of cortes) {
      escribir(
        `  - ${corte.codigo} (${corte.nombre}), desde la foto de ${fotoDe(corte, opciones)}`,
      );
    }
    const sinOpcion = analisis
      ? 'el que vea el análisis'
      : 'sin indicar: el pedido va sin esa frase';
    escribir(`Tipo de cabello: ${opciones.cabello ?? sinOpcion}`);
  }
  escribir(`Llamadas a Gemini: ${cortes.length + (analisis ? 1 : 0)}`);
}

async function ejecutar(dependencias: Dependencias): Promise<number> {
  const { entorno, configuracion, carpetaBase, directorioActual, escribir } = dependencias;
  if (entorno.NODE_ENV === 'production') {
    escribir('evaluar:cortes es una herramienta local: no corre en producción.');
    return 1;
  }
  if (configuracion.IA_PROVEEDOR !== 'gemini') {
    escribir('evaluar:cortes necesita IA_PROVEEDOR=gemini.');
    return 1;
  }
  const opciones = leerOpciones(dependencias.argv);
  if (await dentroDeRepositorio(carpetaBase)) {
    escribir('No se escriben fotos dentro de un repositorio: revisa la carpeta de resultados.');
    return 1;
  }
  const fotos = await leerFotos(opciones, directorioActual);
  const modeloImagen = opciones.modeloImagen ?? configuracion.GEMINI_MODELO_IMAGEN;
  anunciar(dependencias, opciones, modeloImagen);
  if (!opciones.confirmar) {
    escribir('No se llamó a nadie. Agrega --confirmar para ejecutar.');
    return 0;
  }

  const fecha = DateTime.fromJSDate(ahora()).toFormat('yyyy-MM-dd_HH-mm-ss');
  const carpeta = join(carpetaBase, fecha);
  // Solo el dueño puede leer las fotos; la ultima carpeta nunca pisa otra ejecucion.
  await mkdir(carpetaBase, { recursive: true, mode: 0o700 });
  await mkdir(carpeta, { mode: 0o700 });
  const guardar = (nombre: string, contenido: string | Buffer) =>
    writeFile(join(carpeta, nombre), contenido, { mode: 0o600 });
  await guardar('original-frente.jpg', fotos.frente);
  if (fotos.perfil) await guardar('original-perfil.jpg', fotos.perfil);

  const resultados: ResultadoCorte[] = [];
  const informe: DatosInforme = {
    fecha,
    versionDiccionario: DICCIONARIO.version,
    versionInstrucciones: VERSION_INSTRUCCIONES,
    modeloAnalisis: configuracion.GEMINI_MODELO,
    modeloImagen,
    razonamiento: opciones.razonamiento,
    limiteAppMs: configuracion.IA_TIEMPO_MAXIMO_MS,
    criterios: DICCIONARIO.evaluacion.criterios,
    aprobar: DICCIONARIO.evaluacion.aprobar,
    analisis: null,
    cortes: resultados,
  };
  // Se reescribe tras cada llamada: si se corta a la mitad, queda lo ya hecho.
  const volcar = async () => {
    await guardar('informe.html', generarInforme(informe));
    await guardar('resultados.json', resumenJson(informe));
  };

  let uso: UsoGemini | null = null;
  const proveedor = dependencias.crearProveedor(
    (nuevo) => (uso = nuevo),
    modeloImagen,
    opciones.razonamiento,
  );
  // Los tokens de la ultima llamada, si llego a responder.
  const conTokens = async <T>(llamada: () => Promise<T>) => {
    uso = null;
    const medida = await medir(llamada);
    return { ...medida, tokens: uso as UsoGemini | null };
  };
  let detenida = false;
  let saltada = false;

  if (opciones.analisis) {
    escribir('Analizando…');
    const entrada: FotoAsesorEstilo[] = [
      { rol: 'frente', imagen: fotos.frente, tipoMime: 'image/jpeg' },
    ];
    if (fotos.perfil) {
      entrada.push({ rol: 'perfil', imagen: fotos.perfil, tipoMime: 'image/jpeg' });
    }
    const { valor, fallo, duracionMs, tokens } = await conTokens(() =>
      analizar(proveedor, entrada),
    );
    const analisis: ResultadoAnalisis = {
      fotos: fotos.perfil ? 'frente y perfil' : 'frente',
      duracionMs,
      tokens,
      rasgos: valor?.rasgos ?? null,
      elegidos: valor?.elegidos ?? [],
      corteActual: valor?.corteActual ?? null,
      candidatas: valor?.candidatas ?? [],
      error: fallo?.texto ?? null,
    };
    informe.analisis = analisis;
    detenida = fallo?.detiene ?? false;
    escribir(`  ${fallo ? fallo.texto : analisis.elegidos.map((el) => el.codigo).join(', ')}`);
    await volcar();
  }

  // --cabello manda; sin el, el que vio el analisis, convertido igual que en la app.
  const cabello = opciones.cabello ?? tipoCabelloDe(informe.analisis?.rasgos?.tipoCabello);
  if (opciones.analisis && opciones.cortes.length > 0) {
    escribir(`Tipo de cabello para las imágenes: ${cabello ?? 'sin indicar'}`);
  }
  for (const [indice, corte] of opciones.cortes.entries()) {
    const usada = fotoDe(corte, opciones);
    const base = { corte, foto: usada, tipoCabello: tipoCabelloUsado(corte, cabello) };
    if (detenida) {
      const error = saltada ? SALTADA : DETENIDA;
      resultados.push({ ...base, duracionMs: null, tokens: null, archivo: null, error });
      continue;
    }
    escribir(`${indice + 1}/${opciones.cortes.length} ${corte.codigo}…`);
    const { valor, fallo, duracionMs, tokens } = await conTokens(() =>
      simular(
        proveedor,
        usada === 'perfil' && fotos.perfil ? fotos.perfil : fotos.frente,
        corte,
        base.tipoCabello,
      ),
    );
    let archivo: string | null = null;
    if (valor) {
      archivo = `${corte.codigo}.${valor.tipoMime === 'image/png' ? 'png' : 'jpg'}`;
      await guardar(archivo, valor.imagen);
    }
    saltada =
      opciones.razonamiento !== null &&
      Boolean(fallo?.rechazo) &&
      resultados.every((previo) => previo.error !== null);
    const error = saltada ? SALTADA : (fallo?.texto ?? null);
    resultados.push({ ...base, duracionMs, tokens, archivo, error });
    detenida = saltada || (fallo?.detiene ?? false);
    escribir(`  ${error ?? `lista en ${(duracionMs / 1000).toFixed(1)} s`}`);
    await volcar();
  }
  await volcar();

  escribir(`Resultados en la carpeta ${fecha} de evaluacion-cortes: abre informe.html.`);
  escribir('Al terminar, borra esas fotos y resultados.');
  // Saltar una variante no es un fallo de la herramienta: las demas ejecuciones siguen.
  if (saltada) return 0;
  if (detenida) {
    escribir('La tanda se detuvo: revisa la cuota o la clave.');
    return 1;
  }
  const algoSalio =
    resultados.some((resultado) => !resultado.error) || informe.analisis?.error === null;
  return algoSalio ? 0 : 1;
}

// Sin rutas, sin la clave y sin imagenes dentro.
function resumenJson(informe: DatosInforme): string {
  const { analisis } = informe;
  const resumen = {
    fecha: informe.fecha,
    versionDiccionario: informe.versionDiccionario,
    versionInstrucciones: informe.versionInstrucciones,
    modeloAnalisis: informe.modeloAnalisis,
    modeloImagen: informe.modeloImagen,
    razonamiento: informe.razonamiento,
    analisis: analisis && {
      foto: analisis.fotos,
      duracionMs: analisis.duracionMs,
      tokens: analisis.tokens,
      corteActual: analisis.corteActual,
      candidatas: analisis.candidatas.map(({ codigo, cambio, descarte }) => ({
        codigo,
        cambio,
        descarte,
      })),
      elegidos: analisis.elegidos.map((elegido) => elegido.codigo),
      error: analisis.error,
    },
    cortes: informe.cortes.map(({ corte, foto, tipoCabello, duracionMs, tokens, error }) => ({
      corte: corte.codigo,
      foto,
      tipoCabello,
      duracionMs,
      tokens,
      error,
    })),
  };
  return `${JSON.stringify(resumen, null, 2)}\n`;
}

export async function evaluarCortes(dependencias: Dependencias): Promise<number> {
  try {
    return await ejecutar(dependencias);
  } catch (error) {
    if (error instanceof ErrorUso) {
      dependencias.escribir(`${error.message}\n\n${AYUDA}`);
    } else {
      // Solo el codigo (EACCES, ENOSPC…): el mensaje trae la ruta.
      const codigo = (error as NodeJS.ErrnoException).code ?? 'error desconocido';
      dependencias.escribir(`No se pudo completar la evaluación (${codigo}).`);
    }
    return 1;
  }
}
