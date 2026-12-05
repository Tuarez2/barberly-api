// GET /api/v1/barberias/:id/citas (T9.6, ADM-08, D-41, RN-38).
// Especificacion: docs/especificaciones/administracion.md (contrato GET citas) y panel-2.md
// ("GET /barberias/:id/citas": ?q, B solo las suyas, barberoId ajeno NO_ENCONTRADO); agenda.md (fechas locales).
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import type { EstadoCita } from '../../generado/prisma/client';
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
const CARLOS = IDS_PRUEBA.perfilBarbero;
const ANDRES = IDS_PRUEBA.perfilBarberoOtra;
const CORTE = IDS_PRUEBA.servicioCorte;
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const PROPIETARIO = IDS_PRUEBA.propietario;
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_LUIS = idPrueba(106);
const LUIS = idPrueba(303);
const USUARIO_JOSE = idPrueba(107);

const GUAYAQUIL = '-05:00';
const D = '2026-12-10';
const D1 = '2026-12-11';
const AMPLIO = { desde: '2026-12-01', hasta: '2026-12-31' };

const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}:00${GUAYAQUIL}`);

let numeroPrueba = 0;
let ip = '10.9.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

type Consulta = Record<string, string>;
function pedir(consulta: Consulta, usuarioId: string = PROPIETARIO, barberiaId: string = CENTRO) {
  return request(app)
    .get(`${RUTA}/${barberiaId}/citas`)
    .query(consulta)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}
// Exige 200 primero: mientras la ruta no exista, el fallo muestra el 404.
async function listar(
  consulta: Consulta,
  usuarioId: string = PROPIETARIO,
  barberiaId: string = CENTRO,
) {
  const respuesta = await pedir(consulta, usuarioId, barberiaId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body as {
    datos: Array<{ id: string }>;
    meta: { pagina: number; limite: number; total: number };
  };
}
const ids = (cuerpo: { datos: Array<{ id: string }> }) => cuerpo.datos.map((c) => c.id);

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error.codigo).toBe(codigo);
  expect(respuesta.body.datos).toBeUndefined();
}
const esperarInvalido = (r: request.Response) => esperarError(r, 422, 'DATOS_INVALIDOS');
const esperarNoEncontrado = (r: request.Response) => esperarError(r, 404, 'NO_ENCONTRADO');

interface Opciones {
  perfilBarberoId?: string;
  clienteId?: string | null;
  nombreCliente?: string;
  telefonoCliente?: string;
  estado?: EstadoCita;
}
async function cita(iniciaEn: Date, o: Opciones = {}) {
  const creada = await crearCitaDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: o.perfilBarberoId ?? CARLOS,
    servicioId: CORTE,
    clienteId: o.clienteId === undefined ? CLIENTE : o.clienteId,
    nombreCliente: o.nombreCliente,
    telefonoCliente: o.telefonoCliente,
    iniciaEn,
    estado: o.estado,
  });
  return creada.id;
}
async function citaNorte(
  iniciaEn: Date,
  o: { nombreCliente?: string; telefonoCliente?: string } = {},
) {
  const creada = await crearCitaDePrueba({
    barberiaId: NORTE,
    perfilBarberoId: ANDRES,
    servicioId: CORTE_NORTE,
    clienteId: o.nombreCliente ? null : CLIENTE,
    nombreCliente: o.nombreCliente,
    telefonoCliente: o.telefonoCliente,
    iniciaEn,
  });
  return creada.id;
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});
afterAll(() => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
});
beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.9.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: USUARIO_LUIS, nombre: 'Luis', correo: 'luis@barberly.test' });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_LUIS,
    barberiaId: CENTRO,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE],
  });
});

describe('ADM-08: listar citas de la barberia', () => {
  it('P ve todas las de su barberia por iniciaEn descendente, con precioReserva y meta', async () => {
    const a = await cita(local(D, '10:00'));
    const b = await cita(local(D, '15:00'), { perfilBarberoId: LUIS });
    const c = await cita(local(D1, '09:00'), { estado: 'CANCELADA' });
    await citaNorte(local(D, '11:00'));
    const cuerpo = await listar({ desde: D, hasta: D1 });
    expect(Object.keys(cuerpo).sort()).toEqual(['datos', 'meta']);
    expect(ids(cuerpo)).toEqual([c, b, a]);
    expect(cuerpo.datos[0]).toMatchObject({
      id: c,
      estado: 'CANCELADA',
      iniciaEn: local(D1, '09:00').toISOString(),
      servicio: { id: CORTE },
      barbero: { id: CARLOS },
    });
    expect(cuerpo.datos[0]).toHaveProperty('precioReserva');
    expect(cuerpo.datos[0]).toHaveProperty('cliente');
    expect(cuerpo.meta).toMatchObject({ pagina: 1, total: 3 });
  });

  it('pagina y limite: limite 1 pagina 2 devuelve la segunda', async () => {
    await cita(local(D, '10:00'));
    const segunda = await cita(local(D, '09:00'));
    const cuerpo = await listar({ ...AMPLIO, pagina: '2', limite: '1' });
    expect(ids(cuerpo)).toEqual([segunda]);
    expect(cuerpo.meta).toMatchObject({ pagina: 2, limite: 1, total: 2 });
  });

  it('estado acepta varios valores separados por coma', async () => {
    const p = await cita(local(D, '10:00'), { estado: 'PENDIENTE' });
    const c = await cita(local(D, '11:00'), { estado: 'CONFIRMADA' });
    await cita(local(D, '12:00'), { estado: 'CANCELADA' });
    const cuerpo = await listar({ ...AMPLIO, estado: 'PENDIENTE,CONFIRMADA' });
    expect(ids(cuerpo).sort()).toEqual([p, c].sort());
    const uno = await listar({ ...AMPLIO, estado: 'CANCELADA' });
    expect(uno.datos).toHaveLength(1);
  });

  it('barberoId filtra por barbero', async () => {
    await cita(local(D, '10:00'));
    const deLuis = await cita(local(D, '11:00'), { perfilBarberoId: LUIS });
    expect(ids(await listar({ ...AMPLIO, barberoId: LUIS }))).toEqual([deLuis]);
  });

  it('limite mayor que 50 → DATOS_INVALIDOS', async () => {
    esperarInvalido(await pedir({ ...AMPLIO, limite: '51' }));
  });

  it.each([
    ['desde mal formada', { desde: '10-12-2026', hasta: D }],
    ['hasta inexistente', { desde: D, hasta: '2026-02-30' }],
    ['sin desde', { hasta: D }],
    ['desde posterior a hasta', { desde: D1, hasta: D }],
    ['estado desconocido', { ...AMPLIO, estado: 'INVENTADO' }],
    ['campo extra', { ...AMPLIO, otro: 'x' }],
  ])('%s → DATOS_INVALIDOS', async (_n, consulta) => {
    esperarInvalido(await pedir(consulta as Consulta));
  });

  it('sin token → 401', async () => {
    const r = await request(app)
      .get(`${RUTA}/${CENTRO}/citas`)
      .query(AMPLIO)
      .set('X-Forwarded-For', ip);
    expect(r.status).toBe(401);
  });
});

describe('ADM-08, D-41: roles y aislamiento', () => {
  it('B solo ve las suyas', async () => {
    const mia = await cita(local(D, '10:00'));
    await cita(local(D, '11:00'), { perfilBarberoId: LUIS });
    expect(ids(await listar(AMPLIO, USUARIO_CARLOS))).toEqual([mia]);
  });

  it('B con barberoId de un companero → NO_ENCONTRADO; con el propio → 200', async () => {
    const mia = await cita(local(D, '10:00'));
    esperarNoEncontrado(await pedir({ ...AMPLIO, barberoId: LUIS }, USUARIO_CARLOS));
    expect(ids(await listar({ ...AMPLIO, barberoId: CARLOS }, USUARIO_CARLOS))).toEqual([mia]);
  });

  it('P con barberoId de otra barberia → NO_ENCONTRADO', async () => {
    esperarNoEncontrado(await pedir({ ...AMPLIO, barberoId: ANDRES }));
  });

  it('otra barberia: P de Norte pide las citas de Centro → NO_ENCONTRADO', async () => {
    await cita(local(D, '10:00'));
    esperarNoEncontrado(await pedir(AMPLIO, PROPIETARIA_NORTE, CENTRO));
  });

  it('otra barberia: B de Norte pide las citas de Centro → NO_ENCONTRADO', async () => {
    esperarNoEncontrado(await pedir(AMPLIO, IDS_PRUEBA.barberoOtra, CENTRO));
  });

  it('un cliente sin membresia (aunque tenga citas) → NO_ENCONTRADO (D-18)', async () => {
    await cita(local(D, '10:00'));
    esperarNoEncontrado(await pedir(AMPLIO, CLIENTE));
  });
});

describe('RN-38: busqueda q', () => {
  async function conClientes() {
    await crearUsuarioDePrueba({
      id: USUARIO_JOSE,
      nombre: 'José Pérez',
      correo: 'jose@barberly.test',
      telefono: '0987654321',
    });
    const conCuenta = await cita(local(D, '10:00'), { clienteId: USUARIO_JOSE });
    const sinCuenta = await cita(local(D, '11:00'), {
      clienteId: null,
      nombreCliente: 'María Ñúñez',
      telefonoCliente: '+593955512345',
    });
    const otro = await cita(local(D, '12:00'));
    return { conCuenta, sinCuenta, otro };
  }

  it('busca por nombre del cliente con cuenta sin distinguir tildes ni mayusculas', async () => {
    const { conCuenta } = await conClientes();
    expect(ids(await listar({ ...AMPLIO, q: 'jose' }))).toEqual([conCuenta]);
    expect(ids(await listar({ ...AMPLIO, q: 'JOSÉ PEREZ' }))).toEqual([conCuenta]);
  });

  it('busca por nombreCliente de una cita sin cuenta (tildes y mayusculas)', async () => {
    const { sinCuenta } = await conClientes();
    expect(ids(await listar({ ...AMPLIO, q: 'nunez' }))).toEqual([sinCuenta]);
    expect(ids(await listar({ ...AMPLIO, q: 'MARIA' }))).toEqual([sinCuenta]);
  });

  it('busca por telefono (con cuenta y sin cuenta)', async () => {
    const { conCuenta, sinCuenta } = await conClientes();
    expect(ids(await listar({ ...AMPLIO, q: '98765' }))).toEqual([conCuenta]);
    expect(ids(await listar({ ...AMPLIO, q: '5551' }))).toEqual([sinCuenta]);
  });

  it('q se combina con el rango de fechas', async () => {
    await conClientes();
    expect((await listar({ desde: D1, hasta: D1, q: 'jose' })).datos).toEqual([]);
  });

  it('q de 2 y de 40 caracteres es valido', async () => {
    await conClientes();
    expect((await pedir({ ...AMPLIO, q: 'jo' })).status).toBe(200);
    expect((await pedir({ ...AMPLIO, q: 'a'.repeat(40) })).status).toBe(200);
  });

  it('q de 1 o de 41 caracteres → DATOS_INVALIDOS', async () => {
    esperarInvalido(await pedir({ ...AMPLIO, q: 'j' }));
    esperarInvalido(await pedir({ ...AMPLIO, q: 'a'.repeat(41) }));
  });

  it('nunca devuelve citas de otra barberia con el mismo nombre', async () => {
    const { conCuenta } = await conClientes();
    await citaNorte(local(D, '10:00'), {
      nombreCliente: 'José Pérez',
      telefonoCliente: '+593987654321',
    });
    expect(ids(await listar({ ...AMPLIO, q: 'jose' }))).toEqual([conCuenta]);
    const deNorte = await listar({ ...AMPLIO, q: 'jose' }, PROPIETARIA_NORTE, NORTE);
    expect(deNorte.datos).toHaveLength(1);
    expect(ids(deNorte)).not.toContain(conCuenta);
  });

  it.each(['%%', '__', 'jo%', 'j_se', "o'", '""', "' OR '1'='1", '\'; DROP TABLE "Cita"; --'])(
    'q %j no rompe ni actua como comodin ni inyeccion',
    async (q) => {
      await conClientes();
      const respuesta = await pedir({ ...AMPLIO, q });
      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
      expect(respuesta.body.datos).toEqual([]);
      expect(await baseDatos.cita.count()).toBe(3);
    },
  );

  it.each(['jo\\', '\\%', '\\_', '\\\\'])(
    'q con barra invertida %j no rompe ni actua como comodin',
    async (q) => {
      await conClientes();
      const respuesta = await pedir({ ...AMPLIO, q });
      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
      expect(respuesta.body.datos).toEqual([]);
      expect(respuesta.body.meta.total).toBe(0);
    },
  );

  it('q combinado con estado y barberoId devuelve solo las que cumplen las tres y meta.total coincide', async () => {
    await crearUsuarioDePrueba({
      id: USUARIO_JOSE,
      nombre: 'José Pérez',
      correo: 'jose@barberly.test',
    });
    const buena = await cita(local(D, '10:00'), { clienteId: USUARIO_JOSE, estado: 'PENDIENTE' });
    await cita(local(D, '11:00'), { clienteId: USUARIO_JOSE, estado: 'CANCELADA' });
    await cita(local(D, '12:00'), {
      clienteId: USUARIO_JOSE,
      estado: 'PENDIENTE',
      perfilBarberoId: LUIS,
    });
    await cita(local(D, '15:00'), { estado: 'PENDIENTE' });
    const cuerpo = await listar({
      ...AMPLIO,
      q: 'jose',
      estado: 'PENDIENTE,CONFIRMADA',
      barberoId: CARLOS,
    });
    expect(ids(cuerpo)).toEqual([buena]);
    expect(cuerpo.meta.total).toBe(1);
  });

  it('B con q solo ve las suyas', async () => {
    await crearUsuarioDePrueba({
      id: USUARIO_JOSE,
      nombre: 'José Pérez',
      correo: 'jose@barberly.test',
    });
    const mia = await cita(local(D, '10:00'), { clienteId: USUARIO_JOSE });
    await cita(local(D, '11:00'), { clienteId: USUARIO_JOSE, perfilBarberoId: LUIS });
    expect(ids(await listar({ ...AMPLIO, q: 'jose' }, USUARIO_CARLOS))).toEqual([mia]);
  });
});

describe('ADM-08: zona horaria (America/Guayaquil, UTC-5)', () => {
  it('23:50 local del dia D entra en D y no en D+1; 00:10 local de D+1 entra en D+1', async () => {
    // En UTC ambas caen el mismo dia D+1: 04:50Z y 05:10Z.
    const tarde = await cita(local(D, '23:50'));
    const madrugada = await cita(local(D1, '00:10'), { perfilBarberoId: LUIS });
    expect(ids(await listar({ desde: D, hasta: D }))).toEqual([tarde]);
    expect(ids(await listar({ desde: D1, hasta: D1 }))).toEqual([madrugada]);
    expect(ids(await listar({ desde: D, hasta: D1 }))).toEqual([madrugada, tarde]);
  });
});
