// Mis citas y detalle, GET /api/v1/citas/mias y GET /api/v1/citas/:id (T3.4, RES-07, RES-08, RES-09,
// SEG-05, HU-RES-03, PO-06).
// Especificacion: docs/especificaciones/reservas.md (Contratos <cita> y resumida, Criterios RES-07,
// RES-08, RES-09, PO-06, Dudas D3 y D4).
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import type { EstadoCita } from '../../generado/prisma/client';
import {
  crearCitaDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/citas';
const RUTA_MIAS = `${RUTA}/mias`;
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro
const ANDRES = IDS_PRUEBA.perfilBarberoOtra; // Norte
const CORTE = IDS_PRUEBA.servicioCorte; // Centro, 30 min, 8.00
const BARBA = IDS_PRUEBA.servicioBarba; // Centro, 30 min, 5.00
const CORTE_NORTE = IDS_PRUEBA.servicioOtra; // Norte, 30 min, 8.00
const CLIENTE = IDS_PRUEBA.cliente;
// Segunda clienta: sus citas nunca deben aparecer al cliente (RES-07, PO-06).
const ANA = idPrueba(107);

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const HOY = '2026-12-01';
const GUAYAQUIL = '-05:00';
const MINUTO = 60_000;

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00${GUAYAQUIL}`);
}
const AHORA = local(HOY, '10:00');
const enMinutos = (minutos: number, desde: Date = AHORA) =>
  new Date(desde.getTime() + minutos * MINUTO);

// Cada prueba sale de una IP distinta para no llegar al limite global de solicitudes de app.ts.
let numeroPrueba = 0;
let ip = '10.1.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

interface OpcionesCita {
  barberiaId?: string;
  perfilBarberoId?: string;
  servicioId?: string;
  clienteId?: string;
  estado?: EstadoCita;
  anticipoVenceEn?: Date;
}

// Por defecto: cita del cliente en Centro con Carlos, Corte clasico, CONFIRMADA.
async function cita(iniciaEn: Date, opciones: OpcionesCita = {}) {
  const creada = await crearCitaDePrueba({
    barberiaId: opciones.barberiaId ?? CENTRO,
    perfilBarberoId: opciones.perfilBarberoId ?? CARLOS,
    servicioId: opciones.servicioId ?? CORTE,
    clienteId: opciones.clienteId ?? CLIENTE,
    iniciaEn,
    estado: opciones.estado,
    anticipoVenceEn: opciones.anticipoVenceEn,
  });
  return creada.id;
}
const citaEnNorte = (iniciaEn: Date, opciones: OpcionesCita = {}) =>
  cita(iniciaEn, {
    ...opciones,
    barberiaId: NORTE,
    perfilBarberoId: ANDRES,
    servicioId: CORTE_NORTE,
  });

// Cancelacion hecha por el cliente (la fabrica no la cubre): estado, quien, cuando y motivo.
async function cancelar(id: string, motivo: string | null, canceladaEn: Date) {
  await baseDatos.cita.update({
    where: { id },
    data: {
      estado: 'CANCELADA',
      canceladaPorId: CLIENTE,
      canceladaEn,
      motivoCancelacion: motivo,
    },
  });
}

function pedirMias(consulta: string = '', usuarioId: string = CLIENTE) {
  return request(app)
    .get(`${RUTA_MIAS}${consulta}`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}
function pedirCita(id: string, usuarioId: string = CLIENTE) {
  return request(app)
    .get(`${RUTA}/${id}`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}
// Exige 200 primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function listar(consulta: string = '', usuarioId: string = CLIENTE) {
  const respuesta = await pedirMias(consulta, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body as { datos: Array<Record<string, unknown>>; meta: unknown };
}
async function ids(consulta: string = '', usuarioId: string = CLIENTE) {
  return (await listar(consulta, usuarioId)).datos.map((elemento) => elemento.id);
}
async function detalle(id: string, usuarioId: string = CLIENTE) {
  const respuesta = await pedirCita(id, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Record<string, unknown>;
}

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}
const esperarNoEncontrado = (respuesta: request.Response) =>
  esperarError(respuesta, 404, 'NO_ENCONTRADO');
function esperarInvalido(respuesta: request.Response) {
  esperarError(respuesta, 422, 'DATOS_INVALIDOS');
  expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
}

// Citas del cliente en las dos barberias y de Ana; se crean en el beforeEach del bloque que las usa.
interface Escenario {
  pasadaConfirmada: string; // Centro, 2026-11-30 10:00, CONFIRMADA aun sin cerrar
  norteActiva: string; // Norte, 2026-12-02 16:00, CONFIRMADA
  centroActiva: string; // Centro, 2026-12-03 10:00, CONFIRMADA
  pendiente: string; // Centro, Barba, 2026-12-04 11:00, PENDIENTE
  cancelada: string; // Centro, 2026-11-25 10:00, CANCELADA
  completada: string; // Centro, 2026-11-28 10:00, COMPLETADA
  ausente: string; // Norte, 2026-11-20 10:00, AUSENTE
  deAna: string; // Centro, 2026-12-02 11:00, CONFIRMADA de Ana
  deAnaCancelada: string; // Norte, 2026-11-27 10:00, CANCELADA de Ana
}

async function crearEscenario(): Promise<Escenario> {
  const pasadaConfirmada = await cita(local('2026-11-30', '10:00'));
  const norteActiva = await citaEnNorte(local('2026-12-02', '16:00'));
  const centroActiva = await cita(local('2026-12-03', '10:00'));
  const pendiente = await cita(local('2026-12-04', '11:00'), {
    servicioId: BARBA,
    estado: 'PENDIENTE',
    anticipoVenceEn: enMinutos(15),
  });
  const cancelada = await cita(local('2026-11-25', '10:00'));
  await cancelar(cancelada, 'Viaje', local('2026-11-24', '09:00'));
  const completada = await cita(local('2026-11-28', '10:00'), { estado: 'COMPLETADA' });
  const ausente = await citaEnNorte(local('2026-11-20', '10:00'), { estado: 'AUSENTE' });
  const deAna = await cita(local('2026-12-02', '11:00'), { clienteId: ANA });
  const deAnaCancelada = await citaEnNorte(local('2026-11-27', '10:00'), {
    clienteId: ANA,
    estado: 'CANCELADA',
  });
  return {
    pasadaConfirmada,
    norteActiva,
    centroActiva,
    pendiente,
    cancelada,
    completada,
    ausente,
    deAna,
    deAnaCancelada,
  };
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.1.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  // Centro (propietario; Carlos) y Norte (propietaria otra; Andres), publicadas; mas el cliente.
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('HU-RES-03, RES-07, RES-08: GET /api/v1/citas/mias', () => {
  let e: Escenario;
  beforeEach(async () => {
    e = await crearEscenario();
  });

  it('RES-07, D3: estado=PENDIENTE,CONFIRMADA responde 200 { datos, meta } con solo las activas del cliente por iniciaEn ascendente', async () => {
    const respuesta = await pedirMias('?estado=PENDIENTE,CONFIRMADA');

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body).sort()).toEqual(['datos', 'meta']);
    expect(respuesta.body.datos.map((elemento: { id: string }) => elemento.id)).toEqual([
      e.pasadaConfirmada,
      e.norteActiva,
      e.centroActiva,
      e.pendiente,
    ]);
    expect(respuesta.body.meta).toEqual({ pagina: 1, limite: 10, total: 4 });
  });

  it('RES-07: proximas = estado=PENDIENTE,CONFIRMADA&desde=<ahora> excluye la CONFIRMADA ya pasada', async () => {
    const consulta = `?estado=PENDIENTE,CONFIRMADA&desde=${AHORA.toISOString()}`;

    expect(await ids(consulta)).toEqual([e.norteActiva, e.centroActiva, e.pendiente]);
    expect((await listar(consulta)).meta).toEqual({ pagina: 1, limite: 10, total: 3 });
  });

  it('RES-08, D3: historial estado=COMPLETADA,CANCELADA,AUSENTE va por iniciaEn descendente', async () => {
    expect(await ids('?estado=COMPLETADA,CANCELADA,AUSENTE')).toEqual([
      e.completada,
      e.cancelada,
      e.ausente,
    ]);
  });

  it('RES-08: un solo estado activo (CONFIRMADA) va ascendente y no trae la PENDIENTE', async () => {
    expect(await ids('?estado=CONFIRMADA')).toEqual([
      e.pasadaConfirmada,
      e.norteActiva,
      e.centroActiva,
    ]);
  });

  it('D3: estados mezclados (CONFIRMADA,CANCELADA) van descendente', async () => {
    expect(await ids('?estado=CONFIRMADA,CANCELADA')).toEqual([
      e.centroActiva,
      e.norteActiva,
      e.pasadaConfirmada,
      e.cancelada,
    ]);
  });

  it('D3: sin estado trae todas las citas del cliente de las dos barberias, descendente', async () => {
    const respuesta = await listar();

    expect(respuesta.datos.map((elemento) => elemento.id)).toEqual([
      e.pendiente,
      e.centroActiva,
      e.norteActiva,
      e.pasadaConfirmada,
      e.completada,
      e.cancelada,
      e.ausente,
    ]);
    expect(respuesta.meta).toEqual({ pagina: 1, limite: 10, total: 7 });
  });

  it('RES-07: desde y hasta filtran iniciaEn (ISO UTC)', async () => {
    const desde = '2026-11-26T00:00:00.000Z';
    const hasta = '2026-12-02T23:59:00.000Z';

    expect(await ids(`?desde=${desde}&hasta=${hasta}`)).toEqual([
      e.norteActiva,
      e.pasadaConfirmada,
      e.completada,
    ]);
    expect(await ids(`?estado=CONFIRMADA&hasta=${hasta}`)).toEqual([
      e.pasadaConfirmada,
      e.norteActiva,
    ]);
  });

  it('pagina y limite cortan la lista y meta trae pagina, limite y total', async () => {
    const segunda = await listar('?pagina=2&limite=3');
    expect(segunda.datos.map((elemento) => elemento.id)).toEqual([
      e.pasadaConfirmada,
      e.completada,
      e.cancelada,
    ]);
    expect(segunda.meta).toEqual({ pagina: 2, limite: 3, total: 7 });

    const fuera = await listar('?pagina=5&limite=3');
    expect(fuera.datos).toEqual([]);
    expect(fuera.meta).toEqual({ pagina: 5, limite: 3, total: 7 });
  });

  it('limite 50 es el maximo permitido', async () => {
    const respuesta = await listar('?limite=50');

    expect(respuesta.datos).toHaveLength(7);
    expect(respuesta.meta).toEqual({ pagina: 1, limite: 50, total: 7 });
  });

  it('<cita resumida>: trae id, estado, horas, precio, barberia sin direccion, servicio y barbero; omite notas y datos de cancelacion', async () => {
    await baseDatos.cita.update({
      where: { id: e.norteActiva },
      data: { notas: 'Degradado bajo' },
    });

    const { datos } = await listar('?estado=CONFIRMADA');
    const norte = datos.find((elemento) => elemento.id === e.norteActiva);

    expect(norte).toMatchObject({
      id: e.norteActiva,
      estado: 'CONFIRMADA',
      iniciaEn: '2026-12-02T21:00:00.000Z',
      terminaEn: '2026-12-02T21:30:00.000Z',
      duracionReserva: 30,
      precioReserva: '8.00',
      anticipoVenceEn: null,
      servicio: { id: CORTE_NORTE, nombre: 'Corte clasico' },
      barbero: { id: ANDRES, nombreVisible: 'Andres', urlFoto: null },
    });
    expect(norte!.barberia).toEqual({
      id: NORTE,
      nombre: 'Barberia Norte',
      telefono: '042345678',
      urlPortada: null,
      zonaHoraria: 'America/Guayaquil',
    });
    expect(norte).not.toHaveProperty('notas');
    expect(norte).not.toHaveProperty('canceladaEn');
    expect(norte).not.toHaveProperty('motivoCancelacion');

    const { datos: historial } = await listar('?estado=CANCELADA');
    expect(historial).toHaveLength(1);
    expect(historial[0]).toMatchObject({ id: e.cancelada, estado: 'CANCELADA' });
    expect(historial[0]).not.toHaveProperty('canceladaEn');
    expect(historial[0]).not.toHaveProperty('motivoCancelacion');
  });

  it('PENDIENTE resumida trae anticipoVenceEn en ISO UTC y el servicio reservado', async () => {
    const { datos } = await listar('?estado=PENDIENTE');

    expect(datos).toHaveLength(1);
    expect(datos[0]).toMatchObject({
      id: e.pendiente,
      estado: 'PENDIENTE',
      precioReserva: '5.00',
      anticipoVenceEn: '2026-12-01T15:15:00.000Z',
      servicio: { id: BARBA, nombre: 'Barba' },
    });
  });

  it('SEG-05, PO-06: nunca trae citas ajenas; Ana solo ve las suyas', async () => {
    const delCliente = await ids();
    expect(delCliente).not.toContain(e.deAna);
    expect(delCliente).not.toContain(e.deAnaCancelada);

    expect(await ids('', ANA)).toEqual([e.deAna, e.deAnaCancelada]);
  });

  it('SEG-05: el propietario de la barberia no ve las citas de sus clientes aqui: lista vacia', async () => {
    const respuesta = await listar('', IDS_PRUEBA.propietario);

    expect(respuesta.datos).toEqual([]);
    expect(respuesta.meta).toEqual({ pagina: 1, limite: 10, total: 0 });
  });

  it.each([
    ['limite mayor que 50', '?limite=51'],
    ['limite 0', '?limite=0'],
    ['pagina 0', '?pagina=0'],
    ['limite no numerico', '?limite=diez'],
    ['un estado inexistente', '?estado=PERDIDA'],
    ['un estado inexistente entre validos', '?estado=CONFIRMADA,PERDIDA'],
    ['estado vacio', '?estado='],
    ['estado en minusculas', '?estado=confirmada'],
    ['desde que no es fecha ISO', '?desde=manana'],
    ['hasta que no es fecha ISO', '?hasta=2026-13-45'],
    ['un parametro no permitido', '?orden=fecha'],
  ])('%s responde 422 DATOS_INVALIDOS con detalles', async (_caso, consulta) => {
    // Control: la ruta existe y responde 200 sin filtros.
    await listar();

    esperarInvalido(await pedirMias(consulta));
  });

  it('sin token responde 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await request(app).get(RUTA_MIAS).set('X-Forwarded-For', ip);

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
  });

  it('con un token invalido responde 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await request(app)
      .get(RUTA_MIAS)
      .set('X-Forwarded-For', ip)
      .set({ Authorization: 'Bearer no-es-un-jwt' });

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
  });
});

describe('HU-RES-03, RES-09: GET /api/v1/citas/:id', () => {
  it('RES-09: responde 200 { datos: <cita> } completa con barberia, servicio, barbero, notas y puedeCancelar', async () => {
    const id = await cita(local('2026-12-03', '10:00'));
    await baseDatos.cita.update({ where: { id }, data: { notas: 'Sin maquina en los lados' } });

    const respuesta = await pedirCita(id);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    expect(respuesta.body.datos).toEqual({
      id,
      estado: 'CONFIRMADA',
      iniciaEn: '2026-12-03T15:00:00.000Z',
      terminaEn: '2026-12-03T15:30:00.000Z',
      duracionReserva: 30,
      precioReserva: '8.00',
      notas: 'Sin maquina en los lados',
      anticipoVenceEn: null,
      barberia: {
        id: CENTRO,
        nombre: 'Barberia Centro',
        direccion: 'Av. 9 de Octubre 100, Guayaquil',
        telefono: '042345678',
        urlPortada: null,
        zonaHoraria: 'America/Guayaquil',
        latitud: null,
        longitud: null,
      },
      anticipoPagado: null,
      cancelableHastaEn: '2026-12-03T13:00:00.000Z',
      servicio: { id: CORTE, nombre: 'Corte clasico' },
      barbero: { id: CARLOS, nombreVisible: 'Carlos', urlFoto: null },
      canceladaEn: null,
      motivoCancelacion: null,
      cancelacionTardia: false,
      puedeCancelar: true,
      tieneResena: false,
      puedeResenar: false,
      resena: null,
      urlFotoReferencia: null,
    });
  });

  it('el cliente ve el detalle de su cita en la otra barberia', async () => {
    const id = await citaEnNorte(local('2026-12-02', '16:00'));

    expect(await detalle(id)).toMatchObject({
      id,
      barberia: { id: NORTE, nombre: 'Barberia Norte' },
      barbero: { id: ANDRES, nombreVisible: 'Andres' },
      servicio: { id: CORTE_NORTE },
    });
  });

  it('RES-09: una cita cancelada trae estado CANCELADA, motivoCancelacion, canceladaEn y puedeCancelar falso', async () => {
    const id = await cita(local('2026-12-03', '10:00'));
    await cancelar(id, 'Me salio un viaje', local('2026-11-30', '18:30'));

    expect(await detalle(id)).toMatchObject({
      id,
      estado: 'CANCELADA',
      canceladaEn: '2026-11-30T23:30:00.000Z',
      motivoCancelacion: 'Me salio un viaje',
      puedeCancelar: false,
    });
  });

  it('RES-09: cancelada sin motivo trae motivoCancelacion null y su canceladaEn', async () => {
    const id = await cita(local('2026-12-03', '10:00'));
    await cancelar(id, null, AHORA);

    expect(await detalle(id)).toMatchObject({
      estado: 'CANCELADA',
      canceladaEn: '2026-12-01T15:00:00.000Z',
      motivoCancelacion: null,
    });
  });

  it('PENDIENTE trae anticipoVenceEn y puedeCancelar verdadero', async () => {
    const id = await cita(local('2026-12-04', '11:00'), {
      estado: 'PENDIENTE',
      anticipoVenceEn: enMinutos(15),
    });

    expect(await detalle(id)).toMatchObject({
      estado: 'PENDIENTE',
      anticipoVenceEn: '2026-12-01T15:15:00.000Z',
      puedeCancelar: true,
    });
  });
});

describe('D4, RN-13: puedeCancelar en GET /api/v1/citas/:id', () => {
  it('D4: con minutosMinCancelacion 120 e inicio en 120 min exactos es verdadero (exacto en el limite)', async () => {
    const id = await cita(enMinutos(120));

    expect((await detalle(id)).puedeCancelar).toBe(true);
  });

  it('D4: con inicio en 119 min es falso', async () => {
    const id = await cita(enMinutos(120));
    fijarAhora(enMinutos(1));

    expect((await detalle(id)).puedeCancelar).toBe(false);
  });

  it('D4: con inicio en 121 min es verdadero', async () => {
    const id = await cita(enMinutos(120));
    fijarAhora(enMinutos(-1));

    expect((await detalle(id)).puedeCancelar).toBe(true);
  });

  it('D4: usa minutosMinCancelacion de la barberia de la cita (60 en Norte: 60 min si, 59 no)', async () => {
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { minutosMinCancelacion: 60 } });
    const id = await citaEnNorte(enMinutos(60));

    expect((await detalle(id)).puedeCancelar).toBe(true);
    fijarAhora(enMinutos(1));
    expect((await detalle(id)).puedeCancelar).toBe(false);
  });

  it('D4: una PENDIENTE a 119 min es falsa', async () => {
    const id = await cita(enMinutos(119), { estado: 'PENDIENTE', anticipoVenceEn: enMinutos(15) });

    expect((await detalle(id)).puedeCancelar).toBe(false);
  });

  it.each<EstadoCita>(['COMPLETADA', 'AUSENTE'])(
    'D4, RN-16: una cita %s con inicio lejano es falsa (estado final)',
    async (estado) => {
      const id = await cita(local('2026-12-10', '10:00'), { estado });

      expect((await detalle(id)).puedeCancelar).toBe(false);
    },
  );

  it('D4: una CONFIRMADA que ya empezo es falsa', async () => {
    const id = await cita(enMinutos(-60));

    expect((await detalle(id)).puedeCancelar).toBe(false);
  });
});

describe('PO-06, SEG-05: GET /api/v1/citas/:id no revela citas ajenas', () => {
  it('PO-06: la cita de otro cliente responde 404 NO_ENCONTRADO, igual que una inexistente', async () => {
    const deAna = await cita(local('2026-12-02', '11:00'), { clienteId: ANA });
    // Control: la duena la ve.
    await detalle(deAna, ANA);

    const ajena = await pedirCita(deAna);
    const inexistente = await pedirCita(idPrueba(999_999));

    esperarNoEncontrado(ajena);
    esperarNoEncontrado(inexistente);
    expect(ajena.body).toEqual(inexistente.body);
  });

  it('PO-06: la cita del cliente en Norte responde 404 a Ana y al propietario de Centro (otra barberia)', async () => {
    const id = await citaEnNorte(local('2026-12-02', '16:00'));
    await detalle(id);

    esperarNoEncontrado(await pedirCita(id, ANA));
    esperarNoEncontrado(await pedirCita(id, IDS_PRUEBA.propietario));
    esperarNoEncontrado(await pedirCita(id, IDS_PRUEBA.barbero));
  });

  it('PO-06: la cita del cliente en Centro responde 404 a la propietaria y al barbero de Norte (otra barberia)', async () => {
    const id = await cita(local('2026-12-03', '10:00'));
    await detalle(id);

    esperarNoEncontrado(await pedirCita(id, IDS_PRUEBA.propietarioOtra));
    esperarNoEncontrado(await pedirCita(id, IDS_PRUEBA.barberoOtra));
  });

  it('una cita inexistente responde 404 NO_ENCONTRADO', async () => {
    const id = await cita(local('2026-12-03', '10:00'));
    await detalle(id);

    esperarNoEncontrado(await pedirCita(idPrueba(999_999)));
  });

  it.each(['no-es-uuid', '123', '00000000-0000-4000-8000-00000000020Z'])(
    'un id que no es UUID (%s) responde NO_ENCONTRADO y no DATOS_INVALIDOS',
    async (idInvalido) => {
      const id = await cita(local('2026-12-03', '10:00'));
      await detalle(id);

      esperarNoEncontrado(await pedirCita(idInvalido));
    },
  );

  it('sin token responde 401 AUTENTICACION_REQUERIDA', async () => {
    const id = await cita(local('2026-12-03', '10:00'));

    const respuesta = await request(app).get(`${RUTA}/${id}`).set('X-Forwarded-For', ip);

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
  });

  it('con un token invalido responde 401 AUTENTICACION_REQUERIDA', async () => {
    const id = await cita(local('2026-12-03', '10:00'));

    const respuesta = await request(app)
      .get(`${RUTA}/${id}`)
      .set('X-Forwarded-For', ip)
      .set({ Authorization: 'Bearer no-es-un-jwt' });

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
  });
});

describe('E4B.H (D-59): barberia, cancelableHastaEn, anticipoPagado y resena', () => {
  const INICIO = new Date('2026-12-10T15:00:00.000Z');
  const LIMITE = new Date('2026-12-10T13:00:00.000Z');
  const PORTADA = `barberias/${CENTRO}/portada-test.jpg`;
  let numeroPago = 0;

  async function pago(citaId: string, tipo: 'ANTICIPO' | 'FINAL', estado: 'APROBADO' | 'FALLIDO') {
    numeroPago += 1;
    await baseDatos.pago.create({
      data: {
        id: idPrueba(870_000 + numeroPago),
        citaId,
        barberiaId: CENTRO,
        tipo,
        metodo: 'TARJETA',
        monto: '5000.00',
        estado,
        referenciaPasarela: `e4bh-${numeroPago}`,
      },
    });
  }

  it('E4B.H: GET /citas/mias trae barberia.urlPortada (URL de la portada) y zonaHoraria', async () => {
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { archivoPortada: PORTADA, zonaHoraria: 'America/Bogota' },
    });
    await cita(INICIO);
    await citaEnNorte(local('2026-12-11', '10:00'));

    const { datos } = await listar();
    const centro = datos.find((d) => (d.barberia as { id: string }).id === CENTRO)!;
    const norte = datos.find((d) => (d.barberia as { id: string }).id === NORTE)!;

    expect((centro.barberia as { urlPortada: string }).urlPortada).toEqual(
      expect.stringContaining(PORTADA),
    );
    expect(centro.barberia).toMatchObject({ zonaHoraria: 'America/Bogota' });
    expect(norte.barberia).toMatchObject({ urlPortada: null, zonaHoraria: 'America/Guayaquil' });
  });

  it('E4B.H: la cita resumida no trae direccion, coordenadas, cancelableHastaEn ni resena', async () => {
    await cita(INICIO);

    const primera = (await listar()).datos[0]!;

    expect(primera.barberia).not.toHaveProperty('direccion');
    expect(primera.barberia).not.toHaveProperty('latitud');
    expect(primera.barberia).not.toHaveProperty('longitud');
    expect(primera).not.toHaveProperty('cancelableHastaEn');
    expect(primera).not.toHaveProperty('resena');
  });

  it('E4B.H: GET /citas/:id trae barberia con urlPortada, zonaHoraria y coordenadas numericas', async () => {
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { archivoPortada: PORTADA, latitud: '-2.170998', longitud: '-79.922359' },
    });
    const id = await cita(INICIO);

    const datos = await detalle(id);

    expect(datos.barberia).toMatchObject({
      id: CENTRO,
      zonaHoraria: 'America/Guayaquil',
      latitud: -2.170998,
      longitud: -79.922359,
    });
    expect((datos.barberia as { urlPortada: string }).urlPortada).toEqual(
      expect.stringContaining(PORTADA),
    );
  });

  it('E4B.H: sin portada ni coordenadas urlPortada, latitud y longitud son null', async () => {
    const id = await cita(INICIO);

    expect((await detalle(id)).barberia).toMatchObject({
      urlPortada: null,
      latitud: null,
      longitud: null,
    });
  });

  it.each<EstadoCita>(['CONFIRMADA', 'PENDIENTE'])(
    'E4B.H API: una %s a las 15:00Z con minutosMinCancelacion 120 trae cancelableHastaEn 13:00:00Z',
    async (estado) => {
      const id = await cita(INICIO, { estado, anticipoVenceEn: enMinutos(15) });

      expect((await detalle(id)).cancelableHastaEn).toBe(LIMITE.toISOString());
    },
  );

  it('E4B.H: cancelableHastaEn usa minutosMinCancelacion de la barberia de la cita (Norte 60: 14:00Z)', async () => {
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { minutosMinCancelacion: 60 } });
    const id = await citaEnNorte(INICIO);

    expect((await detalle(id)).cancelableHastaEn).toBe('2026-12-10T14:00:00.000Z');
  });

  it.each<EstadoCita>(['CANCELADA', 'COMPLETADA', 'AUSENTE'])(
    'E4B.H API: una %s trae cancelableHastaEn null',
    async (estado) => {
      const id = await cita(INICIO, { estado });

      const datos = await detalle(id);

      expect(datos).toHaveProperty('cancelableHastaEn', null);
    },
  );

  it('E4B.H API: puedeCancelar es true a las 13:00:00Z exactas y false a las 13:00:01Z', async () => {
    const id = await cita(INICIO);

    fijarAhora(LIMITE);
    const enElLimite = await detalle(id);
    fijarAhora(new Date(LIMITE.getTime() + 1000));
    const pasado = await detalle(id);

    expect(enElLimite.cancelableHastaEn).toBe(LIMITE.toISOString());
    expect(enElLimite.puedeCancelar).toBe(true);
    expect(pasado.puedeCancelar).toBe(false);
  });

  it('E4B.H anticipo: con Pago ANTICIPO APROBADO de 5000.00 anticipoPagado es "5000.00"', async () => {
    const id = await cita(INICIO);
    await pago(id, 'ANTICIPO', 'APROBADO');

    expect((await detalle(id)).anticipoPagado).toBe('5000.00');
  });

  it('E4B.H anticipo: sin pago anticipoPagado es null', async () => {
    const id = await cita(INICIO);

    expect(await detalle(id)).toHaveProperty('anticipoPagado', null);
  });

  it('E4B.H anticipo: con el ANTICIPO no APROBADO anticipoPagado es null; un FINAL no cuenta', async () => {
    const fallido = await cita(INICIO);
    await pago(fallido, 'ANTICIPO', 'FALLIDO');
    const soloFinal = await cita(local('2026-12-11', '10:00'));
    await pago(soloFinal, 'FINAL', 'APROBADO');

    expect(await detalle(fallido)).toHaveProperty('anticipoPagado', null);
    expect(await detalle(soloFinal)).toHaveProperty('anticipoPagado', null);
  });

  it('E4B.H anticipo: GET /citas/mias no trae anticipoPagado (solo el detalle)', async () => {
    const id = await cita(INICIO);
    await pago(id, 'ANTICIPO', 'APROBADO');

    const [primera] = (await listar()).datos;

    expect(primera).not.toHaveProperty('anticipoPagado');
  });

  it('E4B.H resena: una COMPLETADA con resena trae resena con todos los campos de esquemaResena', async () => {
    const inicio = local('2026-11-28', '10:00');
    const creada = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: inicio,
      completadaEn: enMinutos(30, inicio),
      estado: 'COMPLETADA',
    });
    const publicada = await request(app)
      .post(`${RUTA}/${creada.id}/resena`)
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .send({ calificacion: 4, comentario: 'Muy buen corte' });
    expect(publicada.status, JSON.stringify(publicada.body)).toBe(201);

    const datos = await detalle(creada.id);
    const { datos: lista } = await listar('?estado=COMPLETADA');

    expect(datos).toMatchObject({ tieneResena: true, puedeResenar: false });
    expect(Object.keys(datos.resena as object).sort()).toEqual(
      [
        'id',
        'citaId',
        'calificacion',
        'comentario',
        'autor',
        'barbero',
        'servicio',
        'esPropia',
        'editableHastaEn',
        'creadoEn',
        'actualizadoEn',
      ].sort(),
    );
    expect(datos.resena).toEqual(publicada.body.datos);
    expect(datos.resena).toMatchObject({
      citaId: creada.id,
      calificacion: 4,
      comentario: 'Muy buen corte',
      barbero: { id: CARLOS, nombreVisible: 'Carlos' },
      servicio: { id: CORTE, nombre: 'Corte clasico' },
      esPropia: true,
    });
    expect(lista[0]).toMatchObject({ tieneResena: true, puedeResenar: false });
  });

  it('E4B.H: una COMPLETADA hace 3 dias sin resena sigue con puedeResenar true y resena null', async () => {
    const inicio = local('2026-11-28', '10:00');
    const creada = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: inicio,
      completadaEn: enMinutos(30, inicio),
      estado: 'COMPLETADA',
    });

    expect(await detalle(creada.id)).toMatchObject({
      tieneResena: false,
      puedeResenar: true,
      resena: null,
    });
    expect((await listar('?estado=COMPLETADA')).datos[0]).toMatchObject({
      tieneResena: false,
      puedeResenar: true,
    });
  });

  it('E4B.H: otra cuenta no ve la cita ni sus campos nuevos (404 NO_ENCONTRADO)', async () => {
    const id = await cita(INICIO);
    await pago(id, 'ANTICIPO', 'APROBADO');
    // Control: la duena ve el anticipo.
    expect((await detalle(id)).anticipoPagado).toBe('5000.00');

    esperarNoEncontrado(await pedirCita(id, ANA));
    esperarNoEncontrado(await pedirCita(id, IDS_PRUEBA.propietarioOtra));
    expect(await ids('', ANA)).toEqual([]);
  });
});
