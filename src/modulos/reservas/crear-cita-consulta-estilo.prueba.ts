// Reservar una recomendacion del asesor (T5.8, IA-05, RES-13, D-37, SEG-02): POST /api/v1/citas
// acepta `consultaEstiloId` opcional (UUID). Debe ser una ConsultaEstilo del mismo usuario y de la
// misma barberia, si no NO_ENCONTRADO y no se crea la cita; al crear la cita se guarda
// ConsultaEstilo.citaId solo si estaba nulo (la consulta se vincula con la primera cita).
// Especificacion: docs/especificaciones/asesor.md (Contratos, criterio IA-05), docs/decisiones.md (D-37).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { reiniciarLimites } from '../../compartido/limites';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import { crearConsultaEstiloDePrueba } from '../../pruebas/asesor-estilo';
import {
  crearCitaDePrueba,
  crearHorarioDePrueba,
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
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro: Corte clasico y Barba
const CORTE = IDS_PRUEBA.servicioCorte;
const CLIENTE = IDS_PRUEBA.cliente;
const ANA = idPrueba(107);

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const HOY = '2026-12-01';
const MIERCOLES = '2026-12-02';

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00-05:00`);
}
const iso = (fecha: string, hora: string) => local(fecha, hora).toISOString();

let numeroClave = 0;
const nuevaClave = () => idPrueba(800_000 + ++numeroClave);

type Cuerpo = Record<string, unknown>;

// Reserva valida por defecto: Carlos, Corte clasico, manana miercoles 10:00 locales, en Centro.
function cuerpo(cambios: Cuerpo = {}): Cuerpo {
  return {
    barberiaId: CENTRO,
    servicioId: CORTE,
    barberoId: CARLOS,
    iniciaEn: iso(MIERCOLES, '10:00'),
    claveIdempotencia: nuevaClave(),
    ...cambios,
  };
}

function reservar(datos: Cuerpo, usuarioId: string = CLIENTE) {
  return request(app)
    .post(RUTA)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(datos);
}

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}

const consultaDe = (usuarioId: string, barberiaId: string) =>
  crearConsultaEstiloDePrueba({
    usuarioId,
    barberiaId,
    creadoEn: local(HOY, '09:30'),
    recomendaciones: [{ servicioId: CORTE, motivo: 'Encaja con tu rostro ovalado' }],
  });

const citaIdDe = async (consultaId: string) =>
  (await baseDatos.consultaEstilo.findUniqueOrThrow({ where: { id: consultaId } })).citaId;

// Control: la misma reserva sin consultaEstiloId funciona, asi un 404 no pasa por falta de ruta.
async function esperarQueSinConsultaSeCrea() {
  const respuesta = await reservar(cuerpo());
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
}

beforeEach(async () => {
  numeroClave = 0;
  reiniciarLimites();
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  // D-31: sin horario propio el barbero no trabaja.
  await crearHorarioDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: CARLOS,
    inicioPausa: '13:00',
    finPausa: '14:00',
  });
  fijarAhora(local(HOY, '10:00'));
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('IA-05, RES-13, D-37: POST /api/v1/citas con consultaEstiloId', () => {
  it('IA-05: con una consulta del cliente en la misma barberia responde 201 { datos } y guarda ConsultaEstilo.citaId', async () => {
    const consulta = await consultaDe(CLIENTE, CENTRO);

    const respuesta = await reservar(cuerpo({ consultaEstiloId: consulta.id }));

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    expect(respuesta.body.datos).toMatchObject({
      id: expect.any(String),
      estado: 'CONFIRMADA',
      barberia: { id: CENTRO },
      servicio: { id: CORTE },
      barbero: { id: CARLOS },
    });
    const citas = await baseDatos.cita.findMany();
    expect(citas).toHaveLength(1);
    expect(citas[0]!.id).toBe(respuesta.body.datos.id);
    expect(await citaIdDe(consulta.id)).toBe(respuesta.body.datos.id);
  });

  it('IA-05: acepta el UUID de la consulta en mayusculas', async () => {
    const consulta = await consultaDe(CLIENTE, CENTRO);

    const respuesta = await reservar(cuerpo({ consultaEstiloId: consulta.id.toUpperCase() }));

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(await citaIdDe(consulta.id)).toBe(respuesta.body.datos.id);
  });

  it('D-37: sin consultaEstiloId todo sigue igual: 201 y las consultas del cliente no cambian', async () => {
    const consulta = await consultaDe(CLIENTE, CENTRO);

    const respuesta = await reservar(cuerpo());

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(await citaIdDe(consulta.id)).toBeNull();
  });

  it('D-37: si la consulta ya tiene cita, la nueva cita se crea y citaId conserva la primera', async () => {
    const consulta = await consultaDe(CLIENTE, CENTRO);
    const primera = await reservar(cuerpo({ consultaEstiloId: consulta.id }));
    expect(primera.status, JSON.stringify(primera.body)).toBe(201);

    const segunda = await reservar(
      cuerpo({ consultaEstiloId: consulta.id, iniciaEn: iso(MIERCOLES, '15:00') }),
    );

    expect(segunda.status, JSON.stringify(segunda.body)).toBe(201);
    expect(segunda.body.datos.id).not.toBe(primera.body.datos.id);
    expect(await baseDatos.cita.count()).toBe(2);
    expect(await citaIdDe(consulta.id)).toBe(primera.body.datos.id);
  });

  it('D-37: una consulta vinculada a una cita ya cancelada tampoco cambia', async () => {
    const consulta = await consultaDe(CLIENTE, CENTRO);
    const anterior = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: local(MIERCOLES, '15:00'),
      clienteId: CLIENTE,
      estado: 'CANCELADA',
    });
    await baseDatos.consultaEstilo.update({
      where: { id: consulta.id },
      data: { citaId: anterior.id },
    });

    const respuesta = await reservar(cuerpo({ consultaEstiloId: consulta.id }));

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(await citaIdDe(consulta.id)).toBe(anterior.id);
  });

  it('D-37: si la reserva falla (HORARIO_OCUPADO), citaId sigue nulo', async () => {
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: local(MIERCOLES, '10:00'),
      clienteId: ANA,
    });
    const consulta = await consultaDe(CLIENTE, CENTRO);

    const respuesta = await reservar(cuerpo({ consultaEstiloId: consulta.id }));

    esperarError(respuesta, 409, 'HORARIO_OCUPADO');
    expect(await citaIdDe(consulta.id)).toBeNull();
  });

  it('D-48: una consulta sin barberia (barberiaId = null) se acepta en cualquier barberia del cliente', async () => {
    const consultaApp = await crearConsultaEstiloDePrueba({
      usuarioId: CLIENTE,
      barberiaId: null,
      creadoEn: local(HOY, '09:30'),
      recomendaciones: [{ codigoEstilo: 'fade', motivo: 'Equilibra tu rostro' }],
    });

    const respuesta = await reservar(cuerpo({ consultaEstiloId: consultaApp.id }));

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(await citaIdDe(consultaApp.id)).toBe(respuesta.body.datos.id);
  });

  it('D-48, SEG-02: una consulta sin barberia de otro usuario sigue respondiendo 404', async () => {
    const consultaDeAna = await crearConsultaEstiloDePrueba({
      usuarioId: ANA,
      barberiaId: null,
      creadoEn: local(HOY, '09:30'),
      recomendaciones: [{ codigoEstilo: 'fade', motivo: 'Equilibra tu rostro' }],
    });

    const respuesta = await reservar(cuerpo({ consultaEstiloId: consultaDeAna.id }));

    esperarError(respuesta, 404, 'NO_ENCONTRADO');
    expect(await citaIdDe(consultaDeAna.id)).toBeNull();
  });
});

describe('SEG-02, D-37: consultaEstiloId ajeno o inexistente responde NO_ENCONTRADO', () => {
  it('IA-05: con la consulta de otro usuario en la misma barberia responde 404 y no se crea la cita', async () => {
    const consultaDeAna = await consultaDe(ANA, CENTRO);

    const respuesta = await reservar(cuerpo({ consultaEstiloId: consultaDeAna.id }));

    esperarError(respuesta, 404, 'NO_ENCONTRADO');
    expect(await baseDatos.cita.count()).toBe(0);
    expect(await citaIdDe(consultaDeAna.id)).toBeNull();
    await esperarQueSinConsultaSeCrea();
  });

  it('SEG-02: con una consulta propia hecha en otra barberia (B) responde 404 y no se crea la cita', async () => {
    const consultaEnNorte = await consultaDe(CLIENTE, NORTE);

    const respuesta = await reservar(cuerpo({ consultaEstiloId: consultaEnNorte.id }));

    esperarError(respuesta, 404, 'NO_ENCONTRADO');
    expect(await baseDatos.cita.count()).toBe(0);
    expect(await citaIdDe(consultaEnNorte.id)).toBeNull();
    await esperarQueSinConsultaSeCrea();
  });

  it('D-37: con un UUID que no es de ninguna consulta responde 404 y no se crea la cita', async () => {
    const respuesta = await reservar(cuerpo({ consultaEstiloId: idPrueba(999_999) }));

    esperarError(respuesta, 404, 'NO_ENCONTRADO');
    expect(await baseDatos.cita.count()).toBe(0);
    await esperarQueSinConsultaSeCrea();
  });

  it('D-37: con el id de una cita (no de una consulta) responde 404', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: local(MIERCOLES, '15:00'),
      clienteId: CLIENTE,
    });

    const respuesta = await reservar(cuerpo({ consultaEstiloId: cita.id }));

    esperarError(respuesta, 404, 'NO_ENCONTRADO');
    expect(await baseDatos.cita.count()).toBe(1);
    await esperarQueSinConsultaSeCrea();
  });
});

describe('§11.5, D-37: validacion de consultaEstiloId', () => {
  it.each([
    ['un texto que no es UUID', 'no-es-uuid'],
    ['un numero', 123],
    ['vacio', ''],
  ])(
    'con %s responde 422 DATOS_INVALIDOS y no se crea la cita',
    async (_caso, consultaEstiloId) => {
      const respuesta = await reservar(cuerpo({ consultaEstiloId }));

      esperarError(respuesta, 422, 'DATOS_INVALIDOS');
      expect(respuesta.body.error.detalles).toEqual(
        expect.arrayContaining([expect.objectContaining({ campo: 'consultaEstiloId' })]),
      );
      expect(await baseDatos.cita.count()).toBe(0);
      await esperarQueSinConsultaSeCrea();
    },
  );

  it('SEG-02: sin token responde 401 AUTENTICACION_REQUERIDA y la consulta no cambia', async () => {
    const consulta = await consultaDe(CLIENTE, CENTRO);

    const respuesta = await request(app)
      .post(RUTA)
      .send(cuerpo({ consultaEstiloId: consulta.id }));

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
    expect(await baseDatos.cita.count()).toBe(0);
    expect(await citaIdDe(consulta.id)).toBeNull();
  });
});
