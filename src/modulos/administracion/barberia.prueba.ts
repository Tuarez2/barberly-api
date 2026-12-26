// Editar los datos de la barberia, PATCH /barberias/:id (T2.2, ADM-01, PO-06, PO-07, D-07, D-18).
// Especificacion: docs/especificaciones/administracion.md (Contratos; Reglas aplicables; Criterios
// ADM-01, PO-06/PO-07) y, para las validaciones y el telefono, autenticacion.md (POST /barberias).
// Cuerpo `{ nombre?, descripcion?, direccion?, telefono? }` con al menos uno; campo extra →
// DATOS_INVALIDOS. 200 con la forma del 201 de POST /barberias mas `urlPortada`.
// Rol P: sin membresia ACTIVO en la barberia → NO_ENCONTRADO (D-18); barbero de la barberia →
// ACCESO_DENEGADO (§2.4). Audita y recalcula `publicada` si cambia el pin (D-152, RN-ADM-B).
// Fuera de esta tarea: reglas de reserva y anticipo en la misma ruta (ADM-10, ADM-15).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import {
  type AlmacenArchivosDePrueba,
  desinstalarAlmacenDePrueba,
  instalarAlmacenDePrueba,
} from '../../pruebas/almacen-archivos';
import {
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
const PROPIETARIO = IDS_PRUEBA.propietario; // Centro
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero; // barbero de Centro
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra; // barbero de Norte
const CLIENTE = IDS_PRUEBA.cliente; // sin membresias
// Propietario de Centro con su membresia INACTIVO (D-18: sin membresia ACTIVO → 404).
const PROPIETARIO_INACTIVO = idPrueba(111);

let almacen: AlmacenArchivosDePrueba;

function editar(id: string, cuerpo: unknown, usuarioId: string = PROPIETARIO) {
  return request(app)
    .patch(`${RUTA}/${id}`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo as object);
}
// Exige 200 primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function editarBien(cuerpo: Record<string, unknown>, usuarioId: string = PROPIETARIO) {
  const respuesta = await editar(CENTRO, cuerpo, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Record<string, unknown>;
}

const leer = (id: string = CENTRO) => baseDatos.barberia.findUniqueOrThrow({ where: { id } });
const auditorias = () => baseDatos.registroAuditoria.findMany({ orderBy: { creadoEn: 'asc' } });

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error?.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}

// Control para los casos 404, 403 y 422: el propietario si puede editar, asi la prueba no pasa
// mientras la ruta no exista.
async function control() {
  await editarBien({ nombre: 'Control' });
}

// 422 DATOS_INVALIDOS con el campo en detalles; la barberia no cambia y no se audita.
async function esperarInvalido(cuerpo: unknown, campo?: string) {
  const antes = await leer();
  const respuesta = await editar(CENTRO, cuerpo);

  esperarError(respuesta, 422, 'DATOS_INVALIDOS');
  expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
  if (campo) {
    expect(respuesta.body.error.detalles).toEqual(
      expect.arrayContaining([expect.objectContaining({ campo })]),
    );
  }
  expect(await leer()).toEqual(antes);
  expect(await auditorias()).toEqual([]);
  await control();
}

beforeEach(async () => {
  await limpiarBase();
  // Centro (propietario; Carlos) y Norte (propietaria otra; Andres), publicadas; mas el cliente.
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
  almacen = instalarAlmacenDePrueba();
});

afterEach(() => {
  desinstalarAlmacenDePrueba();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('ADM-01: PATCH /api/v1/barberias/:id', () => {
  it('ADM-01: el propietario edita los cuatro datos: 200 { datos } con la forma del 201 de POST /barberias mas urlPortada', async () => {
    const membresia = await baseDatos.membresia.findFirstOrThrow({
      where: { usuarioId: PROPIETARIO, barberiaId: CENTRO },
    });

    const respuesta = await editar(CENTRO, {
      nombre: 'Corte Fino Centro',
      descripcion: 'Cortes clasicos y modernos',
      direccion: 'Av. Amazonas 123',
      telefono: '0991234567',
    });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body).toEqual({
      datos: {
        id: CENTRO,
        nombre: 'Corte Fino Centro',
        descripcion: 'Cortes clasicos y modernos',
        direccion: 'Av. Amazonas 123',
        telefono: '+593991234567',
        publicada: true,
        activo: true,
        membresia: { id: membresia.id, rol: 'PROPIETARIO', estado: 'ACTIVO' },
        urlPortada: null,
        // T8.18 (D-58): siempre presentes, number | null, envie o no el pin.
        latitud: null,
        longitud: null,
      },
    });
    expect(await leer()).toMatchObject({
      nombre: 'Corte Fino Centro',
      descripcion: 'Cortes clasicos y modernos',
      direccion: 'Av. Amazonas 123',
      telefono: '+593991234567',
    });
  });

  it('ADM-01: un solo campo cambia solo ese dato; el resto queda igual', async () => {
    const antes = await leer();

    const datos = await editarBien({ nombre: 'Solo el nombre' });

    expect(datos).toMatchObject({
      nombre: 'Solo el nombre',
      descripcion: antes.descripcion,
      direccion: antes.direccion,
      telefono: antes.telefono,
    });
    const despues = await leer();
    expect(despues).toMatchObject({
      nombre: 'Solo el nombre',
      descripcion: antes.descripcion,
      direccion: antes.direccion,
      telefono: antes.telefono,
      zonaHoraria: antes.zonaHoraria,
      minutosMinCancelacion: antes.minutosMinCancelacion,
      archivoPortada: antes.archivoPortada,
    });
  });

  it('ADM-01: con portada, urlPortada es la URL publica del almacen (nunca la clave)', async () => {
    const clave = `barberias/${CENTRO}/portada-${idPrueba(777)}.jpg`;
    await almacen.sembrar(clave);
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { archivoPortada: clave } });

    const datos = await editarBien({ direccion: 'Calle Nueva 456' });

    expect(datos.urlPortada).toBe(almacen.urlPublica(clave));
    expect(datos).not.toHaveProperty('archivoPortada');
    expect((await leer()).archivoPortada).toBe(clave);
  });

  it('ADM-01: GET /barberias/:id del propietario refleja los datos nuevos', async () => {
    await editarBien({ nombre: 'Nombre Nuevo', telefono: '+593987654321' });

    const detalle = await request(app)
      .get(`${RUTA}/${CENTRO}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));

    expect(detalle.status).toBe(200);
    expect(detalle.body.datos).toMatchObject({ nombre: 'Nombre Nuevo', telefono: '+593987654321' });
  });

  it('ADM-01: la descripcion vacia se guarda null', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { descripcion: 'Antes' } });

    const datos = await editarBien({ descripcion: '' });

    expect(datos.descripcion).toBeNull();
    expect((await leer()).descripcion).toBeNull();
  });

  it('D-07, RN-ADM-B: no recalcula publicada: una barberia publicada sigue publicada', async () => {
    const datos = await editarBien({ nombre: 'Sigue publicada' });

    expect(datos.publicada).toBe(true);
    expect((await leer()).publicada).toBe(true);
  });

  it('D-07, RN-ADM-B: no recalcula publicada: una sin publicar sigue sin publicar aunque cumpla la regla', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });

    const datos = await editarBien({ nombre: 'Sigue sin publicar' });

    expect(datos.publicada).toBe(false);
    expect((await leer()).publicada).toBe(false);
  });

  it('PO-06: editar Centro no toca la otra barberia', async () => {
    const norte = await leer(NORTE);

    await editarBien({
      nombre: 'Centro editada',
      descripcion: 'Otra descripcion',
      direccion: 'Otra direccion',
      telefono: '0998887777',
    });

    expect(await leer(NORTE)).toEqual(norte);
  });

  it('Reglas aplicables: audita la edicion con la barberia, el actor y la entidad', async () => {
    await editarBien({ nombre: 'Auditada' });

    const registros = await auditorias();
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      barberiaId: CENTRO,
      actorId: PROPIETARIO,
      entidadId: CENTRO,
      accion: expect.any(String),
      tipoEntidad: expect.any(String),
    });
  });
});

describe('ADM-01: validaciones de PATCH /barberias/:id (como POST /barberias)', () => {
  it.each([
    ['anticipoActivo true', { anticipoActivo: true }],
    ['anticipoActivo false', { anticipoActivo: false }],
    ['montoAnticipo', { montoAnticipo: '5.00' }],
  ])(
    'RN-PNL-A: %s (junto a un dato valido) → 422 DATOS_INVALIDOS sin cambios; el anticipo solo va por PATCH /reglas',
    async (_nombre, extra) => {
      await esperarInvalido({ nombre: 'Valido', ...extra });
      expect(await leer()).toMatchObject({ anticipoActivo: false, montoAnticipo: null });
    },
  );

  it('§10.1: cuerpo vacio {} → 422 DATOS_INVALIDOS (al menos un campo)', async () => {
    await esperarInvalido({});
  });

  it('§10.1: sin cuerpo → 422 DATOS_INVALIDOS', async () => {
    const antes = await leer();
    const respuesta = await request(app)
      .patch(`${RUTA}/${CENTRO}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));

    esperarError(respuesta, 422, 'DATOS_INVALIDOS');
    expect(await leer()).toEqual(antes);
    await control();
  });

  it.each([
    ['publicada', { publicada: false }],
    ['activo', { activo: false }],
    ['archivoPortada', { archivoPortada: `barberias/${CENTRO}/portada-x.jpg` }],
    ['urlPortada', { urlPortada: 'https://ejemplo.test/portada.jpg' }],
    ['id', { id: idPrueba(999) }],
    ['membresia', { membresia: { rol: 'PROPIETARIO' } }],
    ['desconocido', { otroCampo: 'x' }],
  ])(
    'campo extra %s (junto a uno valido) → 422 DATOS_INVALIDOS sin cambios',
    async (_caso, extra) => {
      await esperarInvalido({ nombre: 'Valido', ...extra });
    },
  );

  describe('nombre: 3 a 80 caracteres, sin caracteres de control', () => {
    it.each([
      ['3 caracteres', 'Fin'],
      ['80 caracteres', 'B'.repeat(80)],
    ])('acepta %s', async (_caso, nombre) => {
      const datos = await editarBien({ nombre });
      expect(datos.nombre).toBe(nombre);
      expect((await leer()).nombre).toBe(nombre);
    });

    it.each([
      ['vacio', ''],
      ['2 caracteres', 'Co'],
      ['81 caracteres', 'B'.repeat(81)],
      ['salto de linea', 'Corte\nFino'],
      ['caracter nulo', 'Corte Fino\u0000'],
      ['caracter de formato (U+202E)', 'Corte‮ Fino'],
      ['caracter de ancho cero (U+200B)', 'Corte​ Fino'],
      ['nulo', null],
      ['no es texto', 123],
    ])('rechaza %s', async (_caso, nombre) => {
      await esperarInvalido({ nombre }, 'nombre');
    });
  });

  describe('direccion: 3 a 200 caracteres, sin caracteres de control', () => {
    it.each([
      ['3 caracteres', 'Av1'],
      ['200 caracteres', 'D'.repeat(200)],
    ])('acepta %s', async (_caso, direccion) => {
      const datos = await editarBien({ direccion });
      expect(datos.direccion).toBe(direccion);
      expect((await leer()).direccion).toBe(direccion);
    });

    it.each([
      ['vacia', ''],
      ['2 caracteres', 'Av'],
      ['201 caracteres', 'D'.repeat(201)],
      ['salto de linea', 'Av. Amazonas\n123'],
      ['caracter nulo', 'Av. Amazonas 123\u0000'],
      ['caracter de formato (U+202E)', 'Av. Amazonas‮ 123'],
      ['nulo', null],
      ['no es texto', 123],
    ])('rechaza %s', async (_caso, direccion) => {
      await esperarInvalido({ direccion }, 'direccion');
    });
  });

  describe('telefono: validacion y normalizacion de Usuario (D-14)', () => {
    it.each([
      ['09XXXXXXXX', '0991234567', '+593991234567'],
      ['+5939XXXXXXXX', '+593991234567', '+593991234567'],
      ['con espacios y guiones', '099 123-4567', '+593991234567'],
      ['7 digitos', '2345678', '2345678'],
      ['15 digitos', '123456789012345', '123456789012345'],
    ])('acepta %s', async (_caso, telefono, guardado) => {
      const datos = await editarBien({ telefono });
      expect(datos.telefono).toBe(guardado);
      expect((await leer()).telefono).toBe(guardado);
    });

    it.each([
      ['vacio', ''],
      ['6 digitos', '234567'],
      ['16 digitos', '1234567890123456'],
      ['con letras', '09912345ab'],
      ['+ en medio', '099+1234567'],
      ['caracter nulo', '0991234567\u0000'],
      ['nulo', null],
      ['no es texto', 991234567],
    ])('rechaza %s', async (_caso, telefono) => {
      await esperarInvalido({ telefono }, 'telefono');
    });
  });

  describe('descripcion: hasta 500 caracteres, sin caracteres de control', () => {
    it('acepta 500 caracteres', async () => {
      const descripcion = 'd'.repeat(500);
      const datos = await editarBien({ descripcion });
      expect(datos.descripcion).toBe(descripcion);
    });

    it.each([
      ['501 caracteres', 'd'.repeat(501)],
      ['caracter nulo', 'Cortes\u0000'],
      ['caracter de formato (U+202E)', 'Cortes‮ clasicos'],
      ['caracter de control (escape)', 'Cortes\u001b[31m'],
      ['no es texto', 123],
    ])('rechaza %s', async (_caso, descripcion) => {
      await esperarInvalido({ descripcion }, 'descripcion');
    });
  });

  it('un campo invalido junto a otros validos no cambia ninguno', async () => {
    await esperarInvalido({ nombre: 'Nombre valido', telefono: '123' }, 'telefono');
  });
});

describe('PO-06, PO-07, D-18: acceso a PATCH /barberias/:id (rol P)', () => {
  const cuerpo = { nombre: 'Intruso' };

  async function esperarSinCambios(id: string, antes: Awaited<ReturnType<typeof leer>>) {
    expect(await leer(id)).toEqual(antes);
    expect(await auditorias()).toEqual([]);
  }

  it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
    const antes = await leer();

    const respuesta = await request(app).patch(`${RUTA}/${CENTRO}`).send(cuerpo);

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
    await esperarSinCambios(CENTRO, antes);
  });

  it('§2.4: el barbero de la barberia → 403 ACCESO_DENEGADO', async () => {
    const antes = await leer();

    esperarError(await editar(CENTRO, cuerpo, USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
    await esperarSinCambios(CENTRO, antes);
    await control();
  });

  it('PO-07, D-18: un cliente sin membresia → 404 NO_ENCONTRADO', async () => {
    const antes = await leer();

    esperarError(await editar(CENTRO, cuerpo, CLIENTE), 404, 'NO_ENCONTRADO');
    await esperarSinCambios(CENTRO, antes);
    await control();
  });

  it('D-18: un propietario con membresia INACTIVO → 404 NO_ENCONTRADO', async () => {
    const antes = await leer();

    esperarError(await editar(CENTRO, cuerpo, PROPIETARIO_INACTIVO), 404, 'NO_ENCONTRADO');
    await esperarSinCambios(CENTRO, antes);
    await control();
  });

  it('PO-06: otra barberia: la propietaria y el barbero de Norte reciben 404 NO_ENCONTRADO', async () => {
    const antes = await leer();

    esperarError(await editar(CENTRO, cuerpo, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
    esperarError(await editar(CENTRO, cuerpo, USUARIO_ANDRES), 404, 'NO_ENCONTRADO');
    await esperarSinCambios(CENTRO, antes);
    await control();
  });

  it('PO-06: el propietario de Centro no edita Norte → 404 NO_ENCONTRADO', async () => {
    const antes = await leer(NORTE);

    esperarError(await editar(NORTE, cuerpo, PROPIETARIO), 404, 'NO_ENCONTRADO');
    await esperarSinCambios(NORTE, antes);
    await control();
  });

  it('barberia inexistente o id que no es UUID → 404 NO_ENCONTRADO', async () => {
    esperarError(await editar(idPrueba(99_999), cuerpo), 404, 'NO_ENCONTRADO');
    esperarError(await editar('no-es-uuid', cuerpo), 404, 'NO_ENCONTRADO');
    expect(await auditorias()).toEqual([]);
    await control();
  });

  it('D-18: barberia inactiva → 404 NO_ENCONTRADO aun para su propietario', async () => {
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { activo: false } });
    const antes = await leer(NORTE);

    esperarError(await editar(NORTE, cuerpo, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
    await esperarSinCambios(NORTE, antes);
    await control();
  });
});
