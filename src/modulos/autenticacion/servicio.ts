// Logica de autenticacion (AUT-01, AUT-03 a AUT-05, AUT-08, §11.4, D-02 a D-05, D-17, D-18, D-40)
// e invitaciones del usuario (ADM-04, CU-20, D-06, D-45).
// Registro, inicio de sesion, cambio y recuperacion de la clave propia se retiraron (D-40).
import { createHash, randomBytes, randomUUID } from 'node:crypto';

import jwt from 'jsonwebtoken';
import sharp from 'sharp';

import { almacenArchivos } from '../../compartido/almacen-archivos';
import { verificarCupoBarbero } from '../../compartido/plan';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import {
  esquemaNombre,
  NOMBRE_MAXIMO,
  PALABRA_NOMBRE_MAXIMO,
  VERSION_TERMINOS_VIGENTE,
} from '../../compartido/contrato';
import {
  type CuentaFirebase,
  directorioFirebase,
  FalloDirectorioFirebase,
} from '../../compartido/directorio-firebase';
import {
  construirEnlaceAccionCuenta,
  extraerOobCode,
  FalloEnlacesFirebase,
  generadorEnlacesFirebase,
} from '../../compartido/enlaces-firebase';
import { envioCorreo } from '../../compartido/envio-correo';
import { ErrorNegocio } from '../../compartido/errores';
import { esDuplicado, esReintentable } from '../../compartido/errores-base-datos';
import { exigirCupoEnvioCorreo } from '../../compartido/limites';
import { recalcularPublicada } from '../../compartido/publicacion';
import { registro } from '../../compartido/registro';
import { ahora } from '../../compartido/reloj';
import {
  FalloVerificadorFirebase,
  type IdentidadFirebase,
  verificadorFirebase,
} from '../../compartido/verificador-firebase';
import { Prisma } from '../../generado/prisma/client';
import { consentimientoVigente, contarUsosPruebatelo, mesLimite } from '../asesor/servicio';
import { avisarCita, contarNotificacionesNoLeidas } from '../notificaciones/servicio';
import { procesarReversoPendiente } from '../pagos/devoluciones';
import { cancelarCitasFuturasDeClienteEnTx } from '../reservas/servicio';
import type {
  DatosCambioCorreoSolicitado,
  DatosCorreoConfirmado,
  DatosRecuperacionSolicitada,
  DatosRenovacion,
  DatosRenovacionPanel,
  DatosSesionFirebase,
  DatosSesionPanel,
  DatosTerminosAceptados,
  EntradaAceptarTerminos,
  EntradaCambioCorreo,
  EntradaCanjeFirebase,
  EntradaCerrarSesiones,
  EntradaCorreoVerificacion,
  EntradaEdicionPerfil,
  EntradaEliminarCuenta,
  EntradaRecuperarClave,
  EntradaRespuestaInvitacion,
  EntradaTokenSesion,
  FotoPerfil,
  Invitacion,
  InvitacionRespondida,
  MetodosAcceso,
  PerfilUsuario,
  UsuarioFirebase,
  UsuarioSesion,
} from './esquemas';
import {
  plantillaCambiarCorreo,
  plantillaCorreoCambiado,
  plantillaRecuperarClave,
  plantillaVerificarCorreo,
} from './plantillas-correo';

const HORA_MS = 60 * 60 * 1000;
const DIA_MS = 24 * HORA_MS;
const VENTANA_GRACIA_ROTACION_MS = 30_000;
const SEGUNDOS_URL_FOTO_PERFIL = 600; // 10 min, igual que la foto de referencia (dato personal, D-56)
const PIXELES_MAXIMOS_FOTO = 40_000_000;

type ClienteSesion = 'APP' | 'PANEL';

export interface ResultadoCanjePanel {
  datos: DatosSesionPanel;
  tokenRenovacion: string;
  expiraEn: Date;
}

export type ResultadoRenovacionPanel =
  | { datos: DatosRenovacionPanel; rotarCookie: false }
  | { datos: DatosRenovacionPanel; rotarCookie: true; tokenRenovacion: string; expiraEn: Date };

// RNF-17: nunca claveHash ni tokenHash.
const seleccionUsuario = { id: true, nombre: true, correo: true, telefono: true } as const;

export function urlFotoPerfil(clave: string | null): Promise<string | null> {
  return clave === null
    ? Promise.resolve(null)
    : almacenArchivos().urlTemporal(clave, SEGUNDOS_URL_FOTO_PERFIL);
}

const correoRegistrado = () =>
  new ErrorNegocio('CORREO_REGISTRADO', 409, 'Ya existe una cuenta con ese correo');

// D-02 y D-05: el mismo error si el token vencio, se revoco, no existe o el usuario esta inactivo.
const sesionInvalida = () =>
  new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');

const esNoEncontrado = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';

function firmarTokenAcceso(usuarioId: string, sesionId: string): string {
  return jwt.sign({ sid: sesionId }, configuracion.JWT_SECRETO, {
    algorithm: 'HS256',
    subject: usuarioId,
    expiresIn: configuracion.TOKEN_ACCESO_MINUTOS * 60,
  });
}

// El token de renovacion es opaco; en la base solo queda su SHA-256 (64 caracteres hex).
function hashTokenRenovacion(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

type ClienteTablaSesion = Pick<Prisma.TransactionClient, 'tokenRenovacion'>;

function calcularExpiracion(cliente: ClienteSesion, momento: Date, iniciadaEn: Date): Date {
  if (cliente === 'APP') {
    return new Date(momento.getTime() + configuracion.TOKEN_RENOVACION_DIAS * DIA_MS);
  }
  const porInactividad = momento.getTime() + configuracion.TOKEN_PANEL_INACTIVIDAD_HORAS * HORA_MS;
  const porMaximo = iniciadaEn.getTime() + configuracion.TOKEN_PANEL_MAXIMO_DIAS * DIA_MS;
  return new Date(Math.min(porInactividad, porMaximo));
}

// D-04, D-149: abre una sesion nueva (sesionId nuevo) o emite un token rotado dentro de la misma.
async function abrirSesion(
  clienteDb: ClienteTablaSesion,
  usuarioId: string,
  dispositivo: string | undefined,
  opciones: {
    cliente: ClienteSesion;
    sesionId?: string;
    iniciadaEn?: Date;
    momento?: Date;
  },
): Promise<{ sesionId: string; tokenRenovacion: string; expiraEn: Date }> {
  const momento = opciones.momento ?? ahora();
  const sesionId = opciones.sesionId ?? randomUUID();
  const iniciadaEn = opciones.iniciadaEn ?? momento;
  const expiraEn = calcularExpiracion(opciones.cliente, momento, iniciadaEn);
  const tokenRenovacion = randomBytes(32).toString('base64url');
  await clienteDb.tokenRenovacion.create({
    data: {
      usuarioId,
      sesionId,
      cliente: opciones.cliente,
      tokenHash: hashTokenRenovacion(tokenRenovacion),
      iniciadaEn,
      expiraEn,
      dispositivo: dispositivo ?? null,
    },
  });
  return { sesionId, tokenRenovacion, expiraEn };
}

// D-40, D-53, D-56: los datos del usuario que devuelve el canje. RNF-17: nunca firebaseUid ni claveHash.
const seleccionUsuarioFirebase = {
  ...seleccionUsuario,
  archivoFoto: true,
  activo: true,
  firebaseUid: true,
  versionTerminos: true,
} as const;

type UsuarioHallado = Prisma.UsuarioGetPayload<{ select: typeof seleccionUsuarioFirebase }>;

// D-40: CORREO_NO_VERIFICADO si el token no trae el correo o no esta verificado.
const correoNoVerificado = () =>
  new ErrorNegocio('CORREO_NO_VERIFICADO', 403, 'Verifica tu correo para continuar');

// §11.4: el correo es VARCHAR(120); se cuenta en puntos de codigo, como PostgreSQL.
const CORREO_MAXIMO = 120;

const correoDemasiadoLargo = () =>
  new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
    { campo: 'idToken', mensaje: 'El correo de la cuenta debe tener como máximo 120 caracteres' },
  ]);

const NOMBRE_POR_DEFECTO = 'Cliente';

// D-40, D-75: el canje con Firebase nunca falla por el nombre. Limpia el nombre del token o la
// parte local del correo (normaliza NFC, convierte ’ a ', quita caracteres no permitidos, reduce
// espacios repetidos, recorta palabras a 20 y total a 50); si no queda valido, usa "Cliente" para
// que Completa tu perfil lo pida.
function limpiarCandidatoNombre(texto: string): string | null {
  const limpio = texto
    .normalize('NFC')
    .replace(/\u2019/g, "'")
    .replace(/[^\p{L}' -]/gu, '')
    .trim()
    .replace(/ {2,}/g, ' ');
  if (!limpio) return null;
  const conPalabrasCortas = limpio
    .split(' ')
    .map((palabra) => Array.from(palabra).slice(0, PALABRA_NOMBRE_MAXIMO).join(''))
    .join(' ');
  const recortado = Array.from(conPalabrasCortas).slice(0, NOMBRE_MAXIMO).join('').trim();
  const validado = esquemaNombre.safeParse(recortado);
  return validado.success ? validado.data : null;
}

function nombreInicial(identidad: IdentidadFirebase, correo: string): string {
  return (
    limpiarCandidatoNombre(identidad.nombre ?? '') ??
    limpiarCandidatoNombre(correo.split('@')[0] ?? '') ??
    NOMBRE_POR_DEFECTO
  );
}

// D-40: busca por firebaseUid; si no, vincula por correo con un usuario sin firebaseUid; si ese
// correo ya tiene otro, CORREO_REGISTRADO; si no existe, lo crea. Devuelve null cuando una carrera
// con otro canje impidio vincular o crear: quien llama vuelve a resolver una vez.
async function resolverUsuario(
  identidad: IdentidadFirebase,
  correo: string,
): Promise<UsuarioHallado | null> {
  const porUid = await baseDatos.usuario.findUnique({
    where: { firebaseUid: identidad.uid },
    select: seleccionUsuarioFirebase,
  });
  if (porUid) return porUid;

  const porCorreo = await baseDatos.usuario.findUnique({
    where: { correo },
    select: seleccionUsuarioFirebase,
  });
  if (porCorreo) {
    // Otro canje simultaneo del mismo uid ya lo vinculo entre la busqueda por uid y esta.
    if (porCorreo.firebaseUid === identidad.uid) return porCorreo;
    if (porCorreo.firebaseUid !== null) throw correoRegistrado();
    // D-05: un usuario inactivo no se vincula; responde como un token invalido.
    if (!porCorreo.activo) throw sesionInvalida();
    // Solo si sigue sin firebaseUid: de dos vinculaciones simultaneas gana una.
    const { count } = await baseDatos.usuario.updateMany({
      where: { id: porCorreo.id, firebaseUid: null },
      data: { firebaseUid: identidad.uid },
    });
    return count === 1 ? { ...porCorreo, firebaseUid: identidad.uid } : null;
  }

  try {
    return await baseDatos.usuario.create({
      data: {
        nombre: nombreInicial(identidad, correo),
        correo,
        firebaseUid: identidad.uid,
        telefono: null,
        claveHash: null,
      },
      select: seleccionUsuarioFirebase,
    });
  } catch (error) {
    // Otro canje creo antes el usuario con ese uid o ese correo: el indice unico decide.
    if (esDuplicado(error)) return null;
    throw error;
  }
}

// D-139: huella del correo anterior; basta para reconocer un «deshacer» sin guardar el correo.
const huellaCorreo = (correo: string) => createHash('sha256').update(correo).digest('hex');

// El correo de Firebase solo sirve si esta verificado y cabe en la columna.
const correoUtil = (cuenta: CuentaFirebase): string | null => {
  const correo = cuenta.correoVerificado ? cuenta.correo?.trim().toLowerCase() : undefined;
  return correo && Array.from(correo).length <= CORREO_MAXIMO ? correo : null;
};

const codigoDeFallo = (error: unknown): string => {
  if (error instanceof FalloEnlacesFirebase || error instanceof FalloDirectorioFirebase) {
    return error.codigo;
  }
  return typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
    ? error.code
    : 'desconocido';
};

const accesoNoDisponible = () =>
  new ErrorNegocio(
    'ACCESO_NO_DISPONIBLE',
    503,
    'No pudimos consultar cómo entra tu cuenta. Inténtalo de nuevo.',
  );

const LIMITE_CONSULTA_MS = 5_000;

// Firebase puede quedarse sin responder; la pantalla que espera no.
function conLimite<T>(tarea: Promise<T>, ms: number): Promise<T> {
  let temporizador: NodeJS.Timeout | undefined;
  const limite = new Promise<never>((_resolver, rechazar) => {
    temporizador = setTimeout(() => rechazar(new FalloDirectorioFirebase('limite-de-espera')), ms);
  });
  return Promise.race([tarea, limite]).finally(() => clearTimeout(temporizador));
}

async function consultarCuentaFirebase(uid: string): Promise<CuentaFirebase> {
  let cuenta: CuentaFirebase | null;
  try {
    cuenta = await conLimite(directorioFirebase().consultarCuenta(uid), LIMITE_CONSULTA_MS);
  } catch (error) {
    registro.error(
      { codigoFallo: codigoDeFallo(error) },
      'No se pudo consultar la cuenta en Firebase',
    );
    throw accesoNoDisponible();
  }
  if (!cuenta) throw accesoNoDisponible();
  return cuenta;
}

// D-139: pone en la base el correo verificado que Firebase tiene para ese uid (nunca el de un token,
// que puede ser viejo). El cambio es condicional, asi que de dos llamadas simultaneas solo una
// escribe y avisa. Volver al correo anterior (el enlace para deshacer) no genera otro aviso.
async function sincronizarCorreo(usuarioId: string): Promise<DatosCorreoConfirmado> {
  const usuario = await baseDatos.usuario.findFirst({
    where: { id: usuarioId, activo: true },
    select: { nombre: true, correo: true, firebaseUid: true, correoAnteriorHash: true },
  });
  if (!usuario) throw sesionInvalida();
  const sinCambio: DatosCorreoConfirmado = { correo: usuario.correo, resultado: 'SIN_CAMBIO' };
  if (!usuario.firebaseUid) return sinCambio;

  const uid = usuario.firebaseUid;
  const nuevo = correoUtil(await consultarCuentaFirebase(uid));
  if (!nuevo || nuevo === usuario.correo) return sinCambio;
  const deshace = usuario.correoAnteriorHash === huellaCorreo(nuevo);

  let cambiados: number;
  try {
    cambiados = await baseDatos.$transaction(async (tx) => {
      const { count } = await tx.usuario.updateMany({
        where: { id: usuarioId, activo: true, firebaseUid: uid, correo: usuario.correo },
        data: { correo: nuevo, correoAnteriorHash: deshace ? null : huellaCorreo(usuario.correo) },
      });
      if (count > 0) {
        // Sin ningun correo (RNF-17).
        await tx.registroAuditoria.create({
          data: {
            barberiaId: null,
            actorId: usuarioId,
            accion: 'CAMBIAR_CORREO',
            tipoEntidad: 'Usuario',
            entidadId: usuarioId,
            antes: Prisma.JsonNull,
            despues: { deshacer: deshace },
          },
        });
      }
      return count;
    });
  } catch (error) {
    if (!esDuplicado(error)) throw error;
    // Otra cuenta tomo el correo antes del clic: Firebase vuelve al anterior. Si falla, la base
    // queda como esta y se reintenta en el siguiente inicio.
    await directorioFirebase()
      .restaurarCorreo(uid, usuario.correo)
      .catch((fallo: unknown) => {
        registro.error(
          { codigoFallo: codigoDeFallo(fallo) },
          'No se pudo restaurar el correo en Firebase',
        );
      });
    return { correo: usuario.correo, resultado: 'OCUPADO' };
  }

  if (cambiados === 0) {
    // Otra llamada se adelanto.
    const actual = await baseDatos.usuario.findUnique({
      where: { id: usuarioId },
      select: { correo: true },
    });
    const correo = actual?.correo ?? usuario.correo;
    return { correo, resultado: correo === nuevo ? 'CAMBIADO' : 'SIN_CAMBIO' };
  }

  if (!deshace) {
    despacharCorreoEnSegundoPlano('aviso-cambio-correo', () =>
      envioCorreo().enviar(
        plantillaCorreoCambiado({
          para: usuario.correo,
          nombre: usuario.nombre,
          correoNuevo: nuevo,
        }),
      ),
    );
  }
  return { correo: nuevo, resultado: 'CAMBIADO' };
}

const ESPERA_CORREO_MS = 3_000;

// Para el inicio de sesion: si Firebase tarda, se entra con el correo de la base y la puesta al dia
// termina sola o queda para el siguiente inicio.
async function sincronizarSinDemorar(
  usuarioId: string,
): Promise<DatosCorreoConfirmado | undefined> {
  const puesta = sincronizarCorreo(usuarioId).catch((error: unknown) => {
    registro.error({ codigoFallo: codigoDeFallo(error) }, 'No se pudo poner al dia el correo');
    return undefined;
  });
  let temporizador: NodeJS.Timeout | undefined;
  const limite = new Promise<undefined>((resolver) => {
    temporizador = setTimeout(() => resolver(undefined), ESPERA_CORREO_MS);
  });
  try {
    return await Promise.race([puesta, limite]);
  } finally {
    clearTimeout(temporizador);
  }
}

async function canjearFirebaseComun(
  entrada: EntradaCanjeFirebase,
  cliente: ClienteSesion,
): Promise<{
  usuario: UsuarioFirebase;
  tokenAcceso: string;
  tokenRenovacion: string;
  expiraEn: Date;
  correoOcupado?: true;
}> {
  let identidad: IdentidadFirebase;
  try {
    identidad = await verificadorFirebase().verificarIdToken(entrada.idToken);
  } catch (error) {
    // D-02: mal formado, vencido, de otro proyecto o revocado responden igual, sin registrar nada.
    // Si falla la verificacion misma (red, claves publicas de Google), solo se registra el codigo.
    if (error instanceof FalloVerificadorFirebase) {
      registro.error({ codigoFirebase: error.codigo }, 'No se pudo verificar el token de Firebase');
    }
    throw sesionInvalida();
  }
  if (!identidad.correo || !identidad.correoVerificado) throw correoNoVerificado();
  const correo = identidad.correo.trim().toLowerCase();
  // AUT-01 y §11.4: antes de tocar la base, para no responder 500 por la columna.
  if (Array.from(correo).length > CORREO_MAXIMO) throw correoDemasiadoLargo();

  // Dos canjes simultaneos del mismo usuario nuevo: el perdedor vuelve a resolver y encuentra al
  // que creo o vinculo el otro.
  const hallado =
    (await resolverUsuario(identidad, correo)) ?? (await resolverUsuario(identidad, correo));
  if (!hallado) throw correoRegistrado();
  if (!hallado.activo) throw sesionInvalida();

  let versionTerminos = hallado.versionTerminos;
  if (entrada.aceptarTerminos === true && versionTerminos !== VERSION_TERMINOS_VIGENTE) {
    const aceptados = await registrarAceptacionTerminos(
      hallado.id,
      versionTerminos,
      VERSION_TERMINOS_VIGENTE,
    );
    versionTerminos = aceptados.versionTerminos;
  }

  // D-139: si el token trae otro correo, se pone al dia; ni un fallo ni la demora de Firebase
  // impiden iniciar sesion.
  let sincronizado: DatosCorreoConfirmado | undefined;
  if (hallado.correo !== correo) {
    sincronizado = await sincronizarSinDemorar(hallado.id);
  }

  const usuario: UsuarioFirebase = {
    id: hallado.id,
    nombre: hallado.nombre,
    correo: sincronizado?.correo ?? hallado.correo,
    telefono: hallado.telefono,
    urlFoto: await urlFotoPerfil(hallado.archivoFoto),
    perfilCompleto: hallado.telefono !== null,
    terminosVigentes: versionTerminos === VERSION_TERMINOS_VIGENTE,
    versionTerminosVigente: VERSION_TERMINOS_VIGENTE,
  };
  const { sesionId, tokenRenovacion, expiraEn } = await abrirSesion(
    baseDatos,
    usuario.id,
    entrada.dispositivo,
    { cliente },
  );
  return {
    usuario,
    tokenAcceso: firmarTokenAcceso(usuario.id, sesionId),
    tokenRenovacion,
    expiraEn,
    ...(sincronizado?.resultado === 'OCUPADO' ? { correoOcupado: true as const } : {}),
  };
}

// D-40: canjea el ID token de Firebase para la app (30 dias, token en cuerpo). El idToken y el uid
// nunca se registran (RNF-17).
export async function canjearFirebase(entrada: EntradaCanjeFirebase): Promise<DatosSesionFirebase> {
  const resultado = await canjearFirebaseComun(entrada, 'APP');
  return {
    usuario: resultado.usuario,
    tokenAcceso: resultado.tokenAcceso,
    tokenRenovacion: resultado.tokenRenovacion,
    ...(resultado.correoOcupado ? { correoOcupado: true as const } : {}),
  };
}

// D-149 (T10.332): canje para el panel web; el token de renovacion se envia solo por cookie.
export async function canjearFirebasePanel(
  entrada: EntradaCanjeFirebase,
): Promise<ResultadoCanjePanel> {
  const resultado = await canjearFirebaseComun(entrada, 'PANEL');
  return {
    datos: {
      usuario: resultado.usuario,
      tokenAcceso: resultado.tokenAcceso,
      ...(resultado.correoOcupado ? { correoOcupado: true as const } : {}),
    },
    tokenRenovacion: resultado.tokenRenovacion,
    expiraEn: resultado.expiraEn,
  };
}

// D-53, RN-CTA-A: guarda fecha y version vigente y audita ACEPTAR_TERMINOS en la misma transaccion.
async function registrarAceptacionTerminos(
  usuarioId: string,
  versionAnterior: string | null,
  version: string,
): Promise<DatosTerminosAceptados> {
  const momento = ahora();
  try {
    await baseDatos.$transaction(async (tx) => {
      await tx.usuario.update({
        where: { id: usuarioId, activo: true },
        data: { terminosAceptadosEn: momento, versionTerminos: version },
        select: { id: true },
      });
      await tx.registroAuditoria.create({
        data: {
          barberiaId: null,
          actorId: usuarioId,
          accion: 'ACEPTAR_TERMINOS',
          tipoEntidad: 'Usuario',
          entidadId: usuarioId,
          antes: { versionTerminos: versionAnterior },
          despues: { versionTerminos: version, terminosAceptadosEn: momento.toISOString() },
        },
      });
    });
  } catch (error) {
    if (esNoEncontrado(error)) throw sesionInvalida();
    throw error;
  }
  return {
    terminosAceptadosEn: momento.toISOString(),
    versionTerminos: version,
    terminosVigentes: true,
  };
}

// D-53, RN-CTA-A: POST /usuarios/yo/aceptar-terminos.
export async function aceptarTerminos(
  usuarioId: string,
  entrada: EntradaAceptarTerminos,
): Promise<DatosTerminosAceptados> {
  const actual = await baseDatos.usuario.findUnique({
    where: { id: usuarioId },
    select: { activo: true, versionTerminos: true },
  });
  if (!actual?.activo) throw sesionInvalida();
  return registrarAceptacionTerminos(usuarioId, actual.versionTerminos, entrada.version);
}

type ResultadoRenovacionInterno =
  | { tipo: 'invalida' }
  | { tipo: 'reutilizado'; usuarioId: string; sesionId: string; cliente: ClienteSesion }
  | { tipo: 'gracia'; usuarioId: string; sesionId: string }
  | {
      tipo: 'rotada';
      usuarioId: string;
      sesionId: string;
      tokenRenovacion: string;
      expiraEn: Date;
    };

const seleccionTokenRenovacion = {
  id: true,
  usuarioId: true,
  sesionId: true,
  cliente: true,
  iniciadaEn: true,
  expiraEn: true,
  revocadoEn: true,
  dispositivo: true,
  usuario: { select: { activo: true } },
} as const;

type FilaTokenRenovacion = Prisma.TokenRenovacionGetPayload<{
  select: typeof seleccionTokenRenovacion;
}>;

// D-03, D-17 y D-149: rota el token conservando sesionId e iniciadaEn. Bloquea por usuario dentro
// de la transaccion para serializar renovaciones simultaneas y revocaciones (cerrar-otras/todas).
// Si el token ya se roto:
// - con sesion sin fila vigente (cierre o revocacion previa) -> siempre 401;
// - <= 30 s y sesion vigente: PANEL devuelve token de acceso nuevo sin rotar ni tocar cookie;
//   APP mantiene 401 sin revocar la sesion;
// - > 30 s y sesion vigente: token copiado (PANEL y APP) -> revoca toda la sesion y registra aviso.
async function renovarPorCliente(
  tokenCrudo: string,
  cliente: ClienteSesion,
): Promise<ResultadoRenovacionInterno> {
  const tokenHash = hashTokenRenovacion(tokenCrudo);

  return baseDatos.$transaction(async (tx): Promise<ResultadoRenovacionInterno> => {
    const previa = await tx.tokenRenovacion.findUnique({
      where: { tokenHash },
      select: { id: true, usuarioId: true, cliente: true },
    });
    if (!previa || previa.cliente !== cliente) return { tipo: 'invalida' };

    await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${previa.usuarioId}::uuid FOR UPDATE`;
    const momento = ahora();

    const evaluarRevocada = async (
      fila: FilaTokenRenovacion,
    ): Promise<ResultadoRenovacionInterno> => {
      if (!fila.revocadoEn) return { tipo: 'invalida' };
      const activa = await tx.tokenRenovacion.findFirst({
        where: {
          sesionId: fila.sesionId,
          cliente,
          revocadoEn: null,
          expiraEn: { gt: momento },
        },
        select: { id: true },
      });
      if (!activa) return { tipo: 'invalida' };

      if (cliente === 'PANEL') {
        const topeMaximo = new Date(
          fila.iniciadaEn.getTime() + configuracion.TOKEN_PANEL_MAXIMO_DIAS * DIA_MS,
        );
        if (topeMaximo <= momento) {
          await tx.tokenRenovacion.updateMany({
            where: { sesionId: fila.sesionId, revocadoEn: null },
            data: { revocadoEn: momento },
          });
          return { tipo: 'invalida' };
        }
      }

      const antiguedadMs = momento.getTime() - fila.revocadoEn.getTime();
      if (antiguedadMs <= VENTANA_GRACIA_ROTACION_MS) {
        return cliente === 'PANEL'
          ? { tipo: 'gracia', usuarioId: fila.usuarioId, sesionId: fila.sesionId }
          : { tipo: 'invalida' };
      }

      await tx.tokenRenovacion.updateMany({
        where: { sesionId: fila.sesionId, revocadoEn: null },
        data: { revocadoEn: momento },
      });
      return {
        tipo: 'reutilizado',
        usuarioId: fila.usuarioId,
        sesionId: fila.sesionId,
        cliente,
      };
    };

    const sesion = await tx.tokenRenovacion.findUnique({
      where: { id: previa.id },
      select: seleccionTokenRenovacion,
    });
    if (!sesion || sesion.cliente !== cliente || !sesion.usuario.activo) {
      return { tipo: 'invalida' };
    }
    if (sesion.revocadoEn) {
      return evaluarRevocada(sesion);
    }

    const topeMaximo =
      cliente === 'PANEL'
        ? new Date(sesion.iniciadaEn.getTime() + configuracion.TOKEN_PANEL_MAXIMO_DIAS * DIA_MS)
        : null;
    if (sesion.expiraEn <= momento || (topeMaximo !== null && topeMaximo <= momento)) {
      return { tipo: 'invalida' };
    }

    const { count } = await tx.tokenRenovacion.updateMany({
      where: { id: sesion.id, revocadoEn: null, expiraEn: { gt: momento } },
      data: { revocadoEn: momento },
    });
    if (count !== 1) {
      const releida = await tx.tokenRenovacion.findUnique({
        where: { id: sesion.id },
        select: seleccionTokenRenovacion,
      });
      return releida?.revocadoEn ? evaluarRevocada(releida) : { tipo: 'invalida' };
    }

    const { tokenRenovacion, expiraEn } = await abrirSesion(
      tx,
      sesion.usuarioId,
      sesion.dispositivo ?? undefined,
      { cliente, sesionId: sesion.sesionId, iniciadaEn: sesion.iniciadaEn, momento },
    );
    return {
      tipo: 'rotada',
      usuarioId: sesion.usuarioId,
      sesionId: sesion.sesionId,
      tokenRenovacion,
      expiraEn,
    };
  });
}

function registrarTokenReutilizado(
  resultado: Extract<ResultadoRenovacionInterno, { tipo: 'reutilizado' }>,
): void {
  // RNF-17, D-149: nunca registrar el token ni su hash; solo metadatos de la sesion revocada.
  registro.warn(
    {
      modulo: 'autenticacion',
      evento: 'token_renovacion_reutilizado',
      usuarioId: resultado.usuarioId,
      sesionId: resultado.sesionId,
      cliente: resultado.cliente,
    },
    'Se detecto reutilizacion de un token de renovacion rotado; se revoco la sesion',
  );
}

// D-03, D-17 y D-149: renovacion de la app (30 dias, sin cookie).
export async function renovar(entrada: EntradaTokenSesion): Promise<DatosRenovacion> {
  const resultado = await renovarPorCliente(entrada.tokenRenovacion, 'APP');
  if (resultado.tipo === 'reutilizado') {
    registrarTokenReutilizado(resultado);
    throw sesionInvalida();
  }
  if (resultado.tipo !== 'rotada') throw sesionInvalida();
  return {
    tokenAcceso: firmarTokenAcceso(resultado.usuarioId, resultado.sesionId),
    tokenRenovacion: resultado.tokenRenovacion,
  };
}

// D-149 (T10.332): renovacion del panel web por cookie HttpOnly.
export async function renovarPanel(tokenCrudo: string | null): Promise<ResultadoRenovacionPanel> {
  if (!tokenCrudo) throw sesionInvalida();
  const resultado = await renovarPorCliente(tokenCrudo, 'PANEL');
  if (resultado.tipo === 'reutilizado') {
    registrarTokenReutilizado(resultado);
    throw sesionInvalida();
  }
  if (resultado.tipo === 'gracia') {
    return {
      datos: { tokenAcceso: firmarTokenAcceso(resultado.usuarioId, resultado.sesionId) },
      rotarCookie: false,
    };
  }
  if (resultado.tipo !== 'rotada') throw sesionInvalida();
  return {
    datos: { tokenAcceso: firmarTokenAcceso(resultado.usuarioId, resultado.sesionId) },
    rotarCookie: true,
    tokenRenovacion: resultado.tokenRenovacion,
    expiraEn: resultado.expiraEn,
  };
}

// AUT-03, D-17 y D-149: revoca toda la sesion de ese token solo si pertenece al usuario.
export async function cerrarSesion(usuarioId: string, entrada: EntradaTokenSesion): Promise<void> {
  const tokenHash = hashTokenRenovacion(entrada.tokenRenovacion);
  await baseDatos.$transaction(async (tx) => {
    const fila = await tx.tokenRenovacion.findUnique({
      where: { tokenHash },
      select: { usuarioId: true, sesionId: true },
    });
    if (!fila || fila.usuarioId !== usuarioId) return;
    await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${usuarioId}::uuid FOR UPDATE`;
    await tx.tokenRenovacion.updateMany({
      where: { sesionId: fila.sesionId, usuarioId, revocadoEn: null },
      data: { revocadoEn: ahora() },
    });
  });
}

// D-149 (T10.332): cierra la sesion del panel solo con la cookie; si no existe o ya vencio, 204 igual.
export async function cerrarSesionPanel(tokenCrudo: string | null): Promise<void> {
  if (!tokenCrudo) return;
  const tokenHash = hashTokenRenovacion(tokenCrudo);
  await baseDatos.$transaction(async (tx) => {
    const fila = await tx.tokenRenovacion.findUnique({
      where: { tokenHash },
      select: { usuarioId: true, sesionId: true, cliente: true },
    });
    if (!fila || fila.cliente !== 'PANEL') return;
    await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${fila.usuarioId}::uuid FOR UPDATE`;
    await tx.tokenRenovacion.updateMany({
      where: { sesionId: fila.sesionId, revocadoEn: null },
      data: { revocadoEn: ahora() },
    });
  });
}

// AUT-08, D-18 y D-40: perfil (perfilCompleto si hay telefono) y membresias ACTIVO de barberias activas. autenticar ya verifico que el
// usuario existe y esta activo; si se borro justo despues, responde como una sesion invalida.
// D-35, IA-07, D-76, D-102: con el contador de simulaciones del mes (mismo mes y conteo que el
// asesor; el limite se lee en cada consulta, RN-29). El analisis no tiene contador visible. El
// consentimiento anterior a IA_CONSENTIMIENTO_VIGENTE_DESDE se informa como nulo (RN-28).
export async function consultarPerfil(usuarioId: string): Promise<PerfilUsuario> {
  const { inicio, renuevaEn } = mesLimite(ahora());
  const [usuario, pruebasMes, notificacionesNoLeidas] = await Promise.all([
    consultarUsuarioPerfil(usuarioId),
    contarUsosPruebatelo(baseDatos, usuarioId, inicio, renuevaEn),
    contarNotificacionesNoLeidas(usuarioId),
  ]);
  if (!usuario) throw sesionInvalida();

  const urlFoto = await urlFotoPerfil(usuario.archivoFoto);

  return {
    id: usuario.id,
    nombre: usuario.nombre,
    correo: usuario.correo,
    telefono: usuario.telefono,
    urlFoto,
    perfilCompleto: usuario.telefono !== null,
    terminosVigentes: usuario.versionTerminos === VERSION_TERMINOS_VIGENTE,
    versionTerminosVigente: VERSION_TERMINOS_VIGENTE,
    consentimientoIaEn: consentimientoVigente(usuario.consentimientoIaEn)?.toISOString() ?? null,
    membresias: usuario.membresias.map((membresia) => {
      const perfilActivo =
        membresia.perfilBarbero && membresia.perfilBarbero.atiende ? membresia.perfilBarbero : null;
      return {
        id: membresia.id,
        rol: membresia.rol,
        barberoId: perfilActivo?.id ?? null,
        puedeEditarHorario: perfilActivo?.puedeEditarHorario ?? null,
        barberia: { id: membresia.barberia.id, nombre: membresia.barberia.nombre },
      };
    }),
    pruebasIaRestantes: Math.max(0, configuracion.IA_LIMITE_PRUEBATELO_MENSUAL - pruebasMes),
    renuevaEn: renuevaEn.toISOString(),
    limitesIa: {
      analisisDiarios: configuracion.IA_LIMITE_ANALISIS_DIARIO,
      simulacionesMensuales: configuracion.IA_LIMITE_PRUEBATELO_MENSUAL,
    },
    notificacionesNoLeidas,
  };
}

function consultarUsuarioPerfil(usuarioId: string) {
  return baseDatos.usuario.findUnique({
    where: { id: usuarioId },
    select: {
      ...seleccionUsuario,
      archivoFoto: true,
      versionTerminos: true,
      consentimientoIaEn: true,
      membresias: {
        where: { estado: 'ACTIVO', barberia: { activo: true } },
        orderBy: [{ barberia: { nombre: 'asc' } }, { id: 'asc' }],
        select: {
          id: true,
          rol: true,
          perfilBarbero: { select: { id: true, puedeEditarHorario: true, atiende: true } },
          barberia: { select: { id: true, nombre: true } },
        },
      },
    },
  });
}

// AUT-05: solo nombre y telefono del usuario autenticado; el correo no cambia en el MVP.
// autenticar ya verifico la cuenta; si se borro o desactivo justo despues, responde como sesion invalida.
export async function editarPerfil(
  usuarioId: string,
  entrada: EntradaEdicionPerfil,
): Promise<UsuarioSesion> {
  try {
    return await baseDatos.usuario.update({
      where: { id: usuarioId, activo: true },
      data: { nombre: entrada.nombre, telefono: entrada.telefono },
      select: seleccionUsuario,
    });
  } catch (error) {
    if (esNoEncontrado(error)) throw sesionInvalida();
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------
// Invitaciones: GET /invitaciones/mias y PATCH /invitaciones/:id (ADM-04, CU-20, D-06, D-40, D-45)

const SELECCION_INVITACION = {
  id: true,
  rol: true,
  estado: true,
  barberia: { select: { id: true, nombre: true } },
} satisfies Prisma.MembresiaSelect;

const invitacionNoEncontrada = () =>
  new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa invitación');

// CU-20: las INVITADO del usuario en barberias activas, por nombre de barberia. Sin datos de otros
// usuarios (RNF-17).
export async function listarInvitaciones(usuarioId: string): Promise<Invitacion[]> {
  return baseDatos.membresia.findMany({
    where: { usuarioId, estado: 'INVITADO', barberia: { activo: true } },
    orderBy: [{ barberia: { nombre: 'asc' } }, { id: 'asc' }],
    select: SELECCION_INVITACION,
  });
}

// CU-20, D-06: solo el invitado responde su Membresia INVITADO de una barberia activa; cualquier
// otro caso es NO_ENCONTRADO sin decir cual. La fila se bloquea con FOR UPDATE y se relee: de dos
// respuestas simultaneas gana la primera y la otra ya no la ve INVITADO (NO_ENCONTRADO).
// ACEPTAR: ACTIVO y PerfilBarbero nuevo (nombreVisible = nombre del usuario, puedeEditarHorario
// falso, sin servicios) o el que ya tenia (D-06), y recalcula `publicada` (D-07). RECHAZAR:
// INACTIVO sin recalcular. Audita las dos.
// Con ACEPTAR bloquea primero `barberias` (FOR NO KEY UPDATE) y luego `membresias` (FOR UPDATE),
// el mismo orden de `editarPersonal`, para evitar interbloqueos.
export async function responderInvitacion(
  usuarioId: string,
  membresiaId: string,
  entrada: EntradaRespuestaInvitacion,
): Promise<InvitacionRespondida> {
  const id = membresiaId.toLowerCase();
  const aceptar = entrada.respuesta === 'ACEPTAR';
  return baseDatos.$transaction(
    async (tx) => {
      if (aceptar) {
        const previa = await tx.membresia.findFirst({
          where: { id, usuarioId },
          select: { barberiaId: true },
        });
        if (!previa) throw invitacionNoEncontrada();
        await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${previa.barberiaId}::uuid FOR NO KEY UPDATE`;
      }
      await tx.$queryRaw`SELECT id FROM membresias WHERE id = ${id}::uuid AND "usuarioId" = ${usuarioId}::uuid FOR UPDATE`;
      const actual = await tx.membresia.findFirst({
        where: { id, usuarioId, estado: 'INVITADO', barberia: { activo: true } },
        select: {
          ...SELECCION_INVITACION,
          barberiaId: true,
          perfilBarbero: { select: { id: true, atiende: true } },
          usuario: { select: { nombre: true } },
        },
      });
      if (!actual) throw invitacionNoEncontrada();
      // D-150: un propietario inactivo reinvitado conserva su rol PROPIETARIO; aceptar no crea ni
      // activa un perfil de barbero, y solo pide cupo si ya tenia uno con atiende=true.
      const requiereCupo =
        aceptar && (actual.rol === 'BARBERO' || actual.perfilBarbero?.atiende === true);
      if (requiereCupo) await verificarCupoBarbero(tx, actual.barberiaId);

      const fila = await tx.membresia.update({
        where: { id: actual.id },
        data: { estado: aceptar ? 'ACTIVO' : 'INACTIVO' },
        select: SELECCION_INVITACION,
      });
      let barberoId: string | null = null;
      if (aceptar) {
        if (actual.rol === 'BARBERO') {
          barberoId =
            actual.perfilBarbero?.id ??
            (
              await tx.perfilBarbero.create({
                data: {
                  membresiaId: actual.id,
                  barberiaId: actual.barberiaId,
                  nombreVisible: actual.usuario.nombre,
                  puedeEditarHorario: false,
                },
                select: { id: true },
              })
            ).id;
          if (actual.perfilBarbero) {
            await tx.perfilBarbero.update({ where: { id: barberoId }, data: { atiende: true } });
          }
          await recalcularPublicada(tx, actual.barberiaId);
        } else if (actual.perfilBarbero?.atiende) {
          barberoId = actual.perfilBarbero.id;
          await recalcularPublicada(tx, actual.barberiaId);
        }
      }
      await tx.registroAuditoria.create({
        data: {
          barberiaId: actual.barberiaId,
          actorId: usuarioId,
          accion: aceptar ? 'INVITACION_ACEPTADA' : 'INVITACION_RECHAZADA',
          tipoEntidad: 'Membresia',
          entidadId: actual.id,
          antes: { estado: actual.estado },
          despues: { estado: fila.estado, barberoId },
        },
      });
      return { ...fila, barberoId };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 10_000,
      timeout: 10_000,
    },
  );
}

// ---------------------------------------------------------------------------------------------
// Foto de perfil privada del usuario (E4B.E, D-56, SEG-14): JPEG calidad 80, lado mayor 1024 px,
// sin EXIF/XMP; clave privada `usuarios/<usuarioId>/foto-<uuid>.jpg` servida solo con urlTemporal.

async function procesarFotoPerfil(imagen: Buffer): Promise<Buffer> {
  try {
    return await sharp(imagen, { failOn: 'none', limitInputPixels: PIXELES_MAXIMOS_FOTO })
      .rotate()
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 80 })
      .toBuffer();
  } catch {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa la foto enviada', [
      { campo: 'imagen', mensaje: 'No pudimos leer la foto' },
    ]);
  }
}

export async function eliminarArchivosSilencioso(claves: readonly string[]): Promise<void> {
  const almacen = almacenArchivos();
  await Promise.all(
    claves.map((clave) =>
      almacen.eliminar(clave).catch((error: unknown) => {
        registro.warn(
          {
            modulo: 'autenticacion',
            ...(clave.startsWith('barberos/') ? { clave } : {}),
            error: error instanceof Error ? error.message : 'desconocido',
          },
          'No se pudo eliminar archivo de usuario del almacen',
        );
      }),
    ),
  );
}

export async function actualizarFotoPerfil(usuarioId: string, imagen: Buffer): Promise<FotoPerfil> {
  const procesada = await procesarFotoPerfil(imagen);
  const clave = `usuarios/${usuarioId}/foto-${randomUUID()}.jpg`;
  const almacen = almacenArchivos();
  await almacen.guardar(clave, procesada, 'image/jpeg');

  let claveAnterior: string | null = null;
  try {
    claveAnterior = await baseDatos.$transaction(async (tx) => {
      const actual = await tx.usuario.findUnique({
        where: { id: usuarioId },
        select: { activo: true, archivoFoto: true },
      });
      if (!actual?.activo) throw sesionInvalida();
      await tx.usuario.update({
        where: { id: usuarioId },
        data: { archivoFoto: clave },
        select: { id: true },
      });
      return actual.archivoFoto;
    });
  } catch (error) {
    await eliminarArchivosSilencioso([clave]);
    throw error;
  }

  if (claveAnterior && claveAnterior !== clave) {
    await eliminarArchivosSilencioso([claveAnterior]);
  }

  const urlFoto = await almacen.urlTemporal(clave, SEGUNDOS_URL_FOTO_PERFIL);
  return { urlFoto };
}

export async function eliminarFotoPerfil(usuarioId: string): Promise<void> {
  const claveAnterior = await baseDatos.$transaction(async (tx) => {
    const actual = await tx.usuario.findUnique({
      where: { id: usuarioId },
      select: { activo: true, archivoFoto: true },
    });
    if (!actual?.activo) throw sesionInvalida();
    if (!actual.archivoFoto) return null;
    await tx.usuario.update({
      where: { id: usuarioId },
      data: { archivoFoto: null },
      select: { id: true },
    });
    return actual.archivoFoto;
  });

  if (claveAnterior) {
    await eliminarArchivosSilencioso([claveAnterior]);
  }
}

// ---------------------------------------------------------------------------------------------
// Eliminar cuenta (E4B.E, T8.12, D-56, RNF-22, RN-CTA-B, RN-CTA-C).

const VENTANA_REAUTENTICACION_SEGUNDOS = 5 * 60;
const MARGEN_RELOJ_FUTURO_SEGUNDOS = 60;
const MOTIVO_CANCELACION_ELIMINAR_CUENTA = 'Cuenta eliminada';
const REINTENTOS_ELIMINAR_CUENTA = 2;

const reautenticacionRequerida = () =>
  new ErrorNegocio(
    'REAUTENTICACION_REQUERIDA',
    401,
    'Vuelve a confirmar tu identidad para continuar',
  );

async function verificarReautenticacionReciente(idToken: string): Promise<IdentidadFirebase> {
  let identidad: IdentidadFirebase;
  try {
    identidad = await verificadorFirebase().verificarIdToken(idToken);
  } catch (error) {
    if (error instanceof FalloVerificadorFirebase) {
      registro.error({ codigoFirebase: error.codigo }, 'No se pudo verificar el token de Firebase');
    }
    throw reautenticacionRequerida();
  }
  const ahoraSegundos = Math.floor(ahora().getTime() / 1000);
  if (
    identidad.authTime === undefined ||
    ahoraSegundos - identidad.authTime > VENTANA_REAUTENTICACION_SEGUNDOS ||
    identidad.authTime > ahoraSegundos + MARGEN_RELOJ_FUTURO_SEGUNDOS
  ) {
    throw reautenticacionRequerida();
  }
  return identidad;
}

interface ResultadoEliminacionTx {
  devoluciones: { id: string; barberiaId: string }[];
  citaIdsCanceladas: string[];
  archivosAEliminar: string[];
}

async function eliminarCuentaEnTx(
  tx: Prisma.TransactionClient,
  usuarioId: string,
  firebaseUidEsperado: string,
): Promise<ResultadoEliminacionTx> {
  // 1. Bloquear todos los PerfilBarbero del usuario en orden id ASC (mismo orden que POST /citas)
  //    ANTES de bloquear Usuario, evitando interbloqueos y carreras con reservas simultaneas.
  //    Incluye perfiles de membresias activas o pasadas para anonimizarlos y borrar sus fotos.
  const perfilesBloqueados = await tx.$queryRaw<{ id: string; archivoFoto: string | null }[]>`
    SELECT pb.id, pb."archivoFoto"
    FROM perfiles_barbero pb
    INNER JOIN membresias m ON m.id = pb."membresiaId"
    WHERE m."usuarioId" = ${usuarioId}::uuid
    ORDER BY pb.id ASC
    FOR UPDATE OF pb
  `;
  const perfilBarberoIds = perfilesBloqueados.map((fila) => fila.id);
  const fotosPerfilBarbero = perfilesBloqueados
    .map((fila) => fila.archivoFoto)
    .filter((clave): clave is string => clave !== null);

  // 2. Bloquear Usuario despues de los PerfilBarbero.
  await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${usuarioId}::uuid FOR UPDATE`;

  const usuario = await tx.usuario.findUnique({
    where: { id: usuarioId },
    select: { activo: true, firebaseUid: true, archivoFoto: true },
  });
  if (!usuario?.activo) throw sesionInvalida();
  if (!usuario.firebaseUid || usuario.firebaseUid !== firebaseUidEsperado) {
    throw reautenticacionRequerida();
  }

  const instante = ahora();

  // 3. Bloqueo RN-CTA-B (propietario activo de una barberia activa).
  const barberiasComoPropietario = await tx.membresia.findMany({
    where: { usuarioId, rol: 'PROPIETARIO', estado: 'ACTIVO', barberia: { activo: true } },
    orderBy: [{ barberia: { nombre: 'asc' } }, { id: 'asc' }],
    select: { barberia: { select: { id: true, nombre: true } } },
  });
  if (barberiasComoPropietario.length > 0) {
    throw new ErrorNegocio(
      'PROPIETARIO_CON_BARBERIA_ACTIVA',
      409,
      'No puedes eliminar tu cuenta mientras seas propietario activo de una barbería activa',
      { barberias: barberiasComoPropietario.map((m) => m.barberia) },
    );
  }

  // 4. Bloqueo RN-CTA-B (barbero con citas futuras activas asignadas; ignora PENDIENTE vencidas).
  if (perfilBarberoIds.length > 0) {
    const totalCitas = await tx.cita.count({
      where: {
        perfilBarberoId: { in: perfilBarberoIds },
        iniciaEn: { gt: instante },
        estado: { in: ['PENDIENTE', 'CONFIRMADA'] },
        NOT: { estado: 'PENDIENTE', anticipoVenceEn: { lte: instante } },
      },
    });
    if (totalCitas > 0) {
      throw new ErrorNegocio(
        'CUENTA_BARBERO_CON_CITAS',
        409,
        'No puedes eliminar tu cuenta mientras tengas citas futuras asignadas como barbero',
        { totalCitas },
      );
    }
  }

  // 5. RN-CTA-C: cancelar citas futuras como cliente (auditoria, libera horario y foto de referencia).
  const citasCanceladas = await cancelarCitasFuturasDeClienteEnTx(
    tx,
    usuarioId,
    instante,
    MOTIVO_CANCELACION_ELIMINAR_CUENTA,
  );

  // 6. Borrar datos auxiliares y cerrar todas las sesiones (tokens de renovacion).
  await tx.listaEspera.deleteMany({ where: { clienteId: usuarioId } });
  await tx.dispositivoPush.deleteMany({ where: { usuarioId } });
  await tx.notificacion.deleteMany({ where: { usuarioId } });
  await tx.preferenciaNotificacion.deleteMany({ where: { usuarioId } });
  await tx.recordatorioVolver.deleteMany({ where: { usuarioId } }); // E4D.B, D-70
  await tx.favorito.deleteMany({ where: { usuarioId } }); // RN-CTA-C, D-58
  await tx.tokenRenovacion.deleteMany({ where: { usuarioId } });

  // 7. Desactivar membresias, anonimizar cada PerfilBarbero (conservando el registro para citas y
  //    pagos pasados) y recalcular publicacion (D-07) donde era barbero activo.
  const membresiasBarberoActivas = await tx.membresia.findMany({
    where: { usuarioId, rol: 'BARBERO', estado: 'ACTIVO', barberia: { activo: true } },
    select: { barberiaId: true },
    orderBy: { barberiaId: 'asc' },
  });
  const { count: membresiasDesactivadas } = await tx.membresia.updateMany({
    where: { usuarioId, estado: { not: 'INACTIVO' } },
    data: { estado: 'INACTIVO' },
  });
  await tx.membresia.updateMany({
    where: { usuarioId },
    data: { redesPropietario: {}, publicarRedes: false },
  });
  let clavesPortafolio: string[] = [];
  if (perfilBarberoIds.length > 0) {
    // D-74: al eliminar cuenta de un barbero se eliminan sus fotos de portafolio en todas sus barberias.
    const fotosPortafolio = await tx.fotoPortafolio.findMany({
      where: { perfilBarberoId: { in: perfilBarberoIds } },
      select: { clave: true },
    });
    clavesPortafolio = fotosPortafolio.map((foto) => foto.clave);
    if (clavesPortafolio.length > 0) {
      await tx.fotoPortafolio.deleteMany({
        where: { perfilBarberoId: { in: perfilBarberoIds } },
      });
    }
    await tx.perfilBarbero.updateMany({
      where: { id: { in: perfilBarberoIds } },
      data: {
        nombreVisible: 'Barbero eliminado',
        archivoFoto: null,
        redesSociales: {},
        puedeEditarHorario: false,
      },
    });
  }
  for (const barberiaId of new Set(membresiasBarberoActivas.map((m) => m.barberiaId))) {
    await recalcularPublicada(tx, barberiaId);
  }

  // 8. Anonimizar Usuario (conservando citas pasadas, pagos, consultas de estilo y auditoria).
  await tx.usuario.update({
    where: { id: usuarioId },
    data: {
      nombre: 'Usuario eliminado',
      correo: `eliminado-${usuarioId}@barberly.invalid`,
      telefono: null,
      firebaseUid: null,
      correoAnteriorHash: null,
      claveHash: null,
      archivoFoto: null,
      consentimientoIaEn: null,
      activo: false,
    },
    select: { id: true },
  });

  // 9. Auditoria sin datos personales.
  await tx.registroAuditoria.create({
    data: {
      barberiaId: null,
      actorId: usuarioId,
      accion: 'ELIMINAR_CUENTA',
      tipoEntidad: 'Usuario',
      entidadId: usuarioId,
      antes: Prisma.JsonNull,
      despues: {
        citasClienteCanceladas: citasCanceladas.citaIds.length,
        membresiasDesactivadas,
      },
    },
  });

  const archivosAEliminar = [
    ...(usuario.archivoFoto ? [usuario.archivoFoto] : []),
    ...fotosPerfilBarbero,
    ...clavesPortafolio,
    ...citasCanceladas.fotosReferencia,
  ];
  return {
    citaIdsCanceladas: citasCanceladas.citaIds,
    archivosAEliminar,
    devoluciones: citasCanceladas.devoluciones,
  };
}

export async function eliminarCuenta(
  usuarioId: string,
  entrada: EntradaEliminarCuenta,
): Promise<void> {
  const identidad = await verificarReautenticacionReciente(entrada.idToken);

  let resultado!: ResultadoEliminacionTx;
  for (let intento = 0; ; intento += 1) {
    try {
      resultado = await baseDatos.$transaction(
        (tx) => eliminarCuentaEnTx(tx, usuarioId, identidad.uid),
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 10_000,
          timeout: 10_000,
        },
      );
      break;
    } catch (error) {
      if (intento < REINTENTOS_ELIMINAR_CUENTA && esReintentable(error)) continue;
      throw error;
    }
  }

  // Tras el commit: avisar CITA_CANCELADA a los barberos afectados y borrar archivos del almacen.
  for (const citaId of resultado.citaIdsCanceladas) {
    avisarCita('CITA_CANCELADA', citaId);
  }
  for (const { id, barberiaId } of resultado.devoluciones)
    await procesarReversoPendiente(id, barberiaId);
  if (resultado.archivosAEliminar.length > 0) {
    await eliminarArchivosSilencioso(resultado.archivosAEliminar);
  }
}

// D-81: envios de correo de cuenta en segundo plano para responder en tiempo constante (sin revelar
// cuentas por tiempo en recuperar-clave ni bloquear la respuesta esperando al servidor SMTP).
const enviosCorreoEnCurso = new Set<Promise<void>>();

function despacharCorreoEnSegundoPlano(
  tipo: 'verificacion' | 'recuperacion' | 'cambio-correo' | 'aviso-cambio-correo',
  tarea: () => Promise<void>,
): void {
  const promesa = new Promise<void>((resolver) => {
    setImmediate(() => {
      void tarea()
        .catch((error: unknown) => {
          // RNF-17, D-81: solo tipo y codigoFallo (evita redactar 'codigo' en pino); nunca correo,
          // enlace, oobCode ni mensaje crudo.
          const codigoFallo = codigoDeFallo(error);
          registro.error({ tipo, codigoFallo }, 'No se pudo enviar el correo de cuenta');
        })
        .finally(resolver);
    });
  });
  enviosCorreoEnCurso.add(promesa);
  void promesa.finally(() => {
    enviosCorreoEnCurso.delete(promesa);
  });
}

// Solo para pruebas: espera a que terminen los envios en segundo plano antes de afirmar.
export async function esperarEnviosCorreoPendientes(): Promise<void> {
  while (enviosCorreoEnCurso.size > 0) {
    await Promise.all([...enviosCorreoEnCurso]);
  }
}

// D-81: POST /autenticacion/correo-verificacion. Acepta ID tokens con correo sin verificar; el
// destinatario y el nombre salen exclusivamente del token (nunca del cuerpo).
export async function solicitarCorreoVerificacion(
  entrada: EntradaCorreoVerificacion,
): Promise<void> {
  let identidad: IdentidadFirebase;
  try {
    identidad = await verificadorFirebase().verificarIdToken(entrada.idToken);
  } catch (error) {
    if (error instanceof FalloVerificadorFirebase) {
      registro.error(
        { codigoFirebase: error.codigo },
        'No se pudo verificar el token de Firebase para correo de verificacion',
      );
    }
    throw sesionInvalida();
  }

  const correo = identidad.correo?.trim().toLowerCase() ?? '';
  if (!correo) throw sesionInvalida();
  if (identidad.correoVerificado) return;

  exigirCupoEnvioCorreo(`verificacion:${identidad.uid}`);

  despacharCorreoEnSegundoPlano('verificacion', async () => {
    const enlaceFirebase = await generadorEnlacesFirebase().generarEnlaceVerificacion(correo);
    const oobCode = extraerOobCode(enlaceFirebase);
    const enlace = construirEnlaceAccionCuenta('verifyEmail', oobCode);
    const mensaje = plantillaVerificarCorreo({
      para: correo,
      nombre: identidad.nombre,
      enlace,
    });
    await envioCorreo().enviar(mensaje);
  });
}

// AUT-07, D-81: POST /autenticacion/recuperar-clave. Responde siempre 202 neutro antes de consultar
// Firebase o enviar SMTP para no revelar cuentas por respuesta ni por tiempo.
export function solicitarRecuperacionClave(
  entrada: EntradaRecuperarClave,
): DatosRecuperacionSolicitada {
  const correo = entrada.correo;
  exigirCupoEnvioCorreo(`recuperacion:${correo}`);

  despacharCorreoEnSegundoPlano('recuperacion', async () => {
    const enlaceFirebase = await generadorEnlacesFirebase().generarEnlaceRecuperacion(correo);
    if (!enlaceFirebase) return;
    const oobCode = extraerOobCode(enlaceFirebase);
    const enlace = construirEnlaceAccionCuenta('resetPassword', oobCode);
    const mensaje = plantillaRecuperarClave({ para: correo, enlace });
    await envioCorreo().enviar(mensaje);
  });

  return { enviado: true };
}

// ---------------------------------------------------------------------------------------------
// Tu cuenta: metodos de acceso y cambio de correo (D-139). El uid y los correos nunca se registran.

// No escribe nada: la app decide si llama a confirmar.
export async function consultarMetodosAcceso(usuarioId: string): Promise<MetodosAcceso> {
  const usuario = await baseDatos.usuario.findFirst({
    where: { id: usuarioId, activo: true },
    select: { correo: true, firebaseUid: true },
  });
  if (!usuario) throw sesionInvalida();
  if (!usuario.firebaseUid) throw accesoNoDisponible();
  const cuenta = await consultarCuentaFirebase(usuario.firebaseUid);
  const correo = correoUtil(cuenta);
  return {
    correo: cuenta.proveedores.includes('password'),
    google: cuenta.proveedores.includes('google.com'),
    correoPorConfirmar: correo !== null && correo !== usuario.correo,
  };
}

export function confirmarCorreo(usuarioId: string): Promise<DatosCorreoConfirmado> {
  return sincronizarCorreo(usuarioId);
}

// El enlace va al correo nuevo y el correo cambia solo al abrirlo. La respuesta es la misma aunque
// ese correo ya este en uso.
export async function solicitarCambioCorreo(
  usuarioId: string,
  entrada: EntradaCambioCorreo,
): Promise<DatosCambioCorreoSolicitado> {
  const identidad = await verificarReautenticacionReciente(entrada.idToken);
  const usuario = await baseDatos.usuario.findFirst({
    where: { id: usuarioId, activo: true },
    select: { nombre: true, correo: true, firebaseUid: true, correoAnteriorHash: true },
  });
  if (!usuario) throw sesionInvalida();
  if (usuario.firebaseUid !== identidad.uid) throw reautenticacionRequerida();

  const { correoNuevo } = entrada;
  const cuenta = await consultarCuentaFirebase(identidad.uid);
  const actual = cuenta.correo?.trim().toLowerCase();
  if (correoNuevo === usuario.correo || correoNuevo === actual) {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
      { campo: 'correoNuevo', mensaje: 'Ese ya es tu correo' },
    ]);
  }
  if (
    !actual ||
    !cuenta.proveedores.includes('password') ||
    cuenta.proveedores.includes('google.com')
  ) {
    throw new ErrorNegocio(
      'CORREO_NO_CAMBIABLE',
      409,
      'El correo de esta cuenta no se puede cambiar desde aquí',
    );
  }
  exigirCupoEnvioCorreo(`cambio:${identidad.uid}`);

  // Volver al correo anterior pedido desde la app es un cambio como cualquiera: lleva su aviso.
  if (usuario.correoAnteriorHash === huellaCorreo(correoNuevo)) {
    await baseDatos.usuario.update({
      where: { id: usuarioId },
      data: { correoAnteriorHash: null },
    });
  }

  despacharCorreoEnSegundoPlano('cambio-correo', async () => {
    const enUso = await baseDatos.usuario.findUnique({
      where: { correo: correoNuevo },
      select: { id: true },
    });
    if (enUso) return;
    const enlaceFirebase = await generadorEnlacesFirebase().generarEnlaceCambioCorreo(
      actual,
      correoNuevo,
    );
    if (!enlaceFirebase) return;
    const enlace = construirEnlaceAccionCuenta(
      'verifyAndChangeEmail',
      extraerOobCode(enlaceFirebase),
    );
    await envioCorreo().enviar(
      plantillaCambiarCorreo({ para: correoNuevo, nombre: usuario.nombre, enlace }),
    );
  });

  return { enviado: true };
}

// ---------------------------------------------------------------------------------------------
// Cerrar sesiones tras cambiar o restablecer contraseña (E4D.BP, D-149, T10.334).

// POST /usuarios/yo/sesiones/cerrar-otras: autenticado + idToken reciente del mismo usuario.
// Revoca todas las sesiones del usuario salvo la actual y borra sus dispositivos push.
// Un token de acceso sin `sid` recibe TOKEN_VENCIDO para que el cliente renueve y obtenga uno.
export async function cerrarOtrasSesiones(
  usuarioId: string,
  sesionActualId: string | undefined,
  entrada: EntradaCerrarSesiones,
): Promise<void> {
  if (!sesionActualId) {
    throw new ErrorNegocio('TOKEN_VENCIDO', 401, 'Tu sesión venció');
  }
  const identidad = await verificarReautenticacionReciente(entrada.idToken);

  await baseDatos.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${usuarioId}::uuid FOR UPDATE`;
    const usuario = await tx.usuario.findUnique({
      where: { id: usuarioId },
      select: { activo: true, firebaseUid: true },
    });
    if (!usuario?.activo) throw sesionInvalida();
    if (!usuario.firebaseUid || usuario.firebaseUid !== identidad.uid) {
      throw reautenticacionRequerida();
    }

    const momento = ahora();
    const { count: revocadas } = await tx.tokenRenovacion.updateMany({
      where: { usuarioId, sesionId: { not: sesionActualId }, revocadoEn: null },
      data: { revocadoEn: momento },
    });
    await tx.dispositivoPush.deleteMany({ where: { usuarioId } });
    await tx.registroAuditoria.create({
      data: {
        barberiaId: null,
        actorId: usuarioId,
        accion: 'CERRAR_OTRAS_SESIONES',
        tipoEntidad: 'Usuario',
        entidadId: usuarioId,
        antes: Prisma.JsonNull,
        despues: { revocadas },
      },
    });
  });
}

// POST /autenticacion/cerrar-sesiones: publico con limite por IP + idToken reciente.
// Revoca todas las sesiones y borra los dispositivos push; responde 204 sin revelar si la cuenta existe.
export async function cerrarTodasSesiones(entrada: EntradaCerrarSesiones): Promise<void> {
  const identidad = await verificarReautenticacionReciente(entrada.idToken);
  const hallado = await baseDatos.usuario.findUnique({
    where: { firebaseUid: identidad.uid },
    select: { id: true, activo: true },
  });
  if (!hallado?.activo) return;

  await baseDatos.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${hallado.id}::uuid FOR UPDATE`;
    const actual = await tx.usuario.findUnique({
      where: { id: hallado.id },
      select: { activo: true },
    });
    if (!actual?.activo) return;

    const momento = ahora();
    const { count: revocadas } = await tx.tokenRenovacion.updateMany({
      where: { usuarioId: hallado.id, revocadoEn: null },
      data: { revocadoEn: momento },
    });
    await tx.dispositivoPush.deleteMany({ where: { usuarioId: hallado.id } });
    await tx.registroAuditoria.create({
      data: {
        barberiaId: null,
        actorId: hallado.id,
        accion: 'CERRAR_TODAS_SESIONES',
        tipoEntidad: 'Usuario',
        entidadId: hallado.id,
        antes: Prisma.JsonNull,
        despues: { revocadas },
      },
    });
  });
}
