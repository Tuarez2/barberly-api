// Detalle de la cita para el personal, GET /api/v1/citas/:id ampliado (T4.2, AGE-04, AGE-07,
// AGE-11, RN-14, RN-18, RN-20, D-18, D-41, SEG-05, PO-06).
// Especificacion: docs/especificaciones/agenda.md (Modelo, Contrato GET /citas/:id, Criterios AGE-04,
// RN-18, AGE-11). Fuera de esta tarea: urlFotoReferencia (solo se exige ausente o nula).
// T4.3 (D-46, RN-32, RN-36): montoSugerido y pago (docs/especificaciones/pagos.md, Contrato GET
// /citas/:id y Criterio D-46).
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import type { EstadoCita, EstadoPago } from '../../generado/prisma/client';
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
const CORTE = IDS_PRUEBA.servicioCorte; // Centro, 30 min, 8.00
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const PROPIETARIO = IDS_PRUEBA.propietario; // Centro
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra;
// Companero de Carlos en Centro, no asignado a las citas de Carlos (D-41).
const USUARIO_LUIS = idPrueba(106);
const LUIS = idPrueba(303);
// Clienta creada por Firebase sin telefono (D-40).
const ANA = idPrueba(107);

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const HOY = '2026-12-01';
const GUAYAQUIL = '-05:00';
const MINUTO = 60_000;
const HORA = 60 * MINUTO;

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00${GUAYAQUIL}`);
}
const AHORA = local(HOY, '10:00');
const enMinutos = (minutos: number, desde: Date = AHORA) =>
  new Date(desde.getTime() + minutos * MINUTO);

// Cada prueba sale de una IP distinta para no llegar al limite global de solicitudes de app.ts.
let numeroPrueba = 0;
let ip = '10.5.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

interface OpcionesCita {
  perfilBarberoId?: string;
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
    servicioId: CORTE,
    clienteId: opciones.clienteId === undefined ? CLIENTE : opciones.clienteId,
    nombreCliente: opciones.nombreCliente,
    telefonoCliente: opciones.telefonoCliente,
    iniciaEn,
    estado: opciones.estado,
    anticipoVenceEn: opciones.anticipoVenceEn,
  });
  return creada.id;
}

function pedirCita(id: string, usuarioId: string = USUARIO_CARLOS) {
  return request(app)
    .get(`${RUTA}/${id}`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}
// Exige 200 primero: mientras la ruta no lo permita, el fallo muestra el 404 y no un TypeError.
async function detalle(id: string, usuarioId: string = USUARIO_CARLOS) {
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

// Foto de referencia: es otra tarea; aqui solo no puede venir con valor.
function esperarSinFoto(datos: Record<string, unknown>) {
  expect(datos.urlFotoReferencia ?? null).toBeNull();
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.5.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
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
  await crearUsuarioDePrueba({
    id: ANA,
    nombre: 'Ana',
    correo: 'ana@barberly.test',
    telefono: null,
  });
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

describe('AGE-04, AGE-07, SEG-05: GET /api/v1/citas/:id para el barbero asignado y el propietario', () => {
  async function citaConNotas() {
    const id = await cita(local('2026-12-03', '10:00'));
    await baseDatos.cita.update({ where: { id }, data: { notas: 'Corte bajo' } });
    return id;
  }
  const esperado = (id: string) => ({
    id,
    estado: 'CONFIRMADA',
    iniciaEn: '2026-12-03T15:00:00.000Z',
    terminaEn: '2026-12-03T15:30:00.000Z',
    duracionReserva: 30,
    precioReserva: '8.00',
    notas: 'Corte bajo',
    servicio: { id: CORTE, nombre: 'Corte clasico' },
    barbero: { id: CARLOS, nombreVisible: 'Carlos' },
    cliente: { nombre: 'Cliente', telefono: '0991234567' },
    pendienteDeCierre: false,
    puedeCancelar: true,
  });

  it('AGE-04: el barbero asignado recibe 200 { datos } con cliente, telefono, servicio, duracion, precio, notas, estado, pendienteDeCierre y puedeCancelar', async () => {
    const id = await citaConNotas();

    const respuesta = await pedirCita(id, USUARIO_CARLOS);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    expect(respuesta.body.datos).toMatchObject(esperado(id));
    esperarSinFoto(respuesta.body.datos);
  });

  it('AGE-04: el propietario de la barberia recibe el mismo detalle', async () => {
    const id = await citaConNotas();

    const datos = await detalle(id, PROPIETARIO);

    expect(datos).toMatchObject(esperado(id));
    esperarSinFoto(datos);
  });

  it('SEG-05, D-82: cliente trae solo clave opaca, nombre y telefono (sin correo)', async () => {
    const id = await citaConNotas();

    expect((await detalle(id)).cliente).toEqual({
      clave: `u:${CLIENTE}`,
      nombre: 'Cliente',
      telefono: '0991234567',
    });
  });

  it('AGE-07: un cliente sin telefono trae telefono nulo', async () => {
    const id = await cita(local('2026-12-03', '10:00'), { clienteId: ANA });

    expect((await detalle(id)).cliente).toEqual({
      clave: `u:${ANA}`,
      nombre: 'Ana',
      telefono: null,
    });
  });

  it('cita manual: cliente usa nombreCliente, telefonoCliente y clave HMAC opaca', async () => {
    const id = await cita(local('2026-12-03', '10:00'), {
      clienteId: null,
      nombreCliente: 'Pedro Mora',
      telefonoCliente: '0987654321',
    });

    const cli = (await detalle(id, PROPIETARIO)).cliente as {
      clave: string | null;
      nombre: string | null;
      telefono: string | null;
    };
    expect(cli).toMatchObject({
      nombre: 'Pedro Mora',
      telefono: '0987654321',
    });
    expect(cli.clave).toMatch(/^t:[0-9a-f]{32}$/);
  });

  it('el propietario ve la cita de cualquier barbero de su barberia', async () => {
    const id = await cita(local('2026-12-03', '11:00'), { perfilBarberoId: LUIS });

    expect(await detalle(id, PROPIETARIO)).toMatchObject({
      id,
      barbero: { id: LUIS, nombreVisible: 'Luis' },
    });
  });

  it.each<EstadoCita>(['COMPLETADA', 'AUSENTE', 'CANCELADA'])(
    'una cita %s se sigue viendo, con puedeCancelar y pendienteDeCierre falsos',
    async (estado) => {
      const id = await cita(local('2026-11-28', '10:00'), { estado });

      expect(await detalle(id)).toMatchObject({
        id,
        estado,
        puedeCancelar: false,
        pendienteDeCierre: false,
      });
    },
  );
});

describe('RN-14: puedeCancelar para el personal (activa e iniciaEn posterior a ahora, sin plazo minimo)', () => {
  it('RN-14: con inicio en 30 min es verdadero para el barbero y el propietario; el cliente sigue con RN-13 (falso)', async () => {
    const id = await cita(enMinutos(30));

    expect((await detalle(id, USUARIO_CARLOS)).puedeCancelar).toBe(true);
    expect((await detalle(id, PROPIETARIO)).puedeCancelar).toBe(true);
    expect((await detalle(id, CLIENTE)).puedeCancelar).toBe(false);
  });

  it('RN-14: con inicio en 1 min es verdadero', async () => {
    const id = await cita(enMinutos(1));

    expect((await detalle(id)).puedeCancelar).toBe(true);
  });

  it('D-41: con iniciaEn igual a ahora es falso (ya inicio)', async () => {
    const id = await cita(AHORA);

    expect((await detalle(id)).puedeCancelar).toBe(false);
  });

  it('una PENDIENTE futura es verdadero', async () => {
    const id = await cita(enMinutos(60), { estado: 'PENDIENTE', anticipoVenceEn: enMinutos(15) });

    expect((await detalle(id, PROPIETARIO)).puedeCancelar).toBe(true);
  });
});

describe('AGE-11, RN-20: pendienteDeCierre en GET /api/v1/citas/:id', () => {
  // Termina el 2026-11-29 a las 10:30 locales.
  const INICIO = local('2026-11-29', '10:00');
  const FIN = enMinutos(30, INICIO);

  it('RN-20: una CONFIRMADA que termino hace 24 h y 1 min es verdadero y el estado sigue CONFIRMADA', async () => {
    const id = await cita(INICIO);
    fijarAhora(new Date(FIN.getTime() + 24 * HORA + MINUTO));

    expect(await detalle(id)).toMatchObject({ estado: 'CONFIRMADA', pendienteDeCierre: true });
    const fila = await baseDatos.cita.findUniqueOrThrow({ where: { id } });
    expect(fila.estado).toBe('CONFIRMADA');
  });

  it('RN-20: a 24 h exactas del fin es verdadero (limite incluido)', async () => {
    const id = await cita(INICIO);
    fijarAhora(new Date(FIN.getTime() + 24 * HORA));

    expect((await detalle(id, PROPIETARIO)).pendienteDeCierre).toBe(true);
  });

  it('RN-20: a 23 h 59 min del fin es falso', async () => {
    const id = await cita(INICIO);
    fijarAhora(new Date(FIN.getTime() + 24 * HORA - MINUTO));

    expect((await detalle(id)).pendienteDeCierre).toBe(false);
  });

  it('RN-20: una COMPLETADA que termino hace mas de 24 h es falso', async () => {
    const id = await cita(INICIO, { estado: 'COMPLETADA' });
    fijarAhora(new Date(FIN.getTime() + 48 * HORA));

    expect((await detalle(id)).pendienteDeCierre).toBe(false);
  });
});

describe('RN-18, D-41, D-18, SEG-05, PO-06: aislamiento del detalle para el personal', () => {
  it('D-41: un barbero de la misma barberia no asignado recibe 404 NO_ENCONTRADO, igual que una cita inexistente', async () => {
    const id = await cita(local('2026-12-03', '10:00'));
    // Control: el asignado la ve.
    await detalle(id, USUARIO_CARLOS);

    const ajena = await pedirCita(id, USUARIO_LUIS);
    const inexistente = await pedirCita(idPrueba(999_999), USUARIO_LUIS);

    esperarNoEncontrado(ajena);
    esperarNoEncontrado(inexistente);
    expect(ajena.body).toEqual(inexistente.body);
  });

  it('SEG-05: la propietaria y el barbero de otra barberia reciben 404 NO_ENCONTRADO', async () => {
    const id = await cita(local('2026-12-03', '10:00'));
    await detalle(id, PROPIETARIO);

    esperarNoEncontrado(await pedirCita(id, PROPIETARIA_NORTE));
    esperarNoEncontrado(await pedirCita(id, USUARIO_ANDRES));
  });

  it('SEG-05: el propietario y el barbero de Centro no ven una cita de Norte', async () => {
    const norte = await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      servicioId: CORTE_NORTE,
      iniciaEn: local('2026-12-03', '10:00'),
    });
    await detalle(norte.id, PROPIETARIA_NORTE);

    esperarNoEncontrado(await pedirCita(norte.id, PROPIETARIO));
    esperarNoEncontrado(await pedirCita(norte.id, USUARIO_CARLOS));
  });

  it('D-18: el barbero asignado con membresia INACTIVO recibe 404 NO_ENCONTRADO', async () => {
    const id = await cita(local('2026-12-03', '10:00'));
    await detalle(id, USUARIO_CARLOS);
    await baseDatos.membresia.updateMany({
      where: { usuarioId: USUARIO_CARLOS, barberiaId: CENTRO },
      data: { estado: 'INACTIVO' },
    });

    esperarNoEncontrado(await pedirCita(id, USUARIO_CARLOS));
  });

  it('D-31: un barbero que reservo como cliente con un companero ve su propia cita como cliente dueno', async () => {
    const id = await cita(local('2026-12-03', '10:00'), { clienteId: USUARIO_LUIS });

    expect(await detalle(id, USUARIO_LUIS)).toMatchObject({ id, estado: 'CONFIRMADA' });
  });
});

describe('D-46, RN-32, RN-36: montoSugerido y pago en GET /api/v1/citas/:id', () => {
  const INICIO = local('2026-12-01', '09:30');
  const REGISTRADO = local('2026-12-01', '10:05');
  let numeroPago = 0;

  // Cita del cliente con Carlos de "25.00" (el precio de los criterios de pagos.md).
  async function citaDe25(estado: EstadoCita = 'CONFIRMADA') {
    const id = await cita(INICIO, { estado });
    await baseDatos.cita.update({ where: { id }, data: { precioReserva: '25.00' } });
    return id;
  }
  // Pago creado directo en la base; en BD la fecha es creadoEn y la API la expone como registradoEn.
  async function pago(
    citaId: string,
    datos: {
      tipo: 'ANTICIPO' | 'FINAL';
      monto: string;
      estado?: EstadoPago;
      motivoAjuste?: string;
    },
  ) {
    numeroPago += 1;
    return baseDatos.pago.create({
      data: {
        id: idPrueba(880_000 + numeroPago),
        citaId,
        barberiaId: CENTRO,
        tipo: datos.tipo,
        metodo: datos.tipo === 'ANTICIPO' ? 'TARJETA' : 'DEUNA',
        monto: datos.monto,
        estado: datos.estado ?? 'APROBADO',
        referenciaPasarela: datos.tipo === 'ANTICIPO' ? `detalle-${numeroPago}` : null,
        motivoAjuste: datos.motivoAjuste ?? null,
        creadoEn: REGISTRADO,
      },
    });
  }

  it('D-46: una CONFIRMADA de "25.00" con anticipo APROBADO de "5.00": montoSugerido "20.00" y pago nulo', async () => {
    const id = await citaDe25();
    await pago(id, { tipo: 'ANTICIPO', monto: '5.00' });

    const datos = await detalle(id, USUARIO_CARLOS);

    expect(datos).toMatchObject({ id, montoSugerido: '20.00', pago: null });
  });

  it('RN-32: sin anticipo el sugerido es el precio congelado, tambien para el propietario', async () => {
    const id = await citaDe25();

    expect(await detalle(id, PROPIETARIO)).toMatchObject({ montoSugerido: '25.00', pago: null });
  });

  it.each<EstadoPago>(['PENDIENTE', 'REEMBOLSADO', 'FALLIDO'])(
    'RN-36: un anticipo %s no se descuenta',
    async (estado) => {
      const id = await citaDe25();
      await pago(id, { tipo: 'ANTICIPO', monto: '5.00', estado });

      expect((await detalle(id)).montoSugerido).toBe('25.00');
    },
  );

  it.each(['25.00', '30.00'])(
    'D-46: con anticipo APROBADO de "%s" el sugerido es "0.00"',
    async (anticipo) => {
      const id = await citaDe25();
      await pago(id, { tipo: 'ANTICIPO', monto: anticipo });

      expect((await detalle(id)).montoSugerido).toBe('0.00');
    },
  );

  it('RN-PAG-A: precio "0.30" menos anticipo "0.10" sugiere "0.20" exacto', async () => {
    const id = await citaDe25();
    await baseDatos.cita.update({ where: { id }, data: { precioReserva: '0.30' } });
    await pago(id, { tipo: 'ANTICIPO', monto: '0.10' });

    expect((await detalle(id)).montoSugerido).toBe('0.20');
  });

  it('D-46: una COMPLETADA trae su Pago FINAL y montoSugerido nulo', async () => {
    const id = await citaDe25('COMPLETADA');
    await pago(id, { tipo: 'ANTICIPO', monto: '5.00' });
    const final = await pago(id, { tipo: 'FINAL', monto: '22.00', motivoAjuste: 'Descuento' });

    const datos = await detalle(id, PROPIETARIO);

    expect(datos.montoSugerido).toBeNull();
    expect(datos.pago).toEqual({
      id: final.id,
      tipo: 'FINAL',
      metodo: 'DEUNA',
      monto: '22.00',
      motivoAjuste: 'Descuento',
      registradoEn: REGISTRADO.toISOString(),
    });
  });

  it('D-46: una COMPLETADA sin FINAL (el anticipo cubrio todo) trae pago nulo', async () => {
    const id = await citaDe25('COMPLETADA');
    await pago(id, { tipo: 'ANTICIPO', monto: '25.00' });

    expect(await detalle(id)).toMatchObject({ montoSugerido: null, pago: null });
  });

  it('D-46: un FINAL que no esta APROBADO no se expone como pago', async () => {
    const id = await citaDe25('COMPLETADA');
    await pago(id, { tipo: 'FINAL', monto: '25.00', estado: 'REEMBOLSADO' });

    expect(await detalle(id)).toMatchObject({ montoSugerido: null, pago: null });
  });

  it.each<EstadoCita>(['PENDIENTE', 'AUSENTE', 'CANCELADA'])(
    'D-46: una cita %s trae montoSugerido nulo y pago nulo',
    async (estado) => {
      const id = await citaDe25(estado);

      expect(await detalle(id)).toMatchObject({ montoSugerido: null, pago: null });
    },
  );

  it('D-46: el cliente dueno no recibe montoSugerido ni pago', async () => {
    const confirmada = await citaDe25();
    const completada = await citaDe25('COMPLETADA');
    await pago(completada, { tipo: 'FINAL', monto: '25.00' });
    // Control: el personal si los recibe.
    expect((await detalle(confirmada)).montoSugerido).toBe('25.00');

    for (const id of [confirmada, completada]) {
      const datos = await detalle(id, CLIENTE);
      expect(datos).not.toHaveProperty('montoSugerido');
      expect(datos).not.toHaveProperty('pago');
    }
  });
});

describe('E4B.H (D-59): campos nuevos del detalle para el personal', () => {
  const INICIO = new Date('2026-12-10T15:00:00.000Z');
  const PORTADA = `barberias/${CENTRO}/portada-test.jpg`;

  async function conBarberiaCompleta() {
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { archivoPortada: PORTADA, latitud: '-2.170998', longitud: '-79.922359' },
    });
  }
  async function anticipo(citaId: string) {
    await baseDatos.pago.create({
      data: {
        id: idPrueba(860_001),
        citaId,
        barberiaId: CENTRO,
        tipo: 'ANTICIPO',
        metodo: 'TARJETA',
        monto: '5000.00',
        estado: 'APROBADO',
        referenciaPasarela: 'e4bh-personal-1',
      },
    });
  }

  it.each([
    ['propietario', PROPIETARIO],
    ['barbero asignado', USUARIO_CARLOS],
  ])('E4B.H: el %s recibe barberia ampliada y anticipoPagado', async (_quien, usuario) => {
    await conBarberiaCompleta();
    const id = await cita(INICIO);
    await anticipo(id);

    const datos = await detalle(id, usuario);

    expect(datos).toMatchObject({
      barberia: {
        id: CENTRO,
        zonaHoraria: 'America/Guayaquil',
        latitud: -2.170998,
        longitud: -79.922359,
      },
      anticipoPagado: '5000.00',
    });
    expect((datos.barberia as { urlPortada: string }).urlPortada).toEqual(
      expect.stringContaining(PORTADA),
    );
  });

  it.each([
    ['propietario', PROPIETARIO],
    ['barbero asignado', USUARIO_CARLOS],
  ])('E4B.H: el %s sin anticipo recibe anticipoPagado null', async (_quien, usuario) => {
    const id = await cita(INICIO);

    expect(await detalle(id, usuario)).toHaveProperty('anticipoPagado', null);
  });

  it.each<EstadoCita>(['CONFIRMADA', 'PENDIENTE'])(
    'RN-14, E4B.H: para el personal cancelableHastaEn es iniciaEn en %s',
    async (estado) => {
      const id = await cita(INICIO, { estado, anticipoVenceEn: enMinutos(15) });

      expect((await detalle(id, PROPIETARIO)).cancelableHastaEn).toBe(INICIO.toISOString());
      expect((await detalle(id, USUARIO_CARLOS)).cancelableHastaEn).toBe(INICIO.toISOString());
    },
  );

  it.each<EstadoCita>(['CANCELADA', 'COMPLETADA', 'AUSENTE'])(
    'E4B.H: para el personal cancelableHastaEn es null en %s',
    async (estado) => {
      const id = await cita(INICIO, { estado });

      expect(await detalle(id, PROPIETARIO)).toHaveProperty('cancelableHastaEn', null);
      expect(await detalle(id, USUARIO_CARLOS)).toHaveProperty('cancelableHastaEn', null);
    },
  );

  it('E4B.H: barbero no asignado y propietaria de otra barberia reciben NO_ENCONTRADO', async () => {
    const id = await cita(INICIO);
    // Control: el asignado ve los campos nuevos.
    expect(await detalle(id, USUARIO_CARLOS)).toHaveProperty('anticipoPagado', null);

    esperarNoEncontrado(await pedirCita(id, USUARIO_LUIS));
    esperarNoEncontrado(await pedirCita(id, PROPIETARIA_NORTE));
  });
});
