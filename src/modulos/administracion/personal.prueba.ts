// Personal de la barberia: listar, invitar, activar y desactivar barberos (T2.5, ADM-04, RN-25,
// RN-ADM-D, HU-ADM-03, PO-06, PO-07, PO-10, D-06, D-08, D-15, D-40, D-45). HU-ADM-03 de punta a
// punta usa /invitaciones/mias y PATCH /invitaciones/:id (autenticacion.md, "Invitaciones").
// Especificacion: docs/especificaciones/administracion.md (Modelo: Invitacion; Contratos; Criterios
// HU-ADM-03, RN-ADM-D/D-15, RN-25/PO-10, D-08, ADM-12, PO-06/PO-07).
// - GET /barberias/:id/personal ?pagina&limite (maximo 50) → 200 { datos: [{ membresiaId, rol,
//   estado, usuario: { nombre, correo }, barbero: { id, nombreVisible, urlFoto, puedeEditarHorario,
//   servicios } | null, citasFuturas }], meta } por nombre; barbero null en INVITADO; citasFuturas =
//   PENDIENTE y CONFIRMADA con iniciaEn > ahora.
// - POST /barberias/:id/personal/invitaciones { correo } → 201 { datos: { correo } } identico exista o
//   no la cuenta. Con cuenta y sin membresia: INVITADO (BARBERO); INACTIVO → INVITADO (D-06); ACTIVO
//   o INVITADO sin cambios. Sin cuenta no se crea nada ni se avisa (D-45). 20 por hora por barberia
//   (D-15): DEMASIADAS_SOLICITUDES 429.
// - PATCH /barberias/:id/personal/:membresiaId { estado?, puedeEditarHorario?, nombreVisible? }:
//   ACTIVO solo desde INACTIVO con PerfilBarbero; INACTIVO tambien cancela una invitacion;
//   puedeEditarHorario y nombreVisible no aplican a propietarios. BARBERO_CON_CITAS (RN-25, PO-10),
//   ULTIMO_PROPIETARIO (D-08). 200 { datos: <elemento de personal> }.
// Fuera de esta tarea: serviciosIds (T2.6) y el recalculo de `publicada` (T2.7).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { reiniciarLimites } from '../../compartido/limites';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import type { EstadoCita } from '../../generado/prisma/client';
import {
  type AlmacenArchivosDePrueba,
  desinstalarAlmacenDePrueba,
  instalarAlmacenDePrueba,
} from '../../pruebas/almacen-archivos';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba,
  instalarEnvioNotificacionesDePrueba,
} from '../../pruebas/envio-notificaciones';
import {
  crearBarberoDePrueba,
  crearCitaDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/barberias';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro, usuario "Barbero"
const ANDRES = IDS_PRUEBA.perfilBarberoOtra; // Norte
const CORTE = IDS_PRUEBA.servicioCorte;
const BARBA = IDS_PRUEBA.servicioBarba;
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const PROPIETARIO = IDS_PRUEBA.propietario; // Centro
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra;
const CLIENTE = IDS_PRUEBA.cliente; // con cuenta y sin membresias
const CORREO_CLIENTE = 'cliente@barberly.test';

// Personal extra de Centro.
const USUARIO_LUIS = idPrueba(106); // BARBERO ACTIVO, con foto y sin citas futuras
const LUIS = idPrueba(303);
const USUARIO_DIEGO = idPrueba(107); // BARBERO INVITADO, sin perfil
const MEMBRESIA_DIEGO = idPrueba(601);
const USUARIO_MARIO = idPrueba(108); // BARBERO INACTIVO con PerfilBarbero
const MARIO = idPrueba(304);
const USUARIO_ERNESTO = idPrueba(109); // BARBERO INACTIVO sin perfil (rechazo su invitacion, D-06)
const MEMBRESIA_ERNESTO = idPrueba(602);
const USUARIO_PAULA = idPrueba(110); // segunda propietaria (solo en las pruebas de D-08)
const MEMBRESIA_PAULA = idPrueba(603);

const FOTO_LUIS = `barberos/${LUIS}/foto-${idPrueba(901)}.jpg`;

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el año.
const HOY = '2026-12-01';
const MANANA = '2026-12-02';

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00-05:00`);
}

// D-15: valor por defecto de INVITACIONES_LIMITE_POR_HORA.
const LIMITE_INVITACIONES = 20;

let almacen: AlmacenArchivosDePrueba;
// Citas de Carlos creadas en beforeEach.
let citaFuturaConfirmada: { id: string; iniciaEn: Date };
let citaFuturaPendiente: { id: string; iniciaEn: Date };

interface Barbero {
  id: string;
  nombreVisible: string;
  urlFoto: string | null;
  puedeEditarHorario: boolean;
  servicios: string[];
}
interface ElementoPersonal {
  membresiaId: string;
  rol: 'PROPIETARIO' | 'BARBERO';
  estado: 'INVITADO' | 'ACTIVO' | 'INACTIVO';
  usuario: { nombre: string; correo: string };
  barbero: Barbero | null;
  citasFuturas: number;
}

function listar(id: string = CENTRO, usuarioId: string = PROPIETARIO, consulta: object = {}) {
  return request(app)
    .get(`${RUTA}/${id}/personal`)
    .query(consulta)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}

function invitar(cuerpo: unknown, usuarioId: string = PROPIETARIO, id: string = CENTRO) {
  return request(app)
    .post(`${RUTA}/${id}/personal/invitaciones`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo as object);
}

function editar(
  membresiaId: string,
  cuerpo: unknown,
  usuarioId: string = PROPIETARIO,
  id: string = CENTRO,
) {
  return request(app)
    .patch(`${RUTA}/${id}/personal/${membresiaId}`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo as object);
}

// Los servicios de un barbero no tienen un orden fijo en la especificacion.
function normalizar(elemento: ElementoPersonal): ElementoPersonal {
  if (!elemento.barbero) return elemento;
  return {
    ...elemento,
    barbero: { ...elemento.barbero, servicios: [...elemento.barbero.servicios].sort() },
  };
}

// Exigen el exito primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function listarBien(consulta: object = {}, usuarioId = PROPIETARIO, id = CENTRO) {
  const respuesta = await listar(id, usuarioId, consulta);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return {
    datos: (respuesta.body.datos as ElementoPersonal[]).map(normalizar),
    meta: respuesta.body.meta as { pagina: number; limite: number; total: number },
  };
}

async function editarBien(membresiaId: string, cuerpo: object, usuarioId = PROPIETARIO) {
  const respuesta = await editar(membresiaId, cuerpo, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  expect(Object.keys(respuesta.body)).toEqual(['datos']);
  return normalizar(respuesta.body.datos as ElementoPersonal);
}

async function elementoDe(membresiaId: string): Promise<ElementoPersonal | undefined> {
  const { datos } = await listarBien({ limite: 50 });
  return datos.find((e) => e.membresiaId === membresiaId);
}

async function membresiaDe(usuarioId: string, barberiaId: string = CENTRO) {
  return baseDatos.membresia.findUnique({
    where: { usuarioId_barberiaId: { usuarioId, barberiaId } },
  });
}
async function idMembresia(usuarioId: string, barberiaId: string = CENTRO): Promise<string> {
  return (await membresiaDe(usuarioId, barberiaId))!.id;
}

const todasLasMembresias = () =>
  baseDatos.membresia.findMany({ orderBy: [{ barberiaId: 'asc' }, { usuarioId: 'asc' }] });
const todosLosPerfiles = () => baseDatos.perfilBarbero.findMany({ orderBy: { id: 'asc' } });
const todosLosUsuarios = () => baseDatos.usuario.findMany({ orderBy: { id: 'asc' } });
const auditorias = () => baseDatos.registroAuditoria.findMany({ orderBy: { creadoEn: 'asc' } });

async function fotografia() {
  return {
    membresias: await todasLasMembresias(),
    perfiles: await todosLosPerfiles(),
    usuarios: await todosLosUsuarios(),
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

// Control para los casos de error: el propietario si lista su personal, asi la prueba no pasa
// mientras la ruta no exista.
async function control() {
  await listarBien();
}

async function citaDeCarlos(fecha: string, hora: string, estado: EstadoCita = 'CONFIRMADA') {
  return crearCitaDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: CARLOS,
    servicioId: CORTE,
    iniciaEn: local(fecha, hora),
    estado,
  });
}

// Elementos esperados del estado inicial (beforeEach), por nombre de usuario.
function esperados(membresias: Record<string, string>): ElementoPersonal[] {
  return [
    {
      membresiaId: membresias.carlos!,
      rol: 'BARBERO',
      estado: 'ACTIVO',
      usuario: { nombre: 'Barbero', correo: 'barbero@barberly.test' },
      barbero: {
        id: CARLOS,
        nombreVisible: 'Carlos',
        urlFoto: null,
        puedeEditarHorario: false,
        servicios: [CORTE, BARBA].sort(),
      },
      citasFuturas: 2,
    },
    {
      membresiaId: MEMBRESIA_DIEGO,
      rol: 'BARBERO',
      estado: 'INVITADO',
      usuario: { nombre: 'Diego', correo: 'diego@barberly.test' },
      barbero: null,
      citasFuturas: 0,
    },
    {
      membresiaId: MEMBRESIA_ERNESTO,
      rol: 'BARBERO',
      estado: 'INACTIVO',
      usuario: { nombre: 'Ernesto', correo: 'ernesto@barberly.test' },
      barbero: null,
      citasFuturas: 0,
    },
    {
      membresiaId: membresias.luis!,
      rol: 'BARBERO',
      estado: 'ACTIVO',
      usuario: { nombre: 'Luis', correo: 'luis@barberly.test' },
      barbero: {
        id: LUIS,
        nombreVisible: 'Luis',
        urlFoto: almacen.urlPublica(FOTO_LUIS),
        puedeEditarHorario: true,
        servicios: [CORTE],
      },
      citasFuturas: 0,
    },
    {
      membresiaId: membresias.mario!,
      rol: 'BARBERO',
      estado: 'INACTIVO',
      usuario: { nombre: 'Mario', correo: 'mario@barberly.test' },
      barbero: {
        id: MARIO,
        nombreVisible: 'Mario',
        urlFoto: null,
        puedeEditarHorario: false,
        servicios: [CORTE],
      },
      citasFuturas: 0,
    },
    {
      membresiaId: membresias.propietario!,
      rol: 'PROPIETARIO',
      estado: 'ACTIVO',
      usuario: { nombre: 'Propietario', correo: 'propietario@barberly.test' },
      barbero: null,
      citasFuturas: 0,
    },
  ];
}

async function membresiasIniciales() {
  return {
    carlos: await idMembresia(USUARIO_CARLOS),
    luis: await idMembresia(USUARIO_LUIS),
    mario: await idMembresia(USUARIO_MARIO),
    propietario: await idMembresia(PROPIETARIO),
  };
}

beforeEach(async () => {
  await limpiarBase();
  reiniciarLimites();
  // Centro (propietario; Carlos con Corte y Barba) y Norte (propietaria otra; Andres), publicadas;
  // mas el cliente sin membresias.
  await escenarioBase();

  await crearUsuarioDePrueba({ id: USUARIO_LUIS, nombre: 'Luis', correo: 'luis@barberly.test' });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_LUIS,
    barberiaId: CENTRO,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE],
  });
  await baseDatos.perfilBarbero.update({
    where: { id: LUIS },
    data: { archivoFoto: FOTO_LUIS, puedeEditarHorario: true },
  });

  await crearUsuarioDePrueba({ id: USUARIO_DIEGO, nombre: 'Diego', correo: 'diego@barberly.test' });
  await baseDatos.membresia.create({
    data: {
      id: MEMBRESIA_DIEGO,
      usuarioId: USUARIO_DIEGO,
      barberiaId: CENTRO,
      rol: 'BARBERO',
      estado: 'INVITADO',
    },
  });

  await crearUsuarioDePrueba({ id: USUARIO_MARIO, nombre: 'Mario', correo: 'mario@barberly.test' });
  const mario = await crearBarberoDePrueba({
    usuarioId: USUARIO_MARIO,
    barberiaId: CENTRO,
    perfilId: MARIO,
    nombreVisible: 'Mario',
    servicioIds: [CORTE],
  });
  await baseDatos.membresia.update({
    where: { id: mario.membresia.id },
    data: { estado: 'INACTIVO' },
  });

  await crearUsuarioDePrueba({
    id: USUARIO_ERNESTO,
    nombre: 'Ernesto',
    correo: 'ernesto@barberly.test',
  });
  await baseDatos.membresia.create({
    data: {
      id: MEMBRESIA_ERNESTO,
      usuarioId: USUARIO_ERNESTO,
      barberiaId: CENTRO,
      rol: 'BARBERO',
      estado: 'INACTIVO',
    },
  });

  fijarAhora(local(HOY, '10:00'));
  // Carlos: dos futuras activas; una futura CANCELADA y una pasada no cuentan.
  citaFuturaConfirmada = await citaDeCarlos(MANANA, '10:00', 'CONFIRMADA');
  citaFuturaPendiente = await citaDeCarlos(MANANA, '11:00', 'PENDIENTE');
  await citaDeCarlos(MANANA, '12:00', 'CANCELADA');
  await citaDeCarlos(HOY, '09:00', 'CONFIRMADA');
  // Andres (Norte) tiene una futura: no cuenta para nadie de Centro.
  await crearCitaDePrueba({
    barberiaId: NORTE,
    perfilBarberoId: ANDRES,
    servicioId: CORTE_NORTE,
    iniciaEn: local(MANANA, '10:00'),
  });

  almacen = instalarAlmacenDePrueba();
  instalarEnvioNotificacionesDePrueba();
});

afterEach(() => {
  restaurarAhora();
  desinstalarAlmacenDePrueba();
  desinstalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

// =============================================================================================
describe('ADM-04: GET /api/v1/barberias/:id/personal', () => {
  it('ADM-04: lista todo el personal por nombre con barbero, estado y citasFuturas → 200 { datos, meta }', async () => {
    const respuesta = await listar();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body).sort()).toEqual(['datos', 'meta']);
    expect((respuesta.body.datos as ElementoPersonal[]).map(normalizar)).toEqual(
      esperados(await membresiasIniciales()),
    );
    expect(respuesta.body.meta).toEqual({ pagina: 1, limite: 10, total: 6 });
  });

  it('ADM-04: el barbero es null en INVITADO; el INACTIVO con perfil lo conserva', async () => {
    const { datos } = await listarBien();

    const diego = datos.find((e) => e.membresiaId === MEMBRESIA_DIEGO);
    expect(diego).toMatchObject({ estado: 'INVITADO', barbero: null });
    const mario = datos.find((e) => e.usuario.nombre === 'Mario');
    expect(mario).toMatchObject({ estado: 'INACTIVO', barbero: { id: MARIO } });
  });

  it('ADM-12: trae puedeEditarHorario de cada barbero (Luis verdadero, Carlos falso)', async () => {
    const { datos } = await listarBien();

    expect(datos.find((e) => e.barbero?.id === LUIS)?.barbero?.puedeEditarHorario).toBe(true);
    expect(datos.find((e) => e.barbero?.id === CARLOS)?.barbero?.puedeEditarHorario).toBe(false);
  });

  it('citasFuturas cuenta PENDIENTE y CONFIRMADA con iniciaEn > ahora: no la que empieza justo ahora', async () => {
    await citaDeCarlos(HOY, '10:00', 'CONFIRMADA');
    await citaDeCarlos(HOY, '10:30', 'PENDIENTE');

    const { datos } = await listarBien();

    expect(datos.find((e) => e.barbero?.id === CARLOS)?.citasFuturas).toBe(3);
  });

  it('paginacion: pagina 2 con limite 2 trae el tercero y el cuarto por nombre', async () => {
    const { datos, meta } = await listarBien({ pagina: 2, limite: 2 });

    expect(datos.map((e) => e.usuario.nombre)).toEqual(['Ernesto', 'Luis']);
    expect(meta).toEqual({ pagina: 2, limite: 2, total: 6 });
  });

  it('limite 50 (maximo) → 200', async () => {
    const { datos, meta } = await listarBien({ limite: 50 });

    expect(datos).toHaveLength(6);
    expect(meta).toEqual({ pagina: 1, limite: 50, total: 6 });
  });

  it.each([
    ['limite 51', { limite: 51 }, 'limite'],
    ['limite 0', { limite: 0 }, 'limite'],
    ['pagina 0', { pagina: 0 }, 'pagina'],
    ['un parametro extra', { estado: 'ACTIVO' }, undefined],
  ])('%s → 422 DATOS_INVALIDOS', async (_caso, consulta, campo) => {
    esperarInvalido(await listar(CENTRO, PROPIETARIO, consulta), campo);
    await control();
  });

  it('RNF-17: no expone telefono, firebaseUid, claveHash ni ids de usuario', async () => {
    const respuesta = await listar();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const texto = JSON.stringify(respuesta.body);
    expect(texto).not.toMatch(/telefono|firebaseUid|claveHash|usuarioId/);
    expect(texto).not.toContain(USUARIO_CARLOS);
  });

  it('PO-06: no trae personal de Norte; Norte solo ve el suyo', async () => {
    const { datos } = await listarBien({ limite: 50 });
    const texto = JSON.stringify(datos);
    expect(texto).not.toContain('barbero.otra@barberly.test');
    expect(texto).not.toContain('propietaria.otra@barberly.test');

    const norte = await listarBien({ limite: 50 }, PROPIETARIA_NORTE, NORTE);
    expect(norte.datos.map((e) => e.usuario.correo).sort()).toEqual([
      'barbero.otra@barberly.test',
      'propietaria.otra@barberly.test',
    ]);
    expect(norte.datos.find((e) => e.barbero?.id === ANDRES)?.citasFuturas).toBe(1);
  });

  it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
    esperarError(
      await request(app).get(`${RUTA}/${CENTRO}/personal`),
      401,
      'AUTENTICACION_REQUERIDA',
    );
  });

  it('§2.4: un barbero de Centro → 403 ACCESO_DENEGADO', async () => {
    esperarError(await listar(CENTRO, USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
  });

  it.each([
    ['PO-07, D-18: un cliente sin membresia', CLIENTE],
    ['PO-06: la propietaria de Norte', PROPIETARIA_NORTE],
    ['PO-06: el barbero de Norte', USUARIO_ANDRES],
    ['D-18: el barbero INACTIVO de Centro', USUARIO_MARIO],
    ['D-18: el invitado de Centro', USUARIO_DIEGO],
  ])('%s en Centro → 404 NO_ENCONTRADO', async (_caso, usuarioId) => {
    esperarError(await listar(CENTRO, usuarioId), 404, 'NO_ENCONTRADO');
    await control();
  });

  it('PO-06: el propietario de Centro no lista Norte; barberia inexistente o id no UUID → 404', async () => {
    esperarError(await listar(NORTE), 404, 'NO_ENCONTRADO');
    esperarError(await listar(idPrueba(99_999)), 404, 'NO_ENCONTRADO');
    esperarError(await listar('no-es-uuid'), 404, 'NO_ENCONTRADO');
    await control();
  });
});

// =============================================================================================
describe('HU-ADM-03, RN-ADM-D, D-40, D-45: POST /api/v1/barberias/:id/personal/invitaciones', () => {
  it('HU-ADM-03: con cuenta y sin cuenta → ambos 201 con el mismo cuerpo; solo el primero crea INVITADO', async () => {
    const conCuenta = await invitar({ correo: CORREO_CLIENTE });
    const sinCuenta = await invitar({ correo: 'nadie@barberly.test' });

    expect(conCuenta.status, JSON.stringify(conCuenta.body)).toBe(201);
    expect(sinCuenta.status, JSON.stringify(sinCuenta.body)).toBe(201);
    expect(conCuenta.body).toEqual({ datos: { correo: CORREO_CLIENTE } });
    expect(sinCuenta.body).toEqual({ datos: { correo: 'nadie@barberly.test' } });
    expect(Object.keys(conCuenta.body.datos)).toEqual(Object.keys(sinCuenta.body.datos));
    expect(Object.keys(conCuenta.headers).sort()).toEqual(Object.keys(sinCuenta.headers).sort());

    // D-40: ligada al usuarioId, rol BARBERO, sin PerfilBarbero hasta aceptar.
    const membresia = await membresiaDe(CLIENTE);
    expect(membresia).toMatchObject({ barberiaId: CENTRO, rol: 'BARBERO', estado: 'INVITADO' });
    expect(
      await baseDatos.perfilBarbero.findMany({ where: { membresiaId: membresia!.id } }),
    ).toEqual([]);
  });

  it('HU-ADM-03: el invitado aparece en GET personal como INVITADO con barbero null', async () => {
    expect((await invitar({ correo: CORREO_CLIENTE })).status).toBe(201);

    const { datos, meta } = await listarBien({ limite: 50 });

    expect(meta.total).toBe(7);
    expect(datos.find((e) => e.usuario.correo === CORREO_CLIENTE)).toEqual({
      membresiaId: await idMembresia(CLIENTE),
      rol: 'BARBERO',
      estado: 'INVITADO',
      usuario: { nombre: 'Cliente', correo: CORREO_CLIENTE },
      barbero: null,
      citasFuturas: 0,
    });
  });

  it('HU-ADM-03, CU-20 (punta a punta): invitar con cuenta, aparece en /invitaciones/mias, acepta y queda ACTIVO en GET personal', async () => {
    expect((await invitar({ correo: CORREO_CLIENTE })).status).toBe(201);
    const membresiaId = await idMembresia(CLIENTE);

    const mias = await request(app)
      .get('/api/v1/invitaciones/mias')
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(mias.status, JSON.stringify(mias.body)).toBe(200);
    expect(mias.body).toEqual({
      datos: [
        {
          id: membresiaId,
          rol: 'BARBERO',
          estado: 'INVITADO',
          barberia: { id: CENTRO, nombre: 'Barberia Centro' },
        },
      ],
    });

    const aceptar = await request(app)
      .patch(`/api/v1/invitaciones/${membresiaId}`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .send({ respuesta: 'ACEPTAR' });
    expect(aceptar.status, JSON.stringify(aceptar.body)).toBe(200);
    const barberoId = aceptar.body.datos.barberoId as string;
    expect(barberoId).toEqual(expect.any(String));

    expect(await elementoDe(membresiaId)).toEqual({
      membresiaId,
      rol: 'BARBERO',
      estado: 'ACTIVO',
      usuario: { nombre: 'Cliente', correo: CORREO_CLIENTE },
      barbero: {
        id: barberoId,
        nombreVisible: 'Cliente',
        urlFoto: null,
        puedeEditarHorario: false,
        servicios: [],
      },
      citasFuturas: 0,
    });
  });

  it('D-06 (punta a punta): Mario INACTIVO reinvitado acepta y vuelve ACTIVO con su mismo PerfilBarbero', async () => {
    expect((await invitar({ correo: 'mario@barberly.test' })).status).toBe(201);
    const membresiaMario = await idMembresia(USUARIO_MARIO);

    const aceptar = await request(app)
      .patch(`/api/v1/invitaciones/${membresiaMario}`)
      .set(cabeceraDePrueba(tokenDePrueba(USUARIO_MARIO)))
      .send({ respuesta: 'ACEPTAR' });

    expect(aceptar.status, JSON.stringify(aceptar.body)).toBe(200);
    expect(aceptar.body.datos.barberoId).toBe(MARIO);
    expect(await elementoDe(membresiaMario)).toMatchObject({
      estado: 'ACTIVO',
      barbero: { id: MARIO, nombreVisible: 'Mario' },
    });
  });

  it('CU-20: el correo se busca en minusculas', async () => {
    expect((await invitar({ correo: 'Cliente@Barberly.TEST' })).status).toBe(201);

    expect(await membresiaDe(CLIENTE)).toMatchObject({ estado: 'INVITADO', rol: 'BARBERO' });
  });

  it('D-45, RN-ADM-D: sin cuenta no crea usuario ni membresia ni envia avisos', async () => {
    const antes = await fotografia();

    const respuesta = await invitar({ correo: 'sin.cuenta@barberly.test' });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(await fotografia()).toEqual(antes);
    expect(envioNotificacionesDePrueba.enviados).toEqual([]);
  });

  it('Reglas aplicables: la invitacion que crea una membresia se audita con la barberia y el actor', async () => {
    expect((await invitar({ correo: CORREO_CLIENTE })).status).toBe(201);

    expect(await auditorias()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          barberiaId: CENTRO,
          actorId: PROPIETARIO,
          accion: expect.any(String),
          tipoEntidad: expect.any(String),
        }),
      ]),
    );
  });

  it('D-06: un BARBERO INACTIVO con perfil vuelve a INVITADO en la misma fila; GET personal lo muestra sin barbero', async () => {
    const antes = await membresiaDe(USUARIO_MARIO);

    const respuesta = await invitar({ correo: 'mario@barberly.test' });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(respuesta.body).toEqual({ datos: { correo: 'mario@barberly.test' } });
    const despues = await membresiaDe(USUARIO_MARIO);
    expect(despues).toMatchObject({ id: antes!.id, rol: 'BARBERO', estado: 'INVITADO' });
    expect(await elementoDe(antes!.id)).toMatchObject({ estado: 'INVITADO', barbero: null });
  });

  it('D-06: un INACTIVO que rechazo su invitacion (sin perfil) vuelve a INVITADO', async () => {
    expect((await invitar({ correo: 'ernesto@barberly.test' })).status).toBe(201);

    expect(await membresiaDe(USUARIO_ERNESTO)).toMatchObject({
      id: MEMBRESIA_ERNESTO,
      estado: 'INVITADO',
    });
  });

  it.each([
    ['ACTIVO (Carlos)', 'barbero@barberly.test'],
    ['INVITADO (Diego)', 'diego@barberly.test'],
    ['el propio propietario ACTIVO', 'propietario@barberly.test'],
  ])('RN-ADM-D: a un miembro %s → 201 con el mismo cuerpo y sin cambios', async (_caso, correo) => {
    const antes = await fotografia();

    const respuesta = await invitar({ correo });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(respuesta.body).toEqual({ datos: { correo } });
    const despues = await fotografia();
    expect(despues.membresias).toEqual(antes.membresias);
    expect(despues.perfiles).toEqual(antes.perfiles);
  });

  it('PO-06: invitar al barbero de Norte crea su INVITADO solo en Centro; su membresia de Norte no cambia', async () => {
    const enNorte = await membresiaDe(USUARIO_ANDRES, NORTE);

    expect((await invitar({ correo: 'barbero.otra@barberly.test' })).status).toBe(201);

    expect(await membresiaDe(USUARIO_ANDRES, CENTRO)).toMatchObject({ estado: 'INVITADO' });
    expect(await membresiaDe(USUARIO_ANDRES, NORTE)).toEqual(enNorte);
  });

  it.each([
    ['sin correo', {}, 'correo'],
    ['correo mal formado', { correo: 'no-es-correo' }, 'correo'],
    ['correo que no es texto', { correo: 123 }, 'correo'],
    ['un campo extra', { correo: CORREO_CLIENTE, rol: 'PROPIETARIO' }, undefined],
  ])('%s → 422 DATOS_INVALIDOS y nada cambia', async (_caso, cuerpo, campo) => {
    const antes = await fotografia();

    esperarInvalido(await invitar(cuerpo), campo);
    await esperarSinCambios(antes);
    await control();
  });

  it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
    const antes = await fotografia();

    esperarError(
      await request(app)
        .post(`${RUTA}/${CENTRO}/personal/invitaciones`)
        .send({ correo: CORREO_CLIENTE }),
      401,
      'AUTENTICACION_REQUERIDA',
    );
    await esperarSinCambios(antes);
  });

  it('§2.4: un barbero de Centro → 403 ACCESO_DENEGADO y nada cambia', async () => {
    const antes = await fotografia();

    esperarError(await invitar({ correo: CORREO_CLIENTE }, USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
    await esperarSinCambios(antes);
  });

  it.each([
    ['PO-07, D-18: un cliente sin membresia', CLIENTE],
    ['PO-06: la propietaria de Norte', PROPIETARIA_NORTE],
    ['PO-06: el barbero de Norte', USUARIO_ANDRES],
  ])('%s en Centro → 404 NO_ENCONTRADO y nada cambia', async (_caso, usuarioId) => {
    const antes = await fotografia();

    esperarError(await invitar({ correo: 'luis@barberly.test' }, usuarioId), 404, 'NO_ENCONTRADO');
    await esperarSinCambios(antes);
    await control();
  });

  it('PO-06: el propietario de Centro no invita en Norte → 404 NO_ENCONTRADO', async () => {
    const antes = await fotografia();

    esperarError(
      await invitar({ correo: CORREO_CLIENTE }, PROPIETARIO, NORTE),
      404,
      'NO_ENCONTRADO',
    );
    await esperarSinCambios(antes);
    await control();
  });
});

// =============================================================================================
describe('RN-ADM-D, D-15: limite de invitaciones por barberia', () => {
  it('RN-ADM-D, D-15: tras 20 invitaciones en la hora, la 21 → 429 DEMASIADAS_SOLICITUDES y no crea nada; Norte no se ve afectada', async () => {
    for (let i = 1; i <= LIMITE_INVITACIONES; i += 1) {
      const correo = `sin.cuenta.${i}@barberly.test`;
      const respuesta = await invitar({ correo });
      expect(respuesta.status, `invitacion ${i}: ${JSON.stringify(respuesta.body)}`).toBe(201);
    }
    const antes = await fotografia();

    const exceso = await invitar({ correo: CORREO_CLIENTE });

    esperarError(exceso, 429, 'DEMASIADAS_SOLICITUDES');
    expect(await membresiaDe(CLIENTE)).toBeNull();
    expect(await fotografia()).toEqual(antes);

    // Otra barberia tiene su propio contador.
    const enNorte = await invitar({ correo: CORREO_CLIENTE }, PROPIETARIA_NORTE, NORTE);
    expect(enNorte.status, JSON.stringify(enNorte.body)).toBe(201);
    expect(await membresiaDe(CLIENTE, NORTE)).toMatchObject({ estado: 'INVITADO' });
    expect(await membresiaDe(CLIENTE, CENTRO)).toBeNull();
  }, 30_000);

  it('D-15 (limite): la invitacion 20 todavia se acepta y crea la membresia', async () => {
    for (let i = 1; i < LIMITE_INVITACIONES; i += 1) {
      expect((await invitar({ correo: `sin.cuenta.${i}@barberly.test` })).status).toBe(201);
    }

    const vigesima = await invitar({ correo: CORREO_CLIENTE });

    expect(vigesima.status, JSON.stringify(vigesima.body)).toBe(201);
    expect(await membresiaDe(CLIENTE)).toMatchObject({ estado: 'INVITADO' });
  }, 30_000);
});

// =============================================================================================
describe('ADM-04, RN-25, PO-10, D-06: PATCH /api/v1/barberias/:id/personal/:membresiaId (estado)', () => {
  it('RN-25: Luis ACTIVO sin citas futuras → INACTIVO 200 con su elemento; ya no aparece en GET barberos', async () => {
    // Una futura CANCELADA y una pasada no impiden desactivarlo.
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: LUIS,
      servicioId: CORTE,
      iniciaEn: local(MANANA, '15:00'),
      estado: 'CANCELADA',
    });
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: LUIS,
      servicioId: CORTE,
      iniciaEn: local(HOY, '09:00'),
      estado: 'COMPLETADA',
    });
    const membresiaLuis = await idMembresia(USUARIO_LUIS);

    const datos = await editarBien(membresiaLuis, { estado: 'INACTIVO' });

    expect(datos).toEqual({
      membresiaId: membresiaLuis,
      rol: 'BARBERO',
      estado: 'INACTIVO',
      usuario: { nombre: 'Luis', correo: 'luis@barberly.test' },
      barbero: {
        id: LUIS,
        nombreVisible: 'Luis',
        urlFoto: almacen.urlPublica(FOTO_LUIS),
        puedeEditarHorario: true,
        servicios: [CORTE],
      },
      citasFuturas: 0,
    });
    expect((await membresiaDe(USUARIO_LUIS))?.estado).toBe('INACTIVO');

    const barberos = await request(app)
      .get(`${RUTA}/${CENTRO}/barberos`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(barberos.status).toBe(200);
    expect(barberos.body.datos.map((b: { id: string }) => b.id)).toEqual([CARLOS]);
  });

  it('Reglas aplicables: desactivar se audita con la barberia y el actor', async () => {
    await editarBien(await idMembresia(USUARIO_LUIS), { estado: 'INACTIVO' });

    expect(await auditorias()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          barberiaId: CENTRO,
          actorId: PROPIETARIO,
          accion: expect.any(String),
          tipoEntidad: expect.any(String),
        }),
      ]),
    );
  });

  it('RN-25, PO-10: Carlos con citas futuras → 409 BARBERO_CON_CITAS con detalles { id, iniciaEn } y sigue ACTIVO', async () => {
    const membresiaCarlos = await idMembresia(USUARIO_CARLOS);
    const antes = await fotografia();

    const respuesta = await editar(membresiaCarlos, { estado: 'INACTIVO' });

    esperarError(respuesta, 409, 'BARBERO_CON_CITAS');
    const detalles = [
      ...(respuesta.body.error.detalles as { id: string; iniciaEn: string }[]),
    ].sort((a, b) => a.iniciaEn.localeCompare(b.iniciaEn));
    expect(detalles).toEqual([
      { id: citaFuturaConfirmada.id, iniciaEn: citaFuturaConfirmada.iniciaEn.toISOString() },
      { id: citaFuturaPendiente.id, iniciaEn: citaFuturaPendiente.iniciaEn.toISOString() },
    ]);
    await esperarSinCambios(antes);
    expect((await membresiaDe(USUARIO_CARLOS))?.estado).toBe('ACTIVO');
    await control();
  });

  it('RN-25: con BARBERO_CON_CITAS no se aplica ningun otro campo del mismo PATCH', async () => {
    const membresiaCarlos = await idMembresia(USUARIO_CARLOS);
    const antes = await fotografia();

    esperarError(
      await editar(membresiaCarlos, {
        estado: 'INACTIVO',
        nombreVisible: 'Carlitos',
        puedeEditarHorario: true,
      }),
      409,
      'BARBERO_CON_CITAS',
    );
    await esperarSinCambios(antes);
    await control();
  });

  it('RN-25: tras cancelar sus citas futuras, Carlos se desactiva → 200', async () => {
    await baseDatos.cita.updateMany({
      where: { id: { in: [citaFuturaConfirmada.id, citaFuturaPendiente.id] } },
      data: { estado: 'CANCELADA' },
    });

    const datos = await editarBien(await idMembresia(USUARIO_CARLOS), { estado: 'INACTIVO' });

    expect(datos).toMatchObject({ estado: 'INACTIVO', citasFuturas: 0 });
  });

  it('ADM-04: INACTIVO cancela una invitacion (Diego INVITADO → INACTIVO, sin barbero)', async () => {
    const datos = await editarBien(MEMBRESIA_DIEGO, { estado: 'INACTIVO' });

    expect(datos).toEqual({
      membresiaId: MEMBRESIA_DIEGO,
      rol: 'BARBERO',
      estado: 'INACTIVO',
      usuario: { nombre: 'Diego', correo: 'diego@barberly.test' },
      barbero: null,
      citasFuturas: 0,
    });
    expect((await membresiaDe(USUARIO_DIEGO))?.estado).toBe('INACTIVO');
  });

  it('ADM-04: Mario INACTIVO con PerfilBarbero → ACTIVO 200 y vuelve a GET barberos', async () => {
    const membresiaMario = await idMembresia(USUARIO_MARIO);

    const datos = await editarBien(membresiaMario, { estado: 'ACTIVO' });

    expect(datos).toEqual({
      membresiaId: membresiaMario,
      rol: 'BARBERO',
      estado: 'ACTIVO',
      usuario: { nombre: 'Mario', correo: 'mario@barberly.test' },
      barbero: {
        id: MARIO,
        nombreVisible: 'Mario',
        urlFoto: null,
        puedeEditarHorario: false,
        servicios: [CORTE],
      },
      citasFuturas: 0,
    });
    const barberos = await request(app)
      .get(`${RUTA}/${CENTRO}/barberos`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(barberos.body.datos.map((b: { id: string }) => b.id)).toContain(MARIO);
  });

  it.each([
    ['desde INVITADO (Diego)', () => Promise.resolve(MEMBRESIA_DIEGO)],
    ['desde INACTIVO sin PerfilBarbero (Ernesto)', () => Promise.resolve(MEMBRESIA_ERNESTO)],
    ['desde ACTIVO (Carlos)', () => idMembresia(USUARIO_CARLOS)],
  ])('ADM-04: ACTIVO %s → 422 DATOS_INVALIDOS y nada cambia', async (_caso, membresia) => {
    const membresiaId = await membresia();
    const antes = await fotografia();

    esperarInvalido(await editar(membresiaId, { estado: 'ACTIVO' }));
    await esperarSinCambios(antes);
    await control();
  });

  it('estado INVITADO no se puede poner por PATCH → 422 DATOS_INVALIDOS', async () => {
    const antes = await fotografia();

    esperarInvalido(await editar(MEMBRESIA_ERNESTO, { estado: 'INVITADO' }), 'estado');
    await esperarSinCambios(antes);
    await control();
  });
});

// =============================================================================================
describe('D-08: ULTIMO_PROPIETARIO', () => {
  async function segundaPropietaria(estado: 'ACTIVO' | 'INACTIVO') {
    await crearUsuarioDePrueba({
      id: USUARIO_PAULA,
      nombre: 'Paula',
      correo: 'paula@barberly.test',
    });
    await baseDatos.membresia.create({
      data: {
        id: MEMBRESIA_PAULA,
        usuarioId: USUARIO_PAULA,
        barberiaId: CENTRO,
        rol: 'PROPIETARIO',
        estado,
      },
    });
  }

  it('D-08: el unico propietario ACTIVO se desactiva → 409 ULTIMO_PROPIETARIO y sigue ACTIVO', async () => {
    const membresiaPropietario = await idMembresia(PROPIETARIO);
    const antes = await fotografia();

    esperarError(
      await editar(membresiaPropietario, { estado: 'INACTIVO' }),
      409,
      'ULTIMO_PROPIETARIO',
    );
    await esperarSinCambios(antes);
    await control();
  });

  it('D-08: otro propietario INACTIVO no cuenta → 409 ULTIMO_PROPIETARIO', async () => {
    await segundaPropietaria('INACTIVO');
    const membresiaPropietario = await idMembresia(PROPIETARIO);
    const antes = await fotografia();

    esperarError(
      await editar(membresiaPropietario, { estado: 'INACTIVO' }),
      409,
      'ULTIMO_PROPIETARIO',
    );
    await esperarSinCambios(antes);
    await control();
  });

  it('D-08: con dos propietarios ACTIVO, desactivar a uno → 200; la que queda ya no puede desactivarse', async () => {
    await segundaPropietaria('ACTIVO');
    const membresiaPropietario = await idMembresia(PROPIETARIO);

    const datos = await editarBien(membresiaPropietario, { estado: 'INACTIVO' }, USUARIO_PAULA);

    expect(datos).toEqual({
      membresiaId: membresiaPropietario,
      rol: 'PROPIETARIO',
      estado: 'INACTIVO',
      usuario: { nombre: 'Propietario', correo: 'propietario@barberly.test' },
      barbero: null,
      citasFuturas: 0,
    });
    esperarError(
      await editar(MEMBRESIA_PAULA, { estado: 'INACTIVO' }, USUARIO_PAULA),
      409,
      'ULTIMO_PROPIETARIO',
    );
    expect((await membresiaDe(USUARIO_PAULA))?.estado).toBe('ACTIVO');
  });
});

// =============================================================================================
describe('ADM-04, ADM-12: PATCH personal con puedeEditarHorario y nombreVisible', () => {
  it('ADM-12: puedeEditarHorario verdadero para Carlos → 200 con el elemento y guardado en su perfil', async () => {
    const membresiaCarlos = await idMembresia(USUARIO_CARLOS);

    const datos = await editarBien(membresiaCarlos, { puedeEditarHorario: true });

    expect(datos).toEqual({
      membresiaId: membresiaCarlos,
      rol: 'BARBERO',
      estado: 'ACTIVO',
      usuario: { nombre: 'Barbero', correo: 'barbero@barberly.test' },
      barbero: {
        id: CARLOS,
        nombreVisible: 'Carlos',
        urlFoto: null,
        puedeEditarHorario: true,
        servicios: [CORTE, BARBA].sort(),
      },
      citasFuturas: 2,
    });
    const perfil = await baseDatos.perfilBarbero.findUniqueOrThrow({ where: { id: CARLOS } });
    expect(perfil.puedeEditarHorario).toBe(true);
  });

  it('ADM-12: puedeEditarHorario falso le quita el permiso a Luis', async () => {
    const datos = await editarBien(await idMembresia(USUARIO_LUIS), { puedeEditarHorario: false });

    expect(datos.barbero?.puedeEditarHorario).toBe(false);
    const perfil = await baseDatos.perfilBarbero.findUniqueOrThrow({ where: { id: LUIS } });
    expect(perfil.puedeEditarHorario).toBe(false);
  });

  it('nombreVisible cambia el nombre del barbero y GET barberos lo refleja', async () => {
    const datos = await editarBien(await idMembresia(USUARIO_CARLOS), {
      nombreVisible: 'Carlitos',
    });

    expect(datos.barbero?.nombreVisible).toBe('Carlitos');
    expect(
      (await baseDatos.perfilBarbero.findUniqueOrThrow({ where: { id: CARLOS } })).nombreVisible,
    ).toBe('Carlitos');
    const barberos = await request(app)
      .get(`${RUTA}/${CENTRO}/barberos`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(barberos.body.datos).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: CARLOS, nombreVisible: 'Carlitos' })]),
    );
  });

  it('puedeEditarHorario y nombreVisible juntos, en un barbero INACTIVO con perfil → 200', async () => {
    const datos = await editarBien(await idMembresia(USUARIO_MARIO), {
      puedeEditarHorario: true,
      nombreVisible: 'Don Mario',
    });

    expect(datos).toMatchObject({
      estado: 'INACTIVO',
      barbero: { id: MARIO, nombreVisible: 'Don Mario', puedeEditarHorario: true },
    });
  });

  it.each([
    ['puedeEditarHorario', { puedeEditarHorario: true }],
    ['nombreVisible', { nombreVisible: 'Jefe' }],
  ])(
    '%s no aplica a un propietario → 422 DATOS_INVALIDOS y nada cambia',
    async (_campo, cuerpo) => {
      const membresiaPropietario = await idMembresia(PROPIETARIO);
      const antes = await fotografia();

      esperarInvalido(await editar(membresiaPropietario, cuerpo));
      await esperarSinCambios(antes);
      await control();
    },
  );

  it.each([
    ['cuerpo vacio', {}, undefined],
    ['nombreVisible vacio', { nombreVisible: '' }, 'nombreVisible'],
    ['nombreVisible de 81 caracteres', { nombreVisible: 'A'.repeat(81) }, 'nombreVisible'],
    ['nombreVisible que no es texto', { nombreVisible: 123 }, 'nombreVisible'],
    ['puedeEditarHorario que no es booleano', { puedeEditarHorario: 'si' }, 'puedeEditarHorario'],
    ['estado desconocido', { estado: 'BORRADO' }, 'estado'],
    ['un campo extra', { nombreVisible: 'Carlitos', rol: 'PROPIETARIO' }, undefined],
  ])('%s → 422 DATOS_INVALIDOS y nada cambia', async (_caso, cuerpo, campo) => {
    const membresiaCarlos = await idMembresia(USUARIO_CARLOS);
    const antes = await fotografia();

    esperarInvalido(await editar(membresiaCarlos, cuerpo), campo);
    await esperarSinCambios(antes);
    await control();
  });
});

// =============================================================================================
describe('PO-06, PO-07: acceso a PATCH personal', () => {
  it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
    const antes = await fotografia();

    esperarError(
      await request(app)
        .patch(`${RUTA}/${CENTRO}/personal/${MEMBRESIA_DIEGO}`)
        .send({ estado: 'INACTIVO' }),
      401,
      'AUTENTICACION_REQUERIDA',
    );
    await esperarSinCambios(antes);
  });

  it('§2.4: Carlos (barbero de Centro) no se da permiso a si mismo → 403 ACCESO_DENEGADO', async () => {
    const membresiaCarlos = await idMembresia(USUARIO_CARLOS);
    const antes = await fotografia();

    esperarError(
      await editar(membresiaCarlos, { puedeEditarHorario: true }, USUARIO_CARLOS),
      403,
      'ACCESO_DENEGADO',
    );
    await esperarSinCambios(antes);
  });

  it.each([
    ['PO-07, D-18: un cliente sin membresia', CLIENTE],
    ['PO-06: la propietaria de Norte', PROPIETARIA_NORTE],
    ['PO-06: el barbero de Norte', USUARIO_ANDRES],
  ])('%s en Centro → 404 NO_ENCONTRADO y nada cambia', async (_caso, usuarioId) => {
    const antes = await fotografia();

    esperarError(
      await editar(MEMBRESIA_DIEGO, { estado: 'INACTIVO' }, usuarioId),
      404,
      'NO_ENCONTRADO',
    );
    await esperarSinCambios(antes);
    await control();
  });

  it('PO-06: el propietario de Centro con la membresia de Andres (Norte) → 404 NO_ENCONTRADO', async () => {
    const membresiaAndres = await idMembresia(USUARIO_ANDRES, NORTE);
    const antes = await fotografia();

    esperarError(await editar(membresiaAndres, { estado: 'INACTIVO' }), 404, 'NO_ENCONTRADO');
    esperarError(
      await editar(membresiaAndres, { nombreVisible: 'Ajeno' }, PROPIETARIO, NORTE),
      404,
      'NO_ENCONTRADO',
    );
    await esperarSinCambios(antes);
    await control();
  });

  it('membresia inexistente o id que no es UUID → 404 NO_ENCONTRADO', async () => {
    esperarError(await editar(idPrueba(99_999), { estado: 'INACTIVO' }), 404, 'NO_ENCONTRADO');
    esperarError(await editar('no-es-uuid', { estado: 'INACTIVO' }), 404, 'NO_ENCONTRADO');
    expect(await auditorias()).toEqual([]);
    await control();
  });
});
