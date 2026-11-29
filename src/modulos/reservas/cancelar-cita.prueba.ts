// Cancelar cita, PATCH /api/v1/citas/:id/cancelar (T3.5, RES-10, RN-13, RN-15, RN-16, RN-17,
// HU-RES-02, PO-06, PO-08, PO-09).
// Especificacion: docs/especificaciones/reservas.md (Modelo: estados; Contratos: PATCH cancelar y
// <cita>; Criterios PO-08, PO-09, PO-06) y docs/errores.md.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import type { EstadoCita } from '../../generado/prisma/client';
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
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro
const ANDRES = IDS_PRUEBA.perfilBarberoOtra; // Norte
const CORTE = IDS_PRUEBA.servicioCorte; // Centro, 30 min
const CORTE_NORTE = IDS_PRUEBA.servicioOtra; // Norte, 30 min
const CLIENTE = IDS_PRUEBA.cliente;
// Segunda clienta: no puede cancelar las citas del cliente ni el cliente las suyas (PO-06).
const ANA = idPrueba(107);
// Telefono que crearBarberiaDePrueba pone a las dos barberias.
const TELEFONO_BARBERIA = '042345678';

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const HOY = '2026-12-01';
const MANANA = '2026-12-02';
const GUAYAQUIL = '-05:00';
const MINUTO = 60_000;

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00${GUAYAQUIL}`);
}
const AHORA = local(HOY, '10:00');
// Con AHORA a las 10:00, las 12:00 de hoy quedan a 120 minutos exactos (RN-13).
const A_LAS_DOCE = local(HOY, '12:00');
const antesDe = (instante: Date, minutos: number) =>
  new Date(instante.getTime() - minutos * MINUTO);

// Cada prueba sale de una IP distinta para no llegar al limite global de solicitudes de app.ts.
let numeroPrueba = 0;
let ip = '10.2.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

let numeroClave = 0;
const nuevaClave = () => idPrueba(810_000 + ++numeroClave);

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

function pedirCancelar(id: string, cuerpo?: unknown, usuarioId: string = CLIENTE) {
  const solicitud = request(app)
    .patch(`${RUTA}/${id}/cancelar`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return cuerpo === undefined ? solicitud : solicitud.send(cuerpo as object);
}
// Exige 200 primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function cancelar(id: string, cuerpo?: unknown, usuarioId: string = CLIENTE) {
  const respuesta = await pedirCancelar(id, cuerpo, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Record<string, unknown>;
}
// Control para los casos 404: el cliente cancela una cita suya de manana, asi la prueba no pasa
// mientras la ruta no exista.
async function control() {
  await cancelar(await cita(local(MANANA, '15:00')));
}

function reservar(datos: Record<string, unknown>, usuarioId: string) {
  return request(app)
    .post(RUTA)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(datos);
}
const reservaDeCarlos = (iniciaEn: Date) => ({
  barberiaId: CENTRO,
  servicioId: CORTE,
  barberoId: CARLOS,
  iniciaEn: iniciaEn.toISOString(),
  claveIdempotencia: nuevaClave(),
});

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

const leerCita = (id: string) => baseDatos.cita.findUniqueOrThrow({ where: { id } });
const auditoriasDe = (id: string) =>
  baseDatos.registroAuditoria.findMany({ where: { entidadId: id } });

// La cita no cambio: sigue en su estado, sin datos de cancelacion y sin registro de auditoria.
async function esperarSinCambios(id: string, estado: EstadoCita) {
  const fila = await leerCita(id);
  expect(fila.estado).toBe(estado);
  if (estado !== 'CANCELADA') {
    expect(fila.canceladaPorId).toBeNull();
    expect(fila.canceladaEn).toBeNull();
    expect(fila.motivoCancelacion).toBeNull();
  }
  expect(await auditoriasDe(id)).toHaveLength(0);
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroClave = 0;
  numeroPrueba += 1;
  ip = `10.2.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  // Centro (propietario; Carlos) y Norte (propietaria otra; Andres), publicadas; mas el cliente.
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  // D-31: Carlos necesita horario propio para que POST /citas pueda volver a tomar el horario (RN-15).
  await crearHorarioDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: CARLOS,
    inicioPausa: '13:00',
    finPausa: '14:00',
  });
  await baseDatos.barberia.updateMany({ data: { minutosMinCancelacion: 120 } });
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
});

describe('HU-RES-02, RES-10: el cliente cancela su cita', () => {
  it('PO-08, RN-13: a 120 min exactos responde 200 { datos } CANCELADA con motivo, cuando y puedeCancelar falso', async () => {
    const id = await cita(A_LAS_DOCE);

    const datos = await cancelar(id, { motivo: 'Me surgio un viaje' });

    expect(datos).toMatchObject({
      id,
      estado: 'CANCELADA',
      canceladaEn: AHORA.toISOString(),
      motivoCancelacion: 'Me surgio un viaje',
      puedeCancelar: false,
      iniciaEn: A_LAS_DOCE.toISOString(),
      barberia: { id: CENTRO, telefono: TELEFONO_BARBERIA },
      barbero: { id: CARLOS },
      servicio: { id: CORTE },
    });
  });

  it('PO-08, RN-17: guarda canceladaPorId (el cliente), canceladaEn (ahora) y motivoCancelacion', async () => {
    const id = await cita(A_LAS_DOCE);

    await cancelar(id, { motivo: 'Me surgio un viaje' });

    const fila = await leerCita(id);
    expect(fila.estado).toBe('CANCELADA');
    expect(fila.canceladaPorId).toBe(CLIENTE);
    expect(fila.canceladaEn).toEqual(AHORA);
    expect(fila.motivoCancelacion).toBe('Me surgio un viaje');
  });

  it('RN-17, CU-08: audita la cancelacion una vez con el cliente como actor y la barberia', async () => {
    const id = await cita(A_LAS_DOCE);

    await cancelar(id, { motivo: 'Me surgio un viaje' });

    const registros = await auditoriasDe(id);
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      barberiaId: CENTRO,
      actorId: CLIENTE,
      tipoEntidad: 'Cita',
      entidadId: id,
    });
  });

  it('RN-13: una PENDIENTE (anticipo vigente) a 120 min tambien se cancela', async () => {
    const id = await cita(A_LAS_DOCE, {
      estado: 'PENDIENTE',
      anticipoVenceEn: local(HOY, '10:15'),
    });

    const datos = await cancelar(id);

    expect(datos.estado).toBe('CANCELADA');
    expect((await leerCita(id)).estado).toBe('CANCELADA');
  });

  it('RN-13: el plazo sale de minutosMinCancelacion de la barberia de la cita (Norte 60: a 60 min se permite)', async () => {
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { minutosMinCancelacion: 60 } });
    const id = await citaEnNorte(local(HOY, '11:00'));

    const datos = await cancelar(id);

    expect(datos).toMatchObject({ estado: 'CANCELADA', barberia: { id: NORTE } });
  });

  it('cancela una cita del cliente en otra barberia (Norte) igual que en Centro', async () => {
    const id = await citaEnNorte(local(MANANA, '16:00'));

    await cancelar(id, { motivo: 'Cambio de planes' });

    const fila = await leerCita(id);
    expect(fila.estado).toBe('CANCELADA');
    expect(fila.canceladaPorId).toBe(CLIENTE);
    expect(await auditoriasDe(id)).toHaveLength(1);
  });
});

describe('RES-10: motivo opcional', () => {
  it('sin cuerpo cancela y guarda motivoCancelacion null', async () => {
    const id = await cita(A_LAS_DOCE);

    const datos = await cancelar(id);

    expect(datos.motivoCancelacion).toBeNull();
    expect((await leerCita(id)).motivoCancelacion).toBeNull();
  });

  it('con cuerpo vacio {} cancela y guarda motivoCancelacion null', async () => {
    const id = await cita(A_LAS_DOCE);

    const datos = await cancelar(id, {});

    expect(datos.motivoCancelacion).toBeNull();
    expect((await leerCita(id)).motivoCancelacion).toBeNull();
  });

  it.each([
    ['vacio', ''],
    ['solo espacios', '   '],
  ])('un motivo %s se guarda como null', async (_nombre, motivo) => {
    const id = await cita(A_LAS_DOCE);

    const datos = await cancelar(id, { motivo });

    expect(datos.motivoCancelacion).toBeNull();
    expect((await leerCita(id)).motivoCancelacion).toBeNull();
  });

  it('recorta los espacios del motivo y admite 200 caracteres', async () => {
    const primera = await cita(A_LAS_DOCE);
    const segunda = await cita(local(MANANA, '10:00'));
    const largo = 'm'.repeat(200);

    expect((await cancelar(primera, { motivo: '  Viaje  ' })).motivoCancelacion).toBe('Viaje');
    expect((await cancelar(segunda, { motivo: largo })).motivoCancelacion).toBe(largo);
    expect((await leerCita(segunda)).motivoCancelacion).toBe(largo);
  });
});

describe('DATOS_INVALIDOS: cuerpo de PATCH cancelar', () => {
  it.each([
    ['motivo de 201 caracteres', { motivo: 'm'.repeat(201) }],
    ['motivo que no es texto', { motivo: 123 }],
    ['motivo con un caracter de control', { motivo: 'Viaje\u0007' }],
    ['motivo con salto de linea', { motivo: 'Viaje\nlargo' }],
    ['motivo con un caracter de formato (U+202E)', { motivo: 'Viaje‮ojeje' }],
    ['un campo extra', { motivo: 'Viaje', estado: 'COMPLETADA' }],
    ['solo un campo extra', { canceladaPorId: IDS_PRUEBA.propietario }],
  ])('%s responde 422 DATOS_INVALIDOS y la cita sigue CONFIRMADA', async (_nombre, cuerpo) => {
    const id = await cita(A_LAS_DOCE);

    esperarInvalido(await pedirCancelar(id, cuerpo));
    await esperarSinCambios(id, 'CONFIRMADA');
  });
});

describe('PO-08, RN-13: plazo minimo de cancelacion', () => {
  it('PO-08: a 119 min responde 409 CANCELACION_TARDIA con el telefono de la barberia en detalles', async () => {
    const id = await cita(A_LAS_DOCE);
    fijarAhora(local(HOY, '10:01'));

    const respuesta = await pedirCancelar(id, { motivo: 'Tarde' });

    esperarError(respuesta, 409, 'CANCELACION_TARDIA');
    expect(respuesta.body.error.detalles).toMatchObject({ telefono: TELEFONO_BARBERIA });
  });

  it('PO-08: tras CANCELACION_TARDIA la cita sigue CONFIRMADA, sin datos de cancelacion ni auditoria', async () => {
    const id = await cita(A_LAS_DOCE);
    fijarAhora(local(HOY, '10:01'));

    esperarError(await pedirCancelar(id, { motivo: 'Tarde' }), 409, 'CANCELACION_TARDIA');

    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('RN-13: a 119 min y 59 s (un segundo dentro del limite) tambien es CANCELACION_TARDIA', async () => {
    const id = await cita(A_LAS_DOCE);
    fijarAhora(new Date(AHORA.getTime() + 1_000));

    esperarError(await pedirCancelar(id), 409, 'CANCELACION_TARDIA');
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('RN-13: una PENDIENTE a 119 min tambien es CANCELACION_TARDIA', async () => {
    const id = await cita(A_LAS_DOCE, {
      estado: 'PENDIENTE',
      anticipoVenceEn: local(HOY, '10:15'),
    });
    fijarAhora(local(HOY, '10:01'));

    esperarError(await pedirCancelar(id), 409, 'CANCELACION_TARDIA');
    await esperarSinCambios(id, 'PENDIENTE');
  });

  it('RN-13: una cita CONFIRMADA que ya empezo o paso es CANCELACION_TARDIA', async () => {
    const empezada = await cita(antesDe(AHORA, 10));
    const pasada = await cita(local('2026-11-30', '10:00'));

    esperarError(await pedirCancelar(empezada), 409, 'CANCELACION_TARDIA');
    esperarError(await pedirCancelar(pasada), 409, 'CANCELACION_TARDIA');
    await esperarSinCambios(empezada, 'CONFIRMADA');
    await esperarSinCambios(pasada, 'CONFIRMADA');
  });

  it('RN-13: la CANCELACION_TARDIA de Norte trae el telefono de Norte', async () => {
    // Distinto del telefono por defecto de los usuarios de prueba (0991234567): asi no pasa si
    // la respuesta trajera el telefono del cliente.
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { telefono: '0987654321' } });
    const id = await citaEnNorte(local(HOY, '11:00'));

    const respuesta = await pedirCancelar(id);

    esperarError(respuesta, 409, 'CANCELACION_TARDIA');
    expect(respuesta.body.error.detalles).toMatchObject({ telefono: '0987654321' });
  });
});

describe('PO-09, RN-16: estados finales', () => {
  it('PO-09: cancelar de nuevo una cita CANCELADA responde 409 TRANSICION_INVALIDA y no la cambia', async () => {
    const id = await cita(A_LAS_DOCE);
    await cancelar(id, { motivo: 'Primera' });
    const antes = await leerCita(id);

    esperarError(await pedirCancelar(id, { motivo: 'Segunda' }), 409, 'TRANSICION_INVALIDA');

    const despues = await leerCita(id);
    expect(despues.estado).toBe('CANCELADA');
    expect(despues.motivoCancelacion).toBe('Primera');
    expect(despues.canceladaEn).toEqual(antes.canceladaEn);
    expect(await auditoriasDe(id)).toHaveLength(1);
  });

  it.each<EstadoCita>(['CANCELADA', 'COMPLETADA', 'AUSENTE'])(
    'RN-16: una cita %s responde 409 TRANSICION_INVALIDA y no se audita',
    async (estado) => {
      await control();
      const id = await cita(local(MANANA, '10:00'), { estado });

      esperarError(await pedirCancelar(id), 409, 'TRANSICION_INVALIDA');
      await esperarSinCambios(id, estado);
    },
  );
});

describe('Orden de validacion: propiedad, estado, plazo', () => {
  it('estado antes que plazo: una CANCELADA a 30 min responde TRANSICION_INVALIDA, no CANCELACION_TARDIA', async () => {
    await control();
    const id = await cita(local(HOY, '10:30'), { estado: 'CANCELADA' });

    esperarError(await pedirCancelar(id), 409, 'TRANSICION_INVALIDA');
  });

  it('estado antes que plazo: una COMPLETADA de ayer responde TRANSICION_INVALIDA', async () => {
    await control();
    const id = await cita(local('2026-11-30', '10:00'), { estado: 'COMPLETADA' });

    esperarError(await pedirCancelar(id), 409, 'TRANSICION_INVALIDA');
  });

  it('propiedad antes que estado: una cita CANCELADA de Ana responde NO_ENCONTRADO al cliente', async () => {
    await control();
    const id = await cita(local(MANANA, '10:00'), { clienteId: ANA, estado: 'CANCELADA' });

    esperarNoEncontrado(await pedirCancelar(id));
  });

  it('propiedad antes que plazo: una cita de Ana a 30 min responde NO_ENCONTRADO al cliente', async () => {
    await control();
    const id = await cita(local(HOY, '10:30'), { clienteId: ANA });

    esperarNoEncontrado(await pedirCancelar(id));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('un cuerpo invalido responde 422 aunque la cita este fuera de plazo (validacion antes que el plazo)', async () => {
    const tarde = await cita(local(HOY, '10:30'));

    esperarInvalido(await pedirCancelar(tarde, { motivo: 'm'.repeat(201) }));
  });
});

describe('RN-15: el horario cancelado queda libre al instante', () => {
  it('PO-08, RN-15: tras cancelar a las 12:00 con Carlos, Ana reserva el mismo horario con POST /citas (201)', async () => {
    const id = await cita(A_LAS_DOCE);
    esperarError(await reservar(reservaDeCarlos(A_LAS_DOCE), ANA), 409, 'HORARIO_OCUPADO');

    await cancelar(id);
    const respuesta = await reservar(reservaDeCarlos(A_LAS_DOCE), ANA);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(respuesta.body.datos).toMatchObject({
      estado: 'CONFIRMADA',
      iniciaEn: A_LAS_DOCE.toISOString(),
      barbero: { id: CARLOS },
    });
    const activas = await baseDatos.cita.findMany({
      where: { perfilBarberoId: CARLOS, estado: { in: ['PENDIENTE', 'CONFIRMADA'] } },
    });
    expect(activas).toHaveLength(1);
    expect(activas[0]!.clienteId).toBe(ANA);
  });

  it('RN-15: el propio cliente puede volver a reservar el horario que cancelo', async () => {
    const id = await cita(A_LAS_DOCE);

    await cancelar(id);
    const respuesta = await reservar(reservaDeCarlos(A_LAS_DOCE), CLIENTE);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(respuesta.body.datos.id).not.toBe(id);
  });
});

describe('RN-17, RES-10: cancelaciones simultaneas', () => {
  const OPCIONES_LENTAS = 60_000;

  it(
    '10 PATCH cancelar simultaneos del cliente: un 200, 9 TRANSICION_INVALIDA y un solo registro de auditoria',
    async () => {
      const id = await cita(A_LAS_DOCE);

      const respuestas = await Promise.all(
        Array.from({ length: 10 }, (_v, n) => pedirCancelar(id, { motivo: `Intento ${n}` })),
      );

      const detalle = JSON.stringify(respuestas.map((r) => [r.status, r.body.error?.codigo]));
      expect(
        respuestas.filter((r) => r.status === 200),
        detalle,
      ).toHaveLength(1);
      const rechazadas = respuestas.filter((r) => r.body.error?.codigo === 'TRANSICION_INVALIDA');
      expect(rechazadas, detalle).toHaveLength(9);
      expect(rechazadas.every((r) => r.status === 409)).toBe(true);
      const ganadora = respuestas.find((r) => r.status === 200)!.body.datos;
      const fila = await leerCita(id);
      expect(fila.estado).toBe('CANCELADA');
      expect(fila.motivoCancelacion).toBe(ganadora.motivoCancelacion);
      expect(await auditoriasDe(id)).toHaveLength(1);
    },
    OPCIONES_LENTAS,
  );
});

describe('PO-06, SEG-02: cita ajena, de otra barberia o inexistente', () => {
  // Cada 404 compara contra un control en 200 para no pasar mientras la ruta no exista.
  it('PO-06: la cita de Ana responde 404 al cliente, igual que una inexistente, y no se cancela', async () => {
    await control();
    const deAna = await cita(local(MANANA, '11:00'), { clienteId: ANA });

    const ajena = await pedirCancelar(deAna, { motivo: 'No es mia' });
    const inexistente = await pedirCancelar(idPrueba(999_999), { motivo: 'No es mia' });

    esperarNoEncontrado(ajena);
    esperarNoEncontrado(inexistente);
    expect(ajena.body).toEqual(inexistente.body);
    await esperarSinCambios(deAna, 'CONFIRMADA');
  });

  it('PO-06: la cita del cliente en Norte responde 404 a la propietaria y al barbero de Centro (otra barberia) y a Ana', async () => {
    await control();
    const id = await citaEnNorte(local(MANANA, '16:00'));

    esperarNoEncontrado(await pedirCancelar(id, undefined, IDS_PRUEBA.propietario));
    esperarNoEncontrado(await pedirCancelar(id, undefined, IDS_PRUEBA.barbero));
    esperarNoEncontrado(await pedirCancelar(id, undefined, ANA));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('PO-06: la cita del cliente en Centro responde 404 a la propietaria y al barbero de Norte (otra barberia)', async () => {
    await control();
    const id = await cita(local(MANANA, '10:00'));

    esperarNoEncontrado(await pedirCancelar(id, undefined, IDS_PRUEBA.propietarioOtra));
    esperarNoEncontrado(await pedirCancelar(id, undefined, IDS_PRUEBA.barberoOtra));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('PO-06: el propietario y el barbero de Centro no cancelan por esta ruta la cita del cliente en Centro (propiedad = clienteId; personal: etapa 4)', async () => {
    await control();
    const id = await cita(local(MANANA, '10:00'));

    esperarNoEncontrado(await pedirCancelar(id, { motivo: 'Cierre' }, IDS_PRUEBA.propietario));
    esperarNoEncontrado(await pedirCancelar(id, { motivo: 'Cierre' }, IDS_PRUEBA.barbero));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('una cita inexistente responde 404 NO_ENCONTRADO', async () => {
    await control();

    esperarNoEncontrado(await pedirCancelar(idPrueba(999_999)));
  });

  it.each(['no-es-uuid', '123', '00000000-0000-4000-8000-00000000020Z'])(
    'un id que no es UUID (%s) responde NO_ENCONTRADO y no DATOS_INVALIDOS',
    async (idInvalido) => {
      await control();

      esperarNoEncontrado(await pedirCancelar(idInvalido));
    },
  );
});

describe('AUTENTICACION_REQUERIDA', () => {
  it('sin token responde 401 AUTENTICACION_REQUERIDA y la cita sigue CONFIRMADA', async () => {
    const id = await cita(A_LAS_DOCE);

    const respuesta = await request(app)
      .patch(`${RUTA}/${id}/cancelar`)
      .set('X-Forwarded-For', ip)
      .send({ motivo: 'Viaje' });

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('con un token invalido responde 401 AUTENTICACION_REQUERIDA', async () => {
    const id = await cita(A_LAS_DOCE);

    const respuesta = await request(app)
      .patch(`${RUTA}/${id}/cancelar`)
      .set('X-Forwarded-For', ip)
      .set({ Authorization: 'Bearer no-es-un-jwt' })
      .send({});

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
  });
});

describe('§10.7: documentacion de PATCH /citas/:id/cancelar', () => {
  it('GET /api/v1/documentacion incluye PATCH /citas/{id}/cancelar con token y 200, 401, 404, 409 y 422', async () => {
    const { body } = await request(app).get('/api/v1/documentacion');

    const operacion = body.paths['/citas/{id}/cancelar']?.patch;
    expect(operacion).toBeDefined();
    expect(Object.keys(operacion.responses)).toEqual(
      expect.arrayContaining(['200', '401', '404', '409', '422']),
    );
    expect(operacion.security).toEqual([{ bearer: [] }]);
  });
});
