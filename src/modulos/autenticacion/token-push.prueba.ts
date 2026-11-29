// Token push del dispositivo: PUT y DELETE /api/v1/usuarios/yo/token-push (T2.14, NOT-03, D-30).
// Especificacion: docs/especificaciones/notificaciones.md (Registro, Criterios NOT-03) y docs/errores.md.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearDispositivoPushDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/usuarios/yo/token-push';
const CLIENTE = IDS_PRUEBA.cliente;
const ANA = idPrueba(107);
const BARBERO_OTRA = IDS_PRUEBA.barberoOtra; // Barberia Norte

const TOKEN = 'ExponentPushToken[abc]';
const TOKEN_EXPO = 'ExpoPushToken[xyz-123]';
const TOKEN_ANA = 'ExponentPushToken[ana]';

const MINUTO = 60_000;
const AHORA = new Date('2026-12-01T10:00:00-05:00');
const despues = (minutos: number) => new Date(AHORA.getTime() + minutos * MINUTO);

// Cada prueba sale de una IP distinta para no llegar al limite global de solicitudes de app.ts.
let numeroPrueba = 0;
let ip = '10.4.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

function registrar(cuerpo: unknown, usuarioId: string | null = CLIENTE) {
  const solicitud = request(app).put(RUTA).set('X-Forwarded-For', ip);
  if (usuarioId) solicitud.set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return solicitud.send(cuerpo as object);
}
function borrar(cuerpo: unknown, usuarioId: string | null = CLIENTE) {
  const solicitud = request(app).delete(RUTA).set('X-Forwarded-For', ip);
  if (usuarioId) solicitud.set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return solicitud.send(cuerpo as object);
}
function esperar204(respuesta: request.Response) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);
  expect(respuesta.text).toBe('');
}
// Exige 204 primero: mientras la ruta no exista, el fallo muestra el 404.
async function registrarBien(cuerpo: unknown, usuarioId: string = CLIENTE) {
  esperar204(await registrar(cuerpo, usuarioId));
}
// Control para los casos sin cambios: un registro valido del cliente prueba que la ruta existe.
async function control() {
  await registrarBien({ token: 'ExponentPushToken[control]', plataforma: 'IOS' });
}

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}
function esperarInvalido(respuesta: request.Response) {
  esperarError(respuesta, 422, 'DATOS_INVALIDOS');
  expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
}

const dispositivosDe = (usuarioId: string) =>
  baseDatos.dispositivoPush.findMany({ where: { usuarioId }, orderBy: { ultimoUsoEn: 'asc' } });
const dispositivo = (token: string) => baseDatos.dispositivoPush.findUnique({ where: { token } });

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.4.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  // Dos barberias con sus propietarios y barberos, mas el cliente y Ana.
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
});

describe('NOT-03: PUT /usuarios/yo/token-push registra el dispositivo', () => {
  it('NOT-03: responde 204 sin cuerpo y crea un DispositivoPush activo del usuario con ultimoUsoEn ahora', async () => {
    await registrarBien({ token: TOKEN, plataforma: 'ANDROID' });

    expect(await dispositivosDe(CLIENTE)).toEqual([
      expect.objectContaining({
        usuarioId: CLIENTE,
        token: TOKEN,
        plataforma: 'ANDROID',
        activo: true,
        ultimoUsoEn: AHORA,
      }),
    ]);
  });

  it('NOT-03, D-30: repetirlo no crea otra fila; renueva ultimoUsoEn', async () => {
    await registrarBien({ token: TOKEN, plataforma: 'ANDROID' });
    fijarAhora(despues(30));
    await registrarBien({ token: TOKEN, plataforma: 'ANDROID' });

    const filas = await baseDatos.dispositivoPush.findMany({ where: { token: TOKEN } });
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ usuarioId: CLIENTE, activo: true, ultimoUsoEn: despues(30) });
  });

  it('NOT-03: acepta el formato ExpoPushToken[...] y la plataforma IOS', async () => {
    await registrarBien({ token: TOKEN_EXPO, plataforma: 'IOS' });

    expect(await dispositivo(TOKEN_EXPO)).toMatchObject({ usuarioId: CLIENTE, plataforma: 'IOS' });
  });

  it('NOT-03, D-30: un token inactivo (p. ej. DeviceNotRegistered) vuelve a quedar activo al registrarse', async () => {
    await crearDispositivoPushDePrueba({
      usuarioId: CLIENTE,
      token: TOKEN,
      activo: false,
      ultimoUsoEn: despues(-600),
    });

    await registrarBien({ token: TOKEN, plataforma: 'ANDROID' });

    expect(await dispositivo(TOKEN)).toMatchObject({ activo: true, ultimoUsoEn: AHORA });
    expect(await baseDatos.dispositivoPush.count({ where: { token: TOKEN } })).toBe(1);
  });

  it('NOT-03, D-30: si B registra el token de A, la fila pasa a B (sin duplicar) y A se queda sin ese dispositivo', async () => {
    await crearDispositivoPushDePrueba({
      usuarioId: CLIENTE,
      token: TOKEN,
      ultimoUsoEn: despues(-60),
    });

    await registrarBien({ token: TOKEN, plataforma: 'ANDROID' }, ANA);

    const filas = await baseDatos.dispositivoPush.findMany({ where: { token: TOKEN } });
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ usuarioId: ANA, activo: true, ultimoUsoEn: AHORA });
    expect(await dispositivosDe(CLIENTE)).toHaveLength(0);
  });

  it('NOT-03, D-30: con 10 dispositivos activos, el 11.º desactiva el de ultimoUsoEn mas antiguo', async () => {
    // El mas antiguo no es el primero creado: se ordena por ultimoUsoEn, no por creadoEn.
    const usos = [-50, -90, -10, -20, -30, -40, -60, -70, -80, -5];
    for (const [indice, minutos] of usos.entries()) {
      await crearDispositivoPushDePrueba({
        usuarioId: CLIENTE,
        token: `ExponentPushToken[viejo-${indice}]`,
        ultimoUsoEn: despues(minutos),
      });
    }

    await registrarBien({ token: TOKEN, plataforma: 'ANDROID' });

    const activos = await baseDatos.dispositivoPush.findMany({
      where: { usuarioId: CLIENTE, activo: true },
    });
    expect(activos).toHaveLength(10);
    expect(activos.map((fila) => fila.token)).toContain(TOKEN);
    expect(await dispositivo('ExponentPushToken[viejo-1]')).toMatchObject({ activo: false });
  });

  it('NOT-03, D-30: renovar uno de los 10 activos no desactiva ninguno', async () => {
    for (let indice = 0; indice < 10; indice += 1) {
      await crearDispositivoPushDePrueba({
        usuarioId: CLIENTE,
        token: `ExponentPushToken[d-${indice}]`,
        ultimoUsoEn: despues(-10 - indice),
      });
    }

    await registrarBien({ token: 'ExponentPushToken[d-9]', plataforma: 'ANDROID' });

    expect(
      await baseDatos.dispositivoPush.count({ where: { usuarioId: CLIENTE, activo: true } }),
    ).toBe(10);
  });

  it('aislamiento, D-30: el limite de 10 cuenta por usuario; los dispositivos de otro usuario no cambian', async () => {
    for (let indice = 0; indice < 10; indice += 1) {
      await crearDispositivoPushDePrueba({
        usuarioId: BARBERO_OTRA,
        token: `ExponentPushToken[norte-${indice}]`,
        ultimoUsoEn: despues(-10 - indice),
      });
    }

    await registrarBien({ token: TOKEN, plataforma: 'ANDROID' });

    expect(
      await baseDatos.dispositivoPush.count({ where: { usuarioId: BARBERO_OTRA, activo: true } }),
    ).toBe(10);
    expect(await dispositivosDe(CLIENTE)).toHaveLength(1);
  });

  it.each([
    ['un token sin formato Expo', { token: 'abc', plataforma: 'ANDROID' }],
    ['ExponentPushToken sin corchetes', { token: 'ExponentPushToken', plataforma: 'ANDROID' }],
    ['ExponentPushToken[] vacio', { token: 'ExponentPushToken[]', plataforma: 'ANDROID' }],
    [
      'un token de mas de 200 caracteres',
      { token: `ExponentPushToken[${'a'.repeat(190)}]`, plataforma: 'ANDROID' },
    ],
    ['un token que no es texto', { token: 123, plataforma: 'ANDROID' }],
    ['sin token', { plataforma: 'ANDROID' }],
    ['plataforma WEB', { token: TOKEN, plataforma: 'WEB' }],
    ['plataforma en minusculas', { token: TOKEN, plataforma: 'android' }],
    ['sin plataforma', { token: TOKEN }],
    ['un campo extra', { token: TOKEN, plataforma: 'ANDROID', usuarioId: ANA }],
  ])(
    'NOT-03: entrada invalida (%s) responde 422 DATOS_INVALIDOS y no guarda nada',
    async (_caso, cuerpo) => {
      esperarInvalido(await registrar(cuerpo));

      expect(await baseDatos.dispositivoPush.count()).toBe(0);
    },
  );

  it('NOT-03: con un token de 200 caracteres exactos lo registra', async () => {
    const largo = `ExponentPushToken[${'a'.repeat(200 - 'ExponentPushToken[]'.length)}]`;
    expect(largo).toHaveLength(200);

    await registrarBien({ token: largo, plataforma: 'ANDROID' });

    expect(await dispositivo(largo)).toMatchObject({ usuarioId: CLIENTE });
  });

  it('NOT-03: sin sesion responde 401 AUTENTICACION_REQUERIDA y no guarda nada', async () => {
    esperarError(
      await registrar({ token: TOKEN, plataforma: 'ANDROID' }, null),
      401,
      'AUTENTICACION_REQUERIDA',
    );

    expect(await baseDatos.dispositivoPush.count()).toBe(0);
  });

  it('NOT-03: cualquier usuario autenticado (barbero de otra barberia) registra su dispositivo', async () => {
    await registrarBien({ token: TOKEN, plataforma: 'IOS' }, BARBERO_OTRA);

    expect(await dispositivo(TOKEN)).toMatchObject({ usuarioId: BARBERO_OTRA, activo: true });
  });
});

describe('NOT-03: DELETE /usuarios/yo/token-push borra el dispositivo', () => {
  it('NOT-03: con su token responde 204 sin cuerpo y deja de tener ese dispositivo activo', async () => {
    await crearDispositivoPushDePrueba({ usuarioId: CLIENTE, token: TOKEN });
    await crearDispositivoPushDePrueba({ usuarioId: CLIENTE, token: TOKEN_EXPO });

    esperar204(await borrar({ token: TOKEN }));

    // Puede borrarse la fila o quedar inactiva: lo exigible es que no reciba mas avisos.
    expect(await baseDatos.dispositivoPush.count({ where: { token: TOKEN, activo: true } })).toBe(
      0,
    );
    expect(await dispositivo(TOKEN_EXPO)).toMatchObject({ usuarioId: CLIENTE, activo: true });
  });

  it('aislamiento, NOT-03: con el token de otro usuario responde 204 y no cambia nada', async () => {
    await control();
    await crearDispositivoPushDePrueba({
      usuarioId: ANA,
      token: TOKEN_ANA,
      ultimoUsoEn: despues(-5),
    });
    const antes = await dispositivo(TOKEN_ANA);

    esperar204(await borrar({ token: TOKEN_ANA }));

    expect(await dispositivo(TOKEN_ANA)).toEqual(antes);
    expect(antes).toMatchObject({ usuarioId: ANA, activo: true });
  });

  it('aislamiento, NOT-03: con el token de un barbero de otra barberia responde 204 y no cambia nada', async () => {
    await control();
    const token = 'ExponentPushToken[andres]';
    await crearDispositivoPushDePrueba({
      usuarioId: BARBERO_OTRA,
      token,
      ultimoUsoEn: despues(-5),
    });
    const antes = await dispositivo(token);

    esperar204(await borrar({ token }));

    expect(await dispositivo(token)).toEqual(antes);
  });

  it('NOT-03: con un token inexistente responde 204 sin cambios', async () => {
    await control();
    const antes = await baseDatos.dispositivoPush.findMany({ orderBy: { token: 'asc' } });

    esperar204(await borrar({ token: 'ExponentPushToken[no-existe]' }));

    expect(await baseDatos.dispositivoPush.findMany({ orderBy: { token: 'asc' } })).toEqual(antes);
  });

  it.each([
    ['sin token', {}],
    ['un token que no es texto', { token: 42 }],
    ['un campo extra', { token: TOKEN, plataforma: 'ANDROID' }],
  ])(
    'NOT-03: entrada invalida (%s) responde 422 DATOS_INVALIDOS y no borra nada',
    async (_caso, cuerpo) => {
      await crearDispositivoPushDePrueba({ usuarioId: CLIENTE, token: TOKEN });

      esperarInvalido(await borrar(cuerpo));

      expect(await dispositivo(TOKEN)).toMatchObject({ usuarioId: CLIENTE, activo: true });
    },
  );

  it('NOT-03: sin sesion responde 401 AUTENTICACION_REQUERIDA y no borra nada', async () => {
    await crearDispositivoPushDePrueba({ usuarioId: CLIENTE, token: TOKEN });

    esperarError(await borrar({ token: TOKEN }, null), 401, 'AUTENTICACION_REQUERIDA');

    expect(await dispositivo(TOKEN)).toMatchObject({ usuarioId: CLIENTE, activo: true });
  });
});
