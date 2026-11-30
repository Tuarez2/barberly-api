// Logica de autenticacion (AUT-01 a AUT-08, SEG-06, §11.4, D-02 a D-05, D-14, D-16 a D-18, D-40).
import { createHash, randomBytes, randomInt } from 'node:crypto';

import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { envioCorreo } from '../../compartido/envio-correo';
import { ErrorNegocio } from '../../compartido/errores';
import { esDuplicado } from '../../compartido/errores-base-datos';
import { registro } from '../../compartido/registro';
import { ahora } from '../../compartido/reloj';
import {
  FalloVerificadorFirebase,
  type IdentidadFirebase,
  verificadorFirebase,
} from '../../compartido/verificador-firebase';
import { Prisma } from '../../generado/prisma/client';
import { contarConsultasDelDia, diaLimite } from '../asesor/servicio';
import type {
  DatosRecuperarClave,
  DatosRenovacion,
  DatosSesion,
  DatosSesionFirebase,
  EntradaCambioClave,
  EntradaCanjeFirebase,
  EntradaEdicionPerfil,
  EntradaInicioSesion,
  EntradaRecuperarClave,
  EntradaRegistro,
  EntradaRestablecerClave,
  EntradaTokenSesion,
  PerfilUsuario,
  UsuarioFirebase,
  UsuarioSesion,
} from './esquemas';

const DIA_MS = 24 * 60 * 60 * 1000;
const MINUTO_MS = 60 * 1000;
// D-01: fijos, no configurables.
const CODIGO_VIGENCIA_MINUTOS = 15;
const CODIGO_INTENTOS_MAXIMOS = 5;
const COSTO_BCRYPT = 12; // SEG-06, §14.3: fijo, no configurable

// RNF-17: nunca claveHash ni tokenHash.
const seleccionUsuario = { id: true, nombre: true, correo: true, telefono: true } as const;

const correoRegistrado = () =>
  new ErrorNegocio('CORREO_REGISTRADO', 409, 'Ya existe una cuenta con ese correo');

// §11.4 y D-05: el mismo error si falta el correo, la clave no coincide o la cuenta esta inactiva.
const credencialesInvalidas = () =>
  new ErrorNegocio('CREDENCIALES_INVALIDAS', 401, 'Correo o contraseña incorrectos');

// D-02 y D-05: el mismo error si el token vencio, se revoco, no existe o el usuario esta inactivo.
const sesionInvalida = () =>
  new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');

// AUT-06 y D-05: la app muestra el error junto al campo y no cierra la sesion.
const claveActualIncorrecta = () =>
  new ErrorNegocio('CREDENCIALES_INVALIDAS', 401, 'La contraseña actual no es correcta');

// D-01: el mismo mensaje si no hay cuenta o codigo, vencio, se uso, agoto los intentos o no coincide.
const codigoInvalido = () =>
  new ErrorNegocio('CODIGO_INVALIDO', 422, 'El código no es válido o ya venció. Pide uno nuevo.');

const MENSAJE_RECUPERACION =
  'Si el correo está registrado, te enviamos un código de 6 dígitos para restablecer tu contraseña.';

const esNoEncontrado = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';

// D-16: con un correo inexistente se compara igual, para que el tiempo no revele que correos existen.
// Hash fijo de costo 12 de un texto aleatorio que se descarto: nada lo hace coincidir y no hay que
// calcularlo al arrancar (la primera solicitud tardaria el doble).
const HASH_RELLENO = '$2b$12$ebKAF8zjyb7xoBEN3CmsqeWv/By2vFRyHylmkAgUv/LFZwplVW1ie';

function firmarTokenAcceso(usuarioId: string): string {
  return jwt.sign({}, configuracion.JWT_SECRETO, {
    algorithm: 'HS256',
    subject: usuarioId,
    expiresIn: configuracion.TOKEN_ACCESO_MINUTOS * 60,
  });
}

// El token de renovacion es opaco; en la base solo queda su SHA-256 (64 caracteres hex).
function hashTokenRenovacion(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

type ClienteSesion = Pick<Prisma.TransactionClient, 'tokenRenovacion'>;

// D-04: cada registro o inicio abre su propia sesion (una fila de TokenRenovacion).
async function abrirSesion(
  cliente: ClienteSesion,
  usuarioId: string,
  dispositivo: string | undefined,
): Promise<string> {
  const tokenRenovacion = randomBytes(32).toString('base64url');
  await cliente.tokenRenovacion.create({
    data: {
      usuarioId,
      tokenHash: hashTokenRenovacion(tokenRenovacion),
      expiraEn: new Date(ahora().getTime() + configuracion.TOKEN_RENOVACION_DIAS * DIA_MS),
      dispositivo: dispositivo ?? null,
    },
  });
  return tokenRenovacion;
}

export async function registrar(entrada: EntradaRegistro): Promise<DatosSesion> {
  const existente = await baseDatos.usuario.findUnique({
    where: { correo: entrada.correo },
    select: { id: true },
  });
  if (existente) throw correoRegistrado();

  const claveHash = await bcrypt.hash(entrada.clave, COSTO_BCRYPT);

  try {
    const { usuario, tokenRenovacion } = await baseDatos.$transaction(async (tx) => {
      const creado = await tx.usuario.create({
        data: {
          nombre: entrada.nombre,
          correo: entrada.correo,
          telefono: entrada.telefono,
          claveHash,
        },
        select: seleccionUsuario,
      });
      const token = await abrirSesion(tx, creado.id, entrada.dispositivo);
      return { usuario: creado, tokenRenovacion: token };
    });
    return { usuario, tokenAcceso: firmarTokenAcceso(usuario.id), tokenRenovacion };
  } catch (error) {
    // Dos registros simultaneos con el mismo correo: el indice unico decide.
    if (esDuplicado(error)) throw correoRegistrado();
    throw error;
  }
}

export async function iniciarSesion(entrada: EntradaInicioSesion): Promise<DatosSesion> {
  const encontrado = await baseDatos.usuario.findUnique({
    where: { correo: entrada.correo },
    select: { ...seleccionUsuario, claveHash: true, activo: true },
  });
  // D-40: un usuario sin clave propia (creado por Firebase) compara contra el hash de relleno, con
  // el mismo tiempo de bcrypt, y recibe CREDENCIALES_INVALIDAS.
  const claveCorrecta = await bcrypt.compare(entrada.clave, encontrado?.claveHash ?? HASH_RELLENO);
  if (!encontrado || !encontrado.activo || !claveCorrecta) throw credencialesInvalidas();

  // RNF-17: solo los campos de seleccionUsuario, nunca claveHash.
  const usuario = {
    id: encontrado.id,
    nombre: encontrado.nombre,
    correo: encontrado.correo,
    telefono: encontrado.telefono,
  };
  const tokenRenovacion = await abrirSesion(baseDatos, usuario.id, entrada.dispositivo);
  return { usuario, tokenAcceso: firmarTokenAcceso(usuario.id), tokenRenovacion };
}

// D-40: los datos del usuario que devuelve el canje. RNF-17: nunca firebaseUid ni claveHash.
const seleccionUsuarioFirebase = { ...seleccionUsuario, activo: true, firebaseUid: true } as const;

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

const NOMBRE_MAXIMO = 80;
const NOMBRE_MINIMO = 2;
const NOMBRE_POR_DEFECTO = 'Usuario';

// D-40 y §11.4: nombre del token o la parte local del correo, sin caracteres de control ni de
// formato, recortado a 80 caracteres (puntos de codigo, como cuenta PostgreSQL); con menos de 2,
// "Usuario".
function nombreInicial(identidad: IdentidadFirebase, correo: string): string {
  const limpiar = (texto: string) => texto.replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
  const candidato = limpiar(identidad.nombre ?? '') || limpiar(correo.split('@')[0] ?? '');
  const nombre = Array.from(candidato).slice(0, NOMBRE_MAXIMO).join('').trim();
  return Array.from(nombre).length >= NOMBRE_MINIMO ? nombre : NOMBRE_POR_DEFECTO;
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

// D-40: canjea el ID token de Firebase por la sesion de la API (los mismos tokens de D-17). El
// idToken y el uid nunca se registran (RNF-17).
export async function canjearFirebase(entrada: EntradaCanjeFirebase): Promise<DatosSesionFirebase> {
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

  const usuario: UsuarioFirebase = {
    id: hallado.id,
    nombre: hallado.nombre,
    correo: hallado.correo,
    telefono: hallado.telefono,
    perfilCompleto: hallado.telefono !== null,
  };
  const tokenRenovacion = await abrirSesion(baseDatos, usuario.id, entrada.dispositivo);
  return { usuario, tokenAcceso: firmarTokenAcceso(usuario.id), tokenRenovacion };
}

// D-03 y D-17: rota la sesion. La fila anterior se revoca solo si sigue vigente: de dos
// renovaciones simultaneas, la segunda espera el bloqueo de la fila y ya no la encuentra vigente.
export async function renovar(entrada: EntradaTokenSesion): Promise<DatosRenovacion> {
  const tokenHash = hashTokenRenovacion(entrada.tokenRenovacion);
  const momento = ahora();

  const renovada = await baseDatos.$transaction(async (tx) => {
    const sesion = await tx.tokenRenovacion.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        usuarioId: true,
        dispositivo: true,
        expiraEn: true,
        revocadoEn: true,
        usuario: { select: { activo: true } },
      },
    });
    if (!sesion || sesion.revocadoEn || sesion.expiraEn <= momento || !sesion.usuario.activo) {
      return null;
    }

    const { count } = await tx.tokenRenovacion.updateMany({
      where: { id: sesion.id, revocadoEn: null, expiraEn: { gt: momento } },
      data: { revocadoEn: momento },
    });
    if (count !== 1) return null;

    const tokenRenovacion = await abrirSesion(
      tx,
      sesion.usuarioId,
      sesion.dispositivo ?? undefined,
    );
    return { usuarioId: sesion.usuarioId, tokenRenovacion };
  });

  if (!renovada) throw sesionInvalida();
  return {
    tokenAcceso: firmarTokenAcceso(renovada.usuarioId),
    tokenRenovacion: renovada.tokenRenovacion,
  };
}

// AUT-03 y D-17: revoca solo esa sesion y solo si es del usuario; si no, no hace nada.
export async function cerrarSesion(usuarioId: string, entrada: EntradaTokenSesion): Promise<void> {
  await baseDatos.tokenRenovacion.updateMany({
    where: {
      tokenHash: hashTokenRenovacion(entrada.tokenRenovacion),
      usuarioId,
      revocadoEn: null,
    },
    data: { revocadoEn: ahora() },
  });
}

// AUT-08, D-18 y D-40: perfil (perfilCompleto si hay telefono) y membresias ACTIVO de barberias activas. autenticar ya verifico que el
// usuario existe y esta activo; si se borro justo despues, responde como una sesion invalida.
// D-35, IA-07: con el contador del asesor (mismo dia y conteo que el asesor, D-34; el limite se
// lee en cada consulta, RN-29).
export async function consultarPerfil(usuarioId: string): Promise<PerfilUsuario> {
  const { inicio, renuevaEn } = diaLimite(ahora());
  const [usuario, usadasHoy] = await Promise.all([
    consultarUsuarioPerfil(usuarioId),
    contarConsultasDelDia(usuarioId, inicio, renuevaEn),
  ]);
  if (!usuario) throw sesionInvalida();

  return {
    id: usuario.id,
    nombre: usuario.nombre,
    correo: usuario.correo,
    telefono: usuario.telefono,
    perfilCompleto: usuario.telefono !== null,
    consentimientoIaEn: usuario.consentimientoIaEn?.toISOString() ?? null,
    membresias: usuario.membresias.map((membresia) => ({
      id: membresia.id,
      rol: membresia.rol,
      barberoId: membresia.rol === 'BARBERO' ? (membresia.perfilBarbero?.id ?? null) : null,
      barberia: { id: membresia.barberia.id, nombre: membresia.barberia.nombre },
    })),
    consultasIaRestantes: Math.max(0, configuracion.IA_LIMITE_DIARIO - usadasHoy),
    renuevaEn: renuevaEn.toISOString(),
  };
}

function consultarUsuarioPerfil(usuarioId: string) {
  return baseDatos.usuario.findUnique({
    where: { id: usuarioId },
    select: {
      ...seleccionUsuario,
      consentimientoIaEn: true,
      membresias: {
        where: { estado: 'ACTIVO', barberia: { activo: true } },
        orderBy: [{ barberia: { nombre: 'asc' } }, { id: 'asc' }],
        select: {
          id: true,
          rol: true,
          perfilBarbero: { select: { id: true } },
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

// AUT-06, D-05: exige la actual; no revoca las demas sesiones. Los fallos (401) los cuenta
// limitarCambioClave por usuario (D-16).
export async function cambiarClave(usuarioId: string, entrada: EntradaCambioClave): Promise<void> {
  const usuario = await baseDatos.usuario.findUnique({
    where: { id: usuarioId },
    select: { claveHash: true, activo: true },
  });
  if (!usuario || !usuario.activo) throw sesionInvalida();
  // D-40: sin clave propia se compara contra el hash de relleno y responde como clave incorrecta.
  if (!(await bcrypt.compare(entrada.claveActual, usuario.claveHash ?? HASH_RELLENO))) {
    throw claveActualIncorrecta();
  }

  const claveHash = await bcrypt.hash(entrada.claveNueva, COSTO_BCRYPT);
  try {
    await baseDatos.usuario.update({
      where: { id: usuarioId, activo: true },
      data: { claveHash },
      select: { id: true },
    });
  } catch (error) {
    if (esNoEncontrado(error)) throw sesionInvalida();
    throw error;
  }
}

// D-01: 6 digitos con un generador criptografico.
function generarCodigo(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

// No se espera al proveedor: su demora no debe revelar si el correo existe. Un fallo solo va al
// log, sin el codigo ni el correo.
function enviarCodigoSinEsperar(correo: string, codigo: string): void {
  const registrarFallo = (error: unknown) => {
    registro.error(
      { tipo: error instanceof Error ? error.name : typeof error },
      'No se pudo enviar el código de recuperación',
    );
  };
  try {
    envioCorreo().enviarCodigoRecuperacion(correo, codigo).catch(registrarFallo);
  } catch (error) {
    registrarFallo(error);
  }
}

// AUT-07 y D-01: siempre la misma respuesta. Solo con una cuenta activa invalida los codigos
// vigentes y crea uno nuevo; si no, calcula igual el hash para que el tiempo no la delate.
export async function recuperarClave(entrada: EntradaRecuperarClave): Promise<DatosRecuperarClave> {
  const usuario = await baseDatos.usuario.findUnique({
    where: { correo: entrada.correo },
    select: { id: true, activo: true },
  });
  const codigo = generarCodigo();
  const codigoHash = await bcrypt.hash(codigo, COSTO_BCRYPT);

  if (usuario?.activo) {
    const momento = ahora();
    await baseDatos.$transaction(async (tx) => {
      // Dos pedidos simultaneos del mismo usuario se ordenan: solo queda un codigo vigente.
      await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${usuario.id}::uuid FOR UPDATE`;
      await tx.codigoRecuperacion.updateMany({
        where: { usuarioId: usuario.id, usadoEn: null },
        data: { usadoEn: momento },
      });
      await tx.codigoRecuperacion.create({
        data: {
          usuarioId: usuario.id,
          codigoHash,
          expiraEn: new Date(momento.getTime() + CODIGO_VIGENCIA_MINUTOS * MINUTO_MS),
        },
      });
    });
    enviarCodigoSinEsperar(entrada.correo, codigo);
  }

  return { mensaje: MENSAJE_RECUPERACION };
}

// AUT-07 y D-01: evalua el ultimo codigo sin usar. Un codigo erroneo suma un intento (atomico, sin
// pasar de 5). Con el correcto, en una transaccion lo marca usado solo si sigue disponible (de dos
// restablecimientos simultaneos gana uno), cambia la clave y revoca todas las sesiones. No abre sesion.
export async function restablecerClave(entrada: EntradaRestablecerClave): Promise<void> {
  const usuario = await baseDatos.usuario.findUnique({
    where: { correo: entrada.correo },
    select: { id: true, activo: true },
  });
  const codigo = usuario
    ? await baseDatos.codigoRecuperacion.findFirst({
        where: { usuarioId: usuario.id, usadoEn: null },
        orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }],
        select: { id: true, codigoHash: true, expiraEn: true, intentos: true },
      })
    : null;

  // Sin cuenta o sin codigo se compara contra el hash de relleno: el tiempo no lo delata.
  const coincide = await bcrypt.compare(entrada.codigo, codigo?.codigoHash ?? HASH_RELLENO);
  if (!usuario || !codigo) throw codigoInvalido();

  const disponible = {
    id: codigo.id,
    usadoEn: null,
    intentos: { lt: CODIGO_INTENTOS_MAXIMOS },
  };

  if (!coincide) {
    await baseDatos.codigoRecuperacion.updateMany({
      where: disponible,
      data: { intentos: { increment: 1 } },
    });
    throw codigoInvalido();
  }

  const momento = ahora();
  if (!usuario.activo || codigo.expiraEn <= momento || codigo.intentos >= CODIGO_INTENTOS_MAXIMOS) {
    throw codigoInvalido();
  }

  const claveHash = await bcrypt.hash(entrada.claveNueva, COSTO_BCRYPT);
  await baseDatos.$transaction(async (tx) => {
    const usado = await tx.codigoRecuperacion.updateMany({
      where: { ...disponible, expiraEn: { gt: momento } },
      data: { usadoEn: momento },
    });
    if (usado.count !== 1) throw codigoInvalido();

    const cambiado = await tx.usuario.updateMany({
      where: { id: usuario.id, activo: true },
      data: { claveHash },
    });
    if (cambiado.count !== 1) throw codigoInvalido();

    await tx.tokenRenovacion.updateMany({
      where: { usuarioId: usuario.id, revocadoEn: null },
      data: { revocadoEn: momento },
    });
  });
}
