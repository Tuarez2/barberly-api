// Resumen semanal del propietario (E5.C, T6.6, IA-12, RN-EST-E, D-85). Corre cada hora en punto
// UTC (`0 * * * *`); para cada barberia activa con RESUMEN_IA en su plan, el lunes desde las 07:00
// locales resume la semana anterior (lunes a domingo locales):
// 1. Reclama la semana insertando la fila GENERANDO (unico barberiaId + semanaInicio, ON CONFLICT DO
//    NOTHING): como maximo 1 llamada a la IA por barberia y semana. Una fila GENERANDO de mas de
//    15 min (p. ej. el proceso cayo) se completa con plantilla sin volver a llamar, cualquier dia.
// 2. Calcula los agregados con las mismas funciones del panel (obtenerEstadisticas y obtenerDemanda).
// 3. Llama a ProveedorIaAsistida (plazo IA_SUGERENCIA_TIEMPO_MAXIMO_MS) sin consumir el limite mensual
//    ni registrar UsoIaAsistida. Al prompt van solo agregados; los nombres de barberos y servicios pasan
//    por limpiarTextoPlanoIa. Si la IA falla, vence, la salida no valida o la semana no tuvo citas,
//    guarda una plantilla. Nunca bloquea nada.
// 4. Al quedar LISTO avisa a los propietarios ACTIVO solo en la bandeja del panel (sin push, D-84).
// Funcion pura probada con `fijarAhora` sin arrancar pg-boss (D-22).
import { DateTime } from 'luxon';

import { baseDatos } from '../compartido/base-datos';
import type {
  ConsultaEstadisticas,
  DemandaEstadisticas,
  Estadisticas,
} from '../compartido/contrato';
import { llamarProveedorIaAsistida } from '../compartido/ia-asistida';
import { funcionalidadDisponible } from '../compartido/plan';
import {
  type EntradaResumenSemanal,
  proveedorIaAsistida,
} from '../compartido/proveedores-ia/ia-asistida';
import {
  esquemaSalidaResumenSemanal,
  limpiarTextoPlanoIa,
  MAXIMO_RECOMENDACION_RESUMEN,
  MAXIMO_TEXTO_RESUMEN,
} from '../compartido/proveedores-ia/salida-asistida';
import { registro } from '../compartido/registro';
import { ahora } from '../compartido/reloj';
import { Prisma } from '../generado/prisma/client';
import { obtenerDemanda, obtenerEstadisticas } from '../modulos/estadisticas/servicio';

const HORA_LOCAL_INICIO = 7;
const PLAZO_GENERANDO_MS = 15 * 60_000;
const MAXIMO_NOMBRE = 60;
const MAXIMO_BARBEROS = 10;
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

export interface ResultadoResumirSemana {
  conIa: number;
  conPlantilla: number;
}

interface Contenido {
  origen: 'IA' | 'PLANTILLA';
  texto: string;
  recomendacion: string;
  datos: EntradaResumenSemanal;
}

function fechaLarga(fecha: string): string {
  const dia = DateTime.fromISO(fecha);
  return `${dia.day} de ${MESES[dia.month - 1]}`;
}

function etiquetaSemana(desde: string, hasta: string): string {
  const a = DateTime.fromISO(desde);
  const b = DateTime.fromISO(hasta);
  return a.month === b.month
    ? `${a.day} al ${fechaLarga(hasta)}`
    : `${fechaLarga(desde)} al ${fechaLarga(hasta)}`;
}

// Reclama la semana: solo quien inserta la fila llama a la IA.
async function reclamarSemana(
  barberiaId: string,
  semanaInicio: string,
  instante: Date,
): Promise<string | null> {
  const filas = await baseDatos.$queryRaw<{ id: string }[]>`
    INSERT INTO resumenes_semanales (id, "barberiaId", "semanaInicio", estado, "creadoEn", "actualizadoEn")
    VALUES (gen_random_uuid(), ${barberiaId}::uuid, ${semanaInicio}::date, 'GENERANDO', ${instante}, ${instante})
    ON CONFLICT ("barberiaId", "semanaInicio") DO NOTHING
    RETURNING id::text AS id
  `;
  return filas[0]?.id ?? null;
}

// Solo agregados, con los nombres limpiados (nunca clientes ni telefonos).
export function entradaResumen(
  desde: string,
  hasta: string,
  estadisticas: Estadisticas,
  demanda: DemandaEstadisticas,
): EntradaResumenSemanal {
  const { tarjetas, ingresos } = estadisticas;
  const ocupacionPorBarbero = new Map(
    demanda.ocupacion.porBarbero.map((fila) => [fila.barberoId, fila.ocupacion]),
  );
  const pico = demanda.mapaCalor.reduce<DemandaEstadisticas['mapaCalor'][number] | null>(
    (mejor, celda) => (celda.citas > (mejor?.citas ?? 0) ? celda : mejor),
    null,
  );
  return {
    semana: { desde, hasta },
    ingresos: {
      actual: tarjetas.ingresos.actual,
      anterior: tarjetas.ingresos.anterior,
      variacionPorcentaje: tarjetas.ingresos.variacion,
    },
    citasCompletadas: { actual: tarjetas.citas.actual, anterior: tarjetas.citas.anterior },
    ocupacionPorcentaje: {
      actual: tarjetas.ocupacion.actual,
      anterior: tarjetas.ocupacion.anterior,
    },
    ticketPromedio: tarjetas.ticketPromedio.actual,
    barberos: ingresos.porBarbero.slice(0, MAXIMO_BARBEROS).map((fila) => ({
      nombre: limpiarTextoPlanoIa(fila.nombreVisible, MAXIMO_NOMBRE) ?? 'Barbero',
      ingresos: fila.total,
      ocupacionPorcentaje: ocupacionPorBarbero.get(fila.barberoId) ?? 0,
    })),
    servicios: demanda.servicios.masSolicitados.map((fila) => ({
      nombre: limpiarTextoPlanoIa(fila.nombre, MAXIMO_NOMBRE) ?? 'Servicio',
      citas: fila.citas,
    })),
    horaPico: pico
      ? {
          dia: DIAS[pico.diaSemana - 1] ?? '',
          hora: `${String(pico.hora).padStart(2, '0')}:00`,
          citas: pico.citas,
        }
      : null,
    cancelaciones: demanda.cancelaciones.total,
    ausencias: demanda.ausencias,
    clientesNuevos: demanda.clientes.nuevos,
    consultasAsesor: demanda.asesor.consultas,
  };
}

const semanaSinCitas = (estadisticas: Estadisticas, demanda: DemandaEstadisticas) =>
  estadisticas.tarjetas.citas.actual === 0 &&
  demanda.mapaCalor.length === 0 &&
  demanda.cancelaciones.total === 0 &&
  demanda.ausencias === 0;

const plural = (cantidad: number, singular: string, varios: string) =>
  `${cantidad} ${cantidad === 1 ? singular : varios}`;

// Resumen determinista, sin IA (RN-EST-E).
export function plantillaResumen(
  datos: EntradaResumenSemanal,
  sinCitas: boolean,
): { texto: string; recomendacion: string } {
  const semana = etiquetaSemana(datos.semana.desde, datos.semana.hasta);
  if (sinCitas) {
    return {
      texto: `La semana del ${semana} no tuvo citas.`,
      recomendacion:
        'Revisa que tus horarios estén publicados y comparte el enlace de tu barbería para recibir reservas.',
    };
  }
  const variacion = datos.ingresos.variacionPorcentaje;
  const comparacion =
    variacion === null
      ? ''
      : ` (${variacion > 0 ? '+' : ''}${variacion} % frente a la semana anterior)`;
  const pico = datos.horaPico
    ? ` y la hora con más demanda fue el ${datos.horaPico.dia} a las ${datos.horaPico.hora}`
    : '';
  const incidencias =
    datos.cancelaciones > 0 || datos.ausencias > 0
      ? ` Hubo ${plural(datos.cancelaciones, 'cancelación', 'cancelaciones')} y ${plural(datos.ausencias, 'ausencia', 'ausencias')}.`
      : '';
  const texto =
    `La semana del ${semana} cerró con ${plural(datos.citasCompletadas.actual, 'cita completada', 'citas completadas')} ` +
    `e ingresos de $${datos.ingresos.actual}${comparacion}. ` +
    `La ocupación fue de ${datos.ocupacionPorcentaje.actual} %${pico}.${incidencias}`;
  const recomendacion =
    datos.ocupacionPorcentaje.actual < 50
      ? 'Tu agenda tuvo espacio libre: comparte tu enlace o promociona los horarios con menos demanda.'
      : datos.ausencias > 0
        ? 'Revisa en Reglas y anticipo cómo reducir las ausencias de la próxima semana.'
        : 'Tu agenda va bien ocupada: evalúa sumar horarios en la hora de más demanda.';
  return {
    texto: texto.slice(0, MAXIMO_TEXTO_RESUMEN),
    recomendacion: recomendacion.slice(0, MAXIMO_RECOMENDACION_RESUMEN),
  };
}

// IA con plazo y salida validada; cualquier problema devuelve null (se usa la plantilla).
async function redactarConIa(
  datos: EntradaResumenSemanal,
): Promise<{ texto: string; recomendacion: string } | null> {
  try {
    const cruda = await llamarProveedorIaAsistida('resumirSemana', () =>
      proveedorIaAsistida().resumirSemana(datos),
    );
    const validada = esquemaSalidaResumenSemanal.safeParse(cruda);
    if (!validada.success) {
      registro.warn({ modulo: 'resumir-semana', motivo: 'salida' }, 'Salida de IA no valida');
      return null;
    }
    const texto = limpiarTextoPlanoIa(validada.data.texto, MAXIMO_TEXTO_RESUMEN);
    const recomendacion = limpiarTextoPlanoIa(
      validada.data.recomendacion,
      MAXIMO_RECOMENDACION_RESUMEN,
    );
    return texto && recomendacion ? { texto, recomendacion } : null;
  } catch {
    // llamarProveedorIaAsistida ya registro el motivo (error o tiempo), sin datos.
    return null;
  }
}

async function contenidoSemana(
  barberiaId: string,
  desde: string,
  hasta: string,
  permitirIa: boolean,
): Promise<Contenido> {
  const consulta: ConsultaEstadisticas = { periodo: 'rango', desde, hasta };
  const [estadisticas, demanda] = await Promise.all([
    obtenerEstadisticas(barberiaId, consulta),
    obtenerDemanda(barberiaId, consulta),
  ]);
  const datos = entradaResumen(desde, hasta, estadisticas, demanda);
  const sinCitas = semanaSinCitas(estadisticas, demanda);
  const conIa = permitirIa && !sinCitas ? await redactarConIa(datos) : null;
  if (conIa) return { origen: 'IA', ...conIa, datos };
  return { origen: 'PLANTILLA', ...plantillaResumen(datos, sinCitas), datos };
}

// Pasa la fila a LISTO (solo si sigue GENERANDO) y avisa a los propietarios ACTIVO en el panel.
async function completar(
  resumenId: string,
  barberiaId: string,
  desde: string,
  hasta: string,
  contenido: Contenido,
  instante: Date,
): Promise<boolean> {
  return baseDatos.$transaction(async (tx) => {
    const { count } = await tx.resumenSemanal.updateMany({
      where: { id: resumenId, estado: 'GENERANDO' },
      data: {
        estado: 'LISTO',
        origen: contenido.origen,
        texto: contenido.texto,
        recomendacion: contenido.recomendacion,
        datos: contenido.datos as unknown as Prisma.InputJsonValue,
        actualizadoEn: instante,
      },
    });
    if (count === 0) return false;
    const propietarios = await tx.membresia.findMany({
      where: { barberiaId, rol: 'PROPIETARIO', estado: 'ACTIVO' },
      select: { usuarioId: true },
    });
    if (propietarios.length > 0) {
      await tx.notificacion.createMany({
        data: propietarios.map(({ usuarioId }) => ({
          usuarioId,
          barberiaId,
          tipo: 'RESUMEN_SEMANAL',
          titulo: 'Tu resumen de la semana',
          cuerpo: `Ya puedes ver cómo le fue a tu barbería la semana del ${etiquetaSemana(desde, hasta)}.`,
          datos: { tipo: 'RESUMEN_SEMANAL', barberiaId, semanaInicio: desde },
          creadoEn: instante,
        })),
      });
    }
    return true;
  });
}

// Completa con plantilla, sin llamar a la IA, las filas GENERANDO de mas de 15 min de la barberia
// (p. ej. el proceso cayo a mitad de la llamada). Corre cualquier dia, no solo el lunes.
async function recuperarVencidas(barberiaId: string, resultado: ResultadoResumirSemana) {
  const vencidas = await baseDatos.resumenSemanal.findMany({
    where: {
      barberiaId,
      estado: 'GENERANDO',
      creadoEn: { lt: new Date(ahora().getTime() - PLAZO_GENERANDO_MS) },
    },
    select: { id: true, semanaInicio: true },
  });
  for (const fila of vencidas) {
    const lunes = DateTime.fromJSDate(fila.semanaInicio, { zone: 'utc' });
    const desde = lunes.toISODate();
    const hasta = lunes.plus({ days: 6 }).toISODate();
    if (!desde || !hasta) continue;
    const contenido = await contenidoSemana(barberiaId, desde, hasta, false);
    if (await completar(fila.id, barberiaId, desde, hasta, contenido, ahora())) {
      resultado.conPlantilla++;
    }
  }
}

export async function resumirSemana(): Promise<ResultadoResumirSemana> {
  const resultado: ResultadoResumirSemana = { conIa: 0, conPlantilla: 0 };
  const barberias = await baseDatos.barberia.findMany({
    where: { activo: true },
    select: { id: true, zonaHoraria: true },
  });

  for (const barberia of barberias) {
    try {
      if (!(await funcionalidadDisponible(barberia.id, 'RESUMEN_IA'))) continue;
      await recuperarVencidas(barberia.id, resultado);

      const local = DateTime.fromJSDate(ahora(), { zone: barberia.zonaHoraria });
      if (!local.isValid || local.weekday !== 1 || local.hour < HORA_LOCAL_INICIO) continue;

      const lunes = local.startOf('week').minus({ weeks: 1 });
      const desde = lunes.toISODate();
      const hasta = lunes.plus({ days: 6 }).toISODate();
      if (!desde || !hasta) continue;

      // Solo quien inserta la fila llama a la IA; si ya estaba reclamada no se hace nada aqui.
      // creadoEn es la hora del reclamo (no la del arranque de la vuelta) para medir los 15 min.
      const resumenId = await reclamarSemana(barberia.id, desde, ahora());
      if (resumenId === null) continue;

      const contenido = await contenidoSemana(barberia.id, desde, hasta, true);
      if (await completar(resumenId, barberia.id, desde, hasta, contenido, ahora())) {
        if (contenido.origen === 'IA') resultado.conIa++;
        else resultado.conPlantilla++;
      }
    } catch (error) {
      // La fila queda GENERANDO y se completa con plantilla pasados 15 min.
      registro.error(
        {
          tarea: 'resumir-semana',
          barberiaId: barberia.id,
          error: error instanceof Error ? error.message : 'desconocido',
        },
        'No se pudo generar el resumen semanal',
      );
    }
  }
  return resultado;
}
