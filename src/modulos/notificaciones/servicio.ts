// Notificaciones push y lista de espera (T2.14, T4.9, T4.10, NOT-01 a NOT-04, D-21, D-22, D-30,
// D-51, D-52).
// Token: PUT y DELETE /usuarios/yo/token-push, upsert por token y maximo 10 activos por usuario.
// Avisos: reservas los pide tras el commit de la cita; se envian sin esperar y su fallo solo va al
// log (RN-NOT-A). Ningun log incluye el token.
// Lista de espera: POST /barberias/:id/lista-espera, GET /lista-espera/mias y DELETE /lista-espera/:id.
import { DateTime } from 'luxon';

import { baseDatos } from '../../compartido/base-datos';
import {
  type EntradaCrearListaEspera,
  esquemaUuid,
  type InscripcionEspera,
  MAXIMO_LISTA_ESPERA,
} from '../../compartido/contrato';
import {
  type AvisoPush,
  envioNotificaciones,
  type TipoAvisoPush,
} from '../../compartido/envio-notificaciones';
import { ErrorNegocio } from '../../compartido/errores';
import { esDuplicado } from '../../compartido/errores-base-datos';
import { registro } from '../../compartido/registro';
import { ahora } from '../../compartido/reloj';
import { Prisma } from '../../generado/prisma/client';
import { disponibilidad, prepararReserva } from '../reservas/servicio';
import type { EntradaBorrarTokenPush, EntradaRegistroTokenPush } from './esquemas';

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

// Abreviaturas fijas: no dependen de los datos de idioma de Node. Luxon: 1 = lunes.
const DIAS = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// "mar 8 dic, 10:00" en la zona horaria de la barberia.
export function fechaLocal(instante: Date, zonaHoraria: string): string {
  const local = DateTime.fromJSDate(instante, { zone: zonaHoraria });
  return `${DIAS[local.weekday - 1]} ${local.day} ${MESES[local.month - 1]}, ${local.toFormat('HH:mm')}`;
}

// "jue 4 dic" para una fecha local AAAA-MM-DD en la zona horaria de la barberia (NOT-04, D-52).
export function diaLocalTexto(fecha: string, zonaHoraria: string): string {
  const local = DateTime.fromISO(fecha, { zone: zonaHoraria });
  return `${DIAS[local.weekday - 1]} ${local.day} ${MESES[local.month - 1]}`;
}

export async function enviarAvisoAUsuario(usuarioId: string, aviso: AvisoPush): Promise<void> {
  const dispositivos = await baseDatos.dispositivoPush.findMany({
    where: { usuarioId, activo: true },
    select: { token: true },
  });
  if (dispositivos.length === 0) return;
  const { tokensInvalidos } = await envioNotificaciones().enviar(
    dispositivos.map((dispositivo) => dispositivo.token),
    aviso,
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

// Destinos: el barbero (PerfilBarbero → Membresia → Usuario) y el cliente si tiene cuenta. En la
// cancelacion se excluye a quien cancelo (RN-NOT-B); el sistema (canceladaPorId nulo) no excluye.
async function avisar(tipo: TipoAvisoCambioCita, citaId: string): Promise<void> {
  const cita = await baseDatos.cita.findUnique({
    where: { id: citaId },
    select: {
      clienteId: true,
      canceladaPorId: true,
      iniciaEn: true,
      servicio: { select: { nombre: true } },
      barberia: { select: { zonaHoraria: true } },
      perfilBarbero: { select: { membresia: { select: { usuarioId: true } } } },
    },
  });
  if (!cita) return;

  const destinos = new Set([cita.perfilBarbero.membresia.usuarioId]);
  if (cita.clienteId) destinos.add(cita.clienteId);
  if (tipo === 'CITA_CANCELADA' && cita.canceladaPorId) destinos.delete(cita.canceladaPorId);

  const aviso: AvisoPush = {
    titulo: TITULOS[tipo],
    cuerpo: `${TITULOS[tipo]}: ${cita.servicio.nombre}, ${fechaLocal(cita.iniciaEn, cita.barberia.zonaHoraria)}`,
    datos: { tipo, citaId },
  };
  // Un envio por usuario: el fallo de uno no impide el del otro.
  await Promise.all(
    [...destinos].map((usuarioId) =>
      enviarAvisoAUsuario(usuarioId, aviso).catch((error: unknown) =>
        registrarFallo(tipo, citaId, error),
      ),
    ),
  );
}

// RN-NOT-A: llamar tras el commit. No espera el resultado ni lanza: el fallo solo va al log.
export function avisarCita(tipo: TipoAvisoCambioCita, citaId: string): void {
  void avisar(tipo, citaId).catch((error: unknown) => registrarFallo(tipo, citaId, error));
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
