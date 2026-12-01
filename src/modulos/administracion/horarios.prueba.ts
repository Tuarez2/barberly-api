// Horarios de la barberia y de cada barbero (T2.4, ADM-05, ADM-06, RN-05, RN-10, RN-24, HU-ADM-02,
// D-31, D-44, PO-06, PO-07).
// Especificacion: docs/especificaciones/administracion.md (Contratos; Reglas aplicables; Criterios
// HU-ADM-02, ADM-05, ADM-06, D-44, PO-06/PO-07).
// - PUT /barberias/:id/horarios `{ barberoId?, horarios: [{ diaSemana, horaApertura, horaCierre,
//   inicioPausa?, finPausa? }] }`: reemplaza todo el horario (general, o del barbero con
//   `barberoId`); un dia sin fila queda cerrado (D-31). Horas HH:mm en bloques de 15 (RN-10),
//   diaSemana 0 a 6 sin repetir, cierre > apertura, pausa completa y dentro; si no, DATOS_INVALIDOS.
//   Barbero fuera del general: FUERA_DE_HORARIO (RN-05). 200 `{ datos: { horarios, citasAfectadas } }`
//   con las PENDIENTE o CONFIRMADA futuras que ya no caben; no se cancela nada (RN-24).
// - GET /barberias/:id/horarios ?barberoId: P todos; B el general y el suyo (aunque no tenga permiso).
// - D-44: B solo edita el suyo y con puedeEditarHorario (sin permiso o sin barberoId: 403); el
//   barberoId de un compañero o de otra barberia: 404.
// Fuera de esta tarea: el recalculo de `publicada` (T2.7).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import type { EstadoCita } from '../../generado/prisma/client';
import {
  crearBarberoDePrueba,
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
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const PROPIETARIO = IDS_PRUEBA.propietario; // Centro
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra;
const CLIENTE = IDS_PRUEBA.cliente;
// Compañero de Carlos en Centro.
const USUARIO_LUIS = idPrueba(106);
const LUIS = idPrueba(303);

// diaSemana 0 = domingo. 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el año.
const HOY = '2026-12-01';
const DOMINGO = '2026-12-06';
const MARTES = '2026-12-08';
const MIERCOLES = '2026-12-09';
const DIAS = [0, 1, 2, 3, 4, 5, 6];

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00-05:00`);
}
const iso = (fecha: string, hora: string) => local(fecha, hora).toISOString();

interface Horario {
  barberoId: string | null;
  diaSemana: number;
  horaApertura: string;
  horaCierre: string;
  inicioPausa: string | null;
  finPausa: string | null;
}
interface Entrada {
  diaSemana: number;
  horaApertura: string;
  horaCierre: string;
  inicioPausa?: string | null;
  finPausa?: string | null;
}

function fila(
  barberoId: string | null,
  diaSemana: number,
  horaApertura: string,
  horaCierre: string,
  inicioPausa: string | null = null,
  finPausa: string | null = null,
): Horario {
  return { barberoId, diaSemana, horaApertura, horaCierre, inicioPausa, finPausa };
}
// Lo que se envia en el PUT para un conjunto de filas esperadas.
const entrada = (filas: Horario[]): Entrada[] => filas.map(({ barberoId: _b, ...resto }) => resto);

// Estado inicial (beforeEach): general de la fabrica, Carlos igual que el general, Luis lun a vie.
const GENERAL_INICIAL = DIAS.map((d) => fila(null, d, '09:00', '19:00', '13:00', '14:00'));
const CARLOS_INICIAL = DIAS.map((d) => fila(CARLOS, d, '09:00', '19:00', '13:00', '14:00'));
const LUIS_INICIAL = [1, 2, 3, 4, 5].map((d) => fila(LUIS, d, '10:00', '16:00'));
const ANDRES_INICIAL = DIAS.map((d) => fila(ANDRES, d, '09:00', '19:00'));

function ordenar<T extends { barberoId?: string | null; diaSemana: number }>(lista: T[]): T[] {
  return [...lista].sort(
    (a, b) => (a.barberoId ?? '').localeCompare(b.barberoId ?? '') || a.diaSemana - b.diaSemana,
  );
}

function poner(id: string, cuerpo: unknown, usuarioId: string = PROPIETARIO) {
  return request(app)
    .put(`${RUTA}/${id}/horarios`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo as object);
}

function leer(id: string, usuarioId: string = PROPIETARIO, consulta: Record<string, string> = {}) {
  return request(app)
    .get(`${RUTA}/${id}/horarios`)
    .query(consulta)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}

interface CitaAfectada {
  id: string;
  iniciaEn: string;
  terminaEn: string;
  barbero: { id: string; nombreVisible: string };
  servicio: { id: string; nombre: string };
}

// Exigen el exito primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function ponerBien(cuerpo: Record<string, unknown>, usuarioId = PROPIETARIO, id = CENTRO) {
  const respuesta = await poner(id, cuerpo, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as { horarios: Entrada[]; citasAfectadas: CitaAfectada[] };
}

async function leerBien(
  usuarioId: string = PROPIETARIO,
  consulta: Record<string, string> = {},
  id = CENTRO,
) {
  const respuesta = await leer(id, usuarioId, consulta);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return ordenar(respuesta.body.datos as Horario[]);
}

// Filas de HorarioAtencion en la base, con la forma del GET.
async function filasEnBase(barberiaId: string, barberoId?: string | null): Promise<Horario[]> {
  const filas = await baseDatos.horarioAtencion.findMany({
    where: { barberiaId, ...(barberoId === undefined ? {} : { perfilBarberoId: barberoId }) },
  });
  return ordenar(
    filas.map((f) =>
      fila(f.perfilBarberoId, f.diaSemana, f.horaApertura, f.horaCierre, f.inicioPausa, f.finPausa),
    ),
  );
}
const todasLasFilas = () =>
  baseDatos.horarioAtencion.findMany({ orderBy: [{ barberiaId: 'asc' }, { id: 'asc' }] });
const auditorias = () => baseDatos.registroAuditoria.findMany({ orderBy: { creadoEn: 'asc' } });
const estadoCita = async (id: string) =>
  (await baseDatos.cita.findUniqueOrThrow({ where: { id } })).estado;

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error?.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}

async function permisoHorario(perfilBarberoId: string, puedeEditarHorario: boolean) {
  await baseDatos.perfilBarbero.update({
    where: { id: perfilBarberoId },
    data: { puedeEditarHorario },
  });
}

async function generalDelDia(
  diaSemana: number,
  datos: Partial<Omit<Horario, 'barberoId' | 'diaSemana'>>,
) {
  await baseDatos.horarioAtencion.updateMany({
    where: { barberiaId: CENTRO, perfilBarberoId: null, diaSemana },
    data: datos,
  });
}

async function citaDe(
  perfilBarberoId: string,
  fecha: string,
  hora: string,
  opciones: {
    estado?: EstadoCita;
    anticipoVenceEn?: Date;
    barberiaId?: string;
    servicioId?: string;
  } = {},
) {
  return crearCitaDePrueba({
    barberiaId: opciones.barberiaId ?? CENTRO,
    perfilBarberoId,
    servicioId: opciones.servicioId ?? CORTE,
    iniciaEn: local(fecha, hora),
    estado: opciones.estado,
    anticipoVenceEn: opciones.anticipoVenceEn,
  });
}

function afectada(
  id: string,
  fecha: string,
  hora: string,
  barbero: { id: string; nombreVisible: string },
): CitaAfectada {
  const iniciaEn = local(fecha, hora);
  return {
    id,
    iniciaEn: iniciaEn.toISOString(),
    terminaEn: new Date(iniciaEn.getTime() + 30 * 60_000).toISOString(),
    barbero,
    servicio: { id: CORTE, nombre: 'Corte clasico' },
  };
}
const porInicio = (lista: CitaAfectada[]) =>
  [...lista].sort((a, b) => a.iniciaEn.localeCompare(b.iniciaEn));

// Inicios que la disponibilidad ofrece a un cliente para Carlos y Corte clasico en una fecha.
async function disponibilidadDeCarlos(fecha: string): Promise<string[]> {
  const respuesta = await request(app)
    .get(`${RUTA}/${CENTRO}/disponibilidad`)
    .query({ servicioId: CORTE, barberoId: CARLOS, fecha })
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos.horarios.map((h: { iniciaEn: string }) => h.iniciaEn);
}

// Control para los casos de error: el propietario si puede poner y leer, asi la prueba no pasa
// mientras las rutas no existan.
async function control() {
  await ponerBien({ horarios: entrada(GENERAL_INICIAL) });
  await leerBien();
}

async function esperarSinCambios(antes: Awaited<ReturnType<typeof todasLasFilas>>) {
  expect(await todasLasFilas()).toEqual(antes);
  expect(await auditorias()).toEqual([]);
}

// 422 DATOS_INVALIDOS al poner el general (con el campo en detalles si se indica); nada cambia.
async function esperarInvalido(cuerpo: unknown, campo?: string) {
  const antes = await todasLasFilas();
  const respuesta = await poner(CENTRO, cuerpo);

  esperarError(respuesta, 422, 'DATOS_INVALIDOS');
  expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
  if (campo) {
    expect(respuesta.body.error.detalles).toEqual(
      expect.arrayContaining([expect.objectContaining({ campo: expect.stringContaining(campo) })]),
    );
  }
  await esperarSinCambios(antes);
  await control();
}

const LUNES_VALIDO: Entrada = { diaSemana: 1, horaApertura: '09:00', horaCierre: '18:00' };
const conDia = (cambio: Partial<Record<keyof Entrada, unknown>>) => ({
  horarios: [{ ...LUNES_VALIDO, ...cambio }],
});

beforeEach(async () => {
  await limpiarBase();
  // Centro (propietario; Carlos; general 09:00-19:00 con pausa 13:00-14:00 los 7 dias) y Norte
  // (propietaria otra; Andres), publicadas; mas el cliente.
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
  await crearHorarioDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: CARLOS,
    inicioPausa: '13:00',
    finPausa: '14:00',
  });
  await crearHorarioDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: LUIS,
    dias: [1, 2, 3, 4, 5],
    horaApertura: '10:00',
    horaCierre: '16:00',
  });
  await crearHorarioDePrueba({ barberiaId: NORTE, perfilBarberoId: ANDRES });
  fijarAhora(local(HOY, '10:00'));
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('ADM-05, D-31: PUT /api/v1/barberias/:id/horarios (general)', () => {
  it('ADM-05: reemplaza todo el horario general → 200 { datos: { horarios, citasAfectadas: [] } }', async () => {
    const nuevo = [
      fila(null, 1, '08:00', '17:00', '12:00', '13:00'),
      fila(null, 2, '09:15', '18:45'),
      fila(null, 6, '10:00', '14:00'),
    ];
    const respuesta = await poner(CENTRO, { horarios: entrada(nuevo) });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    expect(respuesta.body.datos.citasAfectadas).toEqual([]);
    expect(ordenar(respuesta.body.datos.horarios as Entrada[])).toEqual(
      entrada(nuevo).map((e) =>
        expect.objectContaining({ inicioPausa: null, finPausa: null, ...e }),
      ),
    );
    expect(await filasEnBase(CENTRO, null)).toEqual(nuevo);
  });

  it('D-31: un dia omitido queda cerrado: sin fila en la base ni en el GET', async () => {
    const nuevo = GENERAL_INICIAL.filter((f) => f.diaSemana !== 0);
    await ponerBien({ horarios: entrada(nuevo) });

    expect(await filasEnBase(CENTRO, null)).toEqual(nuevo);
    const general = (await leerBien()).filter((f) => f.barberoId === null);
    expect(general.map((f) => f.diaSemana)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await disponibilidadDeCarlos(DOMINGO)).toEqual([]);
  });

  it('D-31: horarios [] deja la barberia cerrada todos los dias', async () => {
    const datos = await ponerBien({ horarios: [] });

    expect(datos.horarios).toEqual([]);
    expect(await filasEnBase(CENTRO, null)).toEqual([]);
  });

  it('D-44: el general no toca los horarios de los barberos ni los de Norte', async () => {
    await ponerBien({ horarios: [LUNES_VALIDO] });

    expect(await filasEnBase(CENTRO, CARLOS)).toEqual(CARLOS_INICIAL);
    expect(await filasEnBase(CENTRO, LUIS)).toEqual(LUIS_INICIAL);
    expect(await filasEnBase(NORTE)).toEqual(
      ordenar([
        ...DIAS.map((d) => fila(null, d, '09:00', '19:00', '13:00', '14:00')),
        ...ANDRES_INICIAL,
      ]),
    );
  });

  it('Decisiones menores: reducir el general deja los horarios de barbero fuera de el tal como estaban', async () => {
    const reducido = DIAS.map((d) => fila(null, d, '10:00', '15:00'));
    await ponerBien({ horarios: entrada(reducido) });

    expect(await filasEnBase(CENTRO, null)).toEqual(reducido);
    expect(await filasEnBase(CENTRO, CARLOS)).toEqual(CARLOS_INICIAL);
  });

  it('RN-10: acepta horas en :15, :30 y :45, y la pausa con inicioPausa y finPausa nulos', async () => {
    const nuevo = [
      fila(null, 3, '07:45', '20:15', '12:30', '13:45'),
      fila(null, 4, '09:00', '18:00'),
    ];
    await ponerBien({
      horarios: [
        {
          diaSemana: 3,
          horaApertura: '07:45',
          horaCierre: '20:15',
          inicioPausa: '12:30',
          finPausa: '13:45',
        },
        {
          diaSemana: 4,
          horaApertura: '09:00',
          horaCierre: '18:00',
          inicioPausa: null,
          finPausa: null,
        },
      ],
    });

    expect(await filasEnBase(CENTRO, null)).toEqual(nuevo);
  });

  it('Reglas aplicables: audita el cambio con la barberia y el actor', async () => {
    await ponerBien({ horarios: [LUNES_VALIDO] });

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
});

describe('ADM-06, D-44: PUT con barberoId (horario de un barbero)', () => {
  it('ADM-06: el propietario reemplaza el horario de Luis; el general, Carlos y Norte no cambian', async () => {
    const nuevo = [
      fila(LUIS, 6, '10:00', '14:00'),
      fila(LUIS, 1, '09:00', '19:00', '13:00', '14:00'),
    ];
    const datos = await ponerBien({ barberoId: LUIS, horarios: entrada(nuevo) });

    expect(datos.citasAfectadas).toEqual([]);
    expect(datos.horarios).toHaveLength(2);
    expect(await filasEnBase(CENTRO, LUIS)).toEqual(ordenar(nuevo));
    expect(await filasEnBase(CENTRO, null)).toEqual(GENERAL_INICIAL);
    expect(await filasEnBase(CENTRO, CARLOS)).toEqual(CARLOS_INICIAL);
    expect(await filasEnBase(NORTE, ANDRES)).toEqual(ANDRES_INICIAL);
  });

  it('D-31: un dia omitido del barbero queda sin fila (no trabaja ese dia)', async () => {
    const nuevo = CARLOS_INICIAL.filter((f) => f.diaSemana !== 2);
    await ponerBien({ barberoId: CARLOS, horarios: entrada(nuevo) });

    expect(await filasEnBase(CENTRO, CARLOS)).toEqual(nuevo);
    expect(await disponibilidadDeCarlos(MARTES)).toEqual([]);
  });

  it('D-44: Carlos con puedeEditarHorario pone su propio horario → 200 y se audita con su usuario', async () => {
    await permisoHorario(CARLOS, true);
    const nuevo = [fila(CARLOS, 2, '10:00', '18:00', '13:00', '14:00')];

    const datos = await ponerBien({ barberoId: CARLOS, horarios: entrada(nuevo) }, USUARIO_CARLOS);

    expect(datos.citasAfectadas).toEqual([]);
    expect(await filasEnBase(CENTRO, CARLOS)).toEqual(nuevo);
    expect(await filasEnBase(CENTRO, null)).toEqual(GENERAL_INICIAL);
    expect(await filasEnBase(CENTRO, LUIS)).toEqual(LUIS_INICIAL);
    expect(await auditorias()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ barberiaId: CENTRO, actorId: USUARIO_CARLOS }),
      ]),
    );
  });
});

describe('ADM-05, RN-10: validaciones de PUT horarios', () => {
  it('ADM-05: horaApertura "09:10" → 422 DATOS_INVALIDOS y nada cambia', async () => {
    await esperarInvalido(conDia({ horaApertura: '09:10' }), 'horaApertura');
  });

  it.each([
    ['horaCierre "17:05" (RN-10)', { horaCierre: '17:05' }, 'horaCierre'],
    ['inicioPausa "13:10" (RN-10)', { inicioPausa: '13:10', finPausa: '14:00' }, 'inicioPausa'],
    ['finPausa "14:20" (RN-10)', { inicioPausa: '13:00', finPausa: '14:20' }, 'finPausa'],
    ['horaApertura "9:00"', { horaApertura: '9:00' }, 'horaApertura'],
    ['horaApertura "24:00"', { horaApertura: '24:00' }, 'horaApertura'],
    ['horaCierre "18:60"', { horaCierre: '18:60' }, 'horaCierre'],
    ['horaApertura numerica', { horaApertura: 900 }, 'horaApertura'],
    ['horaApertura nula', { horaApertura: null }, 'horaApertura'],
    ['sin horaCierre', { horaCierre: undefined }, 'horaCierre'],
    ['diaSemana 7', { diaSemana: 7 }, 'diaSemana'],
    ['diaSemana -1', { diaSemana: -1 }, 'diaSemana'],
    ['diaSemana 1.5', { diaSemana: 1.5 }, 'diaSemana'],
    ['diaSemana como texto', { diaSemana: '1' }, 'diaSemana'],
    ['sin diaSemana', { diaSemana: undefined }, 'diaSemana'],
  ])('rechaza %s', async (_caso, cambio, campo) => {
    await esperarInvalido(conDia(cambio), campo);
  });

  it.each([
    ['cierre igual a la apertura', { horaApertura: '09:00', horaCierre: '09:00' }],
    ['cierre anterior a la apertura', { horaApertura: '18:00', horaCierre: '09:00' }],
  ])('ADM-05: %s → 422 DATOS_INVALIDOS', async (_caso, cambio) => {
    await esperarInvalido(conDia(cambio));
  });

  it.each([
    ['solo inicioPausa', { inicioPausa: '13:00' }],
    ['solo finPausa', { finPausa: '14:00' }],
    ['inicioPausa con finPausa nulo', { inicioPausa: '13:00', finPausa: null }],
    ['pausa antes de la apertura', { inicioPausa: '07:00', finPausa: '08:00' }],
    ['pausa despues del cierre', { inicioPausa: '18:30', finPausa: '19:00' }],
    ['pausa que pasa el cierre', { inicioPausa: '17:30', finPausa: '18:30' }],
    ['pausa que empieza antes de la apertura', { inicioPausa: '08:30', finPausa: '09:30' }],
    ['finPausa igual a inicioPausa', { inicioPausa: '13:00', finPausa: '13:00' }],
    ['finPausa anterior a inicioPausa', { inicioPausa: '14:00', finPausa: '13:00' }],
  ])(
    'ADM-05: pausa incompleta o fuera del horario (%s) → 422 DATOS_INVALIDOS',
    async (_caso, cambio) => {
      await esperarInvalido(conDia(cambio));
    },
  );

  it('ADM-05: diaSemana repetido → 422 DATOS_INVALIDOS', async () => {
    await esperarInvalido({
      horarios: [LUNES_VALIDO, { ...LUNES_VALIDO, horaApertura: '10:00' }],
    });
  });

  it('un dia invalido entre dias validos no guarda ninguno', async () => {
    await esperarInvalido({
      horarios: [
        { ...LUNES_VALIDO, diaSemana: 2 },
        { ...LUNES_VALIDO, horaApertura: '09:10' },
      ],
    });
  });

  it.each([
    ['sin horarios', {}],
    ['horarios nulo', { horarios: null }],
    ['horarios no es arreglo', { horarios: LUNES_VALIDO }],
    ['campo extra en el cuerpo', { horarios: [LUNES_VALIDO], barberiaId: NORTE }],
    ['campo extra en un dia', { horarios: [{ ...LUNES_VALIDO, id: idPrueba(999) }] }],
  ])('%s → 422 DATOS_INVALIDOS', async (_caso, cuerpo) => {
    await esperarInvalido(cuerpo);
  });

  it('sin cuerpo → 422 DATOS_INVALIDOS', async () => {
    const antes = await todasLasFilas();
    const respuesta = await request(app)
      .put(`${RUTA}/${CENTRO}/horarios`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));

    esperarError(respuesta, 422, 'DATOS_INVALIDOS');
    await esperarSinCambios(antes);
    await control();
  });
});

describe('ADM-06, RN-05: FUERA_DE_HORARIO', () => {
  async function esperarFuera(cuerpo: unknown, usuarioId = PROPIETARIO) {
    const antes = await todasLasFilas();
    esperarError(await poner(CENTRO, cuerpo, usuarioId), 422, 'FUERA_DE_HORARIO');
    await esperarSinCambios(antes);
    await control();
  }

  it('ADM-06, RN-05: con el general del martes 09:00-18:00, un barbero hasta las 19:00 → FUERA_DE_HORARIO y nada cambia', async () => {
    await generalDelDia(2, { horaCierre: '18:00' });

    await esperarFuera({
      barberoId: CARLOS,
      horarios: [{ diaSemana: 2, horaApertura: '09:00', horaCierre: '19:00' }],
    });
  });

  it('RN-05: abrir antes que la barberia (08:45 con el general a las 09:00) → FUERA_DE_HORARIO', async () => {
    await esperarFuera({
      barberoId: LUIS,
      horarios: [{ diaSemana: 3, horaApertura: '08:45', horaCierre: '16:00' }],
    });
  });

  it('RN-05: un dia en que la barberia no abre → FUERA_DE_HORARIO', async () => {
    await baseDatos.horarioAtencion.deleteMany({
      where: { barberiaId: CENTRO, perfilBarberoId: null, diaSemana: 0 },
    });

    await esperarFuera({
      barberoId: LUIS,
      horarios: [{ diaSemana: 0, horaApertura: '10:00', horaCierre: '14:00' }],
    });
  });

  it('RN-05: tambien para el barbero con permiso que pone el suyo', async () => {
    await permisoHorario(CARLOS, true);
    await generalDelDia(2, { horaCierre: '18:00' });

    await esperarFuera(
      {
        barberoId: CARLOS,
        horarios: [{ diaSemana: 2, horaApertura: '09:00', horaCierre: '18:15' }],
      },
      USUARIO_CARLOS,
    );
  });

  it('RN-05 (limite): un barbero exactamente igual al general → 200', async () => {
    await generalDelDia(2, { horaCierre: '18:00' });
    const nuevo = [fila(CARLOS, 2, '09:00', '18:00', '13:00', '14:00')];

    await ponerBien({ barberoId: CARLOS, horarios: entrada(nuevo) });

    expect(await filasEnBase(CENTRO, CARLOS)).toEqual(nuevo);
  });
});

describe('HU-ADM-02, RN-24: citasAfectadas sin cancelar', () => {
  it('HU-ADM-02: martes 09:00-18:00 con una cita a las 17:30; cerrar a las 17:00 → 200, sigue CONFIRMADA, citasAfectadas la lista y la disponibilidad ya no ofrece 17:00', async () => {
    await generalDelDia(2, { horaCierre: '18:00' });
    const cita = await citaDe(CARLOS, MARTES, '17:30');
    expect(await disponibilidadDeCarlos(MARTES)).toContain(iso(MARTES, '17:00'));

    const nuevo = GENERAL_INICIAL.map((f) =>
      f.diaSemana === 2 ? { ...f, horaCierre: '17:00' } : f,
    );
    const datos = await ponerBien({ horarios: entrada(nuevo) });

    expect(datos.citasAfectadas).toEqual([
      afectada(cita.id, MARTES, '17:30', { id: CARLOS, nombreVisible: 'Carlos' }),
    ]);
    expect(await estadoCita(cita.id)).toBe('CONFIRMADA');
    const inicios = await disponibilidadDeCarlos(MARTES);
    expect(inicios).not.toContain(iso(MARTES, '17:00'));
    expect(inicios).toContain(iso(MARTES, '16:30'));
  });

  it('RN-24: lista las PENDIENTE y CONFIRMADA futuras que no caben (cierre, pausa, apertura, dia omitido) de todos los barberos; no las que caben, las canceladas, las pasadas ni las de Norte', async () => {
    const vigente = new Date(local(HOY, '10:00').getTime() + 60 * 60_000);
    // No caben con el horario nuevo.
    const tarde = await citaDe(CARLOS, MARTES, '17:30');
    const enPausa = await citaDe(CARLOS, MARTES, '12:15');
    const domingo = await citaDe(CARLOS, DOMINGO, '10:00');
    const luis = await citaDe(LUIS, MIERCOLES, '10:00', {
      estado: 'PENDIENTE',
      anticipoVenceEn: vigente,
    });
    // Caben o no cuentan.
    const justoAlCierre = await citaDe(CARLOS, MARTES, '16:30'); // termina 17:00
    const cancelada = await citaDe(CARLOS, '2026-12-15', '17:30', { estado: 'CANCELADA' });
    const pasada = await citaDe(CARLOS, '2026-11-24', '17:30');
    const norte = await citaDe(ANDRES, MARTES, '17:30', {
      barberiaId: NORTE,
      servicioId: CORTE_NORTE,
    });

    // Sin domingo; martes 09:00-17:00 con pausa 12:00-13:00; miercoles desde las 11:00.
    const nuevo = GENERAL_INICIAL.filter((f) => f.diaSemana !== 0).map((f) => {
      if (f.diaSemana === 2)
        return { ...f, horaCierre: '17:00', inicioPausa: '12:00', finPausa: '13:00' };
      if (f.diaSemana === 3) return { ...f, horaApertura: '11:00' };
      return f;
    });
    const datos = await ponerBien({ horarios: entrada(nuevo) });

    const carlos = { id: CARLOS, nombreVisible: 'Carlos' };
    expect(porInicio(datos.citasAfectadas)).toEqual(
      porInicio([
        afectada(tarde.id, MARTES, '17:30', carlos),
        afectada(enPausa.id, MARTES, '12:15', carlos),
        afectada(domingo.id, DOMINGO, '10:00', carlos),
        afectada(luis.id, MIERCOLES, '10:00', { id: LUIS, nombreVisible: 'Luis' }),
      ]),
    );
    // RN-24: se guarda igual y no se cancela nada.
    expect(await filasEnBase(CENTRO, null)).toEqual(nuevo);
    for (const cita of [tarde, enPausa, domingo, justoAlCierre, pasada, norte])
      expect(await estadoCita(cita.id)).toBe('CONFIRMADA');
    expect(await estadoCita(luis.id)).toBe('PENDIENTE');
    expect(await estadoCita(cancelada.id)).toBe('CANCELADA');
  });

  it('RN-24: con barberoId solo lista las citas de ese barbero', async () => {
    const deCarlos = await citaDe(CARLOS, MARTES, '15:00');
    await citaDe(LUIS, MARTES, '15:00');

    const nuevo = CARLOS_INICIAL.map((f) =>
      f.diaSemana === 2 ? { ...f, horaCierre: '12:00', inicioPausa: null, finPausa: null } : f,
    );
    const datos = await ponerBien({ barberoId: CARLOS, horarios: entrada(nuevo) });

    expect(datos.citasAfectadas).toEqual([
      afectada(deCarlos.id, MARTES, '15:00', { id: CARLOS, nombreVisible: 'Carlos' }),
    ]);
    expect(await estadoCita(deCarlos.id)).toBe('CONFIRMADA');
  });
});

// RN-24, D-44: prueba de humo; comprueba que no hay interbloqueo ni se pierden citasAfectadas, sin reproducir la carrera exacta.
describe('RN-24, RN-05: PUT horarios y POST /citas simultaneos', () => {
  const OPCIONES_LENTAS = 30_000;
  const CLIENTE_CARRERA = idPrueba(600);

  // Sesiones de la base de prueba esperando un bloqueo de fila.
  async function esperandoBloqueo(): Promise<number> {
    const [fila] = await baseDatos.$queryRaw<Array<{ total: number }>>`
      SELECT count(*)::int AS total FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    return fila?.total ?? 0;
  }

  async function esperarHasta(condicion: () => Promise<boolean>, limiteMs = 5_000) {
    const fin = Date.now() + limiteMs;
    while (Date.now() < fin) {
      if (await condicion()) return true;
      await new Promise((resolver) => setTimeout(resolver, 25));
    }
    return false;
  }

  // Corre `put` mientras una reserva de Carlos a las 17:30 del martes esta en curso.
  async function carrera(put: () => request.Test) {
    await crearUsuarioDePrueba({
      id: CLIENTE_CARRERA,
      nombre: 'Cliente carrera',
      correo: 'carrera@barberly.test',
    });
    let soltar = () => {};
    const liberado = new Promise<void>((resolver) => (soltar = resolver));
    let retenido = () => {};
    const servicioRetenido = new Promise<void>((resolver) => (retenido = resolver));
    const retencion = baseDatos.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM servicios WHERE id = ${CORTE}::uuid FOR UPDATE`;
        retenido();
        await liberado;
      },
      { maxWait: 10_000, timeout: 20_000 },
    );
    await servicioRetenido;

    const reserva = request(app)
      .post('/api/v1/citas')
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE_CARRERA)))
      .send({
        barberiaId: CENTRO,
        servicioId: CORTE,
        barberoId: CARLOS,
        iniciaEn: iso(MARTES, '17:30'),
        claveIdempotencia: idPrueba(810_000),
      })
      .then((respuesta) => respuesta);
    expect(await esperarHasta(async () => (await esperandoBloqueo()) >= 1)).toBe(true);

    let putTermino = false;
    const respuestaPut = put().then((respuesta) => {
      putTermino = true;
      return respuesta;
    });
    // Con el bloqueo del PUT sobre Carlos hay dos esperas; sin el, el PUT termina antes.
    await esperarHasta(async () => putTermino || (await esperandoBloqueo()) >= 2);
    soltar();
    await retencion;
    return { put: await respuestaPut, cita: await reserva };
  }

  async function esperarCoherente(put: request.Response, cita: request.Response) {
    const detalle = JSON.stringify([put.body, cita.body]);
    expect(put.status, detalle).toBe(200);
    const afectadas = (put.body.datos.citasAfectadas as CitaAfectada[]).map((c) => c.id);
    if (cita.status === 201) {
      expect(afectadas, detalle).toEqual([cita.body.datos.id]);
    } else {
      expect(cita.status, detalle).toBe(422);
      expect(cita.body.error?.codigo, detalle).toBe('FUERA_DE_HORARIO');
      expect(afectadas, detalle).toEqual([]);
    }
  }

  it(
    'RN-24: una reserva de Carlos a las 17:30 en curso mientras el general pasa a cerrar a las 17:00: la cita creada sale en citasAfectadas',
    async () => {
      const nuevo = GENERAL_INICIAL.map((f) => ({ ...f, horaCierre: '17:00' }));

      const { put, cita } = await carrera(() => poner(CENTRO, { horarios: entrada(nuevo) }));

      await esperarCoherente(put, cita);
    },
    OPCIONES_LENTAS,
  );

  it(
    'RN-24, D-44: una reserva de Carlos a las 17:30 en curso mientras su horario pasa a cerrar a las 17:00: la cita creada sale en citasAfectadas',
    async () => {
      const nuevo = CARLOS_INICIAL.map((f) => ({ ...f, horaCierre: '17:00' }));

      const { put, cita } = await carrera(() =>
        poner(CENTRO, { barberoId: CARLOS, horarios: entrada(nuevo) }),
      );

      await esperarCoherente(put, cita);
    },
    OPCIONES_LENTAS,
  );
});

describe('D-44, PO-06, PO-07: acceso a PUT horarios', () => {
  const cuerpoCarlos = {
    barberoId: CARLOS,
    horarios: [{ diaSemana: 2, horaApertura: '10:00', horaCierre: '18:00' }],
  };

  it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
    const antes = await todasLasFilas();

    esperarError(
      await request(app)
        .put(`${RUTA}/${CENTRO}/horarios`)
        .send({ horarios: [LUNES_VALIDO] }),
      401,
      'AUTENTICACION_REQUERIDA',
    );
    await esperarSinCambios(antes);
    await control();
  });

  it('D-44: Carlos sin puedeEditarHorario y con su barberoId → 403 ACCESO_DENEGADO', async () => {
    const antes = await todasLasFilas();

    esperarError(await poner(CENTRO, cuerpoCarlos, USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
    await esperarSinCambios(antes);
    await control();
  });

  it('D-44: Carlos con puedeEditarHorario pero sin barberoId (el general) → 403 ACCESO_DENEGADO', async () => {
    await permisoHorario(CARLOS, true);
    const antes = await todasLasFilas();

    esperarError(
      await poner(CENTRO, { horarios: [LUNES_VALIDO] }, USUARIO_CARLOS),
      403,
      'ACCESO_DENEGADO',
    );
    await esperarSinCambios(antes);
    await control();
  });

  it.each([
    ['de un compañero (Luis)', LUIS],
    ['de otra barberia (Andres)', ANDRES],
  ])('D-44: Carlos con permiso y el barberoId %s → 404 NO_ENCONTRADO', async (_caso, barberoId) => {
    await permisoHorario(CARLOS, true);
    const antes = await todasLasFilas();

    esperarError(
      await poner(CENTRO, { ...cuerpoCarlos, barberoId }, USUARIO_CARLOS),
      404,
      'NO_ENCONTRADO',
    );
    await esperarSinCambios(antes);
    await control();
  });

  it.each([
    ['de otra barberia (Andres)', ANDRES],
    ['inexistente', idPrueba(99_999)],
  ])('PO-06: el propietario con el barberoId %s → 404 NO_ENCONTRADO', async (_caso, barberoId) => {
    const antes = await todasLasFilas();

    esperarError(await poner(CENTRO, { ...cuerpoCarlos, barberoId }), 404, 'NO_ENCONTRADO');
    await esperarSinCambios(antes);
    await control();
  });

  it.each([
    ['PO-07, D-18: un cliente sin membresia', CLIENTE],
    ['PO-06: la propietaria de Norte', PROPIETARIA_NORTE],
    ['PO-06: el barbero de Norte', USUARIO_ANDRES],
  ])('%s en Centro → 404 NO_ENCONTRADO', async (_caso, usuarioId) => {
    const antes = await todasLasFilas();

    esperarError(
      await poner(CENTRO, { horarios: [LUNES_VALIDO] }, usuarioId),
      404,
      'NO_ENCONTRADO',
    );
    await esperarSinCambios(antes);
    await control();
  });

  it('PO-06: el propietario de Centro no pone el horario de Norte → 404 NO_ENCONTRADO', async () => {
    const antes = await todasLasFilas();

    esperarError(await poner(NORTE, { horarios: [LUNES_VALIDO] }), 404, 'NO_ENCONTRADO');
    esperarError(
      await poner(NORTE, { barberoId: ANDRES, horarios: [LUNES_VALIDO] }),
      404,
      'NO_ENCONTRADO',
    );
    await esperarSinCambios(antes);
    await control();
  });

  it('barberia inexistente o id que no es UUID → 404 NO_ENCONTRADO', async () => {
    esperarError(await poner(idPrueba(99_999), { horarios: [LUNES_VALIDO] }), 404, 'NO_ENCONTRADO');
    esperarError(await poner('no-es-uuid', { horarios: [LUNES_VALIDO] }), 404, 'NO_ENCONTRADO');
    expect(await auditorias()).toEqual([]);
    await control();
  });
});

describe('D-44: GET /api/v1/barberias/:id/horarios', () => {
  it('D-44: el propietario sin filtro ve el general y el de todos sus barberos → 200 { datos }', async () => {
    const respuesta = await leer(CENTRO);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    expect(ordenar(respuesta.body.datos as Horario[])).toEqual(
      ordenar([...GENERAL_INICIAL, ...CARLOS_INICIAL, ...LUIS_INICIAL]),
    );
  });

  it('D-44: el propietario con barberoId ve solo el de ese barbero', async () => {
    expect(await leerBien(PROPIETARIO, { barberoId: LUIS })).toEqual(LUIS_INICIAL);
  });

  it('D-44: refleja el PUT: el general reemplazado y el dia omitido ausente', async () => {
    const nuevo = [fila(null, 5, '10:00', '20:00')];
    await ponerBien({ horarios: entrada(nuevo) });

    const general = (await leerBien()).filter((f) => f.barberoId === null);
    expect(general).toEqual(nuevo);
  });

  it('D-44: Carlos sin puedeEditarHorario ve el general y el suyo, no el de Luis', async () => {
    expect(await leerBien(USUARIO_CARLOS)).toEqual(
      ordenar([...GENERAL_INICIAL, ...CARLOS_INICIAL]),
    );
  });

  it('D-44: Carlos sin puedeEditarHorario consulta el suyo con barberoId (solo lectura)', async () => {
    expect(await leerBien(USUARIO_CARLOS, { barberoId: CARLOS })).toEqual(CARLOS_INICIAL);
  });

  it.each([
    ['de un compañero (Luis)', LUIS],
    ['de otra barberia (Andres)', ANDRES],
  ])('D-44: Carlos con el barberoId %s → 404 NO_ENCONTRADO', async (_caso, barberoId) => {
    esperarError(await leer(CENTRO, USUARIO_CARLOS, { barberoId }), 404, 'NO_ENCONTRADO');
    await control();
  });

  it('PO-06: el propietario con el barberoId de Andres (Norte) → 404 NO_ENCONTRADO', async () => {
    esperarError(await leer(CENTRO, PROPIETARIO, { barberoId: ANDRES }), 404, 'NO_ENCONTRADO');
    await control();
  });

  it('PO-06: no trae filas de Norte, y Norte solo ve las suyas', async () => {
    expect((await leerBien()).every((f) => f.barberoId !== ANDRES)).toBe(true);
    const deNorte = await leerBien(PROPIETARIA_NORTE, {}, NORTE);
    expect(deNorte).toEqual(await filasEnBase(NORTE));
  });

  it.each([
    ['PO-07, D-18: un cliente sin membresia', CLIENTE],
    ['PO-06: la propietaria de Norte', PROPIETARIA_NORTE],
    ['PO-06: el barbero de Norte', USUARIO_ANDRES],
  ])('%s en Centro → 404 NO_ENCONTRADO', async (_caso, usuarioId) => {
    esperarError(await leer(CENTRO, usuarioId), 404, 'NO_ENCONTRADO');
    await control();
  });

  it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
    esperarError(
      await request(app).get(`${RUTA}/${CENTRO}/horarios`),
      401,
      'AUTENTICACION_REQUERIDA',
    );
    await control();
  });

  it('un parametro extra → 422 DATOS_INVALIDOS', async () => {
    const respuesta = await leer(CENTRO, PROPIETARIO, { otro: 'x' });

    esperarError(respuesta, 422, 'DATOS_INVALIDOS');
    expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
    await control();
  });
});
