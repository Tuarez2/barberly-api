// Cancelar una cita como personal, PATCH /api/v1/citas/:id/cancelar ampliado (T4.3, AGE-05, RN-14,
// RN-15, RN-16, RN-17, RN-AGE-A, RN-NOT-A, RN-NOT-B, D-18, D-30, D-41, PO-06, PO-09).
// Especificacion: docs/especificaciones/agenda.md (Contrato PATCH /citas/:id/cancelar; Criterios
// RN-14, RN-17, RN-16, PO-09). El cliente sigue con RN-13 y motivo opcional (cancelar-cita.prueba.ts).
// Fuera de esta tarea: el borrado del archivo de la foto (T4.11) y la devolucion del anticipo (RN-35).
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import type { EstadoCita } from '../../generado/prisma/client';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba as envio,
  instalarEnvioNotificacionesDePrueba,
} from '../../pruebas/envio-notificaciones';
import {
  crearBarberoDePrueba,
  crearCitaDePrueba,
  crearDispositivoPushDePrueba,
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
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const PROPIETARIO = IDS_PRUEBA.propietario; // Centro
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra;
// Companero de Carlos en Centro, no asignado a las citas de Carlos (D-41).
const USUARIO_LUIS = idPrueba(106);
const LUIS = idPrueba(303);
const ANA = idPrueba(107);

const T_CLIENTE = 'ExponentPushToken[cliente]';
const T_CARLOS = 'ExponentPushToken[carlos]';
const T_PROPIETARIO = 'ExponentPushToken[propietario]';

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const HOY = '2026-12-01';
const GUAYAQUIL = '-05:00';
const MINUTO = 60_000;

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00${GUAYAQUIL}`);
}
const AHORA = local(HOY, '10:00');
const MANANA = local('2026-12-02', '10:00');
const enMinutos = (minutos: number) => new Date(AHORA.getTime() + minutos * MINUTO);
const FOTO = (id: string) => `citas/${id}/referencia-${idPrueba(777)}.jpg`;

let numeroPrueba = 0;
let ip = '10.8.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let numeroClave = 0;
const nuevaClave = () => idPrueba(870_000 + ++numeroClave);

interface OpcionesCita {
  perfilBarberoId?: string;
  clienteId?: string | null;
  estado?: EstadoCita;
  anticipoVenceEn?: Date;
}

// Por defecto: cita del cliente en Centro con Carlos, CONFIRMADA y con foto de referencia.
async function cita(iniciaEn: Date = MANANA, opciones: OpcionesCita = {}) {
  const creada = await crearCitaDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: opciones.perfilBarberoId ?? CARLOS,
    servicioId: CORTE,
    clienteId: opciones.clienteId === undefined ? CLIENTE : opciones.clienteId,
    nombreCliente: opciones.clienteId === null ? 'Pedro Mora' : undefined,
    telefonoCliente: opciones.clienteId === null ? '0987654321' : undefined,
    iniciaEn,
    estado: opciones.estado,
    anticipoVenceEn: opciones.anticipoVenceEn,
  });
  await baseDatos.cita.update({
    where: { id: creada.id },
    data: { archivoFotoReferencia: FOTO(creada.id) },
  });
  return creada.id;
}

function pedirCancelar(id: string, cuerpo?: unknown, usuarioId: string = USUARIO_CARLOS) {
  const solicitud = request(app)
    .patch(`${RUTA}/${id}/cancelar`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return cuerpo === undefined ? solicitud : solicitud.send(cuerpo as object);
}
// Exige 200 primero: mientras el personal no pueda cancelar, el fallo muestra el 404.
async function cancelar(id: string, cuerpo: unknown, usuarioId: string = USUARIO_CARLOS) {
  const respuesta = await pedirCancelar(id, cuerpo, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Record<string, unknown>;
}
const ME_ENFERME = { motivo: 'Me enfermé' };

// Control para los casos 404: Carlos cancela una cita suya, asi la prueba no pasa mientras el
// personal no pueda cancelar.
async function control() {
  await cancelar(await cita(local('2026-12-03', '15:00')), { motivo: 'Control' });
}

function reservar(iniciaEn: Date, usuarioId: string) {
  return request(app)
    .post(RUTA)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send({
      barberiaId: CENTRO,
      servicioId: CORTE,
      barberoId: CARLOS,
      iniciaEn: iniciaEn.toISOString(),
      claveIdempotencia: nuevaClave(),
    });
}

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}
const esperarNoEncontrado = (respuesta: request.Response) =>
  esperarError(respuesta, 404, 'NO_ENCONTRADO');
const esperarTransicionInvalida = (respuesta: request.Response) =>
  esperarError(respuesta, 409, 'TRANSICION_INVALIDA');
function esperarInvalido(respuesta: request.Response) {
  esperarError(respuesta, 422, 'DATOS_INVALIDOS');
  expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
}

const leerCita = (id: string) => baseDatos.cita.findUniqueOrThrow({ where: { id } });
const auditoriasDe = (id: string) =>
  baseDatos.registroAuditoria.findMany({ where: { entidadId: id } });

// La cita no cambio: sigue en su estado, sin datos de cancelacion, con su foto y sin auditoria.
async function esperarSinCambios(id: string, estado: EstadoCita) {
  const fila = await leerCita(id);
  expect(fila.estado).toBe(estado);
  expect(fila.canceladaPorId).toBeNull();
  expect(fila.canceladaEn).toBeNull();
  expect(fila.motivoCancelacion).toBeNull();
  expect(fila.archivoFotoReferencia).toBe(FOTO(id));
  expect(await auditoriasDe(id)).toHaveLength(0);
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroClave = 0;
  numeroPrueba += 1;
  ip = `10.8.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  // Centro (propietario; Carlos) y Norte (propietaria otra; Andres), publicadas; mas el cliente.
  await escenarioBase();
  await crearUsuarioDePrueba({ id: USUARIO_LUIS, nombre: 'Luis', correo: 'luis@barberly.test' });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_LUIS,
    barberiaId: CENTRO,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE],
  });
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  // D-31: Carlos necesita horario propio para que POST /citas pueda volver a tomar el horario (RN-15).
  await crearHorarioDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: CARLOS,
    inicioPausa: '13:00',
    finPausa: '14:00',
  });
  await baseDatos.barberia.updateMany({ data: { minutosMinCancelacion: 120 } });
  instalarEnvioNotificacionesDePrueba();
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('AGE-05, RN-14, RN-17: el barbero asignado y el propietario cancelan con motivo', () => {
  it('RN-14: el barbero cancela una CONFIRMADA de manana con "Me enfermé": 200 { datos } CANCELADA', async () => {
    const id = await cita();

    const respuesta = await pedirCancelar(id, ME_ENFERME);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    expect(respuesta.body.datos).toMatchObject({
      id,
      estado: 'CANCELADA',
      canceladaEn: AHORA.toISOString(),
      motivoCancelacion: 'Me enfermé',
      puedeCancelar: false,
    });
  });

  it('RN-17: guarda canceladaPorId (el barbero), canceladaEn, motivo y deja la foto en nulo (RN-AGE-A)', async () => {
    const id = await cita();

    await cancelar(id, ME_ENFERME);

    const fila = await leerCita(id);
    expect(fila).toMatchObject({
      estado: 'CANCELADA',
      canceladaPorId: USUARIO_CARLOS,
      canceladaEn: AHORA,
      motivoCancelacion: 'Me enfermé',
      archivoFotoReferencia: null,
    });
  });

  it('RN-17: audita la cancelacion una vez con el barbero como actor y la barberia', async () => {
    const id = await cita();

    await cancelar(id, ME_ENFERME);

    const registros = await auditoriasDe(id);
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      barberiaId: CENTRO,
      actorId: USUARIO_CARLOS,
      tipoEntidad: 'Cita',
      entidadId: id,
    });
  });

  it('el propietario cancela la cita de cualquier barbero de su barberia y queda como canceladaPorId', async () => {
    const id = await cita(MANANA, { perfilBarberoId: LUIS });

    const datos = await cancelar(id, { motivo: 'Cierre por luto' }, PROPIETARIO);

    expect(datos).toMatchObject({ estado: 'CANCELADA', motivoCancelacion: 'Cierre por luto' });
    const fila = await leerCita(id);
    expect(fila.canceladaPorId).toBe(PROPIETARIO);
    expect(fila.archivoFotoReferencia).toBeNull();
    expect((await auditoriasDe(id))[0]).toMatchObject({ actorId: PROPIETARIO });
  });

  it('RN-14: una PENDIENTE (anticipo vigente) tambien se cancela', async () => {
    const id = await cita(MANANA, { estado: 'PENDIENTE', anticipoVenceEn: enMinutos(15) });

    expect((await cancelar(id, ME_ENFERME)).estado).toBe('CANCELADA');
  });

  it('una cita manual (sin cliente registrado) la cancela el propietario', async () => {
    const id = await cita(MANANA, { clienteId: null });

    expect((await cancelar(id, ME_ENFERME, PROPIETARIO)).estado).toBe('CANCELADA');
  });

  it('PO-08, RN-15: tras cancelar, otra clienta reserva el mismo horario con POST /citas (201)', async () => {
    const id = await cita();
    esperarError(await reservar(MANANA, ANA), 409, 'HORARIO_OCUPADO');

    await cancelar(id, ME_ENFERME);
    const respuesta = await reservar(MANANA, ANA);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(respuesta.body.datos).toMatchObject({ iniciaEn: MANANA.toISOString() });
  });
});

describe('RN-14: sin plazo minimo para el personal, pero antes del inicio (D-41)', () => {
  it.each([
    ['1 h', 60],
    ['1 min', 1],
  ])('RN-14: con %s al inicio (bajo minutosMinCancelacion 120) responde 200', async (_n, min) => {
    const id = await cita(enMinutos(min));

    expect((await cancelar(id, ME_ENFERME)).estado).toBe('CANCELADA');
  });

  it('RN-14, D-41: una cita de las 10:00 cancelada a las 10:01 responde TRANSICION_INVALIDA y sigue CONFIRMADA', async () => {
    const id = await cita(AHORA);
    fijarAhora(enMinutos(1));

    esperarTransicionInvalida(await pedirCancelar(id, ME_ENFERME));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('D-41: con iniciaEn igual a ahora (10:00 exactas) tambien es TRANSICION_INVALIDA', async () => {
    await control();
    const id = await cita(AHORA);

    esperarTransicionInvalida(await pedirCancelar(id, ME_ENFERME, PROPIETARIO));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('el personal no recibe CANCELACION_TARDIA: una cita de hace una hora es TRANSICION_INVALIDA', async () => {
    await control();
    const id = await cita(enMinutos(-60));

    esperarTransicionInvalida(await pedirCancelar(id, ME_ENFERME, PROPIETARIO));
  });
});

describe('RN-17: motivo obligatorio para el personal', () => {
  it.each([
    ['sin cuerpo', undefined],
    ['con cuerpo vacio {}', {}],
    ['con motivo vacio', { motivo: '' }],
    ['con motivo de solo espacios', { motivo: '   ' }],
    ['con motivo de 201 caracteres', { motivo: 'm'.repeat(201) }],
    ['con motivo que no es texto', { motivo: 123 }],
    ['con un caracter de control', { motivo: 'Enfermo\u0007' }],
    ['con salto de linea', { motivo: 'Enfermo\nhoy' }],
    ['con un campo extra', { motivo: 'Enfermo', estado: 'COMPLETADA' }],
  ])('RN-17: %s responde 422 DATOS_INVALIDOS y la cita sigue CONFIRMADA', async (_n, cuerpo) => {
    const id = await cita();

    esperarInvalido(await pedirCancelar(id, cuerpo));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('RN-17: el propietario sin motivo tambien recibe DATOS_INVALIDOS', async () => {
    const id = await cita();

    esperarInvalido(await pedirCancelar(id, {}, PROPIETARIO));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('RN-17: un motivo de 1 y uno de 200 caracteres se admiten', async () => {
    const corta = await cita();
    const larga = await cita(local('2026-12-02', '11:00'));
    const largo = 'm'.repeat(200);

    expect((await cancelar(corta, { motivo: 'x' })).motivoCancelacion).toBe('x');
    expect((await cancelar(larga, { motivo: largo })).motivoCancelacion).toBe(largo);
  });
});

describe('RN-16, PO-09: estados finales', () => {
  it.each<EstadoCita>(['CANCELADA', 'COMPLETADA', 'AUSENTE'])(
    'PO-09: una cita %s responde 409 TRANSICION_INVALIDA y nada cambia',
    async (estado) => {
      await control();
      const id = await cita(MANANA, { estado });

      esperarTransicionInvalida(await pedirCancelar(id, ME_ENFERME));
      esperarTransicionInvalida(await pedirCancelar(id, ME_ENFERME, PROPIETARIO));
      await esperarSinCambios(id, estado);
    },
  );

  it('RN-17: barbero y propietario cancelan a la vez: un 200, un TRANSICION_INVALIDA y una sola auditoria', async () => {
    const id = await cita();

    const respuestas = await Promise.all([
      pedirCancelar(id, { motivo: 'Barbero' }, USUARIO_CARLOS),
      pedirCancelar(id, { motivo: 'Propietario' }, PROPIETARIO),
    ]);

    const detalle = JSON.stringify(respuestas.map((r) => [r.status, r.body.error?.codigo]));
    expect(
      respuestas.filter((r) => r.status === 200),
      detalle,
    ).toHaveLength(1);
    expect(
      respuestas.filter((r) => r.body.error?.codigo === 'TRANSICION_INVALIDA'),
      detalle,
    ).toHaveLength(1);
    const ganadora = respuestas.find((r) => r.status === 200)!.body.datos;
    expect((await leerCita(id)).motivoCancelacion).toBe(ganadora.motivoCancelacion);
    expect(await auditoriasDe(id)).toHaveLength(1);
  }, 60_000);
});

describe('D-41, D-18, PO-06: quien cancela como personal', () => {
  it('D-41: un barbero de la misma barberia no asignado recibe 404, igual que una cita inexistente', async () => {
    await control();
    const id = await cita();

    const ajena = await pedirCancelar(id, ME_ENFERME, USUARIO_LUIS);
    const inexistente = await pedirCancelar(idPrueba(999_999), ME_ENFERME, USUARIO_LUIS);

    esperarNoEncontrado(ajena);
    esperarNoEncontrado(inexistente);
    expect(ajena.body).toEqual(inexistente.body);
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('PO-06: la propietaria y el barbero de otra barberia (Norte) reciben 404 NO_ENCONTRADO', async () => {
    await control();
    const id = await cita();

    esperarNoEncontrado(await pedirCancelar(id, ME_ENFERME, PROPIETARIA_NORTE));
    esperarNoEncontrado(await pedirCancelar(id, ME_ENFERME, USUARIO_ANDRES));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('PO-06: el propietario y el barbero de Centro no cancelan una cita de Norte; la propietaria de Norte si', async () => {
    const norte = await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      servicioId: CORTE_NORTE,
      iniciaEn: MANANA,
    });

    esperarNoEncontrado(await pedirCancelar(norte.id, ME_ENFERME, PROPIETARIO));
    esperarNoEncontrado(await pedirCancelar(norte.id, ME_ENFERME, USUARIO_CARLOS));
    expect((await leerCita(norte.id)).estado).toBe('CONFIRMADA');
    expect((await cancelar(norte.id, ME_ENFERME, PROPIETARIA_NORTE)).estado).toBe('CANCELADA');
  });

  it('D-18: el barbero asignado con membresia INACTIVO recibe 404 NO_ENCONTRADO', async () => {
    await control();
    const id = await cita();
    await baseDatos.membresia.updateMany({
      where: { usuarioId: USUARIO_CARLOS, barberiaId: CENTRO },
      data: { estado: 'INACTIVO' },
    });

    esperarNoEncontrado(await pedirCancelar(id, ME_ENFERME, USUARIO_CARLOS));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('PO-06: otra clienta (Ana) recibe 404 NO_ENCONTRADO', async () => {
    await control();
    const id = await cita();

    esperarNoEncontrado(await pedirCancelar(id, ME_ENFERME, ANA));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('el cliente dueno sigue con RN-13: a 60 min responde CANCELACION_TARDIA aunque traiga motivo', async () => {
    await control();
    const id = await cita(enMinutos(60));

    esperarError(await pedirCancelar(id, ME_ENFERME, CLIENTE), 409, 'CANCELACION_TARDIA');
    await esperarSinCambios(id, 'CONFIRMADA');
  });
});

describe('D-30, RN-NOT-A, RN-NOT-B: avisos tras la cancelacion del personal', () => {
  const avisosA = (token: string) => envio.avisosA(token).map((aviso) => aviso.datos);

  beforeEach(async () => {
    await crearDispositivoPushDePrueba({ usuarioId: CLIENTE, token: T_CLIENTE });
    await crearDispositivoPushDePrueba({ usuarioId: USUARIO_CARLOS, token: T_CARLOS });
    await crearDispositivoPushDePrueba({ usuarioId: PROPIETARIO, token: T_PROPIETARIO });
  });

  it('RN-NOT-B: cuando cancela el barbero, avisa CITA_CANCELADA al cliente y no al barbero', async () => {
    const id = await cita();

    await cancelar(id, ME_ENFERME);

    await envio.esperar(() => avisosA(T_CLIENTE).length > 0, 'CITA_CANCELADA para el cliente');
    expect(avisosA(T_CLIENTE)).toEqual([{ tipo: 'CITA_CANCELADA', citaId: id }]);
    expect(avisosA(T_CARLOS)).toEqual([]);
    expect(avisosA(T_PROPIETARIO)).toEqual([]);
  });

  it('D-30: cuando cancela el propietario, avisa al cliente y al barbero, no al propietario', async () => {
    const id = await cita();

    await cancelar(id, ME_ENFERME, PROPIETARIO);

    await envio.esperar(
      () => avisosA(T_CLIENTE).length > 0 && avisosA(T_CARLOS).length > 0,
      'CITA_CANCELADA para el cliente y Carlos',
    );
    expect(avisosA(T_CLIENTE)).toEqual([{ tipo: 'CITA_CANCELADA', citaId: id }]);
    expect(avisosA(T_CARLOS)).toEqual([{ tipo: 'CITA_CANCELADA', citaId: id }]);
    expect(avisosA(T_PROPIETARIO)).toEqual([]);
  });

  it('una cancelacion rechazada (sin motivo) no avisa a nadie', async () => {
    const id = await cita();

    esperarInvalido(await pedirCancelar(id, {}));

    await envio.esperarSilencio();
    expect(envio.enviados).toHaveLength(0);
  });
});
