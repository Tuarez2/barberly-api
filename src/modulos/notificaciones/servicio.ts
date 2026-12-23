// Notificaciones push y lista de espera (T2.14, T4.9, T4.10, NOT-01 a NOT-04, D-21, D-22, D-30,
// D-51, D-52).
// Token: PUT y DELETE /usuarios/yo/token-push, upsert por token y maximo 10 activos por usuario.
// Avisos: reservas los pide tras el commit de la cita; se envian sin esperar y su fallo solo va al
// log (RN-NOT-A). Ningun log incluye el token.
// Lista de espera: POST /barberias/:id/lista-espera, GET /lista-espera/mias y DELETE /lista-espera/:id.
import { DateTime } from 'luxon';

import { errorPlanPro, funcionalidadDisponible } from '../../compartido/plan';
import { baseDatos } from '../../compartido/base-datos';
import { esCancelacionTardia } from '../../compartido/cancelacion-tardia';
import {
  type EntradaActualizarPreferenciasNotificaciones,
  type EntradaCrearListaEspera,
  esquemaUuid,
  formatearNombreCorto,
  type InscripcionEspera,
  MAXIMO_LISTA_ESPERA,
  type NotificacionUsuario,
  type PreferenciasNotificaciones,
  type RespuestaNotificaciones,
} from '../../compartido/contrato';
import {
  type AvisoPush,
  envioNotificaciones,
  type TipoAvisoBloqueo,
  type TipoAvisoPush,
} from '../../compartido/envio-notificaciones';
import { ErrorNegocio } from '../../compartido/errores';
import { esDuplicado } from '../../compartido/errores-base-datos';
import { registro } from '../../compartido/registro';
import { ahora } from '../../compartido/reloj';
import { Prisma } from '../../generado/prisma/client';
import { disponibilidad, prepararReserva } from '../reservas/servicio';
import type {
  EntradaBorrarTokenPush,
  EntradaConsultaNotificaciones,
  EntradaRegistroTokenPush,
} from './esquemas';

// ---------------------------------------------------------------------------------------------
// Token push (NOT-03)

const MAXIMO_DISPOSITIVOS = 10; // D-30: activos por usuario; tambien inactivos que se conservan

// Crea el dispositivo o lo reasigna al usuario (el token solo vive en el telefono), activo y con
// ultimoUsoEn ahora. Si pasa de 10 activos, desactiva los de ultimoUsoEn mas antiguo (nunca el que
// se acaba de registrar) y borra los inactivos que pasen de 10.
export async function registrarTokenPush(
  usuarioId: string,
  entrada: EntradaRegistroTokenPush,
): Promise<void> {
  const instante = ahora();
  const { token, plataforma } = entrada;
  await baseDatos.$transaction(async (tx) => {
    // Serializa los registros del mismo usuario para contar bien el limite.
    await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${usuarioId}::uuid FOR UPDATE`;
    await tx.dispositivoPush.upsert({
      where: { token },
      create: { usuarioId, token, plataforma, activo: true, ultimoUsoEn: instante },
      update: { usuarioId, plataforma, activo: true, ultimoUsoEn: instante },
    });

    const sobrantes = await tx.dispositivoPush.findMany({
      where: { usuarioId, activo: true, token: { not: token } },
      orderBy: [{ ultimoUsoEn: 'desc' }, { id: 'desc' }],
      skip: MAXIMO_DISPOSITIVOS - 1,
      select: { id: true },
    });
    if (sobrantes.length > 0) {
      await tx.dispositivoPush.updateMany({
        where: { id: { in: sobrantes.map((fila) => fila.id) } },
        data: { activo: false },
      });
    }

    const inactivosDeMas = await tx.dispositivoPush.findMany({
      where: { usuarioId, activo: false },
      orderBy: [{ ultimoUsoEn: 'desc' }, { id: 'desc' }],
      skip: MAXIMO_DISPOSITIVOS,
      select: { id: true },
    });
    if (inactivosDeMas.length > 0) {
      await tx.dispositivoPush.deleteMany({
        where: { id: { in: inactivosDeMas.map((fila) => fila.id) } },
      });
    }
  });
}

// Solo borra el dispositivo si es del usuario; un token ajeno o inexistente no cambia nada.
export async function borrarTokenPush(
  usuarioId: string,
  entrada: EntradaBorrarTokenPush,
): Promise<void> {
  await baseDatos.dispositivoPush.deleteMany({ where: { token: entrada.token, usuarioId } });
}

// ---------------------------------------------------------------------------------------------
// Avisos de cita (NOT-02) y utilidades reutilizadas por recordatorios (NOT-01, D-51)

type TipoAvisoCambioCita = 'CITA_CREADA' | 'CITA_CANCELADA';

const TITULOS: Record<TipoAvisoCambioCita, string> = {
  CITA_CREADA: 'Nueva cita',
  CITA_CANCELADA: 'Cita cancelada',
};

// Nombres fijos: no dependen de los datos de idioma de Node. Luxon: 1 = lunes. D-126: el día va
// completo («martes 22 dic»); el mes sigue abreviado.
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// "martes 8 dic, 10:00" en la zona horaria de la barberia (D-126).
export function fechaLocal(instante: Date, zonaHoraria: string): string {
  const local = DateTime.fromJSDate(instante, { zone: zonaHoraria });
  return `${DIAS[local.weekday - 1]} ${local.day} ${MESES[local.month - 1]}, ${local.toFormat('HH:mm')}`;
}

// "jueves 4 dic" para una fecha local AAAA-MM-DD en la zona horaria de la barberia (NOT-04, D-52).
export function diaLocalTexto(fecha: string, zonaHoraria: string): string {
  const local = DateTime.fromISO(fecha, { zone: zonaHoraria });
  return `${DIAS[local.weekday - 1]} ${local.day} ${MESES[local.month - 1]}`;
}

// NOT-07, E4B.E, D-55, D-68, RN-NOT-D: CITA_CREADA y CITA_CANCELADA siempre estan activas; las
// categorias opcionales consultan PreferenciaNotificacion (creacion perezosa: recordatorios,
// listaEspera y resenas en true; volver en null = no preguntado, apagado hasta consentimiento).
const PREFERENCIAS_POR_DEFECTO: PreferenciasNotificaciones = {
  recordatorios: true,
  listaEspera: true,
  resenas: true,
  volver: null,
  volverPreguntadoVeces: 0,
  volverPreguntadoCitaId: null,
};

const SELECCION_PREFERENCIAS = {
  recordatorios: true,
  listaEspera: true,
  resenas: true,
  volver: true,
  volverPreguntadoVeces: true,
  volverPreguntadoCitaId: true,
} satisfies Prisma.PreferenciaNotificacionSelect;

type CampoPreferenciaOpcional = 'recordatorios' | 'listaEspera' | 'resenas' | 'volver';

const CAMPO_POR_TIPO_AVISO: Partial<Record<string, CampoPreferenciaOpcional>> = {
  RECORDATORIO_CITA: 'recordatorios',
  HORARIO_LIBERADO: 'listaEspera',
  RESENA_SOLICITADA: 'resenas',
  TOCA_VOLVER: 'volver',
};

export async function consultarPreferenciasNotificaciones(
  usuarioId: string,
): Promise<PreferenciasNotificaciones> {
  const fila = await baseDatos.preferenciaNotificacion.findUnique({
    where: { usuarioId },
    select: SELECCION_PREFERENCIAS,
  });
  return fila ?? { ...PREFERENCIAS_POR_DEFECTO };
}

export async function actualizarPreferenciasNotificaciones(
  usuarioId: string,
  entrada: EntradaActualizarPreferenciasNotificaciones,
): Promise<PreferenciasNotificaciones> {
  const citaOmitida = entrada.omitirVolverCitaId?.toLowerCase();
  if (!citaOmitida) {
    return baseDatos.preferenciaNotificacion.upsert({
      where: { usuarioId },
      create: {
        usuarioId,
        recordatorios: entrada.recordatorios ?? PREFERENCIAS_POR_DEFECTO.recordatorios,
        listaEspera: entrada.listaEspera ?? PREFERENCIAS_POR_DEFECTO.listaEspera,
        resenas: entrada.resenas ?? PREFERENCIAS_POR_DEFECTO.resenas,
        volver: entrada.volver ?? null,
      },
      update: {
        ...(entrada.recordatorios !== undefined ? { recordatorios: entrada.recordatorios } : {}),
        ...(entrada.listaEspera !== undefined ? { listaEspera: entrada.listaEspera } : {}),
        ...(entrada.resenas !== undefined ? { resenas: entrada.resenas } : {}),
        ...(entrada.volver !== undefined ? { volver: entrada.volver } : {}),
      },
      select: SELECCION_PREFERENCIAS,
    });
  }

  // D-68: cerrar la hoja sin responder no rechaza en la primera ocasion (volver sigue null,
  // volverPreguntadoVeces = 1); en una segunda ocasion con otra cita completada guarda false.
  return baseDatos.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${usuarioId}::uuid FOR UPDATE`;
    const actual = await tx.preferenciaNotificacion.findUnique({
      where: { usuarioId },
      select: SELECCION_PREFERENCIAS,
    });

    let volver: boolean | null = actual?.volver ?? null;
    let volverPreguntadoVeces = actual?.volverPreguntadoVeces ?? 0;
    let volverPreguntadoCitaId: string | null = actual?.volverPreguntadoCitaId ?? null;

    if (volver === null && volverPreguntadoCitaId !== citaOmitida) {
      if (volverPreguntadoVeces === 0) {
        volverPreguntadoVeces = 1;
        volverPreguntadoCitaId = citaOmitida;
      } else {
        volver = false;
        volverPreguntadoVeces = 2;
        volverPreguntadoCitaId = citaOmitida;
      }
    }

    return tx.preferenciaNotificacion.upsert({
      where: { usuarioId },
      create: {
        usuarioId,
        recordatorios: entrada.recordatorios ?? PREFERENCIAS_POR_DEFECTO.recordatorios,
        listaEspera: entrada.listaEspera ?? PREFERENCIAS_POR_DEFECTO.listaEspera,
        resenas: entrada.resenas ?? PREFERENCIAS_POR_DEFECTO.resenas,
        volver,
        volverPreguntadoVeces,
        volverPreguntadoCitaId,
      },
      update: {
        ...(entrada.recordatorios !== undefined ? { recordatorios: entrada.recordatorios } : {}),
        ...(entrada.listaEspera !== undefined ? { listaEspera: entrada.listaEspera } : {}),
        ...(entrada.resenas !== undefined ? { resenas: entrada.resenas } : {}),
        volver,
        volverPreguntadoVeces,
        volverPreguntadoCitaId,
      },
      select: SELECCION_PREFERENCIAS,
    });
  });
}

async function categoriaNotificacionActiva(
  usuarioId: string,
  tipo: TipoAvisoPush,
): Promise<boolean> {
  const campo = CAMPO_POR_TIPO_AVISO[tipo];
  if (!campo) return true;
  const preferencias = await consultarPreferenciasNotificaciones(usuarioId);
  return preferencias[campo] === true;
}

export interface OpcionesEnvioAviso {
  // E4D.I (D-84, RN-NOT-E): nulo = bandeja de la app (cliente/barbero); UUID = bandeja del panel del propietario.
  barberiaId?: string | null;
  // E4D.I (D-84): false guarda solo en la bandeja sin enviar push por Expo.
  enviarPush?: boolean;
  // D-126: instante de inicio con el que se armó un CITA_CREADA o RECORDATORIO_CITA. Si al guardar
  // la cita ya empieza en otro momento, el aviso ya no vale y se descarta.
  iniciaEn?: Date;
  // D-126: «Tu reserva venció» solo vale mientras el anticipo no se haya cobrado; si el pago llegó
  // tarde, el aviso de «Tu pago llegó tarde» (con su devolución) no se puede borrar por uno viejo.
  soloSinCobro?: boolean;
}

// D-126: en la bandeja de la app (barberiaId nulo) queda solo el último aviso de cada cita por usuario.
const TIPOS_UN_AVISO_POR_CITA = [
  'CITA_CREADA',
  'CITA_CANCELADA',
  'CITA_SERVICIO_CAMBIADO',
  'RECORDATORIO_CITA',
  'RESENA_SOLICITADA',
];
// Estos avisos solo valen mientras la cita siga CONFIRMADA y su destinatario siga siendo parte de ella
// (uno atrasado no puede borrar un «Cita cancelada» más reciente).
const TIPOS_CON_VIGENCIA = ['CITA_CREADA', 'RECORDATORIO_CITA', 'CITA_SERVICIO_CAMBIADO'];

function citaDelAviso(aviso: AvisoPush): string | null {
  const datos: Record<string, unknown> = aviso.datos;
  return typeof datos.citaId === 'string' ? datos.citaId : null;
}

// Serializa por usuario y cita los reemplazos y retiros (dos avisos simultáneos no dejan dos filas).
async function bloquearAvisosDeCita(
  tx: Prisma.TransactionClient,
  usuarioId: string,
  citaId: string,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`aviso-cita:${usuarioId}:${citaId}`}, 0))`;
}

function filasAnterioresDeCita(usuarioId: string, citaId: string): Prisma.NotificacionWhereInput {
  return {
    usuarioId,
    barberiaId: null,
    tipo: { in: TIPOS_UN_AVISO_POR_CITA },
    datos: { path: ['citaId'], equals: citaId },
  };
}

async function avisoSigueVigente(
  tx: Prisma.TransactionClient,
  usuarioId: string,
  citaId: string,
  iniciaEn: Date | undefined,
): Promise<boolean> {
  const cita = await tx.cita.findUnique({
    where: { id: citaId },
    select: {
      estado: true,
      iniciaEn: true,
      clienteId: true,
      perfilBarbero: { select: { membresia: { select: { usuarioId: true } } } },
    },
  });
  if (!cita || cita.estado !== 'CONFIRMADA') return false;
  if (iniciaEn && cita.iniciaEn.getTime() !== iniciaEn.getTime()) return false;
  return cita.clienteId === usuarioId || cita.perfilBarbero.membresia.usuarioId === usuarioId;
}

type ResultadoGuardadoDeCita = { id: string } | 'descartado' | 'fallo';

// D-126: crea el aviso nuevo y borra los anteriores de esa cita y ese usuario en una sola transacción.
// Si falla el guardado, la transacción se revierte y el aviso anterior se conserva.
async function guardarAvisoDeCita(
  usuarioId: string,
  aviso: AvisoPush,
  citaId: string,
  opciones: OpcionesEnvioAviso,
): Promise<ResultadoGuardadoDeCita> {
  try {
    return await baseDatos.$transaction(async (tx) => {
      await bloquearAvisosDeCita(tx, usuarioId, citaId);
      if (
        TIPOS_CON_VIGENCIA.includes(aviso.datos.tipo) &&
        !(await avisoSigueVigente(tx, usuarioId, citaId, opciones.iniciaEn))
      ) {
        return 'descartado' as const;
      }
      if (opciones.soloSinCobro) {
        const cobrado = await tx.pago.findFirst({
          where: { citaId, tipo: 'ANTICIPO', anticipoCobradoEn: { not: null } },
          select: { id: true },
        });
        if (cobrado) return 'descartado' as const;
      }
      const fila = await tx.notificacion.create({
        data: {
          usuarioId,
          barberiaId: null,
          tipo: aviso.datos.tipo,
          titulo: aviso.titulo.slice(0, 120),
          cuerpo: aviso.cuerpo.slice(0, 300),
          datos: aviso.datos as unknown as Prisma.InputJsonValue,
          creadoEn: ahora(),
        },
        select: { id: true },
      });
      await tx.notificacion.deleteMany({
        where: { ...filasAnterioresDeCita(usuarioId, citaId), id: { not: fila.id } },
      });
      return { id: fila.id };
    });
  } catch (error) {
    registro.error(
      {
        modulo: 'notificaciones',
        tipo: aviso.datos.tipo,
        error: error instanceof Error ? error.message : 'desconocido',
      },
      'No se pudo guardar la notificacion en la bandeja',
    );
    return 'fallo';
  }
}

// D-126, RN-NOT-B: quien cambia o cancela su propia cita no recibe aviso, pero se borran sus avisos
// anteriores de esa cita para que su bandeja no conserve una fecha o un estado falsos. Mismo bloqueo
// que el reemplazo. Nunca lanza: el fallo solo va al log.
export async function retirarAvisosDeCita(usuarioId: string, citaId: string): Promise<void> {
  try {
    await baseDatos.$transaction(async (tx) => {
      await bloquearAvisosDeCita(tx, usuarioId, citaId);
      await tx.notificacion.deleteMany({ where: filasAnterioresDeCita(usuarioId, citaId) });
    });
  } catch (error) {
    registro.error(
      {
        modulo: 'notificaciones',
        citaId,
        error: error instanceof Error ? error.message : 'desconocido',
      },
      'No se pudieron retirar los avisos anteriores de la cita',
    );
  }
}

// Punto unico de emision de avisos (NOT-01 a NOT-04, E4B.D, E4D.I, RN-NOT-A, RN-NOT-C, D-54, D-84):
// 1. Verifica si la categoria esta activa para el usuario (solo en bandeja de app; los avisos
//    operativos del panel son obligatorios, RN-NOT-D).
// 2. Guarda siempre la fila en Notificacion ANTES del return temprano sin dispositivos; si falla el
//    guardado solo va al log y nunca frena el push ni revierte la cita.
// 3. Si enviarPush !== false y hay DispositivoPush activos, envia via EnvioNotificaciones y
//    desactiva los invalidos.
export async function enviarAvisoAUsuario(
  usuarioId: string,
  aviso: AvisoPush,
  opciones: OpcionesEnvioAviso = {},
): Promise<void> {
  const barberiaId = opciones.barberiaId ?? null;
  const enviarPush = opciones.enviarPush ?? true;
  if (barberiaId === null) {
    const activa = await categoriaNotificacionActiva(usuarioId, aviso.datos.tipo);
    if (!activa) return;
  }

  // E4B.L: si la fila se guardo, el push lleva su id; si no, sale sin el.
  let notificacionId: string | undefined;
  const citaId = barberiaId === null ? citaDelAviso(aviso) : null;
  if (citaId !== null && TIPOS_UN_AVISO_POR_CITA.includes(aviso.datos.tipo)) {
    const guardado = await guardarAvisoDeCita(usuarioId, aviso, citaId, opciones);
    // D-126: el aviso ya no corresponde a la cita; ni se guarda ni se envía.
    if (guardado === 'descartado') return;
    if (guardado !== 'fallo') notificacionId = guardado.id;
  } else {
    try {
      const fila = await baseDatos.notificacion.create({
        data: {
          usuarioId,
          barberiaId,
          tipo: aviso.datos.tipo,
          titulo: aviso.titulo.slice(0, 120),
          cuerpo: aviso.cuerpo.slice(0, 300),
          datos: aviso.datos as unknown as Prisma.InputJsonValue,
          creadoEn: ahora(),
        },
        select: { id: true },
      });
      notificacionId = fila.id;
    } catch (error) {
      registro.error(
        {
          modulo: 'notificaciones',
          tipo: aviso.datos.tipo,
          error: error instanceof Error ? error.message : 'desconocido',
        },
        'No se pudo guardar la notificacion en la bandeja',
      );
    }
  }

  if (!enviarPush) return;

  const dispositivos = await baseDatos.dispositivoPush.findMany({
    where: { usuarioId, activo: true },
    select: { token: true },
  });
  if (dispositivos.length === 0) return;
  const { tokensInvalidos } = await envioNotificaciones().enviar(
    dispositivos.map((dispositivo) => dispositivo.token),
    // D-84: una fila del panel (barberiaId) no se marca desde la app (frontera RN-NOT-E), así que su
    // push no lleva notificacionId; se marca leída en la bandeja del panel.
    notificacionId && barberiaId === null
      ? { ...aviso, datos: { ...aviso.datos, notificacionId } }
      : aviso,
  );
  // D-30: Expo respondio DeviceNotRegistered.
  if (tokensInvalidos.length > 0) {
    await baseDatos.dispositivoPush.updateMany({
      where: { token: { in: tokensInvalidos } },
      data: { activo: false },
    });
  }
}

function registrarFallo(tipo: TipoAvisoPush, citaId: string, error: unknown): void {
  registro.error(
    { tipo, citaId, error: error instanceof Error ? error.message : 'desconocido' },
    'No se pudo enviar el aviso push de la cita',
  );
}

const MS_24_HORAS = 24 * 60 * 60 * 1000;

async function avisarPropietariosBarberia(
  barberiaId: string,
  aviso: AvisoPush,
  opciones: { excluirUsuarioId?: string | null; enviarPush?: boolean } = {},
): Promise<void> {
  const propietarios = await baseDatos.membresia.findMany({
    where: {
      barberiaId,
      rol: 'PROPIETARIO',
      estado: 'ACTIVO',
      ...(opciones.excluirUsuarioId ? { usuarioId: { not: opciones.excluirUsuarioId } } : {}),
    },
    select: { usuarioId: true },
  });
  await Promise.all(
    propietarios.map((membresia) =>
      enviarAvisoAUsuario(membresia.usuarioId, aviso, {
        barberiaId,
        enviarPush: opciones.enviarPush ?? false,
      }).catch((error: unknown) =>
        registro.error(
          {
            modulo: 'notificaciones',
            tipo: aviso.datos.tipo,
            barberiaId,
            error: error instanceof Error ? error.message : 'desconocido',
          },
          'No se pudo guardar el aviso para el propietario',
        ),
      ),
    ),
  );
}

// D-126: por qué terminó cancelada una cita que nunca llegó a estar confirmada.
export type CausaCancelacionSinConfirmar = 'VENCIDA' | 'PAGO_RECHAZADO';

export interface ExtraAvisoCita {
  // Pago rechazado: lo indica quien lo procesa. Sin causa, una cancelación del sistema es «vencida».
  causa?: CausaCancelacionSinConfirmar;
  // CITA_CREADA registrada por el personal: no se avisa a quien actúa (RN-NOT-B).
  actorId?: string;
}

// D-126: una cita llegó a estar confirmada si nació sin anticipo (nace CONFIRMADA) o si el pago la
// confirmó (auditoría CITA_CONFIRMADA, escrita en la misma transacción de la confirmación).
async function llegoAConfirmarse(
  barberiaId: string,
  citaId: string,
  politicaAnticipo: unknown,
): Promise<boolean> {
  if (politicaAnticipo === null) return true;
  const confirmacion = await baseDatos.registroAuditoria.findFirst({
    where: { barberiaId, tipoEntidad: 'Cita', entidadId: citaId, accion: 'CITA_CONFIRMADA' },
    select: { id: true },
  });
  return confirmacion !== null;
}

const FRASE_DEVOLUCION = 'Consulta la devolución del anticipo en el detalle.';

// Destinos app: el barbero (PerfilBarbero → Membresia → Usuario) y el cliente si tiene cuenta
// (barberiaId nulo). D-126:
// - CITA_CREADA solo si la cita está CONFIRMADA (una PENDIENTE por anticipo no avisa a nadie): al
//   cliente «Cita confirmada» y al barbero «Nueva cita».
// - CITA_CANCELADA: si la cita llegó a estar confirmada, como siempre (cliente y barbero, sin quien
//   canceló, RN-NOT-B; el sistema no excluye a nadie). Si no, solo al cliente: «Tu reserva venció»,
//   «No se completó tu pago», el aviso de siempre si la canceló la barbería y nada si fue él mismo.
// - A quien se excluye por ser el actor se le borran sus avisos anteriores de esa cita.
// Destinos panel (D-84): en CITA_CANCELADA avisa a los propietarios ACTIVO (barberiaId presente, sin
// push, excluyendo al actor) solo si la cita llegó a estar confirmada y el cliente canceló con
// inicio dentro de las proximas 24 h o si el personal cancelo con menos de 2 h (esCancelacionTardia, D-80).
async function avisar(
  tipo: TipoAvisoCambioCita,
  citaId: string,
  conDevolucion: boolean,
  extra: ExtraAvisoCita,
): Promise<void> {
  const cita = await baseDatos.cita.findUnique({
    where: { id: citaId },
    select: {
      barberiaId: true,
      clienteId: true,
      nombreCliente: true,
      canceladaPorId: true,
      canceladaEn: true,
      estado: true,
      iniciaEn: true,
      politicaAnticipo: true,
      cliente: { select: { nombre: true, activo: true } },
      servicio: { select: { nombre: true } },
      barberia: { select: { nombre: true, zonaHoraria: true } },
      perfilBarbero: {
        select: {
          nombreVisible: true,
          membresia: { select: { usuarioId: true } },
        },
      },
    },
  });
  if (!cita) return;
  if (tipo === 'CITA_CREADA' && cita.estado !== 'CONFIRMADA') return;

  const barberoId = cita.perfilBarbero.membresia.usuarioId;
  const estuvoConfirmada =
    tipo === 'CITA_CREADA' ||
    (await llegoAConfirmarse(cita.barberiaId, citaId, cita.politicaAnticipo));
  const destinos = new Set<string>();
  if (estuvoConfirmada) destinos.add(barberoId);
  if (cita.clienteId) destinos.add(cita.clienteId);
  const actorId = tipo === 'CITA_CANCELADA' ? cita.canceladaPorId : (extra.actorId ?? null);
  const retiros: Promise<void>[] = [];
  if (actorId && (actorId === barberoId || actorId === cita.clienteId)) {
    destinos.delete(actorId);
    retiros.push(retirarAvisosDeCita(actorId, citaId));
  }

  const cuando = fechaLocal(cita.iniciaEn, cita.barberia.zonaHoraria);
  const detalleCliente = `${cita.servicio.nombre} en ${cita.barberia.nombre} · ${cuando}`;
  const avisoBarbero: AvisoPush = {
    titulo: TITULOS[tipo],
    cuerpo: `${cita.servicio.nombre} · ${cuando}.`,
    datos: { tipo, citaId },
  };
  // E4B.L, D-80: si la barberia cancela con menos de 2 horas, el cliente recibe un aviso que lo dice
  // y lo invita a elegir otra hora; el barbero recibe el de siempre.
  const tardiaPersonal = tipo === 'CITA_CANCELADA' && esCancelacionTardia(cita);
  const canceloElSistema = cita.canceladaPorId === null;
  let contextoCliente: AvisoPush;
  let soloSinCobro = false;
  if (tipo === 'CITA_CREADA') {
    contextoCliente = {
      titulo: 'Cita confirmada',
      cuerpo: detalleCliente,
      datos: { tipo, citaId },
    };
  } else if (!estuvoConfirmada && extra.causa === 'PAGO_RECHAZADO') {
    contextoCliente = {
      titulo: 'No se completó tu pago',
      cuerpo: `Tu cita no quedó reservada. ${detalleCliente}.`,
      datos: { tipo, citaId },
    };
  } else if (!estuvoConfirmada && (extra.causa === 'VENCIDA' || canceloElSistema)) {
    soloSinCobro = true;
    contextoCliente = {
      titulo: 'Tu reserva venció',
      cuerpo: `No recibimos el anticipo a tiempo. ${detalleCliente}.`,
      datos: { tipo, citaId },
    };
  } else if (tardiaPersonal) {
    contextoCliente = {
      titulo: 'La barbería canceló tu cita',
      cuerpo: `Te avisamos con poco tiempo: ${detalleCliente}. Elige otra hora.`,
      datos: { tipo, citaId, tardia: true },
    };
  } else {
    contextoCliente = { ...avisoBarbero, cuerpo: `${detalleCliente}.` };
  }
  const avisoCliente: AvisoPush =
    conDevolucion && tipo === 'CITA_CANCELADA'
      ? { ...contextoCliente, cuerpo: `${contextoCliente.cuerpo} ${FRASE_DEVOLUCION}` }
      : contextoCliente;
  // Un envio por usuario: el fallo de uno no impide el del otro.
  const envios: Promise<void>[] = [
    ...retiros,
    ...[...destinos].map((usuarioId) =>
      enviarAvisoAUsuario(usuarioId, usuarioId === cita.clienteId ? avisoCliente : avisoBarbero, {
        ...(tipo === 'CITA_CREADA' ? { iniciaEn: cita.iniciaEn } : {}),
        ...(soloSinCobro && usuarioId === cita.clienteId ? { soloSinCobro: true } : {}),
      }).catch((error: unknown) => registrarFallo(tipo, citaId, error)),
    ),
  ];

  // D-84: aviso en la bandeja del panel (sin push) solo para cancelaciones cercanas del cliente
  // (<= 24 h antes del inicio) o cancelacion tardia de un barbero (< 2 h, D-80). D-126: una cita
  // que nunca se confirmó no llega al panel.
  if (tipo === 'CITA_CANCELADA' && estuvoConfirmada) {
    const canceloClienteEn24h =
      cita.canceladaPorId !== null &&
      cita.canceladaPorId === cita.clienteId &&
      cita.canceladaEn !== null &&
      cita.iniciaEn.getTime() - cita.canceladaEn.getTime() <= MS_24_HORAS;

    if (canceloClienteEn24h || tardiaPersonal) {
      const nombreCorto = cita.cliente
        ? formatearNombreCorto(cita.cliente.nombre, cita.cliente.activo)
        : cita.nombreCliente
          ? formatearNombreCorto(cita.nombreCliente, true)
          : null;
      // Solo nombra al barbero si canceló él; si fue otro propietario, texto neutro.
      const canceloBarbero = cita.canceladaPorId === barberoId;
      const avisoPropietario: AvisoPush = tardiaPersonal
        ? {
            titulo: 'Cancelación de último momento',
            cuerpo: canceloBarbero
              ? `${cita.perfilBarbero.nombreVisible} canceló ${cita.servicio.nombre} con menos de 2 h (${cuando}).`
              : `Se canceló ${cita.servicio.nombre} (${cita.perfilBarbero.nombreVisible}) con menos de 2 h (${cuando}).`,
            datos: { tipo: 'CITA_CANCELADA', barberiaId: cita.barberiaId, citaId, tardia: true },
          }
        : {
            titulo: 'Cita cancelada',
            cuerpo: `${nombreCorto ? `${nombreCorto} canceló ` : ''}${cita.servicio.nombre} (${cita.perfilBarbero.nombreVisible}), ${cuando}.`,
            datos: { tipo: 'CITA_CANCELADA', barberiaId: cita.barberiaId, citaId },
          };
      envios.push(
        avisarPropietariosBarberia(cita.barberiaId, avisoPropietario, {
          excluirUsuarioId: cita.canceladaPorId,
          enviarPush: false,
        }),
      );
    }
  }

  await Promise.all(envios);
}

// RN-NOT-A: llamar tras el commit. No espera el resultado ni lanza: el fallo solo va al log.
export function avisarCita(
  tipo: TipoAvisoCambioCita,
  citaId: string,
  conDevolucion = false,
  extra: ExtraAvisoCita = {},
): void {
  rastrearAvisoSegundoPlano(
    avisar(tipo, citaId, conDevolucion, extra).catch((error: unknown) =>
      registrarFallo(tipo, citaId, error),
    ),
  );
}

// D-126: el pago del anticipo llegó cuando la reserva ya no estaba activa (cancelada, o vencida y
// cancelada por esa misma llegada). Solo al cliente, con el monto realmente cobrado. No promete plazo
// ni dice que ya se devolvió. Tipo CITA_CANCELADA: abre el detalle y reemplaza al aviso anterior.
async function avisarPagoTardioAhora(citaId: string, monto: string): Promise<void> {
  const cita = await baseDatos.cita.findUnique({
    where: { id: citaId },
    select: {
      clienteId: true,
      cliente: { select: { activo: true } },
      iniciaEn: true,
      servicio: { select: { nombre: true } },
      barberia: { select: { nombre: true, zonaHoraria: true } },
    },
  });
  // Una cuenta eliminada no vuelve a recibir avisos.
  if (!cita?.clienteId || cita.cliente?.activo === false) return;
  const cuando = fechaLocal(cita.iniciaEn, cita.barberia.zonaHoraria);
  await enviarAvisoAUsuario(cita.clienteId, {
    titulo: 'Tu pago llegó tarde',
    cuerpo: `La reserva ya no estaba activa. Vamos a devolverte $${monto}. ${cita.servicio.nombre} en ${cita.barberia.nombre} · ${cuando}.`,
    datos: { tipo: 'CITA_CANCELADA', citaId },
  });
}

export function avisarPagoTardio(citaId: string, monto: string): void {
  rastrearAvisoSegundoPlano(
    avisarPagoTardioAhora(citaId, monto).catch((error: unknown) =>
      registrarFallo('CITA_CANCELADA', citaId, error),
    ),
  );
}

// ---------------------------------------------------------------------------------------------
// Avisos de bloqueos (O1, D-80): BLOQUEO_CREADO y BLOQUEO_POR_APROBAR a los propietarios ACTIVO de
// la barberia; BLOQUEO_RECHAZADO al barbero del bloqueo. Se llaman tras el commit y sin esperar:
// un fallo solo va al log. El rechazado ya no existe en la base, asi que llegan los datos.

export interface BloqueoAvisado {
  id: string;
  barberiaId: string;
  perfilBarberoId: string | null;
  iniciaEn: Date;
  terminaEn: Date;
}

const TITULOS_BLOQUEO: Record<TipoAvisoBloqueo, string> = {
  BLOQUEO_CREADO: 'Nuevo bloqueo en la agenda',
  BLOQUEO_POR_APROBAR: 'Bloqueo por aprobar',
  BLOQUEO_RECHAZADO: 'Bloqueo rechazado',
};

function esMedianocheEnZona(instante: DateTime): boolean {
  return (
    instante.hour === 0 &&
    instante.minute === 0 &&
    instante.second === 0 &&
    instante.millisecond === 0
  );
}

function diaCorto(instante: DateTime): string {
  return `${DIAS[instante.weekday - 1]} ${instante.day} ${MESES[instante.month - 1]}`;
}

// D-113: texto del rango de un bloqueo en la zona horaria de la barberia:
// - Un dia completo: "lunes 28 dic, día completo"
// - Varios dias completos: "lunes 28 dic a domingo 3 ene"
// - Mismo dia hasta medianoche siguiente: "viernes 4 dic, 12:00 a 24:00"
// - Desde una hora hasta medianoche de otro dia: "miércoles 23 dic, 14:15 a domingo 27 dic"
// - Mismo dia sin medianoche: "lunes 28 dic, 14:00 a 15:00"
// - Termina otro dia a hora no medianoche: "sábado 5 dic, 09:00 a domingo 6 dic, 09:00"
export function rangoLocal(inicio: Date, fin: Date, zonaHoraria: string): string {
  const ini = DateTime.fromJSDate(inicio, { zone: zonaHoraria });
  const ter = DateTime.fromJSDate(fin, { zone: zonaHoraria });
  const finInclusivo = DateTime.fromMillis(fin.getTime() - 1, { zone: zonaHoraria });
  const mismaFecha = ini.toISODate() === finInclusivo.toISODate();

  if (esMedianocheEnZona(ter)) {
    if (esMedianocheEnZona(ini)) {
      return mismaFecha
        ? `${diaCorto(ini)}, día completo`
        : `${diaCorto(ini)} a ${diaCorto(finInclusivo)}`;
    }
    const desde = fechaLocal(inicio, zonaHoraria);
    return mismaFecha ? `${desde} a 24:00` : `${desde} a ${diaCorto(finInclusivo)}`;
  }

  const desde = fechaLocal(inicio, zonaHoraria);
  const hasta = mismaFecha ? ter.toFormat('HH:mm') : fechaLocal(fin, zonaHoraria);
  return `${desde} a ${hasta}`;
}

async function avisarBloqueoAhora(tipo: TipoAvisoBloqueo, bloqueo: BloqueoAvisado): Promise<void> {
  const [barberia, perfil] = await Promise.all([
    baseDatos.barberia.findUnique({
      where: { id: bloqueo.barberiaId },
      select: { zonaHoraria: true },
    }),
    bloqueo.perfilBarberoId
      ? baseDatos.perfilBarbero.findUnique({
          where: { id: bloqueo.perfilBarberoId },
          select: {
            nombreVisible: true,
            membresia: { select: { usuarioId: true, estado: true } },
          },
        })
      : Promise.resolve(null),
  ]);
  if (!barberia || !perfil) return;
  const rango = rangoLocal(bloqueo.iniciaEn, bloqueo.terminaEn, barberia.zonaHoraria);

  let destinos: string[];
  let cuerpo: string;
  if (tipo === 'BLOQUEO_RECHAZADO') {
    // Solo si sigue siendo personal ACTIVO de la barberia.
    destinos = perfil.membresia.estado === 'ACTIVO' ? [perfil.membresia.usuarioId] : [];
    cuerpo = `Tu bloqueo del ${rango} no fue aprobado. Ese horario vuelve a estar disponible.`;
  } else {
    const propietarios = await baseDatos.membresia.findMany({
      where: { barberiaId: bloqueo.barberiaId, rol: 'PROPIETARIO', estado: 'ACTIVO' },
      select: { usuarioId: true },
    });
    destinos = propietarios.map((membresia) => membresia.usuarioId);
    cuerpo =
      tipo === 'BLOQUEO_POR_APROBAR'
        ? `${perfil.nombreVisible} pide bloquear ${rango}. Apruébalo o recházalo en el panel.`
        : `${perfil.nombreVisible} bloqueó ${rango}.`;
  }
  const aviso: AvisoPush = {
    titulo: TITULOS_BLOQUEO[tipo],
    cuerpo,
    datos: { tipo, barberiaId: bloqueo.barberiaId, bloqueoId: bloqueo.id },
  };
  // D-84: BLOQUEO_POR_APROBAR mantiene push + bandeja del panel; BLOQUEO_CREADO va solo a la
  // bandeja del panel (sin push); BLOQUEO_RECHAZADO sigue en la app del barbero (barberiaId nulo).
  const opcionesEnvio: OpcionesEnvioAviso =
    tipo === 'BLOQUEO_RECHAZADO'
      ? { barberiaId: null, enviarPush: true }
      : { barberiaId: bloqueo.barberiaId, enviarPush: tipo === 'BLOQUEO_POR_APROBAR' };
  await Promise.all(
    destinos.map((usuarioId) =>
      enviarAvisoAUsuario(usuarioId, aviso, opcionesEnvio).catch((error: unknown) =>
        registrarFalloBloqueo(tipo, bloqueo.id, error),
      ),
    ),
  );
}

function registrarFalloBloqueo(tipo: TipoAvisoBloqueo, bloqueoId: string, error: unknown): void {
  registro.error(
    { tipo, bloqueoId, error: error instanceof Error ? error.message : 'desconocido' },
    'No se pudo enviar el aviso del bloqueo',
  );
}

// Avisos asincronos en curso (bloqueos y panel): las pruebas los esperan antes de limpiar la base
// o verificar filas en Notificacion, para evitar condiciones de carrera con limpiarBase().
const avisosBloqueoEnCurso = new Set<Promise<void>>();

export function rastrearAvisoSegundoPlano(promesa: Promise<void>): void {
  const envuelto = promesa.finally(() => avisosBloqueoEnCurso.delete(envuelto));
  avisosBloqueoEnCurso.add(envuelto);
}

export function avisarBloqueo(tipo: TipoAvisoBloqueo, bloqueo: BloqueoAvisado): void {
  rastrearAvisoSegundoPlano(
    avisarBloqueoAhora(tipo, bloqueo).catch((error: unknown) =>
      registrarFalloBloqueo(tipo, bloqueo.id, error),
    ),
  );
}

export async function esperarAvisosBloqueoEnCurso(): Promise<void> {
  await Promise.all([...avisosBloqueoEnCurso]);
}

// ---------------------------------------------------------------------------------------------
// Avisos del propietario en el panel (E4D.I, O3, D-84): solo bandeja del panel (sin push).

export function avisarCambioServicioPropietario(datos: {
  barberiaId: string;
  citaId: string;
  actorId: string;
  clienteNombreCorto: string | null;
  servicioAnterior: string;
  servicioNuevo: string;
  iniciaEn: Date;
  zona: string;
}): void {
  const cuando = fechaLocal(datos.iniciaEn, datos.zona);
  const prefijo = datos.clienteNombreCorto ? `${datos.clienteNombreCorto} cambió ` : '';
  const aviso: AvisoPush = {
    titulo: 'Servicio de cita cambiado',
    cuerpo: `${prefijo}${datos.servicioAnterior} → ${datos.servicioNuevo}, ${cuando}.`,
    datos: { tipo: 'CITA_SERVICIO_CAMBIADO', barberiaId: datos.barberiaId, citaId: datos.citaId },
  };
  rastrearAvisoSegundoPlano(
    avisarPropietariosBarberia(datos.barberiaId, aviso, {
      excluirUsuarioId: datos.actorId,
      enviarPush: false,
    }),
  );
}

export function avisarNuevaResena(datos: {
  barberiaId: string;
  resenaId: string;
  clienteId: string;
  calificacion: number;
  autorCorto: string;
  nombreBarbero: string;
}): void {
  const aviso: AvisoPush = {
    titulo: 'Nueva reseña',
    cuerpo: `${datos.autorCorto} calificó con ${datos.calificacion}★ a ${datos.nombreBarbero}.`,
    datos: { tipo: 'NUEVA_RESENA', barberiaId: datos.barberiaId, resenaId: datos.resenaId },
  };
  rastrearAvisoSegundoPlano(
    avisarPropietariosBarberia(datos.barberiaId, aviso, {
      excluirUsuarioId: datos.clienteId,
      enviarPush: false,
    }),
  );
}

export function avisarResenaReportada(datos: {
  barberiaId: string;
  resenaId: string;
  reporteId: string;
  actorId: string;
}): void {
  const aviso: AvisoPush = {
    titulo: 'Reseña reportada',
    cuerpo: 'Se reportó una reseña de tu barbería para revisión.',
    datos: {
      tipo: 'RESENA_REPORTADA',
      barberiaId: datos.barberiaId,
      resenaId: datos.resenaId,
      reporteId: datos.reporteId,
    },
  };
  rastrearAvisoSegundoPlano(
    avisarPropietariosBarberia(datos.barberiaId, aviso, {
      excluirUsuarioId: datos.actorId,
      enviarPush: false,
    }),
  );
}

// ---------------------------------------------------------------------------------------------
// Lista de espera (T4.10, NOT-04, D-52)

type ClienteBaseDatos = typeof baseDatos | Prisma.TransactionClient;

const SELECCION_LISTA_ESPERA = {
  id: true,
  fecha: true,
  creadoEn: true,
  barberia: { select: { id: true, nombre: true, zonaHoraria: true } },
  servicio: { select: { id: true, nombre: true } },
  perfilBarbero: { select: { id: true, nombreVisible: true } },
} satisfies Prisma.ListaEsperaSelect;

type FilaListaEspera = Prisma.ListaEsperaGetPayload<{ select: typeof SELECCION_LISTA_ESPERA }>;

function aInscripcionEspera(fila: FilaListaEspera): InscripcionEspera {
  return {
    id: fila.id,
    fecha: fila.fecha,
    barberia: { id: fila.barberia.id, nombre: fila.barberia.nombre },
    servicio: fila.servicio,
    barbero: fila.perfilBarbero,
    creadoEn: fila.creadoEn.toISOString(),
  };
}

export function hoyLocalDe(instante: Date, zonaHoraria: string): string {
  return DateTime.fromJSDate(instante, { zone: zonaHoraria }).toISODate() ?? '';
}

function buscarInscripcion(
  cliente: ClienteBaseDatos,
  clienteId: string,
  barberiaId: string,
  servicioId: string,
  perfilBarberoId: string | null,
  fecha: string,
) {
  return cliente.listaEspera.findFirst({
    where: { clienteId, barberiaId, servicioId, perfilBarberoId, fecha },
    select: SELECCION_LISTA_ESPERA,
  });
}

// Comprueba que la barberia y al menos un barbero candidato tengan HorarioAtencion solapado ese dia.
async function validarHorarioDia(
  barberiaId: string,
  candidatos: string[],
  fecha: string,
  zonaHoraria: string,
): Promise<void> {
  if (candidatos.length === 0) {
    throw new ErrorNegocio(
      'FUERA_DE_HORARIO',
      422,
      'No hay barberos disponibles para ese servicio',
    );
  }
  const diaSemana = DateTime.fromISO(fecha, { zone: zonaHoraria }).weekday % 7;
  const horarios = await baseDatos.horarioAtencion.findMany({
    where: {
      barberiaId,
      diaSemana,
      OR: [{ perfilBarberoId: null }, { perfilBarberoId: { in: candidatos } }],
    },
    select: { perfilBarberoId: true, horaApertura: true, horaCierre: true },
  });
  const general = horarios.find((h) => h.perfilBarberoId === null);
  if (!general) {
    throw new ErrorNegocio('FUERA_DE_HORARIO', 422, 'La barbería no atiende ese día');
  }
  const atiendeAlguno = horarios.some(
    (h) =>
      h.perfilBarberoId !== null &&
      h.horaApertura < general.horaCierre &&
      h.horaCierre > general.horaApertura,
  );
  if (!atiendeAlguno) {
    throw new ErrorNegocio('FUERA_DE_HORARIO', 422, 'No hay atención disponible ese día');
  }
}

export interface ResultadoCrearListaEspera {
  inscripcion: InscripcionEspera;
  creada: boolean;
}

// NOT-04, D-52. Orden estricto:
// 1. Validaciones (barberia, servicio, barbero, fecha y horario ese dia)
// 2. Duplicado exacto del mismo cliente → 200 idempotente (incluso con 5 vigentes)
// 3. Limite de 5 vigentes por cliente (FOR UPDATE sobre usuarios) → LIMITE_LISTA_ESPERA 409
// 4. Dia lleno (disponibilidad real) → HAY_HORARIOS_DISPONIBLES 409
// 5. Inserta → 201 (P2002 de respaldo → relee y 200)
export async function crearListaEspera(
  clienteId: string,
  barberiaId: string,
  entrada: EntradaCrearListaEspera,
): Promise<ResultadoCrearListaEspera> {
  const preparacion = await prepararReserva(barberiaId, {
    servicioId: entrada.servicioId,
    barberoId: entrada.barberoId,
  });
  const { barberia, servicioId, candidatos } = preparacion;
  const instante = ahora();
  const hoyLocal = hoyLocalDe(instante, barberia.zonaHoraria);
  if (entrada.fecha < hoyLocal) {
    throw new ErrorNegocio('HORARIO_PASADO', 422, 'Esa fecha ya pasó');
  }
  const ultimaFecha =
    DateTime.fromJSDate(instante, { zone: barberia.zonaHoraria })
      .startOf('day')
      .plus({ days: barberia.diasMaxAnticipacion })
      .toISODate() ?? '';
  if (entrada.fecha > ultimaFecha) {
    throw new ErrorNegocio(
      'FECHA_DEMASIADO_LEJANA',
      422,
      `Solo puedes apuntarte hasta ${barberia.diasMaxAnticipacion} días adelante`,
    );
  }
  await validarHorarioDia(barberia.id, candidatos, entrada.fecha, barberia.zonaHoraria);

  const perfilBarberoId = entrada.barberoId ? entrada.barberoId.toLowerCase() : null;
  const existente = await buscarInscripcion(
    baseDatos,
    clienteId,
    barberia.id,
    servicioId,
    perfilBarberoId,
    entrada.fecha,
  );
  if (existente) return { inscripcion: aInscripcionEspera(existente), creada: false };

  try {
    return await baseDatos.$transaction(
      async (tx) => {
        // Serializa solicitudes simultaneas del mismo cliente (limite 5 y duplicados en paralelo).
        await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${clienteId}::uuid FOR UPDATE`;

        const repetida = await buscarInscripcion(
          tx,
          clienteId,
          barberia.id,
          servicioId,
          perfilBarberoId,
          entrada.fecha,
        );
        if (repetida) return { inscripcion: aInscripcionEspera(repetida), creada: false };

        const momento = ahora();
        await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${barberia.id}::uuid FOR NO KEY UPDATE`;
        if (!(await funcionalidadDisponible(barberia.id, 'LISTA_ESPERA', tx, momento)))
          throw errorPlanPro();
        const filasCliente = await tx.listaEspera.findMany({
          where: { clienteId },
          select: { fecha: true, barberia: { select: { zonaHoraria: true } } },
        });
        const vigentes = filasCliente.filter(
          (fila) => fila.fecha >= hoyLocalDe(momento, fila.barberia.zonaHoraria),
        ).length;
        if (vigentes >= MAXIMO_LISTA_ESPERA) {
          throw new ErrorNegocio(
            'LIMITE_LISTA_ESPERA',
            409,
            `Ya tienes ${MAXIMO_LISTA_ESPERA} inscripciones activas en la lista de espera`,
          );
        }

        // Solo dias llenos: reutiliza la disponibilidad real de reservas.
        const disp = await disponibilidad(barberia.id, {
          servicioId,
          ...(perfilBarberoId ? { barberoId: perfilBarberoId } : {}),
          fecha: entrada.fecha,
        });
        if (disp.horarios.length > 0) {
          throw new ErrorNegocio(
            'HAY_HORARIOS_DISPONIBLES',
            409,
            'Ese día todavía tiene horarios disponibles',
          );
        }

        const creada = await tx.listaEspera.create({
          data: {
            barberiaId: barberia.id,
            clienteId,
            servicioId,
            perfilBarberoId,
            fecha: entrada.fecha,
          },
          select: SELECCION_LISTA_ESPERA,
        });
        return { inscripcion: aInscripcionEspera(creada), creada: true };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 10_000,
        timeout: 10_000,
      },
    );
  } catch (error) {
    // Respaldo de uq_lista_espera_inscripcion (UNIQUE NULLS NOT DISTINCT).
    if (esDuplicado(error)) {
      const repetida = await buscarInscripcion(
        baseDatos,
        clienteId,
        barberia.id,
        servicioId,
        perfilBarberoId,
        entrada.fecha,
      );
      if (repetida) return { inscripcion: aInscripcionEspera(repetida), creada: false };
    }
    throw error;
  }
}

// GET /lista-espera/mias (NOT-04, D-52): solo vigentes (fecha >= hoyLocal de su barberia).
export async function misListasEspera(clienteId: string): Promise<InscripcionEspera[]> {
  const instante = ahora();
  const filas = await baseDatos.listaEspera.findMany({
    where: { clienteId },
    orderBy: [{ fecha: 'asc' }, { creadoEn: 'asc' }],
    select: SELECCION_LISTA_ESPERA,
  });
  return filas
    .filter((fila) => fila.fecha >= hoyLocalDe(instante, fila.barberia.zonaHoraria))
    .map(aInscripcionEspera);
}

// DELETE /lista-espera/:id (NOT-04, D-52): solo propias; ajena, inexistente o no UUID → 404.
export async function eliminarListaEspera(clienteId: string, id: string): Promise<void> {
  const valido = esquemaUuid.safeParse(id);
  if (!valido.success) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa inscripción');
  }
  const { count } = await baseDatos.listaEspera.deleteMany({
    where: { id: valido.data.toLowerCase(), clienteId },
  });
  if (count === 0) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa inscripción');
  }
}

// ---------------------------------------------------------------------------------------------
// Bandeja de notificaciones (T8.9, E4B.D, D-54, RN-NOT-C)

const SELECCION_NOTIFICACION = {
  id: true,
  tipo: true,
  titulo: true,
  cuerpo: true,
  datos: true,
  leidaEn: true,
  creadoEn: true,
} satisfies Prisma.NotificacionSelect;

type FilaNotificacion = Prisma.NotificacionGetPayload<{ select: typeof SELECCION_NOTIFICACION }>;

function aNotificacionUsuario(fila: FilaNotificacion): NotificacionUsuario {
  const datos =
    typeof fila.datos === 'object' && fila.datos !== null && !Array.isArray(fila.datos)
      ? (fila.datos as Record<string, unknown>)
      : {};
  return {
    id: fila.id,
    tipo: fila.tipo,
    titulo: fila.titulo,
    cuerpo: fila.cuerpo,
    datos,
    leidaEn: fila.leidaEn?.toISOString() ?? null,
    creadoEn: fila.creadoEn.toISOString(),
  };
}

export function codificarCursorNotificacion(creadoEn: Date, id: string): string {
  return `${creadoEn.toISOString()}|${id}`;
}

function decodificarCursorNotificacion(cursor: string): { creadoEn: Date; id: string } {
  const partes = cursor.split('|');
  if (partes.length !== 2 || !partes[0] || !partes[1]) {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
      { campo: 'antesDe', mensaje: 'El cursor de paginación no es válido' },
    ]);
  }
  const [fechaTexto, idTexto] = partes;
  const fecha = DateTime.fromISO(fechaTexto, { setZone: true });
  const idValido = esquemaUuid.safeParse(idTexto);
  if (!fecha.isValid || !idValido.success) {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
      { campo: 'antesDe', mensaje: 'El cursor de paginación no es válido' },
    ]);
  }
  return { creadoEn: fecha.toJSDate(), id: idValido.data.toLowerCase() };
}

// Consulta barata respaldada por los indices parciales de no leidas.
// D-84 (RN-NOT-E): barberiaId = null cuenta solo la bandeja de la app (/usuarios/yo, /notificaciones);
// barberiaId = <uuid> cuenta solo la bandeja del panel del propietario de esa barberia.
export function contarNotificacionesNoLeidas(
  usuarioId: string,
  barberiaId: string | null = null,
): Promise<number> {
  return baseDatos.notificacion.count({
    where: { usuarioId, barberiaId, leidaEn: null },
  });
}

// GET /notificaciones (barberiaId = null) y GET /barberias/:id/notificaciones (barberiaId = :id).
// Paginacion por cursor (creadoEn DESC, id DESC) para evitar duplicados si llegan avisos durante el
// scroll. `noLeidas` se incluye solo en la primera pagina (sin `antesDe`).
export async function listarNotificaciones(
  usuarioId: string,
  entrada: EntradaConsultaNotificaciones,
  barberiaId: string | null = null,
): Promise<RespuestaNotificaciones> {
  const cursor = entrada.antesDe ? decodificarCursorNotificacion(entrada.antesDe) : null;
  const where: Prisma.NotificacionWhereInput = cursor
    ? {
        usuarioId,
        barberiaId,
        OR: [
          { creadoEn: { lt: cursor.creadoEn } },
          { creadoEn: cursor.creadoEn, id: { lt: cursor.id } },
        ],
      }
    : { usuarioId, barberiaId };

  const consultaFilas = baseDatos.notificacion.findMany({
    where,
    orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }],
    take: entrada.limite + 1,
    select: SELECCION_NOTIFICACION,
  });

  const [filas, noLeidas] = cursor
    ? [await consultaFilas, undefined]
    : await Promise.all([consultaFilas, contarNotificacionesNoLeidas(usuarioId, barberiaId)]);

  const hayMas = filas.length > entrada.limite;
  const pagina = hayMas ? filas.slice(0, entrada.limite) : filas;
  const ultima = pagina.at(-1);
  const siguienteCursor =
    hayMas && ultima ? codificarCursorNotificacion(ultima.creadoEn, ultima.id) : null;

  return {
    datos: pagina.map(aNotificacionUsuario),
    meta: {
      limite: entrada.limite,
      siguienteCursor,
      ...(noLeidas !== undefined ? { noLeidas } : {}),
    },
  };
}

// PATCH /notificaciones/:id/leida (barberiaId = null) y
// PATCH /barberias/:id/notificaciones/:notificacionId/leida (barberiaId = :id).
// Idempotente (conserva leidaEn); no UUID → DATOS_INVALIDOS 422; inexistente, ajena o de otra
// barberia → NO_ENCONTRADO 404 (RN-NOT-E, AUT-09).
export async function marcarNotificacionLeida(
  usuarioId: string,
  id: string,
  barberiaId: string | null = null,
): Promise<NotificacionUsuario> {
  const valido = esquemaUuid.safeParse(id);
  if (!valido.success) {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
      { campo: 'id', mensaje: 'El identificador de notificación no es válido' },
    ]);
  }
  const idNormalizado = valido.data.toLowerCase();
  await baseDatos.notificacion.updateMany({
    where: { id: idNormalizado, usuarioId, barberiaId, leidaEn: null },
    data: { leidaEn: ahora() },
  });
  const fila = await baseDatos.notificacion.findFirst({
    where: { id: idNormalizado, usuarioId, barberiaId },
    select: SELECCION_NOTIFICACION,
  });
  if (!fila) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa notificación');
  }
  return aNotificacionUsuario(fila);
}

// PATCH /notificaciones/leidas (barberiaId = null) y PATCH /barberias/:id/notificaciones/leidas.
export async function marcarTodasNotificacionesLeidas(
  usuarioId: string,
  barberiaId: string | null = null,
): Promise<void> {
  await baseDatos.notificacion.updateMany({
    where: { usuarioId, barberiaId, leidaEn: null },
    data: { leidaEn: ahora() },
  });
}
