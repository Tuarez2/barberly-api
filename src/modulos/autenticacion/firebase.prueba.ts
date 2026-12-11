// Acceso con Firebase: POST /api/v1/autenticacion/firebase y perfilCompleto (T1.27, AUT-01, AUT-02,
// D-40, D-02, D-05, D-15). Especificacion: docs/especificaciones/autenticacion.md ("Acceso con
// Firebase", "Sesiones" y criterios D-40) y docs/errores.md. verifyIdToken va simulado con el doble
// de src/pruebas/verificador-firebase.ts: nunca se llama a Firebase.
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { VERSION_TERMINOS_VIGENTE } from '../../compartido/contrato';
import { reiniciarLimites } from '../../compartido/limites';
import { registro } from '../../compartido/registro';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  CLAVE_PRUEBA,
  crearCitaDePrueba,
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
  type MotivoRechazoFirebase,
  verificadorFirebaseDePrueba,
} from '../../pruebas/verificador-firebase';

const RUTA = '/api/v1/autenticacion/firebase';
const RUTA_YO = '/api/v1/usuarios/yo';
const RUTA_RENOVAR = '/api/v1/autenticacion/renovar';
const RUTA_CITAS = '/api/v1/citas';

const UID_ANA = 'firebase-uid-ana-0001';
const UID_OTRO = 'firebase-uid-otro-0002';
const CORREO_ANA = 'ana@correo.ec';
const CORREO_CLIENTE = 'cliente@barberly.test';
const ANA = idPrueba(107);

interface Identidad {
  uid: string;
  correo?: string;
  correoVerificado: boolean;
  nombre?: string;
}

// Cada prueba sale de una IP distinta: no comparte el limite de canjes ni el general de app.ts.
let numeroPrueba = 0;
let ip = '10.40.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

function ipDePrueba(numero: number): string {
  return `10.40.${Math.floor(numero / 250)}.${(numero % 250) + 1}`;
}

let numeroToken = 0;
// Un idToken distinto en cada llamada, que el doble acepta con esa identidad.
function tokenDe(identidad: Partial<Identidad> = {}): string {
  numeroToken += 1;
  return verificadorFirebaseDePrueba.registrar(`eyJhbGciOiJSUzI1NiJ9.prueba-${numeroToken}.firma`, {
    uid: UID_ANA,
    correo: CORREO_ANA,
    correoVerificado: true,
    nombre: 'Ana Pérez',
    ...identidad,
  });
}

function canjear(cuerpo: unknown, desde: string = ip) {
  return request(app)
    .post(RUTA)
    .set('X-Forwarded-For', desde)
    .send(cuerpo as object);
}

// Exige 200 primero: mientras la ruta no exista, el fallo muestra el 404.
async function canjearBien(cuerpo: Record<string, unknown>) {
  const respuesta = await canjear(cuerpo);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as {
    tokenAcceso: string;
    tokenRenovacion: string;
    usuario: Record<string, unknown> & { id: string };
  };
}

function esperarError(respuesta: request.Response, http: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(http);
  expect(respuesta.body.error.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
}

function esperarInvalido(respuesta: request.Response, campo?: string) {
  esperarError(respuesta, 422, 'DATOS_INVALIDOS');
  expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
  if (campo) {
    expect(respuesta.body.error.detalles).toEqual(
      expect.arrayContaining([expect.objectContaining({ campo })]),
    );
  }
}

function consultarYo(tokenAcceso: string) {
  return request(app).get(RUTA_YO).set(cabeceraDePrueba(tokenAcceso));
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  await limpiarBase();
  reiniciarLimites();
  instalarVerificadorFirebaseDePrueba();
  numeroPrueba += 1;
  ip = ipDePrueba(numeroPrueba);
});

afterEach(() => {
  restaurarAhora();
  vi.restoreAllMocks();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  desinstalarVerificadorFirebaseDePrueba();
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('AUT-01, D-40: POST /api/v1/autenticacion/firebase con un correo nuevo', () => {
  it('D-40: con un token verificado responde 200 con los tokens y crea el usuario con telefono nulo y perfilCompleto falso', async () => {
    const respuesta = await canjear({ idToken: tokenDe() });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body).toEqual({
      datos: {
        tokenAcceso: expect.any(String),
        tokenRenovacion: expect.any(String),
        usuario: {
          id: expect.any(String),
          nombre: 'Ana Pérez',
          correo: CORREO_ANA,
          telefono: null,
          urlFoto: null,
          perfilCompleto: false,
          terminosVigentes: false,
          versionTerminosVigente: VERSION_TERMINOS_VIGENTE,
        },
      },
    });
    const usuario = await baseDatos.usuario.findUniqueOrThrow({
      where: { correo: CORREO_ANA },
      include: { membresias: true },
    });
    expect(usuario.id).toBe(respuesta.body.datos.usuario.id);
    expect(usuario.firebaseUid).toBe(UID_ANA);
    expect(usuario.telefono).toBeNull();
    expect(usuario.claveHash).toBeNull();
    expect(usuario.activo).toBe(true);
    expect(usuario.membresias).toHaveLength(0);
    expect(usuario.consentimientoIaEn).toBeNull();
  });

  it('D-40: canjear dos veces el mismo uid no crea otro usuario y abre dos sesiones', async () => {
    const primera = await canjearBien({ idToken: tokenDe() });
    const segunda = await canjearBien({ idToken: tokenDe() });

    expect(segunda.usuario.id).toBe(primera.usuario.id);
    expect(segunda.tokenRenovacion).not.toBe(primera.tokenRenovacion);
    expect(await baseDatos.usuario.count()).toBe(1);
    expect(await baseDatos.tokenRenovacion.count()).toBe(2);
  });

  it('D-40: guarda el correo del token en minusculas', async () => {
    const datos = await canjearBien({ idToken: tokenDe({ correo: 'Ana@Correo.EC' }) });

    expect(datos.usuario.correo).toBe(CORREO_ANA);
    const usuario = await baseDatos.usuario.findUniqueOrThrow({ where: { firebaseUid: UID_ANA } });
    expect(usuario.correo).toBe(CORREO_ANA);
  });

  it('D-40, D-75: sin nombre en el token limpia la parte local del correo (quita puntos y numeros)', async () => {
    const datos = await canjearBien({
      idToken: tokenDe({ nombre: undefined, correo: 'cristhian.tuarez99@correo.ec' }),
    });

    expect(datos.usuario.nombre).toBe('cristhiantuarez');
  });

  it('D-40, D-75: limpia emojis, numeros y espacios repetidos del displayName de Google sin fallar', async () => {
    const datos = await canjearBien({
      idToken: tokenDe({ nombre: '  Juan 😊   Pérez 99!  ' }),
    });

    expect(datos.usuario.nombre).toBe('Juan Pérez');
  });

  it('D-40, D-75: normaliza NFD a NFC y convierte apostrofo tipografico (U+2019) en el nombre inicial', async () => {
    const datos = await canjearBien({
      idToken: tokenDe({ nombre: 'Jose\u0301 O\u2019Connor 99' }),
    });

    expect(datos.usuario.nombre).toBe("José O'Connor");
  });

  it('D-40, D-75: si ni el nombre ni el correo dejan un nombre valido usa "Cliente"', async () => {
    const datos = await canjearBien({
      idToken: tokenDe({ nombre: '12345 😊', correo: '9999@correo.ec' }),
    });

    expect(datos.usuario.nombre).toBe('Cliente');
    expect(datos.usuario.perfilCompleto).toBe(false);
  });

  it('D-40, D-75: recorta palabras a 20 y total a 50 caracteres en un nombre largo del token', async () => {
    const largo = `${'A'.repeat(25)} ${'B'.repeat(25)} ${'C'.repeat(25)}`;
    const datos = await canjearBien({ idToken: tokenDe({ nombre: largo }) });

    const esperado = `${'A'.repeat(20)} ${'B'.repeat(20)} ${'C'.repeat(8)}`;
    expect(esperado).toHaveLength(50);
    expect(datos.usuario.nombre).toBe(esperado);
    const usuario = await baseDatos.usuario.findUniqueOrThrow({ where: { firebaseUid: UID_ANA } });
    expect(usuario.nombre).toBe(esperado);
  });

  it('D-75: un usuario ya guardado con nombre antiguo fuera de regla sigue entrando sin revalidar', async () => {
    await escenarioBase();
    await baseDatos.usuario.update({
      where: { id: IDS_PRUEBA.cliente },
      data: { nombre: 'cristhian.tuarez99' },
    });

    const datos = await canjearBien({
      idToken: tokenDe({ uid: UID_OTRO, correo: CORREO_CLIENTE, nombre: 'Otro' }),
    });

    expect(datos.usuario.id).toBe(IDS_PRUEBA.cliente);
    expect(datos.usuario.nombre).toBe('cristhian.tuarez99');
  });

  it('D-03: el token de acceso es un JWT de 15 minutos con el id del usuario', async () => {
    const datos = await canjearBien({ idToken: tokenDe() });

    const contenido = jwt.verify(datos.tokenAcceso, configuracion.JWT_SECRETO, {
      algorithms: ['HS256'],
    });
    if (typeof contenido === 'string') throw new Error('Se esperaba un JWT con contenido');
    expect(contenido.sub).toBe(datos.usuario.id);
    expect((contenido.exp ?? 0) - (contenido.iat ?? 0)).toBe(
      configuracion.TOKEN_ACCESO_MINUTOS * 60,
    );
  });

  it('D-03, D-04: abre una sesion de 30 dias con el token de renovacion guardado como hash', async () => {
    fijarAhora(new Date('2026-11-29T15:00:00Z'));

    const datos = await canjearBien({ idToken: tokenDe(), dispositivo: 'Pixel 7' });

    expect(await baseDatos.tokenRenovacion.count()).toBe(1);
    const sesion = await baseDatos.tokenRenovacion.findFirstOrThrow();
    expect(sesion.usuarioId).toBe(datos.usuario.id);
    expect(sesion.tokenHash).not.toBe(datos.tokenRenovacion);
    expect(sesion.tokenHash).toHaveLength(64);
    expect(sesion.expiraEn.toISOString()).toBe('2026-12-29T15:00:00.000Z');
    expect(sesion.revocadoEn).toBeNull();
    expect(sesion.dispositivo).toBe('Pixel 7');
  });

  it('D-40: los tokens del canje sirven para GET /usuarios/yo y para renovar', async () => {
    const datos = await canjearBien({ idToken: tokenDe() });

    const yo = await consultarYo(datos.tokenAcceso);
    const renovada = await request(app)
      .post(RUTA_RENOVAR)
      .send({ tokenRenovacion: datos.tokenRenovacion });

    expect(yo.status).toBe(200);
    expect(yo.body.datos.id).toBe(datos.usuario.id);
    expect(renovada.status).toBe(200);
  });

  it('RNF-17: la respuesta no expone firebaseUid, claveHash, tokenHash ni el idToken', async () => {
    const idToken = tokenDe();

    const respuesta = await canjear({ idToken });

    expect(respuesta.status).toBe(200);
    const texto = JSON.stringify(respuesta.body);
    expect(texto).not.toMatch(/firebaseUid|claveHash|tokenHash|activo/);
    expect(texto).not.toContain(UID_ANA);
    expect(texto).not.toContain(idToken);
  });
});

describe('AUT-02, D-40: vinculacion por correo con un usuario existente', () => {
  beforeEach(async () => {
    await escenarioBase();
  });

  it('D-40: vincula al usuario sin firebaseUid y conserva su id, sus datos y sus citas', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      iniciaEn: new Date('2026-12-15T15:00:00Z'),
    });
    const usuariosAntes = await baseDatos.usuario.count();

    const datos = await canjearBien({
      idToken: tokenDe({ uid: UID_OTRO, correo: 'Cliente@Barberly.TEST', nombre: 'Otro' }),
    });

    expect(datos.usuario).toEqual({
      id: IDS_PRUEBA.cliente,
      nombre: 'Cliente',
      correo: CORREO_CLIENTE,
      telefono: '0991234567',
      urlFoto: null,
      perfilCompleto: true,
      terminosVigentes: true,
      versionTerminosVigente: VERSION_TERMINOS_VIGENTE,
    });
    const cliente = await baseDatos.usuario.findUniqueOrThrow({
      where: { id: IDS_PRUEBA.cliente },
    });
    expect(cliente.firebaseUid).toBe(UID_OTRO);
    expect(await baseDatos.usuario.count()).toBe(usuariosAntes);
    const citaDespues = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } });
    expect(citaDespues.clienteId).toBe(IDS_PRUEBA.cliente);
  });

  it('D-40: el barbero vinculado conserva su membresia y la ve en GET /usuarios/yo', async () => {
    const datos = await canjearBien({
      idToken: tokenDe({ uid: UID_OTRO, correo: 'barbero@barberly.test' }),
    });

    expect(datos.usuario.id).toBe(IDS_PRUEBA.barbero);
    const yo = await consultarYo(datos.tokenAcceso);
    expect(yo.body.datos.membresias).toEqual([
      {
        id: expect.any(String),
        rol: 'BARBERO',
        barberoId: IDS_PRUEBA.perfilBarbero,
        puedeEditarHorario: false,
        barberia: { id: IDS_PRUEBA.barberia, nombre: 'Barberia Centro' },
      },
    ]);
  });

  it('D-40: busca primero por firebaseUid; un canje posterior del mismo uid no crea otro usuario', async () => {
    await canjearBien({ idToken: tokenDe({ uid: UID_OTRO, correo: CORREO_CLIENTE }) });
    const usuariosAntes = await baseDatos.usuario.count();

    const datos = await canjearBien({
      idToken: tokenDe({ uid: UID_OTRO, correo: 'cliente.nuevo@correo.ec' }),
    });

    expect(datos.usuario.id).toBe(IDS_PRUEBA.cliente);
    expect(await baseDatos.usuario.count()).toBe(usuariosAntes);
  });

  it('PO-06: el cliente vinculado ve su cita de Centro y la de otra clienta en otra barberia responde 404', async () => {
    await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana.norte@correo.ec' });
    const propia = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      iniciaEn: new Date('2026-12-15T15:00:00Z'),
    });
    const ajena = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.otraBarberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarberoOtra,
      servicioId: IDS_PRUEBA.servicioOtra,
      clienteId: ANA,
      iniciaEn: new Date('2026-12-15T15:00:00Z'),
    });

    const datos = await canjearBien({
      idToken: tokenDe({ uid: UID_OTRO, correo: CORREO_CLIENTE }),
    });
    const control = await request(app)
      .get(`${RUTA_CITAS}/${propia.id}`)
      .set(cabeceraDePrueba(datos.tokenAcceso));
    const otra = await request(app)
      .get(`${RUTA_CITAS}/${ajena.id}`)
      .set(cabeceraDePrueba(datos.tokenAcceso));

    expect(control.status).toBe(200);
    esperarError(otra, 404, 'NO_ENCONTRADO');
  });
});

describe('D-40: CORREO_NO_VERIFICADO (403)', () => {
  it('con un correo nuevo sin verificar no crea el usuario ni la sesion', async () => {
    const respuesta = await canjear({ idToken: tokenDe({ correoVerificado: false }) });

    esperarError(respuesta, 403, 'CORREO_NO_VERIFICADO');
    expect(await baseDatos.usuario.count()).toBe(0);
    expect(await baseDatos.tokenRenovacion.count()).toBe(0);
  });

  it('sin correo en el token no crea el usuario ni la sesion', async () => {
    const respuesta = await canjear({
      idToken: tokenDe({ correo: undefined, correoVerificado: false }),
    });

    esperarError(respuesta, 403, 'CORREO_NO_VERIFICADO');
    expect(await baseDatos.usuario.count()).toBe(0);
    expect(await baseDatos.tokenRenovacion.count()).toBe(0);
  });

  it('sin correo en el token, aunque diga verificado, no crea el usuario', async () => {
    const respuesta = await canjear({ idToken: tokenDe({ correo: undefined }) });

    esperarError(respuesta, 403, 'CORREO_NO_VERIFICADO');
    expect(await baseDatos.usuario.count()).toBe(0);
  });

  it('con el correo de un usuario existente sin verificar no lo vincula', async () => {
    await escenarioBase();
    const usuariosAntes = await baseDatos.usuario.count();

    const respuesta = await canjear({
      idToken: tokenDe({ uid: UID_OTRO, correo: CORREO_CLIENTE, correoVerificado: false }),
    });

    esperarError(respuesta, 403, 'CORREO_NO_VERIFICADO');
    const cliente = await baseDatos.usuario.findUniqueOrThrow({
      where: { id: IDS_PRUEBA.cliente },
    });
    expect(cliente.firebaseUid).toBeNull();
    expect(await baseDatos.usuario.count()).toBe(usuariosAntes);
    expect(await baseDatos.tokenRenovacion.count()).toBe(0);
  });

  it('un usuario ya vinculado con un token sin correo verificado no abre sesion', async () => {
    await crearUsuarioDePrueba({ correo: CORREO_ANA, firebaseUid: UID_ANA });

    const respuesta = await canjear({ idToken: tokenDe({ correoVerificado: false }) });

    esperarError(respuesta, 403, 'CORREO_NO_VERIFICADO');
    expect(await baseDatos.tokenRenovacion.count()).toBe(0);
  });
});

describe('D-40: CORREO_REGISTRADO (409)', () => {
  it('con un correo ya vinculado con otro firebaseUid no vincula, no crea ni abre sesion', async () => {
    const existente = await crearUsuarioDePrueba({ correo: CORREO_ANA, firebaseUid: UID_OTRO });

    const respuesta = await canjear({
      idToken: tokenDe({ uid: UID_ANA, correo: 'ANA@correo.ec' }),
    });

    esperarError(respuesta, 409, 'CORREO_REGISTRADO');
    const despues = await baseDatos.usuario.findUniqueOrThrow({ where: { id: existente.id } });
    expect(despues.firebaseUid).toBe(UID_OTRO);
    expect(await baseDatos.usuario.count()).toBe(1);
    expect(await baseDatos.tokenRenovacion.count()).toBe(0);
  });
});

describe('D-02, D-05: AUTENTICACION_REQUERIDA (401) sin distinguir la causa', () => {
  const MOTIVOS: MotivoRechazoFirebase[] = ['mal-formado', 'vencido', 'otro-proyecto', 'revocado'];

  it.each(MOTIVOS)('un token %s responde 401 y no crea nada', async (motivo) => {
    const idToken = verificadorFirebaseDePrueba.rechazar(`token-${motivo}`, motivo);

    const respuesta = await canjear({ idToken });

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
    expect(verificadorFirebaseDePrueba.verificados).toEqual([idToken]);
    expect(await baseDatos.usuario.count()).toBe(0);
    expect(await baseDatos.tokenRenovacion.count()).toBe(0);
  });

  it('todas las causas responden el mismo cuerpo, igual que un token desconocido', async () => {
    const cuerpos = [];
    for (const motivo of MOTIVOS) {
      const idToken = verificadorFirebaseDePrueba.rechazar(`token-${motivo}`, motivo);
      cuerpos.push((await canjear({ idToken })).body);
    }
    const desconocido = await canjear({ idToken: 'token-que-nadie-registro' });

    expect(desconocido.status).toBe(401);
    for (const cuerpo of cuerpos) expect(cuerpo).toEqual(desconocido.body);
  });

  it('D-05: un usuario vinculado e inactivo recibe la misma respuesta y no abre sesion', async () => {
    await crearUsuarioDePrueba({ correo: CORREO_ANA, firebaseUid: UID_ANA, activo: false });
    const invalido = await canjear({ idToken: 'token-que-nadie-registro' });

    const respuesta = await canjear({ idToken: tokenDe() });

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
    expect(respuesta.body).toEqual(invalido.body);
    expect(await baseDatos.tokenRenovacion.count()).toBe(0);
  });

  it('D-05: un usuario inactivo sin firebaseUid que coincide por correo recibe 401 y no se crea otro', async () => {
    await crearUsuarioDePrueba({ correo: CORREO_ANA, activo: false });

    const respuesta = await canjear({ idToken: tokenDe() });

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
    expect(await baseDatos.usuario.count()).toBe(1);
    expect(await baseDatos.tokenRenovacion.count()).toBe(0);
  });
});

describe('D-40, D-14: validaciones del cuerpo (DATOS_INVALIDOS 422)', () => {
  it('con un campo extra', async () => {
    esperarInvalido(await canjear({ idToken: tokenDe(), clave: CLAVE_PRUEBA }));
  });

  it('sin idToken', async () => {
    esperarInvalido(await canjear({ dispositivo: 'Pixel 7' }), 'idToken');
  });

  it('con el cuerpo vacio', async () => {
    esperarInvalido(await canjear({}), 'idToken');
  });

  it('con idToken vacio', async () => {
    esperarInvalido(await canjear({ idToken: '' }), 'idToken');
  });

  it('con idToken que no es texto', async () => {
    esperarInvalido(await canjear({ idToken: 12345 }), 'idToken');
  });

  it('con idToken de 4097 caracteres', async () => {
    const idToken = verificadorFirebaseDePrueba.registrar('x'.repeat(4097), {
      uid: UID_ANA,
      correo: CORREO_ANA,
      correoVerificado: true,
    });
    esperarInvalido(await canjear({ idToken }), 'idToken');
  });

  it('D-04: con dispositivo de 101 caracteres', async () => {
    esperarInvalido(
      await canjear({ idToken: tokenDe(), dispositivo: 'x'.repeat(101) }),
      'dispositivo',
    );
  });

  it('no llama al verificador, no crea el usuario ni la sesion', async () => {
    await canjear({ idToken: tokenDe(), extra: true });
    await canjear({ idToken: '' });

    expect(verificadorFirebaseDePrueba.verificados).toEqual([]);
    expect(await baseDatos.usuario.count()).toBe(0);
    expect(await baseDatos.tokenRenovacion.count()).toBe(0);
  });

  it('limite: acepta un idToken de exactamente 4096 caracteres', async () => {
    const idToken = verificadorFirebaseDePrueba.registrar('y'.repeat(4096), {
      uid: UID_ANA,
      correo: CORREO_ANA,
      correoVerificado: true,
    });

    await canjearBien({ idToken });
  });

  it('AUT-01, D-40, §11.4: un token verificado con correo de 121 caracteres no crea el usuario', async () => {
    const dominio = '@correo.ec';
    const correo = `${'a'.repeat(121 - dominio.length)}${dominio}`;
    expect(correo).toHaveLength(121);

    const respuesta = await canjear({ idToken: tokenDe({ correo }) });

    esperarInvalido(respuesta);
    expect(await baseDatos.usuario.count()).toBe(0);
    expect(await baseDatos.tokenRenovacion.count()).toBe(0);
  });

  it('limite: acepta un token verificado con correo de exactamente 120 caracteres', async () => {
    const dominio = '@correo.ec';
    const correo = `${'a'.repeat(120 - dominio.length)}${dominio}`;

    const datos = await canjearBien({ idToken: tokenDe({ correo }) });

    expect(datos.usuario.correo).toBe(correo);
  });

  it('acepta el canje sin dispositivo', async () => {
    await canjearBien({ idToken: tokenDe() });

    const sesion = await baseDatos.tokenRenovacion.findFirstOrThrow();
    expect(sesion.dispositivo).toBeNull();
  });
});

describe('D-15, D-40: limite de canjes por IP', () => {
  function limite(): number {
    const valor: unknown = configuracion.FIREBASE_CANJE_LIMITE_POR_IP;
    expect(valor, 'FIREBASE_CANJE_LIMITE_POR_IP en la configuracion Zod').toEqual(
      expect.any(Number),
    );
    return valor as number;
  }

  it('al pasar el limite responde 429 DEMASIADAS_SOLICITUDES sin llamar al verificador', async () => {
    const maximo = limite();
    for (let numero = 1; numero <= maximo; numero += 1) {
      await canjearBien({ idToken: tokenDe() });
    }

    const siguiente = await canjear({ idToken: tokenDe() });

    esperarError(siguiente, 429, 'DEMASIADAS_SOLICITUDES');
    expect(verificadorFirebaseDePrueba.verificados).toHaveLength(maximo);
    expect(await baseDatos.tokenRenovacion.count()).toBe(maximo);
  });

  it('cuenta tambien las solicitudes rechazadas (422 y 401)', async () => {
    const maximo = limite();
    for (let numero = 1; numero <= maximo; numero += 1) {
      const cuerpo = numero % 2 === 0 ? { idToken: '' } : { idToken: `desconocido-${numero}` };
      const respuesta = await canjear(cuerpo);
      expect([401, 422]).toContain(respuesta.status);
    }

    const siguiente = await canjear({ idToken: tokenDe() });

    esperarError(siguiente, 429, 'DEMASIADAS_SOLICITUDES');
    expect(await baseDatos.usuario.count()).toBe(0);
  });

  it('D-15: otra IP de cliente tiene su propio limite', async () => {
    const maximo = limite();
    for (let numero = 1; numero <= maximo; numero += 1) {
      await canjearBien({ idToken: tokenDe() });
    }

    const agotada = await canjear({ idToken: tokenDe() });
    const otraIp = await canjear({ idToken: tokenDe() }, ipDePrueba(numeroPrueba + 5_000));

    expect(agotada.status).toBe(429);
    expect(otraIp.status).toBe(200);
  });
});

describe('D-40: concurrencia', () => {
  it('dos canjes simultaneos de un uid nuevo crean un solo usuario y los dos abren sesion', async () => {
    verificadorFirebaseDePrueba.demorar(20);

    const respuestas = await Promise.all([
      canjear({ idToken: tokenDe() }),
      canjear({ idToken: tokenDe() }),
    ]);

    for (const respuesta of respuestas) {
      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    }
    const [primera, segunda] = respuestas;
    expect(primera?.body.datos.usuario.id).toBe(segunda?.body.datos.usuario.id);
    expect(await baseDatos.usuario.count()).toBe(1);
    expect(await baseDatos.tokenRenovacion.count()).toBe(2);
  });

  it('AUT-02, D-40: dos canjes simultaneos de un uid nuevo con el correo de un usuario sin firebaseUid lo vinculan una sola vez', async () => {
    await escenarioBase();
    const usuariosAntes = await baseDatos.usuario.count();
    verificadorFirebaseDePrueba.demorar(20);

    const respuestas = await Promise.all([
      canjear({ idToken: tokenDe({ uid: UID_OTRO, correo: CORREO_CLIENTE }) }),
      canjear({ idToken: tokenDe({ uid: UID_OTRO, correo: CORREO_CLIENTE }) }),
    ]);

    for (const respuesta of respuestas) {
      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
      expect(respuesta.body.datos.usuario.id).toBe(IDS_PRUEBA.cliente);
    }
    expect(await baseDatos.usuario.count()).toBe(usuariosAntes);
    expect(await baseDatos.usuario.count({ where: { correo: CORREO_CLIENTE } })).toBe(1);
    const cliente = await baseDatos.usuario.findUniqueOrThrow({
      where: { id: IDS_PRUEBA.cliente },
    });
    expect(cliente.firebaseUid).toBe(UID_OTRO);
    expect(await baseDatos.tokenRenovacion.count()).toBe(2);
  });
});

describe('D-40: perfilCompleto en GET /api/v1/usuarios/yo', () => {
  it('un usuario creado por el canje tiene perfilCompleto falso y telefono nulo', async () => {
    const datos = await canjearBien({ idToken: tokenDe() });

    const yo = await consultarYo(datos.tokenAcceso);

    expect(yo.status).toBe(200);
    expect(yo.body.datos).toMatchObject({ telefono: null, perfilCompleto: false });
  });

  it('AUT-05: al completar el telefono con PATCH /usuarios/yo (con terminos vigentes) pasa a perfilCompleto verdadero', async () => {
    const datos = await canjearBien({ idToken: tokenDe(), aceptarTerminos: true });

    const edicion = await request(app)
      .patch(RUTA_YO)
      .set(cabeceraDePrueba(datos.tokenAcceso))
      .send({ telefono: '0991234567' });
    const yo = await consultarYo(datos.tokenAcceso);

    expect(edicion.status).toBe(200);
    expect(yo.body.datos).toMatchObject({
      telefono: '+593991234567',
      perfilCompleto: true,
      terminosVigentes: true,
    });
  });

  it('un usuario con telefono tiene perfilCompleto verdadero', async () => {
    const usuario = await crearUsuarioDePrueba({ correo: CORREO_ANA });

    const yo = await consultarYo(tokenDePrueba(usuario.id));

    expect(yo.body.datos.perfilCompleto).toBe(true);
  });

  it('un usuario sin telefono creado directo en la base tiene perfilCompleto falso', async () => {
    const usuario = await crearUsuarioDePrueba({ correo: CORREO_ANA, telefono: null });

    const yo = await consultarYo(tokenDePrueba(usuario.id));

    expect(yo.status).toBe(200);
    expect(yo.body.datos.perfilCompleto).toBe(false);
  });

  it('RNF-17: GET /usuarios/yo no expone firebaseUid', async () => {
    const datos = await canjearBien({ idToken: tokenDe() });

    const yo = await consultarYo(datos.tokenAcceso);

    expect(JSON.stringify(yo.body)).not.toMatch(/firebaseUid/);
    expect(JSON.stringify(yo.body)).not.toContain(UID_ANA);
  });
});

describe('RNF-17, D-40: el idToken nunca se registra', () => {
  const NIVELES = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const;

  // Captura todo lo que se registra, sin escribirlo.
  function espiarRegistro(): unknown[][] {
    const llamadas: unknown[][] = [];
    for (const nivel of NIVELES) {
      vi.spyOn(registro, nivel).mockImplementation((...argumentos: unknown[]) => {
        llamadas.push(argumentos);
      });
    }
    return llamadas;
  }

  function serializar(valor: unknown): string {
    return JSON.stringify(valor, (_clave, dato: unknown) =>
      dato instanceof Error ? { nombre: dato.name, mensaje: dato.message, pila: dato.stack } : dato,
    );
  }

  it('ni en los logs ni en la auditoria, en el canje exitoso ni en los rechazados', async () => {
    const llamadas = espiarRegistro();
    const exitoso = tokenDe();
    const sinVerificar = tokenDe({
      uid: UID_OTRO,
      correo: 'otro@correo.ec',
      correoVerificado: false,
    });
    const vencido = verificadorFirebaseDePrueba.rechazar('eyJ.vencido-secreto.firma', 'vencido');
    const largo = 'z'.repeat(4097);

    await canjearBien({ idToken: exitoso });
    expect((await canjear({ idToken: sinVerificar })).status).toBe(403);
    expect((await canjear({ idToken: vencido })).status).toBe(401);
    expect((await canjear({ idToken: largo })).status).toBe(422);
    await new Promise((resolver) => setImmediate(resolver));

    const auditoria = await baseDatos.registroAuditoria.findMany();
    for (const texto of [serializar(llamadas), serializar(auditoria)]) {
      for (const idToken of [exitoso, sinVerificar, vencido, largo]) {
        expect(texto).not.toContain(idToken);
      }
      expect(texto).not.toContain(UID_ANA);
      expect(texto).not.toContain(UID_OTRO);
    }
  });
});

describe('§10.7: documentacion del canje de Firebase', () => {
  it('GET /api/v1/documentacion incluye POST /autenticacion/firebase con sus respuestas', async () => {
    const { body } = await request(app).get('/api/v1/documentacion');

    expect(body.paths['/autenticacion/firebase']?.post?.responses).toEqual(
      expect.objectContaining({
        200: expect.anything(),
        401: expect.anything(),
        403: expect.anything(),
        409: expect.anything(),
        422: expect.anything(),
        429: expect.anything(),
      }),
    );
  });
});
