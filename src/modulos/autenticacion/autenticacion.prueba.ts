// Autenticacion: renovar y cerrar sesion (T1.7, AUT-03, AUT-04, D-17), perfil con membresias
// (T1.8, AUT-08, D-05, D-18), IP del cliente detras de un proxy (D-15) y las rutas de clave propia
// retiradas (T1.30, AUT-06, AUT-07, D-40). Las sesiones se abren con crearSesionDePrueba, igual que
// el canje de Firebase; el canje mismo se prueba en firebase.prueba.ts.
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { VERSION_TERMINOS_VIGENTE } from '../../compartido/contrato';
import { reiniciarLimites } from '../../compartido/limites';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  CLAVE_PRUEBA,
  crearBarberiaDePrueba,
  crearBarberoDePrueba,
  crearSesionDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import {
  desinstalarVerificadorFirebaseDePrueba,
  instalarVerificadorFirebaseDePrueba,
  verificadorFirebaseDePrueba,
} from '../../pruebas/verificador-firebase';

const CORREO_ANA = 'ana@correo.ec';

function crearAna(cambios: { activo?: boolean } = {}) {
  return crearUsuarioDePrueba({
    nombre: 'Ana Pérez',
    correo: CORREO_ANA,
    telefono: '+593991234567',
    ...cambios,
  });
}

beforeEach(async () => {
  await limpiarBase();
  reiniciarLimites();
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

const RUTA_RENOVAR = '/api/v1/autenticacion/renovar';
const RUTA_CERRAR = '/api/v1/autenticacion/cerrar-sesion';

// D-40: la sesion se abre como el canje de Firebase (JWT y TokenRenovacion), sin pasar por la ruta.
async function abrirSesionDe(correo: string, dispositivo?: string) {
  const { id } = await baseDatos.usuario.findUniqueOrThrow({ where: { correo } });
  const sesion = await crearSesionDePrueba({ usuarioId: id, dispositivo });
  return {
    usuario: { id },
    tokenAcceso: sesion.tokenAcceso,
    tokenRenovacion: sesion.tokenRenovacion,
  };
}

function renovar(cuerpo: unknown) {
  return request(app)
    .post(RUTA_RENOVAR)
    .send(cuerpo as object);
}

function cerrarSesion(tokenAcceso: string | undefined, cuerpo: unknown) {
  const peticion = request(app).post(RUTA_CERRAR);
  if (tokenAcceso) peticion.set(cabeceraDePrueba(tokenAcceso));
  return peticion.send(cuerpo as object);
}

function sesionesVigentes(usuarioId: string) {
  return baseDatos.tokenRenovacion.count({ where: { usuarioId, revocadoEn: null } });
}

describe('AUT-04, D-17: POST /api/v1/autenticacion/renovar', () => {
  it('HU-AUT-02: con un token vigente responde 200 con tokens nuevos, sin el usuario', async () => {
    await crearAna();
    const sesion = await abrirSesionDe(CORREO_ANA);

    const respuesta = await renovar({ tokenRenovacion: sesion.tokenRenovacion });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({
      datos: { tokenAcceso: expect.any(String), tokenRenovacion: expect.any(String) },
    });
    expect(respuesta.body.datos.tokenRenovacion).not.toBe(sesion.tokenRenovacion);
    const contenido = jwt.verify(respuesta.body.datos.tokenAcceso, configuracion.JWT_SECRETO, {
      algorithms: ['HS256'],
    });
    if (typeof contenido === 'string') throw new Error('Se esperaba un JWT con contenido');
    expect(contenido.sub).toBe(sesion.usuario.id);
  });

  it('D-03: rota la sesion: revoca la fila anterior y crea otra con el mismo dispositivo y 30 dias nuevos', async () => {
    await crearAna();
    fijarAhora(new Date('2026-11-21T15:00:00Z'));
    const sesion = await abrirSesionDe(CORREO_ANA, 'Pixel 7');

    fijarAhora(new Date('2026-11-25T10:00:00Z'));
    await renovar({ tokenRenovacion: sesion.tokenRenovacion });

    const filas = await baseDatos.tokenRenovacion.findMany({
      where: { usuarioId: sesion.usuario.id },
      orderBy: { creadoEn: 'asc' },
    });
    expect(filas).toHaveLength(2);
    const [anterior, nueva] = filas;
    expect(anterior?.revocadoEn?.toISOString()).toBe('2026-11-25T10:00:00.000Z');
    expect(nueva?.revocadoEn).toBeNull();
    expect(nueva?.dispositivo).toBe('Pixel 7');
    expect(nueva?.expiraEn.toISOString()).toBe('2026-12-25T10:00:00.000Z');
  });

  it('HU-AUT-02: el token anterior ya no sirve y el nuevo si', async () => {
    await crearAna();
    const sesion = await abrirSesionDe(CORREO_ANA);
    const { body } = await renovar({ tokenRenovacion: sesion.tokenRenovacion });

    const conAnterior = await renovar({ tokenRenovacion: sesion.tokenRenovacion });
    const conNuevo = await renovar({ tokenRenovacion: body.datos.tokenRenovacion });

    expect(conAnterior.status).toBe(401);
    expect(conAnterior.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
    expect(conNuevo.status).toBe(200);
  });

  it('D-04: renovar una sesion no toca las demas del usuario', async () => {
    await crearAna();
    const telefono = await abrirSesionDe(CORREO_ANA, 'Pixel 7');
    const tableta = await abrirSesionDe(CORREO_ANA, 'Tableta');

    await renovar({ tokenRenovacion: telefono.tokenRenovacion });

    expect(await sesionesVigentes(telefono.usuario.id)).toBe(2);
    expect((await renovar({ tokenRenovacion: tableta.tokenRenovacion })).status).toBe(200);
  });

  it('D-02: con un token vencido responde 401 AUTENTICACION_REQUERIDA; un milisegundo antes todavia sirve', async () => {
    await crearAna();
    fijarAhora(new Date('2026-11-21T15:00:00Z'));
    const primera = await abrirSesionDe(CORREO_ANA);
    const segunda = await abrirSesionDe(CORREO_ANA);

    fijarAhora(new Date('2026-12-21T14:59:59.999Z'));
    const antes = await renovar({ tokenRenovacion: primera.tokenRenovacion });
    fijarAhora(new Date('2026-12-21T15:00:00.000Z'));
    const justoAlVencer = await renovar({ tokenRenovacion: segunda.tokenRenovacion });

    expect(antes.status).toBe(200);
    expect(justoAlVencer.status).toBe(401);
    expect(justoAlVencer.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
  });

  it('D-02, D-05: vencido, revocado, inexistente e inactivo responden exactamente lo mismo', async () => {
    await crearAna();
    const luis = await crearUsuarioDePrueba({ correo: 'luis@correo.ec' });
    const vencida = await abrirSesionDe(CORREO_ANA);
    const revocada = await abrirSesionDe(CORREO_ANA);
    const inactiva = await abrirSesionDe('luis@correo.ec');
    await baseDatos.tokenRenovacion.updateMany({
      where: { usuarioId: vencida.usuario.id },
      data: { expiraEn: new Date('2020-01-01T00:00:00Z') },
    });
    await cerrarSesion(revocada.tokenAcceso, { tokenRenovacion: revocada.tokenRenovacion });
    await baseDatos.usuario.update({ where: { id: luis.id }, data: { activo: false } });

    const respuestas = await Promise.all([
      renovar({ tokenRenovacion: vencida.tokenRenovacion }),
      renovar({ tokenRenovacion: revocada.tokenRenovacion }),
      renovar({ tokenRenovacion: 'token-que-no-existe' }),
      renovar({ tokenRenovacion: inactiva.tokenRenovacion }),
    ]);

    for (const respuesta of respuestas) {
      expect(respuesta.status).toBe(401);
      expect(respuesta.body).toEqual(respuestas[0]?.body);
    }
    expect(respuestas[0]?.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
  });

  it('D-05: un usuario inactivo no puede renovar y su sesion no rota', async () => {
    await crearAna();
    const sesion = await abrirSesionDe(CORREO_ANA);
    await baseDatos.usuario.update({ where: { id: sesion.usuario.id }, data: { activo: false } });

    const respuesta = await renovar({ tokenRenovacion: sesion.tokenRenovacion });

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
    expect(await baseDatos.tokenRenovacion.count()).toBe(1);
  });

  it('D-17: de cinco renovaciones simultaneas con el mismo token solo una gana', async () => {
    await crearAna();
    const sesion = await abrirSesionDe(CORREO_ANA);

    const respuestas = await Promise.all(
      Array.from({ length: 5 }, () => renovar({ tokenRenovacion: sesion.tokenRenovacion })),
    );

    expect(respuestas.filter((respuesta) => respuesta.status === 200)).toHaveLength(1);
    expect(respuestas.filter((respuesta) => respuesta.status === 401)).toHaveLength(4);
    expect(await sesionesVigentes(sesion.usuario.id)).toBe(1);
    expect(await baseDatos.tokenRenovacion.count()).toBe(2);
  });

  it.each([
    ['sin cuerpo', undefined],
    ['sin token', {}],
    ['el token vacio', { tokenRenovacion: '' }],
    ['un token que no es texto', { tokenRenovacion: 123 }],
    ['un token de mas de 128 caracteres', { tokenRenovacion: 't'.repeat(129) }],
    ['un campo no esperado', { tokenRenovacion: 'abc', usuarioId: 'otro' }],
  ])('D-17: con %s responde 422 DATOS_INVALIDOS', async (_caso, cuerpo) => {
    const respuesta = await renovar(cuerpo);

    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
  });
});

describe('AUT-03, D-17: POST /api/v1/autenticacion/cerrar-sesion', () => {
  it('AUT-03: revoca la sesion del dispositivo y responde 204 sin cuerpo', async () => {
    await crearAna();
    fijarAhora(new Date('2026-11-21T15:00:00Z'));
    const sesion = await abrirSesionDe(CORREO_ANA);

    const respuesta = await cerrarSesion(sesion.tokenAcceso, {
      tokenRenovacion: sesion.tokenRenovacion,
    });

    expect(respuesta.status).toBe(204);
    expect(respuesta.text).toBe('');
    const fila = await baseDatos.tokenRenovacion.findFirstOrThrow();
    expect(fila.revocadoEn?.toISOString()).toBe('2026-11-21T15:00:00.000Z');
  });

  it('HU-AUT-02: despues de cerrar sesion, renovar con ese token pide iniciar sesion', async () => {
    await crearAna();
    const sesion = await abrirSesionDe(CORREO_ANA);
    await cerrarSesion(sesion.tokenAcceso, { tokenRenovacion: sesion.tokenRenovacion });

    const respuesta = await renovar({ tokenRenovacion: sesion.tokenRenovacion });

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
  });

  it('D-04: cierra solo esa sesion; las de otros dispositivos siguen vigentes', async () => {
    await crearAna();
    const telefono = await abrirSesionDe(CORREO_ANA, 'Pixel 7');
    const tableta = await abrirSesionDe(CORREO_ANA, 'Tableta');

    await cerrarSesion(telefono.tokenAcceso, { tokenRenovacion: telefono.tokenRenovacion });

    expect(await sesionesVigentes(telefono.usuario.id)).toBe(1);
    expect((await renovar({ tokenRenovacion: tableta.tokenRenovacion })).status).toBe(200);
  });

  it('SEG-02: sin token de acceso responde 401 y no revoca nada', async () => {
    await crearAna();
    const sesion = await abrirSesionDe(CORREO_ANA);

    const respuesta = await cerrarSesion(undefined, { tokenRenovacion: sesion.tokenRenovacion });

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
    expect(await sesionesVigentes(sesion.usuario.id)).toBe(1);
  });

  it('SEG-02: con el token de acceso vencido responde 401 TOKEN_VENCIDO y no revoca nada', async () => {
    await crearAna();
    const sesion = await abrirSesionDe(CORREO_ANA);

    const respuesta = await cerrarSesion(tokenDePrueba(sesion.usuario.id, -1), {
      tokenRenovacion: sesion.tokenRenovacion,
    });

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('TOKEN_VENCIDO');
    expect(await sesionesVigentes(sesion.usuario.id)).toBe(1);
  });

  it('D-17: con el token de renovacion de otro usuario responde 204 y no lo revoca', async () => {
    await crearAna();
    await crearUsuarioDePrueba({ correo: 'luis@correo.ec' });
    const ana = await abrirSesionDe(CORREO_ANA);
    const luis = await abrirSesionDe('luis@correo.ec');

    const respuesta = await cerrarSesion(ana.tokenAcceso, {
      tokenRenovacion: luis.tokenRenovacion,
    });

    expect(respuesta.status).toBe(204);
    expect(await sesionesVigentes(luis.usuario.id)).toBe(1);
    expect(await sesionesVigentes(ana.usuario.id)).toBe(1);
    expect((await renovar({ tokenRenovacion: luis.tokenRenovacion })).status).toBe(200);
  });

  it('D-17: cerrar dos veces la misma sesion o con un token inexistente responde 204', async () => {
    await crearAna();
    fijarAhora(new Date('2026-11-21T15:00:00Z'));
    const sesion = await abrirSesionDe(CORREO_ANA);
    await cerrarSesion(sesion.tokenAcceso, { tokenRenovacion: sesion.tokenRenovacion });

    fijarAhora(new Date('2026-11-21T16:00:00Z'));
    const otraVez = await cerrarSesion(sesion.tokenAcceso, {
      tokenRenovacion: sesion.tokenRenovacion,
    });
    const inexistente = await cerrarSesion(sesion.tokenAcceso, { tokenRenovacion: 'no-existe' });

    expect(otraVez.status).toBe(204);
    expect(inexistente.status).toBe(204);
    // La fecha de revocacion no cambia al repetir.
    const fila = await baseDatos.tokenRenovacion.findFirstOrThrow();
    expect(fila.revocadoEn?.toISOString()).toBe('2026-11-21T15:00:00.000Z');
  });

  it.each([
    ['sin token', {}],
    ['el token vacio', { tokenRenovacion: '' }],
    ['un campo no esperado', { tokenRenovacion: 'abc', todas: true }],
  ])('D-17: con %s responde 422 DATOS_INVALIDOS', async (_caso, cuerpo) => {
    await crearAna();
    const sesion = await abrirSesionDe(CORREO_ANA);

    const respuesta = await cerrarSesion(sesion.tokenAcceso, cuerpo);

    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
    expect(await sesionesVigentes(sesion.usuario.id)).toBe(1);
  });
});

describe('§10.7: documentacion de renovar y cerrar sesion', () => {
  it('GET /api/v1/documentacion incluye renovar y cerrar sesion', async () => {
    const { body } = await request(app).get('/api/v1/documentacion');

    expect(Object.keys(body.paths['/autenticacion/renovar'].post.responses)).toEqual(
      expect.arrayContaining(['200', '401', '422']),
    );
    const cerrar = body.paths['/autenticacion/cerrar-sesion'].post;
    expect(Object.keys(cerrar.responses)).toEqual(expect.arrayContaining(['204', '401', '422']));
    expect(cerrar.security).toEqual([{ bearer: [] }]);
  });
});

const RUTA_YO = '/api/v1/usuarios/yo';

function consultarYo(usuarioId?: string) {
  const peticion = request(app).get(RUTA_YO);
  if (usuarioId) peticion.set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return peticion;
}

describe('AUT-08, D-18: GET /api/v1/usuarios/yo', () => {
  beforeEach(async () => {
    await escenarioBase();
  });

  it('un cliente recibe su perfil y la lista de membresias vacia', async () => {
    fijarAhora(new Date('2026-11-21T15:00:00Z'));
    const respuesta = await consultarYo(IDS_PRUEBA.cliente);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({
      datos: {
        id: IDS_PRUEBA.cliente,
        nombre: 'Cliente',
        correo: 'cliente@barberly.test',
        telefono: '0991234567',
        urlFoto: null,
        // D-40: el telefono no es nulo.
        perfilCompleto: true,
        terminosVigentes: true,
        versionTerminosVigente: VERSION_TERMINOS_VIGENTE,
        consentimientoIaEn: null,
        pruebasIaRestantes: configuracion.IA_LIMITE_PRUEBATELO_MENSUAL,
        renuevaEn: '2026-12-01T05:00:00.000Z',
        limitesIa: {
          analisisDiarios: configuracion.IA_LIMITE_ANALISIS_DIARIO,
          simulacionesMensuales: configuracion.IA_LIMITE_PRUEBATELO_MENSUAL,
        },
        notificacionesNoLeidas: 0,
        membresias: [],
      },
    });
  });

  it('un propietario ve su membresia sin barberoId', async () => {
    const respuesta = await consultarYo(IDS_PRUEBA.propietario);

    expect(respuesta.body.datos.membresias).toEqual([
      {
        id: expect.any(String),
        rol: 'PROPIETARIO',
        barberoId: null,
        puedeEditarHorario: null,
        barberia: { id: IDS_PRUEBA.barberia, nombre: 'Barberia Centro' },
      },
    ]);
  });

  it('un barbero ve su membresia con el id de su PerfilBarbero (§10.1)', async () => {
    const respuesta = await consultarYo(IDS_PRUEBA.barbero);

    expect(respuesta.body.datos.membresias).toEqual([
      {
        id: expect.any(String),
        rol: 'BARBERO',
        barberoId: IDS_PRUEBA.perfilBarbero,
        puedeEditarHorario: false,
        barberia: { id: IDS_PRUEBA.barberia, nombre: 'Barberia Centro' },
      },
    ]);
  });

  it('AUT-09: con roles en varias barberias las devuelve todas, ordenadas por nombre de barberia', async () => {
    await crearBarberoDePrueba({
      usuarioId: IDS_PRUEBA.propietario,
      barberiaId: IDS_PRUEBA.otraBarberia,
      perfilId: idPrueba(310),
      servicioIds: [IDS_PRUEBA.servicioOtra],
    });
    await crearBarberiaDePrueba({ propietarioId: IDS_PRUEBA.propietario, nombre: 'Alfa Barberia' });

    const { body } = await consultarYo(IDS_PRUEBA.propietario);

    expect(
      body.datos.membresias.map((membresia: { rol: string; barberia: { nombre: string } }) => [
        membresia.barberia.nombre,
        membresia.rol,
      ]),
    ).toEqual([
      ['Alfa Barberia', 'PROPIETARIO'],
      ['Barberia Centro', 'PROPIETARIO'],
      ['Barberia Norte', 'BARBERO'],
    ]);
    expect(body.datos.membresias[2].barberoId).toBe(idPrueba(310));
  });

  it('D-18: no incluye membresias INVITADO ni INACTIVO ni de barberias inactivas', async () => {
    await baseDatos.membresia.createMany({
      data: [
        {
          id: idPrueba(501),
          usuarioId: IDS_PRUEBA.cliente,
          barberiaId: IDS_PRUEBA.barberia,
          rol: 'BARBERO',
          estado: 'INVITADO',
        },
        {
          id: idPrueba(502),
          usuarioId: IDS_PRUEBA.cliente,
          barberiaId: IDS_PRUEBA.otraBarberia,
          rol: 'BARBERO',
          estado: 'INACTIVO',
        },
      ],
    });
    const { barberia } = await crearBarberiaDePrueba({
      propietarioId: IDS_PRUEBA.cliente,
      nombre: 'Barberia Cerrada',
    });
    await baseDatos.barberia.update({ where: { id: barberia.id }, data: { activo: false } });

    const respuesta = await consultarYo(IDS_PRUEBA.cliente);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.membresias).toEqual([]);
  });

  it('RN-28: devuelve la fecha del consentimiento de IA en ISO 8601 UTC', async () => {
    await baseDatos.usuario.update({
      where: { id: IDS_PRUEBA.cliente },
      data: { consentimientoIaEn: new Date('2026-11-20T18:30:00Z') },
    });

    const { body } = await consultarYo(IDS_PRUEBA.cliente);

    expect(body.datos.consentimientoIaEn).toBe('2026-11-20T18:30:00.000Z');
  });

  it('RNF-17: no expone la clave, el estado de la cuenta ni datos de otros usuarios', async () => {
    const { body } = await consultarYo(IDS_PRUEBA.barbero);

    const texto = JSON.stringify(body);
    expect(texto).not.toMatch(/claveHash|activo|estado|usuarioId/);
    expect(texto).not.toMatch(/propietario@barberly\.test|cliente@barberly\.test|barbero\.otra/);
    expect(Object.keys(body.datos.membresias[0].barberia)).toEqual(['id', 'nombre']);
  });

  it('SEG-02: sin token responde 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await consultarYo();

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
  });

  it('D-05: un usuario inactivo con un token vigente responde 401 AUTENTICACION_REQUERIDA', async () => {
    await baseDatos.usuario.update({ where: { id: IDS_PRUEBA.cliente }, data: { activo: false } });

    const respuesta = await consultarYo(IDS_PRUEBA.cliente);

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
  });

  it('D-18: con el token de un usuario que no existe responde 401', async () => {
    const respuesta = await consultarYo(idPrueba(999));

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
  });

  it('D-05: tras desactivar la cuenta, cerrar sesion tambien responde 401', async () => {
    await crearAna();
    const sesion = await abrirSesionDe(CORREO_ANA);
    await baseDatos.usuario.update({ where: { id: sesion.usuario.id }, data: { activo: false } });

    const respuesta = await cerrarSesion(sesion.tokenAcceso, {
      tokenRenovacion: sesion.tokenRenovacion,
    });

    expect(respuesta.status).toBe(401);
  });

  it('§10.7: la documentacion incluye GET /usuarios/yo con token de acceso', async () => {
    const { body } = await request(app).get('/api/v1/documentacion');

    const yo = body.paths['/usuarios/yo'].get;
    expect(Object.keys(yo.responses)).toEqual(expect.arrayContaining(['200', '401']));
    expect(yo.security).toEqual([{ bearer: [] }]);
  });
});

// D-15: antes se probaba con el limite de registro; desde D-40 el limite por IP que queda es el del
// canje de Firebase (FIREBASE_CANJE_LIMITE_POR_IP), con verifyIdToken simulado.
describe('D-15: IP del cliente detras de un proxy', () => {
  const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
  let numeroToken = 0;

  beforeEach(() => {
    instalarVerificadorFirebaseDePrueba();
  });

  afterEach(() => {
    configuracion.PROXIES_CONFIABLES = proxiesOriginales;
    desinstalarVerificadorFirebaseDePrueba();
  });

  function canjearDesde(reenviadoPor: string) {
    numeroToken += 1;
    const idToken = verificadorFirebaseDePrueba.registrar(`token-proxy-${numeroToken}`, {
      uid: `uid-proxy-${numeroToken}`,
      correo: `cliente${numeroToken}@correo.ec`,
      correoVerificado: true,
    });
    return request(app)
      .post('/api/v1/autenticacion/firebase')
      .set('X-Forwarded-For', reenviadoPor)
      .send({ idToken });
  }

  const limite = () => configuracion.FIREBASE_CANJE_LIMITE_POR_IP;

  it('con 1 proxy, cada IP de cliente tiene su propio limite', async () => {
    configuracion.PROXIES_CONFIABLES = 1;

    for (let numero = 1; numero <= limite(); numero += 1) {
      expect((await canjearDesde('203.0.113.1')).status).toBe(200);
    }
    const agotada = await canjearDesde('203.0.113.1');
    const otraIp = await canjearDesde('203.0.113.2');

    expect(agotada.status).toBe(429);
    expect(otraIp.status).toBe(200);
  });

  it('con 1 proxy, una IP inventada por el cliente no salta el limite', async () => {
    configuracion.PROXIES_CONFIABLES = 1;

    // El cliente inventa la parte izquierda; el proxy agrega a la derecha la IP real.
    for (let numero = 1; numero <= limite(); numero += 1) {
      const respuesta = await canjearDesde(`198.51.100.${numero}, 203.0.113.1`);
      expect(respuesta.status).toBe(200);
    }
    const siguiente = await canjearDesde('198.51.100.250, 203.0.113.1');

    expect(siguiente.status).toBe(429);
  });

  it('sin proxies (por defecto), X-Forwarded-For se ignora', async () => {
    configuracion.PROXIES_CONFIABLES = 0;

    for (let numero = 1; numero <= limite(); numero += 1) {
      expect((await canjearDesde(`203.0.113.${numero}`)).status).toBe(200);
    }
    const siguiente = await canjearDesde('203.0.113.250');

    expect(siguiente.status).toBe(429);
  });
});

// T1.30 (D-40): sin clave propia no hay registro, inicio de sesion, cambio ni recuperacion de la
// contrasena en la API; Firebase los cubre. Cada ruta recibe un cuerpo que hoy seria valido, para que
// el rojo muestre el exito actual y no un 422.
describe('AUT-06, AUT-07, D-40: rutas de clave propia retiradas', () => {
  function esperarNoEncontrado(respuesta: request.Response) {
    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(404);
    expect(respuesta.body.error.codigo).toBe('NO_ENCONTRADO');
    expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  }

  it('D-40: POST /autenticacion/registro responde 404 NO_ENCONTRADO y no crea la cuenta', async () => {
    const respuesta = await request(app).post('/api/v1/autenticacion/registro').send({
      nombre: 'Ana Pérez',
      correo: CORREO_ANA,
      telefono: '0991234567',
      clave: CLAVE_PRUEBA,
    });

    esperarNoEncontrado(respuesta);
    expect(await baseDatos.usuario.count()).toBe(0);
    expect(await baseDatos.tokenRenovacion.count()).toBe(0);
  });

  it('D-40: POST /autenticacion/iniciar-sesion responde 404 NO_ENCONTRADO y no abre sesion', async () => {
    await crearAna();

    const respuesta = await request(app)
      .post('/api/v1/autenticacion/iniciar-sesion')
      .send({ correo: CORREO_ANA, clave: CLAVE_PRUEBA });

    esperarNoEncontrado(respuesta);
    expect(await baseDatos.tokenRenovacion.count()).toBe(0);
  });

  // D-81 (T8.71): POST /autenticacion/recuperar-clave vuelve como envio propio de enlace de Firebase
  // hacia /accion-cuenta (202 neutro); se prueba en correos-cuenta.prueba.ts.

  it('AUT-07, D-40: POST /autenticacion/restablecer-clave responde 404 NO_ENCONTRADO', async () => {
    const respuesta = await request(app)
      .post('/api/v1/autenticacion/restablecer-clave')
      .send({ correo: 'nadie@correo.ec', codigo: '123456', claveNueva: 'Navaja2027' });

    esperarNoEncontrado(respuesta);
  });

  it('AUT-06, D-40: PATCH /usuarios/yo/clave responde 404 NO_ENCONTRADO y la clave no cambia', async () => {
    const ana = await crearAna();

    const respuesta = await request(app)
      .patch('/api/v1/usuarios/yo/clave')
      .set(cabeceraDePrueba(tokenDePrueba(ana.id)))
      .send({ claveActual: CLAVE_PRUEBA, claveNueva: 'Navaja2027' });

    esperarNoEncontrado(respuesta);
    const { claveHash } = await baseDatos.usuario.findUniqueOrThrow({ where: { id: ana.id } });
    expect(claveHash).toBe(ana.claveHash);
  });
});
