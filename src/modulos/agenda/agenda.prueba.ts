// Agenda del personal, GET /api/v1/barberias/:id/agenda (T4.2, AGE-01, AGE-02, AGE-03, AGE-11,
// HU-AGE-01, RN-18, RN-20, D-18, D-41, SEG-05, PO-06, PO-07).
// Especificacion: docs/especificaciones/agenda.md (Modelo, Contrato GET agenda, Criterios HU-AGE-01,
// AGE-02, RN-18, AGE-11, Pruebas: zona horaria y otra barberia).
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
const BARBA = IDS_PRUEBA.servicioBarba; // Centro, 30 min
const CORTE_NORTE = IDS_PRUEBA.servicioOtra; // Norte, 30 min
const CLIENTE = IDS_PRUEBA.cliente;
const PROPIETARIO = IDS_PRUEBA.propietario; // Centro
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra;
// Companero de Carlos en Centro (D-41: su agenda no es visible para Carlos).
const USUARIO_LUIS = idPrueba(106);
const LUIS = idPrueba(303);

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const HOY = '2026-12-01';
const LUNES = '2026-11-30';
const DOMINGO = '2026-12-06';
const GUAYAQUIL = '-05:00';
const MADRID = '+01:00'; // Europe/Madrid en diciembre
const MINUTO = 60_000;
const HORA = 60 * MINUTO;

function local(fecha: string, hora: string, desfase: string = GUAYAQUIL): Date {
  return new Date(`${fecha}T${hora}:00${desfase}`);
}
function iso(fecha: string, hora: string, desfase: string = GUAYAQUIL): string {
  return local(fecha, hora, desfase).toISOString();
}
const hueco = (fecha: string, desde: string, hasta: string) => ({
  iniciaEn: iso(fecha, desde),
  terminaEn: iso(fecha, hasta),
});
// Antes de abrir: ningun hueco del dia queda en el pasado.
const AHORA = local(HOY, '08:00');

// Cada prueba sale de una IP distinta para no llegar al limite global de solicitudes de app.ts.
let numeroPrueba = 0;
let ip = '10.4.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

interface CitaAgenda {
  id: string;
  estado: EstadoCita;
  iniciaEn: string;
  terminaEn: string;
  pendienteDeCierre: boolean;
  cliente: { nombre: string | null; telefono: string | null };
  servicio: { id: string; nombre: string };
  barbero: { id: string; nombreVisible: string };
}
interface BloqueoAgenda {
  id: string;
  barberoId: string | null;
  iniciaEn: string;
  terminaEn: string;
  motivo: string | null;
}
interface DiaAgenda {
  fecha: string;
  totalCitas: number;
  completadas: number | null;
  ingresos: string | null;
  citas: CitaAgenda[];
  bloqueos: BloqueoAgenda[];
  huecos: Array<{ iniciaEn: string; terminaEn: string }> | null;
  jornada: { inicio: string; fin: string } | null;
}
interface Agenda {
  desde: string;
  hasta: string;
  completadas: number | null;
  ingresos: string | null;
  dias: DiaAgenda[];
}

type Consulta = Record<string, string>;

function pedirAgenda(
  consulta: Consulta,
  usuarioId: string = USUARIO_CARLOS,
  barberiaId: string = CENTRO,
) {
  return request(app)
    .get(`${RUTA}/${barberiaId}/agenda`)
    .query(consulta)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}
// Exige 200 primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function agenda(
  consulta: Consulta,
  usuarioId: string = USUARIO_CARLOS,
  barberiaId: string = CENTRO,
): Promise<Agenda> {
  const respuesta = await pedirAgenda(consulta, usuarioId, barberiaId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Agenda;
}
async function dia(
  fecha: string,
  usuarioId: string = USUARIO_CARLOS,
  extra: Consulta = {},
  barberiaId: string = CENTRO,
): Promise<DiaAgenda> {
  const datos = await agenda({ fecha, ...extra }, usuarioId, barberiaId);
  expect(datos.dias).toHaveLength(1);
  return datos.dias[0]!;
}
const idsDe = (d: DiaAgenda) => d.citas.map((c) => c.id);
const idsBloqueos = (d: DiaAgenda) => d.bloqueos.map((b) => b.id).sort();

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

interface OpcionesCita {
  perfilBarberoId?: string;
  servicioId?: string;
  clienteId?: string | null;
  nombreCliente?: string;
  telefonoCliente?: string;
  estado?: EstadoCita;
  anticipoVenceEn?: Date;
}

// Por defecto: cita del cliente en Centro con Carlos, Corte clasico, CONFIRMADA.
async function cita(iniciaEn: Date, opciones: OpcionesCita = {}) {
  const creada = await crearCitaDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: opciones.perfilBarberoId ?? CARLOS,
    servicioId: opciones.servicioId ?? CORTE,
    clienteId: opciones.clienteId === undefined ? CLIENTE : opciones.clienteId,
    nombreCliente: opciones.nombreCliente,
    telefonoCliente: opciones.telefonoCliente,
    iniciaEn,
    estado: opciones.estado,
    anticipoVenceEn: opciones.anticipoVenceEn,
  });
  return creada.id;
}
async function citaEnNorte(iniciaEn: Date) {
  const creada = await crearCitaDePrueba({
    barberiaId: NORTE,
    perfilBarberoId: ANDRES,
    servicioId: CORTE_NORTE,
    iniciaEn,
  });
  return creada.id;
}
async function bloqueo(
  iniciaEn: Date,
  terminaEn: Date,
  perfilBarberoId: string | null = CARLOS,
  motivo?: string,
  barberiaId: string = CENTRO,
) {
  const creado = await crearBloqueoDePrueba({
    barberiaId,
    perfilBarberoId,
    iniciaEn,
    terminaEn,
    motivo,
  });
  return creado.id;
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.4.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  // Centro (propietario; Carlos) y Norte (propietaria otra; Andres), publicadas, horario general
  // 09:00-19:00 con pausa 13:00-14:00 los 7 dias; mas el cliente.
  await escenarioBase();
  // D-31: sin horario propio el barbero no trabaja; Carlos y Luis reciben el mismo de la barberia.
  await crearUsuarioDePrueba({ id: USUARIO_LUIS, nombre: 'Luis', correo: 'luis@barberly.test' });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_LUIS,
    barberiaId: CENTRO,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE, BARBA],
  });
  for (const perfilBarberoId of [CARLOS, LUIS]) {
    await crearHorarioDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId,
      inicioPausa: '13:00',
      finPausa: '14:00',
    });
  }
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

describe('HU-AGE-01, AGE-01: GET /api/v1/barberias/:id/agenda?fecha (agenda diaria)', () => {
  it('HU-AGE-01: citas 10:00 y 11:30 y bloqueo 13:00-14:00 responden 200 { datos } con citas ordenadas, el bloqueo y los huecos sin citas, bloqueo ni pausa', async () => {
    const once = await cita(local(HOY, '11:30'), { servicioId: BARBA });
    const diez = await cita(local(HOY, '10:00'));
    const almuerzo = await bloqueo(local(HOY, '13:00'), local(HOY, '14:00'), CARLOS, 'Almuerzo');

    const respuesta = await pedirAgenda({ fecha: HOY, barberoId: CARLOS });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    expect(respuesta.body.datos).toEqual({
      desde: HOY,
      hasta: HOY,
      completadas: 0,
      ingresos: '0.00',
      dias: [
        {
          fecha: HOY,
          totalCitas: 2,
          completadas: 0,
          ingresos: '0.00',
          citas: [
            {
              id: diez,
              estado: 'CONFIRMADA',
              iniciaEn: '2026-12-01T15:00:00.000Z',
              terminaEn: '2026-12-01T15:30:00.000Z',
              pendienteDeCierre: false,
              cliente: { clave: `u:${CLIENTE}`, nombre: 'Cliente', telefono: '0991234567' },
              marcaCliente: 'PRIMERA_VISITA',
              servicio: { id: CORTE, nombre: 'Corte clasico' },
              barbero: { id: CARLOS, nombreVisible: 'Carlos' },
            },
            {
              id: once,
              estado: 'CONFIRMADA',
              iniciaEn: '2026-12-01T16:30:00.000Z',
              terminaEn: '2026-12-01T17:00:00.000Z',
              pendienteDeCierre: false,
              cliente: { clave: `u:${CLIENTE}`, nombre: 'Cliente', telefono: '0991234567' },
              marcaCliente: 'PRIMERA_VISITA',
              servicio: { id: BARBA, nombre: 'Barba' },
              barbero: { id: CARLOS, nombreVisible: 'Carlos' },
            },
          ],
          bloqueos: [
            {
              id: almuerzo,
              barberoId: CARLOS,
              iniciaEn: '2026-12-01T18:00:00.000Z',
              terminaEn: '2026-12-01T19:00:00.000Z',
              motivo: 'Almuerzo',
              estado: 'APROBADO',
            },
          ],
          huecos: [
            hueco(HOY, '09:00', '10:00'),
            hueco(HOY, '10:30', '11:30'),
            hueco(HOY, '12:00', '13:00'),
            hueco(HOY, '14:00', '19:00'),
          ],
          jornada: { inicio: '09:00', fin: '19:00' },
        },
      ],
    });
  });

  it('HU-AGE-01: un dia sin citas da citas vacio, totalCitas 0, sin bloqueos y la jornada menos la pausa como huecos', async () => {
    const d = await dia(HOY, USUARIO_CARLOS, { barberoId: CARLOS });

    expect(d).toEqual({
      fecha: HOY,
      totalCitas: 0,
      completadas: 0,
      ingresos: '0.00',
      citas: [],
      bloqueos: [],
      huecos: [hueco(HOY, '09:00', '13:00'), hueco(HOY, '14:00', '19:00')],
      jornada: { inicio: '09:00', fin: '19:00' },
    });
  });

  it('huecos restan el bloqueo propio y el cierre de toda la barberia, pero no una CANCELADA ni el bloqueo de un companero', async () => {
    await cita(local(HOY, '15:00'), { estado: 'CANCELADA' });
    const propio = await bloqueo(local(HOY, '16:00'), local(HOY, '17:00'));
    const cierre = await bloqueo(local(HOY, '18:00'), local(HOY, '19:00'), null, 'Inventario');
    await bloqueo(local(HOY, '10:00'), local(HOY, '11:00'), LUIS);

    const d = await dia(HOY, USUARIO_CARLOS, { barberoId: CARLOS });

    expect(d.huecos).toEqual([
      hueco(HOY, '09:00', '13:00'),
      hueco(HOY, '14:00', '16:00'),
      hueco(HOY, '17:00', '18:00'),
    ]);
    expect(idsBloqueos(d)).toEqual([propio, cierre].sort());
    expect(d.bloqueos.find((b) => b.id === cierre)).toEqual({
      id: cierre,
      barberoId: null,
      iniciaEn: iso(HOY, '18:00'),
      terminaEn: iso(HOY, '19:00'),
      motivo: 'Inventario',
      estado: 'APROBADO',
    });
  });

  it('trae citas en todos los estados por iniciaEn ascendente; totalCitas no cuenta la CANCELADA', async () => {
    const completada = await cita(local(HOY, '15:00'), { estado: 'COMPLETADA' });
    const cancelada = await cita(local(HOY, '09:00'), { estado: 'CANCELADA' });
    const pendiente = await cita(local(HOY, '11:00'), {
      estado: 'PENDIENTE',
      anticipoVenceEn: new Date(AHORA.getTime() + 15 * MINUTO),
    });
    const ausente = await cita(local(HOY, '10:00'), { estado: 'AUSENTE' });

    const d = await dia(HOY);

    expect(idsDe(d)).toEqual([cancelada, ausente, pendiente, completada]);
    expect(d.citas.map((c) => c.estado)).toEqual([
      'CANCELADA',
      'AUSENTE',
      'PENDIENTE',
      'COMPLETADA',
    ]);
    expect(d.totalCitas).toBe(3);
  });

  it('una cita manual (sin cliente registrado) trae cliente con nombreCliente y telefonoCliente', async () => {
    const id = await cita(local(HOY, '10:00'), {
      clienteId: null,
      nombreCliente: 'Pedro Mora',
      telefonoCliente: '0987654321',
    });

    const d = await dia(HOY);

    expect(d.citas).toHaveLength(1);
    expect(d.citas[0]).toMatchObject({
      id,
      cliente: { nombre: 'Pedro Mora', telefono: '0987654321' },
    });
  });

  it('bloqueos que tocan el dia: entra uno que empezo la vispera y termina hoy; no entra el de manana', async () => {
    const desdeAyer = await bloqueo(local(LUNES, '18:00'), local(HOY, '10:00'));
    await bloqueo(local('2026-12-02', '10:00'), local('2026-12-02', '11:00'));

    const d = await dia(HOY);

    expect(idsBloqueos(d)).toEqual([desdeAyer]);
    expect(d.bloqueos[0]).toMatchObject({
      iniciaEn: iso(LUNES, '18:00'),
      terminaEn: iso(HOY, '10:00'),
    });
  });

  it('zona horaria: una cita a las 20:00 locales del martes (01:00 UTC del miercoles) sale en el martes y no en el miercoles', async () => {
    const id = await cita(local(HOY, '20:00'));

    const martes = await dia(HOY);
    expect(idsDe(martes)).toEqual([id]);
    expect(martes.citas[0]!.iniciaEn).toBe('2026-12-02T01:00:00.000Z');

    const miercoles = await dia('2026-12-02');
    expect(miercoles.citas).toEqual([]);
    expect(miercoles.totalCitas).toBe(0);
  });

  it('zona horaria: usa Barberia.zonaHoraria (Europe/Madrid: 00:30 del 2 de diciembre es el 1 en UTC y sale el dia 2)', async () => {
    await baseDatos.barberia.update({
      where: { id: NORTE },
      data: { zonaHoraria: 'Europe/Madrid' },
    });
    const id = await citaEnNorte(local('2026-12-02', '00:30', MADRID));

    const dos = await dia('2026-12-02', PROPIETARIA_NORTE, {}, NORTE);
    expect(idsDe(dos)).toEqual([id]);
    expect(dos.citas[0]!.iniciaEn).toBe('2026-12-01T23:30:00.000Z');

    const uno = await dia(HOY, PROPIETARIA_NORTE, {}, NORTE);
    expect(uno.citas).toEqual([]);
  });
});

describe('AGE-02, AGE-03: GET /api/v1/barberias/:id/agenda?desde&hasta (rango)', () => {
  it('AGE-02: la semana lunes a domingo da 7 dias en orden; el martes con 3 activas y 1 CANCELADA tiene totalCitas 3 y 4 citas', async () => {
    await cita(local(HOY, '09:00'));
    await cita(local(HOY, '10:00'), { estado: 'CANCELADA' });
    await cita(local(HOY, '11:00'), { perfilBarberoId: LUIS });
    await cita(local(HOY, '15:00'), {
      estado: 'PENDIENTE',
      anticipoVenceEn: new Date(AHORA.getTime() + 15 * MINUTO),
    });

    const datos = await agenda({ desde: LUNES, hasta: DOMINGO }, PROPIETARIO);

    expect(datos.desde).toBe(LUNES);
    expect(datos.hasta).toBe(DOMINGO);
    expect(datos.dias.map((d) => d.fecha)).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
    const martes = datos.dias[1]!;
    expect(martes.totalCitas).toBe(3);
    expect(martes.citas).toHaveLength(4);
    for (const d of datos.dias.filter((x) => x.fecha !== HOY)) {
      expect(d.totalCitas).toBe(0);
      expect(d.citas).toEqual([]);
    }
  });

  it('huecos es nulo en cada dia cuando el propietario no consulta un barbero', async () => {
    await cita(local(HOY, '09:00'));

    const datos = await agenda({ desde: LUNES, hasta: DOMINGO }, PROPIETARIO);

    expect(datos.dias).toHaveLength(7);
    for (const d of datos.dias) expect(d.huecos).toBeNull();
  });

  it('con barberoId, cada dia del rango trae sus huecos', async () => {
    await cita(local('2026-12-02', '10:00'));

    const datos = await agenda({ desde: HOY, hasta: '2026-12-02', barberoId: CARLOS });

    expect(datos.dias.map((d) => d.huecos)).toEqual([
      [hueco(HOY, '09:00', '13:00'), hueco(HOY, '14:00', '19:00')],
      [
        hueco('2026-12-02', '09:00', '10:00'),
        hueco('2026-12-02', '10:30', '13:00'),
        hueco('2026-12-02', '14:00', '19:00'),
      ],
    ]);
  });

  it('AGE-02: un rango de 31 dias exactos (inclusivo) se permite', async () => {
    const datos = await agenda({ desde: '2026-11-01', hasta: HOY });

    expect(datos.dias).toHaveLength(31);
    expect(datos.dias[0]!.fecha).toBe('2026-11-01');
    expect(datos.dias[30]!.fecha).toBe(HOY);
  });

  it.each<[string, Consulta]>([
    ['un rango de 32 dias', { desde: '2026-10-31', hasta: HOY }],
    ['fecha junto con desde', { fecha: HOY, desde: LUNES }],
    ['fecha junto con desde y hasta', { fecha: HOY, desde: LUNES, hasta: DOMINGO }],
    ['ni fecha ni rango', {}],
    ['solo desde', { desde: LUNES }],
    ['solo hasta', { hasta: DOMINGO }],
    ['hasta anterior a desde', { desde: DOMINGO, hasta: LUNES }],
    ['fecha con formato distinto de AAAA-MM-DD', { fecha: '01-12-2026' }],
    ['fecha con hora', { fecha: '2026-12-01T10:00:00Z' }],
    ['fecha inexistente', { fecha: '2026-02-30' }],
    ['desde que no es fecha', { desde: 'lunes', hasta: DOMINGO }],
    ['un parametro no permitido', { fecha: HOY, orden: 'asc' }],
  ])('AGE-02: %s responde 422 DATOS_INVALIDOS con detalles', async (_caso, consulta) => {
    // Control: la ruta existe y responde 200 con una fecha valida.
    await agenda({ fecha: HOY });

    esperarInvalido(await pedirAgenda(consulta));
  });
});

describe('AGE-01, §2.4, RN-18: que agenda ve cada rol', () => {
  // Carlos 10:00 y Luis 11:00 hoy; bloqueo de Carlos, de Luis y cierre de toda la barberia.
  let deCarlos: string;
  let deLuis: string;
  let bloqueoCarlos: string;
  let bloqueoLuis: string;
  let cierre: string;
  beforeEach(async () => {
    deLuis = await cita(local(HOY, '11:00'), { perfilBarberoId: LUIS });
    deCarlos = await cita(local(HOY, '10:00'));
    bloqueoCarlos = await bloqueo(local(HOY, '15:00'), local(HOY, '16:00'));
    bloqueoLuis = await bloqueo(local(HOY, '16:00'), local(HOY, '17:00'), LUIS);
    cierre = await bloqueo(local(HOY, '18:00'), local(HOY, '19:00'), null);
  });

  it('el barbero sin barberoId ve solo su agenda: sus citas, sus bloqueos y los de toda la barberia', async () => {
    const d = await dia(HOY, USUARIO_CARLOS);

    expect(idsDe(d)).toEqual([deCarlos]);
    expect(d.totalCitas).toBe(1);
    expect(idsBloqueos(d)).toEqual([bloqueoCarlos, cierre].sort());
  });

  it('el barbero con su propio barberoId ve su agenda con huecos', async () => {
    const d = await dia(HOY, USUARIO_CARLOS, { barberoId: CARLOS });

    expect(idsDe(d)).toEqual([deCarlos]);
    expect(idsBloqueos(d)).toEqual([bloqueoCarlos, cierre].sort());
    expect(d.huecos).toEqual([
      hueco(HOY, '09:00', '10:00'),
      hueco(HOY, '10:30', '13:00'),
      hueco(HOY, '14:00', '15:00'),
      hueco(HOY, '16:00', '18:00'),
    ]);
  });

  it('el propietario sin barberoId ve las citas de todos sus barberos por iniciaEn, todos los bloqueos y huecos nulo', async () => {
    const d = await dia(HOY, PROPIETARIO);

    expect(idsDe(d)).toEqual([deCarlos, deLuis]);
    expect(d.citas.map((c) => c.barbero)).toEqual([
      { id: CARLOS, nombreVisible: 'Carlos' },
      { id: LUIS, nombreVisible: 'Luis' },
    ]);
    expect(d.totalCitas).toBe(2);
    expect(idsBloqueos(d)).toEqual([bloqueoCarlos, bloqueoLuis, cierre].sort());
    expect(d.huecos).toBeNull();
  });

  it('el propietario con barberoId de Luis ve solo la agenda de Luis con sus huecos', async () => {
    const d = await dia(HOY, PROPIETARIO, { barberoId: LUIS });

    expect(idsDe(d)).toEqual([deLuis]);
    expect(idsBloqueos(d)).toEqual([bloqueoLuis, cierre].sort());
    expect(d.huecos).toEqual([
      hueco(HOY, '09:00', '11:00'),
      hueco(HOY, '11:30', '13:00'),
      hueco(HOY, '14:00', '16:00'),
      hueco(HOY, '17:00', '18:00'),
    ]);
  });

  it('SEG-05: las citas y bloqueos de otra barberia nunca aparecen', async () => {
    await citaEnNorte(local(HOY, '12:00'));
    await bloqueo(local(HOY, '12:00'), local(HOY, '12:30'), null, undefined, NORTE);

    const d = await dia(HOY, PROPIETARIO);

    expect(idsDe(d)).toEqual([deCarlos, deLuis]);
    expect(idsBloqueos(d)).toEqual([bloqueoCarlos, bloqueoLuis, cierre].sort());
  });
});

describe('AGE-11, RN-20: pendienteDeCierre en la agenda', () => {
  // La app pide los ultimos 31 dias y filtra pendienteDeCierre.
  const ULTIMOS_31 = { desde: '2026-11-01', hasta: HOY };
  // Termina el 2026-11-29 a las 10:30 locales.
  const INICIO = local('2026-11-29', '10:00');
  const FIN = new Date(INICIO.getTime() + 30 * MINUTO);

  async function pendienteDe(id: string): Promise<boolean> {
    const datos = await agenda(ULTIMOS_31);
    const encontrada = datos.dias.flatMap((d) => d.citas).find((c) => c.id === id);
    expect(encontrada).toBeDefined();
    return encontrada!.pendienteDeCierre;
  }

  it('RN-20: una CONFIRMADA que termino hace 24 h y 1 min es pendienteDeCierre verdadero y el estado sigue CONFIRMADA', async () => {
    const id = await cita(INICIO);
    fijarAhora(new Date(FIN.getTime() + 24 * HORA + MINUTO));

    expect(await pendienteDe(id)).toBe(true);
    const fila = await baseDatos.cita.findUniqueOrThrow({ where: { id } });
    expect(fila.estado).toBe('CONFIRMADA');
  });

  it('RN-20: a 24 h exactas del fin es verdadero (limite incluido)', async () => {
    const id = await cita(INICIO);
    fijarAhora(new Date(FIN.getTime() + 24 * HORA));

    expect(await pendienteDe(id)).toBe(true);
  });

  it('RN-20: a 23 h 59 min del fin es falso', async () => {
    const id = await cita(INICIO);
    fijarAhora(new Date(FIN.getTime() + 24 * HORA - MINUTO));

    expect(await pendienteDe(id)).toBe(false);
  });

  it.each<EstadoCita>(['PENDIENTE', 'COMPLETADA', 'AUSENTE', 'CANCELADA'])(
    'RN-20: una cita %s que termino hace mas de 24 h es falso (solo CONFIRMADA)',
    async (estado) => {
      const id = await cita(INICIO, {
        estado,
        anticipoVenceEn: estado === 'PENDIENTE' ? INICIO : undefined,
      });
      fijarAhora(new Date(FIN.getTime() + 48 * HORA));

      expect(await pendienteDe(id)).toBe(false);
    },
  );
});

describe('RN-18, D-41, D-18, SEG-05, PO-06: aislamiento de la agenda', () => {
  it('D-41: el barbero que pide la agenda con el barberoId de un companero recibe 404 NO_ENCONTRADO', async () => {
    await cita(local(HOY, '11:00'), { perfilBarberoId: LUIS });
    // Control: su propia agenda responde.
    await dia(HOY, USUARIO_CARLOS, { barberoId: CARLOS });

    esperarNoEncontrado(await pedirAgenda({ fecha: HOY, barberoId: LUIS }));
  });

  it('D-41: el barbero con un barberoId de otra barberia recibe 404 NO_ENCONTRADO', async () => {
    await dia(HOY, USUARIO_CARLOS);

    esperarNoEncontrado(await pedirAgenda({ fecha: HOY, barberoId: ANDRES }));
  });

  it('el propietario con un barberoId de otra barberia o inexistente recibe 404 NO_ENCONTRADO', async () => {
    await dia(HOY, PROPIETARIO, { barberoId: LUIS });

    esperarNoEncontrado(await pedirAgenda({ fecha: HOY, barberoId: ANDRES }, PROPIETARIO));
    esperarNoEncontrado(
      await pedirAgenda({ fecha: HOY, barberoId: idPrueba(999_999) }, PROPIETARIO),
    );
  });

  it('SEG-05, PO-06: el propietario y el barbero de Centro piden la agenda de Norte: 404, igual que una barberia inexistente', async () => {
    await citaEnNorte(local(HOY, '10:00'));
    // Control: la propietaria de Norte la ve.
    await dia(HOY, PROPIETARIA_NORTE, {}, NORTE);

    const ajena = await pedirAgenda({ fecha: HOY }, PROPIETARIO, NORTE);
    const inexistente = await pedirAgenda({ fecha: HOY }, PROPIETARIO, idPrueba(999_999));

    esperarNoEncontrado(ajena);
    esperarNoEncontrado(inexistente);
    expect(ajena.body).toEqual(inexistente.body);
    esperarNoEncontrado(await pedirAgenda({ fecha: HOY }, USUARIO_CARLOS, NORTE));
  });

  it('SEG-05: el barbero de Norte pide la agenda de Centro: 404 NO_ENCONTRADO', async () => {
    await dia(HOY);

    esperarNoEncontrado(await pedirAgenda({ fecha: HOY }, USUARIO_ANDRES));
    esperarNoEncontrado(await pedirAgenda({ fecha: HOY, barberoId: CARLOS }, USUARIO_ANDRES));
  });

  it('D-18: un cliente sin membresia (aunque tenga citas en la barberia) recibe 404 NO_ENCONTRADO', async () => {
    await cita(local(HOY, '10:00'));
    await dia(HOY);

    esperarNoEncontrado(await pedirAgenda({ fecha: HOY }, CLIENTE));
  });

  it('D-18: un barbero con membresia INACTIVO recibe 404 NO_ENCONTRADO', async () => {
    await dia(HOY);
    await baseDatos.membresia.updateMany({
      where: { usuarioId: USUARIO_CARLOS, barberiaId: CENTRO },
      data: { estado: 'INACTIVO' },
    });

    esperarNoEncontrado(await pedirAgenda({ fecha: HOY }));
  });

  it('D-18: un id de barberia que no es UUID responde 404 NO_ENCONTRADO', async () => {
    await dia(HOY);

    esperarNoEncontrado(await pedirAgenda({ fecha: HOY }, PROPIETARIO, 'no-es-uuid'));
  });

  it('sin token responde 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await request(app)
      .get(`${RUTA}/${CENTRO}/agenda`)
      .query({ fecha: HOY })
      .set('X-Forwarded-For', ip);

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
  });

  it('con un token invalido responde 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await request(app)
      .get(`${RUTA}/${CENTRO}/agenda`)
      .query({ fecha: HOY })
      .set('X-Forwarded-For', ip)
      .set({ Authorization: 'Bearer no-es-un-jwt' });

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
  });
});

describe('jornada en GET /barberias/:id/agenda (RN-05, D-31, RN-26)', () => {
  it('dia normal: devuelve horario propio recortado al general en zonaHoraria, incluso con bloqueo parcial', async () => {
    // Martes 2026-12-01 (diaSemana = 2): general 09:00-19:00; propio 08:00-17:30 -> 09:00-17:30.
    await baseDatos.horarioAtencion.updateMany({
      where: { barberiaId: CENTRO, perfilBarberoId: CARLOS, diaSemana: 2 },
      data: { horaApertura: '08:00', horaCierre: '17:30' },
    });
    await bloqueo(local(HOY, '11:00'), local(HOY, '12:00'), CARLOS, 'Tramite');

    const d = await dia(HOY, USUARIO_CARLOS);

    expect(d.jornada).toEqual({ inicio: '09:00', fin: '17:30' });
  });

  it('dia sin horario propio (D-31): jornada es null', async () => {
    await baseDatos.horarioAtencion.deleteMany({
      where: { barberiaId: CENTRO, perfilBarberoId: CARLOS, diaSemana: 2 },
    });

    const d = await dia(HOY, USUARIO_CARLOS);

    expect(d.jornada).toBeNull();
    expect(d.huecos).toEqual([]);
  });

  it('feriado (cierre de toda la barberia): jornada es null', async () => {
    // Cierre de toda la barberia de medianoche a medianoche local de HOY.
    await bloqueo(local(HOY, '00:00'), local('2026-12-02', '00:00'), null, 'Feriado');

    const d = await dia(HOY, USUARIO_CARLOS);

    expect(d.jornada).toBeNull();
    expect(d.huecos).toEqual([]);
  });

  it('bloqueo de dia completo del barbero: jornada es null', async () => {
    await bloqueo(local(HOY, '00:00'), local('2026-12-02', '00:00'), CARLOS, 'Dia libre');

    const d = await dia(HOY, USUARIO_CARLOS);

    expect(d.jornada).toBeNull();
    expect(d.huecos).toEqual([]);
  });

  it('domingo cerca de la medianoche local (ya lunes en UTC): usa diaSemana 0 en zonaHoraria de la barberia', async () => {
    // Domingo 2026-12-06 a las 23:50 en America/Guayaquil (2026-12-07T04:50:00Z, lunes en UTC).
    fijarAhora(new Date('2026-12-07T04:50:00.000Z'));
    // Horario de domingo (diaSemana = 0): 09:00-21:00 (general y propio); lunes (1) distinto.
    await baseDatos.horarioAtencion.updateMany({
      where: { barberiaId: CENTRO, diaSemana: 0 },
      data: { horaApertura: '09:00', horaCierre: '21:00', inicioPausa: null, finPausa: null },
    });
    await baseDatos.horarioAtencion.deleteMany({
      where: { barberiaId: CENTRO, perfilBarberoId: CARLOS, diaSemana: 1 },
    });
    await cita(local('2026-12-06', '20:00'));

    const d = await dia('2026-12-06', USUARIO_CARLOS);

    expect(d.jornada).toEqual({ inicio: '09:00', fin: '21:00' });
    expect(d.totalCitas).toBe(1);
  });

  it('propietario sin barberoId: jornada es null', async () => {
    const d = await dia(HOY, PROPIETARIO);

    expect(d.jornada).toBeNull();
    expect(d.huecos).toBeNull();
    expect(d.completadas).toBeNull();
    expect(d.ingresos).toBeNull();
  });
});

describe('ganancias del barbero en GET /barberias/:id/agenda (E4D.A, T10.1, RN-37, RN-38, D-41)', () => {
  async function registrarPago(
    citaId: string,
    datos: {
      tipo: 'FINAL' | 'ANTICIPO';
      monto: string;
      estado?: 'APROBADO' | 'PENDIENTE' | 'FALLIDO' | 'REEMBOLSADO';
    },
  ) {
    await baseDatos.pago.create({
      data: {
        citaId,
        barberiaId: CENTRO,
        tipo: datos.tipo,
        metodo: datos.tipo === 'FINAL' ? 'EFECTIVO' : 'TARJETA',
        monto: datos.monto,
        estado: datos.estado ?? 'APROBADO',
      },
    });
  }

  it('suma pagos finales y anticipos conservados en canceladas, ignora canceladas sin anticipo/reembolsados y totaliza la semana', async () => {
    // Martes (HOY): 1 completada con pago FINAL ($10.00) + 1 cancelada con ANTICIPO conservado ($3.50)
    // + 1 cancelada con ANTICIPO REEMBOLSADO ($4.00, no suma) + 1 cancelada sin pago (no suma).
    const completadaMartes = await cita(local(HOY, '10:00'), { estado: 'COMPLETADA' });
    await registrarPago(completadaMartes, { tipo: 'FINAL', monto: '10.00' });

    const canceladaConAnticipo = await cita(local(HOY, '11:00'), { estado: 'CANCELADA' });
    await registrarPago(canceladaConAnticipo, { tipo: 'ANTICIPO', monto: '3.50' });

    const canceladaReembolsada = await cita(local(HOY, '12:00'), { estado: 'CANCELADA' });
    await registrarPago(canceladaReembolsada, {
      tipo: 'ANTICIPO',
      monto: '4.00',
      estado: 'REEMBOLSADO',
    });

    await cita(local(HOY, '14:00'), { estado: 'CANCELADA' });

    // Confirmada con anticipo en curso: todavia no suma (RN-37).
    const confirmadaConAnticipo = await cita(local(HOY, '15:00'), { estado: 'CONFIRMADA' });
    await registrarPago(confirmadaConAnticipo, { tipo: 'ANTICIPO', monto: '5.00' });

    // Miercoles (2026-12-02): 1 completada con anticipo ($2.00) + final ($8.00) = $10.00.
    const completadaMiercoles = await cita(local('2026-12-02', '10:00'), { estado: 'COMPLETADA' });
    await registrarPago(completadaMiercoles, { tipo: 'ANTICIPO', monto: '2.00' });
    await registrarPago(completadaMiercoles, { tipo: 'FINAL', monto: '8.00' });

    const semana = await agenda({ desde: '2026-11-30', hasta: '2026-12-06' }, USUARIO_CARLOS);

    const martes = semana.dias.find((elemento) => elemento.fecha === HOY)!;
    const miercoles = semana.dias.find((elemento) => elemento.fecha === '2026-12-02')!;
    const jueves = semana.dias.find((elemento) => elemento.fecha === '2026-12-03')!;

    expect(martes.completadas).toBe(1);
    expect(martes.ingresos).toBe('13.50');
    expect(miercoles.completadas).toBe(1);
    expect(miercoles.ingresos).toBe('10.00');
    expect(jueves.completadas).toBe(0);
    expect(jueves.ingresos).toBe('0.00');
    expect(semana.completadas).toBe(2);
    expect(semana.ingresos).toBe('23.50');
  });

  it('RN-38: agrupa ingresos por el dia LOCAL de la barberia (20:00 y 23:30 en Guayaquil son dia siguiente en UTC)', async () => {
    // 20:00 del 2026-12-01 en Guayaquil = 2026-12-02T01:00:00Z (dia 2 en UTC).
    const ochoNoche = await cita(local(HOY, '20:00'), { estado: 'COMPLETADA' });
    await registrarPago(ochoNoche, { tipo: 'FINAL', monto: '12.00' });

    // 23:30 del 2026-12-01 en Guayaquil = 2026-12-02T04:30:00Z (dia 2 en UTC).
    const medianoche = await cita(local(HOY, '23:30'), { estado: 'COMPLETADA' });
    await registrarPago(medianoche, { tipo: 'FINAL', monto: '8.50' });

    const rango = await agenda({ desde: HOY, hasta: '2026-12-02' }, USUARIO_CARLOS);
    const diaUno = rango.dias.find((elemento) => elemento.fecha === HOY)!;
    const diaDos = rango.dias.find((elemento) => elemento.fecha === '2026-12-02')!;

    expect(diaUno.completadas).toBe(2);
    expect(diaUno.ingresos).toBe('20.50');
    expect(diaDos.completadas).toBe(0);
    expect(diaDos.ingresos).toBe('0.00');
    expect(rango.completadas).toBe(2);
    expect(rango.ingresos).toBe('20.50');
  });

  it('D-41: un barbero nunca ve los ingresos de otro (ni en su agenda ni pasando barberoId ajeno)', async () => {
    const citaCarlos = await cita(local(HOY, '10:00'), {
      estado: 'COMPLETADA',
      perfilBarberoId: CARLOS,
    });
    await registrarPago(citaCarlos, { tipo: 'FINAL', monto: '10.00' });

    const citaLuis = await cita(local(HOY, '11:00'), {
      estado: 'COMPLETADA',
      perfilBarberoId: LUIS,
    });
    await registrarPago(citaLuis, { tipo: 'FINAL', monto: '25.00' });

    const agendaCarlos = await agenda({ fecha: HOY }, USUARIO_CARLOS);
    expect(agendaCarlos.completadas).toBe(1);
    expect(agendaCarlos.ingresos).toBe('10.00');
    expect(agendaCarlos.dias[0]?.ingresos).toBe('10.00');

    // Carlos intenta consultar la agenda de Luis -> 404 NO_ENCONTRADO.
    const ajeno = await pedirAgenda({ fecha: HOY, barberoId: LUIS }, USUARIO_CARLOS);
    esperarError(ajeno, 404, 'NO_ENCONTRADO');

    // Propietario con barberoId=LUIS ve solo los de Luis; sin barberoId recibe null.
    const propLuis = await agenda({ fecha: HOY, barberoId: LUIS }, PROPIETARIO);
    expect(propLuis.completadas).toBe(1);
    expect(propLuis.ingresos).toBe('25.00');

    const propTodos = await agenda({ fecha: HOY }, PROPIETARIO);
    expect(propTodos.completadas).toBeNull();
    expect(propTodos.ingresos).toBeNull();
  });
});
