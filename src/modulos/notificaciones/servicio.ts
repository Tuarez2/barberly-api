// Notificaciones push (T2.14, NOT-02, NOT-03, RN-NOT-A, RN-NOT-B, D-21, D-30).
// Token: PUT y DELETE /usuarios/yo/token-push, upsert por token y maximo 10 activos por usuario.
// Avisos: reservas los pide tras el commit de la cita; se envian sin esperar y su fallo solo va al
// log (RN-NOT-A). Ningun log incluye el token.
import { DateTime } from 'luxon';

import { baseDatos } from '../../compartido/base-datos';
import {
  type AvisoPush,
  envioNotificaciones,
  type TipoAvisoPush,
} from '../../compartido/envio-notificaciones';
import { registro } from '../../compartido/registro';
import { ahora } from '../../compartido/reloj';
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
