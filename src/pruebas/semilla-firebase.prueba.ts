// Pruebas de semilla-firebase.ts con firebase-admin simulado (fix/cuentas-demo-firebase):
// guardias de entorno y ruta de credenciales fuera de Barberly/ y de cualquier repo git,
// sincronización exclusiva de @barberly.test (crear/actualizar sin escribir firebaseUid),
// reintento ante cuota y --borrar con confirmación (y --si) solo sobre @barberly.test.
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ejecutarSemillaFirebase,
  verificarEntornoFirebase,
  type ClienteFirebaseAdmin,
} from '../../prisma/semilla-firebase';
import { baseDatos } from '../compartido/base-datos';
import { CLAVE_PRUEBA, crearUsuarioDePrueba, limpiarBase } from './fabricas';

interface CuentaFalsaFirebase {
  uid: string;
  email?: string;
  password?: string;
  emailVerified?: boolean;
  displayName?: string;
}

function crearFirebaseFalso(
  iniciales: CuentaFalsaFirebase[] = [],
  opciones: { fallarCuotaUnaVezEn?: string; tamanoPagina?: number } = {},
) {
  const cuentas = new Map<string, CuentaFalsaFirebase>();
  for (const cuenta of iniciales) {
    cuentas.set(cuenta.uid, { ...cuenta });
  }
  let secuencia = iniciales.length + 1;
  let cuotaFallada = false;

  const creaciones: {
    email: string;
    password: string;
    emailVerified: boolean;
    displayName?: string;
  }[] = [];
  const actualizaciones: {
    uid: string;
    password: string;
    emailVerified: boolean;
    displayName?: string;
  }[] = [];
  const eliminaciones: string[] = [];
  const consultados: string[] = [];

  const cliente: ClienteFirebaseAdmin = {
    async getUserByEmail(email) {
      consultados.push(email);
      const encontrado = [...cuentas.values()].find(
        (c) => c.email?.toLowerCase() === email.toLowerCase(),
      );
      if (!encontrado) {
        throw Object.assign(new Error('No existe'), { code: 'auth/user-not-found' });
      }
      return { uid: encontrado.uid, email: encontrado.email };
    },
    async createUser(datos) {
      if (opciones.fallarCuotaUnaVezEn === datos.email && !cuotaFallada) {
        cuotaFallada = true;
        throw Object.assign(new Error('Demasiadas solicitudes'), {
          code: 'auth/too-many-requests',
        });
      }
      const uid = `uid-demo-${secuencia++}`;
      cuentas.set(uid, { uid, ...datos });
      creaciones.push(datos);
      return { uid, email: datos.email };
    },
    async updateUser(uid, datos) {
      const actual = cuentas.get(uid);
      if (!actual) throw Object.assign(new Error('No existe'), { code: 'auth/user-not-found' });
      cuentas.set(uid, { ...actual, ...datos });
      actualizaciones.push({ uid, ...datos });
      return { uid, email: actual.email };
    },
    async listUsers(maxResults = 1000, pageToken) {
      const todos = [...cuentas.values()];
      const limite = Math.min(maxResults, opciones.tamanoPagina ?? maxResults);
      const inicio = pageToken ? Number(pageToken) : 0;
      const corte = todos.slice(inicio, inicio + limite);
      const siguiente = inicio + limite < todos.length ? String(inicio + limite) : undefined;
      return {
        users: corte.map((u) => ({ uid: u.uid, email: u.email })),
        pageToken: siguiente,
      };
    },
    async deleteUser(uid) {
      eliminaciones.push(uid);
      cuentas.delete(uid);
    },
  };

  return { cliente, cuentas, creaciones, actualizaciones, eliminaciones, consultados };
}

describe('semilla:firebase (fix/cuentas-demo-firebase)', () => {
  let carpetaTemp: string;
  let archivoCredencialesSeguro: string;

  beforeEach(async () => {
    await limpiarBase();
    carpetaTemp = await mkdtemp(join(tmpdir(), 'barberly-sa-prueba-'));
    archivoCredencialesSeguro = join(carpetaTemp, 'firebase-sa.json');
    await writeFile(archivoCredencialesSeguro, '{"type":"service_account"}');
  });

  afterEach(async () => {
    await rm(carpetaTemp, { recursive: true, force: true });
  });

  it('guardias: rechaza producción, BD remota, sin proyecto, credenciales faltantes o dentro de Barberly/ o un repo git', async () => {
    const baseValida = {
      nodeEnv: 'development',
      databaseUrl: 'postgresql://user:pass@localhost:5432/barberly',
      firebaseProyectoId: 'barberly-f9a2b',
      rutaCredenciales: archivoCredencialesSeguro,
      carpetaBarberly: join(carpetaTemp, 'Barberly-falso'),
    };

    expect(() => verificarEntornoFirebase(baseValida)).not.toThrow();

    expect(() => verificarEntornoFirebase({ ...baseValida, nodeEnv: 'production' })).toThrow(
      /producción/i,
    );

    expect(() =>
      verificarEntornoFirebase({
        ...baseValida,
        databaseUrl: 'postgresql://user:pass@db.remota.com:5432/barberly',
      }),
    ).toThrow(/localhost|127\.0\.0\.1/);

    expect(() => verificarEntornoFirebase({ ...baseValida, firebaseProyectoId: '' })).toThrow(
      /FIREBASE_PROYECTO_ID/,
    );

    expect(() => verificarEntornoFirebase({ ...baseValida, rutaCredenciales: '' })).toThrow(
      /GOOGLE_APPLICATION_CREDENTIALS/,
    );

    expect(() =>
      verificarEntornoFirebase({
        ...baseValida,
        rutaCredenciales: join(carpetaTemp, 'no-existe.json'),
      }),
    ).toThrow(/no existe/i);

    // Archivo dentro de Barberly/ (directo y por symlink)
    const carpetaBarberlyFalsa = join(carpetaTemp, 'Barberly-falso');
    await mkdir(join(carpetaBarberlyFalsa, 'api'), { recursive: true });
    const archivoDentroBarberly = join(carpetaBarberlyFalsa, 'api', 'sa.json');
    await writeFile(archivoDentroBarberly, '{}');

    expect(() =>
      verificarEntornoFirebase({ ...baseValida, rutaCredenciales: archivoDentroBarberly }),
    ).toThrow(/Barberly/);

    const enlaceHaciaBarberly = join(carpetaTemp, 'symlink-sa.json');
    await symlink(archivoDentroBarberly, enlaceHaciaBarberly);
    expect(() =>
      verificarEntornoFirebase({ ...baseValida, rutaCredenciales: enlaceHaciaBarberly }),
    ).toThrow(/Barberly/);

    // Archivo fuera de Barberly/ pero dentro de otro repositorio git
    const otroRepo = join(carpetaTemp, 'otro-repo');
    await mkdir(join(otroRepo, '.git'), { recursive: true });
    const archivoEnOtroRepo = join(otroRepo, 'sa.json');
    await writeFile(archivoEnOtroRepo, '{}');

    expect(() =>
      verificarEntornoFirebase({ ...baseValida, rutaCredenciales: archivoEnOtroRepo }),
    ).toThrow(/repositorio git/i);
  });

  it('solo procesa @barberly.test: crea nuevas, actualiza existentes, reintenta ante cuota y nunca escribe firebaseUid', async () => {
    const demoExistente = await crearUsuarioDePrueba({
      nombre: 'Propietario Uno',
      correo: 'propietario1@barberly.test',
    });
    const demoNuevo = await crearUsuarioDePrueba({
      nombre: 'Barbero Uno',
      correo: 'barbero1@barberly.test',
    });
    await crearUsuarioDePrueba({
      nombre: 'Cliente Real',
      correo: 'cliente.real@gmail.com',
      conClave: false,
    });
    await crearUsuarioDePrueba({
      nombre: 'Otro Dominio',
      correo: 'persona@barberly.ec',
      conClave: false,
    });

    const falso = crearFirebaseFalso(
      [{ uid: 'uid-existente', email: 'propietario1@barberly.test', emailVerified: false }],
      { fallarCuotaUnaVezEn: 'barbero1@barberly.test' },
    );

    const resultado = await ejecutarSemillaFirebase({
      guardia: {
        nodeEnv: 'test',
        databaseUrl: 'postgresql://user:pass@localhost:5432/barberly_prueba',
        firebaseProyectoId: 'barberly-f9a2b',
        rutaCredenciales: archivoCredencialesSeguro,
        carpetaBarberly: join(carpetaTemp, 'Barberly-falso'),
      },
      clienteFirebase: falso.cliente,
      tamanoLote: 2,
      pausaLoteMs: 0,
      esperaReintentoMs: 0,
      silencioso: true,
    });

    expect(resultado.modo).toBe('sincronizar');
    expect(resultado.creadas).toBe(1);
    expect(resultado.actualizadas).toBe(1);
    expect(resultado.omitidas).toBe(0);
    expect(resultado.errores).toEqual([]);

    // Nunca consultó ni creó los correos de otros dominios
    expect(falso.consultados.sort()).toEqual([
      'barbero1@barberly.test',
      'propietario1@barberly.test',
    ]);
    expect(falso.creaciones).toEqual([
      {
        email: 'barbero1@barberly.test',
        password: CLAVE_PRUEBA,
        emailVerified: true,
        displayName: 'Barbero Uno',
      },
    ]);
    expect(falso.actualizaciones).toEqual([
      {
        uid: 'uid-existente',
        password: CLAVE_PRUEBA,
        emailVerified: true,
        displayName: 'Propietario Uno',
      },
    ]);

    // No escribió firebaseUid en la base de datos
    const usuariosEnBd = await baseDatos.usuario.findMany({
      where: { id: { in: [demoExistente.id, demoNuevo.id] } },
    });
    expect(usuariosEnBd.every((u) => u.firebaseUid === null)).toBe(true);
  });

  it('--borrar muestra conteo, pide confirmación (cancelable) y solo borra @barberly.test (también con --si)', async () => {
    const cuentasIniciales: CuentaFalsaFirebase[] = [
      { uid: 'uid-1', email: 'propietario1@barberly.test' },
      { uid: 'uid-2', email: 'real@gmail.com' },
      { uid: 'uid-3', email: 'cliente1@barberly.test' },
      { uid: 'uid-4', email: 'admin@barberly.ec' },
      { uid: 'uid-5' }, // sin email
      { uid: 'uid-6', email: 'barbero1@barberly.test' },
    ];

    const guardia = {
      nodeEnv: 'test',
      databaseUrl: 'postgresql://user:pass@localhost:5432/barberly_prueba',
      firebaseProyectoId: 'barberly-f9a2b',
      rutaCredenciales: archivoCredencialesSeguro,
      carpetaBarberly: join(carpetaTemp, 'Barberly-falso'),
    };

    // 1. Si el usuario no confirma, cancela sin borrar nada
    const falsoCancel = crearFirebaseFalso(cuentasIniciales, { tamanoPagina: 2 });
    const confirmarNo = vi.fn(async () => false);
    const resCancel = await ejecutarSemillaFirebase({
      borrar: true,
      guardia,
      clienteFirebase: falsoCancel.cliente,
      confirmarBorrado: confirmarNo,
      pausaLoteMs: 0,
      esperaReintentoMs: 0,
      silencioso: true,
    });
    expect(confirmarNo).toHaveBeenCalledWith(3);
    expect(resCancel.cancelado).toBe(true);
    expect(resCancel.eliminadas).toBe(0);
    expect(falsoCancel.eliminaciones).toEqual([]);
    expect(falsoCancel.cuentas.size).toBe(6);

    // 2. Si el usuario confirma, elimina solo las 3 de @barberly.test
    const falsoConfirmado = crearFirebaseFalso(cuentasIniciales, { tamanoPagina: 2 });
    const confirmarSi = vi.fn(async () => true);
    const resConfirmado = await ejecutarSemillaFirebase({
      borrar: true,
      guardia,
      clienteFirebase: falsoConfirmado.cliente,
      confirmarBorrado: confirmarSi,
      tamanoLote: 2,
      pausaLoteMs: 0,
      esperaReintentoMs: 0,
      silencioso: true,
    });
    expect(confirmarSi).toHaveBeenCalledWith(3);
    expect(resConfirmado.cancelado).toBe(false);
    expect(resConfirmado.eliminadas).toBe(3);
    expect(resConfirmado.omitidas).toBe(0);
    expect(falsoConfirmado.eliminaciones.sort()).toEqual(['uid-1', 'uid-3', 'uid-6']);
    expect([...falsoConfirmado.cuentas.keys()].sort()).toEqual(['uid-2', 'uid-4', 'uid-5']);

    // 3. Con --si omite la confirmación y elimina solo @barberly.test
    const falsoSi = crearFirebaseFalso(cuentasIniciales, { tamanoPagina: 2 });
    const confirmarNoLlamada = vi.fn(async () => false);
    const resSi = await ejecutarSemillaFirebase({
      borrar: true,
      si: true,
      guardia,
      clienteFirebase: falsoSi.cliente,
      confirmarBorrado: confirmarNoLlamada,
      tamanoLote: 2,
      pausaLoteMs: 0,
      esperaReintentoMs: 0,
      silencioso: true,
    });
    expect(confirmarNoLlamada).not.toHaveBeenCalled();
    expect(resSi.eliminadas).toBe(3);
    expect([...falsoSi.cuentas.keys()].sort()).toEqual(['uid-2', 'uid-4', 'uid-5']);
  });
});
