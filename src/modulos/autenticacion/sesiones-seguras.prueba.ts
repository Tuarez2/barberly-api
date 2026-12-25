// E4D.BP (D-149, T10.332 y T10.334): sesiones seguras del panel con cookie HttpOnly, expiracion
// 12 h / 7 d, tolerancia de 30 s, deteccion de reutilizacion, verificacion de sesion en middlewares,
// CORS/Origin estricto y cierre de otras/todas las sesiones tras cambiar o restablecer contrasena.
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { reiniciarLimites } from '../../compartido/limites';
import { registro } from '../../compartido/registro';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import { crearUsuarioDePrueba, limpiarBase } from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import {
  desinstalarVerificadorFirebaseDePrueba,
  instalarVerificadorFirebaseDePrueba,
  verificadorFirebaseDePrueba,
} from '../../pruebas/verificador-firebase';
import { RUTA_COOKIE_PANEL } from './cookie-panel';

const ORIGEN_PANEL = 'http://localhost:5173';
const ORIGEN_AJENO = 'https://malicioso.ejemplo';

const RUTA_PANEL_FIREBASE = '/api/v1/autenticacion/panel/firebase';
const RUTA_PANEL_RENOVAR = '/api/v1/autenticacion/panel/renovar';
const RUTA_PANEL_CERRAR = '/api/v1/autenticacion/panel/cerrar-sesion';
const RUTA_APP_FIREBASE = '/api/v1/autenticacion/firebase';
const RUTA_APP_RENOVAR = '/api/v1/autenticacion/renovar';
const RUTA_CERRAR_OTRAS = '/api/v1/usuarios/yo/sesiones/cerrar-otras';
const RUTA_CERRAR_TODAS = '/api/v1/autenticacion/cerrar-sesiones';

const estadoOriginal = {
  NODE_ENV: configuracion.NODE_ENV,
  ORIGENES_CORS: [...configuracion.ORIGENES_CORS],
  TOKEN_PANEL_INACTIVIDAD_HORAS: configuracion.TOKEN_PANEL_INACTIVIDAD_HORAS,
  TOKEN_PANEL_MAXIMO_DIAS: configuracion.TOKEN_PANEL_MAXIMO_DIAS,
};

function extraerSetCookie(res: request.Response): string[] {
  const crudo = res.headers['set-cookie'];
  if (!crudo) return [];
  return Array.isArray(crudo) ? crudo : [crudo];
}

function cookieDeRespuesta(
  res: request.Response,
  nombre = 'barlis_panel',
): {
  cruda: string;
  par: string;
  valor: string;
} {
  const lista = extraerSetCookie(res);
  const encontrada = lista.find((c) => c.startsWith(`${nombre}=`));
  if (!encontrada) {
    throw new Error(`No se encontro la cookie ${nombre} en Set-Cookie: ${JSON.stringify(lista)}`);
  }
  const par = encontrada.split(';')[0] ?? '';
  const valor = par.slice(nombre.length + 1);
  return { cruda: encontrada, par, valor };
}

function registrarIdentidad(
  token: string,
  datos: { uid: string; correo: string; nombre?: string; authTime?: number },
): void {
  verificadorFirebaseDePrueba.registrar(token, {
    uid: datos.uid,
    correo: datos.correo,
    correoVerificado: true,
    nombre: datos.nombre ?? 'Ana Pérez',
    authTime: datos.authTime ?? Math.floor(Date.now() / 1000),
  });
}

async function abrirPanel(tokenFirebase: string, origen = ORIGEN_PANEL) {
  const res = await request(app)
    .post(RUTA_PANEL_FIREBASE)
    .set('Origin', origen)
    .send({ idToken: tokenFirebase, dispositivo: 'panel web' });
  expect(res.status).toBe(200);
  const cookie = cookieDeRespuesta(
    res,
    configuracion.NODE_ENV === 'production' ? '__Secure-barlis_panel' : 'barlis_panel',
  );
  return {
    res,
    cookie,
    tokenAcceso: res.body.datos.tokenAcceso as string,
    usuario: res.body.datos.usuario,
  };
}

beforeEach(async () => {
  await limpiarBase();
  reiniciarLimites();
  configuracion.NODE_ENV = 'test';
  configuracion.ORIGENES_CORS = [ORIGEN_PANEL];
  configuracion.TOKEN_PANEL_INACTIVIDAD_HORAS = estadoOriginal.TOKEN_PANEL_INACTIVIDAD_HORAS;
  configuracion.TOKEN_PANEL_MAXIMO_DIAS = estadoOriginal.TOKEN_PANEL_MAXIMO_DIAS;
  instalarVerificadorFirebaseDePrueba();
});

afterEach(() => {
  restaurarAhora();
  desinstalarVerificadorFirebaseDePrueba();
  vi.restoreAllMocks();
  configuracion.NODE_ENV = estadoOriginal.NODE_ENV;
  configuracion.ORIGENES_CORS = [...estadoOriginal.ORIGENES_CORS];
  configuracion.TOKEN_PANEL_INACTIVIDAD_HORAS = estadoOriginal.TOKEN_PANEL_INACTIVIDAD_HORAS;
  configuracion.TOKEN_PANEL_MAXIMO_DIAS = estadoOriginal.TOKEN_PANEL_MAXIMO_DIAS;
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('D-149 (T10.332): cookie del panel, atributos, CORS y Origin', () => {
  it('entrega la cookie HttpOnly/SameSite=Strict/Path sin Domain y nunca devuelve tokenRenovacion en el cuerpo', async () => {
    registrarIdentidad('fb-ana', { uid: 'uid-ana', correo: 'ana@correo.ec' });
    const { res, cookie } = await abrirPanel('fb-ana');

    expect(res.body.datos.tokenRenovacion).toBeUndefined();
    expect(res.body.datos.tokenAcceso).toEqual(expect.any(String));
    expect(cookie.valor.length).toBeGreaterThanOrEqual(20);
    expect(cookie.cruda).toContain('HttpOnly');
    expect(cookie.cruda).toContain('SameSite=Strict');
    expect(cookie.cruda).toContain(`Path=${RUTA_COOKIE_PANEL}`);
    expect(cookie.cruda).not.toMatch(/;\s*Domain=/i);
    expect(cookie.cruda).not.toContain('Secure');
  });

  it('en produccion usa nombre __Secure-barlis_panel y atributo Secure', async () => {
    configuracion.NODE_ENV = 'production';
    registrarIdentidad('fb-prod', { uid: 'uid-prod', correo: 'prod@correo.ec' });

    const { cookie } = await abrirPanel('fb-prod');
    expect(cookie.cruda.startsWith('__Secure-barlis_panel=')).toBe(true);
    expect(cookie.cruda).toContain('Secure');
    expect(cookie.cruda).toContain('HttpOnly');
    expect(cookie.cruda).toContain('SameSite=Strict');
    expect(cookie.cruda).toContain(`Path=${RUTA_COOKIE_PANEL}`);
    expect(cookie.cruda).not.toMatch(/;\s*Domain=/i);
  });

  it('exige Origin de ORIGENES_CORS en las tres rutas del panel y rechaza ausente o ajeno con 403 ACCESO_DENEGADO', async () => {
    registrarIdentidad('fb-origen', { uid: 'uid-origen', correo: 'origen@correo.ec' });

    for (const ruta of [RUTA_PANEL_FIREBASE, RUTA_PANEL_RENOVAR, RUTA_PANEL_CERRAR]) {
      const sinOrigin = await request(app).post(ruta).send({ idToken: 'fb-origen' });
      expect(sinOrigin.status).toBe(403);
      expect(sinOrigin.body.error.codigo).toBe('ACCESO_DENEGADO');

      const ajeno = await request(app)
        .post(ruta)
        .set('Origin', ORIGEN_AJENO)
        .send({ idToken: 'fb-origen' });
      expect(ajeno.status).toBe(403);
      expect(ajeno.body.error.codigo).toBe('ACCESO_DENEGADO');
    }
  });

  it('CORS envia Access-Control-Allow-Credentials solo para ORIGENES_CORS y nunca con comodin', async () => {
    configuracion.ORIGENES_CORS = ['*', ORIGEN_PANEL];

    const permitido = await request(app)
      .options(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Access-Control-Request-Method', 'POST');
    expect(permitido.headers['access-control-allow-origin']).toBe(ORIGEN_PANEL);
    expect(permitido.headers['access-control-allow-credentials']).toBe('true');

    const rechazado = await request(app)
      .options(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_AJENO)
      .set('Access-Control-Request-Method', 'POST');
    expect(rechazado.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('POST /autenticacion/panel/cerrar-sesion funciona solo con la cookie, responde 204 y la limpia siempre', async () => {
    registrarIdentidad('fb-salir', { uid: 'uid-salir', correo: 'salir@correo.ec' });
    const { cookie, usuario } = await abrirPanel('fb-salir');

    const cerrar = await request(app)
      .post(RUTA_PANEL_CERRAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', cookie.par);
    expect(cerrar.status).toBe(204);
    const borrada = cookieDeRespuesta(cerrar);
    expect(borrada.valor).toBe('');
    expect(borrada.cruda).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');

    const vigentes = await baseDatos.tokenRenovacion.count({
      where: { usuarioId: usuario.id, revocadoEn: null },
    });
    expect(vigentes).toBe(0);

    // Incluso sin cookie, responde 204 y limpia la cookie.
    const sinCookie = await request(app).post(RUTA_PANEL_CERRAR).set('Origin', ORIGEN_PANEL);
    expect(sinCookie.status).toBe(204);
    expect(cookieDeRespuesta(sinCookie).cruda).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  });
});

describe('D-149 (T10.332): vencimiento 12 h / 7 dias, rotacion, concurrencia y reutilizacion', () => {
  it('vence a las 12 h sin renovar y a los 7 dias de iniciada aunque se renueve', async () => {
    const inicio = new Date('2026-12-01T10:00:00.000Z');
    fijarAhora(inicio);
    registrarIdentidad('fb-tiempos', {
      uid: 'uid-tiempos',
      correo: 'tiempos@correo.ec',
      authTime: Math.floor(inicio.getTime() / 1000),
    });

    // Sesion 1: vencimiento por 12 h de inactividad.
    const s1 = await abrirPanel('fb-tiempos');
    fijarAhora(new Date(inicio.getTime() + 12 * 3600 * 1000 - 1));
    const antes12h = await request(app)
      .post(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', s1.cookie.par);
    expect(antes12h.status).toBe(200);
    const s1Rotada = cookieDeRespuesta(antes12h);

    // 12 h exactas despues de esa ultima renovacion -> 401 y limpia cookie.
    fijarAhora(new Date(inicio.getTime() + 24 * 3600 * 1000 - 1));
    const en12h = await request(app)
      .post(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', s1Rotada.par);
    expect(en12h.status).toBe(401);
    expect(en12h.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
    expect(cookieDeRespuesta(en12h).cruda).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');

    // Sesion 2: vencimiento absoluto a los 7 dias (renovando cada 10 h).
    fijarAhora(inicio);
    let cookieActual = (await abrirPanel('fb-tiempos')).cookie.par;
    let horas = 0;
    while (horas + 10 < 7 * 24) {
      horas += 10;
      fijarAhora(new Date(inicio.getTime() + horas * 3600 * 1000));
      const res = await request(app)
        .post(RUTA_PANEL_RENOVAR)
        .set('Origin', ORIGEN_PANEL)
        .set('Cookie', cookieActual);
      expect(res.status).toBe(200);
      cookieActual = cookieDeRespuesta(res).par;
    }

    // 1 ms antes de los 7 dias aun sirve; en el instante de los 7 dias exactos vence.
    fijarAhora(new Date(inicio.getTime() + 7 * 24 * 3600 * 1000 - 1));
    const justoAntes = await request(app)
      .post(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', cookieActual);
    expect(justoAntes.status).toBe(200);
    const ultimaCookie = cookieDeRespuesta(justoAntes).par;

    fijarAhora(new Date(inicio.getTime() + 7 * 24 * 3600 * 1000));
    const en7Dias = await request(app)
      .post(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', ultimaCookie);
    expect(en7Dias.status).toBe(401);
    expect(en7Dias.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
  });

  it('conserva sesionId e iniciadaEn al rotar la cookie', async () => {
    const inicio = new Date('2026-12-02T08:00:00.000Z');
    fijarAhora(inicio);
    registrarIdentidad('fb-rot', {
      uid: 'uid-rot',
      correo: 'rot@correo.ec',
      authTime: Math.floor(inicio.getTime() / 1000),
    });
    const { cookie, usuario } = await abrirPanel('fb-rot');

    fijarAhora(new Date('2026-12-02T10:00:00.000Z'));
    const renovada = await request(app)
      .post(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', cookie.par);
    expect(renovada.status).toBe(200);
    expect(renovada.body.datos.tokenRenovacion).toBeUndefined();

    const filas = await baseDatos.tokenRenovacion.findMany({
      where: { usuarioId: usuario.id },
      orderBy: { creadoEn: 'asc' },
    });
    expect(filas).toHaveLength(2);
    expect(filas[0]?.sesionId).toBe(filas[1]?.sesionId);
    expect(filas[0]?.iniciadaEn.toISOString()).toBe(inicio.toISOString());
    expect(filas[1]?.iniciadaEn.toISOString()).toBe(inicio.toISOString());
    expect(filas[0]?.cliente).toBe('PANEL');
    expect(filas[1]?.cliente).toBe('PANEL');
  });

  it('dos renovaciones simultaneas reales del panel: una rota la cookie y la otra recibe tokenAcceso en gracia sin rotar ni revocar', async () => {
    registrarIdentidad('fb-concurrente', {
      uid: 'uid-concurrente',
      correo: 'concurrente@correo.ec',
    });
    const { cookie, usuario } = await abrirPanel('fb-concurrente');

    const [r1, r2] = await Promise.all([
      request(app).post(RUTA_PANEL_RENOVAR).set('Origin', ORIGEN_PANEL).set('Cookie', cookie.par),
      request(app).post(RUTA_PANEL_RENOVAR).set('Origin', ORIGEN_PANEL).set('Cookie', cookie.par),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r1.body.datos.tokenAcceso).toEqual(expect.any(String));
    expect(r2.body.datos.tokenAcceso).toEqual(expect.any(String));

    const cookies1 = extraerSetCookie(r1);
    const cookies2 = extraerSetCookie(r2);
    // Exactamente una rota y envia Set-Cookie; la otra entra en gracia sin tocar la cookie.
    expect(cookies1.length + cookies2.length).toBe(1);

    const ganadora = cookies1.length === 1 ? r1 : r2;
    const nuevaCookie = cookieDeRespuesta(ganadora).par;

    // La sesion sigue vigente y la cookie ganadora funciona despues.
    const filasVigentes = await baseDatos.tokenRenovacion.count({
      where: { usuarioId: usuario.id, revocadoEn: null },
    });
    expect(filasVigentes).toBe(1);

    const siguiente = await request(app)
      .post(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', nuevaCookie);
    expect(siguiente.status).toBe(200);
  });

  it('tolerancia de 30 s: nunca aplica tras cerrar sesion; en la app dentro de 30 s responde 401 sin revocar la sesion', async () => {
    const t0 = new Date('2026-12-03T10:00:00.000Z');
    fijarAhora(t0);
    registrarIdentidad('fb-gracia', {
      uid: 'uid-gracia',
      correo: 'gracia@correo.ec',
      authTime: Math.floor(t0.getTime() / 1000),
    });

    // Panel: rota y luego cierra sesion -> el token viejo dentro de 30 s debe dar 401.
    const panel = await abrirPanel('fb-gracia');
    const rot = await request(app)
      .post(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', panel.cookie.par);
    const cookieNueva = cookieDeRespuesta(rot).par;
    await request(app)
      .post(RUTA_PANEL_CERRAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', cookieNueva);

    fijarAhora(new Date(t0.getTime() + 5_000));
    const trasCerrar = await request(app)
      .post(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', panel.cookie.par);
    expect(trasCerrar.status).toBe(401);

    // App: rota y reenvia el token viejo a los 10 s -> 401 sin revocar la sesion (el nuevo sigue valido).
    fijarAhora(t0);
    const appInicio = await request(app)
      .post(RUTA_APP_FIREBASE)
      .send({ idToken: 'fb-gracia', dispositivo: 'Pixel 8' });
    expect(appInicio.status).toBe(200);
    const tokenViejoApp = appInicio.body.datos.tokenRenovacion as string;
    const appRot = await request(app)
      .post(RUTA_APP_RENOVAR)
      .send({ tokenRenovacion: tokenViejoApp });
    expect(appRot.status).toBe(200);
    const tokenNuevoApp = appRot.body.datos.tokenRenovacion as string;

    fijarAhora(new Date(t0.getTime() + 10_000));
    const reintentoDentroDe30 = await request(app)
      .post(RUTA_APP_RENOVAR)
      .send({ tokenRenovacion: tokenViejoApp });
    expect(reintentoDentroDe30.status).toBe(401);

    const conNuevoApp = await request(app)
      .post(RUTA_APP_RENOVAR)
      .send({ tokenRenovacion: tokenNuevoApp });
    expect(conNuevoApp.status).toBe(200);
  });

  it('token copiado (> 30 s tras rotar) revoca toda la sesion en panel y en app y registra aviso sin tokens', async () => {
    const t0 = new Date('2026-12-04T10:00:00.000Z');
    fijarAhora(t0);
    registrarIdentidad('fb-robo', {
      uid: 'uid-robo',
      correo: 'robo@correo.ec',
      authTime: Math.floor(t0.getTime() / 1000),
    });
    const espiaWarn = vi.spyOn(registro, 'warn');

    // Panel: rota en t0, reusa token viejo en t0 + 31 s -> revoca toda la sesion.
    const panel = await abrirPanel('fb-robo');
    const rotPanel = await request(app)
      .post(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', panel.cookie.par);
    const cookieVig = cookieDeRespuesta(rotPanel).par;

    fijarAhora(new Date(t0.getTime() + 31_000));
    const roboPanel = await request(app)
      .post(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', panel.cookie.par);
    expect(roboPanel.status).toBe(401);

    // La cookie nueva de esa misma sesion ya fue revocada.
    const victimaPanel = await request(app)
      .post(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', cookieVig);
    expect(victimaPanel.status).toBe(401);

    // App: rota en t0 + 31 s, reusa token viejo en t0 + 62 s -> revoca toda la sesion.
    const appInicio = await request(app)
      .post(RUTA_APP_FIREBASE)
      .send({ idToken: 'fb-robo', dispositivo: 'iPhone' });
    const viejoApp = appInicio.body.datos.tokenRenovacion as string;
    const rotApp = await request(app).post(RUTA_APP_RENOVAR).send({ tokenRenovacion: viejoApp });
    const nuevoApp = rotApp.body.datos.tokenRenovacion as string;

    fijarAhora(new Date(t0.getTime() + 62_000));
    const roboApp = await request(app).post(RUTA_APP_RENOVAR).send({ tokenRenovacion: viejoApp });
    expect(roboApp.status).toBe(401);
    const victimaApp = await request(app)
      .post(RUTA_APP_RENOVAR)
      .send({ tokenRenovacion: nuevoApp });
    expect(victimaApp.status).toBe(401);

    expect(espiaWarn).toHaveBeenCalledTimes(2);
    const serializado = JSON.stringify(espiaWarn.mock.calls);
    expect(serializado).not.toContain(panel.cookie.valor);
    expect(serializado).not.toContain(viejoApp);
    expect(serializado).not.toContain(nuevoApp);
  });

  it('no mezcla tokens entre app y panel', async () => {
    registrarIdentidad('fb-mix', { uid: 'uid-mix', correo: 'mix@correo.ec' });
    const panel = await abrirPanel('fb-mix');
    const appInicio = await request(app)
      .post(RUTA_APP_FIREBASE)
      .send({ idToken: 'fb-mix', dispositivo: 'Pixel' });

    const panelEnApp = await request(app)
      .post(RUTA_APP_RENOVAR)
      .send({ tokenRenovacion: panel.cookie.valor });
    expect(panelEnApp.status).toBe(401);

    const appEnPanel = await request(app)
      .post(RUTA_PANEL_RENOVAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', `barlis_panel=${appInicio.body.datos.tokenRenovacion}`);
    expect(appEnPanel.status).toBe(401);
  });
});

describe('D-149 (T10.332): verificacion de sesion en los tres middlewares de autenticar', () => {
  it('rechaza de inmediato un token de acceso vigente cuya sesion fue revocada en autenticar, autenticarSinExigirTerminos y autenticarOpcional', async () => {
    const usuario = await crearUsuarioDePrueba({
      correo: 'mw@correo.ec',
      telefono: '+593991112233',
      firebaseUid: 'uid-mw',
    });
    registrarIdentidad('fb-mw', { uid: 'uid-mw', correo: 'mw@correo.ec' });
    const { cookie, tokenAcceso } = await abrirPanel('fb-mw');

    // Antes de cerrar sesion, las tres rutas aceptan el token.
    expect(
      (await request(app).get('/api/v1/usuarios/yo').set(cabeceraDePrueba(tokenAcceso))).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .patch('/api/v1/usuarios/yo')
          .set(cabeceraDePrueba(tokenAcceso))
          .send({ nombre: 'Ana Editada' })
      ).status,
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/barberias').set(cabeceraDePrueba(tokenAcceso))).status,
    ).toBe(200);

    // Revocar la sesion: el JWT aun no vence (15 min), pero los tres middlewares responden 401.
    await request(app)
      .post(RUTA_PANEL_CERRAR)
      .set('Origin', ORIGEN_PANEL)
      .set('Cookie', cookie.par);

    const enSinTerminos = await request(app)
      .get('/api/v1/usuarios/yo')
      .set(cabeceraDePrueba(tokenAcceso));
    expect(enSinTerminos.status).toBe(401);
    expect(enSinTerminos.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');

    const enAutenticar = await request(app)
      .patch('/api/v1/usuarios/yo')
      .set(cabeceraDePrueba(tokenAcceso))
      .send({ nombre: 'Ana Editada 2' });
    expect(enAutenticar.status).toBe(401);
    expect(enAutenticar.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');

    const enOpcional = await request(app)
      .get('/api/v1/barberias')
      .set(cabeceraDePrueba(tokenAcceso));
    expect(enOpcional.status).toBe(401);
    expect(enOpcional.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');

    // Un token heredado sin `sid` sigue siendo aceptado hasta vencer.
    const tokenSinSid = tokenDePrueba(usuario.id);
    const heredado = await request(app)
      .get('/api/v1/usuarios/yo')
      .set(cabeceraDePrueba(tokenSinSid));
    expect(heredado.status).toBe(200);
  });
});

describe('D-149 (T10.334): cerrar otras sesiones, cerrar todas y carrera con renovacion', () => {
  it('POST /usuarios/yo/sesiones/cerrar-otras revoca todas menos la actual, borra dispositivos push y no toca otros usuarios', async () => {
    const ana = await crearUsuarioDePrueba({ correo: 'ana@correo.ec', firebaseUid: 'uid-ana-co' });
    const luis = await crearUsuarioDePrueba({
      correo: 'luis@correo.ec',
      firebaseUid: 'uid-luis-co',
    });
    registrarIdentidad('fb-ana-co', { uid: 'uid-ana-co', correo: 'ana@correo.ec' });
    registrarIdentidad('fb-luis-co', { uid: 'uid-luis-co', correo: 'luis@correo.ec' });

    const actualPanel = await abrirPanel('fb-ana-co');
    const otroPanel = await abrirPanel('fb-ana-co');
    const appAna = await request(app)
      .post(RUTA_APP_FIREBASE)
      .send({ idToken: 'fb-ana-co', dispositivo: 'Pixel Ana' });
    const sesionLuis = await abrirPanel('fb-luis-co');

    await baseDatos.dispositivoPush.createMany({
      data: [
        { usuarioId: ana.id, token: 'ExponentPushToken[ana-1]', plataforma: 'ANDROID' },
        { usuarioId: luis.id, token: 'ExponentPushToken[luis-1]', plataforma: 'IOS' },
      ],
    });

    const respuesta = await request(app)
      .post(RUTA_CERRAR_OTRAS)
      .set(cabeceraDePrueba(actualPanel.tokenAcceso))
      .send({ idToken: 'fb-ana-co' });
    expect(respuesta.status).toBe(204);

    // La sesion actual sigue viva; las otras de Ana (panel y app) quedaron revocadas.
    expect(
      (await request(app).get('/api/v1/usuarios/yo').set(cabeceraDePrueba(actualPanel.tokenAcceso)))
        .status,
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/usuarios/yo').set(cabeceraDePrueba(otroPanel.tokenAcceso)))
        .status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .get('/api/v1/usuarios/yo')
          .set(cabeceraDePrueba(appAna.body.datos.tokenAcceso as string))
      ).status,
    ).toBe(401);

    // La sesion y el dispositivo push de Luis estan intactos; los push de Ana se borraron.
    expect(
      (await request(app).get('/api/v1/usuarios/yo').set(cabeceraDePrueba(sesionLuis.tokenAcceso)))
        .status,
    ).toBe(200);
    expect(await baseDatos.dispositivoPush.count({ where: { usuarioId: ana.id } })).toBe(0);
    expect(await baseDatos.dispositivoPush.count({ where: { usuarioId: luis.id } })).toBe(1);
  });

  it('POST /usuarios/yo/sesiones/cerrar-otras responde TOKEN_VENCIDO si el token de acceso no lleva sid y REAUTENTICACION_REQUERIDA si el idToken es viejo o ajeno', async () => {
    const ana = await crearUsuarioDePrueba({ correo: 'ana@correo.ec', firebaseUid: 'uid-ana-sid' });
    await crearUsuarioDePrueba({ correo: 'otro@correo.ec', firebaseUid: 'uid-otro-sid' });
    const ahoraSeg = Math.floor(Date.now() / 1000);
    registrarIdentidad('fb-ana-reciente', {
      uid: 'uid-ana-sid',
      correo: 'ana@correo.ec',
      authTime: ahoraSeg,
    });
    registrarIdentidad('fb-ana-viejo', {
      uid: 'uid-ana-sid',
      correo: 'ana@correo.ec',
      authTime: ahoraSeg - 301,
    });
    registrarIdentidad('fb-otro', {
      uid: 'uid-otro-sid',
      correo: 'otro@correo.ec',
      authTime: ahoraSeg,
    });

    // Token sin sid -> TOKEN_VENCIDO (401) para que el cliente renueve.
    const sinSid = await request(app)
      .post(RUTA_CERRAR_OTRAS)
      .set(cabeceraDePrueba(tokenDePrueba(ana.id)))
      .send({ idToken: 'fb-ana-reciente' });
    expect(sinSid.status).toBe(401);
    expect(sinSid.body.error.codigo).toBe('TOKEN_VENCIDO');

    const sesion = await abrirPanel('fb-ana-reciente');
    const viejo = await request(app)
      .post(RUTA_CERRAR_OTRAS)
      .set(cabeceraDePrueba(sesion.tokenAcceso))
      .send({ idToken: 'fb-ana-viejo' });
    expect(viejo.status).toBe(401);
    expect(viejo.body.error.codigo).toBe('REAUTENTICACION_REQUERIDA');

    const ajeno = await request(app)
      .post(RUTA_CERRAR_OTRAS)
      .set(cabeceraDePrueba(sesion.tokenAcceso))
      .send({ idToken: 'fb-otro' });
    expect(ajeno.status).toBe(401);
    expect(ajeno.body.error.codigo).toBe('REAUTENTICACION_REQUERIDA');
  });

  it('POST /autenticacion/cerrar-sesiones revoca todas las sesiones y push, responde 204 sin revelar cuentas y aplica limite por IP', async () => {
    const ana = await crearUsuarioDePrueba({ correo: 'ana@correo.ec', firebaseUid: 'uid-todas' });
    registrarIdentidad('fb-todas', { uid: 'uid-todas', correo: 'ana@correo.ec' });
    registrarIdentidad('fb-inexistente', { uid: 'uid-no-existe', correo: 'nadie@correo.ec' });

    const panel = await abrirPanel('fb-todas');
    const sesionAppRes = await request(app)
      .post(RUTA_APP_FIREBASE)
      .send({ idToken: 'fb-todas', dispositivo: 'iPhone Ana' });
    expect(sesionAppRes.status).toBe(200);
    const tokenAccesoApp = sesionAppRes.body.datos.tokenAcceso as string;
    await baseDatos.dispositivoPush.create({
      data: { usuarioId: ana.id, token: 'ExponentPushToken[todas-1]', plataforma: 'IOS' },
    });

    const cerrar = await request(app).post(RUTA_CERRAR_TODAS).send({ idToken: 'fb-todas' });
    expect(cerrar.status).toBe(204);
    expect(
      await baseDatos.tokenRenovacion.count({ where: { usuarioId: ana.id, revocadoEn: null } }),
    ).toBe(0);
    expect(await baseDatos.dispositivoPush.count({ where: { usuarioId: ana.id } })).toBe(0);
    expect(
      (await request(app).get('/api/v1/usuarios/yo').set(cabeceraDePrueba(panel.tokenAcceso)))
        .status,
    ).toBe(401);
    expect(
      (await request(app).get('/api/v1/usuarios/yo').set(cabeceraDePrueba(tokenAccesoApp))).status,
    ).toBe(401);

    // Cuenta que no existe en PostgreSQL -> 204 neutro igual.
    const inexistente = await request(app)
      .post(RUTA_CERRAR_TODAS)
      .send({ idToken: 'fb-inexistente' });
    expect(inexistente.status).toBe(204);

    // Agotar el limite por IP (20 por hora; ya van 2).
    for (let i = 0; i < 18; i += 1) {
      const ok = await request(app).post(RUTA_CERRAR_TODAS).send({ idToken: 'fb-inexistente' });
      expect(ok.status).toBe(204);
    }
    const limitado = await request(app).post(RUTA_CERRAR_TODAS).send({ idToken: 'fb-inexistente' });
    expect(limitado.status).toBe(429);
    expect(limitado.body.error.codigo).toBe('DEMASIADAS_SOLICITUDES');
  });

  it('renovar y revocar a la vez (cerrar-otras / cerrar-sesiones): la sesion revocada nunca queda viva con una fila nueva', async () => {
    registrarIdentidad('fb-carrera', { uid: 'uid-carrera', correo: 'carrera@correo.ec' });
    const principal = await abrirPanel('fb-carrera');
    const otra = await abrirPanel('fb-carrera');
    const otraPayload = jwt.decode(otra.tokenAcceso) as { sid: string };

    // Dispara en paralelo: renovar la otra sesion y cerrar-otras desde la principal.
    const [resRenovar, resCerrarOtras] = await Promise.all([
      request(app)
        .post(RUTA_PANEL_RENOVAR)
        .set('Origin', ORIGEN_PANEL)
        .set('Cookie', otra.cookie.par),
      request(app)
        .post(RUTA_CERRAR_OTRAS)
        .set(cabeceraDePrueba(principal.tokenAcceso))
        .send({ idToken: 'fb-carrera' }),
    ]);

    expect(resCerrarOtras.status).toBe(204);
    // Si la renovacion entro antes del bloqueo, cerrar-otras revoco la fila nueva; si entro despues, dio 401.
    const activasOtra = await baseDatos.tokenRenovacion.count({
      where: { sesionId: otraPayload.sid, revocadoEn: null },
    });
    if (resRenovar.status === 200) {
      // Si renovo antes de cerrar-otras, igual debio quedar revocada al terminar cerrar-otras.
      expect(activasOtra).toBe(0);
    } else {
      expect(resRenovar.status).toBe(401);
      expect(activasOtra).toBe(0);
    }

    // Repite la carrera con cerrar-sesiones (todas) contra renovar de la principal.
    const [resRenovarPrincipal, resCerrarTodas] = await Promise.all([
      request(app)
        .post(RUTA_PANEL_RENOVAR)
        .set('Origin', ORIGEN_PANEL)
        .set('Cookie', principal.cookie.par),
      request(app).post(RUTA_CERRAR_TODAS).send({ idToken: 'fb-carrera' }),
    ]);
    expect(resCerrarTodas.status).toBe(204);
    expect([200, 401]).toContain(resRenovarPrincipal.status);
    const activasTotal = await baseDatos.tokenRenovacion.count({
      where: { usuarioId: principal.usuario.id, revocadoEn: null },
    });
    expect(activasTotal).toBe(0);
  });
});
