// Bloqueos de agenda, POST/GET/DELETE /api/v1/barberias/:id/bloqueos (T4.4, AGE-08, AGE-09,
// HU-AGE-03, CU-14 A2, RN-04, RN-10, RN-11, RN-26, RN-AGE-B, D-18, D-41, D-42, SEG-05, PO-06).
// Especificacion: docs/especificaciones/agenda.md (Contratos de bloqueos, Criterios AGE-08, AGE-09,
// RN-26) y D-42 en docs/decisiones.md. La concurrencia con POST /citas esta en
// bloqueos-concurrencia.prueba.ts.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import type { EstadoCita } from '../../generado/prisma/client';
import {
  crearBarberoDePrueba,
  crearBloqueoDePrueba,
  crearCitaDePrueba,
  crearHorarioDePrueba,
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
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro
const ANDRES = IDS_PRUEBA.perfilBarberoOtra; // Norte
const CORTE = IDS_PRUEBA.servicioCorte; // Centro, 30 min
const CORTE_NORTE = IDS_PRUEBA.servicioOtra; // Norte, 30 min
const CLIENTE = IDS_PRUEBA.cliente;
const PROPIETARIO = IDS_PRUEBA.propietario; // Centro
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra;
// Companero de Carlos en Centro (D-41: sus bloqueos no son visibles ni tocables para Carlos).
const USUARIO_LUIS = idPrueba(106);
const LUIS = idPrueba(303);

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const HOY = '2026-12-01';
const MIERCOLES = '2026-12-02';
const JUEVES = '2026-12-03';
const VIERNES = '2026-12-04';
const SABADO = '2026-12-05';
const GUAYAQUIL = '-05:00';
const MADRID = '+01:00'; // Europe/Madrid en diciembre
const AHORA_LOCAL = '08:00';

function local(fecha: string, hora: string, desfase: string = GUAYAQUIL): Date {
  return new Date(`${fecha}T${hora}:00${desfase}`);
}
function iso(fecha: string, hora: string, desfase: string = GUAYAQUIL): string {
  return local(fecha, hora, desfase).toISOString();
}
// Bloques de 15 min en [desde, hasta] (ambos incluidos), en ISO UTC.
function bloques(fecha: string, desde: string, hasta: string): string[] {
  const lista: string[] = [];
  for (
    let t = local(fecha, desde).getTime();
    t <= local(fecha, hasta).getTime();
    t += 15 * 60_000
  ) {
    lista.push(new Date(t).toISOString());
  }
  return lista;
}

// Cada prueba sale de una IP distinta para no llegar al limite global de solicitudes de app.ts.
let numeroPrueba = 0;
let ip = '10.5.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

type Cuerpo = Record<string, unknown>;
type Consulta = Record<string, string | number>;

interface Bloqueo {
  id: string;
  barberoId: string | null;
  iniciaEn: string;
  terminaEn: string;
  motivo: string | null;
}

// Por defecto: manana miercoles 14:00 a 15:00 locales, sin barberoId ni motivo.
function rango(cambios: Cuerpo = {}): Cuerpo {
  return { iniciaEn: iso(MIERCOLES, '14:00'), terminaEn: iso(MIERCOLES, '15:00'), ...cambios };
}
// Dia completo de Guayaquil: medianoche local a medianoche local (D-42).
function diaCompleto(desde: string, hastaExclusivo: string, cambios: Cuerpo = {}): Cuerpo {
  return { iniciaEn: iso(desde, '00:00'), terminaEn: iso(hastaExclusivo, '00:00'), ...cambios };
}

function bloquear(
  datos: Cuerpo = rango(),
  usuarioId: string = USUARIO_CARLOS,
  barberiaId: string = CENTRO,
) {
  return request(app)
    .post(`${RUTA}/${barberiaId}/bloqueos`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(datos);
}
// Exige 201 primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function crear(
  datos: Cuerpo = rango(),
  usuarioId: string = USUARIO_CARLOS,
  barberiaId: string = CENTRO,
): Promise<Bloqueo> {
  const respuesta = await bloquear(datos, usuarioId, barberiaId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
  return respuesta.body.datos as Bloqueo;
}

function pedirLista(
  consulta: Consulta = {},
  usuarioId: string = USUARIO_CARLOS,
  barberiaId: string = CENTRO,
) {
  return request(app)
    .get(`${RUTA}/${barberiaId}/bloqueos`)
    .query(consulta)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}
async function listar(
  consulta: Consulta = {},
  usuarioId: string = USUARIO_CARLOS,
  barberiaId: string = CENTRO,
) {
  const respuesta = await pedirLista(consulta, usuarioId, barberiaId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body as {
    datos: Bloqueo[];
    meta: { pagina: number; limite: number; total: number };
  };
}
const idsListados = async (
  consulta: Consulta = {},
  usuarioId: string = USUARIO_CARLOS,
  barberiaId: string = CENTRO,
) => (await listar(consulta, usuarioId, barberiaId)).datos.map((b) => b.id);

function quitar(bloqueoId: string, usuarioId: string = USUARIO_CARLOS, barberiaId = CENTRO) {
  return request(app)
    .delete(`${RUTA}/${barberiaId}/bloqueos/${bloqueoId}`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}
async function quitarConExito(
  bloqueoId: string,
  usuarioId: string = USUARIO_CARLOS,
  barberiaId: string = CENTRO,
) {
  const respuesta = await quitar(bloqueoId, usuarioId, barberiaId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);
  expect(respuesta.body).toEqual({});
}

// Disponibilidad publica de Carlos con Corte clasico (30 min).
async function horariosDeCarlos(fecha: string = MIERCOLES): Promise<string[]> {
  const respuesta = await request(app)
    .get(`${RUTA}/${CENTRO}/disponibilidad`)
    .query({ servicioId: CORTE, barberoId: CARLOS, fecha })
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos.horarios.map((h: { iniciaEn: string }) => h.iniciaEn);
}
async function diasDeCarlos(desde: string, hasta: string): Promise<Record<string, boolean>> {
  const respuesta = await request(app)
    .get(`${RUTA}/${CENTRO}/disponibilidad/dias`)
    .query({ servicioId: CORTE, barberoId: CARLOS, desde, hasta })
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return Object.fromEntries(
    (respuesta.body.datos as Array<{ fecha: string; disponible: boolean }>).map((d) => [
      d.fecha,
      d.disponible,
    ]),
  );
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
// D-42: HORARIO_OCUPADO 409 con las citas en conflicto { id, iniciaEn, terminaEn }.
function esperarOcupado(
  respuesta: request.Response,
  citas: Array<{ id: string; iniciaEn: Date; terminaEn: Date }>,
) {
  esperarError(respuesta, 409, 'HORARIO_OCUPADO');
  const detalles = [...(respuesta.body.error.detalles as Array<{ iniciaEn: string }>)].sort(
    (a, b) => a.iniciaEn.localeCompare(b.iniciaEn),
  );
  expect(detalles).toEqual(
    [...citas]
      .sort((a, b) => a.iniciaEn.getTime() - b.iniciaEn.getTime())
      .map((c) => ({
        id: c.id,
        iniciaEn: c.iniciaEn.toISOString(),
        terminaEn: c.terminaEn.toISOString(),
      })),
  );
}

interface OpcionesCita {
  perfilBarberoId?: string;
  estado?: EstadoCita;
  anticipoVenceEn?: Date;
}
// Por defecto: cita CONFIRMADA de 30 min del cliente en Centro con Carlos.
function cita(iniciaEn: Date, opciones: OpcionesCita = {}) {
  return crearCitaDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: opciones.perfilBarberoId ?? CARLOS,
    servicioId: CORTE,
    iniciaEn,
    estado: opciones.estado,
    anticipoVenceEn: opciones.anticipoVenceEn,
  });
}
function citaEnNorte(iniciaEn: Date) {
  return crearCitaDePrueba({
    barberiaId: NORTE,
    perfilBarberoId: ANDRES,
    servicioId: CORTE_NORTE,
    iniciaEn,
  });
}
// Bloqueo creado directo en la base (no pasa por la ruta).
async function bloqueoEnBase(
  perfilBarberoId: string | null,
  iniciaEn: Date,
  terminaEn: Date,
  barberiaId: string = CENTRO,
  motivo?: string,
) {
  return (await crearBloqueoDePrueba({ barberiaId, perfilBarberoId, iniciaEn, terminaEn, motivo }))
    .id;
}

async function permisoHorario(perfilBarberoId: string, puedeEditarHorario: boolean) {
  await baseDatos.perfilBarbero.update({
    where: { id: perfilBarberoId },
    data: { puedeEditarHorario },
  });
}
const bloqueosEnBase = () => baseDatos.bloqueo.findMany({ orderBy: { iniciaEn: 'asc' } });
const auditoriasDe = (entidadId: string) =>
  baseDatos.registroAuditoria.findMany({ where: { entidadId }, orderBy: { creadoEn: 'asc' } });

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.5.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  // Centro (propietario; Carlos) y Norte (propietaria otra; Andres), publicadas, horario general
  // 09:00-19:00 con pausa 13:00-14:00 los 7 dias; mas el cliente.
  await escenarioBase();
  await crearUsuarioDePrueba({ id: USUARIO_LUIS, nombre: 'Luis', correo: 'luis@barberly.test' });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_LUIS,
    barberiaId: CENTRO,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE],
  });
  // D-31: sin horario propio el barbero no trabaja.
  for (const perfilBarberoId of [CARLOS, LUIS]) {
    await crearHorarioDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId,
      inicioPausa: '13:00',
      finPausa: '14:00',
    });
  }
  await crearHorarioDePrueba({
    barberiaId: NORTE,
    perfilBarberoId: ANDRES,
    inicioPausa: '13:00',
    finPausa: '14:00',
  });
  fijarAhora(local(HOY, AHORA_LOCAL));
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('AGE-08, HU-AGE-03: POST /api/v1/barberias/:id/bloqueos (rango)', () => {
  it('HU-AGE-03: el barbero libre bloquea 14:00-15:00 y responde 201 { datos } con su barberoId, aunque lo omita', async () => {
    const respuesta = await bloquear(rango({ motivo: 'Tramite' }));

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    expect(respuesta.body.datos).toEqual({
      id: expect.any(String),
      barberoId: CARLOS,
      iniciaEn: '2026-12-02T19:00:00.000Z',
      terminaEn: '2026-12-02T20:00:00.000Z',
      motivo: 'Tramite',
      estado: 'APROBADO',
    });
    const filas = await bloqueosEnBase();
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      id: respuesta.body.datos.id,
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      iniciaEn: local(MIERCOLES, '14:00'),
      terminaEn: local(MIERCOLES, '15:00'),
      motivo: 'Tramite',
    });
  });

  it('el barbero puede indicar su propio barberoId; sin motivo, motivo es null', async () => {
    const creado = await crear(rango({ barberoId: CARLOS }));

    expect(creado.barberoId).toBe(CARLOS);
    expect(creado.motivo).toBeNull();
  });

  it('HU-AGE-03, RN-26: la disponibilidad deja de ofrecer 14:00 a 14:45 y sigue ofreciendo 15:00', async () => {
    const antes = await horariosDeCarlos();
    expect(antes).toEqual(expect.arrayContaining(bloques(MIERCOLES, '14:00', '15:00')));

    await crear();

    const despues = await horariosDeCarlos();
    for (const ocupado of bloques(MIERCOLES, '14:00', '14:45')) {
      expect(despues).not.toContain(ocupado);
    }
    expect(despues).toContain(iso(MIERCOLES, '15:00'));
    expect(despues).toContain(iso(MIERCOLES, '12:30'));
  });

  it('RN-26: tras el bloqueo, POST /citas a las 14:15 con Carlos responde 409 BARBERO_NO_DISPONIBLE', async () => {
    await crear();

    const respuesta = await request(app)
      .post('/api/v1/citas')
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .send({
        barberiaId: CENTRO,
        servicioId: CORTE,
        barberoId: CARLOS,
        iniciaEn: iso(MIERCOLES, '14:15'),
        claveIdempotencia: idPrueba(800_001),
      });

    esperarError(respuesta, 409, 'BARBERO_NO_DISPONIBLE');
    expect(await baseDatos.cita.count()).toBe(0);
  });

  it('auditoria: crea un registro BLOQUEO_CREADO del bloqueo con el actor y la barberia', async () => {
    const creado = await crear();

    const registros = await auditoriasDe(creado.id);
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      barberiaId: CENTRO,
      actorId: USUARIO_CARLOS,
      accion: 'BLOQUEO_CREADO',
      tipoEntidad: 'Bloqueo',
      entidadId: creado.id,
    });
  });

  it('el propietario bloquea un rango de Carlos con barberoId', async () => {
    const creado = await crear(rango({ barberoId: CARLOS }), PROPIETARIO);

    expect(creado.barberoId).toBe(CARLOS);
    expect((await auditoriasDe(creado.id))[0]).toMatchObject({ actorId: PROPIETARIO });
  });

  it('bloqueos con solape parcial entre si se permiten', async () => {
    await crear();
    await crear(rango({ iniciaEn: iso(MIERCOLES, '14:30'), terminaEn: iso(MIERCOLES, '16:00') }));

    expect(await bloqueosEnBase()).toHaveLength(2);
  });

  it('un bloqueo fuera del horario de atencion (20:00 a 22:00) tambien se crea', async () => {
    await crear(rango({ iniciaEn: iso(MIERCOLES, '20:00'), terminaEn: iso(MIERCOLES, '22:00') }));
  });
});

describe('RN-AGE-B, D-42, RN-04: POST bloqueos sobre citas activas (HORARIO_OCUPADO)', () => {
  it('HU-AGE-03: con una cita 14:30-15:00 responde 409 HORARIO_OCUPADO con la cita en detalles y no crea nada', async () => {
    const ocupada = await cita(local(MIERCOLES, '14:30'));

    esperarOcupado(await bloquear(), [ocupada]);
    expect(await bloqueosEnBase()).toHaveLength(0);
    expect(await baseDatos.registroAuditoria.count()).toBe(0);
    expect((await baseDatos.cita.findUniqueOrThrow({ where: { id: ocupada.id } })).estado).toBe(
      'CONFIRMADA',
    );
  });

  it('D-42: detalles lista todas las citas activas del rango (PENDIENTE y CONFIRMADA)', async () => {
    const primera = await cita(local(MIERCOLES, '14:00'));
    const segunda = await cita(local(MIERCOLES, '14:30'), {
      estado: 'PENDIENTE',
      anticipoVenceEn: local(MIERCOLES, '09:00'),
    });
    await cita(local(MIERCOLES, '15:00')); // fuera del rango

    esperarOcupado(await bloquear(), [primera, segunda]);
  });

  it('RN-04: una cita que termina a las 14:00 y otra que empieza a las 15:00 no chocan: 201', async () => {
    await cita(local(MIERCOLES, '13:30'));
    await cita(local(MIERCOLES, '15:00'));

    await crear();
  });

  it('un solape parcial (cita 13:45-14:15) tambien choca', async () => {
    const ocupada = await cita(local(MIERCOLES, '13:45'));

    esperarOcupado(await bloquear(), [ocupada]);
  });

  it('una cita CANCELADA en el rango no choca', async () => {
    await cita(local(MIERCOLES, '14:00'), { estado: 'CANCELADA' });

    await crear();
  });

  it('la cita de un companero (Luis) o de otra barberia en el mismo rango no choca con el bloqueo de Carlos', async () => {
    await cita(local(MIERCOLES, '14:00'), { perfilBarberoId: LUIS });
    await citaEnNorte(local(MIERCOLES, '14:00'));

    await crear();
  });

  it('el propietario que bloquea a Carlos sobre su cita tambien recibe HORARIO_OCUPADO', async () => {
    const ocupada = await cita(local(MIERCOLES, '14:30'));

    esperarOcupado(await bloquear(rango({ barberoId: CARLOS }), PROPIETARIO), [ocupada]);
  });
});

describe('AGE-09, RN-26, CU-14 A2, D-42: dia completo (medianoche local a medianoche local)', () => {
  it('CU-14 A2: sin puedeEditarHorario, el barbero que bloquea un dia completo recibe 403 ACCESO_DENEGADO y no se crea', async () => {
    await permisoHorario(CARLOS, false);

    esperarError(await bloquear(diaCompleto(MIERCOLES, JUEVES)), 403, 'ACCESO_DENEGADO');
    esperarError(await bloquear(diaCompleto(MIERCOLES, SABADO)), 403, 'ACCESO_DENEGADO');
    expect(await bloqueosEnBase()).toHaveLength(0);
  });

  it('AGE-09, D-113: sin permiso pasan solo rangos dentro de una misma fecha local (incluido terminar en medianoche); tocar mas de una fecha da 403 y no crea bloqueo', async () => {
    await permisoHorario(CARLOS, false);

    await crear(rango());
    await crear({ iniciaEn: iso(JUEVES, '00:00'), terminaEn: iso(JUEVES, '12:00') });
    await crear({ iniciaEn: iso(VIERNES, '12:00'), terminaEn: iso(SABADO, '00:00') });
    esperarError(
      await bloquear({ iniciaEn: iso(SABADO, '09:00'), terminaEn: iso('2026-12-06', '09:00') }),
      403,
      'ACCESO_DENEGADO',
    );
    expect(await bloqueosEnBase()).toHaveLength(3);
  });

  it('AGE-09, D-113: con puedeEditarHorario, el barbero puede bloquear desde una hora de hoy hasta la medianoche de otro dia (201)', async () => {
    await permisoHorario(CARLOS, true);

    const creado = await crear({
      iniciaEn: iso(HOY, '14:15'),
      terminaEn: iso(SABADO, '00:00'),
      motivo: 'Vacaciones desde hoy',
    });

    expect(creado).toMatchObject({
      barberoId: CARLOS,
      iniciaEn: iso(HOY, '14:15'),
      terminaEn: iso(SABADO, '00:00'),
      motivo: 'Vacaciones desde hoy',
    });
  });

  it('AGE-09, D-113: el propietario puede bloquear varios dias sin necesidad de puedeEditarHorario', async () => {
    await permisoHorario(CARLOS, false);

    await crear(
      {
        barberoId: CARLOS,
        iniciaEn: iso(HOY, '14:15'),
        terminaEn: iso(SABADO, '00:00'),
      },
      PROPIETARIO,
    );
    await crear(
      {
        iniciaEn: iso(SABADO, '09:00'),
        terminaEn: iso('2026-12-06', '09:00'),
      },
      PROPIETARIO,
    );
    expect(await bloqueosEnBase()).toHaveLength(2);
  });

  it('AGE-09, D-113 (zona horaria distinta del servidor): en Europe/Madrid terminar a 00:00 locales pasa sin permiso, cruzar a 00:15 da 403 y no se crea', async () => {
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { zonaHoraria: 'Europe/Madrid' },
    });
    await permisoHorario(CARLOS, false);

    // En Europe/Madrid (+01:00): viernes 22:00 a sabado 00:00 = 21:00Z a 23:00Z (misma fecha local).
    await crear({
      iniciaEn: iso(VIERNES, '22:00', MADRID),
      terminaEn: iso(SABADO, '00:00', MADRID),
    });

    // En Europe/Madrid (+01:00): viernes 22:00 a sabado 00:15 = 21:00Z a 23:15Z (todavia viernes en
    // UTC y en America/Guayaquil, pero ya toca dos fechas locales en Madrid → 403).
    esperarError(
      await bloquear({
        iniciaEn: iso(VIERNES, '22:00', MADRID),
        terminaEn: iso(SABADO, '00:15', MADRID),
      }),
      403,
      'ACCESO_DENEGADO',
    );
    expect(await bloqueosEnBase()).toHaveLength(1);
  });

  it('AGE-09: con puedeEditarHorario y sin citas ese dia, 201 y disponibilidad/dias marca ese dia no disponible', async () => {
    await permisoHorario(CARLOS, true);
    const antes = await diasDeCarlos(MIERCOLES, JUEVES);
    expect(antes).toEqual({ [MIERCOLES]: true, [JUEVES]: true });

    const creado = await crear(diaCompleto(MIERCOLES, JUEVES, { motivo: 'Dia libre' }));

    expect(creado).toEqual({
      id: expect.any(String),
      barberoId: CARLOS,
      iniciaEn: '2026-12-02T05:00:00.000Z',
      terminaEn: '2026-12-03T05:00:00.000Z',
      motivo: 'Dia libre',
      estado: 'APROBADO',
    });
    expect(await diasDeCarlos(MIERCOLES, JUEVES)).toEqual({ [MIERCOLES]: false, [JUEVES]: true });
    expect(await horariosDeCarlos()).toEqual([]);
  });

  it('AGE-09: varios dias completos (miercoles a viernes) con el permiso', async () => {
    await permisoHorario(CARLOS, true);

    await crear(diaCompleto(MIERCOLES, SABADO));

    expect(await diasDeCarlos(MIERCOLES, SABADO)).toEqual({
      [MIERCOLES]: false,
      [JUEVES]: false,
      [VIERNES]: false,
      [SABADO]: true,
    });
  });

  it('D-42: con una cita activa ese dia, el dia completo responde HORARIO_OCUPADO con la cita y la cita no cambia', async () => {
    await permisoHorario(CARLOS, true);
    const ocupada = await cita(local(MIERCOLES, '18:30'));

    esperarOcupado(await bloquear(diaCompleto(MIERCOLES, JUEVES)), [ocupada]);
    expect(await bloqueosEnBase()).toHaveLength(0);
    expect((await baseDatos.cita.findUniqueOrThrow({ where: { id: ocupada.id } })).estado).toBe(
      'CONFIRMADA',
    );
  });

  it('zona horaria: una cita 23:30 locales del miercoles (04:30 UTC del jueves) choca con el dia completo del miercoles; una a las 00:00 del jueves no', async () => {
    await permisoHorario(CARLOS, true);
    const tarde = await cita(local(MIERCOLES, '23:30'));
    await cita(local(JUEVES, '00:00'));

    esperarOcupado(await bloquear(diaCompleto(MIERCOLES, JUEVES)), [tarde]);
    await baseDatos.cita.update({ where: { id: tarde.id }, data: { estado: 'CANCELADA' } });
    await crear(diaCompleto(MIERCOLES, JUEVES));
  });

  it('el propietario bloquea un dia completo de Carlos sin que Carlos tenga el permiso', async () => {
    await permisoHorario(CARLOS, false);

    const creado = await crear(diaCompleto(MIERCOLES, JUEVES, { barberoId: CARLOS }), PROPIETARIO);

    expect(creado.barberoId).toBe(CARLOS);
  });

  it('zona horaria: el dia completo y el cruce de fecha usan Barberia.zonaHoraria (Europe/Madrid)', async () => {
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { zonaHoraria: 'Europe/Madrid' },
    });
    await permisoHorario(CARLOS, false);

    // Medianoche de Madrid a medianoche de Madrid: dia completo, sin permiso.
    esperarError(
      await bloquear({
        iniciaEn: iso(JUEVES, '00:00', MADRID),
        terminaEn: iso(VIERNES, '00:00', MADRID),
      }),
      403,
      'ACCESO_DENEGADO',
    );
    // Medianoche de Guayaquil a medianoche siguiente son las 06:00 de jueves a 06:00 de viernes en
    // Madrid: toca dos fechas locales en Madrid → 403 (D-113).
    esperarError(await bloquear(diaCompleto(JUEVES, VIERNES)), 403, 'ACCESO_DENEGADO');
    // Jueves 00:00 a 18:00 en Guayaquil son las 06:00 a 24:00 del jueves en Madrid: una sola fecha.
    await crear({
      iniciaEn: iso(JUEVES, '00:00'),
      terminaEn: iso(JUEVES, '18:00'),
    });
  });
});

describe('ADM-07, RN-26: cierre de toda la barberia (barberoId omitido por el propietario)', () => {
  it('el propietario sin barberoId crea un cierre con barberoId null y quita el horario de todos', async () => {
    const creado = await crear(rango({ motivo: 'Inventario' }), PROPIETARIO);

    expect(creado).toEqual({
      id: expect.any(String),
      barberoId: null,
      iniciaEn: '2026-12-02T19:00:00.000Z',
      terminaEn: '2026-12-02T20:00:00.000Z',
      motivo: 'Inventario',
      estado: 'APROBADO',
    });
    expect((await bloqueosEnBase())[0]).toMatchObject({
      barberiaId: CENTRO,
      perfilBarberoId: null,
    });
    expect(await horariosDeCarlos()).not.toContain(iso(MIERCOLES, '14:00'));
  });

  it('solo el propietario lo crea: el barbero que omite barberoId bloquea solo su agenda', async () => {
    const creado = await crear(rango(), USUARIO_CARLOS);

    expect(creado.barberoId).toBe(CARLOS);
    expect((await bloqueosEnBase())[0]).toMatchObject({ perfilBarberoId: CARLOS });
  });

  it('D-42: un cierre sobre citas de cualquier barbero de la barberia responde HORARIO_OCUPADO con todas', async () => {
    const deCarlos = await cita(local(MIERCOLES, '14:00'));
    const deLuis = await cita(local(MIERCOLES, '14:30'), { perfilBarberoId: LUIS });
    await citaEnNorte(local(MIERCOLES, '14:00'));

    esperarOcupado(await bloquear(rango(), PROPIETARIO), [deCarlos, deLuis]);
    expect(await bloqueosEnBase()).toHaveLength(0);
  });

  it('un cierre de dia completo del propietario no necesita permiso', async () => {
    const creado = await crear(diaCompleto(MIERCOLES, JUEVES), PROPIETARIO);

    expect(creado.barberoId).toBeNull();
    expect(await diasDeCarlos(MIERCOLES, MIERCOLES)).toEqual({ [MIERCOLES]: false });
  });

  it('las citas de otra barberia no chocan con el cierre de Centro', async () => {
    await citaEnNorte(local(MIERCOLES, '14:00'));

    await crear(rango(), PROPIETARIO);
  });
});

describe('RN-10, HORARIO_PASADO: validacion del cuerpo de POST bloqueos', () => {
  it.each<[string, () => Cuerpo]>([
    ['un campo extra', () => rango({ estado: 'ACTIVO' })],
    ['sin iniciaEn', () => ({ terminaEn: iso(MIERCOLES, '15:00') })],
    ['sin terminaEn', () => ({ iniciaEn: iso(MIERCOLES, '14:00') })],
    ['iniciaEn que no es fecha', () => rango({ iniciaEn: 'manana' })],
    [
      'RN-10: iniciaEn 14:10 fuera del bloque de 15',
      () => rango({ iniciaEn: iso(MIERCOLES, '14:10') }),
    ],
    [
      'RN-10: terminaEn 15:05 fuera del bloque de 15',
      () => rango({ terminaEn: iso(MIERCOLES, '15:05') }),
    ],
    ['RN-10: iniciaEn con segundos', () => rango({ iniciaEn: '2026-12-02T19:00:30.000Z' })],
    ['terminaEn igual a iniciaEn', () => rango({ terminaEn: iso(MIERCOLES, '14:00') })],
    ['terminaEn anterior a iniciaEn', () => rango({ terminaEn: iso(MIERCOLES, '13:00') })],
    ['motivo de 201 caracteres', () => rango({ motivo: 'a'.repeat(201) })],
    ['motivo que no es texto', () => rango({ motivo: 123 })],
    ['barberoId que no es UUID', () => rango({ barberoId: 'carlos' })],
  ])('%s responde 422 DATOS_INVALIDOS con detalles', async (_caso, datos) => {
    // Control: la ruta existe y crea un bloqueo valido en otro rango.
    await crear(rango({ iniciaEn: iso(JUEVES, '10:00'), terminaEn: iso(JUEVES, '11:00') }));

    esperarInvalido(await bloquear(datos()));
    expect(await bloqueosEnBase()).toHaveLength(1);
  });

  it('motivo de 200 caracteres exactos se permite', async () => {
    const creado = await crear(rango({ motivo: 'a'.repeat(200) }));

    expect(creado.motivo).toHaveLength(200);
  });

  it('HORARIO_PASADO: un bloqueo que empieza antes de ahora responde 422 HORARIO_PASADO', async () => {
    await crear(); // control

    esperarError(
      await bloquear({ iniciaEn: iso(HOY, '07:00'), terminaEn: iso(HOY, '07:45') }),
      422,
      'HORARIO_PASADO',
    );
    esperarError(
      await bloquear({ iniciaEn: iso(HOY, '07:45'), terminaEn: iso(HOY, '09:00') }),
      422,
      'HORARIO_PASADO',
    );
    expect(await bloqueosEnBase()).toHaveLength(1);
  });

  it('HORARIO_PASADO: el dia completo de hoy ya empezo (medianoche < 08:00) y responde HORARIO_PASADO', async () => {
    await permisoHorario(CARLOS, true);
    await crear(); // control

    esperarError(await bloquear(diaCompleto(HOY, MIERCOLES)), 422, 'HORARIO_PASADO');
  });

  it('un bloqueo de hoy que empieza despues de ahora (08:15) se permite', async () => {
    await crear({ iniciaEn: iso(HOY, '08:15'), terminaEn: iso(HOY, '09:00') });
  });
});

describe('D-41, D-18, SEG-05, PO-06: aislamiento de POST bloqueos', () => {
  it('D-41: el barbero con el barberoId de un companero recibe 404 NO_ENCONTRADO y no se crea', async () => {
    await crear(); // control

    esperarNoEncontrado(await bloquear(rango({ barberoId: LUIS })));
    expect(await bloqueosEnBase()).toHaveLength(1);
  });

  it('otra barberia: el barbero o el propietario con un barberoId de Norte o inexistente reciben 404', async () => {
    await crear(); // control

    esperarNoEncontrado(await bloquear(rango({ barberoId: ANDRES })));
    esperarNoEncontrado(await bloquear(rango({ barberoId: ANDRES }), PROPIETARIO));
    esperarNoEncontrado(await bloquear(rango({ barberoId: idPrueba(999_999) }), PROPIETARIO));
    expect(await bloqueosEnBase()).toHaveLength(1);
  });

  it('SEG-05, PO-06: el propietario y el barbero de Centro bloquean en Norte: 404 igual que una barberia inexistente', async () => {
    await crear(rango(), PROPIETARIA_NORTE, NORTE); // control: la duena de Norte si puede

    const ajena = await bloquear(rango(), PROPIETARIO, NORTE);
    const inexistente = await bloquear(rango(), PROPIETARIO, idPrueba(999_999));

    esperarNoEncontrado(ajena);
    esperarNoEncontrado(inexistente);
    expect(ajena.body).toEqual(inexistente.body);
    esperarNoEncontrado(await bloquear(rango(), USUARIO_CARLOS, NORTE));
    esperarNoEncontrado(await bloquear(rango({ barberoId: ANDRES }), PROPIETARIO, NORTE));
    expect(await bloqueosEnBase()).toHaveLength(1);
  });

  it('SEG-05: el barbero de Norte bloquea en Centro: 404 NO_ENCONTRADO', async () => {
    await crear(); // control

    esperarNoEncontrado(await bloquear(rango(), USUARIO_ANDRES));
  });

  it('D-18: un cliente sin membresia recibe 404 NO_ENCONTRADO', async () => {
    await crear(); // control

    esperarNoEncontrado(await bloquear(rango(), CLIENTE));
  });

  it('D-18: un barbero con membresia INACTIVO recibe 404 NO_ENCONTRADO', async () => {
    await crear(); // control
    await baseDatos.membresia.updateMany({
      where: { usuarioId: USUARIO_CARLOS, barberiaId: CENTRO },
      data: { estado: 'INACTIVO' },
    });

    esperarNoEncontrado(
      await bloquear(rango({ iniciaEn: iso(JUEVES, '10:00'), terminaEn: iso(JUEVES, '11:00') })),
    );
  });

  it('sin token responde 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await request(app)
      .post(`${RUTA}/${CENTRO}/bloqueos`)
      .set('X-Forwarded-For', ip)
      .send(rango());

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
  });
});

describe('AGE-08: GET /api/v1/barberias/:id/bloqueos', () => {
  // Carlos 14:00 y jueves 10:00; Luis 15:00; cierre de Centro jueves 09:00; Norte 14:00.
  async function sembrar() {
    const carlosMiercoles = await bloqueoEnBase(
      CARLOS,
      local(MIERCOLES, '14:00'),
      local(MIERCOLES, '15:00'),
      CENTRO,
      'Tramite',
    );
    const carlosJueves = await bloqueoEnBase(
      CARLOS,
      local(JUEVES, '10:00'),
      local(JUEVES, '11:00'),
    );
    const luis = await bloqueoEnBase(LUIS, local(MIERCOLES, '15:00'), local(MIERCOLES, '16:00'));
    const cierre = await bloqueoEnBase(null, local(JUEVES, '09:00'), local(JUEVES, '10:00'));
    const norte = await bloqueoEnBase(
      ANDRES,
      local(MIERCOLES, '14:00'),
      local(MIERCOLES, '15:00'),
      NORTE,
    );
    return { carlosMiercoles, carlosJueves, luis, cierre, norte };
  }

  it('el barbero ve los suyos y los de toda la barberia por iniciaEn, con { datos, meta }; no los de un companero ni de otra barberia', async () => {
    const s = await sembrar();

    const respuesta = await pedirLista({ pagina: 1, limite: 10 });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body).sort()).toEqual(['datos', 'meta']);
    expect(respuesta.body.datos).toEqual([
      {
        id: s.carlosMiercoles,
        barberoId: CARLOS,
        iniciaEn: '2026-12-02T19:00:00.000Z',
        terminaEn: '2026-12-02T20:00:00.000Z',
        motivo: 'Tramite',
        estado: 'APROBADO',
      },
      {
        id: s.cierre,
        barberoId: null,
        iniciaEn: '2026-12-03T14:00:00.000Z',
        terminaEn: '2026-12-03T15:00:00.000Z',
        motivo: null,
        estado: 'APROBADO',
      },
      {
        id: s.carlosJueves,
        barberoId: CARLOS,
        iniciaEn: '2026-12-03T15:00:00.000Z',
        terminaEn: '2026-12-03T16:00:00.000Z',
        motivo: null,
        estado: 'APROBADO',
      },
    ]);
    expect(respuesta.body.meta).toEqual({ pagina: 1, limite: 10, total: 3 });
  });

  it('el propietario ve todos los de su barberia por iniciaEn y ninguno de Norte', async () => {
    const s = await sembrar();

    const { datos, meta } = await listar({ pagina: 1, limite: 10 }, PROPIETARIO);

    expect(datos.map((b) => b.id)).toEqual([s.carlosMiercoles, s.luis, s.cierre, s.carlosJueves]);
    expect(meta).toEqual({ pagina: 1, limite: 10, total: 4 });
  });

  it('el propietario con barberoId de Luis ve los de Luis y no los de Carlos', async () => {
    const s = await sembrar();

    const ids = await idsListados({ barberoId: LUIS }, PROPIETARIO);

    expect(ids).toContain(s.luis);
    expect(ids).not.toContain(s.carlosMiercoles);
    expect(ids).not.toContain(s.carlosJueves);
    expect(ids).not.toContain(s.norte);
  });

  it('la duena de Norte ve solo los de Norte', async () => {
    const s = await sembrar();

    expect(await idsListados({}, PROPIETARIA_NORTE, NORTE)).toEqual([s.norte]);
  });

  it('pagina y limite cortan la lista y meta trae pagina, limite y total', async () => {
    const s = await sembrar();

    const segunda = await listar({ pagina: 2, limite: 2 }, PROPIETARIO);

    expect(segunda.datos.map((b) => b.id)).toEqual([s.cierre, s.carlosJueves]);
    expect(segunda.meta).toEqual({ pagina: 2, limite: 2, total: 4 });
  });

  it('limite 50 es el maximo permitido', async () => {
    await sembrar();

    expect((await listar({ limite: 50 }, PROPIETARIO)).meta).toEqual({
      pagina: 1,
      limite: 50,
      total: 4,
    });
  });

  it.each<[string, Consulta]>([
    ['limite mayor que 50', { limite: 51 }],
    ['limite 0', { limite: 0 }],
    ['pagina 0', { pagina: 0 }],
    ['limite no numerico', { limite: 'diez' }],
    ['barberoId que no es UUID', { barberoId: 'carlos' }],
  ])('%s responde 422 DATOS_INVALIDOS con detalles', async (_caso, consulta) => {
    await listar({}, PROPIETARIO); // control

    esperarInvalido(await pedirLista(consulta, PROPIETARIO));
  });

  it('D-41: el barbero con el barberoId de un companero recibe 404 NO_ENCONTRADO', async () => {
    await sembrar();
    await listar({ barberoId: CARLOS }); // control: el suyo responde

    esperarNoEncontrado(await pedirLista({ barberoId: LUIS }));
  });

  it('otra barberia: un barberoId de Norte o inexistente da 404 al barbero y al propietario', async () => {
    await listar({}, PROPIETARIO); // control

    esperarNoEncontrado(await pedirLista({ barberoId: ANDRES }));
    esperarNoEncontrado(await pedirLista({ barberoId: ANDRES }, PROPIETARIO));
    esperarNoEncontrado(await pedirLista({ barberoId: idPrueba(999_999) }, PROPIETARIO));
  });

  it('SEG-05, PO-06: el propietario y los barberos de Centro piden los de Norte: 404 igual que una barberia inexistente', async () => {
    await sembrar();
    await listar({}, PROPIETARIA_NORTE, NORTE); // control

    const ajena = await pedirLista({}, PROPIETARIO, NORTE);
    const inexistente = await pedirLista({}, PROPIETARIO, idPrueba(999_999));

    esperarNoEncontrado(ajena);
    esperarNoEncontrado(inexistente);
    expect(ajena.body).toEqual(inexistente.body);
    esperarNoEncontrado(await pedirLista({}, USUARIO_CARLOS, NORTE));
    esperarNoEncontrado(await pedirLista({}, USUARIO_ANDRES, CENTRO));
  });

  it('D-18: un cliente sin membresia recibe 404 NO_ENCONTRADO', async () => {
    await listar({}, PROPIETARIO); // control

    esperarNoEncontrado(await pedirLista({}, CLIENTE));
  });

  it('sin token responde 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await request(app)
      .get(`${RUTA}/${CENTRO}/bloqueos`)
      .set('X-Forwarded-For', ip);

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
  });
});

describe('AGE-08, D-41: DELETE /api/v1/barberias/:id/bloqueos/:bloqueoId', () => {
  it('AGE-08: el barbero borra su bloqueo: 204 sin cuerpo, la fila desaparece y la disponibilidad vuelve', async () => {
    const creado = await crear();
    expect(await horariosDeCarlos()).not.toContain(iso(MIERCOLES, '14:15'));

    await quitarConExito(creado.id);

    expect(await bloqueosEnBase()).toHaveLength(0);
    expect(await horariosDeCarlos()).toEqual(
      expect.arrayContaining(bloques(MIERCOLES, '14:00', '14:45')),
    );
  });

  it('AGE-09: borrar un dia completo devuelve el dia a disponibilidad/dias', async () => {
    await permisoHorario(CARLOS, true);
    const creado = await crear(diaCompleto(MIERCOLES, JUEVES));
    expect(await diasDeCarlos(MIERCOLES, MIERCOLES)).toEqual({ [MIERCOLES]: false });

    await quitarConExito(creado.id);

    expect(await diasDeCarlos(MIERCOLES, MIERCOLES)).toEqual({ [MIERCOLES]: true });
  });

  it('auditoria: crea un registro BLOQUEO_ELIMINADO con el actor y la barberia', async () => {
    const creado = await crear();

    await quitarConExito(creado.id);

    const registros = await auditoriasDe(creado.id);
    expect(registros.map((r) => r.accion)).toEqual(['BLOQUEO_CREADO', 'BLOQUEO_ELIMINADO']);
    expect(registros[1]).toMatchObject({
      barberiaId: CENTRO,
      actorId: USUARIO_CARLOS,
      tipoEntidad: 'Bloqueo',
      entidadId: creado.id,
    });
  });

  it('D-41: el bloqueo de un companero responde 404 NO_ENCONTRADO y no se borra', async () => {
    const propio = await bloqueoEnBase(CARLOS, local(JUEVES, '10:00'), local(JUEVES, '11:00'));
    const deLuis = await bloqueoEnBase(LUIS, local(MIERCOLES, '14:00'), local(MIERCOLES, '15:00'));

    esperarNoEncontrado(await quitar(deLuis));
    expect(await baseDatos.bloqueo.count({ where: { id: deLuis } })).toBe(1);
    await quitarConExito(propio); // control
  });

  it('un bloqueo inexistente responde 404 NO_ENCONTRADO', async () => {
    const propio = await bloqueoEnBase(CARLOS, local(JUEVES, '10:00'), local(JUEVES, '11:00'));
    await quitarConExito(propio); // control

    esperarNoEncontrado(await quitar(propio));
    esperarNoEncontrado(await quitar(idPrueba(999_999), PROPIETARIO));
  });

  it('el propietario borra el de cualquier barbero y el cierre de toda la barberia', async () => {
    const deCarlos = await bloqueoEnBase(
      CARLOS,
      local(MIERCOLES, '14:00'),
      local(MIERCOLES, '15:00'),
    );
    const deLuis = await bloqueoEnBase(LUIS, local(MIERCOLES, '14:00'), local(MIERCOLES, '15:00'));
    const cierre = await bloqueoEnBase(null, local(JUEVES, '09:00'), local(JUEVES, '10:00'));

    for (const id of [deCarlos, deLuis, cierre]) await quitarConExito(id, PROPIETARIO);

    expect(await bloqueosEnBase()).toHaveLength(0);
    expect((await auditoriasDe(deLuis))[0]).toMatchObject({
      accion: 'BLOQUEO_ELIMINADO',
      actorId: PROPIETARIO,
    });
  });

  it('SEG-05, PO-06: un bloqueo de Norte no se borra desde Centro ni con la ruta de Norte: 404 y la fila sigue', async () => {
    const deNorte = await bloqueoEnBase(
      ANDRES,
      local(MIERCOLES, '14:00'),
      local(MIERCOLES, '15:00'),
      NORTE,
    );
    const propio = await bloqueoEnBase(CARLOS, local(JUEVES, '10:00'), local(JUEVES, '11:00'));

    esperarNoEncontrado(await quitar(deNorte, PROPIETARIO, CENTRO));
    esperarNoEncontrado(await quitar(deNorte, PROPIETARIO, NORTE));
    esperarNoEncontrado(await quitar(deNorte, USUARIO_CARLOS, NORTE));
    esperarNoEncontrado(await quitar(propio, USUARIO_ANDRES, CENTRO));
    esperarNoEncontrado(await quitar(propio, PROPIETARIA_NORTE, NORTE));
    expect(await baseDatos.bloqueo.count()).toBe(2);
    expect(await baseDatos.registroAuditoria.count()).toBe(0);
    await quitarConExito(deNorte, PROPIETARIA_NORTE, NORTE); // control: la duena de Norte usa su ruta
  });

  it('D-18: un cliente sin membresia recibe 404 NO_ENCONTRADO', async () => {
    const propio = await bloqueoEnBase(CARLOS, local(JUEVES, '10:00'), local(JUEVES, '11:00'));

    esperarNoEncontrado(await quitar(propio, CLIENTE));
    await quitarConExito(propio); // control
  });

  it('sin token responde 401 AUTENTICACION_REQUERIDA', async () => {
    const propio = await bloqueoEnBase(CARLOS, local(JUEVES, '10:00'), local(JUEVES, '11:00'));

    const respuesta = await request(app)
      .delete(`${RUTA}/${CENTRO}/bloqueos/${propio}`)
      .set('X-Forwarded-For', ip);

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
    expect(await baseDatos.bloqueo.count()).toBe(1);
  });
});

describe('RN-AGE-C, D-113, T10.142: bloqueos repetidos o cubiertos (BLOQUEO_REPETIDO)', () => {
  it('rango identico responde 409 BLOQUEO_REPETIDO y no crea fila ni auditoria nueva', async () => {
    await crear(rango({ iniciaEn: iso(MIERCOLES, '15:00'), terminaEn: iso(MIERCOLES, '16:00') }));

    const respuesta = await bloquear(
      rango({ iniciaEn: iso(MIERCOLES, '15:00'), terminaEn: iso(MIERCOLES, '16:00') }),
    );

    esperarError(respuesta, 409, 'BLOQUEO_REPETIDO');
    expect(await bloqueosEnBase()).toHaveLength(1);
    expect(await baseDatos.registroAuditoria.count()).toBe(1);
  });

  it('rango contenido dentro de un bloqueo existente responde 409 BLOQUEO_REPETIDO', async () => {
    await crear(rango({ iniciaEn: iso(MIERCOLES, '14:00'), terminaEn: iso(MIERCOLES, '17:00') }));

    const respuesta = await bloquear(
      rango({ iniciaEn: iso(MIERCOLES, '15:00'), terminaEn: iso(MIERCOLES, '16:00') }),
    );

    esperarError(respuesta, 409, 'BLOQUEO_REPETIDO');
    expect(await bloqueosEnBase()).toHaveLength(1);
  });

  it('union de dos bloqueos (incluyendo PENDIENTE) que cubren el rango responde 409 BLOQUEO_REPETIDO', async () => {
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      iniciaEn: local(MIERCOLES, '14:00'),
      terminaEn: local(MIERCOLES, '15:00'),
      estado: 'APROBADO',
    });
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      iniciaEn: local(MIERCOLES, '15:00'),
      terminaEn: local(MIERCOLES, '16:00'),
      estado: 'PENDIENTE',
    });

    const respuesta = await bloquear(
      rango({ iniciaEn: iso(MIERCOLES, '14:30'), terminaEn: iso(MIERCOLES, '15:30') }),
    );

    esperarError(respuesta, 409, 'BLOQUEO_REPETIDO');
    expect(await bloqueosEnBase()).toHaveLength(2);
  });

  it('solape parcial (15:00-17:00 sobre 15:00-16:00) se permite: 201', async () => {
    await crear(rango({ iniciaEn: iso(MIERCOLES, '15:00'), terminaEn: iso(MIERCOLES, '16:00') }));

    await crear(rango({ iniciaEn: iso(MIERCOLES, '15:00'), terminaEn: iso(MIERCOLES, '17:00') }));

    expect(await bloqueosEnBase()).toHaveLength(2);
  });

  it('cierre general sobre un bloqueo personal del mismo rango se permite (201), pero otro cierre general igual da 409', async () => {
    await crear(rango({ iniciaEn: iso(MIERCOLES, '15:00'), terminaEn: iso(MIERCOLES, '16:00') }));

    // Propietario sin barberoId = cierre de toda la barberia: solo cuenta otros cierres generales.
    await crear(
      rango({ iniciaEn: iso(MIERCOLES, '15:00'), terminaEn: iso(MIERCOLES, '16:00') }),
      PROPIETARIO,
    );
    expect(await bloqueosEnBase()).toHaveLength(2);

    const cierreRepetido = await bloquear(
      rango({ iniciaEn: iso(MIERCOLES, '15:00'), terminaEn: iso(MIERCOLES, '16:00') }),
      PROPIETARIO,
    );
    esperarError(cierreRepetido, 409, 'BLOQUEO_REPETIDO');
    expect(await bloqueosEnBase()).toHaveLength(2);
  });

  it('bloqueo personal dentro de un cierre de toda la barberia responde 409 BLOQUEO_REPETIDO', async () => {
    await crear(
      rango({ iniciaEn: iso(MIERCOLES, '14:00'), terminaEn: iso(MIERCOLES, '17:00') }),
      PROPIETARIO,
    );

    const respuesta = await bloquear(
      rango({ iniciaEn: iso(MIERCOLES, '15:00'), terminaEn: iso(MIERCOLES, '16:00') }),
    );

    esperarError(respuesta, 409, 'BLOQUEO_REPETIDO');
    expect(await bloqueosEnBase()).toHaveLength(1);
  });

  it('orden de validaciones: permiso (403), HORARIO_PASADO (422) y HORARIO_OCUPADO (409) van antes que BLOQUEO_REPETIDO', async () => {
    // 1. Permiso antes que BLOQUEO_REPETIDO: cierre general de miercoles ya existe, barbero sin
    // permiso intenta dia completo del miercoles -> 403 ACCESO_DENEGADO.
    await crear(diaCompleto(MIERCOLES, JUEVES), PROPIETARIO);
    esperarError(await bloquear(diaCompleto(MIERCOLES, JUEVES)), 403, 'ACCESO_DENEGADO');

    // 2. HORARIO_PASADO antes que BLOQUEO_REPETIDO: rango en el pasado cubierto por un bloqueo.
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      iniciaEn: local(HOY, '07:00'),
      terminaEn: local(HOY, '08:00'),
    });
    esperarError(
      await bloquear(rango({ iniciaEn: iso(HOY, '07:00'), terminaEn: iso(HOY, '08:00') })),
      422,
      'HORARIO_PASADO',
    );

    // 3. HORARIO_OCUPADO antes que BLOQUEO_REPETIDO: bloqueo y cita coexistentes (p. ej. datos previos).
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      iniciaEn: local(JUEVES, '14:00'),
      terminaEn: local(JUEVES, '15:00'),
    });
    const ocupada = await cita(local(JUEVES, '14:30'));
    esperarOcupado(
      await bloquear(rango({ iniciaEn: iso(JUEVES, '14:00'), terminaEn: iso(JUEVES, '15:00') })),
      [ocupada],
    );
  });
});
