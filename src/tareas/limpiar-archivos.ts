// Limpieza horaria de fotos de referencia (T8.25, RN-20, RN-27, RN-31, RN-AGE-A, §8.7, D-22, D-60).
// Funcion pura llamada por el trabajo `limpiar-archivos` de pg-boss (0 * * * * UTC). Dos fases:
//  1. Reclamo: citas PENDIENTE o CONFIRMADA con foto y terminaEn < ahora - 7 dias. Se pone la columna
//     en null (se confirma sola) y solo con count === 1 se elimina el archivo.
//  2. Barrido de citas/: borra claves de citas inexistentes, finales o vencidas que ya no coinciden
//     con la columna. Activas no vencidas: nunca. Maximo `limiteBarrido` borrados por ejecucion.
// Un candado de asesoria (pg_try_advisory_xact_lock) evita ejecuciones simultaneas.
import { DateTime } from 'luxon';

import { almacenArchivos } from '../compartido/almacen-archivos';
import { baseDatos } from '../compartido/base-datos';
import { citaDeClave, codigoDeError } from '../compartido/claves-archivos';
import { registro } from '../compartido/registro';
import { ahora } from '../compartido/reloj';

export const LIMITE_BARRIDO_POR_EJECUCION = 500;
const DIAS_RETENCION_FOTO = 7;
const CLAVE_CANDADO = 8_025_001;
const TAMANO_LOTE = 200;
const TIEMPO_MAXIMO_MS = 10 * 60_000;
// Margen para cerrar antes de que venza la transaccion; se mide con el reloj real, no con ahora().
const TIEMPO_CORTE_MS = 8 * 60_000;
const TOPE_RECLAMOS = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ESTADOS_ACTIVOS = ['PENDIENTE', 'CONFIRMADA'] as const;

export interface ResultadoLimpiarArchivos {
  vencidas: number;
  huerfanas: number;
  fallidas: number;
  noReconocidas: number;
}

export interface OpcionesLimpiarArchivos {
  limiteBarrido?: number;
}

export async function limpiarArchivos(
  opciones: OpcionesLimpiarArchivos = {},
): Promise<ResultadoLimpiarArchivos> {
  const limiteBarrido = opciones.limiteBarrido ?? LIMITE_BARRIDO_POR_EJECUCION;
  const resultado: ResultadoLimpiarArchivos = {
    vencidas: 0,
    huerfanas: 0,
    fallidas: 0,
    noReconocidas: 0,
  };

  try {
    // Toda la ejecucion corre bajo el candado; las actualizaciones usan baseDatos para confirmarse solas.
    await baseDatos.$transaction(
      async (tx) => {
        const filas = await tx.$queryRaw<{ obtenido: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(${CLAVE_CANDADO}::bigint) AS obtenido`;
        if (filas[0]?.obtenido !== true) return;

        const corte = DateTime.fromJSDate(ahora(), { zone: 'utc' })
          .minus({ days: DIAS_RETENCION_FOTO })
          .toJSDate();
        const intentadas = new Set<string>();
        const limiteTiempo = Date.now() + TIEMPO_CORTE_MS;

        const cortadaFase1 = await reclamarVencidas(corte, intentadas, resultado, limiteTiempo);
        const barrido = await barrer(corte, intentadas, limiteBarrido, resultado, limiteTiempo);

        registro.info(
          {
            tarea: 'limpiar-archivos',
            vencidas: resultado.vencidas,
            huerfanas: resultado.huerfanas,
            fallidas: resultado.fallidas,
            noReconocidas: resultado.noReconocidas,
            topeAlcanzado: barrido.tope,
            cortadaPorTiempo: cortadaFase1 || barrido.cortada,
          },
          'Limpieza de archivos terminada',
        );
      },
      { maxWait: 10_000, timeout: TIEMPO_MAXIMO_MS },
    );
  } catch (error) {
    // Sin el mensaje original: puede traer rutas del almacen o de disco (SEG-14, RN-27).
    throw new Error(`limpiar-archivos fallo: ${codigoDeError(error)}`);
  }

  return resultado;
}

async function eliminarArchivo(
  clave: string,
  citaId: string | null,
  resultado: ResultadoLimpiarArchivos,
): Promise<boolean> {
  try {
    await almacenArchivos().eliminar(clave);
    return true;
  } catch (error) {
    resultado.fallidas++;
    registro.warn(
      { citaId, error: codigoDeError(error) },
      'No se pudo eliminar la foto de referencia; se reintentara en la siguiente hora',
    );
    return false;
  }
}

async function reclamarVencidas(
  corte: Date,
  intentadas: Set<string>,
  resultado: ResultadoLimpiarArchivos,
  limiteTiempo: number,
): Promise<boolean> {
  const citas = await baseDatos.cita.findMany({
    where: {
      estado: { in: [...ESTADOS_ACTIVOS] },
      archivoFotoReferencia: { not: null },
      terminaEn: { lt: corte },
    },
    select: { id: true, estado: true, archivoFotoReferencia: true },
    orderBy: { terminaEn: 'asc' },
    take: TOPE_RECLAMOS,
  });

  for (const cita of citas) {
    if (Date.now() >= limiteTiempo) return true;
    const clave = cita.archivoFotoReferencia;
    if (clave === null) continue;
    const { count } = await baseDatos.cita.updateMany({
      where: { id: cita.id, archivoFotoReferencia: clave, estado: cita.estado },
      data: { archivoFotoReferencia: null },
    });
    if (count !== 1) continue;
    intentadas.add(clave);
    if (await eliminarArchivo(clave, cita.id, resultado)) resultado.vencidas++;
  }
  return false;
}

// tope: se alcanzo el limite de borrados; cortada: se corto por tiempo.
async function barrer(
  corte: Date,
  intentadas: Set<string>,
  limiteBarrido: number,
  resultado: ResultadoLimpiarArchivos,
  limiteTiempo: number,
): Promise<{ tope: boolean; cortada: boolean }> {
  const claves = (await almacenArchivos().listar('citas/')).filter((c) => !intentadas.has(c));

  const reconocidas: { clave: string; citaId: string }[] = [];
  for (const clave of claves) {
    const citaId = citaDeClave(clave);
    if (citaId === null || !UUID.test(citaId)) {
      resultado.noReconocidas++;
      continue;
    }
    reconocidas.push({ clave, citaId: citaId.toLowerCase() });
  }

  let borrados = 0;
  for (let i = 0; i < reconocidas.length; i += TAMANO_LOTE) {
    const lote = reconocidas.slice(i, i + TAMANO_LOTE);
    const citas = await baseDatos.cita.findMany({
      where: { id: { in: lote.map((l) => l.citaId) } },
      select: { id: true, estado: true, terminaEn: true, archivoFotoReferencia: true },
    });
    const porId = new Map(citas.map((c) => [c.id, c]));

    for (const { clave, citaId } of lote) {
      const cita = porId.get(citaId);
      if (cita !== undefined) {
        const activa = (ESTADOS_ACTIVOS as readonly string[]).includes(cita.estado);
        if (activa && cita.terminaEn >= corte) continue;
        // Cita final: se borra aunque la clave coincida con la columna (dato antiguo, RN-31).
        if (activa && cita.archivoFotoReferencia === clave) continue;
      }
      if (Date.now() >= limiteTiempo) return { tope: false, cortada: true };
      if (borrados >= limiteBarrido) return { tope: true, cortada: false };
      borrados++;
      if (await eliminarArchivo(clave, citaId, resultado)) resultado.huerfanas++;
    }
  }
  return { tope: false, cortada: false };
}
