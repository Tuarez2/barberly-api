// Ficha de estilo para el personal, GET /api/v1/citas/:id/ficha-estilo (AGE-12, IA-06, HU-IA-03,
// RES-14, D-38, D-41, D-43, RN-27, PO-06, PO-07).
// Especificacion: docs/especificaciones/agenda.md (Contrato GET /citas/:id/ficha-estilo; Criterios
// AGE-12 y RN-27).
// 200 { datos: { citaId, notas, urlFotoReferencia, ultimoServicio } } para el barbero asignado o el
// propietario. ultimoServicio = la COMPLETADA mas reciente del mismo cliente en esta barberia con
// iniciaEn anterior ({ iniciaEn, servicio: { id, nombre }, barbero: { id, nombreVisible } }); nulo si
// no hay o si la cita es manual. urlFotoReferencia: urlTemporal de 10 min, nula sin foto o en estado
// final. Nunca rasgos de IA ni datos de la ConsultaEstilo vinculada (D-43, RN-27).
// Cliente duenio: ACCESO_DENEGADO; barbero no asignado, otra barberia, inexistente o id no UUID:
// NO_ENCONTRADO (D-41).
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import type { EstadoCita } from '../../generado/prisma/client';
import {
  type AlmacenArchivosDePrueba,
  desinstalarAlmacenDePrueba,
  instalarAlmacenDePrueba,
} from '../../pruebas/almacen-archivos';
import {
  crearConsultaEstiloDePrueba,
  MARCA_ROSTRO,
  motivoDePrueba,
  RASGOS_PRUEBA,
} from '../../pruebas/asesor-estilo';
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

const RUTA = '/api/v1/citas';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro
const ANDRES = IDS_PRUEBA.perfilBarberoOtra; // Norte
const CORTE = IDS_PRUEBA.servicioCorte; // Centro, "Corte clasico", 30 min
const BARBA = IDS_PRUEBA.servicioBarba; // Centro, "Barba", 30 min
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const PROPIETARIO = IDS_PRUEBA.propietario; // Centro
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra;
// Companero de Carlos en Centro, no asignado a las citas de Carlos (D-41).
const USUARIO_LUIS = idPrueba(106);
const LUIS = idPrueba(303);
// Otra clienta: no es duenia de las citas del cliente (SEG-05, PO-06).
const SOFIA = idPrueba(108);

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const GUAYAQUIL = '-05:00';
function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00${GUAYAQUIL}`);
}
const AHORA = local('2026-12-01', '10:00');
const MANANA = local('2026-12-02', '10:00');
const DIEZ_MINUTOS_S = 600;

let numeroPrueba = 0;
let ip = '10.14.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let almacen: AlmacenArchivosDePrueba;

interface OpcionesCita {
  barberiaId?: string;
  perfilBarberoId?: string;
  servicioId?: string;
  clienteId?: string | null;
  nombreCliente?: string;
  telefonoCliente?: string;
  estado?: EstadoCita;
  notas?: string;
}

// Por defecto: cita del cliente en Centro con Carlos, Corte clasico, CONFIRMADA, manana 10:00.
async function cita(iniciaEn: Date = MANANA, opciones: OpcionesCita = {}) {
  const creada = await crearCitaDePrueba({
    barberiaId: opciones.barberiaId ?? CENTRO,
    perfilBarberoId: opciones.perfilBarberoId ?? CARLOS,
    servicioId: opciones.servicioId ?? CORTE,
    clienteId: opciones.clienteId === undefined ? CLIENTE : opciones.clienteId,
    nombreCliente: opciones.nombreCliente,
    telefonoCliente: opciones.telefonoCliente,
    iniciaEn,
    estado: opciones.estado,
  });
  if (opciones.notas !== undefined) {
    await baseDatos.cita.update({ where: { id: creada.id }, data: { notas: opciones.notas } });
  }
  return creada.id;
}
const completada = (iniciaEn: Date, opciones: OpcionesCita = {}) =>
  cita(iniciaEn, { estado: 'COMPLETADA', ...opciones });
const enNorte: OpcionesCita = {
  barberiaId: NORTE,
  perfilBarberoId: ANDRES,
  servicioId: CORTE_NORTE,
};

// Una foto ya puesta, sin pasar por la API: archivo en el almacen y clave en la cita.
async function conFoto(id: string) {
  const clave = `citas/${id}/referencia-${idPrueba(777)}.jpg`;
  await almacen.sembrar(clave);
  await baseDatos.cita.update({ where: { id }, data: { archivoFotoReferencia: clave } });
  return clave;
}

function pedirFicha(id: string, usuarioId: string = USUARIO_CARLOS) {
  return request(app)
    .get(`${RUTA}/${id}/ficha-estilo`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}
// Exige 200 primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function ficha(id: string, usuarioId: string = USUARIO_CARLOS) {
  const respuesta = await pedirFicha(id, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  expect(Object.keys(respuesta.body)).toEqual(['datos']);
  return respuesta.body.datos as Record<string, unknown>;
}

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error?.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}
const esperarNoEncontrado = (respuesta: request.Response) =>
  esperarError(respuesta, 404, 'NO_ENCONTRADO');

// La URL que el almacen entrego para esa clave, pedida a 10 minutos.
function urlEntregada(clave: string): string {
  const pedida = almacen.urlsTemporales.filter((url) => url.clave === clave).at(-1);
  expect(pedida, `no se pidio urlTemporal para ${clave}`).toBeDefined();
  expect(pedida!.segundos).toBe(DIEZ_MINUTOS_S);
  return pedida!.url;
}

const ultimo = (iniciaEn: Date, servicio: [string, string], barbero: [string, string]) => ({
  iniciaEn: iniciaEn.toISOString(),
  servicio: { id: servicio[0], nombre: servicio[1] },
  barbero: { id: barbero[0], nombreVisible: barbero[1] },
});
const CORTE_CLASICO: [string, string] = [CORTE, 'Corte clasico'];
const SERVICIO_BARBA: [string, string] = [BARBA, 'Barba'];
const CON_CARLOS: [string, string] = [CARLOS, 'Carlos'];
const CON_LUIS: [string, string] = [LUIS, 'Luis'];

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.14.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  // Centro (propietario; Carlos y Luis) y Norte (propietaria otra; Andres), publicadas; mas clientes.
  await escenarioBase();
  await crearUsuarioDePrueba({ id: USUARIO_LUIS, nombre: 'Luis', correo: 'luis@barberly.test' });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_LUIS,
    barberiaId: CENTRO,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE, BARBA],
  });
  await crearUsuarioDePrueba({ id: SOFIA, nombre: 'Sofia', correo: 'sofia@barberly.test' });
  almacen = instalarAlmacenDePrueba();
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
  desinstalarAlmacenDePrueba();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('AGE-12, IA-06, D-38: GET /api/v1/citas/:id/ficha-estilo', () => {
  it('AGE-12: el barbero asignado recibe 200 { datos } con notas, urlFotoReferencia temporal de 10 min y la COMPLETADA previa de "Corte clasico" con Carlos', async () => {
    const previa = local('2026-11-20', '10:00');
    await completada(previa);
    const id = await cita(MANANA, { notas: 'Corte bajo' });
    const clave = await conFoto(id);

    const datos = await ficha(id);

    expect(datos).toEqual({
      citaId: id,
      notas: 'Corte bajo',
      urlFotoReferencia: urlEntregada(clave),
      ultimoServicio: ultimo(previa, CORTE_CLASICO, CON_CARLOS),
    });
  });

  it('AGE-12: el propietario de la barberia recibe la misma ficha', async () => {
    const previa = local('2026-11-20', '10:00');
    await completada(previa);
    const id = await cita(MANANA, { notas: 'Corte bajo' });
    const clave = await conFoto(id);

    const datos = await ficha(id, PROPIETARIO);

    expect(datos).toEqual({
      citaId: id,
      notas: 'Corte bajo',
      urlFotoReferencia: urlEntregada(clave),
      ultimoServicio: ultimo(previa, CORTE_CLASICO, CON_CARLOS),
    });
  });

  it('el propietario ve la ficha de una cita de cualquier barbero de su barberia', async () => {
    const id = await cita(MANANA, { perfilBarberoId: LUIS });

    expect(await ficha(id, PROPIETARIO)).toMatchObject({ citaId: id });
    expect(await ficha(id, USUARIO_LUIS)).toMatchObject({ citaId: id });
  });

  it('AGE-12: sin citas previas, ultimoServicio es nulo; sin notas ni foto, notas y urlFotoReferencia nulas', async () => {
    const id = await cita();

    const datos = await ficha(id);

    expect(datos).toEqual({
      citaId: id,
      notas: null,
      urlFotoReferencia: null,
      ultimoServicio: null,
    });
    expect(almacen.urlsTemporales).toEqual([]);
  });
});

describe('D-38: ultimoServicio', () => {
  it('es la COMPLETADA mas reciente, con el barbero y el servicio de esa cita (otro companero, otro servicio)', async () => {
    await completada(local('2026-11-05', '10:00'));
    const reciente = local('2026-11-25', '15:00');
    await completada(reciente, { perfilBarberoId: LUIS, servicioId: BARBA });
    await completada(local('2026-11-15', '10:00'));
    const id = await cita();

    expect((await ficha(id)).ultimoServicio).toEqual(ultimo(reciente, SERVICIO_BARBA, CON_LUIS));
  });

  it('solo cuenta las de iniciaEn anterior: ni la propia cita ni una COMPLETADA posterior', async () => {
    const anterior = local('2026-11-10', '10:00');
    await completada(anterior);
    await completada(local('2026-11-28', '10:00'), { perfilBarberoId: LUIS });
    // La propia cita ya esta COMPLETADA: no se cuenta a si misma.
    const id = await completada(local('2026-11-20', '10:00'));

    expect((await ficha(id)).ultimoServicio).toEqual(ultimo(anterior, CORTE_CLASICO, CON_CARLOS));
  });

  it('no cuenta citas anteriores que no estan COMPLETADA (CANCELADA, AUSENTE, CONFIRMADA sin cerrar, PENDIENTE)', async () => {
    const valida = local('2026-11-10', '10:00');
    await completada(valida);
    await cita(local('2026-11-20', '10:00'), { estado: 'CANCELADA' });
    await cita(local('2026-11-21', '10:00'), { estado: 'AUSENTE' });
    await cita(local('2026-11-22', '10:00'), { estado: 'CONFIRMADA' });
    await cita(local('2026-11-23', '10:00'), { estado: 'PENDIENTE' });
    const id = await cita();

    expect((await ficha(id)).ultimoServicio).toEqual(ultimo(valida, CORTE_CLASICO, CON_CARLOS));
  });

  it('con solo citas previas no COMPLETADA es nulo', async () => {
    for (const [dia, estado] of [
      ['2026-11-20', 'CANCELADA'],
      ['2026-11-21', 'AUSENTE'],
      ['2026-11-22', 'CONFIRMADA'],
    ] as const) {
      await cita(local(dia, '10:00'), { estado });
    }
    const id = await cita();

    expect((await ficha(id)).ultimoServicio).toBeNull();
  });

  it('otra barberia: no cuenta una COMPLETADA mas reciente del mismo cliente en Norte', async () => {
    const enCentro = local('2026-11-10', '10:00');
    await completada(enCentro);
    await completada(local('2026-11-25', '10:00'), enNorte);
    const id = await cita();

    expect((await ficha(id)).ultimoServicio).toEqual(ultimo(enCentro, CORTE_CLASICO, CON_CARLOS));
  });

  it('otra barberia: con previas solo en Norte es nulo (y en Norte la ficha no ve las de Centro)', async () => {
    await completada(local('2026-11-25', '10:00'), enNorte);
    const id = await cita();
    const idNorte = await cita(MANANA, enNorte);

    expect((await ficha(id)).ultimoServicio).toBeNull();
    await completada(local('2026-11-26', '10:00'));
    // En Norte, la previa de Norte si cuenta y la de Centro (mas reciente) no.
    expect((await ficha(idNorte, USUARIO_ANDRES)).ultimoServicio).toEqual(
      ultimo(local('2026-11-25', '10:00'), [CORTE_NORTE, 'Corte clasico'], [ANDRES, 'Andres']),
    );
  });

  it('no cuenta las COMPLETADA de otro cliente en la misma barberia', async () => {
    await completada(local('2026-11-20', '10:00'), { clienteId: SOFIA });
    const id = await cita();

    expect((await ficha(id)).ultimoServicio).toBeNull();
  });

  it('cita manual (sin cliente): ultimoServicio nulo aunque haya COMPLETADA manuales previas con el mismo nombre y telefono', async () => {
    const manual: OpcionesCita = {
      clienteId: null,
      nombreCliente: 'Pedro',
      telefonoCliente: '0991234567',
    };
    await completada(local('2026-11-20', '10:00'), manual);
    await completada(local('2026-11-21', '10:00'));
    const id = await cita(MANANA, { ...manual, notas: 'Degradado' });

    const datos = await ficha(id);

    expect(datos).toMatchObject({ citaId: id, notas: 'Degradado', ultimoServicio: null });
  });
});

describe('RES-14, HU-IA-03, RN-31: urlFotoReferencia en la ficha', () => {
  it('sin foto es nula y no se pide ninguna URL al almacen', async () => {
    const id = await cita();

    expect(await ficha(id)).toHaveProperty('urlFotoReferencia', null);
    expect(almacen.urlsTemporales).toEqual([]);
  });

  it('el propietario tambien recibe una URL temporal de 10 min', async () => {
    const id = await cita();
    const clave = await conFoto(id);

    const datos = await ficha(id, PROPIETARIO);

    expect(datos.urlFotoReferencia).toBe(urlEntregada(clave));
  });

  for (const estado of ['CANCELADA', 'COMPLETADA', 'AUSENTE'] as const) {
    it(`en estado final (${estado}) es nula aunque quede una clave, y no se pide ninguna URL`, async () => {
      const id = await cita(local('2026-12-01', '09:00'), { estado, notas: 'Corte bajo' });
      await conFoto(id);

      const datos = await ficha(id);

      expect(datos).toMatchObject({ citaId: id, notas: 'Corte bajo', urlFotoReferencia: null });
      expect(almacen.urlsTemporales).toEqual([]);
    });
  }
});

describe('D-43, RN-27, RN-IA-B: la ficha no expone datos del asesor', () => {
  it('con una ConsultaEstilo vinculada a la cita, la ficha no trae rasgos, recomendaciones ni ids de la consulta', async () => {
    const id = await cita(MANANA, { notas: 'Corte bajo' });
    const consulta = await crearConsultaEstiloDePrueba({
      usuarioId: CLIENTE,
      barberiaId: CENTRO,
      creadoEn: local('2026-12-01', '09:00'),
      recomendaciones: [{ servicioId: CORTE, motivo: motivoDePrueba(0) }],
    });
    await baseDatos.consultaEstilo.update({ where: { id: consulta.id }, data: { citaId: id } });

    const datos = await ficha(id);

    expect(Object.keys(datos).sort()).toEqual(
      ['citaId', 'notas', 'ultimoServicio', 'urlFotoReferencia'].sort(),
    );
    expect(datos).toEqual({
      citaId: id,
      notas: 'Corte bajo',
      urlFotoReferencia: null,
      ultimoServicio: null,
    });
    const texto = JSON.stringify(datos);
    expect(texto).not.toContain(consulta.id);
    expect(texto).not.toContain(RASGOS_PRUEBA.formaRostro);
    expect(texto).not.toContain(RASGOS_PRUEBA.notas);
    expect(texto).not.toContain(motivoDePrueba(0));
    expect(texto).not.toContain(MARCA_ROSTRO);
  });

  it('RN-27: pedir la ficha no guarda archivos en el almacen', async () => {
    const id = await cita();
    const clave = await conFoto(id);

    await ficha(id);

    expect(almacen.guardados).toEqual([]);
    expect(await almacen.listar('')).toEqual([clave]);
  });
});

describe('RN-18, D-41, D-18, SEG-05, PO-06, PO-07: acceso a la ficha', () => {
  it('PO-07: el cliente duenio recibe 403 ACCESO_DENEGADO y no se pide ninguna URL', async () => {
    const id = await cita();
    await conFoto(id);
    await ficha(id); // control: la ruta existe

    const respuesta = await pedirFicha(id, CLIENTE);

    esperarError(respuesta, 403, 'ACCESO_DENEGADO');
    expect(almacen.urlsTemporales).toHaveLength(1); // solo la del control
  });

  it('SEG-05: otra clienta (no duenia) recibe 404 NO_ENCONTRADO', async () => {
    const id = await cita();
    await ficha(id);

    esperarNoEncontrado(await pedirFicha(id, SOFIA));
  });

  it('D-41: un barbero de la misma barberia no asignado recibe 404 NO_ENCONTRADO, igual que una cita inexistente', async () => {
    const id = await cita();
    await conFoto(id);
    await ficha(id); // control: el asignado la ve
    const pedidas = almacen.urlsTemporales.length;

    const ajena = await pedirFicha(id, USUARIO_LUIS);
    const inexistente = await pedirFicha(idPrueba(999_999), USUARIO_LUIS);

    esperarNoEncontrado(ajena);
    esperarNoEncontrado(inexistente);
    expect(ajena.body).toEqual(inexistente.body);
    expect(almacen.urlsTemporales).toHaveLength(pedidas);
  });

  it('SEG-05: la propietaria y el barbero de otra barberia reciben 404 NO_ENCONTRADO', async () => {
    const id = await cita();
    await conFoto(id);
    await ficha(id, PROPIETARIO);
    const pedidas = almacen.urlsTemporales.length;

    esperarNoEncontrado(await pedirFicha(id, PROPIETARIA_NORTE));
    esperarNoEncontrado(await pedirFicha(id, USUARIO_ANDRES));
    expect(almacen.urlsTemporales).toHaveLength(pedidas);
  });

  it('SEG-05: el propietario y el barbero de Centro no ven la ficha de una cita de Norte', async () => {
    const norte = await cita(MANANA, enNorte);
    await ficha(norte, PROPIETARIA_NORTE);

    esperarNoEncontrado(await pedirFicha(norte, PROPIETARIO));
    esperarNoEncontrado(await pedirFicha(norte, USUARIO_CARLOS));
  });

  it('D-18: el barbero asignado con membresia INACTIVO recibe 404 NO_ENCONTRADO', async () => {
    const id = await cita();
    await ficha(id);
    await baseDatos.membresia.updateMany({
      where: { usuarioId: USUARIO_CARLOS, barberiaId: CENTRO },
      data: { estado: 'INACTIVO' },
    });

    esperarNoEncontrado(await pedirFicha(id, USUARIO_CARLOS));
  });

  it.each(['no-es-uuid', '123', '00000000-0000-4000-8000-00000000020Z'])(
    'un :id que no es UUID (%s) responde 404 NO_ENCONTRADO',
    async (idInvalido) => {
      await ficha(await cita()); // control: la ruta existe

      esperarNoEncontrado(await pedirFicha(idInvalido, PROPIETARIO));
    },
  );

  it('sin token responde 401 AUTENTICACION_REQUERIDA', async () => {
    const id = await cita();
    await ficha(id);

    const respuesta = await request(app)
      .get(`${RUTA}/${id}/ficha-estilo`)
      .set('X-Forwarded-For', ip);

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
  });

  it('con un token invalido responde 401 AUTENTICACION_REQUERIDA', async () => {
    const id = await cita();
    await ficha(id);

    const respuesta = await request(app)
      .get(`${RUTA}/${id}/ficha-estilo`)
      .set('X-Forwarded-For', ip)
      .set({ Authorization: 'Bearer no-es-un-jwt' });

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
  });
});

describe('§10.7: documentacion de GET /citas/:id/ficha-estilo', () => {
  it('GET /api/v1/documentacion incluye GET /citas/{id}/ficha-estilo con token y 200, 401, 403 y 404', async () => {
    const { body } = await request(app).get('/api/v1/documentacion');

    const operacion = body.paths['/citas/{id}/ficha-estilo']?.get;
    expect(operacion).toBeDefined();
    expect(Object.keys(operacion.responses)).toEqual(
      expect.arrayContaining(['200', '401', '403', '404']),
    );
    expect(operacion.security).toEqual([{ bearer: [] }]);
  });
});
