// D-139 (AUT-05): metodos de acceso y cambio de correo.
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import {
  FalloEnlacesFirebase,
  fijarGeneradorEnlacesFirebase,
  restaurarGeneradorEnlacesFirebase,
} from '../../compartido/enlaces-firebase';
import {
  crearEnvioCorreoMemoria,
  fijarEnvioCorreo,
  restaurarEnvioCorreo,
} from '../../compartido/envio-correo';
import { reiniciarLimites } from '../../compartido/limites';
import { registro } from '../../compartido/registro';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarDirectorioFirebaseDePrueba,
  directorioFirebaseDePrueba,
  instalarDirectorioFirebaseDePrueba,
} from '../../pruebas/directorio-firebase';
import { crearUsuarioDePrueba, limpiarBase } from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import {
  desinstalarVerificadorFirebaseDePrueba,
  instalarVerificadorFirebaseDePrueba,
  verificadorFirebaseDePrueba,
} from '../../pruebas/verificador-firebase';
import { esperarEnviosCorreoPendientes } from './servicio';

const AHORA = new Date('2026-12-23T15:00:00.000Z');
const SEGUNDOS = Math.floor(AHORA.getTime() / 1000);
const UID = 'uid-ana-d139';
const ANTERIOR = 'ana@barlis.test';
const NUEVO = 'ana.nueva@barlis.test';
const OOB = 'OOB-SECRETO-CAMBIO-139';

let correos = crearEnvioCorreoMemoria();
const generarCambio = vi.fn<(actual: string, nuevo: string) => Promise<string | null>>();
let anaId = '';

const cabecera = () => cabeceraDePrueba(tokenDePrueba(anaId));

const tokenReciente = (cambios: { uid?: string; correo?: string; authTime?: number } = {}) =>
  verificadorFirebaseDePrueba.registrar(`tok-${cambios.uid ?? UID}-${cambios.authTime ?? 0}`, {
    uid: cambios.uid ?? UID,
    correo: cambios.correo ?? ANTERIOR,
    correoVerificado: true,
    authTime: cambios.authTime ?? SEGUNDOS,
  });

const metodos = () => request(app).get('/api/v1/usuarios/yo/metodos-acceso').set(cabecera());
const pedirCambio = (cuerpo: Record<string, unknown>) =>
  request(app).post('/api/v1/usuarios/yo/correo').set(cabecera()).send(cuerpo);
const confirmar = () => request(app).post('/api/v1/usuarios/yo/correo/confirmar').set(cabecera());
const canjear = (correo: string) =>
  request(app)
    .post('/api/v1/autenticacion/firebase')
    .send({
      idToken: verificadorFirebaseDePrueba.registrar(`canje-${correo}`, {
        uid: UID,
        correo,
        correoVerificado: true,
      }),
    });
const enBase = () => baseDatos.usuario.findUniqueOrThrow({ where: { id: anaId } });
// Abrir el enlace: Firebase ya tiene el correo nuevo y verificado.
const abrirEnlace = (correo = NUEVO) => directorioFirebaseDePrueba.registrar(UID, correo);

beforeEach(async () => {
  await limpiarBase();
  reiniciarLimites();
  fijarAhora(AHORA);
  correos = crearEnvioCorreoMemoria();
  fijarEnvioCorreo(correos);
  instalarVerificadorFirebaseDePrueba();
  instalarDirectorioFirebaseDePrueba();
  generarCambio.mockReset();
  generarCambio.mockResolvedValue(
    `https://x.firebaseapp.com/__/auth/action?mode=verifyAndChangeEmail&oobCode=${OOB}&apiKey=CLAVE-SECRETA`,
  );
  fijarGeneradorEnlacesFirebase({
    generarEnlaceVerificacion: async () => '',
    generarEnlaceRecuperacion: async () => null,
    generarEnlaceCambioCorreo: generarCambio,
  });
  anaId = (await crearUsuarioDePrueba({ nombre: 'Ana', correo: ANTERIOR, firebaseUid: UID })).id;
  directorioFirebaseDePrueba.registrar(UID, ANTERIOR, ['password']);
});

afterEach(async () => {
  await esperarEnviosCorreoPendientes();
  restaurarEnvioCorreo();
  desinstalarVerificadorFirebaseDePrueba();
  desinstalarDirectorioFirebaseDePrueba();
  restaurarGeneradorEnlacesFirebase();
  restaurarAhora();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('D-139: como entra la cuenta', () => {
  it.each([
    [['password'], true, false],
    [['google.com'], false, true],
    [['password', 'google.com'], true, true],
  ])('%j', async (proveedores, correo, google) => {
    directorioFirebaseDePrueba.registrar(UID, ANTERIOR, proveedores);
    const respuesta = await metodos();
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos).toEqual({ correo, google, correoPorConfirmar: false });
  });

  it('avisa que hay un correo por confirmar sin escribir en la base', async () => {
    abrirEnlace();
    const respuesta = await metodos();
    expect(respuesta.body.datos.correoPorConfirmar).toBe(true);
    expect((await enBase()).correo).toBe(ANTERIOR);
    expect(correos.enviados()).toHaveLength(0);
  });

  it('responde con terminos pendientes, porque Eliminar cuenta lo necesita', async () => {
    await baseDatos.usuario.update({ where: { id: anaId }, data: { versionTerminos: null } });
    expect((await metodos()).status).toBe(200);
  });

  it('sin respuesta de Firebase: 503 y solo el codigo en el registro', async () => {
    const errores = vi.spyOn(registro, 'error');
    directorioFirebaseDePrueba.falloConsulta = true;
    const respuesta = await metodos();
    expect(respuesta.status).toBe(503);
    expect(respuesta.body.error.codigo).toBe('ACCESO_NO_DISPONIBLE');
    const escrito = JSON.stringify(errores.mock.calls);
    expect(escrito).toContain('auth/internal-error');
    expect(escrito).not.toContain(UID);
    expect(escrito).not.toContain(ANTERIOR);
  });

  it('Firebase sin responder: ACCESO_NO_DISPONIBLE a los 5 segundos', async () => {
    const errores = vi.spyOn(registro, 'error');
    vi.spyOn(directorioFirebaseDePrueba, 'consultarCuenta').mockReturnValue(new Promise(() => {}));
    const inicio = performance.now();
    const respuesta = await metodos();
    expect(performance.now() - inicio).toBeGreaterThanOrEqual(4_900);
    expect(respuesta.status).toBe(503);
    expect(respuesta.body.error.codigo).toBe('ACCESO_NO_DISPONIBLE');
    expect(JSON.stringify(errores.mock.calls)).toContain('limite-de-espera');
  }, 15_000);

  it('401 sin sesion en las tres rutas', async () => {
    expect((await request(app).get('/api/v1/usuarios/yo/metodos-acceso')).status).toBe(401);
    expect((await request(app).post('/api/v1/usuarios/yo/correo').send({})).status).toBe(401);
    expect((await request(app).post('/api/v1/usuarios/yo/correo/confirmar')).status).toBe(401);
  });
});

describe('D-139: pedir el cambio de correo', () => {
  it('envia el enlace al correo nuevo, hacia el panel, sin cambiar nada todavia', async () => {
    const respuesta = await pedirCambio({
      idToken: tokenReciente(),
      correoNuevo: ' Ana.Nueva@Barlis.test ',
    });
    expect(respuesta.status).toBe(202);
    expect(respuesta.body.datos).toEqual({ enviado: true });
    await esperarEnviosCorreoPendientes();

    expect(generarCambio).toHaveBeenCalledWith(ANTERIOR, NUEVO);
    const [correo] = correos.enviados();
    expect(correos.enviados()).toHaveLength(1);
    expect(correo!.para).toBe(NUEVO);
    expect(correo!.texto).toContain(
      `${configuracion.URL_PANEL}/accion-cuenta?mode=verifyAndChangeEmail&oobCode=${OOB}`,
    );
    expect(correo!.texto).not.toContain('CLAVE-SECRETA');
    expect((await enBase()).correo).toBe(ANTERIOR);
  });

  it('correo ocupado en la base o en Firebase: la misma respuesta y ningun envio', async () => {
    await crearUsuarioDePrueba({ correo: 'otra@barlis.test' });
    const enBaseOcupado = await pedirCambio({
      idToken: tokenReciente(),
      correoNuevo: 'otra@barlis.test',
    });
    reiniciarLimites();
    generarCambio.mockResolvedValue(null);
    const enFirebase = await pedirCambio({ idToken: tokenReciente(), correoNuevo: NUEVO });
    await esperarEnviosCorreoPendientes();

    for (const respuesta of [enBaseOcupado, enFirebase]) {
      expect(respuesta.status).toBe(202);
      expect(respuesta.body).toEqual({ datos: { enviado: true } });
    }
    expect(generarCambio).toHaveBeenCalledTimes(1);
    expect(correos.enviados()).toHaveLength(0);
  });

  it('un fallo al enviar no cambia la respuesta y solo registra el codigo', async () => {
    const errores = vi.spyOn(registro, 'error');
    generarCambio.mockRejectedValue(new FalloEnlacesFirebase('auth/internal-error'));
    expect((await pedirCambio({ idToken: tokenReciente(), correoNuevo: NUEVO })).status).toBe(202);
    await esperarEnviosCorreoPendientes();
    const escrito = JSON.stringify(errores.mock.calls);
    expect(escrito).toContain('auth/internal-error');
    expect(escrito).not.toContain(NUEVO);
    expect(escrito).not.toContain(UID);
  });

  it('token de mas de 5 minutos, de otra persona o invalido: REAUTENTICACION_REQUERIDA', async () => {
    const idTokens = [
      tokenReciente({ authTime: SEGUNDOS - 301 }),
      tokenReciente({ uid: 'uid-de-otra-persona' }),
      'token-mal-formado',
    ];
    for (const idToken of idTokens) {
      const respuesta = await pedirCambio({ idToken, correoNuevo: NUEVO });
      expect(respuesta.status).toBe(401);
      expect(respuesta.body.error.codigo).toBe('REAUTENTICACION_REQUERIDA');
    }
    expect(
      (
        await pedirCambio({
          idToken: tokenReciente({ authTime: SEGUNDOS - 300 }),
          correoNuevo: NUEVO,
        })
      ).status,
    ).toBe(202);
  });

  it('el mismo correo: 422 en correoNuevo', async () => {
    const respuesta = await pedirCambio({
      idToken: tokenReciente(),
      correoNuevo: 'ANA@barlis.test',
    });
    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.detalles).toEqual([
      { campo: 'correoNuevo', mensaje: 'Ese ya es tu correo' },
    ]);
  });

  it.each([[['google.com']], [['password', 'google.com']]])(
    'cuenta con Google %j: CORREO_NO_CAMBIABLE',
    async (proveedores) => {
      directorioFirebaseDePrueba.registrar(UID, ANTERIOR, proveedores);
      const respuesta = await pedirCambio({ idToken: tokenReciente(), correoNuevo: NUEVO });
      expect(respuesta.status).toBe(409);
      expect(respuesta.body.error.codigo).toBe('CORREO_NO_CAMBIABLE');
    },
  );

  it('422 con correo invalido o campo extra, 403 con terminos pendientes', async () => {
    expect(
      (await pedirCambio({ idToken: tokenReciente(), correoNuevo: 'no-es-correo' })).status,
    ).toBe(422);
    expect(
      (await pedirCambio({ idToken: tokenReciente(), correoNuevo: NUEVO, rol: 'x' })).status,
    ).toBe(422);
    await baseDatos.usuario.update({ where: { id: anaId }, data: { versionTerminos: null } });
    expect((await pedirCambio({ idToken: tokenReciente(), correoNuevo: NUEVO })).status).toBe(403);
  });

  it('un envio por minuto', async () => {
    expect((await pedirCambio({ idToken: tokenReciente(), correoNuevo: NUEVO })).status).toBe(202);
    const segundo = await pedirCambio({ idToken: tokenReciente(), correoNuevo: NUEVO });
    expect(segundo.status).toBe(429);
    expect(segundo.body.error.codigo).toBe('DEMASIADAS_SOLICITUDES');
  });
});

describe('D-139: confirmar el correo nuevo', () => {
  it('antes de abrir el enlace sigue todo igual', async () => {
    const respuesta = await confirmar();
    expect(respuesta.body.datos).toEqual({ correo: ANTERIOR, resultado: 'SIN_CAMBIO' });
  });

  it('un correo sin verificar en Firebase no llega a la base', async () => {
    directorioFirebaseDePrueba.registrar(UID, NUEVO, undefined, false);
    expect((await confirmar()).body.datos.resultado).toBe('SIN_CAMBIO');
    expect((await enBase()).correo).toBe(ANTERIOR);
  });

  it('cambia la base y avisa una sola vez al anterior, sin el correo nuevo completo', async () => {
    abrirEnlace();
    const primera = await confirmar();
    const segunda = await confirmar();
    await esperarEnviosCorreoPendientes();

    expect(primera.body.datos).toEqual({ correo: NUEVO, resultado: 'CAMBIADO' });
    expect(segunda.body.datos).toEqual({ correo: NUEVO, resultado: 'SIN_CAMBIO' });
    expect((await enBase()).correo).toBe(NUEVO);
    expect(correos.enviados()).toHaveLength(1);
    const [aviso] = correos.enviados();
    expect(aviso!.para).toBe(ANTERIOR);
    expect(aviso!.texto).toContain('a•••@barlis.test');
    expect(aviso!.texto + aviso!.html).not.toContain(NUEVO);
    expect(aviso!.html).not.toContain('href=');
  });

  it('confirmado desde otro telefono: el siguiente inicio de sesion pone la base al dia', async () => {
    abrirEnlace();
    const respuesta = await canjear(NUEVO);
    await esperarEnviosCorreoPendientes();
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.usuario.correo).toBe(NUEVO);
    expect(respuesta.body.datos.correoOcupado).toBeUndefined();
    expect((await enBase()).correo).toBe(NUEVO);
    expect(correos.enviados()).toHaveLength(1);
  });

  it('confirmar y dos inicios a la vez: un solo aviso', async () => {
    abrirEnlace();
    const respuestas = await Promise.all([confirmar(), canjear(NUEVO), canjear(NUEVO)]);
    await esperarEnviosCorreoPendientes();
    expect(respuestas.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(correos.enviados()).toHaveLength(1);
  });

  it('un token viejo con el correo anterior no deshace el cambio', async () => {
    abrirEnlace();
    await confirmar();
    const respuesta = await canjear(ANTERIOR);
    expect(respuesta.body.datos.usuario.correo).toBe(NUEVO);
    expect((await enBase()).correo).toBe(NUEVO);
  });

  it('deshacer: la base vuelve al anterior, sin otro aviso ni ciclo', async () => {
    abrirEnlace();
    await confirmar();
    abrirEnlace(ANTERIOR);
    const vuelta = await confirmar();
    const otra = await confirmar();
    const inicio = await canjear(ANTERIOR);
    await esperarEnviosCorreoPendientes();

    expect(vuelta.body.datos).toEqual({ correo: ANTERIOR, resultado: 'CAMBIADO' });
    expect(otra.body.datos.resultado).toBe('SIN_CAMBIO');
    expect(inicio.body.datos.usuario.correo).toBe(ANTERIOR);
    expect(correos.enviados()).toHaveLength(1);
    expect((await enBase()).correoAnteriorHash).toBeNull();
  });

  it('volver al correo anterior pedido desde la app si lleva aviso', async () => {
    abrirEnlace();
    await confirmar();
    await pedirCambio({ idToken: tokenReciente({ correo: NUEVO }), correoNuevo: ANTERIOR });
    abrirEnlace(ANTERIOR);
    await confirmar();
    await esperarEnviosCorreoPendientes();
    expect(correos.enviados().map((c) => c.para)).toEqual([ANTERIOR, ANTERIOR, NUEVO]);
  });

  it('otra cuenta tomo el correo: Firebase vuelve al anterior y no se avisa', async () => {
    await crearUsuarioDePrueba({ correo: NUEVO });
    abrirEnlace();
    const respuesta = await confirmar();
    await esperarEnviosCorreoPendientes();
    expect(respuesta.body.datos).toEqual({ correo: ANTERIOR, resultado: 'OCUPADO' });
    expect(directorioFirebaseDePrueba.restaurados).toEqual([{ uid: UID, correo: ANTERIOR }]);
    expect((await enBase()).correo).toBe(ANTERIOR);
    expect(correos.enviados()).toHaveLength(0);
  });

  it('si no se puede restaurar, inicia sesion igual y reintenta en el siguiente', async () => {
    const errores = vi.spyOn(registro, 'error');
    await crearUsuarioDePrueba({ correo: NUEVO });
    abrirEnlace();
    directorioFirebaseDePrueba.falloRestaurar = true;

    const primero = await canjear(NUEVO);
    expect(primero.status).toBe(200);
    expect(primero.body.datos.correoOcupado).toBe(true);
    expect(primero.body.datos.usuario.correo).toBe(ANTERIOR);
    expect(JSON.stringify(errores.mock.calls)).not.toContain(NUEVO);

    directorioFirebaseDePrueba.falloRestaurar = false;
    const segundo = await canjear(NUEVO);
    expect(segundo.body.datos.correoOcupado).toBe(true);
    expect(directorioFirebaseDePrueba.restaurados).toHaveLength(1);
    expect((await enBase()).correo).toBe(ANTERIOR);
  });

  it('si Firebase se queda sin responder, el inicio de sesion no espera', async () => {
    vi.spyOn(directorioFirebaseDePrueba, 'consultarCuenta').mockReturnValue(new Promise(() => {}));
    const respuesta = await canjear(NUEVO);
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.usuario.correo).toBe(ANTERIOR);
  }, 15_000);

  it('audita el cambio una sola vez, sin ningun correo', async () => {
    abrirEnlace();
    await confirmar();
    await confirmar();
    const filas = await baseDatos.registroAuditoria.findMany({
      where: { accion: 'CAMBIAR_CORREO' },
    });
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ actorId: anaId, despues: { deshacer: false } });
    expect(JSON.stringify(filas)).not.toContain('@');
  });

  it('si Firebase no responde al iniciar sesion, entra con el correo de la base', async () => {
    abrirEnlace();
    directorioFirebaseDePrueba.falloConsulta = true;
    const respuesta = await canjear(NUEVO);
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.usuario.correo).toBe(ANTERIOR);
  });
});
