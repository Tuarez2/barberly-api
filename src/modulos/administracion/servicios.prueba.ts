// Servicios de la barberia (T2.3, ADM-02, ADM-14, RN-21, RN-22, HU-ADM-01, D-49, PO-06, PO-07).
// Especificacion: docs/especificaciones/administracion.md (Contratos; Reglas aplicables; Criterios
// HU-ADM-01, RN-21, Hueco 3, D-49, PO-06/PO-07).
// - POST /barberias/:id/servicios `{ nombre, descripcion?, etiquetasEstilo?, precio, duracionMinutos }`
//   → 201 `{ datos: <servicio> }`; `<servicio>` = `{ id, nombre, descripcion, etiquetasEstilo,
//   precio, duracionMinutos, activo }`.
// - PATCH /barberias/:id/servicios/:servicioId: los mismos campos y `activo`, al menos uno → 200.
//   Nunca se elimina (RN-21); las citas conservan precio y duracion (RN-02, RN-03).
// - GET /barberias/:id/servicios?incluirInactivos=true: solo P, activos e inactivos con <servicio>.
// - `etiquetasEstilo` (D-49): arreglo de `codigo` de ESTILOS_CORTE, sin repetir, por defecto [];
//   en PATCH reemplaza el conjunto.
// Rol P: sin membresia ACTIVO → NO_ENCONTRADO (D-18); barbero de la barberia → ACCESO_DENEGADO.
// Audita. Fuera de esta tarea: el recalculo de `publicada` (T2.7).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { ESTILOS_CORTE } from '../../compartido/contrato';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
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
const CORTE = IDS_PRUEBA.servicioCorte; // Centro
const BARBA = IDS_PRUEBA.servicioBarba; // Centro
const CORTE_NORTE = IDS_PRUEBA.servicioOtra; // Norte
const PROPIETARIO = IDS_PRUEBA.propietario; // Centro
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero; // barbero de Centro
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra; // barbero de Norte
const CLIENTE = IDS_PRUEBA.cliente; // sin membresias
// Propietario de Centro con su membresia INACTIVO (D-18: sin membresia ACTIVO → 404).
const PROPIETARIO_INACTIVO = idPrueba(111);

const AHORA = new Date('2026-12-01T15:00:00.000Z'); // 10:00 en America/Guayaquil
const CITA_FUTURA = new Date('2026-12-10T15:00:00.000Z');

// Lista fija de D-49 (administracion.md, Contratos), en el orden de la especificacion.
const CODIGOS_ESTILOS = [
  'fade',
  'fade-bajo',
  'fade-alto',
  'taper',
  'undercut',
  'buzz-cut',
  'pompadour',
  'quiff',
  'crew-cut',
  'french-crop',
  'side-part',
  'slick-back',
  'mohicano',
  'cesar',
  'flat-top',
  'mullet',
  'texturizado',
  'afro-natural',
];

const SERVICIO_VALIDO = { nombre: 'Corte', precio: '25.00', duracionMinutos: 30 };

function crear(id: string, cuerpo: unknown, usuarioId: string = PROPIETARIO) {
  return request(app)
    .post(`${RUTA}/${id}/servicios`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo as object);
}

function editar(id: string, servicioId: string, cuerpo: unknown, usuarioId: string = PROPIETARIO) {
  return request(app)
    .patch(`${RUTA}/${id}/servicios/${servicioId}`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo as object);
}

function listar(id: string, usuarioId: string, consulta = 'incluirInactivos=true') {
  const ruta = consulta ? `${RUTA}/${id}/servicios?${consulta}` : `${RUTA}/${id}/servicios`;
  return request(app)
    .get(ruta)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}

// Exigen el exito primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function crearBien(
  cuerpo: Record<string, unknown>,
  id: string = CENTRO,
  usuarioId = PROPIETARIO,
) {
  const respuesta = await crear(id, cuerpo, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
  return respuesta.body.datos as Record<string, unknown>;
}

async function editarBien(servicioId: string, cuerpo: Record<string, unknown>) {
  const respuesta = await editar(CENTRO, servicioId, cuerpo);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Record<string, unknown>;
}

async function listarBien(usuarioId: string = PROPIETARIO, id: string = CENTRO) {
  const respuesta = await listar(id, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Record<string, unknown>[];
}

// GET publico (sin incluirInactivos) como lo ve un cliente.
async function publicos(id: string = CENTRO) {
  const respuesta = await listar(id, CLIENTE, '');
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Record<string, unknown>[];
}

const servicios = () => baseDatos.servicio.findMany({ orderBy: { id: 'asc' } });
const leerServicio = (id: string) => baseDatos.servicio.findUniqueOrThrow({ where: { id } });
const auditorias = () => baseDatos.registroAuditoria.findMany({ orderBy: { creadoEn: 'asc' } });

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error?.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}

// Control para los casos de error: el propietario si puede crear y editar, asi la prueba no pasa
// mientras las rutas no existan.
async function control() {
  await crearBien({ nombre: 'Control', precio: '10.00', duracionMinutos: 15 });
  await editarBien(CORTE, { nombre: 'Corte control' });
}

// 422 DATOS_INVALIDOS (con el campo en detalles si se indica); ningun servicio cambia y no se audita.
async function esperarInvalido(enviar: () => Promise<request.Response>, campo?: string) {
  const antes = await servicios();
  const respuesta = await enviar();

  esperarError(respuesta, 422, 'DATOS_INVALIDOS');
  if (campo) {
    expect(respuesta.body.error.detalles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ campo: expect.stringMatching(new RegExp(`^${campo}`)) }),
      ]),
    );
  }
  expect(await servicios()).toEqual(antes);
  expect(await auditorias()).toEqual([]);
  await control();
}

const crearInvalido = (cuerpo: unknown, campo?: string) =>
  esperarInvalido(() => crear(CENTRO, cuerpo), campo);
const editarInvalido = (cuerpo: unknown, campo?: string) =>
  esperarInvalido(() => editar(CENTRO, CORTE, cuerpo), campo);

beforeEach(async () => {
  await limpiarBase();
  // Centro (propietario; Carlos; Corte clasico y Barba) y Norte (propietaria otra; Andres;
  // Corte clasico), publicadas; mas el cliente.
  await escenarioBase();
  await crearUsuarioDePrueba({
    id: PROPIETARIO_INACTIVO,
    nombre: 'Propietario inactivo',
    correo: 'propietario.inactivo@barberly.test',
  });
  await baseDatos.membresia.create({
    data: {
      id: idPrueba(611),
      usuarioId: PROPIETARIO_INACTIVO,
      barberiaId: CENTRO,
      rol: 'PROPIETARIO',
      estado: 'INACTIVO',
    },
  });
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('HU-ADM-01, ADM-02: POST /api/v1/barberias/:id/servicios', () => {
  it('HU-ADM-01: ("Corte", "25.00", 30) → 201 { datos: <servicio> } y el GET publico lo lista', async () => {
    const respuesta = await crear(CENTRO, SERVICIO_VALIDO);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(respuesta.body).toEqual({
      datos: {
        id: expect.any(String),
        nombre: 'Corte',
        descripcion: null,
        etiquetasEstilo: [],
        precio: '25.00',
        duracionMinutos: 30,
        activo: true,
        sinAnticipo: false,
      },
    });
    const id = respuesta.body.datos.id as string;
    const fila = await leerServicio(id);
    expect(fila).toMatchObject({
      barberiaId: CENTRO,
      nombre: 'Corte',
      descripcion: null,
      etiquetasEstilo: [],
      duracionMinutos: 30,
      activo: true,
    });
    expect(fila.precio.toFixed(2)).toBe('25.00');

    expect(await publicos()).toEqual(
      expect.arrayContaining([
        { id, nombre: 'Corte', descripcion: null, precio: '25.00', duracionMinutos: 30 },
      ]),
    );
  });

  it('ADM-02: con descripcion y etiquetasEstilo las devuelve y las guarda', async () => {
    const datos = await crearBien({
      ...SERVICIO_VALIDO,
      descripcion: 'Degradado con navaja',
      etiquetasEstilo: ['fade', 'undercut'],
    });

    expect(datos).toMatchObject({
      descripcion: 'Degradado con navaja',
      etiquetasEstilo: ['fade', 'undercut'],
    });
    expect(await leerServicio(datos.id as string)).toMatchObject({
      descripcion: 'Degradado con navaja',
      etiquetasEstilo: ['fade', 'undercut'],
    });
  });

  it('ADM-02: el nombre es unico por barberia: Norte puede crear "Barba" aunque Centro la tenga', async () => {
    const datos = await crearBien(
      { nombre: 'Barba', precio: '5.00', duracionMinutos: 30 },
      NORTE,
      PROPIETARIA_NORTE,
    );

    expect((await leerServicio(datos.id as string)).barberiaId).toBe(NORTE);
  });

  it('Reglas aplicables: audita la creacion con la barberia, el actor y el servicio', async () => {
    const datos = await crearBien(SERVICIO_VALIDO);

    const registros = await auditorias();
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      barberiaId: CENTRO,
      actorId: PROPIETARIO,
      entidadId: datos.id,
      accion: expect.any(String),
      tipoEntidad: expect.any(String),
    });
  });
});

describe('RN-22, ADM-02: validaciones de POST servicios', () => {
  describe('limites que se aceptan', () => {
    it.each([
      ['duracion 15 (minimo)', { duracionMinutos: 15 }],
      ['duracion 240 (maximo)', { duracionMinutos: 240 }],
      ['duracion 45 (multiplo de 15)', { duracionMinutos: 45 }],
      ['precio 0.01', { precio: '0.01' }],
      ['precio 999999.99', { precio: '999999.99' }],
      ['nombre de 1 caracter', { nombre: 'C' }],
      ['nombre de 80 caracteres', { nombre: 'N'.repeat(80) }],
      ['descripcion de 300 caracteres', { descripcion: 'd'.repeat(300) }],
    ])('acepta %s', async (_caso, cambio) => {
      const cuerpo = { ...SERVICIO_VALIDO, ...cambio };
      const datos = await crearBien(cuerpo);
      expect(datos).toMatchObject(cambio);
    });
  });

  it.each([
    ['0', 0],
    ['10', 10],
    ['20 (criterio)', 20],
    ['245 (no es multiplo)', 245],
    ['255 (criterio, multiplo pero mayor que 240)', 255],
    ['-15', -15],
    ['22.5', 22.5],
    ['nulo', null],
  ])('RN-22: rechaza duracionMinutos %s', async (_caso, duracionMinutos) => {
    await crearInvalido({ ...SERVICIO_VALIDO, duracionMinutos }, 'duracionMinutos');
  });

  it.each([
    ['0 (criterio)', '0'],
    ['0.00', '0.00'],
    ['negativo', '-5.00'],
    ['3 decimales', '25.999'],
    ['no numerico', 'abc'],
    ['mayor que la columna (8,2)', '1000000.00'],
    ['nulo', null],
  ])('RN-22: rechaza precio %s', async (_caso, precio) => {
    await crearInvalido({ ...SERVICIO_VALIDO, precio }, 'precio');
  });

  it.each([
    ['vacio', ''],
    ['81 caracteres', 'N'.repeat(81)],
    ['no es texto', 123],
    ['nulo', null],
  ])('rechaza nombre %s', async (_caso, nombre) => {
    await crearInvalido({ ...SERVICIO_VALIDO, nombre }, 'nombre');
  });

  it('rechaza descripcion de 301 caracteres', async () => {
    await crearInvalido({ ...SERVICIO_VALIDO, descripcion: 'd'.repeat(301) }, 'descripcion');
  });

  it('HU-ADM-01: nombre repetido en la barberia → 422 DATOS_INVALIDOS', async () => {
    await crearInvalido({ ...SERVICIO_VALIDO, nombre: 'Corte clasico' });
  });

  it('nombre repetido de un servicio inactivo tambien → 422 DATOS_INVALIDOS', async () => {
    await baseDatos.servicio.update({ where: { id: BARBA }, data: { activo: false } });
    await crearInvalido({ ...SERVICIO_VALIDO, nombre: 'Barba' });
  });

  it.each([
    ['sin nombre', { precio: '25.00', duracionMinutos: 30 }, 'nombre'],
    ['sin precio', { nombre: 'Corte', duracionMinutos: 30 }, 'precio'],
    ['sin duracionMinutos', { nombre: 'Corte', precio: '25.00' }, 'duracionMinutos'],
  ])('rechaza %s', async (_caso, cuerpo, campo) => {
    await crearInvalido(cuerpo, campo);
  });

  it('sin cuerpo → 422 DATOS_INVALIDOS', async () => {
    await esperarInvalido(() =>
      request(app)
        .post(`${RUTA}/${CENTRO}/servicios`)
        .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO))),
    );
  });

  it.each([
    ['activo', { activo: false }],
    ['id', { id: idPrueba(999) }],
    ['barberiaId', { barberiaId: NORTE }],
    ['desconocido', { otroCampo: 'x' }],
  ])('campo extra %s → 422 DATOS_INVALIDOS sin crear nada', async (_caso, extra) => {
    await crearInvalido({ ...SERVICIO_VALIDO, ...extra });
  });
});

describe('D-49: etiquetasEstilo con la lista fija ESTILOS_CORTE', () => {
  it('D-49, D-131: la lista fija tiene 111 cortes y conserva los 18 codigos de siempre', () => {
    const codigos = ESTILOS_CORTE.map((estilo) => estilo.codigo);
    expect(codigos).toHaveLength(111);
    expect(new Set(codigos).size).toBe(111);
    expect(codigos).toEqual(expect.arrayContaining(CODIGOS_ESTILOS));
    for (const { codigo } of ESTILOS_CORTE) expect(codigo).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('D-49: ["fade","undercut"] → 201 y <servicio> las devuelve como arreglo', async () => {
    const datos = await crearBien({ ...SERVICIO_VALIDO, etiquetasEstilo: ['fade', 'undercut'] });

    expect(datos.etiquetasEstilo).toEqual(['fade', 'undercut']);
  });

  it('D-131: un servicio con los 111 cortes se crea y se edita sin pasar el límite del cuerpo', async () => {
    const todos = ESTILOS_CORTE.map((estilo) => estilo.codigo);

    const datos = await crearBien({ ...SERVICIO_VALIDO, etiquetasEstilo: todos });
    const editado = await editarBien(datos.id as string, {
      etiquetasEstilo: [...todos].reverse(),
    });

    expect(datos.etiquetasEstilo).toHaveLength(111);
    expect(editado.etiquetasEstilo).toEqual([...todos].reverse());
  });

  it('D-49: omitido o [] da []', async () => {
    const omitido = await crearBien({ ...SERVICIO_VALIDO, nombre: 'Sin etiquetas' });
    const vacio = await crearBien({
      ...SERVICIO_VALIDO,
      nombre: 'Etiquetas vacias',
      etiquetasEstilo: [],
    });

    expect(omitido.etiquetasEstilo).toEqual([]);
    expect(vacio.etiquetasEstilo).toEqual([]);
    expect((await leerServicio(omitido.id as string)).etiquetasEstilo).toEqual([]);
    expect((await leerServicio(vacio.id as string)).etiquetasEstilo).toEqual([]);
  });

  it('D-49: acepta los 18 codigos de la lista a la vez', async () => {
    const codigos = ESTILOS_CORTE.map((estilo) => estilo.codigo);

    const datos = await crearBien({ ...SERVICIO_VALIDO, etiquetasEstilo: codigos });

    expect(datos.etiquetasEstilo).toEqual(codigos);
  });

  it.each([
    ['repetido ["fade","fade"]', ['fade', 'fade']],
    ['con mayuscula ["Fade"]', ['Fade']],
    ['fuera de la lista ["rapado"]', ['rapado']],
    ['uno valido y otro fuera de la lista', ['fade', 'rapado']],
    ['nombre en vez de codigo ["Buzz cut"]', ['Buzz cut']],
    ['texto en vez de arreglo', 'fade'],
    ['texto separado por comas', 'fade,undercut'],
    ['arreglo con un numero', [1]],
  ])('D-49: rechaza etiquetasEstilo %s', async (_caso, etiquetasEstilo) => {
    await crearInvalido({ ...SERVICIO_VALIDO, etiquetasEstilo }, 'etiquetasEstilo');
  });
});

describe('HU-ADM-01, ADM-14, RN-21: PATCH /api/v1/barberias/:id/servicios/:servicioId', () => {
  it('RN-21: con una cita futura a "25.00", PATCH { precio: "30.00", activo: false } → 200, la cita conserva "25.00" y el publico ya no lo muestra; { activo: true } lo restituye', async () => {
    await baseDatos.servicio.update({ where: { id: CORTE }, data: { precio: '25.00' } });
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: CORTE,
      iniciaEn: CITA_FUTURA,
    });

    const respuesta = await editar(CENTRO, CORTE, { precio: '30.00', activo: false });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body).toEqual({
      datos: {
        id: CORTE,
        nombre: 'Corte clasico',
        descripcion: null,
        etiquetasEstilo: ['side-part', 'crew-cut', 'taper'],
        precio: '30.00',
        duracionMinutos: 30,
        activo: false,
        sinAnticipo: false,
      },
    });
    const citaDespues = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } });
    expect(citaDespues.precioReserva.toFixed(2)).toBe('25.00');
    expect(citaDespues.duracionReserva).toBe(30);
    expect(citaDespues.estado).toBe('CONFIRMADA');
    expect((await publicos()).map((servicio) => servicio.id)).not.toContain(CORTE);

    const reactivado = await editarBien(CORTE, { activo: true });

    expect(reactivado).toMatchObject({ id: CORTE, activo: true, precio: '30.00' });
    expect(await publicos()).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: CORTE, precio: '30.00' })]),
    );
  });

  it('RN-21: nunca se elimina: desactivado sigue en la base con sus citas', async () => {
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: CORTE,
      iniciaEn: CITA_FUTURA,
    });

    await editarBien(CORTE, { activo: false });

    const fila = await leerServicio(CORTE);
    expect(fila.activo).toBe(false);
    expect(await baseDatos.cita.count({ where: { servicioId: CORTE } })).toBe(1);
  });

  it('ADM-02: un solo campo cambia solo ese dato', async () => {
    const antes = await leerServicio(CORTE);

    const datos = await editarBien(CORTE, { nombre: 'Corte ejecutivo' });

    expect(datos).toMatchObject({
      nombre: 'Corte ejecutivo',
      precio: antes.precio.toFixed(2),
      duracionMinutos: antes.duracionMinutos,
      etiquetasEstilo: antes.etiquetasEstilo,
      activo: true,
    });
    expect(await leerServicio(CORTE)).toMatchObject({
      nombre: 'Corte ejecutivo',
      duracionMinutos: antes.duracionMinutos,
      etiquetasEstilo: antes.etiquetasEstilo,
      activo: true,
    });
  });

  it('D-62: PATCH { sinAnticipo: true } → 200 con sinAnticipo true, no toca lo demas; { sinAnticipo: false } lo revierte', async () => {
    const antes = await leerServicio(BARBA);

    const datos = await editarBien(BARBA, { sinAnticipo: true });

    expect(datos).toMatchObject({ id: BARBA, sinAnticipo: true, nombre: antes.nombre });
    expect(await leerServicio(BARBA)).toMatchObject({
      sinAnticipo: true,
      nombre: antes.nombre,
      activo: true,
    });
    expect((await leerServicio(CORTE)).sinAnticipo).toBe(false);

    expect(await editarBien(BARBA, { sinAnticipo: false })).toMatchObject({ sinAnticipo: false });
    expect((await leerServicio(BARBA)).sinAnticipo).toBe(false);
  });

  it('D-62: sinAnticipo que no es booleano → 422 DATOS_INVALIDOS', async () => {
    await editarInvalido({ sinAnticipo: 'si' }, 'sinAnticipo');
  });

  it('ADM-02: edita descripcion, precio y duracion', async () => {
    const datos = await editarBien(CORTE, {
      descripcion: 'Con lavado',
      precio: '12.50',
      duracionMinutos: 45,
    });

    expect(datos).toMatchObject({
      descripcion: 'Con lavado',
      precio: '12.50',
      duracionMinutos: 45,
    });
    const fila = await leerServicio(CORTE);
    expect(fila.precio.toFixed(2)).toBe('12.50');
    expect(fila.duracionMinutos).toBe(45);
  });

  it('D-49: PATCH ["buzz-cut"] reemplaza el conjunto y [] lo vacia', async () => {
    const reemplazado = await editarBien(CORTE, { etiquetasEstilo: ['buzz-cut'] });

    expect(reemplazado.etiquetasEstilo).toEqual(['buzz-cut']);
    expect((await leerServicio(CORTE)).etiquetasEstilo).toEqual(['buzz-cut']);

    const vaciado = await editarBien(CORTE, { etiquetasEstilo: [] });

    expect(vaciado.etiquetasEstilo).toEqual([]);
    expect((await leerServicio(CORTE)).etiquetasEstilo).toEqual([]);
  });

  it('ADM-02: conservar su propio nombre no cuenta como repetido', async () => {
    const datos = await editarBien(CORTE, { nombre: 'Corte clasico', precio: '9.00' });

    expect(datos).toMatchObject({ nombre: 'Corte clasico', precio: '9.00' });
  });

  it('PO-06: editar un servicio de Centro no toca los de Norte', async () => {
    const norte = await leerServicio(CORTE_NORTE);

    await editarBien(CORTE, { nombre: 'Otro nombre', precio: '20.00', activo: false });

    expect(await leerServicio(CORTE_NORTE)).toEqual(norte);
  });

  it('Reglas aplicables: audita la edicion con la barberia, el actor y el servicio', async () => {
    await editarBien(CORTE, { activo: false });

    const registros = await auditorias();
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      barberiaId: CENTRO,
      actorId: PROPIETARIO,
      entidadId: CORTE,
      accion: expect.any(String),
      tipoEntidad: expect.any(String),
    });
  });
});

describe('RN-22, D-49: validaciones de PATCH servicios', () => {
  it('cuerpo vacio {} → 422 DATOS_INVALIDOS (al menos un campo)', async () => {
    await editarInvalido({});
  });

  it.each([
    ['precio 0', { precio: '0' }, 'precio'],
    ['precio con 3 decimales', { precio: '25.999' }, 'precio'],
    ['duracion 20', { duracionMinutos: 20 }, 'duracionMinutos'],
    ['duracion 255', { duracionMinutos: 255 }, 'duracionMinutos'],
    ['nombre vacio', { nombre: '' }, 'nombre'],
    ['nombre de 81 caracteres', { nombre: 'N'.repeat(81) }, 'nombre'],
    ['descripcion de 301 caracteres', { descripcion: 'd'.repeat(301) }, 'descripcion'],
    ['activo que no es booleano', { activo: 'no' }, 'activo'],
    ['etiquetas repetidas', { etiquetasEstilo: ['fade', 'fade'] }, 'etiquetasEstilo'],
    ['etiqueta fuera de la lista', { etiquetasEstilo: ['rapado'] }, 'etiquetasEstilo'],
    ['etiquetas como texto', { etiquetasEstilo: 'fade' }, 'etiquetasEstilo'],
  ])('rechaza %s', async (_caso, cuerpo, campo) => {
    await editarInvalido(cuerpo, campo);
  });

  it('HU-ADM-01: renombrar con el nombre de otro servicio de la barberia → 422 DATOS_INVALIDOS', async () => {
    await editarInvalido({ nombre: 'Barba' });
  });

  it.each([
    ['id', { id: idPrueba(999) }],
    ['barberiaId', { barberiaId: NORTE }],
    ['desconocido', { otroCampo: 'x' }],
  ])(
    'campo extra %s (junto a uno valido) → 422 DATOS_INVALIDOS sin cambios',
    async (_caso, extra) => {
      await editarInvalido({ nombre: 'Valido', ...extra });
    },
  );

  it('PO-06: un servicio de otra barberia por la ruta de Centro → 404 NO_ENCONTRADO', async () => {
    const antes = await leerServicio(CORTE_NORTE);

    esperarError(await editar(CENTRO, CORTE_NORTE, { activo: false }), 404, 'NO_ENCONTRADO');
    expect(await leerServicio(CORTE_NORTE)).toEqual(antes);
    expect(await auditorias()).toEqual([]);
    await control();
  });

  it('servicio inexistente o id que no es UUID → 404 NO_ENCONTRADO', async () => {
    esperarError(await editar(CENTRO, idPrueba(99_999), { activo: false }), 404, 'NO_ENCONTRADO');
    esperarError(await editar(CENTRO, 'no-es-uuid', { activo: false }), 404, 'NO_ENCONTRADO');
    expect(await auditorias()).toEqual([]);
    await control();
  });
});

describe('Hueco 3: GET /api/v1/barberias/:id/servicios?incluirInactivos=true (solo P)', () => {
  beforeEach(async () => {
    await baseDatos.servicio.update({ where: { id: BARBA }, data: { activo: false } });
  });

  it('Hueco 3: el propietario ve activos e inactivos con <servicio>; el inactivo con activo falso', async () => {
    const datos = await listarBien();

    expect(datos).toHaveLength(2);
    expect(datos).toEqual(
      expect.arrayContaining([
        {
          id: CORTE,
          nombre: 'Corte clasico',
          descripcion: null,
          etiquetasEstilo: ['side-part', 'crew-cut', 'taper'],
          precio: '8.00',
          duracionMinutos: 30,
          activo: true,
          sinAnticipo: false,
        },
        {
          id: BARBA,
          nombre: 'Barba',
          descripcion: null,
          etiquetasEstilo: ['fade', 'texturizado'],
          precio: '5.00',
          duracionMinutos: 30,
          activo: false,
          sinAnticipo: false,
        },
      ]),
    );
  });

  it('PO-06: solo trae los servicios de su barberia', async () => {
    const ids = (await listarBien()).map((servicio) => servicio.id);

    expect(ids).not.toContain(CORTE_NORTE);
  });

  it('BUS-06: sin el parametro no cambia: solo activos y sin etiquetasEstilo ni activo', async () => {
    await listarBien(); // la ruta con incluirInactivos existe

    const respuesta = await listar(CENTRO, PROPIETARIO, '');

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos).toEqual([
      {
        id: CORTE,
        nombre: 'Corte clasico',
        descripcion: null,
        precio: '8.00',
        duracionMinutos: 30,
      },
    ]);
  });

  it('Hueco 3: un barbero de la barberia → 403 ACCESO_DENEGADO', async () => {
    esperarError(await listar(CENTRO, USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
    await listarBien();
  });

  it('PO-07, D-18: un cliente sin membresia → 404 NO_ENCONTRADO', async () => {
    esperarError(await listar(CENTRO, CLIENTE), 404, 'NO_ENCONTRADO');
    await listarBien();
  });

  it('D-18: un propietario con membresia INACTIVO → 404 NO_ENCONTRADO', async () => {
    esperarError(await listar(CENTRO, PROPIETARIO_INACTIVO), 404, 'NO_ENCONTRADO');
    await listarBien();
  });

  it('PO-06: la propietaria y el barbero de Norte en Centro → 404 NO_ENCONTRADO', async () => {
    esperarError(await listar(CENTRO, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
    esperarError(await listar(CENTRO, USUARIO_ANDRES), 404, 'NO_ENCONTRADO');
    await listarBien();
  });

  it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await request(app).get(`${RUTA}/${CENTRO}/servicios?incluirInactivos=true`);

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
  });

  it.each([
    ['valor distinto de true', 'incluirInactivos=si'],
    ['parametro extra', 'incluirInactivos=true&otro=1'],
  ])('%s → 422 DATOS_INVALIDOS', async (_caso, consulta) => {
    esperarError(await listar(CENTRO, PROPIETARIO, consulta), 422, 'DATOS_INVALIDOS');
    await listarBien();
  });
});

describe('PO-06, PO-07, D-18: acceso a POST y PATCH servicios (rol P)', () => {
  const nuevo = { nombre: 'Intruso', precio: '1.00', duracionMinutos: 15 };
  const cambio = { activo: false };

  async function esperarSinCambios(antes: Awaited<ReturnType<typeof servicios>>) {
    expect(await servicios()).toEqual(antes);
    expect(await auditorias()).toEqual([]);
  }

  it('sin token → 401 AUTENTICACION_REQUERIDA en POST y PATCH', async () => {
    const antes = await servicios();

    esperarError(
      await request(app).post(`${RUTA}/${CENTRO}/servicios`).send(nuevo),
      401,
      'AUTENTICACION_REQUERIDA',
    );
    esperarError(
      await request(app).patch(`${RUTA}/${CENTRO}/servicios/${CORTE}`).send(cambio),
      401,
      'AUTENTICACION_REQUERIDA',
    );
    await esperarSinCambios(antes);
  });

  it('§2.4: el barbero de la barberia → 403 ACCESO_DENEGADO en POST y PATCH', async () => {
    const antes = await servicios();

    esperarError(await crear(CENTRO, nuevo, USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
    esperarError(await editar(CENTRO, CORTE, cambio, USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
    await esperarSinCambios(antes);
    await control();
  });

  it.each([
    ['PO-07, D-18: un cliente sin membresia', CLIENTE],
    ['D-18: un propietario con membresia INACTIVO', PROPIETARIO_INACTIVO],
    ['PO-06: la propietaria de Norte', PROPIETARIA_NORTE],
    ['PO-06: el barbero de Norte', USUARIO_ANDRES],
  ])('%s en Centro → 404 NO_ENCONTRADO en POST y PATCH', async (_caso, usuarioId) => {
    const antes = await servicios();

    esperarError(await crear(CENTRO, nuevo, usuarioId), 404, 'NO_ENCONTRADO');
    esperarError(await editar(CENTRO, CORTE, cambio, usuarioId), 404, 'NO_ENCONTRADO');
    await esperarSinCambios(antes);
    await control();
  });

  it('PO-06: el propietario de Centro no crea ni edita en Norte → 404 NO_ENCONTRADO', async () => {
    const antes = await servicios();

    esperarError(await crear(NORTE, nuevo), 404, 'NO_ENCONTRADO');
    esperarError(await editar(NORTE, CORTE_NORTE, cambio), 404, 'NO_ENCONTRADO');
    await esperarSinCambios(antes);
    await control();
  });

  it('PO-06: ni con el id de su propio servicio bajo la ruta de Norte → 404 NO_ENCONTRADO', async () => {
    const antes = await servicios();

    esperarError(await editar(NORTE, CORTE, cambio), 404, 'NO_ENCONTRADO');
    await esperarSinCambios(antes);
    await control();
  });

  it('barberia inexistente o id que no es UUID → 404 NO_ENCONTRADO', async () => {
    esperarError(await crear(idPrueba(99_999), nuevo), 404, 'NO_ENCONTRADO');
    esperarError(await crear('no-es-uuid', nuevo), 404, 'NO_ENCONTRADO');
    expect(await auditorias()).toEqual([]);
    await control();
  });

  it('D-18: barberia inactiva → 404 NO_ENCONTRADO aun para su propietaria', async () => {
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { activo: false } });
    const antes = await servicios();

    esperarError(await crear(NORTE, nuevo, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
    esperarError(await editar(NORTE, CORTE_NORTE, cambio, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
    await esperarSinCambios(antes);
    await control();
  });
});
