// Invitaciones del usuario autenticado: GET /invitaciones/mias y PATCH /invitaciones/:id (T2.5,
// ADM-04, CU-20, HU-ADM-03, D-06, D-40, D-45). Especificacion: docs/especificaciones/autenticacion.md
// ("Invitaciones" y sus criterios) y administracion.md (Modelo: Invitacion).
// - <invitacion>: { id, rol, estado, barberia: { id, nombre } }; id es el de la Membresia.
// - GET: 200 { datos: [<invitacion>] } con las INVITADO del usuario en barberias activas, por nombre.
// - PATCH { respuesta: "ACEPTAR" | "RECHAZAR" } → 200 { datos: { id, rol, estado, barberia,
//   barberoId } }. Ajena, inexistente, no INVITADO o de barberia inactiva: NO_ENCONTRADO (D-06).
//   ACEPTAR crea PerfilBarbero (nombreVisible = nombre, puedeEditarHorario falso, sin servicios) o
//   reutiliza el existente; RECHAZAR deja INACTIVO. Ambas se auditan.
// Fuera de esta tarea: el recalculo de `publicada` al aceptar (T2.7).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { reiniciarLimites } from '../../compartido/limites';
import {
  crearBarberiaDePrueba,
  crearBarberoDePrueba,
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

const RUTA = '/api/v1/invitaciones';
const RUTA_YO = '/api/v1/usuarios/yo';

const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const SUR = idPrueba(203); // activa, propietaria de Norte
const CERRADA = idPrueba(204); // activo falso
const PROPIETARIO = IDS_PRUEBA.propietario; // Centro: el que invita
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra; // Norte, sin invitaciones
const CLIENTE = IDS_PRUEBA.cliente; // "Cliente", sin firebaseUid
const CORREO_CLIENTE = 'cliente@barberly.test';

// Invitaciones del cliente.
const INV_CENTRO = idPrueba(611);
const INV_SUR = idPrueba(612);
const INV_CERRADA = idPrueba(613);
// El cliente tambien es barbero ACTIVO de Norte (no es una invitacion).
const PERFIL_CLIENTE_NORTE = idPrueba(320);

// Otro invitado de Centro.
const USUARIO_DIEGO = idPrueba(107);
const INV_DIEGO = idPrueba(614);

// Barbero INACTIVO de Centro con PerfilBarbero, reinvitado (D-06).
const USUARIO_MARIO = idPrueba(108);
const PERFIL_MARIO = idPrueba(304);

interface Invitacion {
  id: string;
  rol: 'PROPIETARIO' | 'BARBERO';
  estado: 'INVITADO' | 'ACTIVO' | 'INACTIVO';
  barberia: { id: string; nombre: string };
}

const invitacionCentro: Invitacion = {
  id: INV_CENTRO,
  rol: 'BARBERO',
  estado: 'INVITADO',
  barberia: { id: CENTRO, nombre: 'Barberia Centro' },
};
const invitacionSur: Invitacion = {
  id: INV_SUR,
  rol: 'BARBERO',
  estado: 'INVITADO',
  barberia: { id: SUR, nombre: 'Barberia Sur' },
};

function listarMias(usuarioId: string = CLIENTE) {
  return request(app)
    .get(`${RUTA}/mias`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}

function responder(id: string, cuerpo: unknown, usuarioId: string = CLIENTE) {
  return request(app)
    .patch(`${RUTA}/${id}`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo as object);
}

// Exigen el exito primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function listarMiasBien(usuarioId: string = CLIENTE): Promise<Invitacion[]> {
  const respuesta = await listarMias(usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  expect(Object.keys(respuesta.body)).toEqual(['datos']);
  return respuesta.body.datos as Invitacion[];
}

async function responderBien(id: string, respuesta: 'ACEPTAR' | 'RECHAZAR', usuarioId = CLIENTE) {
  const resultado = await responder(id, { respuesta }, usuarioId);
  expect(resultado.status, JSON.stringify(resultado.body)).toBe(200);
  expect(Object.keys(resultado.body)).toEqual(['datos']);
  return resultado.body.datos as Invitacion & { barberoId: string | null };
}

const todasLasMembresias = () =>
  baseDatos.membresia.findMany({ orderBy: [{ barberiaId: 'asc' }, { usuarioId: 'asc' }] });
const todosLosPerfiles = () => baseDatos.perfilBarbero.findMany({ orderBy: { id: 'asc' } });
const auditorias = () => baseDatos.registroAuditoria.findMany({ orderBy: { creadoEn: 'asc' } });

async function fotografia() {
  return {
    membresias: await todasLasMembresias(),
    perfiles: await todosLosPerfiles(),
    barberias: await baseDatos.barberia.findMany({ orderBy: { id: 'asc' } }),
  };
}
async function esperarSinCambios(antes: Awaited<ReturnType<typeof fotografia>>) {
  expect(await fotografia()).toEqual(antes);
  expect(await auditorias()).toEqual([]);
}

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error?.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}

function esperarInvalido(respuesta: request.Response, campo?: string) {
  esperarError(respuesta, 422, 'DATOS_INVALIDOS');
  expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
  if (campo) {
    expect(respuesta.body.error.detalles).toEqual(
      expect.arrayContaining([expect.objectContaining({ campo: expect.stringContaining(campo) })]),
    );
  }
}

// Control para los casos 404: el cliente si lista sus invitaciones, asi la prueba no pasa
// mientras la ruta no exista.
async function control() {
  expect(await listarMiasBien()).toEqual([invitacionCentro, invitacionSur]);
}

async function invitado(id: string, usuarioId: string, barberiaId: string) {
  await baseDatos.membresia.create({
    data: { id, usuarioId, barberiaId, rol: 'BARBERO', estado: 'INVITADO' },
  });
}

beforeEach(async () => {
  await limpiarBase();
  reiniciarLimites();
  // Centro (propietario; Carlos) y Norte (propietaria otra; Andres), mas el cliente.
  await escenarioBase();
  await crearBarberiaDePrueba({
    id: SUR,
    propietarioId: PROPIETARIA_NORTE,
    nombre: 'Barberia Sur',
  });
  await crearBarberiaDePrueba({
    id: CERRADA,
    propietarioId: PROPIETARIO,
    nombre: 'Barberia Antigua',
  });
  await baseDatos.barberia.update({ where: { id: CERRADA }, data: { activo: false } });

  // Sur antes que Centro: el orden de la respuesta es por nombre, no por creacion.
  await invitado(INV_SUR, CLIENTE, SUR);
  await invitado(INV_CENTRO, CLIENTE, CENTRO);
  await invitado(INV_CERRADA, CLIENTE, CERRADA);
  await crearBarberoDePrueba({
    usuarioId: CLIENTE,
    barberiaId: NORTE,
    perfilId: PERFIL_CLIENTE_NORTE,
    nombreVisible: 'Cliente en Norte',
    servicioIds: [IDS_PRUEBA.servicioOtra],
  });

  await crearUsuarioDePrueba({ id: USUARIO_DIEGO, nombre: 'Diego', correo: 'diego@barberly.test' });
  await invitado(INV_DIEGO, USUARIO_DIEGO, CENTRO);
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

// =============================================================================================
describe('ADM-04, CU-20: GET /api/v1/invitaciones/mias', () => {
  it('ADM-04, CU-20: trae solo las INVITADO de barberias activas, por nombre de barberia → 200 { datos }', async () => {
    const respuesta = await listarMias();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    // Ni la ACTIVO de Norte ni la INVITADO de la barberia inactiva.
    expect(respuesta.body).toEqual({ datos: [invitacionCentro, invitacionSur] });
  });

  it('D-06: el invitado ve solo la suya; el propietario invitador y un tercero no ven las ajenas', async () => {
    expect(await listarMiasBien(USUARIO_DIEGO)).toEqual([{ ...invitacionCentro, id: INV_DIEGO }]);
    expect(await listarMiasBien(PROPIETARIO)).toEqual([]);
    expect(await listarMiasBien(USUARIO_ANDRES)).toEqual([]);
  });

  it('CU-20: una membresia INACTIVO no aparece', async () => {
    await baseDatos.membresia.update({ where: { id: INV_SUR }, data: { estado: 'INACTIVO' } });

    expect(await listarMiasBien()).toEqual([invitacionCentro]);
  });

  it('RNF-17: no expone ids de usuario ni datos del propietario', async () => {
    const respuesta = await listarMias();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const texto = JSON.stringify(respuesta.body);
    expect(texto).not.toMatch(/usuarioId|firebaseUid|claveHash|telefono|correo/);
    expect(texto).not.toContain(CLIENTE);
    expect(texto).not.toContain(PROPIETARIO);
  });

  it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
    esperarError(await request(app).get(`${RUTA}/mias`), 401, 'AUTENTICACION_REQUERIDA');
  });
});

// =============================================================================================
describe('CU-20: PATCH /api/v1/invitaciones/:id con ACEPTAR', () => {
  it('CU-20: el invitado acepta → 200 con estado ACTIVO y barberoId; crea su PerfilBarbero sin servicios', async () => {
    const perfilesAntes = await baseDatos.perfilBarbero.count();

    const datos = await responderBien(INV_CENTRO, 'ACEPTAR');

    expect(datos).toEqual({
      id: INV_CENTRO,
      rol: 'BARBERO',
      estado: 'ACTIVO',
      barberia: { id: CENTRO, nombre: 'Barberia Centro' },
      barberoId: expect.any(String),
    });
    expect((await baseDatos.membresia.findUnique({ where: { id: INV_CENTRO } }))?.estado).toBe(
      'ACTIVO',
    );
    const perfil = await baseDatos.perfilBarbero.findUnique({ where: { membresiaId: INV_CENTRO } });
    expect(perfil).toMatchObject({
      id: datos.barberoId,
      barberiaId: CENTRO,
      nombreVisible: 'Cliente',
      puedeEditarHorario: false,
      archivoFoto: null,
    });
    expect(await baseDatos.perfilBarbero.count()).toBe(perfilesAntes + 1);
    expect(
      await baseDatos.servicioBarbero.count({ where: { perfilBarberoId: datos.barberoId! } }),
    ).toBe(0);
  });

  it('CU-20, D-44: tras aceptar, GET /usuarios/yo la lista con barberoId y puedeEditarHorario false, y ya no esta en /invitaciones/mias', async () => {
    const datos = await responderBien(INV_CENTRO, 'ACEPTAR');

    const yo = await request(app)
      .get(RUTA_YO)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(yo.status, JSON.stringify(yo.body)).toBe(200);
    expect(yo.body.datos.membresias).toEqual(
      expect.arrayContaining([
        {
          id: INV_CENTRO,
          rol: 'BARBERO',
          barberoId: datos.barberoId,
          puedeEditarHorario: false,
          barberia: { id: CENTRO, nombre: 'Barberia Centro' },
        },
      ]),
    );
    expect(await listarMiasBien()).toEqual([invitacionSur]);
  });

  it('D-06: un ex barbero reinvitado reutiliza su PerfilBarbero al aceptar; no se crea otro', async () => {
    await crearUsuarioDePrueba({
      id: USUARIO_MARIO,
      nombre: 'Mario',
      correo: 'mario@barberly.test',
    });
    const { membresia } = await crearBarberoDePrueba({
      usuarioId: USUARIO_MARIO,
      barberiaId: CENTRO,
      perfilId: PERFIL_MARIO,
      nombreVisible: 'Mario',
      servicioIds: [IDS_PRUEBA.servicioCorte],
    });
    await baseDatos.membresia.update({ where: { id: membresia.id }, data: { estado: 'INACTIVO' } });
    // El propietario lo reinvita (D-06).
    const reinvitar = await request(app)
      .post(`/api/v1/barberias/${CENTRO}/personal/invitaciones`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ correo: 'mario@barberly.test' });
    expect(reinvitar.status, JSON.stringify(reinvitar.body)).toBe(201);
    expect((await listarMiasBien(USUARIO_MARIO)).map((i) => i.id)).toEqual([membresia.id]);
    const perfilesAntes = await baseDatos.perfilBarbero.count();

    const datos = await responderBien(membresia.id, 'ACEPTAR', USUARIO_MARIO);

    expect(datos).toMatchObject({ id: membresia.id, estado: 'ACTIVO', barberoId: PERFIL_MARIO });
    expect(await baseDatos.perfilBarbero.count()).toBe(perfilesAntes);
    expect(
      await baseDatos.perfilBarbero.findUnique({ where: { membresiaId: membresia.id } }),
    ).toMatchObject({ id: PERFIL_MARIO, barberiaId: CENTRO });
  });

  it('Reglas aplicables: aceptar se audita con la barberia y el invitado como actor', async () => {
    await responderBien(INV_CENTRO, 'ACEPTAR');

    expect(await auditorias()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          barberiaId: CENTRO,
          actorId: CLIENTE,
          accion: expect.any(String),
          tipoEntidad: expect.any(String),
        }),
      ]),
    );
  });

  it('PO-06: aceptar en Centro no toca las otras membresias del invitado', async () => {
    const otras = (await todasLasMembresias()).filter((m) => m.id !== INV_CENTRO);

    await responderBien(INV_CENTRO, 'ACEPTAR');

    expect((await todasLasMembresias()).filter((m) => m.id !== INV_CENTRO)).toEqual(otras);
  });
});

// =============================================================================================
describe('CU-20, D-06: PATCH /api/v1/invitaciones/:id con RECHAZAR', () => {
  it('CU-20, D-06: el invitado rechaza → 200 con estado INACTIVO y barberoId null, sin PerfilBarbero', async () => {
    const perfilesAntes = await todosLosPerfiles();

    const datos = await responderBien(INV_CENTRO, 'RECHAZAR');

    expect(datos).toEqual({
      id: INV_CENTRO,
      rol: 'BARBERO',
      estado: 'INACTIVO',
      barberia: { id: CENTRO, nombre: 'Barberia Centro' },
      barberoId: null,
    });
    expect((await baseDatos.membresia.findUnique({ where: { id: INV_CENTRO } }))?.estado).toBe(
      'INACTIVO',
    );
    expect(await todosLosPerfiles()).toEqual(perfilesAntes);
    expect(await listarMiasBien()).toEqual([invitacionSur]);
  });

  it('D-06: tras rechazar, el propietario reinvita y la misma fila vuelve a INVITADO y aparece de nuevo', async () => {
    await responderBien(INV_CENTRO, 'RECHAZAR');

    const reinvitar = await request(app)
      .post(`/api/v1/barberias/${CENTRO}/personal/invitaciones`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ correo: CORREO_CLIENTE });

    expect(reinvitar.status, JSON.stringify(reinvitar.body)).toBe(201);
    expect(await baseDatos.membresia.findUnique({ where: { id: INV_CENTRO } })).toMatchObject({
      usuarioId: CLIENTE,
      estado: 'INVITADO',
    });
    expect(await listarMiasBien()).toEqual([invitacionCentro, invitacionSur]);
  });

  it('Reglas aplicables: rechazar se audita con la barberia y el invitado como actor', async () => {
    await responderBien(INV_CENTRO, 'RECHAZAR');

    expect(await auditorias()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          barberiaId: CENTRO,
          actorId: CLIENTE,
          accion: expect.any(String),
          tipoEntidad: expect.any(String),
        }),
      ]),
    );
  });
});

// =============================================================================================
describe('D-06: PATCH /api/v1/invitaciones/:id que no se puede responder → 404', () => {
  it.each([
    ['ACEPTAR', 'ACEPTAR'],
    ['RECHAZAR', 'RECHAZAR'],
  ] as const)(
    'D-06: una ya aceptada → %s responde 404 NO_ENCONTRADO y nada cambia',
    async (_c, r) => {
      const datos = await responderBien(INV_CENTRO, 'ACEPTAR');
      const antes = await fotografia();
      const auditoriasAntes = await auditorias();

      esperarError(await responder(INV_CENTRO, { respuesta: r }), 404, 'NO_ENCONTRADO');

      expect(await fotografia()).toEqual(antes);
      expect(await auditorias()).toEqual(auditoriasAntes);
      expect((await baseDatos.membresia.findUnique({ where: { id: INV_CENTRO } }))?.estado).toBe(
        'ACTIVO',
      );
      expect(datos.barberoId).toEqual(expect.any(String));
    },
  );

  it('D-06: una ya rechazada → ACEPTAR responde 404 NO_ENCONTRADO y no crea perfil', async () => {
    await responderBien(INV_CENTRO, 'RECHAZAR');
    const antes = await fotografia();

    esperarError(await responder(INV_CENTRO, { respuesta: 'ACEPTAR' }), 404, 'NO_ENCONTRADO');

    expect(await fotografia()).toEqual(antes);
  });

  it.each([
    [
      'su membresia ACTIVO de Norte',
      async () =>
        (
          await baseDatos.membresia.findFirstOrThrow({
            where: { usuarioId: CLIENTE, barberiaId: NORTE },
          })
        ).id,
    ],
    [
      'una INACTIVO',
      async () => {
        await baseDatos.membresia.update({ where: { id: INV_SUR }, data: { estado: 'INACTIVO' } });
        return INV_SUR;
      },
    ],
    ['una invitacion de una barberia inactiva', async () => INV_CERRADA],
    ['una membresia inexistente', async () => idPrueba(99_999)],
  ])('D-06: el cliente responde %s → 404 NO_ENCONTRADO y nada cambia', async (_caso, preparar) => {
    const id = await preparar();
    const antes = await fotografia();

    esperarError(await responder(id, { respuesta: 'ACEPTAR' }), 404, 'NO_ENCONTRADO');
    esperarError(await responder(id, { respuesta: 'RECHAZAR' }), 404, 'NO_ENCONTRADO');

    await esperarSinCambios(antes);
    expect(await listarMias()).toMatchObject({ status: 200 });
  });

  it.each([
    ['otro usuario (Diego responde la del cliente)', USUARIO_DIEGO],
    ['el propietario que invito', PROPIETARIO],
    ['la propietaria de otra barberia', PROPIETARIA_NORTE],
  ])('D-06: %s → 404 NO_ENCONTRADO y la invitacion sigue INVITADO', async (_caso, usuarioId) => {
    const antes = await fotografia();

    esperarError(
      await responder(INV_CENTRO, { respuesta: 'ACEPTAR' }, usuarioId),
      404,
      'NO_ENCONTRADO',
    );
    esperarError(
      await responder(INV_CENTRO, { respuesta: 'RECHAZAR' }, usuarioId),
      404,
      'NO_ENCONTRADO',
    );

    await esperarSinCambios(antes);
    await control();
  });

  it('D-06: el cliente no responde la invitacion de Diego → 404 y Diego todavia la ve', async () => {
    const antes = await fotografia();

    esperarError(await responder(INV_DIEGO, { respuesta: 'RECHAZAR' }), 404, 'NO_ENCONTRADO');

    await esperarSinCambios(antes);
    expect((await listarMiasBien(USUARIO_DIEGO)).map((i) => i.id)).toEqual([INV_DIEGO]);
  });

  it('CU-20: dos respuestas simultaneas: solo una gana y las demas reciben NO_ENCONTRADO', async () => {
    const respuestas = await Promise.all(
      Array.from({ length: 10 }, (_v, i) =>
        responder(INV_CENTRO, { respuesta: i % 2 === 0 ? 'ACEPTAR' : 'RECHAZAR' }),
      ),
    );

    const ganadoras = respuestas.filter((r) => r.status === 200);
    expect(ganadoras, JSON.stringify(respuestas.map((r) => r.body))).toHaveLength(1);
    expect(respuestas.filter((r) => r.body.error?.codigo === 'NO_ENCONTRADO')).toHaveLength(9);

    const ganadora = ganadoras[0]!.body.datos as { estado: string; barberoId: string | null };
    const membresia = await baseDatos.membresia.findUniqueOrThrow({ where: { id: INV_CENTRO } });
    expect(membresia.estado).toBe(ganadora.estado);
    const perfiles = await baseDatos.perfilBarbero.findMany({ where: { membresiaId: INV_CENTRO } });
    expect(perfiles).toHaveLength(ganadora.estado === 'ACTIVO' ? 1 : 0);
  });
});

// =============================================================================================
describe('D-06: validacion y acceso de PATCH /api/v1/invitaciones/:id', () => {
  it.each([
    ['respuesta TAL VEZ', { respuesta: 'TAL VEZ' }, 'respuesta'],
    ['respuesta en minusculas', { respuesta: 'aceptar' }, 'respuesta'],
    ['respuesta que no es texto', { respuesta: true }, 'respuesta'],
    ['sin respuesta', {}, 'respuesta'],
    ['un campo extra', { respuesta: 'ACEPTAR', estado: 'ACTIVO' }, undefined],
  ])('%s → 422 DATOS_INVALIDOS y nada cambia', async (_caso, cuerpo, campo) => {
    const antes = await fotografia();

    esperarInvalido(await responder(INV_CENTRO, cuerpo), campo);
    await esperarSinCambios(antes);
  });

  it('un :id que no es UUID → 422 DATOS_INVALIDOS', async () => {
    const antes = await fotografia();

    esperarInvalido(await responder('no-es-uuid', { respuesta: 'ACEPTAR' }));
    await esperarSinCambios(antes);
  });

  it('sin token → 401 AUTENTICACION_REQUERIDA y nada cambia', async () => {
    const antes = await fotografia();

    esperarError(
      await request(app).patch(`${RUTA}/${INV_CENTRO}`).send({ respuesta: 'ACEPTAR' }),
      401,
      'AUTENTICACION_REQUERIDA',
    );
    await esperarSinCambios(antes);
  });
});

// =============================================================================================
describe('D-40: un usuario sin firebaseUid que canjea su token conserva sus invitaciones', () => {
  beforeEach(() => {
    instalarVerificadorFirebaseDePrueba();
  });

  afterEach(() => {
    desinstalarVerificadorFirebaseDePrueba();
  });

  it('D-40: tras vincularse por correo ve sus invitaciones con el token nuevo y acepta la de Centro', async () => {
    expect(
      (await baseDatos.usuario.findUniqueOrThrow({ where: { id: CLIENTE } })).firebaseUid,
    ).toBe(null);
    const idToken = verificadorFirebaseDePrueba.registrar('eyJhbGciOiJSUzI1NiJ9.invitado.firma', {
      uid: 'firebase-uid-cliente-0001',
      correo: CORREO_CLIENTE,
      correoVerificado: true,
      nombre: 'Otro nombre',
    });

    const canje = await request(app).post('/api/v1/autenticacion/firebase').send({ idToken });

    expect(canje.status, JSON.stringify(canje.body)).toBe(200);
    expect(canje.body.datos.usuario.id).toBe(CLIENTE);
    expect(await baseDatos.membresia.findUnique({ where: { id: INV_CENTRO } })).toMatchObject({
      usuarioId: CLIENTE,
      estado: 'INVITADO',
    });
    const cabecera = cabeceraDePrueba(canje.body.datos.tokenAcceso as string);

    const mias = await request(app).get(`${RUTA}/mias`).set(cabecera);
    expect(mias.status, JSON.stringify(mias.body)).toBe(200);
    expect(mias.body.datos).toEqual([invitacionCentro, invitacionSur]);

    const aceptar = await request(app)
      .patch(`${RUTA}/${INV_CENTRO}`)
      .set(cabecera)
      .send({ respuesta: 'ACEPTAR' });
    expect(aceptar.status, JSON.stringify(aceptar.body)).toBe(200);
    expect(aceptar.body.datos).toMatchObject({ id: INV_CENTRO, estado: 'ACTIVO' });
    // nombreVisible sale del nombre del usuario, no del nombre que trae Firebase.
    expect(
      await baseDatos.perfilBarbero.findUnique({ where: { membresiaId: INV_CENTRO } }),
    ).toMatchObject({ nombreVisible: 'Cliente' });
  });
});

// =============================================================================================
describe('§10.7: documentacion de invitaciones', () => {
  it('GET /api/v1/documentacion incluye GET /invitaciones/mias y PATCH /invitaciones/{id} con token', async () => {
    const { body } = await request(app).get('/api/v1/documentacion');

    const listar = body.paths['/invitaciones/mias']?.get;
    expect(Object.keys(listar?.responses ?? {})).toEqual(expect.arrayContaining(['200', '401']));
    expect(listar.security).toEqual([{ bearer: [] }]);

    const responderOperacion = body.paths['/invitaciones/{id}']?.patch;
    expect(Object.keys(responderOperacion?.responses ?? {})).toEqual(
      expect.arrayContaining(['200', '401', '404', '422']),
    );
    expect(responderOperacion.security).toEqual([{ bearer: [] }]);
  });
});
