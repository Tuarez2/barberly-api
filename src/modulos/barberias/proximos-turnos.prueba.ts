// Próximos turnos de los barberos, GET /barberias/:id/barberos/proximos-turnos (BUS-07, D-123, T10.188).
// Especificación: docs/especificaciones/busqueda.md (Próximos turnos) y la skill disponibilidad-horarios.
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { esquemaRespuestaProximosTurnos } from '../../compartido/contrato';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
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
const CARLOS = IDS_PRUEBA.perfilBarbero; // Corte clásico y Barba (30 min cada uno)
const ANDRES = IDS_PRUEBA.perfilBarberoOtra;
const CORTE = IDS_PRUEBA.servicioCorte;
const BARBA = IDS_PRUEBA.servicioBarba;
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const LARGO = idPrueba(404); // 120 min
const LUIS = idPrueba(303);
const MATEO = idPrueba(304);

// 2026-12-01 es martes (diaSemana 2); America/Guayaquil es UTC-5 todo el año.
const HOY = '2026-12-01';
const MANANA = '2026-12-02';
const GUAYAQUIL = '-05:00';
const local = (fecha: string, hora: string, desfase = GUAYAQUIL) =>
  new Date(`${fecha}T${hora}:00${desfase}`);
const iso = (fecha: string, hora: string) => local(fecha, hora).toISOString();

type Turnos = { barberoId: string; proximoTurno: string | null }[];

function pedir(consulta: Record<string, string> = {}, barberiaId = CENTRO, token?: string | null) {
  const peticion = request(app)
    .get(`${RUTA}/${barberiaId}/barberos/proximos-turnos`)
    .query(consulta);
  return token === null
    ? peticion
    : peticion.set(cabeceraDePrueba(tokenDePrueba(token ?? IDS_PRUEBA.cliente)));
}
async function turnos(
  consulta: Record<string, string> = {},
  barberiaId = CENTRO,
): Promise<Map<string, string | null>> {
  const respuesta = await pedir(consulta, barberiaId);
  expect(respuesta.status).toBe(200);
  return new Map(
    (respuesta.body.datos as Turnos).map((fila) => [fila.barberoId, fila.proximoTurno]),
  );
}

async function crearBarbero(
  perfilId: string,
  nombre: string,
  servicioIds: string[],
  conHorario = true,
) {
  const usuarioId = idPrueba(Number(perfilId.slice(-3)) + 200);
  await crearUsuarioDePrueba({
    id: usuarioId,
    nombre,
    correo: `${nombre.toLowerCase()}@barberly.test`,
  });
  await crearBarberoDePrueba({
    usuarioId,
    barberiaId: CENTRO,
    perfilId,
    nombreVisible: nombre,
    servicioIds,
  });
  if (conHorario) {
    await crearHorarioDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: perfilId,
      inicioPausa: '13:00',
      finPausa: '14:00',
    });
  }
}
async function crearServicioLargo() {
  await baseDatos.servicio.create({
    data: {
      id: LARGO,
      barberiaId: CENTRO,
      nombre: 'Tratamiento',
      precio: '20.00',
      duracionMinutos: 120,
      etiquetasEstilo: [],
    },
  });
  await baseDatos.servicioBarbero.create({
    data: { perfilBarberoId: CARLOS, servicioId: LARGO, barberiaId: CENTRO },
  });
}
const bloquearTodo = (desde: Date, hasta: Date) =>
  crearBloqueoDePrueba({ barberiaId: CENTRO, iniciaEn: desde, terminaEn: hasta });

beforeEach(async () => {
  await limpiarBase();
  // Centro (Carlos) y Norte (Andrés), horario general 09:00-19:00 con pausa 13:00-14:00 los 7 días.
  await escenarioBase();
  // D-31: sin horario propio el barbero no trabaja.
  await crearHorarioDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: CARLOS,
    inicioPausa: '13:00',
    finPausa: '14:00',
  });
  fijarAhora(local(HOY, '10:00')); // anticipación mínima por defecto: 30 min
});

afterEach(() => {
  restaurarAhora();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('BUS-07, D-123: primer turno de cada barbero', () => {
  it('hoy: el primer inicio libre tras la anticipación mínima, en ISO UTC', async () => {
    const respuesta = await pedir();

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({
      datos: [{ barberoId: CARLOS, proximoTurno: iso(HOY, '10:30') }],
      meta: { total: 1 },
    });
    expect(iso(HOY, '10:30')).toBe('2026-12-01T15:30:00.000Z');
  });

  it('mañana: sin horarios libres hoy, el primer inicio de mañana', async () => {
    fijarAhora(local(HOY, '18:50')); // 18:50 + 30 min pasa del cierre

    expect((await turnos()).get(CARLOS)).toBe(iso(MANANA, '09:00'));
  });

  it('sin turnos en los 7 días: null, aunque el día 8 esté libre', async () => {
    await bloquearTodo(local(HOY, '00:00'), local('2026-12-08', '00:00'));
    expect((await turnos()).get(CARLOS)).toBeNull();

    // El día 7 (2026-12-07) todavía cuenta.
    await baseDatos.bloqueo.deleteMany({ where: { barberiaId: CENTRO } });
    await bloquearTodo(local(HOY, '00:00'), local('2026-12-07', '00:00'));
    expect((await turnos()).get(CARLOS)).toBe(iso('2026-12-07', '09:00'));
  });

  it('RN-07: no pasa de diasMaxAnticipacion', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { diasMaxAnticipacion: 2 } });
    await bloquearTodo(local(HOY, '00:00'), local('2026-12-04', '00:00')); // hoy, mañana y pasado

    expect((await turnos()).get(CARLOS)).toBeNull(); // el 2026-12-04 libre ya está fuera de la ventana
  });

  it('RN-05: salta el descanso (13:00-14:00)', async () => {
    await bloquearTodo(local(HOY, '10:00'), local(HOY, '13:00'));

    expect((await turnos()).get(CARLOS)).toBe(iso(HOY, '14:00'));
  });

  it('RN-26: salta el bloqueo del barbero y también el de toda la barbería', async () => {
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      iniciaEn: local(HOY, '10:00'),
      terminaEn: local(HOY, '12:00'),
    });
    expect((await turnos()).get(CARLOS)).toBe(iso(HOY, '12:00'));

    await bloquearTodo(local(HOY, '12:00'), local(HOY, '17:00'));
    expect((await turnos()).get(CARLOS)).toBe(iso(HOY, '17:00'));
  });

  it('RN-04: salta las citas activas, pero no las canceladas', async () => {
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: local(HOY, '10:30'),
    });
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: local(HOY, '11:00'),
      estado: 'CANCELADA',
    });

    expect((await turnos()).get(CARLOS)).toBe(iso(HOY, '11:00'));
  });

  it('día cerrado: si hoy no hay horario general, el primer día abierto', async () => {
    await baseDatos.horarioAtencion.deleteMany({
      where: { barberiaId: CENTRO, perfilBarberoId: null, diaSemana: 2 },
    });

    expect((await turnos()).get(CARLOS)).toBe(iso(MANANA, '09:00'));
  });

  it('RN-06: respeta minutosMinAnticipacion', async () => {
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { minutosMinAnticipacion: 180 },
    });

    // 10:00 + 3 h = 13:00, dentro del descanso: el primer inicio es 14:00.
    expect((await turnos()).get(CARLOS)).toBe(iso(HOY, '14:00'));
  });

  it('con otra zona horaria: hoy, la pausa y la anticipación salen del reloj de la barbería', async () => {
    await baseDatos.barberia.update({
      where: { id: NORTE },
      data: { zonaHoraria: 'Europe/Madrid' },
    });
    await crearHorarioDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      inicioPausa: '13:00',
      finPausa: '14:00',
    });
    fijarAhora(new Date('2026-12-02T07:45:00Z')); // 08:45 en Madrid: el primer inicio es 09:15 de Madrid

    expect((await turnos({}, NORTE)).get(ANDRES)).toBe('2026-12-02T08:15:00.000Z');
  });
});

describe('D-123: duración según el servicio', () => {
  beforeEach(async () => {
    await crearServicioLargo();
    await crearBarbero(LUIS, 'Luis', [CORTE]);
    // Libre solo 10:30-11:30 (60 min) y desde las 14:00.
    await bloquearTodo(local(HOY, '11:30'), local(HOY, '14:00'));
  });

  it('con servicioId usa su duración: un servicio de 120 min no cabe en el hueco de 60', async () => {
    expect((await turnos({ servicioId: CORTE })).get(CARLOS)).toBe(iso(HOY, '10:30'));
    expect((await turnos({ servicioId: LARGO })).get(CARLOS)).toBe(iso(HOY, '14:00'));
  });

  it('el barbero que no ofrece el servicio devuelve null y el resto sigue', async () => {
    const mapa = await turnos({ servicioId: LARGO });

    expect(mapa.get(LUIS)).toBeNull();
    expect(mapa.get(CARLOS)).toBe(iso(HOY, '14:00'));
    expect((await turnos({ servicioId: BARBA })).get(LUIS)).toBeNull();
  });

  it('sin servicioId usa el servicio activo más corto de cada barbero', async () => {
    expect((await turnos()).get(CARLOS)).toBe(iso(HOY, '10:30')); // 30 min (Corte)

    // Un barbero que solo ofrece el servicio de 120 min no cabe en el hueco de 60.
    await crearBarbero(MATEO, 'Mateo', [LARGO]);
    expect((await turnos()).get(MATEO)).toBe(iso(HOY, '14:00'));
  });

  it('un servicio inactivo no cuenta para el más corto', async () => {
    await baseDatos.servicio.updateMany({
      where: { id: { in: [CORTE, BARBA] } },
      data: { activo: false },
    });

    expect((await turnos()).get(CARLOS)).toBe(iso(HOY, '14:00')); // solo queda el de 120 min
  });

  it('un servicio inexistente, ajeno o inactivo es 404 y mal formado, 422', async () => {
    const inexistente = '00000000-0000-4000-8000-0000000000ff';
    for (const servicioId of [inexistente, CORTE_NORTE]) {
      const respuesta = await pedir({ servicioId });
      expect(respuesta.status).toBe(404);
      expect(respuesta.body.error.codigo).toBe('NO_ENCONTRADO');
    }
    await baseDatos.servicio.update({ where: { id: LARGO }, data: { activo: false } });
    expect((await pedir({ servicioId: LARGO })).status).toBe(404);

    const malo = await pedir({ servicioId: 'no-es-uuid' });
    expect(malo.status).toBe(422);
    expect(malo.body.error.codigo).toBe('DATOS_INVALIDOS');
    expect((await pedir({ otro: '1' })).status).toBe(422);
  });
});

describe('D-123: coincide con /disponibilidad', () => {
  async function primerInicioDeDisponibilidad(fecha: string, servicioId: string) {
    const respuesta = await request(app)
      .get(`${RUTA}/${CENTRO}/disponibilidad`)
      .query({ servicioId, barberoId: CARLOS, fecha })
      .set(cabeceraDePrueba(tokenDePrueba(IDS_PRUEBA.cliente)));
    expect(respuesta.status).toBe(200);
    return (respuesta.body.datos.horarios as { iniciaEn: string }[])[0]?.iniciaEn;
  }

  it('el proximoTurno con servicioId es el primer inicio de /disponibilidad para ese servicio y barbero', async () => {
    await crearServicioLargo();
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: local(HOY, '10:30'),
    });
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      iniciaEn: local(HOY, '11:30'),
      terminaEn: local(HOY, '15:00'),
    });

    for (const servicioId of [CORTE, LARGO]) {
      const esperado = await primerInicioDeDisponibilidad(HOY, servicioId);
      expect(esperado).toBeDefined();
      expect((await turnos({ servicioId })).get(CARLOS)).toBe(esperado);
    }
    expect((await turnos({ servicioId: CORTE })).get(CARLOS)).toBe(iso(HOY, '11:00'));
    expect((await turnos({ servicioId: LARGO })).get(CARLOS)).toBe(iso(HOY, '15:00'));
  });

  it('cuando hoy no hay hueco, coincide con el primer inicio del primer día libre', async () => {
    await bloquearTodo(local(HOY, '00:00'), local(MANANA, '00:00'));
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: local(MANANA, '09:00'),
    });

    const esperado = await primerInicioDeDisponibilidad(MANANA, CORTE);
    expect(esperado).toBe(iso(MANANA, '09:30'));
    expect((await turnos({ servicioId: CORTE })).get(CARLOS)).toBe(esperado);
  });
});

describe('D-123: forma de la respuesta y consultas', () => {
  it('un elemento por barbero del listado público, en su orden, y solo barberoId y proximoTurno', async () => {
    await crearBarbero(LUIS, 'Luis', [CORTE]);
    await crearBarbero(MATEO, 'Mateo', [BARBA]);

    const respuesta = await pedir({}, CENTRO, null);
    const listado = await request(app).get(`${RUTA}/${CENTRO}/barberos`);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.map((fila: { barberoId: string }) => fila.barberoId)).toEqual(
      listado.body.datos.map((fila: { id: string }) => fila.id),
    );
    expect(Object.keys(respuesta.body).sort()).toEqual(['datos', 'meta']);
    for (const fila of respuesta.body.datos) {
      expect(Object.keys(fila).sort()).toEqual(['barberoId', 'proximoTurno']);
    }
    expect(respuesta.body.meta).toEqual({ total: 3 });
    expect(() => esquemaRespuestaProximosTurnos.parse(respuesta.body)).not.toThrow();
  });

  it('un barbero con la membresía inactiva no aparece', async () => {
    await crearBarbero(LUIS, 'Luis', [CORTE]);
    await baseDatos.membresia.updateMany({
      where: { perfilBarbero: { id: LUIS } },
      data: { estado: 'INACTIVO' },
    });

    const respuesta = await pedir();
    expect(respuesta.body.datos.map((fila: { barberoId: string }) => fila.barberoId)).toEqual([
      CARLOS,
    ]);
  });

  it('un barbero sin servicios activos no aparece', async () => {
    await crearBarbero(MATEO, 'Mateo', [BARBA]);
    await baseDatos.servicioBarbero.deleteMany({
      where: { perfilBarberoId: CARLOS, servicioId: BARBA },
    });
    await baseDatos.servicio.update({ where: { id: BARBA }, data: { activo: false } });

    const respuesta = await pedir();
    expect(respuesta.body.datos.map((fila: { barberoId: string }) => fila.barberoId)).toEqual([
      CARLOS,
    ]);
  });

  it('hace las mismas consultas con 1 barbero que con varios', async () => {
    const espias = [
      vi.spyOn(baseDatos.barberia, 'findFirst'),
      vi.spyOn(baseDatos.servicio, 'findFirst'),
      vi.spyOn(baseDatos.perfilBarbero, 'findMany'),
      vi.spyOn(baseDatos.horarioAtencion, 'findMany'),
      vi.spyOn(baseDatos.bloqueo, 'findMany'),
      vi.spyOn(baseDatos.cita, 'findMany'),
    ];
    const total = () => espias.reduce((suma, espia) => suma + espia.mock.calls.length, 0);
    const contar = async (consulta: Record<string, string>) => {
      espias.forEach((espia) => espia.mockClear());
      expect((await pedir(consulta)).status).toBe(200);
      return total();
    };

    const conUno = await contar({});
    const conUnoYServicio = await contar({ servicioId: CORTE });
    await crearBarbero(LUIS, 'Luis', [CORTE]);
    await crearBarbero(MATEO, 'Mateo', [CORTE, BARBA]);
    await crearBarbero(idPrueba(305), 'Nico', [BARBA]);
    espias.forEach((espia) => espia.mockClear());
    const conVarios = await contar({});
    const conVariosYServicio = await contar({ servicioId: CORTE });

    // barbería visible, barbería del cálculo, barberos, horarios, bloqueos y citas; y con servicio, el servicio.
    expect(conUno).toBe(6);
    expect(conVarios).toBe(conUno);
    expect(conUnoYServicio).toBe(7);
    expect(conVariosYServicio).toBe(conUnoYServicio);
  });
});

describe('D-115: acceso, pausa y visibilidad', () => {
  it('invitado y con sesión reciben lo mismo, sin caché', async () => {
    const invitado = await pedir({}, CENTRO, null);
    const sesion = await pedir();

    expect(invitado.status).toBe(200);
    expect(invitado.body).toEqual(sesion.body);
    expect(invitado.headers['cache-control']).toBe('private, no-store');
  });

  it('un token inválido nunca es invitado: 401', async () => {
    const respuesta = await request(app)
      .get(`${RUTA}/${CENTRO}/barberos/proximos-turnos`)
      .set('Authorization', 'Bearer basura');

    expect(respuesta.status).toBe(401);
    expect(respuesta.headers['cache-control']).toBe('private, no-store');
  });

  it('barbería pausada: todos null', async () => {
    await crearBarbero(LUIS, 'Luis', [CORTE]);
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { visibleParaClientes: false },
    });

    const respuesta = await pedir({}, CENTRO, null);
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos).toHaveLength(2);
    expect((respuesta.body.datos as Turnos).every((fila) => fila.proximoTurno === null)).toBe(true);
  });

  it('barbería sin publicar: 404 para el invitado y todos null para su propietario', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });

    expect((await pedir({}, CENTRO, null)).status).toBe(404);
    const propietario = await pedir({}, CENTRO, IDS_PRUEBA.propietario);
    expect(propietario.status).toBe(200);
    expect((propietario.body.datos as Turnos).every((fila) => fila.proximoTurno === null)).toBe(
      true,
    );
  });

  it('una barbería inexistente o ajena al servicio: 404; no mezcla barberías', async () => {
    expect((await pedir({}, '00000000-0000-4000-8000-0000000000ff')).status).toBe(404);
    expect((await pedir({}, 'no-es-uuid')).status).toBe(404);
    const norte = await turnos({}, NORTE);
    expect([...norte.keys()]).toEqual([ANDRES]);
  });
});
