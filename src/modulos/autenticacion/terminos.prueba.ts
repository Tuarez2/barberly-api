// Terminos vigentes, POST /usuarios/yo/aceptar-terminos y bloqueo TERMINOS_PENDIENTES (T8.6, D-53, RN-CTA-A).
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { VERSION_TERMINOS_VIGENTE } from '../../compartido/contrato';
import { reiniciarLimites } from '../../compartido/limites';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearDispositivoPushDePrueba,
  crearSesionDePrueba,
  crearUsuarioDePrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import {
  desinstalarVerificadorFirebaseDePrueba,
  instalarVerificadorFirebaseDePrueba,
  verificadorFirebaseDePrueba,
} from '../../pruebas/verificador-firebase';

const RUTA_FIREBASE = '/api/v1/autenticacion/firebase';
const RUTA_YO = '/api/v1/usuarios/yo';
const RUTA_ACEPTAR = '/api/v1/usuarios/yo/aceptar-terminos';
const RUTA_CERRAR_SESION = '/api/v1/autenticacion/cerrar-sesion';
const RUTA_TOKEN_PUSH = '/api/v1/usuarios/yo/token-push';
const RUTA_INVITACIONES = '/api/v1/invitaciones/mias';

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let seq = 0;

function tokenFirebaseDe(correo: string, uid: string): string {
  seq += 1;
  return verificadorFirebaseDePrueba.registrar(`eyJ.terminos-${seq}.firma`, {
    uid,
    correo,
    correoVerificado: true,
    nombre: 'Sofia Lopez',
  });
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  await limpiarBase();
  reiniciarLimites();
  instalarVerificadorFirebaseDePrueba();
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  desinstalarVerificadorFirebaseDePrueba();
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('D-53, RN-CTA-A: aceptarTerminos en POST /api/v1/autenticacion/firebase', () => {
  it('con aceptarTerminos: true guarda fecha y version vigente, audita y devuelve terminosVigentes true', async () => {
    fijarAhora(new Date('2026-12-03T18:00:00.000Z'));

    const respuesta = await request(app)
      .post(RUTA_FIREBASE)
      .set('X-Forwarded-For', '10.53.0.1')
      .send({
        idToken: tokenFirebaseDe('sofia@correo.ec', 'uid-sofia-1'),
        aceptarTerminos: true,
      });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.datos.usuario).toMatchObject({
      correo: 'sofia@correo.ec',
      terminosVigentes: true,
      versionTerminosVigente: VERSION_TERMINOS_VIGENTE,
    });
    const usuario = await baseDatos.usuario.findUniqueOrThrow({
      where: { correo: 'sofia@correo.ec' },
    });
    expect(usuario.versionTerminos).toBe(VERSION_TERMINOS_VIGENTE);
    expect(usuario.terminosAceptadosEn?.toISOString()).toBe('2026-12-03T18:00:00.000Z');

    const auditoria = await baseDatos.registroAuditoria.findFirst({
      where: { actorId: usuario.id, accion: 'ACEPTAR_TERMINOS' },
    });
    expect(auditoria).not.toBeNull();
    expect(auditoria?.tipoEntidad).toBe('Usuario');
    expect(auditoria?.entidadId).toBe(usuario.id);
    expect(auditoria?.despues).toEqual({
      versionTerminos: VERSION_TERMINOS_VIGENTE,
      terminosAceptadosEn: '2026-12-03T18:00:00.000Z',
    });
  });

  it('sin aceptarTerminos deja terminosVigentes false y bloquea rutas protegidas con 403 TERMINOS_PENDIENTES', async () => {
    const canje = await request(app)
      .post(RUTA_FIREBASE)
      .set('X-Forwarded-For', '10.53.0.2')
      .send({ idToken: tokenFirebaseDe('sin-terminos@correo.ec', 'uid-sofia-2') });

    expect(canje.status).toBe(200);
    expect(canje.body.datos.usuario.terminosVigentes).toBe(false);

    const token = canje.body.datos.tokenAcceso as string;
    const editar = await request(app)
      .patch(RUTA_YO)
      .set(cabeceraDePrueba(token))
      .send({ telefono: '0991234567' });

    expect(editar.status).toBe(403);
    expect(editar.body.error.codigo).toBe('TERMINOS_PENDIENTES');
  });

  it('rechaza aceptarTerminos que no sea booleano con 422 DATOS_INVALIDOS', async () => {
    const respuesta = await request(app)
      .post(RUTA_FIREBASE)
      .set('X-Forwarded-For', '10.53.0.3')
      .send({
        idToken: tokenFirebaseDe('invalido@correo.ec', 'uid-sofia-3'),
        aceptarTerminos: 'si',
      });

    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
  });
});

describe('D-53, RN-CTA-A: POST /api/v1/usuarios/yo/aceptar-terminos y lista blanca', () => {
  it('acepta la version vigente, audita ACEPTAR_TERMINOS y desbloquea PATCH /usuarios/yo y PUT /usuarios/yo/token-push', async () => {
    fijarAhora(new Date('2026-12-03T19:30:00.000Z'));
    const usuario = await crearUsuarioDePrueba({
      correo: 'pendiente@barberly.test',
      telefono: null,
      versionTerminos: null,
    });
    const token = tokenDePrueba(usuario.id);

    // Antes de aceptar: bloqueado en PATCH /usuarios/yo y PUT /usuarios/yo/token-push.
    const bloqueoEditar = await request(app)
      .patch(RUTA_YO)
      .set(cabeceraDePrueba(token))
      .send({ telefono: '0991234567' });
    expect(bloqueoEditar.status).toBe(403);
    expect(bloqueoEditar.body.error.codigo).toBe('TERMINOS_PENDIENTES');

    const bloqueoPush = await request(app)
      .put(RUTA_TOKEN_PUSH)
      .set(cabeceraDePrueba(token))
      .send({ token: 'ExponentPushToken[pendiente-123456]', plataforma: 'ANDROID' });
    expect(bloqueoPush.status).toBe(403);
    expect(bloqueoPush.body.error.codigo).toBe('TERMINOS_PENDIENTES');

    const bloqueoInvitaciones = await request(app)
      .get(RUTA_INVITACIONES)
      .set(cabeceraDePrueba(token));
    expect(bloqueoInvitaciones.status).toBe(403);
    expect(bloqueoInvitaciones.body.error.codigo).toBe('TERMINOS_PENDIENTES');

    // Aceptar terminos vigentes.
    const aceptar = await request(app)
      .post(RUTA_ACEPTAR)
      .set(cabeceraDePrueba(token))
      .send({ version: VERSION_TERMINOS_VIGENTE });

    expect(aceptar.status, JSON.stringify(aceptar.body)).toBe(200);
    expect(aceptar.body).toEqual({
      datos: {
        terminosAceptadosEn: '2026-12-03T19:30:00.000Z',
        versionTerminos: VERSION_TERMINOS_VIGENTE,
        terminosVigentes: true,
      },
    });

    const auditoria = await baseDatos.registroAuditoria.findFirst({
      where: { actorId: usuario.id, accion: 'ACEPTAR_TERMINOS' },
    });
    expect(auditoria).not.toBeNull();
    expect(auditoria?.antes).toEqual({ versionTerminos: null });
    expect(auditoria?.despues).toEqual({
      versionTerminos: VERSION_TERMINOS_VIGENTE,
      terminosAceptadosEn: '2026-12-03T19:30:00.000Z',
    });

    // Despues de aceptar: PATCH /usuarios/yo y PUT /usuarios/yo/token-push funcionan.
    const editar = await request(app)
      .patch(RUTA_YO)
      .set(cabeceraDePrueba(token))
      .send({ telefono: '0991234567' });
    expect(editar.status).toBe(200);

    const push = await request(app)
      .put(RUTA_TOKEN_PUSH)
      .set(cabeceraDePrueba(token))
      .send({ token: 'ExponentPushToken[desbloqueado-123456]', plataforma: 'ANDROID' });
    expect(push.status).toBe(204);
  });

  it('lista blanca: GET /usuarios/yo, POST /autenticacion/cerrar-sesion y DELETE /usuarios/yo/token-push responden aun con terminos pendientes', async () => {
    const usuario = await crearUsuarioDePrueba({
      correo: 'listablanca@barberly.test',
      versionTerminos: '2026-01',
    });
    const sesion = await crearSesionDePrueba({ usuarioId: usuario.id });
    const tokenPush = 'ExponentPushToken[borrar-pendiente-12345]';
    await crearDispositivoPushDePrueba({ usuarioId: usuario.id, token: tokenPush });

    const yo = await request(app).get(RUTA_YO).set(cabeceraDePrueba(sesion.tokenAcceso));
    expect(yo.status).toBe(200);
    expect(yo.body.datos).toMatchObject({
      terminosVigentes: false,
      versionTerminosVigente: VERSION_TERMINOS_VIGENTE,
    });

    const borrarPush = await request(app)
      .delete(RUTA_TOKEN_PUSH)
      .set(cabeceraDePrueba(sesion.tokenAcceso))
      .send({ token: tokenPush });
    expect(borrarPush.status).toBe(204);

    const cerrar = await request(app)
      .post(RUTA_CERRAR_SESION)
      .set(cabeceraDePrueba(sesion.tokenAcceso))
      .send({ tokenRenovacion: sesion.tokenRenovacion });
    expect(cerrar.status).toBe(204);
  });

  it('rechaza version distinta de la vigente o campos extra con 422 DATOS_INVALIDOS', async () => {
    const usuario = await crearUsuarioDePrueba({
      correo: 'version@barberly.test',
      versionTerminos: null,
    });
    const token = tokenDePrueba(usuario.id);

    const vieja = await request(app)
      .post(RUTA_ACEPTAR)
      .set(cabeceraDePrueba(token))
      .send({ version: '2025-01' });
    expect(vieja.status).toBe(422);
    expect(vieja.body.error.codigo).toBe('DATOS_INVALIDOS');

    const extra = await request(app)
      .post(RUTA_ACEPTAR)
      .set(cabeceraDePrueba(token))
      .send({ version: VERSION_TERMINOS_VIGENTE, extra: true });
    expect(extra.status).toBe(422);
    expect(extra.body.error.codigo).toBe('DATOS_INVALIDOS');
  });

  it('sin token responde 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await request(app)
      .post(RUTA_ACEPTAR)
      .send({ version: VERSION_TERMINOS_VIGENTE });

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
  });

  it('§10.7: OpenAPI documenta POST /usuarios/yo/aceptar-terminos', async () => {
    const { body } = await request(app).get('/api/v1/documentacion');

    const ruta = body.paths['/usuarios/yo/aceptar-terminos']?.post;
    expect(Object.keys(ruta?.responses ?? {})).toEqual(
      expect.arrayContaining(['200', '401', '422']),
    );
    expect(ruta.security).toEqual([{ bearer: [] }]);
  });
});
