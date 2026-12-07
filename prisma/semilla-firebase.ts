// Sincronización de cuentas demo (@barberly.test) en Firebase Authentication (D-40):
//   npm run semilla:firebase              -> crea o actualiza solo @barberly.test con CLAVE_PRUEBA y emailVerified=true
//   npm run semilla:firebase -- --borrar  -> elimina de Firebase solo @barberly.test (pide escribir BORRAR, salvo --si)
//
// Solo hace falta correrlo UNA vez: si después vuelves a ejecutar `npm run semilla:demo`, las
// cuentas siguen en Firebase con el mismo uid y el primer inicio de sesión las vuelve a enlazar
// por correo verificado (ver src/modulos/autenticacion/servicio.ts). Solo repítelo si usaste
// --borrar o si cambia CLAVE_PRUEBA.
import { existsSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

import { baseDatos } from '../src/compartido/base-datos';
import { configuracion } from '../src/compartido/configuracion';
import { CLAVE_PRUEBA } from '../src/pruebas/fabricas';
import { verificarEntornoDemo } from './semilla-demo';

export const DOMINIO_DEMO = '@barberly.test';
const NOMBRE_APP_SEMILLA = 'barberly-semilla-firebase';
const TAMANO_LOTE_DEFECTO = 5;
const PAUSA_LOTE_MS_DEFECTO = 200;
const ESPERA_REINTENTO_MS_DEFECTO = 1500;

export function esCorreoDemo(correo: string | undefined | null): boolean {
  return typeof correo === 'string' && correo.trim().toLowerCase().endsWith(DOMINIO_DEMO);
}

export interface UsuarioFirebaseMinimo {
  uid: string;
  email?: string;
}

export interface ClienteFirebaseAdmin {
  getUserByEmail(email: string): Promise<UsuarioFirebaseMinimo>;
  createUser(datos: {
    email: string;
    password: string;
    emailVerified: boolean;
    displayName?: string;
  }): Promise<UsuarioFirebaseMinimo>;
  updateUser(
    uid: string,
    datos: {
      password: string;
      emailVerified: boolean;
      displayName?: string;
    },
  ): Promise<UsuarioFirebaseMinimo>;
  listUsers(
    maxResults?: number,
    pageToken?: string,
  ): Promise<{ users: UsuarioFirebaseMinimo[]; pageToken?: string }>;
  deleteUser(uid: string): Promise<void>;
}

export interface ParametrosGuardiaFirebase {
  nodeEnv?: string;
  databaseUrl?: string;
  firebaseProyectoId?: string;
  rutaCredenciales?: string;
  carpetaBarberly?: string;
}

function estaDentroDe(archivo: string, carpeta: string): boolean {
  const rel = relative(carpeta, archivo);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !rel.startsWith('/'));
}

function estaDentroDeRepoGit(rutaArchivo: string): boolean {
  let actual = dirname(rutaArchivo);
  while (true) {
    if (existsSync(join(actual, '.git'))) return true;
    const padre = dirname(actual);
    if (padre === actual) return false;
    actual = padre;
  }
}

function detectarCarpetaBarberly(cwd = process.cwd()): string {
  const resuelto = resolve(cwd);
  // Si se corre desde Barberly/api, subimos a Barberly/.
  if (basename(resuelto) === 'api' && existsSync(join(dirname(resuelto), 'AGENTS.md'))) {
    return dirname(resuelto);
  }
  return resuelto;
}

export function verificarEntornoFirebase(parametros: ParametrosGuardiaFirebase = {}): {
  proyectoId: string;
  rutaCredenciales: string;
} {
  const nodeEnv = parametros.nodeEnv ?? configuracion.NODE_ENV;
  const databaseUrl = parametros.databaseUrl ?? configuracion.DATABASE_URL;
  verificarEntornoDemo(nodeEnv, databaseUrl);

  const proyectoId = (
    parametros.firebaseProyectoId ??
    configuracion.FIREBASE_PROYECTO_ID ??
    ''
  ).trim();
  if (!proyectoId) {
    throw new Error('Falta FIREBASE_PROYECTO_ID para sincronizar cuentas en Firebase');
  }

  const cruda = (
    parametros.rutaCredenciales ??
    process.env.GOOGLE_APPLICATION_CREDENTIALS ??
    ''
  ).trim();
  if (!cruda) {
    throw new Error(
      'Falta GOOGLE_APPLICATION_CREDENTIALS apuntando al archivo JSON de cuenta de servicio (fuera de Barberly/)',
    );
  }

  const rutaAbsoluta = resolve(cruda);
  let rutaReal: string;
  try {
    rutaReal = realpathSync(rutaAbsoluta);
  } catch {
    throw new Error('GOOGLE_APPLICATION_CREDENTIALS apunta a un archivo que no existe');
  }

  if (!statSync(rutaReal).isFile()) {
    throw new Error('GOOGLE_APPLICATION_CREDENTIALS debe apuntar a un archivo regular');
  }

  const carpetaBarberly = resolve(parametros.carpetaBarberly ?? detectarCarpetaBarberly());
  if (estaDentroDe(rutaAbsoluta, carpetaBarberly) || estaDentroDe(rutaReal, carpetaBarberly)) {
    throw new Error(
      'GOOGLE_APPLICATION_CREDENTIALS no puede estar dentro de la carpeta Barberly/; muévelo fuera del proyecto',
    );
  }

  if (estaDentroDeRepoGit(rutaAbsoluta) || estaDentroDeRepoGit(rutaReal)) {
    throw new Error(
      'GOOGLE_APPLICATION_CREDENTIALS no puede estar dentro de un repositorio git; muévelo fuera de cualquier repo',
    );
  }

  return { proyectoId, rutaCredenciales: rutaReal };
}

function codigoErrorFirebase(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
  ) {
    return error.code;
  }
  return 'desconocido';
}

function esErrorCuota(error: unknown): boolean {
  const codigo = codigoErrorFirebase(error).toLowerCase();
  if (
    codigo === 'auth/too-many-requests' ||
    codigo === 'auth/quota-exceeded' ||
    codigo.includes('resource_exhausted') ||
    codigo.includes('too-many-requests')
  ) {
    return true;
  }
  const estado =
    typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
  return estado === 429;
}

function esperar(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolver) => {
    setTimeout(resolver, ms);
  });
}

async function conReintentoCuota<T>(operacion: () => Promise<T>, esperaMs: number): Promise<T> {
  try {
    return await operacion();
  } catch (error) {
    if (!esErrorCuota(error)) throw error;
    await esperar(esperaMs);
    return operacion();
  }
}

function crearClienteFirebaseReal(
  proyectoId: string,
  rutaCredenciales: string,
): ClienteFirebaseAdmin {
  const app =
    getApps().find((existente) => existente.name === NOMBRE_APP_SEMILLA) ??
    initializeApp(
      {
        credential: cert(rutaCredenciales),
        projectId: proyectoId,
      },
      NOMBRE_APP_SEMILLA,
    );
  const auth = getAuth(app);
  return {
    getUserByEmail: (email) => auth.getUserByEmail(email),
    createUser: (datos) => auth.createUser(datos),
    updateUser: (uid, datos) => auth.updateUser(uid, datos),
    listUsers: (maxResults, pageToken) => auth.listUsers(maxResults, pageToken),
    deleteUser: (uid) => auth.deleteUser(uid),
  };
}

async function confirmarPorConsola(cantidad: number): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const respuesta = await rl.question(
      `Se eliminarán ${cantidad} cuentas ${DOMINIO_DEMO} de Firebase Authentication. Escribe BORRAR para continuar: `,
    );
    return respuesta.trim() === 'BORRAR';
  } finally {
    rl.close();
  }
}

export interface OpcionesSemillaFirebase {
  borrar?: boolean;
  si?: boolean;
  guardia?: ParametrosGuardiaFirebase;
  clienteFirebase?: ClienteFirebaseAdmin;
  tamanoLote?: number;
  pausaLoteMs?: number;
  esperaReintentoMs?: number;
  confirmarBorrado?: (cantidad: number) => Promise<boolean>;
  silencioso?: boolean;
}

export interface ResultadoSemillaFirebase {
  modo: 'sincronizar' | 'borrar';
  creadas: number;
  actualizadas: number;
  eliminadas: number;
  omitidas: number;
  cancelado: boolean;
  errores: { correo: string; codigo: string }[];
}

export async function ejecutarSemillaFirebase(
  opciones: OpcionesSemillaFirebase = {},
): Promise<ResultadoSemillaFirebase> {
  const { proyectoId, rutaCredenciales } = verificarEntornoFirebase(opciones.guardia);
  const firebase =
    opciones.clienteFirebase ?? crearClienteFirebaseReal(proyectoId, rutaCredenciales);
  const tamanoLote = Math.max(1, opciones.tamanoLote ?? TAMANO_LOTE_DEFECTO);
  const pausaLoteMs = opciones.pausaLoteMs ?? PAUSA_LOTE_MS_DEFECTO;
  const esperaReintentoMs = opciones.esperaReintentoMs ?? ESPERA_REINTENTO_MS_DEFECTO;

  if (opciones.borrar) {
    return borrarCuentasDemo(firebase, {
      si: opciones.si ?? false,
      tamanoLote,
      pausaLoteMs,
      esperaReintentoMs,
      confirmarBorrado: opciones.confirmarBorrado ?? confirmarPorConsola,
      silencioso: opciones.silencioso ?? false,
    });
  }

  return sincronizarCuentasDemo(firebase, {
    tamanoLote,
    pausaLoteMs,
    esperaReintentoMs,
    silencioso: opciones.silencioso ?? false,
  });
}

async function sincronizarCuentasDemo(
  firebase: ClienteFirebaseAdmin,
  config: {
    tamanoLote: number;
    pausaLoteMs: number;
    esperaReintentoMs: number;
    silencioso: boolean;
  },
): Promise<ResultadoSemillaFirebase> {
  const filas = await baseDatos.usuario.findMany({
    where: { correo: { endsWith: DOMINIO_DEMO, mode: 'insensitive' } },
    select: { correo: true, nombre: true },
    orderBy: { correo: 'asc' },
  });

  let creadas = 0;
  let actualizadas = 0;
  let omitidas = 0;
  const errores: { correo: string; codigo: string }[] = [];

  for (let i = 0; i < filas.length; i += config.tamanoLote) {
    const lote = filas.slice(i, i + config.tamanoLote);
    await Promise.all(
      lote.map(async (usuario) => {
        const correo = usuario.correo.trim().toLowerCase();
        if (!esCorreoDemo(correo)) {
          omitidas += 1;
          return;
        }
        try {
          const existente = await conReintentoCuota(
            () => firebase.getUserByEmail(correo),
            config.esperaReintentoMs,
          ).catch((error: unknown) => {
            if (codigoErrorFirebase(error) === 'auth/user-not-found') return null;
            throw error;
          });

          if (existente) {
            await conReintentoCuota(
              () =>
                firebase.updateUser(existente.uid, {
                  password: CLAVE_PRUEBA,
                  emailVerified: true,
                  displayName: usuario.nombre,
                }),
              config.esperaReintentoMs,
            );
            actualizadas += 1;
          } else {
            await conReintentoCuota(
              () =>
                firebase.createUser({
                  email: correo,
                  password: CLAVE_PRUEBA,
                  emailVerified: true,
                  displayName: usuario.nombre,
                }),
              config.esperaReintentoMs,
            );
            creadas += 1;
          }
        } catch (error) {
          omitidas += 1;
          errores.push({ correo, codigo: codigoErrorFirebase(error) });
        }
      }),
    );

    if (i + config.tamanoLote < filas.length) {
      await esperar(config.pausaLoteMs);
    }
  }

  const resultado: ResultadoSemillaFirebase = {
    modo: 'sincronizar',
    creadas,
    actualizadas,
    eliminadas: 0,
    omitidas,
    cancelado: false,
    errores,
  };

  if (!config.silencioso) {
    console.log('\n=== Sincronización de cuentas demo en Firebase lista ===');
    console.log(
      `  Creadas: ${creadas} · Actualizadas: ${actualizadas} · Omitidas: ${omitidas} (solo ${DOMINIO_DEMO})`,
    );
    if (errores.length > 0) {
      console.log('  Errores puntuales:');
      for (const err of errores) {
        console.log(`    - ${err.correo}: ${err.codigo}`);
      }
    }
    console.log(
      '\nNota: solo hace falta ejecutar `npm run semilla:firebase` UNA vez. Si vuelves a correr\n' +
        '`npm run semilla:demo`, las cuentas siguen en Firebase con el mismo uid y el primer\n' +
        'inicio de sesión las enlaza automáticamente por correo. Solo repítelo si usaste --borrar\n' +
        'o si cambia CLAVE_PRUEBA.',
    );
  }

  return resultado;
}

async function borrarCuentasDemo(
  firebase: ClienteFirebaseAdmin,
  config: {
    si: boolean;
    tamanoLote: number;
    pausaLoteMs: number;
    esperaReintentoMs: number;
    confirmarBorrado: (cantidad: number) => Promise<boolean>;
    silencioso: boolean;
  },
): Promise<ResultadoSemillaFirebase> {
  const aEliminar: { uid: string; email: string }[] = [];
  let pageToken: string | undefined;

  do {
    const pagina = await conReintentoCuota(
      () => firebase.listUsers(1000, pageToken),
      config.esperaReintentoMs,
    );
    for (const usuario of pagina.users) {
      if (usuario.email && esCorreoDemo(usuario.email)) {
        aEliminar.push({ uid: usuario.uid, email: usuario.email.trim().toLowerCase() });
      }
    }
    pageToken = pagina.pageToken;
  } while (pageToken);

  if (aEliminar.length === 0) {
    if (!config.silencioso) {
      console.log(`\nNo hay cuentas ${DOMINIO_DEMO} en Firebase para eliminar.`);
    }
    return {
      modo: 'borrar',
      creadas: 0,
      actualizadas: 0,
      eliminadas: 0,
      omitidas: 0,
      cancelado: false,
      errores: [],
    };
  }

  if (!config.silencioso) {
    console.log(
      `\nSe encontraron ${aEliminar.length} cuentas ${DOMINIO_DEMO} en Firebase Authentication.`,
    );
  }

  if (!config.si) {
    const confirmado = await config.confirmarBorrado(aEliminar.length);
    if (!confirmado) {
      if (!config.silencioso) {
        console.log('Operación cancelada. No se eliminó ninguna cuenta.');
      }
      return {
        modo: 'borrar',
        creadas: 0,
        actualizadas: 0,
        eliminadas: 0,
        omitidas: aEliminar.length,
        cancelado: true,
        errores: [],
      };
    }
  }

  let eliminadas = 0;
  let omitidas = 0;
  const errores: { correo: string; codigo: string }[] = [];

  for (let i = 0; i < aEliminar.length; i += config.tamanoLote) {
    const lote = aEliminar.slice(i, i + config.tamanoLote);
    await Promise.all(
      lote.map(async (cuenta) => {
        if (!esCorreoDemo(cuenta.email)) {
          omitidas += 1;
          return;
        }
        try {
          await conReintentoCuota(() => firebase.deleteUser(cuenta.uid), config.esperaReintentoMs);
          eliminadas += 1;
        } catch (error) {
          omitidas += 1;
          errores.push({ correo: cuenta.email, codigo: codigoErrorFirebase(error) });
        }
      }),
    );
    if (i + config.tamanoLote < aEliminar.length) {
      await esperar(config.pausaLoteMs);
    }
  }

  if (!config.silencioso) {
    console.log(
      `\nEliminación finalizada: ${eliminadas} eliminadas · ${omitidas} omitidas (solo ${DOMINIO_DEMO}).`,
    );
    if (errores.length > 0) {
      console.log('  Errores puntuales:');
      for (const err of errores) {
        console.log(`    - ${err.correo}: ${err.codigo}`);
      }
    }
  }

  return {
    modo: 'borrar',
    creadas: 0,
    actualizadas: 0,
    eliminadas,
    omitidas,
    cancelado: false,
    errores,
  };
}

const ejecutadoDirecto =
  process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (ejecutadoDirecto) {
  const args = new Set(process.argv.slice(2));
  ejecutarSemillaFirebase({
    borrar: args.has('--borrar'),
    si: args.has('--si'),
  })
    .catch((error: unknown) => {
      const mensaje = error instanceof Error ? error.message : 'Error inesperado';
      console.error('Error en semilla:firebase:', mensaje);
      process.exitCode = 1;
    })
    .finally(() => baseDatos.$disconnect());
}
