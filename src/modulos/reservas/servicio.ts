import { procesarReversoPendiente, solicitarDevolucion } from '../pagos/devoluciones';
import { prepararAnticipo } from '../pagos/servicio';
import { esquemaPoliticaAnticipo } from '../../compartido/contrato';
// Reservas: disponibilidad (T3.2) y creacion de citas (T3.3).
// Disponibilidad (RES-03, RES-04, RN-04 a RN-07, RN-10, RN-23, RN-26, RN-34, D-31, D-33, SEG-02):
// algoritmo de la skill disponibilidad-horarios (§8.6). Solo lee: no crea, cambia ni borra nada.
// RNF-01: tres consultas de validacion en paralelo y tres de datos (horarios, bloqueos y citas del
// rango para todos los candidatos); el resto se calcula en memoria, nunca una consulta por dia o barbero.
// Creacion (RES-06, RN-01 a RN-12, RN-34, PO-01 a PO-05, D-19): patron de la skill
// reservas-concurrencia y orden de §8.5, con el mismo calculo de jornada, bloqueos y citas.
// Mis citas y detalle (T3.4, RES-07 a RES-09, SEG-05, PO-06): siempre filtradas por clienteId.
// Cancelar (T3.5, RES-10, RN-13, RN-15 a RN-17, PO-06, PO-08, PO-09): una sola actualizacion
// condicionada en transaccion, con un solo registro de auditoria aunque lleguen varias a la vez.
// Avisos push (T2.14, NOT-02, RN-NOT-A): crear y cancelar avisan tras el commit, sin esperar.
import { randomUUID } from 'node:crypto';

import { DateTime, IANAZone } from 'luxon';
import sharp from 'sharp';

import { almacenArchivos } from '../../compartido/almacen-archivos';
import { esCancelacionTardia } from '../../compartido/cancelacion-tardia';
import { baseDatos } from '../../compartido/base-datos';
import { citaDeClave, codigoDeError } from '../../compartido/claves-archivos';
import { enriquecerCitasConMarcas, type InfoClienteCita } from '../../compartido/clientes-barberia';
import {
  esquemaUuid,
  formatearNombreCorto,
  MAXIMO_DIAS_DISPONIBILIDAD,
} from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { esCruceDeCitas, esDuplicado, esReintentable } from '../../compartido/errores-base-datos';
import {
  barberiaAceptaReservas,
  errorBarberiaPausada,
  SELECCION_VIGENCIA_RESERVAS,
} from '../../compartido/publicacion';
import { registro } from '../../compartido/registro';
import { ahora } from '../../compartido/reloj';
import { urlPublicaArchivo } from '../../compartido/urls-archivos';
import { Prisma } from '../../generado/prisma/client';
import {
  avisarCambioServicioPropietario,
  avisarCita,
  enviarAvisoAUsuario,
  rastrearAvisoSegundoPlano,
  retirarAvisosDeCita,
  fechaLocal,
} from '../notificaciones/servicio';
import { aResena, puedeResenarCita, SELECCION_RESENA } from '../resenas/servicio';
import { solicitarOfrecerHorariosLiberados } from '../../tareas/index';
import type {
  Cita,
  CitaConFoto,
  CitaPersonal,
  CitaResumida,
  ClienteCita,
  ConsultaDiasDisponibles,
  ConsultaMisCitas,
  ConsultaDisponibilidad,
  DetalleCita,
  DiaDisponible,
  Disponibilidad,
  EntradaCambiarServicioCita,
  EntradaCancelarCita,
  EntradaCrearCita,
  EntradaReprogramarCita,
  RespuestaMisCitas,
} from './esquemas';

// Consultas fuera (baseDatos) o dentro de una transaccion (tx).
type ClienteBaseDatos = typeof baseDatos | Prisma.TransactionClient;

const MS_MINUTO = 60_000;
const MINUTOS_BLOQUE = 15; // RN-10, D5: inicios en horas de reloj locales (:00, :15, :30, :45)
const BLOQUES_POR_DIA = (24 * 60) / MINUTOS_BLOQUE;
// Ninguna cita dura mas de un dia (el horario es de un solo dia): acota la lectura por iniciaEn
// para aprovechar el indice (perfilBarberoId, iniciaEn, estado).
const MS_DIA = 24 * 60 * MS_MINUTO;

// Instantes en milisegundos UTC; intervalo semiabierto [inicio, fin) (RN-04).
interface Intervalo {
  inicio: number;
  fin: number;
}

interface Horario {
  horaApertura: string;
  horaCierre: string;
  inicioPausa: string | null;
  finPausa: string | null;
}

export interface Barberia {
  id: string;
  zonaHoraria: string;
  minutosMinAnticipacion: number;
  diasMaxAnticipacion: number;
  maxCitasActivas: number;
  anticipoActivo: boolean;
}

export interface Preparacion {
  barberia: Barberia;
  servicioId: string;
  duracionMinutos: number;
  duracionMs: number;
  precio: Prisma.Decimal;
  // Ids de PerfilBarbero ordenados ascendentes (orden de bloqueo, skill reservas-concurrencia).
  candidatos: string[];
}

const noEncontrado = (mensaje: string) => new ErrorNegocio('NO_ENCONTRADO', 404, mensaje);

// El id de la ruta que no es UUID responde NO_ENCONTRADO (no DATOS_INVALIDOS), como en barberias.
function idBarberia(id: string): string {
  const resultado = esquemaUuid.safeParse(id);
  if (!resultado.success) throw noEncontrado('No encontramos esa barbería');
  return resultado.data.toLowerCase();
}

// Valida barberia, servicio y barbero y devuelve los candidatos (ids de PerfilBarbero).
// Orden (README): NO_ENCONTRADO → RECURSO_INACTIVO → SERVICIO_NO_OFRECIDO.
// - Barberia inexistente, inactiva o no publicada: NO_ENCONTRADO para todos, miembros incluidos (D7).
// - Servicio o barbero de otra barberia o inexistente, barbero con Usuario inactivo (D-33) o con
//   membresia INVITADO (nunca fue publico): NO_ENCONTRADO.
// - Servicio inactivo, o barbero con membresia INACTIVO: RECURSO_INACTIVO.
// - Barbero de la barberia que no ofrece el servicio: SERVICIO_NO_OFRECIDO (RN-23).
// Sin barberoId (Cualquiera disponible): membresia ACTIVO, Usuario activo y que ofrezcan el servicio.
// POST /citas la llama dos veces: antes de la transaccion (candidatos a bloquear) y dentro, con tx,
// tras los FOR UPDATE, para validar con lecturas actuales (skill reservas-concurrencia).
export async function preparar(
  cliente: ClienteBaseDatos,
  id: string,
  consulta: { servicioId: string; barberoId?: string | undefined },
  soloPublicada = true, // el personal (RES-16) registra citas aunque la barberia no este publicada
): Promise<Preparacion> {
  const barberiaId = idBarberia(id);
  const { servicioId, barberoId } = consulta;
  const leerBarberia = () =>
    cliente.barberia.findFirst({
      where: { id: barberiaId, activo: true, ...(soloPublicada ? { publicada: true } : {}) },
      select: {
        id: true,
        activo: true,
        publicada: true,
        visibleParaClientes: true,
        suscripcion: { select: SELECCION_VIGENCIA_RESERVAS },
        fechaRegresoEn: true,
        zonaHoraria: true,
        minutosMinAnticipacion: true,
        diasMaxAnticipacion: true,
        maxCitasActivas: true,
        anticipoActivo: true,
      },
    });
  const leerServicio = () =>
    cliente.servicio.findFirst({
      where: { id: servicioId, barberiaId },
      select: { id: true, activo: true, duracionMinutos: true, precio: true },
    });
  const leerBarbero = () =>
    barberoId === undefined
      ? Promise.resolve(null)
      : cliente.perfilBarbero.findFirst({
          where: {
            id: barberoId,
            barberiaId,
            atiende: true,
            membresia: { barberiaId, estado: { not: 'INVITADO' }, usuario: { activo: true } },
          },
          select: {
            id: true,
            membresia: { select: { estado: true } },
            servicios: { where: { servicioId }, select: { servicioId: true } },
          },
        });
  const leerPerfiles = () =>
    barberoId !== undefined
      ? Promise.resolve(null)
      : cliente.perfilBarbero.findMany({
          where: {
            barberiaId,
            atiende: true,
            membresia: { barberiaId, estado: 'ACTIVO', usuario: { activo: true } },
            servicios: { some: { servicioId, barberiaId } },
          },
          orderBy: { id: 'asc' },
          select: { id: true },
        });
  // En paralelo fuera de una transaccion (RNF-01); dentro, una tras otra en su conexion.
  const [barberia, servicio, barbero, perfiles] =
    cliente === baseDatos
      ? await Promise.all([leerBarberia(), leerServicio(), leerBarbero(), leerPerfiles()])
      : [await leerBarberia(), await leerServicio(), await leerBarbero(), await leerPerfiles()];

  if (!barberia) throw noEncontrado('No encontramos esa barbería');
  // O4 (D-83, RN-PAU-A): nadie crea citas nuevas ni consulta disponibilidad en una barberia pausada.
  // Si soloPublicada es true, pasa por barberiaAceptaReservas (unico calculo listo para S4); si es
  // false (personal en barberia aun no publicada), igual respeta la pausa temporal.
  if (
    soloPublicada
      ? !barberiaAceptaReservas(barberia)
      : !barberiaAceptaReservas({ ...barberia, publicada: true })
  ) {
    throw errorBarberiaPausada(barberia);
  }
  if (!servicio) throw noEncontrado('No encontramos ese servicio');
  if (barberoId !== undefined && !barbero) throw noEncontrado('No encontramos ese barbero');
  if (!servicio.activo) {
    throw new ErrorNegocio('RECURSO_INACTIVO', 409, 'Ese servicio ya no está disponible');
  }
  if (barbero && barbero.membresia.estado !== 'ACTIVO') {
    throw new ErrorNegocio('RECURSO_INACTIVO', 409, 'Ese barbero ya no está disponible');
  }
  if (barbero && barbero.servicios.length === 0) {
    throw new ErrorNegocio('SERVICIO_NO_OFRECIDO', 422, 'Ese barbero no ofrece el servicio');
  }
  if (!IANAZone.isValidZone(barberia.zonaHoraria)) {
    // Dato interno corrupto: 500 INTERNO, el detalle va al log.
    throw new Error(`Zona horaria no valida en la barberia ${barberia.id}`);
  }

  const candidatos = barbero ? [barbero.id] : (perfiles ?? []).map((perfil) => perfil.id);
  return {
    barberia,
    servicioId: servicio.id,
    duracionMinutos: servicio.duracionMinutos,
    duracionMs: servicio.duracionMinutos * MS_MINUTO,
    precio: servicio.precio,
    candidatos: candidatos.sort(),
  };
}

// Horarios, bloqueos y citas activas de los candidatos que pueden tocar [inicio, fin).
export interface DatosRango {
  horarioGeneral: Map<number, Horario>;
  horarioPropio: Map<string, Map<number, Horario>>;
  bloqueosGenerales: Intervalo[];
  bloqueosPropios: Map<string, Intervalo[]>;
  citasPropias: Map<string, Intervalo[]>;
}

// Cita que ocupa: CONFIRMADA, o PENDIENTE cuyo anticipoVenceEn no paso (RN-34, §4.7, N4: ocupa
// hasta el instante anterior a anticipoVenceEn). Una PENDIENTE sin anticipoVenceEn (no deberia existir) ocupa.
function filtroCitaActiva(instante: Date) {
  return {
    OR: [
      { estado: 'CONFIRMADA' as const },
      {
        estado: 'PENDIENTE' as const,
        OR: [{ anticipoVenceEn: null }, { anticipoVenceEn: { gt: instante } }],
      },
    ],
  };
}

function agregar<T>(mapa: Map<string, T[]>, clave: string, valor: T): void {
  const lista = mapa.get(clave);
  if (lista) lista.push(valor);
  else mapa.set(clave, [valor]);
}

export async function cargarRango(
  cliente: ClienteBaseDatos,
  barberiaId: string,
  candidatos: string[],
  inicio: Date,
  fin: Date,
  instante: Date,
  excluirCitaId?: string,
): Promise<DatosRango> {
  // Horario general y bloqueos de toda la barberia (perfilBarberoId nulo) mas los de los candidatos.
  const alcance = [{ perfilBarberoId: null }, { perfilBarberoId: { in: candidatos } }];
  const leerHorarios = () =>
    cliente.horarioAtencion.findMany({
      where: { barberiaId, OR: alcance },
      select: {
        perfilBarberoId: true,
        diaSemana: true,
        horaApertura: true,
        horaCierre: true,
        inicioPausa: true,
        finPausa: true,
      },
    });
  const leerBloqueos = () =>
    cliente.bloqueo.findMany({
      where: { barberiaId, OR: alcance, iniciaEn: { lt: fin }, terminaEn: { gt: inicio } },
      select: { perfilBarberoId: true, iniciaEn: true, terminaEn: true },
    });
  // Una PENDIENTE vencida no ocupa (RN-34, §4.7). La disponibilidad no la cancela (solo lee); POST
  // /citas ya cancelo las de sus candidatos dentro de la transaccion antes de llegar aqui.
  const leerCitas = () =>
    cliente.cita.findMany({
      where: {
        barberiaId,
        perfilBarberoId: { in: candidatos },
        ...(excluirCitaId ? { id: { not: excluirCitaId } } : {}),
        iniciaEn: { gte: new Date(inicio.getTime() - MS_DIA), lt: fin },
        terminaEn: { gt: inicio },
        ...filtroCitaActiva(instante),
      },
      select: { perfilBarberoId: true, iniciaEn: true, terminaEn: true },
    });
  // En paralelo fuera de una transaccion (RNF-01); dentro, una tras otra en su conexion.
  const [horarios, bloqueos, citas] =
    cliente === baseDatos
      ? await Promise.all([leerHorarios(), leerBloqueos(), leerCitas()])
      : [await leerHorarios(), await leerBloqueos(), await leerCitas()];

  const datos: DatosRango = {
    horarioGeneral: new Map(),
    horarioPropio: new Map(),
    bloqueosGenerales: [],
    bloqueosPropios: new Map(),
    citasPropias: new Map(),
  };
  for (const { perfilBarberoId, diaSemana, ...horario } of horarios) {
    if (perfilBarberoId === null) {
      datos.horarioGeneral.set(diaSemana, horario);
    } else {
      const propio = datos.horarioPropio.get(perfilBarberoId) ?? new Map<number, Horario>();
      propio.set(diaSemana, horario);
      datos.horarioPropio.set(perfilBarberoId, propio);
    }
  }
  for (const bloqueo of bloqueos) {
    const intervalo = { inicio: bloqueo.iniciaEn.getTime(), fin: bloqueo.terminaEn.getTime() };
    if (bloqueo.perfilBarberoId === null) datos.bloqueosGenerales.push(intervalo);
    else agregar(datos.bloqueosPropios, bloqueo.perfilBarberoId, intervalo);
  }
  for (const cita of citas) {
    agregar(datos.citasPropias, cita.perfilBarberoId, {
      inicio: cita.iniciaEn.getTime(),
      fin: cita.terminaEn.getTime(),
    });
  }
  return datos;
}

// "HH:mm" local de ese dia como instante UTC.
function instanteLocal(dia: DateTime, hora: string): number {
  const [horas, minutos] = hora.split(':').map(Number);
  return dia.set({ hour: horas, minute: minutos, second: 0, millisecond: 0 }).toMillis();
}

// Tramos libres de base tras restar los ocupados, ordenados y disjuntos.
function restar(base: Intervalo, ocupados: Intervalo[]): Intervalo[] {
  const relevantes = ocupados
    .filter((ocupado) => ocupado.fin > base.inicio && ocupado.inicio < base.fin)
    .sort((a, b) => a.inicio - b.inicio);
  const libres: Intervalo[] = [];
  let cursor = base.inicio;
  for (const ocupado of relevantes) {
    if (ocupado.inicio > cursor) libres.push({ inicio: cursor, fin: ocupado.inicio });
    cursor = Math.max(cursor, ocupado.fin);
    if (cursor >= base.fin) break;
  }
  if (cursor < base.fin) libres.push({ inicio: cursor, fin: base.fin });
  return libres;
}

// Un dia local de la barberia con sus inicios de reloj posibles (D5).
interface DiaLocal {
  fecha: string;
  dia: DateTime;
  diaSemana: number;
  bloques: number[];
}

export function diaLocal(dia: DateTime): DiaLocal {
  // Con set y no sumando minutos: en un cambio de hora los bloques siguen siendo horas de reloj.
  const bloques = new Set<number>();
  for (let k = 0; k < BLOQUES_POR_DIA; k += 1) {
    const minutos = k * MINUTOS_BLOQUE;
    bloques.add(dia.set({ hour: Math.floor(minutos / 60), minute: minutos % 60 }).toMillis());
  }
  return {
    fecha: dia.toISODate() ?? '',
    dia,
    diaSemana: dia.weekday % 7, // D5: 0 = domingo (Luxon: 1 lunes a 7 domingo)
    bloques: [...bloques].sort((a, b) => a - b),
  };
}

// Jornada de un barbero en un dia local: su horario recortado al general (RN-05) y las pausas de
// ambos. Sin horario general o sin horario propio ese dia no trabaja (D-31, N1): null.
interface Jornada {
  trabajo: Intervalo;
  pausas: Intervalo[];
}

function jornada(perfilId: string, local: DiaLocal, datos: DatosRango): Jornada | null {
  const general = datos.horarioGeneral.get(local.diaSemana);
  const propio = datos.horarioPropio.get(perfilId)?.get(local.diaSemana);
  if (!general || !propio) return null;

  const trabajo = {
    inicio: Math.max(
      instanteLocal(local.dia, general.horaApertura),
      instanteLocal(local.dia, propio.horaApertura),
    ),
    fin: Math.min(
      instanteLocal(local.dia, general.horaCierre),
      instanteLocal(local.dia, propio.horaCierre),
    ),
  };
  if (!(trabajo.inicio < trabajo.fin)) return null;

  const pausas: Intervalo[] = [];
  for (const horario of [general, propio]) {
    if (horario.inicioPausa !== null && horario.finPausa !== null) {
      pausas.push({
        inicio: instanteLocal(local.dia, horario.inicioPausa),
        fin: instanteLocal(local.dia, horario.finPausa),
      });
    }
  }
  return { trabajo, pausas };
}

// RN-26: bloqueos suyos y de toda la barberia.
function bloqueosDe(perfilId: string, datos: DatosRango): Intervalo[] {
  return [...datos.bloqueosGenerales, ...(datos.bloqueosPropios.get(perfilId) ?? [])];
}

// Inicios en bloques de 15 min donde cabe la duracion completa y no antes de minimoInicio (RN-06, RN-10).
function iniciosEnTramos(
  bloques: number[],
  tramos: Intervalo[],
  duracionMs: number,
  minimoInicio: number,
  soloUno: boolean,
): number[] {
  const inicios: number[] = [];
  let tramo = 0;
  for (const bloque of bloques) {
    if (bloque < minimoInicio) continue;
    // Tramos ordenados: el que termina antes de bloque + duracion tampoco sirve a los siguientes.
    while (tramo < tramos.length && (tramos[tramo]?.fin ?? 0) < bloque + duracionMs) tramo += 1;
    const libre = tramos[tramo];
    if (!libre) break;
    if (libre.inicio <= bloque) {
      inicios.push(bloque);
      if (soloUno) break;
    }
  }
  return inicios;
}

// Evalua un barbero en un dia (pasos 1 a 5 de la skill + D-110).
// `atiende` es true solo si la jornada restante sin citas (restando pausas y bloqueos, desde
// minimoInicio) admite al menos un inicio donde quepa el servicio; si no, tampoco hay inicios.
function evaluarDiaDeBarbero(
  perfilId: string,
  local: DiaLocal,
  datos: DatosRango,
  duracionMs: number,
  minimoInicio: number,
  soloUno: boolean,
): { atiende: boolean; inicios: number[] } {
  const dia = jornada(perfilId, local, datos);
  if (!dia) return { atiende: false, inicios: [] };

  // RN-05: pausas; RN-26: bloqueos.
  const pausasYBloqueos: Intervalo[] = [...dia.pausas, ...bloqueosDe(perfilId, datos)];
  const sinBloqueos = restar(dia.trabajo, pausasYBloqueos);
  const citasBarbero = datos.citasPropias.get(perfilId);
  if (!citasBarbero || citasBarbero.length === 0) {
    const inicios = iniciosEnTramos(local.bloques, sinBloqueos, duracionMs, minimoInicio, soloUno);
    return { atiende: inicios.length > 0, inicios };
  }
  if (iniciosEnTramos(local.bloques, sinBloqueos, duracionMs, minimoInicio, true).length === 0) {
    return { atiende: false, inicios: [] };
  }

  // RN-04: citas activas.
  const libres = restar(dia.trabajo, [...pausasYBloqueos, ...citasBarbero]);
  return {
    atiende: true,
    inicios: iniciosEnTramos(local.bloques, libres, duracionMs, minimoInicio, soloUno),
  };
}

// RN-06, RN-07, D5: primer inicio permitido y fechas locales de hoy a hoy + diasMaxAnticipacion.
function ventana(
  barberia: Pick<Barberia, 'zonaHoraria' | 'minutosMinAnticipacion' | 'diasMaxAnticipacion'>,
  instante: Date,
) {
  const hoy = DateTime.fromJSDate(instante, { zone: barberia.zonaHoraria }).startOf('day');
  return {
    hoyFecha: hoy.toISODate() ?? '',
    ultimaFecha: hoy.plus({ days: barberia.diasMaxAnticipacion }).toISODate() ?? '',
    minimoInicio: instante.getTime() + barberia.minutosMinAnticipacion * MS_MINUTO,
  };
}

// D-112: citas activas del usuario autenticado como cliente en cualquier barberia (RN-08), en una
// sola consulta por rango. El fin se amplia con duracionMs para no perder cruces de inicios cuyo
// servicio termina despues del fin del rango pedido.
async function cargarCitasDelCliente(
  clienteId: string,
  inicio: Date,
  finConDuracion: Date,
  instante: Date,
  excluirCitaId?: string,
): Promise<Intervalo[]> {
  const citas = await baseDatos.cita.findMany({
    where: {
      clienteId,
      ...(excluirCitaId ? { id: { not: excluirCitaId } } : {}),
      iniciaEn: { lt: finConDuracion },
      terminaEn: { gt: inicio },
      ...filtroCitaActiva(instante),
    },
    select: { iniciaEn: true, terminaEn: true },
  });
  return citas.map((cita) => ({
    inicio: cita.iniciaEn.getTime(),
    fin: cita.terminaEn.getTime(),
  }));
}

// Calcula los dias locales [desde, hasta] (AAAA-MM-DD) en la zona de la barberia. RN-07 y D5:
// solo de hoy local a hoy + diasMaxAnticipacion. D-110: cerrado indica que ningun candidato tiene
// jornada restante utilizable ese dia (horario, cierre/bloqueo, ventana u hoy ya pasado). D-112:
// si clienteParaCruces viene informado, carga una sola vez las citas activas del cliente en todo
// el rango (ampliado con duracionMs) y marca en `cruces` los inicios que solapan (RN-08).
async function calcular(
  preparacion: Preparacion,
  desde: string,
  hasta: string,
  soloUno: boolean,
  excluirCitaId?: string,
  clienteParaCruces?: string,
): Promise<{ fecha: string; inicios: number[]; cruces: Set<number>; cerrado: boolean }[]> {
  const { barberia, duracionMs, candidatos } = preparacion;
  const zona = barberia.zonaHoraria;
  const instante = ahora();
  const { hoyFecha, ultimaFecha, minimoInicio } = ventana(barberia, instante);

  // Acotado tambien por MAXIMO_DIAS_DISPONIBILIDAD: el bucle no depende solo de la validacion.
  const fechas: string[] = [];
  for (
    let dia = DateTime.fromISO(desde, { zone: zona });
    dia.isValid && (dia.toISODate() ?? '') <= hasta && fechas.length < MAXIMO_DIAS_DISPONIBILIDAD;
    dia = dia.plus({ days: 1 })
  ) {
    fechas.push(dia.toISODate() ?? '');
  }

  // Fechas ISO comparables como texto. Fuera de la ventana o sin candidatos no se consulta nada.
  const primera = desde > hoyFecha ? desde : hoyFecha;
  const ultima = hasta < ultimaFecha ? hasta : ultimaFecha;
  if (primera > ultima || candidatos.length === 0) {
    return fechas.map((fecha) => ({
      fecha,
      inicios: [],
      cruces: new Set<number>(),
      cerrado: true,
    }));
  }

  const inicioRango = DateTime.fromISO(primera, { zone: zona }).startOf('day');
  const finRango = DateTime.fromISO(ultima, { zone: zona }).plus({ days: 1 }).startOf('day');
  const [datos, citasCliente] = await Promise.all([
    cargarRango(
      baseDatos,
      barberia.id,
      candidatos,
      inicioRango.toJSDate(),
      finRango.toJSDate(),
      instante,
      excluirCitaId,
    ),
    clienteParaCruces
      ? cargarCitasDelCliente(
          clienteParaCruces,
          inicioRango.toJSDate(),
          new Date(finRango.toMillis() + duracionMs),
          instante,
          excluirCitaId,
        )
      : Promise.resolve<Intervalo[]>([]),
  ]);

  return fechas.map((fecha) => {
    if (fecha < primera || fecha > ultima) {
      return { fecha, inicios: [], cruces: new Set<number>(), cerrado: true };
    }
    const local = diaLocal(DateTime.fromISO(fecha, { zone: zona }).startOf('day'));
    // Cualquiera disponible: union de los candidatos sin repetir inicios.
    const union = new Set<number>();
    let algunoAtiende = false;
    for (const perfilId of candidatos) {
      const resultado = evaluarDiaDeBarbero(
        perfilId,
        local,
        datos,
        duracionMs,
        minimoInicio,
        soloUno,
      );
      if (resultado.atiende) algunoAtiende = true;
      for (const inicio of resultado.inicios) {
        union.add(inicio);
      }
      if (soloUno && union.size > 0) break;
    }
    const inicios = [...union].sort((a, b) => a - b);
    const cruces = new Set<number>();
    if (citasCliente.length > 0 && inicios.length > 0) {
      const inicioDiaMs = local.dia.toMillis();
      const finDiaConDuracionMs = local.dia.plus({ days: 1 }).toMillis() + duracionMs;
      const citasDia = citasCliente.filter(
        (cita) => cita.fin > inicioDiaMs && cita.inicio < finDiaConDuracionMs,
      );
      for (const inicio of inicios) {
        const finServicio = inicio + duracionMs;
        if (citasDia.some((cita) => cita.inicio < finServicio && cita.fin > inicio)) {
          cruces.add(inicio);
        }
      }
    }
    return { fecha, inicios, cruces, cerrado: !algunoAtiende };
  });
}

// D-71: excluirCitaId solo se aplica si la cita pertenece al usuario autenticado en esta barberia
// (si es ajena o inexistente se ignora sin revelar que existe, PO-06).
async function citaExcluidaPropia(
  barberiaId: string,
  excluirCitaId: string | undefined,
  usuarioId: string | undefined,
): Promise<string | undefined> {
  if (!excluirCitaId || !usuarioId) return undefined;
  const propia = await baseDatos.cita.findFirst({
    where: { id: excluirCitaId.toLowerCase(), barberiaId, clienteId: usuarioId },
    select: { id: true },
  });
  return propia?.id;
}

export async function prepararReserva(
  id: string,
  consulta: { servicioId: string; barberoId?: string | undefined },
): Promise<Preparacion> {
  return preparar(baseDatos, id, consulta);
}

// RES-04, D-112: inicios libres de una fecha local, ascendentes en ISO UTC, sin barbero asignado (D1).
export async function disponibilidad(
  id: string,
  consulta: ConsultaDisponibilidad,
  usuarioId?: string,
): Promise<Disponibilidad> {
  const preparacion = await preparar(baseDatos, id, consulta);
  const excluir = await citaExcluidaPropia(
    preparacion.barberia.id,
    consulta.excluirCitaId,
    usuarioId,
  );
  const considerar = consulta.considerarMisCitas === true;
  const [dia] = await calcular(
    preparacion,
    consulta.fecha,
    consulta.fecha,
    false,
    excluir,
    considerar ? usuarioId : undefined,
  );
  return {
    fecha: consulta.fecha,
    horarios: (dia?.inicios ?? []).map((inicio) => ({
      iniciaEn: new Date(inicio).toISOString(),
      ...(considerar ? { cruzaConTuCita: dia?.cruces.has(inicio) ?? false } : {}),
    })),
  };
}

// E4B.G, BUS-03: primer inicio libre de HOY, o de `diasDesdeHoy` despues (fecha local de la zona de la
// barberia), para un servicio,
// con Cualquiera disponible, en ISO UTC; null si no hay hueco. Reutiliza preparar y calcular con
// un solo dia y el minimo de los inicios de todos los candidatos. Una barberia o servicio que dejo de ser
// valido entre la consulta del listado y esta (carrera) cuenta como sin hueco, no como error.
export async function primerHorarioLibre(
  barberiaId: string,
  servicioId: string,
  diasDesdeHoy = 0, // D-144: 1 = manana, en la zona de la barberia
): Promise<string | null> {
  try {
    const preparacion = await preparar(baseDatos, barberiaId, { servicioId });
    const { hoyFecha } = ventana(preparacion.barberia, ahora());
    // Sin soloUno: el minimo entre TODOS los candidatos (el de id menor puede tenerlo mas tarde).
    const fecha = DateTime.fromISO(hoyFecha, { zone: preparacion.barberia.zonaHoraria })
      .plus({ days: diasDesdeHoy })
      .toISODate();
    if (!fecha) return null;
    const [dia] = await calcular(preparacion, fecha, fecha, false);
    const inicio = dia?.inicios[0];
    return inicio === undefined ? null : new Date(inicio).toISOString();
  } catch (error) {
    if (error instanceof ErrorNegocio) return null;
    throw error;
  }
}

// D-123: dias que mira el proximo turno de cada barbero: hoy y los 6 siguientes (zona de la barberia).
export const DIAS_PROXIMO_TURNO = 7;

// D-123, BUS-07: primer inicio libre de cada barbero en hoy y los 6 dias siguientes (sin pasar de
// diasMaxAnticipacion), ISO UTC o null. Reutiliza el calculo de /disponibilidad (ventana, diaLocal,
// cargarRango y evaluarDiaDeBarbero, sin copiar sus reglas) pero lee horarios, bloqueos y citas UNA
// sola vez para todos los barberos: el numero de consultas no crece con ellos. `duracionMinutos` null
// = el barbero no ofrece el servicio pedido (sin turno). Barberia pausada, sin publicar o que dejo de
// ser valida (carrera): todos null. No considera las citas del propio cliente (D-112).
export async function primerosTurnos(
  barberiaId: string,
  barberos: { id: string; duracionMinutos: number | null }[],
): Promise<Map<string, string | null>> {
  const resultado = new Map<string, string | null>(barberos.map((barbero) => [barbero.id, null]));
  const elegibles = barberos.filter((barbero) => barbero.duracionMinutos !== null);
  if (elegibles.length === 0) return resultado;

  const barberia = await baseDatos.barberia.findFirst({
    where: { id: barberiaId, activo: true },
    select: {
      id: true,
      activo: true,
      publicada: true,
      visibleParaClientes: true,
      suscripcion: { select: SELECCION_VIGENCIA_RESERVAS },
      zonaHoraria: true,
      minutosMinAnticipacion: true,
      diasMaxAnticipacion: true,
    },
  });
  if (!barberia || !barberiaAceptaReservas(barberia)) return resultado;
  if (!IANAZone.isValidZone(barberia.zonaHoraria)) {
    throw new Error(`Zona horaria no valida en la barberia ${barberia.id}`);
  }

  const instante = ahora();
  const { hoyFecha, ultimaFecha, minimoInicio } = ventana(barberia, instante);
  const hoy = DateTime.fromISO(hoyFecha, { zone: barberia.zonaHoraria }).startOf('day');
  const dias: ReturnType<typeof diaLocal>[] = [];
  for (let k = 0; k < DIAS_PROXIMO_TURNO; k += 1) {
    const dia = hoy.plus({ days: k }).startOf('day');
    if ((dia.toISODate() ?? '') > ultimaFecha) break;
    dias.push(diaLocal(dia));
  }
  const ultimo = dias[dias.length - 1];
  if (!ultimo) return resultado;

  const datos = await cargarRango(
    baseDatos,
    barberia.id,
    elegibles.map((barbero) => barbero.id).sort(),
    hoy.toJSDate(),
    ultimo.dia.plus({ days: 1 }).startOf('day').toJSDate(),
    instante,
  );
  for (const barbero of elegibles) {
    const duracionMs = (barbero.duracionMinutos ?? 0) * MS_MINUTO;
    for (const local of dias) {
      const { inicios } = evaluarDiaDeBarbero(
        barbero.id,
        local,
        datos,
        duracionMs,
        minimoInicio,
        true,
      );
      const inicio = inicios[0];
      if (inicio !== undefined) {
        resultado.set(barbero.id, new Date(inicio).toISOString());
        break;
      }
    }
  }
  return resultado;
}

// RES-03, D-110, D-112: un elemento por dia del rango con disponible, libres, cerrado y primerInicio.
export async function diasDisponibles(
  id: string,
  consulta: ConsultaDiasDisponibles,
  usuarioId?: string,
): Promise<DiaDisponible[]> {
  const preparacion = await preparar(baseDatos, id, consulta);
  const excluir = await citaExcluidaPropia(
    preparacion.barberia.id,
    consulta.excluirCitaId,
    usuarioId,
  );
  const considerar = consulta.considerarMisCitas === true;
  const dias = await calcular(
    preparacion,
    consulta.desde,
    consulta.hasta,
    false,
    excluir,
    considerar ? usuarioId : undefined,
  );
  return dias.map((dia) => {
    const elegibles = considerar
      ? dia.inicios.filter((inicio) => !dia.cruces.has(inicio))
      : dia.inicios;
    return {
      fecha: dia.fecha,
      disponible: elegibles.length > 0,
      libres: elegibles.length,
      cerrado: dia.cerrado,
      primerInicio: elegibles[0] !== undefined ? new Date(elegibles[0]).toISOString() : null,
      ...(considerar
        ? { soloCruzaConTusCitas: dia.inicios.length > 0 && elegibles.length === 0 }
        : {}),
    };
  });
}

// Agenda (T4.2, AGE-01, HU-AGE-01): jornada efectiva y tramos libres de un barbero por fecha local,
// con el mismo calculo de jornada: horario propio recortado al general (RN-05, D-31) menos pausas,
// bloqueos suyos y de toda la barberia (RN-26) y citas activas (RN-04, RN-34). `jornada` es null si
// ese dia no trabaja o si un cierre o bloqueo de dia completo cubre toda la jornada. Sin bloques de
// 15 minutos, sin anticipacion ni ventana: son los huecos del dia completo. Tres consultas en
// paralelo (RNF-01).
export interface DisponibilidadDiaAgenda {
  huecos: { iniciaEn: string; terminaEn: string }[];
  jornada: { inicio: string; fin: string } | null;
}

export async function huecosDeBarbero(
  barberia: { id: string; zonaHoraria: string },
  perfilId: string,
  fechas: string[],
  instante: Date,
): Promise<Map<string, DisponibilidadDiaAgenda>> {
  const resultado = new Map<string, DisponibilidadDiaAgenda>();
  const primera = fechas[0];
  const ultima = fechas[fechas.length - 1];
  if (primera === undefined || ultima === undefined) return resultado;

  const zona = barberia.zonaHoraria;
  const datos = await cargarRango(
    baseDatos,
    barberia.id,
    [perfilId],
    DateTime.fromISO(primera, { zone: zona }).startOf('day').toJSDate(),
    DateTime.fromISO(ultima, { zone: zona }).plus({ days: 1 }).startOf('day').toJSDate(),
    instante,
  );
  const bloqueosBarbero = bloqueosDe(perfilId, datos);
  for (const fecha of fechas) {
    const dia = jornada(perfilId, diaLocal(DateTime.fromISO(fecha, { zone: zona })), datos);
    const sinBloqueos = dia ? restar(dia.trabajo, bloqueosBarbero) : [];
    const jornadaDia =
      dia && sinBloqueos.length > 0
        ? {
            inicio: DateTime.fromMillis(dia.trabajo.inicio, { zone: zona }).toFormat('HH:mm'),
            fin: DateTime.fromMillis(dia.trabajo.fin, { zone: zona }).toFormat('HH:mm'),
          }
        : null;
    const libres = dia
      ? restar(dia.trabajo, [
          ...dia.pausas,
          ...bloqueosBarbero,
          ...(datos.citasPropias.get(perfilId) ?? []),
        ])
      : [];
    resultado.set(fecha, {
      huecos: libres.map((libre) => ({
        iniciaEn: new Date(libre.inicio).toISOString(),
        terminaEn: new Date(libre.fin).toISOString(),
      })),
      jornada: jornadaDia,
    });
  }
  return resultado;
}

// ---------------------------------------------------------------------------------------------
// POST /citas (T3.3, RES-06, HU-RES-01, HU-RES-04, RN-01 a RN-12, RN-34, PO-01 a PO-05, D-19).

const MOTIVO_ANTICIPO_VENCIDO = 'Anticipo vencido';
export const MAXIMO_REINTENTOS = 2; // skill reservas-concurrencia: P2028, P2034 y 40P01

// Campos de <cita> (D4) con select explicito (RNF-17): nada del cliente ni datos internos.
export const SELECCION_CITA = {
  id: true,
  estado: true,
  iniciaEn: true,
  terminaEn: true,
  duracionReserva: true,
  precioReserva: true,
  notas: true,
  politicaAnticipo: true,
  anticipoAceptadoEn: true,
  anticipoVenceEn: true,
  canceladaEn: true,
  canceladaPorId: true,
  clienteId: true,
  motivoCancelacion: true,
  completadaEn: true,
  resena: { select: { id: true } },
  barberia: {
    select: {
      id: true,
      nombre: true,
      direccion: true,
      telefono: true,
      minutosMinCancelacion: true,
      archivoPortada: true,
      zonaHoraria: true,
    },
  },
  servicio: { select: { id: true, nombre: true } },
  perfilBarbero: { select: { id: true, nombreVisible: true, archivoFoto: true } },
} satisfies Prisma.CitaSelect;

type FilaCita = Prisma.CitaGetPayload<{ select: typeof SELECCION_CITA }>;

// D-90: una edicion posterior del panel no modifica el plazo acordado.
function plazoCancelacion(fila: {
  politicaAnticipo: Prisma.JsonValue;
  barberia: { minutosMinCancelacion: number };
}) {
  return fila.politicaAnticipo
    ? esquemaPoliticaAnticipo.parse(fila.politicaAnticipo).minutosMinCancelacion
    : fila.barberia.minutosMinCancelacion;
}

// D4: puedeCancelar si sigue activa y faltan al menos minutosMinCancelacion (RN-13, exacto vale).
export function aCita(fila: FilaCita, instante: Date): Cita {
  const activa = fila.estado === 'PENDIENTE' || fila.estado === 'CONFIRMADA';
  const { id, nombre, direccion, telefono } = fila.barberia;
  const minutosMinCancelacion = plazoCancelacion(fila);
  return {
    id: fila.id,
    estado: fila.estado,
    iniciaEn: fila.iniciaEn.toISOString(),
    terminaEn: fila.terminaEn.toISOString(),
    duracionReserva: fila.duracionReserva,
    precioReserva: fila.precioReserva.toFixed(2),
    notas: fila.notas,
    ...(fila.politicaAnticipo
      ? {
          politicaAnticipo: esquemaPoliticaAnticipo.parse(fila.politicaAnticipo),
          anticipoAceptadoEn: fila.anticipoAceptadoEn?.toISOString() ?? null,
        }
      : {}),
    anticipoVenceEn: fila.anticipoVenceEn?.toISOString() ?? null,
    barberia: { id, nombre, direccion, telefono },
    servicio: fila.servicio,
    barbero: {
      id: fila.perfilBarbero.id,
      nombreVisible: fila.perfilBarbero.nombreVisible,
      urlFoto: urlPublicaArchivo(fila.perfilBarbero.archivoFoto),
    },
    canceladaEn: fila.canceladaEn?.toISOString() ?? null,
    motivoCancelacion: fila.motivoCancelacion,
    cancelacionTardia: esCancelacionTardia(fila),
    puedeCancelar:
      activa && fila.iniciaEn.getTime() - instante.getTime() >= minutosMinCancelacion * MS_MINUTO,
  };
}

// D2: la clave es unica por cliente (@@unique([clienteId, claveIdempotencia])).
function buscarPorClave(cliente: ClienteBaseDatos, clienteId: string, clave: string) {
  return cliente.cita.findFirst({
    where: { clienteId, claveIdempotencia: clave },
    select: SELECCION_CITA,
  });
}

interface Solicitud {
  entrada: EntradaCrearCita;
  consultaEstiloId: string | null;
  clienteId: string;
  clave: string;
  inicio: Date;
  notas: string | null;
}

interface Resultado {
  fila: FilaCita;
  creada: boolean;
  vencidas: Vencidas;
  instante: Date;
}

// Pasos 6 a 8 de §8.5 para un barbero, en ese orden.
type FalloBarbero = 'FUERA_DE_HORARIO' | 'BARBERO_NO_DISPONIBLE' | 'HORARIO_OCUPADO';
const ORDEN_FALLOS: readonly FalloBarbero[] = [
  'FUERA_DE_HORARIO',
  'BARBERO_NO_DISPONIBLE',
  'HORARIO_OCUPADO',
];

export const ERRORES_BARBERO: Record<FalloBarbero, () => ErrorNegocio> = {
  FUERA_DE_HORARIO: () =>
    new ErrorNegocio('FUERA_DE_HORARIO', 422, 'Ese horario está fuera de la atención'),
  BARBERO_NO_DISPONIBLE: () =>
    new ErrorNegocio('BARBERO_NO_DISPONIBLE', 409, 'El barbero no atiende en ese horario'),
  HORARIO_OCUPADO: () =>
    new ErrorNegocio('HORARIO_OCUPADO', 409, 'El horario ya no está disponible'),
};

const solapa = (a: Intervalo, b: Intervalo) => a.inicio < b.fin && b.inicio < a.fin;

// Mismo calculo que la disponibilidad (jornada, bloqueos y citas), separando el motivo del fallo.
// null si el barbero puede atender [inicio, fin).
function evaluarBarbero(
  perfilId: string,
  local: DiaLocal,
  datos: DatosRango,
  cita: Intervalo,
): FalloBarbero | null {
  // RN-05: cabe entera en su jornada (recortada a la de la barberia) y no toca las pausas.
  const dia = jornada(perfilId, local, datos);
  if (
    !dia ||
    cita.inicio < dia.trabajo.inicio ||
    cita.fin > dia.trabajo.fin ||
    dia.pausas.some((pausa) => solapa(pausa, cita))
  ) {
    return 'FUERA_DE_HORARIO';
  }
  // RN-26 (D6: tambien el cierre de toda la barberia).
  if (bloqueosDe(perfilId, datos).some((bloqueo) => solapa(bloqueo, cita))) {
    return 'BARBERO_NO_DISPONIBLE';
  }
  // RN-04, RN-11: intervalo semiabierto.
  if ((datos.citasPropias.get(perfilId) ?? []).some((otra) => solapa(otra, cita))) {
    return 'HORARIO_OCUPADO';
  }
  return null;
}

// Paso 5 de §8.5 (RN-06, RN-07, D5), con la misma ventana que la disponibilidad.
function validarFecha(barberia: Barberia, inicio: Date, instante: Date): void {
  const { ultimaFecha, minimoInicio } = ventana(barberia, instante);
  if (inicio.getTime() < instante.getTime()) {
    throw new ErrorNegocio('HORARIO_PASADO', 422, 'Ese horario ya pasó');
  }
  if (inicio.getTime() < minimoInicio) {
    throw new ErrorNegocio(
      'ANTICIPACION_INSUFICIENTE',
      422,
      `Reserva con al menos ${barberia.minutosMinAnticipacion} minutos de anticipación`,
    );
  }
  const fecha = DateTime.fromJSDate(inicio, { zone: barberia.zonaHoraria }).toISODate() ?? '';
  if (fecha > ultimaFecha) {
    throw new ErrorNegocio(
      'FECHA_DEMASIADO_LEJANA',
      422,
      `Solo puedes reservar hasta ${barberia.diasMaxAnticipacion} días adelante`,
    );
  }
}

// Paso 2 de la skill y trabajo vencerAnticipos (RN-34, §8.5, D-22): cancela las PENDIENTE vencidas
// (de los barberos bloqueados en POST /citas, o de todas las barberias si no se pasa `barberos`),
// porque siguen ocupando ex_citas_barbero_sin_cruce. canceladaPorId nulo = Sistema; auditadas como
// anticipo vencido (§11.7). Devuelve sus ids, para avisar tras el commit (NOT-02, RN-NOT-A), y las
// claves de sus fotos de referencia para borrarlas tras el commit.
export interface Vencidas {
  ids: string[];
  fotos: string[];
}

export async function cancelarVencidas(
  tx: Prisma.TransactionClient,
  instante: Date,
  barberos?: string[],
): Promise<Vencidas> {
  const vencidas = {
    ...(barberos === undefined ? {} : { perfilBarberoId: { in: barberos } }),
    estado: 'PENDIENTE' as const,
    anticipoVenceEn: { lte: instante },
  };
  const filas = await tx.cita.findMany({
    where: vencidas,
    select: { id: true, archivoFotoReferencia: true },
  });
  if (filas.length === 0) return { ids: [], fotos: [] };
  // Solo las que esta actualizacion cambio (el proceso programado o POST /citas pueden coincidir).
  const canceladas = await tx.cita.updateManyAndReturn({
    where: { ...vencidas, id: { in: filas.map((fila) => fila.id) } },
    data: {
      estado: 'CANCELADA',
      canceladaPorId: null,
      canceladaEn: instante,
      motivoCancelacion: MOTIVO_ANTICIPO_VENCIDO,
      archivoFotoReferencia: null,
    },
    select: { id: true, barberiaId: true, anticipoVenceEn: true },
  });
  if (canceladas.length === 0) return { ids: [], fotos: [] };
  await tx.pago.updateMany({
    where: {
      citaId: { in: canceladas.map((c) => c.id) },
      tipo: 'ANTICIPO',
      estado: 'PENDIENTE',
      transaccionPasarela: null,
    },
    data: { estado: 'FALLIDO', urlPago: null },
  });
  await tx.registroAuditoria.createMany({
    data: canceladas.map((cita) => ({
      barberiaId: cita.barberiaId,
      actorId: null,
      accion: 'ANTICIPO_VENCIDO',
      tipoEntidad: 'Cita',
      entidadId: cita.id,
      antes: { estado: 'PENDIENTE', anticipoVenceEn: cita.anticipoVenceEn?.toISOString() ?? null },
      despues: {
        estado: 'CANCELADA',
        motivoCancelacion: MOTIVO_ANTICIPO_VENCIDO,
        canceladaEn: instante.toISOString(),
      },
    })),
  });
  const ids = new Set(canceladas.map((cita) => cita.id));
  const fotos = filas
    .filter((fila) => ids.has(fila.id))
    .flatMap((fila) => (fila.archivoFotoReferencia === null ? [] : [fila.archivoFotoReferencia]));
  return { ids: [...ids], fotos };
}

// CU-07 A3: de los candidatos que pueden atender, el de menos citas activas que empiezan ese dia
// local, empate por menor id (candidatos ya ordenados). Activas = las de datos.citasPropias:
// CONFIRMADA y PENDIENTE vigente (filtroCitaActiva); CANCELADA, COMPLETADA, AUSENTE y PENDIENTE
// vencida no cuentan. Si nadie puede, el fallo del candidato que llego mas lejos en el orden de
// §8.5; sin candidatos, HORARIO_OCUPADO.
export function elegirBarbero(
  candidatos: string[],
  local: DiaLocal,
  finDia: number,
  datos: DatosRango,
  cita: Intervalo,
): string {
  const inicioDia = local.dia.toMillis();
  let elegido: { id: string; citasActivasDia: number } | null = null;
  let fallo = -1;
  for (const perfilId of candidatos) {
    const resultado = evaluarBarbero(perfilId, local, datos, cita);
    if (resultado !== null) {
      fallo = Math.max(fallo, ORDEN_FALLOS.indexOf(resultado));
      continue;
    }
    const citasActivasDia = (datos.citasPropias.get(perfilId) ?? []).filter(
      (otra) => otra.inicio >= inicioDia && otra.inicio < finDia,
    ).length;
    if (!elegido || citasActivasDia < elegido.citasActivasDia) {
      elegido = { id: perfilId, citasActivasDia };
    }
  }
  if (elegido) return elegido.id;
  throw ERRORES_BARBERO[ORDEN_FALLOS[fallo] ?? 'HORARIO_OCUPADO']();
}

// Paso 9 de §8.5 (RN-08, RN-09, D-09). Ignora las PENDIENTE vencidas del cliente con otros barberos.
export async function validarCliente(
  tx: Prisma.TransactionClient,
  barberia: Barberia,
  clienteId: string,
  cita: { iniciaEn: Date; terminaEn: Date },
  instante: Date,
): Promise<void> {
  // RN-08: ninguna otra cita activa suya se solapa, en ninguna barberia.
  const cruce = await tx.cita.findFirst({
    where: {
      clienteId,
      iniciaEn: { lt: cita.terminaEn },
      terminaEn: { gt: cita.iniciaEn },
      ...filtroCitaActiva(instante),
    },
    select: { id: true },
  });
  if (cruce) {
    throw new ErrorNegocio('CRUCE_DEL_CLIENTE', 409, 'Ya tienes una cita en ese horario');
  }
  // RN-09: maximo de citas futuras activas en esta barberia.
  const activas = await tx.cita.count({
    where: {
      clienteId,
      barberiaId: barberia.id,
      iniciaEn: { gte: instante },
      ...filtroCitaActiva(instante),
    },
  });
  if (activas >= barberia.maxCitasActivas) {
    throw new ErrorNegocio(
      'LIMITE_DE_CITAS',
      409,
      `Ya tienes ${barberia.maxCitasActivas} citas activas en esta barbería`,
    );
  }
}

// Todo dentro de una transaccion READ COMMITTED (skill reservas-concurrencia, §8.5).
// bloqueados: candidatos calculados antes de abrir la transaccion (CU-07 A3), ordenados por id.
async function reservarEnTransaccion(
  tx: Prisma.TransactionClient,
  bloqueados: string[],
  solicitud: Solicitud,
): Promise<Resultado> {
  const { entrada, clienteId, clave, inicio } = solicitud;

  // 1. Bloquear a los barberos (uno, o todos los candidatos por id ascendente): primera instruccion.
  for (const perfilId of bloqueados) {
    await tx.$queryRaw`SELECT id FROM perfiles_barbero WHERE id = ${perfilId}::uuid FOR UPDATE`;
  }
  // La hora de las reglas se toma despues de esperar el bloqueo, en cada intento.
  const instante = ahora();
  // 2. Cancelar sus PENDIENTE vencidas (RN-34).
  const vencidas = await cancelarVencidas(tx, instante, bloqueados);
  // 3. Bloquear al cliente, siempre despues de los barberos (sin interbloqueos).
  await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${clienteId}::uuid FOR UPDATE`;

  // D2: otra solicitud con la misma clave pudo terminar mientras esperabamos el bloqueo: 200.
  const repetida = await buscarPorClave(tx, clienteId, clave);
  if (repetida) return { fila: repetida, creada: false, vencidas, instante };

  // 4. Revalidar con lecturas actuales, en el orden de §8.5. Pasos 3 y 4: barberia, servicio y
  // barbero releidos con tx (precio, duracion, anticipo, limites y membresias vigentes). Solo
  // pueden atender los candidatos que siguen siendolo y que ya estan bloqueados.
  const preparacion = await preparar(tx, entrada.barberiaId, entrada);
  const { barberia, duracionMs } = preparacion;
  const bloqueadosSet = new Set(bloqueados);
  const candidatos = preparacion.candidatos.filter((perfilId) => bloqueadosSet.has(perfilId));
  validarFecha(barberia, inicio, instante);
  const cita = { inicio: inicio.getTime(), fin: inicio.getTime() + duracionMs };
  const local = diaLocal(
    DateTime.fromJSDate(inicio, { zone: barberia.zonaHoraria }).startOf('day'),
  );
  const finDia = local.dia.plus({ days: 1 }).startOf('day');
  // RN-26: bloqueos y cierres releidos con tx tras el FOR UPDATE; POST /barberias/:id/bloqueos toma
  // el mismo FOR UPDATE, asi que una cita y un bloqueo simultaneos no coexisten (T4.4).
  const datos = await cargarRango(
    tx,
    barberia.id,
    candidatos,
    local.dia.toJSDate(),
    finDia.toJSDate(),
    instante,
  );
  const perfilBarberoId = elegirBarbero(candidatos, local, finDia.toMillis(), datos, cita);
  const terminaEn = new Date(cita.fin);
  await validarCliente(tx, barberia, clienteId, { iniciaEn: inicio, terminaEn }, instante);

  // 5. Insertar con terminaEn, precioReserva y duracionReserva copiados (RN-02, RN-03). RN-12:
  // D-89: el plazo y el importe quedan congelados en la reserva.
  const anticipo = barberia.anticipoActivo
    ? await prepararAnticipo(
        tx,
        barberia.id,
        clienteId,
        preparacion.servicioId,
        preparacion.precio,
        inicio,
        instante,
      )
    : null;
  const estado = anticipo ? 'PENDIENTE' : 'CONFIRMADA';
  const fila = await tx.cita.create({
    data: {
      barberiaId: barberia.id,
      clienteId,
      perfilBarberoId,
      servicioId: preparacion.servicioId,
      iniciaEn: inicio,
      terminaEn,
      precioReserva: preparacion.precio,
      duracionReserva: preparacion.duracionMinutos,
      estado,
      notas: solicitud.notas,
      claveIdempotencia: clave,
      anticipoVenceEn: anticipo?.venceEn ?? null,
      politicaAnticipo: anticipo?.politica,
      creadoEn: instante,
    },
    select: SELECCION_CITA,
  });

  if (anticipo) {
    await tx.pago.create({
      data: {
        barberiaId: barberia.id,
        citaId: fila.id,
        cuentaPagosId: anticipo.cuentaPagosId,
        referenciaPasarela: randomUUID(),
        monto: anticipo.politica.monto,
        metodo: 'TARJETA',
        tipo: 'ANTICIPO',
        estado: 'PENDIENTE',
      },
    });
  }
  // D-37, D-48: la consulta queda vinculada a su primera cita; si ya tenia una, no cambia.
  // Una consulta sin barberia (barberiaId = null) aplica a cualquier barberia.
  if (solicitud.consultaEstiloId) {
    await tx.consultaEstilo.updateMany({
      where: {
        id: solicitud.consultaEstiloId,
        usuarioId: clienteId,
        OR: [{ barberiaId: null }, { barberiaId: barberia.id }],
        citaId: null,
      },
      data: { citaId: fila.id },
    });
  }

  // CU-07, §11.7: cita creada (usuario, cita, barberia, fecha y hora). Sin las notas del cliente.
  await tx.registroAuditoria.create({
    data: {
      barberiaId: barberia.id,
      actorId: clienteId,
      accion: 'CITA_CREADA',
      tipoEntidad: 'Cita',
      entidadId: fila.id,
      despues: {
        estado,
        perfilBarberoId,
        servicioId: preparacion.servicioId,
        iniciaEn: fila.iniciaEn.toISOString(),
        terminaEn: fila.terminaEn.toISOString(),
        precioReserva: fila.precioReserva.toFixed(2),
        duracionReserva: fila.duracionReserva,
      },
    },
  });

  return { fila, creada: true, vencidas, instante };
}

// Gancho tras el commit (RN-31, RN-AGE-A, T4.11): borra del almacen las fotos de referencia de las
// citas que llegaron a un estado final (cancelar, PATCH estado, anticipo vencido) o que se
// reemplazaron o quitaron (skill almacen-archivos). No bloquea la respuesta; si falla, queda una
// advertencia en el log y limpiarArchivos lo reintenta recorriendo citas/. El aviso lleva solo el id
// de la cita (de la clave `citas/<citaId>/...`) y el codigo o nombre del error: ni la clave ni el
// mensaje, que puede traer la ruta absoluta del disco (SEG-14).
export function eliminarFotosReferencia(claves: string[]): void {
  for (const clave of claves) {
    Promise.resolve()
      .then(() => almacenArchivos().eliminar(clave))
      .catch((error: unknown) => {
        registro.warn(
          { citaId: citaDeClave(clave), error: codigoDeError(error) },
          'No se pudo eliminar la foto de referencia; limpiarArchivos la reintentara',
        );
      });
  }
}

export interface CitaCreada {
  cita: Cita;
  // false: la clave de idempotencia ya existia (D2) y se devuelve esa cita con 200.
  creada: boolean;
}

// RES-06. Idempotencia (D2): primero se busca por (clienteId, claveIdempotencia) y, si existe, se
// devuelve sin revalidar (aunque la barberia ya no este publicada o el cuerpo difiera).
// IA-05, RES-13, D-37, D-48: la consulta del asesor debe ser del mismo usuario y de la misma
// barberia, o sin barberia (barberiaId = null, valida en cualquier barberia); ajena, de otra
// barberia o inexistente: NO_ENCONTRADO sin revelar cual.
async function validarConsultaEstilo(
  clienteId: string,
  entrada: EntradaCrearCita,
): Promise<string | null> {
  if (entrada.consultaEstiloId === undefined) return null;
  const id = entrada.consultaEstiloId.toLowerCase();
  const consulta = await baseDatos.consultaEstilo.findFirst({
    where: {
      id,
      usuarioId: clienteId,
      OR: [{ barberiaId: null }, { barberiaId: entrada.barberiaId.toLowerCase() }],
    },
    select: { id: true },
  });
  if (!consulta) throw noEncontrado('No encontramos esa consulta de estilo');
  return consulta.id;
}

export async function crearCita(clienteId: string, entrada: EntradaCrearCita): Promise<CitaCreada> {
  const clave = entrada.claveIdempotencia.toLowerCase();

  const existente = await buscarPorClave(baseDatos, clienteId, clave);
  if (existente) return { cita: aCita(existente, ahora()), creada: false };

  // D-116: el teléfono se pide al confirmar la primera cita, no al crear la cuenta. Va después de la
  // clave de idempotencia (una cita ya creada se devuelve igual) y antes de preparar. Solo la cita
  // del propio cliente: las que registra el personal, reprogramar, cancelar y cambiar servicio no.
  const cliente = await baseDatos.usuario.findUnique({
    where: { id: clienteId },
    select: { telefono: true },
  });
  if (!cliente?.telefono) {
    throw new ErrorNegocio('TELEFONO_REQUERIDO', 409, 'Agrega tu teléfono para confirmar la cita');
  }

  // Candidatos a bloquear (CU-07 A3), antes de abrir la transaccion. Sus errores (pasos 3 y 4 de
  // §8.5) salen aqui sin bloquear a nadie; dentro se vuelven a validar con lecturas actuales.
  const { candidatos } = await preparar(baseDatos, entrada.barberiaId, entrada);
  const consultaEstiloId = await validarConsultaEstilo(clienteId, entrada);
  const solicitud: Solicitud = {
    consultaEstiloId,
    entrada,
    clienteId,
    clave,
    inicio: new Date(entrada.iniciaEn), // ISO con cualquier desfase, normalizado a UTC
    notas: entrada.notas === undefined || entrada.notas === '' ? null : entrada.notas,
  };

  for (let intento = 0; ; intento += 1) {
    try {
      const resultado = await baseDatos.$transaction(
        (tx) => reservarEnTransaccion(tx, candidatos, solicitud),
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 10_000,
          timeout: 10_000,
        },
      );
      eliminarFotosReferencia(resultado.vencidas.fotos);
      // NOT-02, RN-NOT-A: tras el commit y sin esperar. Las vencidas (RN-34) avisan aunque la clave
      // estuviera repetida, porque su cancelacion si se confirmo.
      for (const vencidaId of resultado.vencidas.ids) avisarCita('CITA_CANCELADA', vencidaId);
      // D-126: se decide con el estado que devolvió la transacción de creación, no releyendo la cita:
      // una reserva con anticipo (PENDIENTE) no avisa; avisa el pago al confirmarla.
      if (resultado.creada && resultado.fila.estado === 'CONFIRMADA')
        avisarCita('CITA_CREADA', resultado.fila.id);
      return { cita: aCita(resultado.fila, resultado.instante), creada: resultado.creada };
    } catch (error) {
      // D-19: la restriccion de respaldo vio un cruce que la logica no detecto.
      if (esCruceDeCitas(error)) throw ERRORES_BARBERO.HORARIO_OCUPADO();
      // D2: otra solicitud con la misma clave inserto primero. El unico indice de Cita que puede
      // repetirse es (clienteId, claveIdempotencia): el id lo genera la base.
      if (esDuplicado(error)) {
        const repetida = await buscarPorClave(baseDatos, clienteId, clave);
        if (repetida) return { cita: aCita(repetida, ahora()), creada: false };
        throw error;
      }
      // Tiempo agotado, conflicto o interbloqueo: se repite completa y vera lo ya creado.
      if (esReintentable(error) && intento < MAXIMO_REINTENTOS) continue;
      throw error;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// GET /citas/mias y GET /citas/:id (T3.4, RES-07, RES-08, RES-09, HU-RES-03, SEG-05, PO-06).

const ESTADOS_ACTIVOS: readonly string[] = ['PENDIENTE', 'CONFIRMADA'];

// <cita resumida>: <cita> sin notas, direccion ni datos de cancelacion, con tieneResena y
// puedeResenar calculados en el servidor (adelanto D-59 en T8.15).
function aCitaResumida(fila: FilaCita, instante: Date): CitaResumida {
  const cita = aCita(fila, instante);
  const tieneResena = fila.resena !== null;
  return {
    id: cita.id,
    estado: cita.estado,
    iniciaEn: cita.iniciaEn,
    terminaEn: cita.terminaEn,
    duracionReserva: cita.duracionReserva,
    precioReserva: cita.precioReserva,
    anticipoVenceEn: cita.anticipoVenceEn,
    barberia: {
      id: cita.barberia.id,
      nombre: cita.barberia.nombre,
      telefono: cita.barberia.telefono,
      urlPortada: urlPublicaArchivo(fila.barberia.archivoPortada),
      zonaHoraria: fila.barberia.zonaHoraria,
    },
    servicio: cita.servicio,
    barbero: cita.barbero,
    puedeCancelar: cita.puedeCancelar,
    tieneResena,
    puedeResenar: puedeResenarCita(fila.estado, fila.completadaEn, tieneResena, instante),
  };
}

// RES-07, RES-08, D3. Solo citas del usuario autenticado como cliente, de cualquier barberia
// (SEG-05). Ascendente si todos los estados pedidos son activos; si no, o sin estado, descendente.
// Empate por id para que la paginacion sea estable.
export async function misCitas(
  clienteId: string,
  consulta: ConsultaMisCitas,
): Promise<RespuestaMisCitas> {
  const { estado, desde, hasta, pagina, limite } = consulta;
  const where: Prisma.CitaWhereInput = {
    clienteId,
    ...(estado ? { estado: { in: estado } } : {}),
    ...(desde || hasta
      ? {
          iniciaEn: {
            ...(desde ? { gte: new Date(desde) } : {}),
            ...(hasta ? { lte: new Date(hasta) } : {}),
          },
        }
      : {}),
  };
  const direccion: Prisma.SortOrder =
    estado && estado.every((valor) => ESTADOS_ACTIVOS.includes(valor)) ? 'asc' : 'desc';

  const [total, filas] = await Promise.all([
    baseDatos.cita.count({ where }),
    baseDatos.cita.findMany({
      where,
      orderBy: [{ iniciaEn: direccion }, { id: direccion }],
      skip: (pagina - 1) * limite,
      take: limite,
      select: SELECCION_CITA,
    }),
  ]);
  const instante = ahora();
  return {
    datos: filas.map((fila) => aCitaResumida(fila, instante)),
    meta: { pagina, limite, total },
  };
}

const MS_CIERRE = 24 * 60 * MS_MINUTO; // RN-20

// Foto de referencia (T4.11, D-38, RN-31): URL temporal de 10 minutos; nula sin foto o en estado
// final (aunque quede una clave por borrar).
const SEGUNDOS_URL_FOTO = 10 * 60;

async function urlFotoReferencia(estado: string, clave: string | null): Promise<string | null> {
  if (clave === null || !ESTADOS_ACTIVOS.includes(estado)) return null;
  return almacenArchivos().urlTemporal(clave, SEGUNDOS_URL_FOTO);
}

// RN-20, AGE-11: CONFIRMADA que termino hace 24 h o mas (limite incluido); el estado no cambia.
export function pendienteDeCierre(estado: string, terminaEn: Date, instante: Date): boolean {
  return estado === 'CONFIRMADA' && terminaEn.getTime() + MS_CIERRE <= instante.getTime();
}

// AGE-04, AGE-07, RNF-17, D-82: solo clave opaca, nombre y telefono del cliente; nunca correo.
export function clienteDeCita(
  fila: {
    cliente: { nombre: string; telefono: string | null } | null;
    nombreCliente: string | null;
    telefonoCliente: string | null;
  },
  clave: string | null = null,
): ClienteCita {
  return fila.cliente
    ? { clave, nombre: fila.cliente.nombre, telefono: fila.cliente.telefono }
    : { clave, nombre: fila.nombreCliente, telefono: fila.telefonoCliente };
}

// Para decidir quien ve la cita (T4.2) y armar la vista del personal. pagos: solo los APROBADO, los
// unicos que cuentan para el monto sugerido y el pago expuesto (T4.3, RN-36, D-46).
export const SELECCION_DETALLE = {
  ...SELECCION_CITA,
  barberiaId: true,
  barberia: {
    select: {
      id: true,
      nombre: true,
      direccion: true,
      telefono: true,
      minutosMinCancelacion: true,
      archivoPortada: true,
      zonaHoraria: true,
      latitud: true,
      longitud: true,
    },
  },
  clienteId: true,
  nombreCliente: true,
  telefonoCliente: true,
  cliente: { select: { id: true, nombre: true, telefono: true } },
  archivoFotoReferencia: true,
  perfilBarbero: {
    select: {
      id: true,
      nombreVisible: true,
      archivoFoto: true,
      membresia: { select: { usuarioId: true } },
    },
  },
  pagos: {
    where: { estado: 'APROBADO' },
    select: { id: true, tipo: true, metodo: true, monto: true, motivoAjuste: true, creadoEn: true },
  },
  resena: {
    select: { ...SELECCION_RESENA, oculta: true },
  },
} satisfies Prisma.CitaSelect;

export type FilaDetalle = Prisma.CitaGetPayload<{ select: typeof SELECCION_DETALLE }>;

// Quien es el usuario ante la cita como personal (§2.4, D-18, D-41): PERSONAL = membresia ACTIVO en
// la barberia (activa) de la cita y propietario o barbero asignado; NO_ASIGNADO = barbero de esa
// barberia que no es el asignado; SIN_MEMBRESIA = ninguna de las anteriores (cliente u otro).
export type AccesoPersonal = 'PERSONAL' | 'NO_ASIGNADO' | 'SIN_MEMBRESIA';

export async function accesoPersonal(
  cliente: ClienteBaseDatos,
  usuarioId: string,
  cita: { barberiaId: string; perfilBarbero: { membresia: { usuarioId: string } } },
): Promise<AccesoPersonal> {
  const membresia = await cliente.membresia.findFirst({
    where: {
      usuarioId,
      barberiaId: cita.barberiaId,
      estado: 'ACTIVO',
      barberia: { activo: true },
    },
    select: { rol: true },
  });
  if (!membresia) return 'SIN_MEMBRESIA';
  return membresia.rol === 'PROPIETARIO' || cita.perfilBarbero.membresia.usuarioId === usuarioId
    ? 'PERSONAL'
    : 'NO_ASIGNADO';
}

// RN-32, RN-36, D-46, RN-PAG-A: precioReserva menos la suma de los ANTICIPO APROBADO, en Decimal y
// nunca negativo (un anticipo igual o mayor al precio deja 0).
export function montoSugerido(
  precio: Prisma.Decimal,
  pagos: { tipo: string; monto: Prisma.Decimal }[],
): Prisma.Decimal {
  const anticipos = pagos
    .filter((pago) => pago.tipo === 'ANTICIPO')
    .reduce((suma, pago) => suma.plus(pago.monto), new Prisma.Decimal(0));
  return Prisma.Decimal.max(precio.minus(anticipos), 0);
}

// D-59: barberia ampliada, cancelableHastaEn (solo activa) y anticipoPagado, de la misma consulta.
function extrasDetalle(fila: FilaDetalle, personal = false) {
  const activa = ESTADOS_ACTIVOS.includes(fila.estado);
  const { latitud, longitud, archivoPortada, zonaHoraria } = fila.barberia;
  const anticipo = fila.pagos.find((pago) => pago.tipo === 'ANTICIPO');
  return {
    barberia: {
      id: fila.barberia.id,
      nombre: fila.barberia.nombre,
      direccion: fila.barberia.direccion,
      telefono: fila.barberia.telefono,
      urlPortada: urlPublicaArchivo(archivoPortada),
      zonaHoraria,
      latitud: latitud === null ? null : latitud.toNumber(),
      longitud: longitud === null ? null : longitud.toNumber(),
    },
    // Personal: hasta el inicio (RN-14); cliente: iniciaEn - minutosMinCancelacion (RN-13).
    cancelableHastaEn: activa
      ? new Date(
          fila.iniciaEn.getTime() - (personal ? 0 : plazoCancelacion(fila) * MS_MINUTO),
        ).toISOString()
      : null,
    anticipoPagado: anticipo ? anticipo.monto.toFixed(2) : null,
  };
}

// Vista del personal (T4.2, T4.3): <cita> con cliente, pendienteDeCierre, puedeCancelar = activa e
// iniciaEn > ahora (RN-14, sin plazo minimo), montoSugerido (solo CONFIRMADA) y el FINAL APROBADO.
// urlFotoReferencia: la URL temporal ya pedida (urlFotoReferencia) o nula.
export function aCitaPersonal(
  fila: FilaDetalle,
  instante: Date,
  urlFoto: string | null,
  info: InfoClienteCita = { clave: null, marcaCliente: null },
): CitaPersonal {
  const final = fila.pagos.find((pago) => pago.tipo === 'FINAL');
  const tieneResena = fila.resena !== null;
  return {
    ...aCita(fila, instante),
    ...extrasDetalle(fila, true),
    urlFotoReferencia: urlFoto,
    tieneResena,
    puedeResenar: false,
    resena: null,
    puedeCancelar:
      ESTADOS_ACTIVOS.includes(fila.estado) && fila.iniciaEn.getTime() > instante.getTime(),
    cliente: clienteDeCita(fila, info.clave),
    marcaCliente: info.marcaCliente,
    pendienteDeCierre: pendienteDeCierre(fila.estado, fila.terminaEn, instante),
    montoSugerido:
      fila.estado === 'CONFIRMADA'
        ? montoSugerido(fila.precioReserva, fila.pagos).toFixed(2)
        : null,
    pago: final
      ? {
          id: final.id,
          tipo: final.tipo,
          metodo: final.metodo,
          monto: final.monto.toFixed(2),
          motivoAjuste: final.motivoAjuste,
          // En la base es creadoEn; la API lo expone como registradoEn (D-46, sin migracion).
          registradoEn: final.creadoEn.toISOString(),
        }
      : null,
  };
}

// RES-09, PO-06; T4.2 (AGE-04, AGE-07, AGE-11, RN-18, D-18, D-41, SEG-05). Ve la cita:
// - el personal con membresia ACTIVO en la barberia (activa) de la cita: el propietario siempre y el
//   barbero solo si es el asignado (otro barbero: NO_ENCONTRADO, D-41). Recibe <cita> con cliente,
//   pendienteDeCierre y puedeCancelar = activa e iniciaEn > ahora (RN-14, sin plazo minimo);
// - si no, el cliente duenio (tambien un barbero que reservo como cliente, D-31): <cita> con RN-13.
// Ajena, inexistente o id que no es UUID: el mismo NO_ENCONTRADO, sin revelar que existe.
export async function detalleCita(usuarioId: string, id: string): Promise<DetalleCita> {
  const resultado = esquemaUuid.safeParse(id);
  if (!resultado.success) throw noEncontrado('No encontramos esa cita');
  const fila = await baseDatos.cita.findFirst({
    where: { id: resultado.data.toLowerCase() },
    select: SELECCION_DETALLE,
  });
  if (!fila) throw noEncontrado('No encontramos esa cita');

  const acceso = await accesoPersonal(baseDatos, usuarioId, fila);
  const instante = ahora();

  if (acceso !== 'PERSONAL' && fila.clienteId !== usuarioId) {
    throw noEncontrado('No encontramos esa cita');
  }
  // La URL se pide solo despues de comprobar el acceso (D-38, RN-27).
  const urlFoto = await urlFotoReferencia(fila.estado, fila.archivoFotoReferencia);
  if (acceso === 'PERSONAL') {
    const marcas = await enriquecerCitasConMarcas(fila.barberiaId, fila.barberia.zonaHoraria, [
      fila,
    ]);
    return aCitaPersonal(fila, instante, urlFoto, marcas.get(fila.id));
  }
  // El cliente no recibe montoSugerido ni pago (D-46); recibe estado y resumen de su resena (D-59).
  const tieneResena = fila.resena !== null;
  return {
    ...aCita(fila, instante),
    ...extrasDetalle(fila),
    urlFotoReferencia: urlFoto,
    tieneResena,
    puedeResenar: puedeResenarCita(fila.estado, fila.completadaEn, tieneResena, instante),
    resena: fila.resena && !fila.resena.oculta ? aResena(fila.resena, usuarioId) : null,
  };
}

// ---------------------------------------------------------------------------------------------
// PATCH /citas/:id/cancelar (T3.5, RES-10, HU-RES-02, RN-13, RN-15, RN-16, RN-17, PO-06, PO-08,
// PO-09). T4.3 (AGE-05, RN-14, RN-17, D-30, D-41): tambien el barbero asignado y el propietario, con
// motivo obligatorio y sin plazo minimo, pero antes del inicio.

// Lo minimo para decidir quien cancela y si se puede.
const SELECCION_CANCELACION = {
  politicaAnticipo: true,
  estado: true,
  iniciaEn: true,
  barberiaId: true,
  clienteId: true,
  archivoFotoReferencia: true,
  barberia: { select: { telefono: true, minutosMinCancelacion: true } },
  perfilBarbero: { select: { membresia: { select: { usuarioId: true } } } },
} satisfies Prisma.CitaSelect;

type FilaCancelacion = Prisma.CitaGetPayload<{ select: typeof SELECCION_CANCELACION }>;

const transicionInvalida = () =>
  new ErrorNegocio('TRANSICION_INVALIDA', 409, 'Esta cita ya no se puede cancelar');

// Orden: estado no final (TRANSICION_INVALIDA, RN-16) y momento. Personal: antes del inicio
// (iniciaEn > ahora; si no, TRANSICION_INVALIDA, RN-14, D-41). Cliente: plazo (CANCELACION_TARDIA
// con el telefono de la barberia, RN-13: el limite exacto vale).
function validarCancelacion(fila: FilaCancelacion, personal: boolean, instante: Date): void {
  if (!ESTADOS_ACTIVOS.includes(fila.estado)) throw transicionInvalida();
  if (personal) {
    if (fila.iniciaEn.getTime() <= instante.getTime()) throw transicionInvalida();
    return;
  }
  const limite = fila.iniciaEn.getTime() - plazoCancelacion(fila) * MS_MINUTO;
  if (instante.getTime() > limite) {
    throw new ErrorNegocio(
      'CANCELACION_TARDIA',
      409,
      'Pasó el tiempo límite para cancelar en línea; llama a la barbería',
      { telefono: fila.barberia.telefono },
    );
  }
}

interface CitaCancelada {
  fila: FilaCita;
  instante: Date;
  fotoReferencia: string | null;
  devolucionId: string | null;
}

async function cancelarEnTransaccion(
  tx: Prisma.TransactionClient,
  usuarioId: string,
  id: string,
  motivo: string | null,
): Promise<CitaCancelada> {
  // Bloquea la fila: la clave de la foto que se lee es la que se suelta (RN-AGE-A). Las solicitudes
  // simultaneas esperan aqui y despues ven la cita ya CANCELADA (RN-17: una sola auditoria).
  await tx.$queryRaw`SELECT id FROM citas WHERE id = ${id}::uuid FOR UPDATE`;
  const instante = ahora();
  const actual = await tx.cita.findFirst({ where: { id }, select: SELECCION_CANCELACION });
  if (!actual) throw noEncontrado('No encontramos esa cita');

  // Personal de la cita (propietario o barbero asignado, D-41) o, si no, el cliente duenio; otro
  // (companero no asignado, otra barberia, otra clienta): NO_ENCONTRADO (PO-06).
  const personal = (await accesoPersonal(tx, usuarioId, actual)) === 'PERSONAL';
  if (!personal && actual.clienteId !== usuarioId) throw noEncontrado('No encontramos esa cita');
  // RN-17: el personal siempre indica el motivo.
  if (personal && motivo === null) {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
      { campo: 'motivo', mensaje: 'Indica el motivo de la cancelación' },
    ]);
  }
  validarCancelacion(actual, personal, instante);

  // Una sola actualizacion condicionada (RN-17), de respaldo del bloqueo de la fila.
  const { count } = await tx.cita.updateMany({
    where: {
      id,
      estado: { in: ['PENDIENTE', 'CONFIRMADA'] },
      iniciaEn: personal
        ? { gt: instante }
        : {
            gte: new Date(instante.getTime() + plazoCancelacion(actual) * MS_MINUTO),
          },
    },
    data: {
      estado: 'CANCELADA',
      canceladaPorId: usuarioId,
      canceladaEn: instante,
      motivoCancelacion: motivo,
      // Estado final: la foto de referencia se suelta aqui y se borra tras el commit.
      archivoFotoReferencia: null,
    },
  });
  if (count === 0) throw transicionInvalida();

  // CU-08, §11.7: cita cancelada (usuario, cita, barberia, fecha y hora). Sin el motivo.
  await tx.registroAuditoria.create({
    data: {
      barberiaId: actual.barberiaId,
      actorId: usuarioId,
      accion: 'CITA_CANCELADA',
      tipoEntidad: 'Cita',
      entidadId: id,
      antes: { estado: actual.estado },
      despues: {
        estado: 'CANCELADA',
        canceladaPorId: usuarioId,
        canceladaEn: instante.toISOString(),
      },
    },
  });

  const fila = await tx.cita.findFirstOrThrow({ where: { id }, select: SELECCION_CITA });
  const devolucionId = await solicitarDevolucion(tx, id, actual.barberiaId, instante);
  return { fila, instante, fotoReferencia: actual.archivoFotoReferencia, devolucionId };
}

// RES-10, AGE-05. Libera el horario al instante (RN-15): la cita CANCELADA ya no ocupa
// ex_citas_barbero_sin_cruce ni la disponibilidad.
export async function cancelarCita(
  usuarioId: string,
  id: string,
  entrada: EntradaCancelarCita,
): Promise<Cita> {
  const resultado = esquemaUuid.safeParse(id);
  if (!resultado.success) throw noEncontrado('No encontramos esa cita');
  const motivo = entrada.motivo === undefined || entrada.motivo === '' ? null : entrada.motivo;

  const cancelada = await baseDatos.$transaction(
    (tx) => cancelarEnTransaccion(tx, usuarioId, resultado.data.toLowerCase(), motivo),
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 10_000,
      timeout: 10_000,
    },
  );
  eliminarFotosReferencia(cancelada.fotoReferencia === null ? [] : [cancelada.fotoReferencia]);
  // NOT-02, RN-NOT-B, D-30: tras el commit y sin esperar; no avisa a quien cancelo (si cancela el
  // propietario, avisa al cliente y al barbero).
  avisarCita('CITA_CANCELADA', cancelada.fila.id, cancelada.devolucionId !== null);
  if (cancelada.devolucionId)
    await procesarReversoPendiente(cancelada.devolucionId, cancelada.fila.barberia.id);
  return aCita(cancelada.fila, cancelada.instante);
}

// ---------------------------------------------------------------------------------------------
// PATCH /citas/:id/reprogramar (E4D.C, T10.9, RES-11, D-71): solo el cliente duenio, dentro del
// plazo de cancelacion, cambiando fecha/hora y opcionalmente barbero con el mismo servicio y en la
// misma barberia. Conserva precioReserva, duracionReserva, notas, foto de referencia y Pago
// ANTICIPO; reinicia recordatorios; audita CITA_REPROGRAMADA; libera el horario anterior (D-52);
// avisa al/los barberos sin avisar al cliente.

interface ResultadoReprogramacion {
  fila: FilaCita;
  instante: Date;
  vencidas: Vencidas;
  barberiaId: string;
  // D-146: null si el servicio no cambio.
  servicioAnteriorNombre: string | null;
  clienteNombreCorto: string | null;
  cambioBarbero: boolean;
  anteriorIniciaEn: Date;
  anteriorUsuarioId: string;
  nuevoUsuarioId: string;
}

const reprogramacionInvalida = () =>
  new ErrorNegocio('TRANSICION_INVALIDA', 409, 'Esta cita ya no se puede reprogramar');

function avisarReprogramacion(
  clienteId: string,
  datos: {
    citaId: string;
    servicioNombre: string;
    zona: string;
    anteriorIniciaEn: Date;
    nuevaIniciaEn: Date;
    cambioBarbero: boolean;
    anteriorUsuarioId: string;
    nuevoUsuarioId: string;
    // D-126: una cita PENDIENTE por anticipo no avisa a nadie al reprogramarse.
    confirmada: boolean;
    // D-146: el servicio anterior cuando tambien cambio; sigue siendo un solo aviso.
    servicioAnteriorNombre: string | null;
  },
): void {
  const {
    citaId,
    servicioAnteriorNombre,
    servicioNombre,
    zona,
    anteriorIniciaEn,
    nuevaIniciaEn,
    cambioBarbero,
    anteriorUsuarioId,
    nuevoUsuarioId,
    confirmada,
  } = datos;
  // RN-NOT-B, D-126: el cliente no recibe aviso por su propio cambio y se borran sus avisos
  // anteriores de la cita (su «Cita confirmada» ya tiene otra fecha).
  rastrearAvisoSegundoPlano(retirarAvisosDeCita(clienteId, citaId));
  if (!confirmada) return;
  const detalleAnterior = `${servicioAnteriorNombre ?? servicioNombre}, ${fechaLocal(anteriorIniciaEn, zona)}`;
  const detalleNuevo = `${servicioNombre}, ${fechaLocal(nuevaIniciaEn, zona)}`;
  const envios: Array<
    [
      string,
      {
        titulo: string;
        cuerpo: string;
        datos: {
          tipo: 'CITA_CREADA' | 'CITA_CANCELADA' | 'CITA_SERVICIO_CAMBIADO';
          citaId: string;
        };
      },
    ]
  > = cambioBarbero
    ? [
        [
          anteriorUsuarioId,
          {
            titulo: 'Cita cancelada',
            cuerpo: `Cita reprogramada a otro barbero: ${detalleAnterior}`,
            datos: { tipo: 'CITA_CANCELADA', citaId },
          },
        ],
        [
          nuevoUsuarioId,
          {
            titulo: 'Nueva cita',
            cuerpo: detalleNuevo,
            datos: { tipo: 'CITA_CREADA', citaId },
          },
        ],
      ]
    : [
        [
          nuevoUsuarioId,
          servicioAnteriorNombre === null
            ? {
                titulo: 'Cita reprogramada',
                cuerpo: detalleNuevo,
                datos: { tipo: 'CITA_CREADA', citaId },
              }
            : {
                titulo: 'Cita cambiada',
                cuerpo: `${servicioAnteriorNombre} → ${servicioNombre} · ${fechaLocal(nuevaIniciaEn, zona)}`,
                datos: { tipo: 'CITA_SERVICIO_CAMBIADO', citaId },
              },
        ],
      ];

  for (const [usuarioDestino, aviso] of envios) {
    // Nunca al cliente (es quien actua), tampoco si un barbero reservo consigo mismo.
    if (usuarioDestino === clienteId) continue;
    rastrearAvisoSegundoPlano(
      enviarAvisoAUsuario(usuarioDestino, aviso, { iniciaEn: nuevaIniciaEn }).catch(
        (error: unknown) =>
          registro.error(
            {
              tipo: aviso.datos.tipo,
              citaId,
              error: error instanceof Error ? error.message : 'desconocido',
            },
            'No se pudo enviar el aviso push de reprogramacion',
          ),
      ),
    );
  }
}

export async function reprogramarCita(
  usuarioId: string,
  id: string,
  entrada: EntradaReprogramarCita,
): Promise<Cita> {
  const resultadoId = esquemaUuid.safeParse(id);
  if (!resultadoId.success) throw noEncontrado('No encontramos esa cita');
  const citaId = resultadoId.data.toLowerCase();
  const nuevoInicio = new Date(entrada.iniciaEn);
  const servicioPedido = entrada.servicioId?.toLowerCase();

  for (let intento = 0; ; intento += 1) {
    const previa = await baseDatos.cita.findFirst({
      where: { id: citaId },
      select: {
        barberiaId: true,
        servicioId: true,
        perfilBarberoId: true,
        clienteId: true,
        perfilBarbero: { select: { membresia: { select: { usuarioId: true } } } },
      },
    });
    if (!previa) throw noEncontrado('No encontramos esa cita');
    if (previa.clienteId !== usuarioId) {
      if ((await accesoPersonal(baseDatos, usuarioId, previa)) === 'PERSONAL') {
        throw new ErrorNegocio(
          'ACCESO_DENEGADO',
          403,
          'Solo el cliente de la cita puede reprogramarla',
        );
      }
      throw noEncontrado('No encontramos esa cita');
    }

    const destinoId = entrada.barberoId ? entrada.barberoId.toLowerCase() : previa.perfilBarberoId;
    if (destinoId !== previa.perfilBarberoId) {
      const existeDestino = await baseDatos.perfilBarbero.findFirst({
        where: {
          id: destinoId,
          barberiaId: previa.barberiaId,
          membresia: {
            barberiaId: previa.barberiaId,
            estado: { not: 'INVITADO' },
            usuario: { activo: true },
          },
        },
        select: { id: true },
      });
      if (!existeDestino) throw noEncontrado('No encontramos ese barbero');
    }

    // Orden determinista de bloqueos: perfiles de barbero (por id) -> usuario cliente -> cita.
    const bloqueados = [...new Set([previa.perfilBarberoId, destinoId])].sort();

    const ejecutar = async (
      tx: Prisma.TransactionClient,
    ): Promise<ResultadoReprogramacion | null> => {
      for (const perfilId of bloqueados) {
        await tx.$queryRaw`SELECT id FROM perfiles_barbero WHERE id = ${perfilId}::uuid FOR UPDATE`;
      }
      await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${usuarioId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM citas WHERE id = ${citaId}::uuid FOR UPDATE`;

      const instante = ahora();
      const actual = await tx.cita.findFirst({
        where: { id: citaId },
        select: {
          barberiaId: true,
          servicioId: true,
          clienteId: true,
          perfilBarberoId: true,
          estado: true,
          politicaAnticipo: true,
          anticipoVenceEn: true,
          iniciaEn: true,
          terminaEn: true,
          duracionReserva: true,
          precioReserva: true,
          cliente: { select: { nombre: true, activo: true } },
          servicio: { select: { nombre: true } },
          pagos: {
            where: { tipo: 'ANTICIPO', estado: 'APROBADO' },
            select: { monto: true },
          },
          barberia: {
            select: {
              id: true,
              activo: true,
              publicada: true,
              visibleParaClientes: true,
              suscripcion: { select: SELECCION_VIGENCIA_RESERVAS },
              fechaRegresoEn: true,
              zonaHoraria: true,
              telefono: true,
              minutosMinCancelacion: true,
              minutosMinAnticipacion: true,
              diasMaxAnticipacion: true,
              maxCitasActivas: true,
              anticipoActivo: true,
            },
          },
          perfilBarbero: { select: { membresia: { select: { usuarioId: true } } } },
        },
      });
      if (!actual || actual.clienteId !== usuarioId) throw noEncontrado('No encontramos esa cita');
      // Si el propietario reasigno la cita mientras esperabamos el bloqueo, reintentamos.
      if (actual.perfilBarberoId !== previa.perfilBarberoId) return null;

      if (!ESTADOS_ACTIVOS.includes(actual.estado)) throw reprogramacionInvalida();
      if (
        actual.estado === 'PENDIENTE' &&
        actual.anticipoVenceEn !== null &&
        actual.anticipoVenceEn.getTime() <= instante.getTime()
      ) {
        throw reprogramacionInvalida();
      }
      // D-146: un servicioId igual al actual no es un cambio. Cambiar de servicio exige CONFIRMADA
      // (RN-CS-A): la PENDIENTE tiene un cobro en curso por el importe del servicio reservado.
      const cambiaServicio = servicioPedido !== undefined && servicioPedido !== actual.servicioId;
      if (cambiaServicio && actual.estado !== 'CONFIRMADA') throw cambioServicioInvalido();

      // Plazo de cancelacion de la cita ACTUAL (RN-13, D-71): exacto en el limite vale.
      const limite = actual.iniciaEn.getTime() - plazoCancelacion(actual) * MS_MINUTO;
      if (instante.getTime() > limite) {
        throw new ErrorNegocio(
          'CANCELACION_TARDIA',
          409,
          'Pasó el tiempo límite para cambiar esta cita en línea; llama a la barbería',
          { telefono: actual.barberia.telefono },
        );
      }

      const cambiaHorario =
        nuevoInicio.getTime() !== actual.iniciaEn.getTime() || destinoId !== actual.perfilBarberoId;
      if (!cambiaHorario && !cambiaServicio) {
        throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
          { campo: 'iniciaEn', mensaje: 'Elige una fecha, hora o barbero diferente' },
        ]);
      }

      if (!actual.barberia.activo || !actual.barberia.publicada) {
        throw noEncontrado('No encontramos esa barbería');
      }
      if (!barberiaAceptaReservas(actual.barberia)) {
        throw errorBarberiaPausada(actual.barberia, instante);
      }
      if (!IANAZone.isValidZone(actual.barberia.zonaHoraria)) {
        throw new Error(`Zona horaria no valida en la barberia ${actual.barberia.id}`);
      }

      const destino = await tx.perfilBarbero.findFirst({
        where: {
          id: destinoId,
          barberiaId: actual.barberiaId,
          atiende: true,
          membresia: {
            barberiaId: actual.barberiaId,
            estado: { not: 'INVITADO' },
            usuario: { activo: true },
          },
        },
        select: {
          id: true,
          membresia: { select: { estado: true, usuarioId: true } },
          servicios: {
            where: { servicioId: cambiaServicio ? servicioPedido : actual.servicioId },
            select: { servicioId: true },
          },
        },
      });
      if (!destino) throw noEncontrado('No encontramos ese barbero');
      if (destino.membresia.estado !== 'ACTIVO') {
        throw new ErrorNegocio('RECURSO_INACTIVO', 409, 'Ese barbero ya no está disponible');
      }
      const servicioNuevo = cambiaServicio
        ? await tx.servicio.findFirst({
            where: { id: servicioPedido, barberiaId: actual.barberiaId },
            select: {
              id: true,
              nombre: true,
              activo: true,
              precio: true,
              duracionMinutos: true,
            },
          })
        : null;
      if (cambiaServicio && !servicioNuevo) throw noEncontrado('No encontramos ese servicio');
      if (servicioNuevo && !servicioNuevo.activo) {
        throw new ErrorNegocio('RECURSO_INACTIVO', 409, 'Ese servicio ya no está disponible');
      }
      if (destino.servicios.length === 0) {
        throw new ErrorNegocio('SERVICIO_NO_OFRECIDO', 422, 'Ese barbero no ofrece el servicio');
      }
      if (servicioNuevo) exigirAnticipoCubierto(actual.pagos, servicioNuevo.precio);

      // RN-34: cancelar PENDIENTE vencidas del barbero destino antes de validar disponibilidad.
      const vencidas = await cancelarVencidas(tx, instante, [destinoId]);

      // RN-06 y RN-07 miran la hora nueva: cambiar solo el servicio no las vuelve a pedir.
      if (cambiaHorario) validarFecha(actual.barberia, nuevoInicio, instante);
      const duracion = servicioNuevo?.duracionMinutos ?? actual.duracionReserva;
      const nuevoFin = new Date(nuevoInicio.getTime() + duracion * MS_MINUTO);
      // Sin moverse y sin alargarse, la cita sigue cabiendo (como en PATCH /citas/:id/servicio).
      if (cambiaHorario || nuevoFin.getTime() > actual.terminaEn.getTime()) {
        const local = diaLocal(
          DateTime.fromJSDate(nuevoInicio, { zone: actual.barberia.zonaHoraria }).startOf('day'),
        );
        const finDia = local.dia.plus({ days: 1 }).startOf('day');
        const datos = await cargarRango(
          tx,
          actual.barberiaId,
          [destinoId],
          local.dia.toJSDate(),
          finDia.toJSDate(),
          instante,
          citaId,
        );
        elegirBarbero([destinoId], local, finDia.toMillis(), datos, {
          inicio: nuevoInicio.getTime(),
          fin: nuevoFin.getTime(),
        });

        // RN-08: cruce con otra cita activa del cliente (excluye esta cita y NO cuenta
        // maxCitasActivas).
        const cruce = await tx.cita.findFirst({
          where: {
            clienteId: usuarioId,
            id: { not: citaId },
            iniciaEn: { lt: nuevoFin },
            terminaEn: { gt: nuevoInicio },
            ...filtroCitaActiva(instante),
          },
          select: { id: true },
        });
        if (cruce) {
          throw new ErrorNegocio('CRUCE_DEL_CLIENTE', 409, 'Ya tienes una cita en ese horario');
        }
      }

      // La aceptacion original se conserva en auditoria. Tras mover la cita se mantiene el
      // plazo acordado y se recalcula solo la fecha limite, sin ampliar el tiempo para pagar.
      const politica = actual.politicaAnticipo
        ? esquemaPoliticaAnticipo.parse(actual.politicaAnticipo)
        : null;
      const vence =
        actual.estado === 'PENDIENTE' &&
        actual.anticipoVenceEn &&
        nuevoInicio < actual.anticipoVenceEn
          ? nuevoInicio
          : actual.anticipoVenceEn;
      // Misma fila: reserva el hueco nuevo y libera el anterior en una sola operacion (EXCLUDE
      // ex_citas_barbero_sin_cruce actua de respaldo). Reinicia marcas de recordatorio.
      const fila = await tx.cita.update({
        where: { id: citaId },
        data: {
          iniciaEn: nuevoInicio,
          terminaEn: nuevoFin,
          ...(politica && vence
            ? {
                anticipoVenceEn: vence,
                politicaAnticipo: {
                  ...politica,
                  venceEn: vence.toISOString(),
                  devolucionHastaEn: new Date(
                    nuevoInicio.getTime() - politica.minutosMinCancelacion * MS_MINUTO,
                  ).toISOString(),
                },
              }
            : {}),
          perfilBarberoId: destinoId,
          // RN-02, RN-03: el servicio nuevo congela su precio y duracion; notas, foto y pagos quedan.
          ...(servicioNuevo
            ? {
                servicioId: servicioNuevo.id,
                precioReserva: servicioNuevo.precio,
                duracionReserva: servicioNuevo.duracionMinutos,
              }
            : {}),
          ...(cambiaHorario
            ? { recordatorio24hEnviadoEn: null, recordatorio1hEnviadoEn: null }
            : {}),
        },
        select: SELECCION_CITA,
      });

      if (cambiaHorario) {
        await tx.registroAuditoria.create({
          data: {
            barberiaId: actual.barberiaId,
            actorId: usuarioId,
            accion: 'CITA_REPROGRAMADA',
            tipoEntidad: 'Cita',
            entidadId: citaId,
            antes: {
              perfilBarberoId: actual.perfilBarberoId,
              iniciaEn: actual.iniciaEn.toISOString(),
              terminaEn: actual.terminaEn.toISOString(),
            },
            despues: {
              perfilBarberoId: destinoId,
              iniciaEn: fila.iniciaEn.toISOString(),
              terminaEn: fila.terminaEn.toISOString(),
            },
          },
        });
      }
      if (servicioNuevo) await auditarCambioServicio(tx, usuarioId, citaId, actual, fila);

      return {
        fila,
        instante,
        vencidas,
        barberiaId: actual.barberiaId,
        servicioAnteriorNombre: servicioNuevo ? actual.servicio.nombre : null,
        clienteNombreCorto: actual.cliente
          ? formatearNombreCorto(actual.cliente.nombre, actual.cliente.activo)
          : null,
        cambioBarbero: destinoId !== actual.perfilBarberoId,
        anteriorIniciaEn: actual.iniciaEn,
        anteriorUsuarioId: actual.perfilBarbero.membresia.usuarioId,
        nuevoUsuarioId: destino.membresia.usuarioId,
      };
    };

    try {
      const resultado = await baseDatos.$transaction(ejecutar, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 10_000,
        timeout: 10_000,
      });
      if (resultado === null) {
        if (intento < MAXIMO_REINTENTOS) continue;
        throw reprogramacionInvalida();
      }
      eliminarFotosReferencia(resultado.vencidas.fotos);
      for (const vencidaId of resultado.vencidas.ids) avisarCita('CITA_CANCELADA', vencidaId);
      avisarReprogramacion(usuarioId, {
        citaId,
        servicioNombre: resultado.fila.servicio.nombre,
        zona: resultado.fila.barberia.zonaHoraria,
        anteriorIniciaEn: resultado.anteriorIniciaEn,
        nuevaIniciaEn: resultado.fila.iniciaEn,
        cambioBarbero: resultado.cambioBarbero,
        anteriorUsuarioId: resultado.anteriorUsuarioId,
        nuevoUsuarioId: resultado.nuevoUsuarioId,
        confirmada: resultado.fila.estado === 'CONFIRMADA',
        servicioAnteriorNombre: resultado.servicioAnteriorNombre,
      });
      if (resultado.servicioAnteriorNombre !== null) {
        solicitarOfrecerHorariosLiberados();
        // D-84: el cambio de servicio tambien queda en la bandeja del propietario.
        avisarCambioServicioPropietario({
          barberiaId: resultado.barberiaId,
          citaId,
          actorId: usuarioId,
          clienteNombreCorto: resultado.clienteNombreCorto,
          servicioAnterior: resultado.servicioAnteriorNombre,
          servicioNuevo: resultado.fila.servicio.nombre,
          iniciaEn: resultado.fila.iniciaEn,
          zona: resultado.fila.barberia.zonaHoraria,
        });
      }
      return aCita(resultado.fila, resultado.instante);
    } catch (error) {
      if (esCruceDeCitas(error)) throw ERRORES_BARBERO.HORARIO_OCUPADO();
      if (esReintentable(error) && intento < MAXIMO_REINTENTOS) continue;
      throw error;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// PATCH /citas/:id/servicio (O6, E4D.H, T10.36, D-83, RN-02, RN-03, RN-13, RN-23, RN-36,
// RN-CS-A, RN-CS-B): cambia el servicio de una cita CONFIRMADA.
// - En PENDIENTE (anticipo en cobro, RN-34) o estados finales → TRANSICION_INVALIDA (409).
// - Cliente duenio: solo dentro del plazo RN-13 (CANCELACION_TARDIA 409 con telefono fuera).
// - Personal (propietario activo o barbero asignado): en cualquier momento antes de cerrar.
// - Concurrencia obligatoria (skill reservas-concurrencia): FOR UPDATE barbero → vencidas →
//   FOR UPDATE cliente → FOR UPDATE cita + respaldo ex_citas_barbero_sin_cruce.

interface ResultadoCambioServicio {
  fila: FilaCita;
  instante: Date;
  vencidas: Vencidas;
  liberoTiempo: boolean;
  barberiaId: string;
  servicioAnteriorNombre: string;
  barberoUsuarioId: string;
  clienteId: string | null;
  clienteNombreCorto: string | null;
}

const cambioServicioInvalido = (
  mensaje = 'Solo puedes cambiar el servicio de una cita confirmada',
) => new ErrorNegocio('TRANSICION_INVALIDA', 409, mensaje);

// RN-36 (D-83): el anticipo aprobado se descuenta del nuevo precio; si lo supera, se rechaza.
function exigirAnticipoCubierto(
  pagos: { monto: Prisma.Decimal }[],
  precioNuevo: Prisma.Decimal,
): void {
  const anticipoPagado = pagos.reduce((suma, pago) => suma.plus(pago.monto), new Prisma.Decimal(0));
  if (anticipoPagado.gt(precioNuevo)) {
    throw new ErrorNegocio(
      'ANTICIPO_SUPERA_PRECIO',
      409,
      'El anticipo pagado supera el precio de ese servicio',
      { anticipoPagado: anticipoPagado.toFixed(2), precioNuevo: precioNuevo.toFixed(2) },
    );
  }
}

// §11.7 (D-83): auditoria "Cambio de servicio" con valor anterior y nuevo.
async function auditarCambioServicio(
  tx: Prisma.TransactionClient,
  actorId: string,
  citaId: string,
  antes: {
    barberiaId: string;
    servicioId: string;
    servicio: { nombre: string };
    precioReserva: Prisma.Decimal;
    duracionReserva: number;
    terminaEn: Date;
  },
  fila: FilaCita,
): Promise<void> {
  await tx.registroAuditoria.create({
    data: {
      barberiaId: antes.barberiaId,
      actorId,
      accion: 'CITA_SERVICIO_CAMBIADO',
      tipoEntidad: 'Cita',
      entidadId: citaId,
      antes: {
        servicioId: antes.servicioId,
        servicioNombre: antes.servicio.nombre,
        precioReserva: antes.precioReserva.toFixed(2),
        duracionReserva: antes.duracionReserva,
        terminaEn: antes.terminaEn.toISOString(),
      },
      despues: {
        servicioId: fila.servicio.id,
        servicioNombre: fila.servicio.nombre,
        precioReserva: fila.precioReserva.toFixed(2),
        duracionReserva: fila.duracionReserva,
        terminaEn: fila.terminaEn.toISOString(),
      },
    },
  });
}

// D-105: el personal ya no cambia el servicio desde terminaEn; lo registra al completar la cita.
const MENSAJE_CITA_TERMINADA = 'La cita ya terminó. Registra el servicio realizado al completarla.';

function avisarCambioServicio(
  actorId: string,
  datos: {
    barberiaId: string;
    citaId: string;
    servicioAnterior: string;
    servicioNuevo: string;
    iniciaEn: Date;
    zona: string;
    barberiaNombre: string;
    barberoUsuarioId: string;
    clienteId: string | null;
    clienteNombreCorto: string | null;
  },
): void {
  const {
    barberiaId,
    citaId,
    servicioAnterior,
    servicioNuevo,
    iniciaEn,
    zona,
    barberiaNombre,
    barberoUsuarioId,
    clienteId,
    clienteNombreCorto,
  } = datos;
  const cuando = fechaLocal(iniciaEn, zona);
  const avisoBarbero = {
    titulo: 'Servicio de cita cambiado',
    cuerpo: `${servicioAnterior} → ${servicioNuevo}, ${cuando}`,
    datos: { tipo: 'CITA_SERVICIO_CAMBIADO' as const, citaId },
  };
  // D-126: todo aviso al cliente sobre una cita dice la barbería.
  const avisoCliente = {
    ...avisoBarbero,
    cuerpo: `${servicioAnterior} → ${servicioNuevo} en ${barberiaNombre} · ${cuando}`,
  };
  const destinos = new Set<string>([barberoUsuarioId]);
  if (clienteId !== null) destinos.add(clienteId);
  // RN-NOT-B, D-126: quien cambia el servicio no recibe aviso y pierde los anteriores de esa cita.
  if (destinos.delete(actorId)) rastrearAvisoSegundoPlano(retirarAvisosDeCita(actorId, citaId));

  for (const usuarioDestino of destinos) {
    const aviso = usuarioDestino === clienteId ? avisoCliente : avisoBarbero;
    rastrearAvisoSegundoPlano(
      enviarAvisoAUsuario(usuarioDestino, aviso).catch((error: unknown) =>
        registro.error(
          {
            tipo: aviso.datos.tipo,
            citaId,
            error: error instanceof Error ? error.message : 'desconocido',
          },
          'No se pudo enviar el aviso push de cambio de servicio',
        ),
      ),
    );
  }

  // D-84: cuando el cliente cambia el servicio, tambien se avisa al propietario en el panel (sin push).
  if (clienteId !== null && actorId === clienteId) {
    avisarCambioServicioPropietario({
      barberiaId,
      citaId,
      actorId,
      clienteNombreCorto,
      servicioAnterior,
      servicioNuevo,
      iniciaEn,
      zona,
    });
  }
}

export async function cambiarServicioCita(
  usuarioId: string,
  id: string,
  entrada: EntradaCambiarServicioCita,
): Promise<Cita> {
  const resultadoId = esquemaUuid.safeParse(id);
  if (!resultadoId.success) throw noEncontrado('No encontramos esa cita');
  const citaId = resultadoId.data.toLowerCase();
  const nuevoServicioId = entrada.servicioId.toLowerCase();

  for (let intento = 0; ; intento += 1) {
    const previa = await baseDatos.cita.findFirst({
      where: { id: citaId },
      select: {
        barberiaId: true,
        perfilBarberoId: true,
        clienteId: true,
        perfilBarbero: { select: { membresia: { select: { usuarioId: true } } } },
      },
    });
    if (!previa) throw noEncontrado('No encontramos esa cita');
    const accesoPrevio = await accesoPersonal(baseDatos, usuarioId, previa);
    if (accesoPrevio !== 'PERSONAL' && previa.clienteId !== usuarioId) {
      throw noEncontrado('No encontramos esa cita');
    }

    const ejecutar = async (
      tx: Prisma.TransactionClient,
    ): Promise<ResultadoCambioServicio | null> => {
      // Orden determinista (skill reservas-concurrencia): barbero → cliente → cita.
      await tx.$queryRaw`SELECT id FROM perfiles_barbero WHERE id = ${previa.perfilBarberoId}::uuid FOR UPDATE`;
      const instante = ahora();
      const vencidas = await cancelarVencidas(tx, instante, [previa.perfilBarberoId]);
      if (previa.clienteId !== null) {
        await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${previa.clienteId}::uuid FOR UPDATE`;
      }
      await tx.$queryRaw`SELECT id FROM citas WHERE id = ${citaId}::uuid FOR UPDATE`;

      const actual = await tx.cita.findFirst({
        where: { id: citaId },
        select: {
          barberiaId: true,
          servicioId: true,
          clienteId: true,
          perfilBarberoId: true,
          estado: true,
          politicaAnticipo: true,
          iniciaEn: true,
          terminaEn: true,
          precioReserva: true,
          duracionReserva: true,
          cliente: { select: { nombre: true, activo: true } },
          servicio: { select: { nombre: true } },
          barberia: {
            select: {
              id: true,
              activo: true,
              zonaHoraria: true,
              telefono: true,
              minutosMinCancelacion: true,
            },
          },
          perfilBarbero: { select: { membresia: { select: { usuarioId: true } } } },
          pagos: {
            where: { tipo: 'ANTICIPO', estado: 'APROBADO' },
            select: { monto: true },
          },
        },
      });
      if (!actual) throw noEncontrado('No encontramos esa cita');
      if (actual.perfilBarberoId !== previa.perfilBarberoId) return null;

      const personal = (await accesoPersonal(tx, usuarioId, actual)) === 'PERSONAL';
      if (!personal && actual.clienteId !== usuarioId) {
        throw noEncontrado('No encontramos esa cita');
      }
      if (!actual.barberia.activo) throw noEncontrado('No encontramos esa cita');

      // Ajuste A (D-83, RN-CS-A): solo citas CONFIRMADA (PENDIENTE tiene cobro en pasarela).
      if (actual.estado !== 'CONFIRMADA') throw cambioServicioInvalido();

      // D-105: el personal solo cambia el servicio mientras ahora < terminaEn (en terminaEn ya no).
      if (personal && instante.getTime() >= actual.terminaEn.getTime()) {
        throw cambioServicioInvalido(MENSAJE_CITA_TERMINADA);
      }

      // Cliente: solo dentro del plazo RN-13 (limite exacto permitido). Personal: hasta terminaEn (D-105).
      if (!personal) {
        const limite = actual.iniciaEn.getTime() - plazoCancelacion(actual) * MS_MINUTO;
        if (instante.getTime() > limite) {
          throw new ErrorNegocio(
            'CANCELACION_TARDIA',
            409,
            'Pasó el tiempo límite para cambiar el servicio en línea; llama a la barbería',
            { telefono: actual.barberia.telefono },
          );
        }
      }

      if (nuevoServicioId === actual.servicioId) {
        throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
          { campo: 'servicioId', mensaje: 'Elige un servicio diferente al actual' },
        ]);
      }

      const servicioNuevo = await tx.servicio.findFirst({
        where: { id: nuevoServicioId, barberiaId: actual.barberiaId },
        select: { id: true, nombre: true, activo: true, precio: true, duracionMinutos: true },
      });
      if (!servicioNuevo) throw noEncontrado('No encontramos ese servicio');
      if (!servicioNuevo.activo) {
        throw new ErrorNegocio('RECURSO_INACTIVO', 409, 'Ese servicio ya no está disponible');
      }

      // RN-23: el barbero asignado debe ofrecer el servicio nuevo.
      const ofrece = await tx.servicioBarbero.findFirst({
        where: {
          perfilBarberoId: actual.perfilBarberoId,
          servicioId: servicioNuevo.id,
          barberiaId: actual.barberiaId,
        },
        select: { servicioId: true },
      });
      if (!ofrece) {
        throw new ErrorNegocio('SERVICIO_NO_OFRECIDO', 422, 'Ese barbero no ofrece el servicio');
      }

      exigirAnticipoCubierto(actual.pagos, servicioNuevo.precio);

      const nuevoTerminaEn = new Date(
        actual.iniciaEn.getTime() + servicioNuevo.duracionMinutos * MS_MINUTO,
      );
      const aumentaDuracion = nuevoTerminaEn.getTime() > actual.terminaEn.getTime();
      if (aumentaDuracion) {
        if (!IANAZone.isValidZone(actual.barberia.zonaHoraria)) {
          throw new Error(`Zona horaria no valida en la barberia ${actual.barberia.id}`);
        }
        const local = diaLocal(
          DateTime.fromJSDate(actual.iniciaEn, { zone: actual.barberia.zonaHoraria }).startOf(
            'day',
          ),
        );
        const finDia = local.dia.plus({ days: 1 }).startOf('day');
        const datos = await cargarRango(
          tx,
          actual.barberiaId,
          [actual.perfilBarberoId],
          local.dia.toJSDate(),
          finDia.toJSDate(),
          instante,
          citaId,
        );
        elegirBarbero([actual.perfilBarberoId], local, finDia.toMillis(), datos, {
          inicio: actual.iniciaEn.getTime(),
          fin: nuevoTerminaEn.getTime(),
        });

        // RN-08: si tiene cuenta, validar que alargarse no choque con otra cita activa del cliente.
        if (actual.clienteId !== null) {
          const cruceCliente = await tx.cita.findFirst({
            where: {
              clienteId: actual.clienteId,
              id: { not: citaId },
              iniciaEn: { lt: nuevoTerminaEn },
              terminaEn: { gt: actual.iniciaEn },
              ...filtroCitaActiva(instante),
            },
            select: { id: true },
          });
          if (cruceCliente) {
            throw new ErrorNegocio(
              'CRUCE_DEL_CLIENTE',
              409,
              'El cliente ya tiene otra cita que choca con la nueva duración',
            );
          }
        }
      }

      // RN-02, RN-03: congela precio y duracion del servicio nuevo; conserva notas, foto y pagos.
      // ex_citas_barbero_sin_cruce respalda la concurrencia en PostgreSQL.
      const fila = await tx.cita.update({
        where: { id: citaId },
        data: {
          servicioId: servicioNuevo.id,
          terminaEn: nuevoTerminaEn,
          precioReserva: servicioNuevo.precio,
          duracionReserva: servicioNuevo.duracionMinutos,
        },
        select: SELECCION_CITA,
      });

      await auditarCambioServicio(tx, usuarioId, citaId, actual, fila);

      return {
        fila,
        instante,
        vencidas,
        liberoTiempo: nuevoTerminaEn.getTime() < actual.terminaEn.getTime(),
        barberiaId: actual.barberiaId,
        servicioAnteriorNombre: actual.servicio.nombre,
        barberoUsuarioId: actual.perfilBarbero.membresia.usuarioId,
        clienteId: actual.clienteId,
        clienteNombreCorto: actual.cliente
          ? formatearNombreCorto(actual.cliente.nombre, actual.cliente.activo)
          : null,
      };
    };

    try {
      const resultado = await baseDatos.$transaction(ejecutar, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 10_000,
        timeout: 10_000,
      });
      if (resultado === null) {
        if (intento < MAXIMO_REINTENTOS) continue;
        throw cambioServicioInvalido();
      }
      eliminarFotosReferencia(resultado.vencidas.fotos);
      for (const vencidaId of resultado.vencidas.ids) avisarCita('CITA_CANCELADA', vencidaId);
      if (resultado.liberoTiempo) solicitarOfrecerHorariosLiberados();
      avisarCambioServicio(usuarioId, {
        barberiaId: resultado.barberiaId,
        citaId,
        servicioAnterior: resultado.servicioAnteriorNombre,
        servicioNuevo: resultado.fila.servicio.nombre,
        iniciaEn: resultado.fila.iniciaEn,
        zona: resultado.fila.barberia.zonaHoraria,
        barberiaNombre: resultado.fila.barberia.nombre,
        barberoUsuarioId: resultado.barberoUsuarioId,
        clienteId: resultado.clienteId,
        clienteNombreCorto: resultado.clienteNombreCorto,
      });
      return aCita(resultado.fila, resultado.instante);
    } catch (error) {
      if (esCruceDeCitas(error)) throw ERRORES_BARBERO.HORARIO_OCUPADO();
      if (esReintentable(error) && intento < MAXIMO_REINTENTOS) continue;
      throw error;
    }
  }
}

export interface CitasClienteCanceladas {
  citaIds: string[];
  fotosReferencia: string[];
  devoluciones: { id: string; barberiaId: string }[];
}

// E4B.E (D-56, RN-CTA-C): cancela todas las citas futuras activas del cliente dentro de la
// transaccion de eliminacion de cuenta, con auditoria y liberando horarios y fotos de referencia.
export async function cancelarCitasFuturasDeClienteEnTx(
  tx: Prisma.TransactionClient,
  clienteId: string,
  instante: Date,
  motivo: string,
): Promise<CitasClienteCanceladas> {
  const bloqueadas = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM citas
    WHERE "clienteId" = ${clienteId}::uuid
      AND estado IN ('PENDIENTE', 'CONFIRMADA')
      AND "iniciaEn" > ${instante}
    ORDER BY id ASC
    FOR UPDATE
  `;
  if (bloqueadas.length === 0) return { citaIds: [], fotosReferencia: [], devoluciones: [] };

  const ids = bloqueadas.map((fila) => fila.id);
  const citas = await tx.cita.findMany({
    where: { id: { in: ids }, estado: { in: ['PENDIENTE', 'CONFIRMADA'] } },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      barberiaId: true,
      estado: true,
      iniciaEn: true,
      archivoFotoReferencia: true,
      politicaAnticipo: true,
      barberia: { select: { minutosMinCancelacion: true } },
    },
  });
  if (citas.length === 0) return { citaIds: [], fotosReferencia: [], devoluciones: [] };

  const citaIds = citas.map((cita) => cita.id);
  await tx.cita.updateMany({
    where: { id: { in: citaIds } },
    data: {
      estado: 'CANCELADA',
      canceladaPorId: clienteId,
      canceladaEn: instante,
      motivoCancelacion: motivo,
      archivoFotoReferencia: null,
    },
  });

  await tx.registroAuditoria.createMany({
    data: citas.map((cita) => ({
      barberiaId: cita.barberiaId,
      actorId: clienteId,
      accion: 'CITA_CANCELADA',
      tipoEntidad: 'Cita',
      entidadId: cita.id,
      antes: { estado: cita.estado },
      despues: { estado: 'CANCELADA', iniciaEn: cita.iniciaEn.toISOString() },
    })),
  });

  const fotosReferencia = citas
    .map((cita) => cita.archivoFotoReferencia)
    .filter((clave): clave is string => clave !== null);

  const devoluciones: CitasClienteCanceladas['devoluciones'] = [];
  for (const cita of citas) {
    if (instante.getTime() > cita.iniciaEn.getTime() - plazoCancelacion(cita) * MS_MINUTO) continue;
    const id = await solicitarDevolucion(tx, cita.id, cita.barberiaId, instante);
    if (id) devoluciones.push({ id, barberiaId: cita.barberiaId });
  }
  return { citaIds, fotosReferencia, devoluciones };
}

// ---------------------------------------------------------------------------------------------
// PUT y DELETE /citas/:id/foto-referencia (T4.11, RES-14, RN-27, RN-31, SEG-14, CU-07 A6). Solo el
// cliente duenio; el personal de la cita (barbero asignado o propietario): ACCESO_DENEGADO; ajena,
// inexistente o id que no es UUID: NO_ENCONTRADO (PO-06, D-41).

const SELECCION_FOTO = {
  estado: true,
  iniciaEn: true,
  barberiaId: true,
  clienteId: true,
  perfilBarbero: { select: { membresia: { select: { usuarioId: true } } } },
} satisfies Prisma.CitaSelect;

type FilaFoto = Prisma.CitaGetPayload<{ select: typeof SELECCION_FOTO }>;

async function citaDelCliente(
  usuarioId: string,
  id: string,
): Promise<{ id: string; fila: FilaFoto }> {
  const resultado = esquemaUuid.safeParse(id);
  if (!resultado.success) throw noEncontrado('No encontramos esa cita');
  const citaId = resultado.data.toLowerCase();
  const fila = await baseDatos.cita.findFirst({ where: { id: citaId }, select: SELECCION_FOTO });
  if (!fila) throw noEncontrado('No encontramos esa cita');
  if (fila.clienteId !== usuarioId) {
    if ((await accesoPersonal(baseDatos, usuarioId, fila)) === 'PERSONAL') {
      throw new ErrorNegocio(
        'ACCESO_DENEGADO',
        403,
        'Solo el cliente de la cita puede cambiar su foto de referencia',
      );
    }
    throw noEncontrado('No encontramos esa cita');
  }
  return { id: citaId, fila };
}

const fotoNoPermitida = () =>
  new ErrorNegocio('TRANSICION_INVALIDA', 409, 'Esta cita ya no admite foto de referencia');

// §8.7: 1024 px en el lado mayor (sin agrandar), JPEG calidad 80 y sin metadatos (sharp no copia
// EXIF, XMP ni comentarios salvo que se pida; rotate() aplica antes la orientacion del EXIF).
// SEG-14: limitInputPixels corta las bombas de descompresion; una imagen mayor sale como invalida.
const PIXELES_MAXIMOS_FOTO = 40_000_000;

async function procesarFoto(imagen: Buffer): Promise<Buffer> {
  try {
    return await sharp(imagen, { failOn: 'none', limitInputPixels: PIXELES_MAXIMOS_FOTO })
      .rotate()
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
  } catch {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa la foto enviada', [
      { campo: 'imagen', mensaje: 'No pudimos leer la foto' },
    ]);
  }
}

// RES-14, RN-31: valida, procesa y sube el archivo nuevo; despues, en transaccion con la fila
// bloqueada, lo asigna solo si la cita sigue PENDIENTE o CONFIRMADA y antes del inicio. Si no (se
// cancelo entre medias) o algo falla, borra el archivo recien subido. La foto anterior se borra tras
// el commit. Si la subida falla, la cita queda igual (CU-07 A6) y el error sale como INTERNO.
export async function ponerFotoReferencia(
  usuarioId: string,
  id: string,
  imagen: Buffer,
): Promise<CitaConFoto> {
  const { id: citaId, fila } = await citaDelCliente(usuarioId, id);
  if (!ESTADOS_ACTIVOS.includes(fila.estado) || fila.iniciaEn.getTime() <= ahora().getTime()) {
    throw fotoNoPermitida();
  }

  const procesada = await procesarFoto(imagen);
  const clave = `citas/${citaId}/referencia-${randomUUID()}.jpg`;
  await almacenArchivos().guardar(clave, procesada, 'image/jpeg');

  let resultado: { fila: FilaDetalle; instante: Date; anterior: string | null };
  try {
    resultado = await baseDatos.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM citas WHERE id = ${citaId}::uuid FOR UPDATE`;
        const instante = ahora();
        const actual = await tx.cita.findFirstOrThrow({
          where: { id: citaId },
          select: { archivoFotoReferencia: true },
        });
        const { count } = await tx.cita.updateMany({
          where: {
            id: citaId,
            estado: { in: ['PENDIENTE', 'CONFIRMADA'] },
            iniciaEn: { gt: instante },
          },
          data: { archivoFotoReferencia: clave },
        });
        if (count === 0) throw fotoNoPermitida();
        const cita = await tx.cita.findFirstOrThrow({
          where: { id: citaId },
          select: SELECCION_DETALLE,
        });
        return { fila: cita, instante, anterior: actual.archivoFotoReferencia };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 10_000,
        timeout: 10_000,
      },
    );
  } catch (error) {
    eliminarFotosReferencia([clave]);
    throw error;
  }

  if (resultado.anterior !== null && resultado.anterior !== clave) {
    eliminarFotosReferencia([resultado.anterior]);
  }
  return {
    ...aCita(resultado.fila, resultado.instante),
    ...extrasDetalle(resultado.fila),
    urlFotoReferencia: await almacenArchivos().urlTemporal(clave, SEGUNDOS_URL_FOTO),
    tieneResena: false,
    puedeResenar: false,
    resena: null,
  };
}

// RN-31: quita la foto (tambien sin foto o en estado final: 204). El archivo se borra tras el commit.
export async function quitarFotoReferencia(usuarioId: string, id: string): Promise<void> {
  const { id: citaId } = await citaDelCliente(usuarioId, id);
  const anterior = await baseDatos.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM citas WHERE id = ${citaId}::uuid FOR UPDATE`;
      const actual = await tx.cita.findFirstOrThrow({
        where: { id: citaId },
        select: { archivoFotoReferencia: true },
      });
      if (actual.archivoFotoReferencia === null) return null;
      await tx.cita.update({ where: { id: citaId }, data: { archivoFotoReferencia: null } });
      return actual.archivoFotoReferencia;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 10_000,
      timeout: 10_000,
    },
  );
  if (anterior !== null) eliminarFotosReferencia([anterior]);
}
