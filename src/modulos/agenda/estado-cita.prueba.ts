// Cerrar una cita, PATCH /api/v1/citas/:id/estado (T4.3, AGE-05, AGE-13, PAG-01, RN-16, RN-18,
// RN-19, RN-32, RN-33, RN-36, RN-PAG-A, RN-PAG-B, RN-AGE-A, D-18, D-41, D-46, PO-06, PO-07, PO-09,
// PO-13) y servicio realizado al completar (RN-CS-C, D-105).
// Especificacion: docs/especificaciones/agenda.md (Contrato PATCH /citas/:id/estado, orden de
// comprobaciones, Criterios RN-18, RN-19, RN-16) y docs/especificaciones/pagos.md (Modelo: Pago y
// monto sugerido; Contrato PATCH estado; Criterios PAG-01, RN-32, RN-33, PO-13, D-46, atomicidad).
// Fuera de esta tarea: el borrado del archivo de la foto de referencia (T4.11); aqui solo se exige
// que archivoFotoReferencia quede nulo en la misma transaccion.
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
  crearDispositivoPushDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba,
  instalarEnvioNotificacionesDePrueba,
} from '../../pruebas/envio-notificaciones';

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
// Clienta que no es duena de las citas del cliente.
const ANA = idPrueba(107);

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const HOY = '2026-12-01';
const GUAYAQUIL = '-05:00';
const MINUTO = 60_000;

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00${GUAYAQUIL}`);
}
const AHORA = local(HOY, '10:00');
// Cita ya iniciada: 09:30 a 10:00 de hoy.
const INICIADA = local(HOY, '09:30');
const MANANA = local('2026-12-02', '10:00');
const FOTO = (id: string) => `citas/${id}/referencia-${idPrueba(777)}.jpg`;

// Cada prueba sale de una IP distinta para no llegar al limite global de solicitudes de app.ts.
let numeroPrueba = 0;
let ip = '10.7.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let numeroPago = 0;

interface OpcionesCita {
  perfilBarberoId?: string;
  clienteId?: string | null;
  estado?: EstadoCita;
  anticipoVenceEn?: Date;
  // Precio congelado (por defecto "25.00", el de los criterios de pagos.md).
  precio?: string;
  conFoto?: boolean;
}

// Por defecto: cita del cliente en Centro con Carlos, CONFIRMADA, de "25.00" y con foto de referencia.
async function cita(iniciaEn: Date = INICIADA, opciones: OpcionesCita = {}) {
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
    data: {
      precioReserva: opciones.precio ?? '25.00',
      archivoFotoReferencia: (opciones.conFoto ?? true) ? FOTO(creada.id) : null,
    },
  });
  return creada.id;
}
async function citaEnNorte(iniciaEn: Date = INICIADA) {
  const creada = await crearCitaDePrueba({
    barberiaId: NORTE,
    perfilBarberoId: ANDRES,
    servicioId: CORTE_NORTE,
    iniciaEn,
  });
  return creada.id;
}

// Pago creado directo en la base (anticipo de la pasarela o FINAL previo).
async function pago(
  citaId: string,
  datos: {
    tipo?: 'ANTICIPO' | 'FINAL';
    monto: string;
    estado?: EstadoPago;
    metodo?: 'EFECTIVO' | 'TRANSFERENCIA' | 'DEUNA' | 'TARJETA';
  },
) {
  const fila = await baseDatos.cita.findUniqueOrThrow({ where: { id: citaId } });
  const tipo = datos.tipo ?? 'ANTICIPO';
  numeroPago += 1;
  return baseDatos.pago.create({
    data: {
      id: idPrueba(860_000 + numeroPago),
      citaId,
      barberiaId: fila.barberiaId,
      tipo,
      metodo: datos.metodo ?? (tipo === 'ANTICIPO' ? 'TARJETA' : 'EFECTIVO'),
      monto: datos.monto,
      estado: datos.estado ?? 'APROBADO',
      referenciaPasarela: tipo === 'ANTICIPO' ? `prueba-${numeroPago}` : null,
      creadoEn: local('2026-11-30', '18:00'),
    },
  });
}

function pedirEstado(id: string, cuerpo?: unknown, usuarioId: string = USUARIO_CARLOS) {
  const solicitud = request(app)
    .patch(`${RUTA}/${id}/estado`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return cuerpo === undefined ? solicitud : solicitud.send(cuerpo as object);
}
// Exige 200 primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function cambiarEstado(id: string, cuerpo: unknown, usuarioId: string = USUARIO_CARLOS) {
  const respuesta = await pedirEstado(id, cuerpo, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Record<string, unknown>;
}
const completarEnEfectivo = (monto = '25.00') => ({
  estado: 'COMPLETADA',
  metodo: 'EFECTIVO',
  monto,
});
const AUSENTE = { estado: 'AUSENTE' };

// Control para los casos 404: Carlos marca AUSENTE una cita suya iniciada, asi la prueba no pasa
// mientras la ruta no exista.
async function control() {
  await cambiarEstado(await cita(INICIADA, { conFoto: false }), AUSENTE);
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
const pagosFinales = (citaId: string) =>
  baseDatos.pago.findMany({ where: { citaId, tipo: 'FINAL' } });
const auditoriasDe = (id: string) =>
  baseDatos.registroAuditoria.findMany({ where: { entidadId: id } });

// La cita no cambio: sigue en su estado, con su foto, sin Pago FINAL nuevo ni auditoria.
async function esperarSinCambios(id: string, estado: EstadoCita, finalesPrevios = 0) {
  const fila = await leerCita(id);
  expect(fila.estado).toBe(estado);
  if (estado === 'CONFIRMADA') expect(fila.archivoFotoReferencia).toBe(FOTO(id));
  expect(await pagosFinales(id)).toHaveLength(finalesPrevios);
  expect(await auditoriasDe(id)).toHaveLength(0);
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  numeroPago = 0;
  ip = `10.7.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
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

describe('HU-PAG-01, PAG-01, AGE-13: completar con el Pago FINAL', () => {
  it('PAG-01: el barbero asignado completa una de "25.00" en EFECTIVO: 200 { datos } COMPLETADA con pago', async () => {
    const id = await cita();

    const respuesta = await pedirEstado(id, completarEnEfectivo());

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    const finales = await pagosFinales(id);
    expect(finales).toHaveLength(1);
    expect(respuesta.body.datos).toMatchObject({ id, estado: 'COMPLETADA', puedeCancelar: false });
    expect(respuesta.body.datos.pago).toEqual({
      id: finales[0]!.id,
      tipo: 'FINAL',
      metodo: 'EFECTIVO',
      monto: '25.00',
      motivoAjuste: null,
      registradoEn: AHORA.toISOString(),
    });
  });

  it('PAG-01, RN-PAG-B: guarda la cita COMPLETADA y un solo Pago FINAL APROBADO de 25.00 de su barberia, con fecha', async () => {
    const id = await cita();

    await cambiarEstado(id, completarEnEfectivo());

    expect((await leerCita(id)).estado).toBe('COMPLETADA');
    const finales = await pagosFinales(id);
    expect(finales).toHaveLength(1);
    expect(finales[0]).toMatchObject({
      citaId: id,
      barberiaId: CENTRO,
      tipo: 'FINAL',
      metodo: 'EFECTIVO',
      estado: 'APROBADO',
      motivoAjuste: null,
      referenciaPasarela: null,
      // La fecha del pago (registradoEn) sale del reloj de la API, como el resto de instantes.
      creadoEn: AHORA,
    });
    expect(finales[0]!.monto.toFixed(2)).toBe('25.00');
  });

  it.each(['TRANSFERENCIA', 'DEUNA'])('RN-33: el propietario completa con %s', async (metodo) => {
    const id = await cita();

    const datos = await cambiarEstado(
      id,
      { estado: 'COMPLETADA', metodo, monto: '25.00' },
      PROPIETARIO,
    );

    expect(datos).toMatchObject({ estado: 'COMPLETADA', pago: { tipo: 'FINAL', metodo } });
    expect((await pagosFinales(id))[0]!.metodo).toBe(metodo);
  });

  it('el propietario completa la cita de cualquier barbero de su barberia (Luis)', async () => {
    const id = await cita(INICIADA, { perfilBarberoId: LUIS });

    const datos = await cambiarEstado(id, completarEnEfectivo(), PROPIETARIO);

    expect(datos).toMatchObject({ id, estado: 'COMPLETADA', barbero: { id: LUIS } });
  });

  it('una cita manual (sin cliente registrado) tambien se completa con pago', async () => {
    const id = await cita(INICIADA, { clienteId: null });

    const datos = await cambiarEstado(id, completarEnEfectivo(), PROPIETARIO);

    expect(datos.estado).toBe('COMPLETADA');
    expect(await pagosFinales(id)).toHaveLength(1);
  });

  it('RN-AGE-A, RN-31: al completar, archivoFotoReferencia queda nulo', async () => {
    const id = await cita();

    await cambiarEstado(id, completarEnEfectivo());

    expect((await leerCita(id)).archivoFotoReferencia).toBeNull();
  });

  it('RN-PAG-C, SEG-10: audita el cierre una vez con el actor, la barberia y el pago en despues', async () => {
    const id = await cita();

    await cambiarEstado(id, completarEnEfectivo());

    const registros = await auditoriasDe(id);
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      barberiaId: CENTRO,
      actorId: USUARIO_CARLOS,
      tipoEntidad: 'Cita',
      entidadId: id,
    });
    expect(JSON.stringify(registros[0]!.despues)).toContain('EFECTIVO');
  });
});

describe('AGE-05, HU-AGE-02: marcar ausencia', () => {
  it('el barbero asignado marca AUSENTE: 200 AUSENTE sin pago y foto nula', async () => {
    const id = await cita();

    const datos = await cambiarEstado(id, AUSENTE);

    expect(datos).toMatchObject({ id, estado: 'AUSENTE', puedeCancelar: false });
    expect(datos.pago ?? null).toBeNull();
    const fila = await leerCita(id);
    expect(fila.estado).toBe('AUSENTE');
    expect(fila.archivoFotoReferencia).toBeNull();
    expect(await baseDatos.pago.findMany({ where: { citaId: id } })).toHaveLength(0);
  });

  it('el propietario marca AUSENTE y se audita con el propietario como actor', async () => {
    const id = await cita();

    await cambiarEstado(id, AUSENTE, PROPIETARIO);

    const registros = await auditoriasDe(id);
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({ barberiaId: CENTRO, actorId: PROPIETARIO, entidadId: id });
  });

  it('RN-36: AUSENTE no toca un anticipo APROBADO (la barberia lo conserva, RN-35)', async () => {
    const id = await cita();
    const anticipo = await pago(id, { monto: '5.00' });

    await cambiarEstado(id, AUSENTE);

    const pagos = await baseDatos.pago.findMany({ where: { citaId: id } });
    expect(pagos).toHaveLength(1);
    expect(pagos[0]).toMatchObject({ id: anticipo.id, estado: 'APROBADO' });
  });
});

describe('RN-32, RN-36: monto sugerido y motivoAjuste', () => {
  it('RN-36: con anticipo APROBADO de "5.00" se completa con "20.00" sin motivo', async () => {
    const id = await cita();
    await pago(id, { monto: '5.00' });

    const datos = await cambiarEstado(id, completarEnEfectivo('20.00'));

    expect(datos.pago).toMatchObject({ monto: '20.00', motivoAjuste: null });
    expect((await pagosFinales(id))[0]!.monto.toFixed(2)).toBe('20.00');
  });

  it('RN-32: con anticipo de "5.00", "25.00" sin motivoAjuste es DATOS_INVALIDOS y la cita sigue CONFIRMADA', async () => {
    const id = await cita();
    await pago(id, { monto: '5.00' });

    esperarInvalido(await pedirEstado(id, completarEnEfectivo('25.00')));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('RN-32: con anticipo de "5.00", "22.00" con motivoAjuste "Descuento" da 200 y guarda el motivo', async () => {
    const id = await cita();
    await pago(id, { monto: '5.00' });

    const datos = await cambiarEstado(id, {
      ...completarEnEfectivo('22.00'),
      motivoAjuste: 'Descuento',
    });

    expect(datos.pago).toMatchObject({ monto: '22.00', motivoAjuste: 'Descuento' });
    const finales = await pagosFinales(id);
    expect(finales[0]!.motivoAjuste).toBe('Descuento');
    expect(finales[0]!.monto.toFixed(2)).toBe('22.00');
  });

  it('RN-32: sin anticipo, un monto mayor ("30.00") con motivoAjuste se permite', async () => {
    const id = await cita();

    const datos = await cambiarEstado(id, {
      ...completarEnEfectivo('30.00'),
      motivoAjuste: 'Arreglo de barba extra',
    });

    expect(datos.pago).toMatchObject({ monto: '30.00', motivoAjuste: 'Arreglo de barba extra' });
  });

  it('RN-32: sin anticipo, un monto distinto sin motivoAjuste es DATOS_INVALIDOS', async () => {
    const id = await cita();

    esperarInvalido(await pedirEstado(id, completarEnEfectivo('20.00')));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('RN-32: un motivoAjuste que sobra (monto igual al sugerido) es DATOS_INVALIDOS', async () => {
    const id = await cita();

    esperarInvalido(
      await pedirEstado(id, { ...completarEnEfectivo('25.00'), motivoAjuste: 'Sin motivo' }),
    );
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it.each([
    ['vacio', ''],
    ['de 201 caracteres', 'm'.repeat(201)],
    ['con un caracter de control', 'Descuento\u0007'],
    ['con salto de linea', 'Descuento\nfiel'],
    ['que no es texto', 22],
  ])('RN-32: un motivoAjuste %s con monto distinto es DATOS_INVALIDOS', async (_nombre, motivo) => {
    const id = await cita();

    esperarInvalido(
      await pedirEstado(id, { ...completarEnEfectivo('22.00'), motivoAjuste: motivo }),
    );
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('RN-32: un motivoAjuste de 200 caracteres se admite', async () => {
    const id = await cita();
    const largo = 'm'.repeat(200);

    const datos = await cambiarEstado(id, { ...completarEnEfectivo('22.00'), motivoAjuste: largo });

    expect(datos.pago).toMatchObject({ motivoAjuste: largo });
  });

  it.each<EstadoPago>(['PENDIENTE', 'REEMBOLSADO', 'FALLIDO'])(
    'RN-32: un anticipo %s no se descuenta: el sugerido es el precio',
    async (estado) => {
      const id = await cita();
      await pago(id, { monto: '5.00', estado });

      const datos = await cambiarEstado(id, completarEnEfectivo('25.00'));

      expect(datos.pago).toMatchObject({ monto: '25.00', motivoAjuste: null });
    },
  );
});

describe('RN-PAG-A: dinero en Decimal, sin redondeo flotante', () => {
  it('"20" y "20.0" equivalen al sugerido "20.00" y se responden con dos decimales', async () => {
    const primera = await cita();
    const segunda = await cita(local(HOY, '09:00'));
    await pago(primera, { monto: '5.00' });
    await pago(segunda, { monto: '5.00' });

    expect((await cambiarEstado(primera, completarEnEfectivo('20'))).pago).toMatchObject({
      monto: '20.00',
      motivoAjuste: null,
    });
    expect((await cambiarEstado(segunda, completarEnEfectivo('20.0'))).pago).toMatchObject({
      monto: '20.00',
      motivoAjuste: null,
    });
  });

  it('precio "0.30" menos anticipo "0.10" sugiere exactamente "0.20" (en float seria 0.19999...)', async () => {
    const id = await cita(INICIADA, { precio: '0.30' });
    await pago(id, { monto: '0.10' });

    const datos = await cambiarEstado(id, completarEnEfectivo('0.20'));

    expect(datos.pago).toMatchObject({ monto: '0.20', motivoAjuste: null });
  });
});

describe('D-46: el anticipo cubre el precio', () => {
  it.each(['25.00', '30.00'])(
    'con anticipo APROBADO de "%s" se completa sin metodo ni monto: 200 COMPLETADA, pago nulo y ningun FINAL',
    async (anticipo) => {
      const id = await cita();
      await pago(id, { monto: anticipo });

      const datos = await cambiarEstado(id, { estado: 'COMPLETADA' });

      expect(datos).toMatchObject({ id, estado: 'COMPLETADA', pago: null });
      expect(await pagosFinales(id)).toHaveLength(0);
      const fila = await leerCita(id);
      expect(fila.estado).toBe('COMPLETADA');
      expect(fila.archivoFotoReferencia).toBeNull();
    },
  );

  it.each([
    ['con monto', { estado: 'COMPLETADA', monto: '0.00' }],
    ['con metodo', { estado: 'COMPLETADA', metodo: 'EFECTIVO' }],
    ['con metodo y monto', { estado: 'COMPLETADA', metodo: 'EFECTIVO', monto: '1.00' }],
  ])('%s es DATOS_INVALIDOS y la cita sigue CONFIRMADA', async (_nombre, cuerpo) => {
    const id = await cita();
    await pago(id, { monto: '25.00' });

    esperarInvalido(await pedirEstado(id, cuerpo));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('sin anticipo, COMPLETADA sin metodo ni monto es DATOS_INVALIDOS', async () => {
    const id = await cita();

    esperarInvalido(await pedirEstado(id, { estado: 'COMPLETADA' }));
    await esperarSinCambios(id, 'CONFIRMADA');
  });
});

describe('RN-33, RN-PAG-A, DATOS_INVALIDOS: cuerpo de PATCH estado', () => {
  it.each([
    [
      'metodo TARJETA (solo del anticipo)',
      { estado: 'COMPLETADA', metodo: 'TARJETA', monto: '25.00' },
    ],
    ['metodo PAYPAL', { estado: 'COMPLETADA', metodo: 'PAYPAL', monto: '25.00' }],
    ['metodo en minusculas', { estado: 'COMPLETADA', metodo: 'efectivo', monto: '25.00' }],
    ['sin metodo', { estado: 'COMPLETADA', monto: '25.00' }],
    ['sin monto', { estado: 'COMPLETADA', metodo: 'EFECTIVO' }],
    ['monto "0"', completarEnEfectivo('0')],
    ['monto "0.00"', completarEnEfectivo('0.00')],
    ['monto "-1"', completarEnEfectivo('-1')],
    ['monto "12.345"', completarEnEfectivo('12.345')],
    ['monto "abc"', completarEnEfectivo('abc')],
    ['monto "1e2"', completarEnEfectivo('1e2')],
    ['monto numero 12.5', { estado: 'COMPLETADA', metodo: 'EFECTIVO', monto: 12.5 }],
    ['un campo extra', { ...completarEnEfectivo(), propina: '2.00' }],
    ['sin estado', { metodo: 'EFECTIVO', monto: '25.00' }],
    ['cuerpo vacio', {}],
    ['estado CANCELADA (se cancela por /cancelar)', { estado: 'CANCELADA' }],
    ['estado CONFIRMADA', { estado: 'CONFIRMADA' }],
    ['estado PENDIENTE', { estado: 'PENDIENTE' }],
    ['estado en minusculas', { estado: 'ausente' }],
    ['AUSENTE con metodo', { estado: 'AUSENTE', metodo: 'EFECTIVO' }],
    ['AUSENTE con monto', { estado: 'AUSENTE', monto: '25.00' }],
    ['AUSENTE con motivoAjuste', { estado: 'AUSENTE', motivoAjuste: 'No vino' }],
  ])('%s responde 422 DATOS_INVALIDOS sin pago ni cambio de estado', async (_nombre, cuerpo) => {
    const id = await cita();

    esperarInvalido(await pedirEstado(id, cuerpo));
    await esperarSinCambios(id, 'CONFIRMADA');
  });
});

describe('RN-19, HU-AGE-02, D-41: solo desde la hora de inicio', () => {
  const DIEZ = local(HOY, '10:00');

  it('RN-19: AUSENTE a las 09:59 de una cita de las 10:00 responde 409 TRANSICION_INVALIDA y sigue CONFIRMADA', async () => {
    const id = await cita(DIEZ);
    fijarAhora(new Date(DIEZ.getTime() - MINUTO));

    esperarTransicionInvalida(await pedirEstado(id, AUSENTE));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('RN-19: a las 10:00 exactas responde 200 AUSENTE y la foto queda nula', async () => {
    const id = await cita(DIEZ);
    fijarAhora(DIEZ);

    const datos = await cambiarEstado(id, AUSENTE);

    expect(datos.estado).toBe('AUSENTE');
    const fila = await leerCita(id);
    expect(fila.estado).toBe('AUSENTE');
    expect(fila.archivoFotoReferencia).toBeNull();
  });

  it('RN-19: completar con pago una CONFIRMADA futura responde TRANSICION_INVALIDA y no crea pago', async () => {
    const id = await cita(MANANA);

    esperarTransicionInvalida(await pedirEstado(id, completarEnEfectivo(), PROPIETARIO));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('RN-19: completar a las 10:00 exactas una cita de las 10:00 responde 200', async () => {
    const id = await cita(DIEZ);
    fijarAhora(DIEZ);

    expect((await cambiarEstado(id, completarEnEfectivo())).estado).toBe('COMPLETADA');
  });

  it('RN-19 antes que el monto: una futura con monto distinto sin motivo responde TRANSICION_INVALIDA', async () => {
    const id = await cita(MANANA);

    esperarTransicionInvalida(await pedirEstado(id, completarEnEfectivo('20.00')));
    await esperarSinCambios(id, 'CONFIRMADA');
  });
});

describe('RN-16, PO-09: solo desde CONFIRMADA', () => {
  it.each<[EstadoCita, Record<string, unknown>]>([
    ['COMPLETADA', AUSENTE],
    ['COMPLETADA', completarEnEfectivo()],
    ['AUSENTE', completarEnEfectivo()],
    ['AUSENTE', AUSENTE],
    ['CANCELADA', completarEnEfectivo()],
    ['CANCELADA', AUSENTE],
  ])(
    'PO-09: una cita %s con %o responde 409 TRANSICION_INVALIDA y nada cambia',
    async (estado, cuerpo) => {
      await control();
      const id = await cita(INICIADA, { estado, conFoto: false });

      esperarTransicionInvalida(await pedirEstado(id, cuerpo));
      await esperarSinCambios(id, estado);
    },
  );

  it('RN-16: una PENDIENTE (anticipo sin pagar) ya iniciada responde TRANSICION_INVALIDA', async () => {
    await control();
    const id = await cita(INICIADA, { estado: 'PENDIENTE', anticipoVenceEn: local(HOY, '10:15') });

    esperarTransicionInvalida(await pedirEstado(id, AUSENTE));
    await esperarSinCambios(id, 'PENDIENTE');
  });

  it('estado antes que el monto: una COMPLETADA con monto distinto sin motivo responde TRANSICION_INVALIDA', async () => {
    await control();
    const id = await cita(INICIADA, { estado: 'COMPLETADA', conFoto: false });

    esperarTransicionInvalida(await pedirEstado(id, completarEnEfectivo('20.00')));
  });
});

describe('PO-13, RN-32, RN-PAG-B: un solo Pago FINAL', () => {
  const OPCIONES_LENTAS = 60_000;

  it('PO-13: completar dos veces: la segunda responde TRANSICION_INVALIDA y sigue un solo FINAL', async () => {
    const id = await cita();
    await cambiarEstado(id, completarEnEfectivo());

    esperarTransicionInvalida(
      await pedirEstado(id, { estado: 'COMPLETADA', metodo: 'DEUNA', monto: '25.00' }, PROPIETARIO),
    );

    const finales = await pagosFinales(id);
    expect(finales).toHaveLength(1);
    expect(finales[0]!.metodo).toBe('EFECTIVO');
    expect(await auditoriasDe(id)).toHaveLength(1);
  });

  it(
    'PO-13: 10 completar simultaneos: un 200, 9 TRANSICION_INVALIDA, un solo FINAL y una sola auditoria',
    async () => {
      const id = await cita();

      const respuestas = await Promise.all(
        Array.from({ length: 10 }, (_v, n) =>
          pedirEstado(id, completarEnEfectivo(), n % 2 === 0 ? USUARIO_CARLOS : PROPIETARIO),
        ),
      );

      const detalle = JSON.stringify(respuestas.map((r) => [r.status, r.body.error?.codigo]));
      expect(
        respuestas.filter((r) => r.status === 200),
        detalle,
      ).toHaveLength(1);
      const rechazadas = respuestas.filter((r) => r.body.error?.codigo === 'TRANSICION_INVALIDA');
      expect(rechazadas, detalle).toHaveLength(9);
      expect(rechazadas.every((r) => r.status === 409)).toBe(true);
      expect((await leerCita(id)).estado).toBe('COMPLETADA');
      expect(await pagosFinales(id)).toHaveLength(1);
      expect(await auditoriasDe(id)).toHaveLength(1);
    },
    OPCIONES_LENTAS,
  );

  it(
    'RN-16: COMPLETADA y AUSENTE simultaneos: gana uno; si gano AUSENTE no hay FINAL',
    async () => {
      const id = await cita();

      const respuestas = await Promise.all([
        pedirEstado(id, completarEnEfectivo(), USUARIO_CARLOS),
        pedirEstado(id, AUSENTE, PROPIETARIO),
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
      const fila = await leerCita(id);
      expect(await pagosFinales(id)).toHaveLength(fila.estado === 'COMPLETADA' ? 1 : 0);
      expect(await auditoriasDe(id)).toHaveLength(1);
    },
    OPCIONES_LENTAS,
  );

  it('RN-PAG-B: con un FINAL previo (respaldo de la BD) responde 409 PAGO_YA_REGISTRADO; la cita sigue CONFIRMADA con su foto', async () => {
    const id = await cita();
    const previo = await pago(id, { tipo: 'FINAL', monto: '25.00' });

    esperarError(await pedirEstado(id, completarEnEfectivo()), 409, 'PAGO_YA_REGISTRADO');

    const fila = await leerCita(id);
    expect(fila.estado).toBe('CONFIRMADA');
    expect(fila.archivoFotoReferencia).toBe(FOTO(id));
    const finales = await pagosFinales(id);
    expect(finales.map((f) => f.id)).toEqual([previo.id]);
    expect(await auditoriasDe(id)).toHaveLength(0);
  });
});

describe('RN-18, PO-07, D-41, D-18, PO-06: quien cierra la cita (orden de comprobaciones)', () => {
  it('RN-18, PO-07: el cliente dueno recibe 403 ACCESO_DENEGADO y nada cambia', async () => {
    const id = await cita();

    esperarError(await pedirEstado(id, completarEnEfectivo(), CLIENTE), 403, 'ACCESO_DENEGADO');
    esperarError(await pedirEstado(id, AUSENTE, CLIENTE), 403, 'ACCESO_DENEGADO');
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('rol antes que estado e inicio: el cliente dueno de una COMPLETADA o de una futura recibe ACCESO_DENEGADO', async () => {
    const completada = await cita(INICIADA, { estado: 'COMPLETADA', conFoto: false });
    const futura = await cita(MANANA);

    esperarError(await pedirEstado(completada, AUSENTE, CLIENTE), 403, 'ACCESO_DENEGADO');
    esperarError(await pedirEstado(futura, AUSENTE, CLIENTE), 403, 'ACCESO_DENEGADO');
  });

  it('D-41: un barbero de la misma barberia no asignado recibe 404, igual que una cita inexistente', async () => {
    await control();
    const id = await cita();

    const ajena = await pedirEstado(id, completarEnEfectivo(), USUARIO_LUIS);
    const inexistente = await pedirEstado(idPrueba(999_999), completarEnEfectivo(), USUARIO_LUIS);

    esperarNoEncontrado(ajena);
    esperarNoEncontrado(inexistente);
    expect(ajena.body).toEqual(inexistente.body);
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('asignacion antes que estado: el barbero no asignado ante una COMPLETADA recibe NO_ENCONTRADO', async () => {
    await control();
    const id = await cita(INICIADA, { estado: 'COMPLETADA', conFoto: false });

    esperarNoEncontrado(await pedirEstado(id, AUSENTE, USUARIO_LUIS));
  });

  it('PO-06: otra clienta (Ana) recibe 404 NO_ENCONTRADO, no ACCESO_DENEGADO', async () => {
    await control();
    const id = await cita();

    esperarNoEncontrado(await pedirEstado(id, AUSENTE, ANA));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('PO-06, RN-18: la propietaria y el barbero de otra barberia (Norte) reciben 404 NO_ENCONTRADO', async () => {
    await control();
    const id = await cita();

    esperarNoEncontrado(await pedirEstado(id, completarEnEfectivo(), PROPIETARIA_NORTE));
    esperarNoEncontrado(await pedirEstado(id, AUSENTE, USUARIO_ANDRES));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('PO-06: el propietario y el barbero de Centro no cierran una cita de Norte', async () => {
    await control();
    const id = await citaEnNorte();

    esperarNoEncontrado(await pedirEstado(id, AUSENTE, PROPIETARIO));
    esperarNoEncontrado(await pedirEstado(id, AUSENTE, USUARIO_CARLOS));
    expect((await leerCita(id)).estado).toBe('CONFIRMADA');
    // Control: la propietaria de Norte si la cierra.
    expect((await cambiarEstado(id, AUSENTE, PROPIETARIA_NORTE)).estado).toBe('AUSENTE');
  });

  it('D-18: el barbero asignado con membresia INACTIVO recibe 404 NO_ENCONTRADO', async () => {
    await control();
    const id = await cita();
    await baseDatos.membresia.updateMany({
      where: { usuarioId: USUARIO_CARLOS, barberiaId: CENTRO },
      data: { estado: 'INACTIVO' },
    });

    esperarNoEncontrado(await pedirEstado(id, AUSENTE, USUARIO_CARLOS));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it.each(['no-es-uuid', '123', '00000000-0000-4000-8000-00000000020Z'])(
    'un id que no es UUID (%s) responde NO_ENCONTRADO y no DATOS_INVALIDOS',
    async (idInvalido) => {
      await control();

      esperarNoEncontrado(await pedirEstado(idInvalido, AUSENTE));
    },
  );
});

describe('AUTENTICACION_REQUERIDA', () => {
  it('sin token responde 401 AUTENTICACION_REQUERIDA y la cita sigue CONFIRMADA', async () => {
    const id = await cita();

    const respuesta = await request(app)
      .patch(`${RUTA}/${id}/estado`)
      .set('X-Forwarded-For', ip)
      .send(AUSENTE);

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('con un token invalido responde 401 AUTENTICACION_REQUERIDA', async () => {
    const id = await cita();

    const respuesta = await request(app)
      .patch(`${RUTA}/${id}/estado`)
      .set('X-Forwarded-For', ip)
      .set({ Authorization: 'Bearer no-es-un-jwt' })
      .send(AUSENTE);

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
  });
});

describe('§10.7: documentacion de PATCH /citas/:id/estado', () => {
  it('GET /api/v1/documentacion incluye PATCH /citas/{id}/estado con token y 200, 401, 403, 404, 409 y 422', async () => {
    const { body } = await request(app).get('/api/v1/documentacion');

    const operacion = body.paths['/citas/{id}/estado']?.patch;
    expect(operacion).toBeDefined();
    expect(Object.keys(operacion.responses)).toEqual(
      expect.arrayContaining(['200', '401', '403', '404', '409', '422']),
    );
    expect(operacion.security).toEqual([{ bearer: [] }]);
  });
});

// RN-CS-C, D-105: servicio realizado al completar. La cita de "25.00" (corte) se cierra con otro
// servicio de Carlos; el horario reservado no cambia.
describe('RN-CS-C, D-105: servicio realizado al completar', () => {
  const NUEVO = idPrueba(520); // $30.00, activo, ofrecido por Carlos
  const INACTIVO = idPrueba(521); // $30.00, ofrecido, activo: false
  const NO_OFRECIDO = idPrueba(522); // $30.00, activo, Carlos no lo ofrece
  const BARATO = idPrueba(523); // $3.00, ofrecido (menor que un anticipo de "5.00")
  const TOKEN_CLIENTE = 'ExponentPushToken[cliente-d105]';

  async function servicio(
    id: string,
    precio: string,
    opciones: { activo?: boolean; ofrecido?: boolean } = {},
  ) {
    await baseDatos.servicio.create({
      data: {
        id,
        barberiaId: CENTRO,
        nombre: `Servicio ${id.slice(-3)}`,
        precio,
        duracionMinutos: 45,
        activo: opciones.activo ?? true,
      },
    });
    if (opciones.ofrecido ?? true) {
      await baseDatos.servicioBarbero.create({
        data: { barberiaId: CENTRO, perfilBarberoId: CARLOS, servicioId: id },
      });
    }
  }

  beforeEach(async () => {
    await servicio(NUEVO, '30.00');
    await servicio(INACTIVO, '30.00', { activo: false });
    await servicio(NO_OFRECIDO, '30.00', { ofrecido: false });
    await servicio(BARATO, '3.00');
  });

  const completarCon = (servicioId: string, monto?: string, motivoAjuste?: string) => ({
    estado: 'COMPLETADA',
    servicioId,
    ...(monto === undefined ? {} : { metodo: 'EFECTIVO', monto }),
    ...(motivoAjuste === undefined ? {} : { motivoAjuste }),
  });

  it('completa con otro servicio: la cita queda con su precio, el horario no cambia y el sugerido usa el precio nuevo', async () => {
    const id = await cita(INICIADA);
    await pago(id, { monto: '5.00' });
    const antes = await leerCita(id);

    // Sugerido: 30.00 - 5.00 = 25.00 (con el reservado habria sido 20.00).
    const datos = await cambiarEstado(id, completarCon(NUEVO, '25.00'));

    expect(datos.estado).toBe('COMPLETADA');
    expect(datos.servicio).toMatchObject({ id: NUEVO });
    const despues = await leerCita(id);
    expect(despues.servicioId).toBe(NUEVO);
    expect(despues.precioReserva.toFixed(2)).toBe('30.00');
    expect(despues.iniciaEn).toEqual(antes.iniciaEn);
    expect(despues.terminaEn).toEqual(antes.terminaEn);
    expect(despues.duracionReserva).toBe(antes.duracionReserva);
    const [final] = await pagosFinales(id);
    expect(final?.monto.toFixed(2)).toBe('25.00');
    expect(final?.motivoAjuste).toBeNull();
  });

  it('el monto del sugerido anterior ahora es un ajuste: pide motivo, y con motivo se acepta', async () => {
    const id = await cita(INICIADA);
    await pago(id, { monto: '5.00' });

    // 20.00 era el sugerido con el servicio reservado; con el nuevo (25.00) difiere.
    esperarInvalido(await pedirEstado(id, completarCon(NUEVO, '20.00')));
    await esperarSinCambios(id, 'CONFIRMADA');
    expect((await leerCita(id)).servicioId).toBe(CORTE);

    await cambiarEstado(id, completarCon(NUEVO, '20.00', 'Descuento de la casa'));
    const [final] = await pagosFinales(id);
    expect(final?.monto.toFixed(2)).toBe('20.00');
    expect(final?.motivoAjuste).toBe('Descuento de la casa');
  });

  it('un motivo con el monto igual al nuevo sugerido sobra: DATOS_INVALIDOS', async () => {
    const id = await cita(INICIADA);

    esperarInvalido(await pedirEstado(id, completarCon(NUEVO, '30.00', 'No hace falta')));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('si el anticipo cubre el precio del servicio realizado, se completa sin metodo ni monto', async () => {
    const id = await cita(INICIADA, { precio: '30.00' });
    await pago(id, { monto: '30.00' });

    // Con el servicio reservado y su anticipo, el sugerido ya era 0: se mantiene con otro igual.
    const datos = await cambiarEstado(id, { estado: 'COMPLETADA', servicioId: NUEVO });

    expect(datos.estado).toBe('COMPLETADA');
    expect((await leerCita(id)).servicioId).toBe(NUEVO);
    expect(await pagosFinales(id)).toHaveLength(0);
  });

  it('audita CITA_COMPLETADA con el servicio reservado en antes y el realizado en despues', async () => {
    const id = await cita(INICIADA);

    await cambiarEstado(id, completarCon(NUEVO, '30.00'));

    const [auditoria] = await auditoriasDe(id);
    expect(auditoria?.accion).toBe('CITA_COMPLETADA');
    expect(auditoria?.antes).toEqual({
      estado: 'CONFIRMADA',
      servicioId: CORTE,
      servicioNombre: expect.any(String),
      precioReserva: '25.00',
    });
    expect(auditoria?.despues).toMatchObject({
      estado: 'COMPLETADA',
      servicioId: NUEVO,
      servicioNombre: `Servicio ${NUEVO.slice(-3)}`,
      precioReserva: '30.00',
    });
  });

  it('sin servicioId, antes y despues llevan el mismo servicio', async () => {
    const id = await cita(INICIADA);

    await cambiarEstado(id, completarEnEfectivo());

    const [auditoria] = await auditoriasDe(id);
    expect(auditoria?.antes).toMatchObject({ servicioId: CORTE, precioReserva: '25.00' });
    expect(auditoria?.despues).toMatchObject({ servicioId: CORTE, precioReserva: '25.00' });
  });

  it.each([
    ['inactivo', INACTIVO, 409, 'RECURSO_INACTIVO'],
    ['de otra barberia', CORTE_NORTE, 404, 'NO_ENCONTRADO'],
    ['no ofrecido por el barbero', NO_OFRECIDO, 422, 'SERVICIO_NO_OFRECIDO'],
    ['igual al actual', CORTE, 422, 'DATOS_INVALIDOS'],
    ['inexistente', idPrueba(529), 404, 'NO_ENCONTRADO'],
  ])(
    'rechaza un servicio %s y la cita sigue CONFIRMADA sin pago ni auditoria',
    async (_caso, servicioId, estado, codigo) => {
      const id = await cita(INICIADA);

      esperarError(await pedirEstado(id, completarCon(servicioId, '25.00')), estado, codigo);

      await esperarSinCambios(id, 'CONFIRMADA');
      expect((await leerCita(id)).servicioId).toBe(CORTE);
    },
  );

  it('RN-36: un servicio mas barato que el anticipo aprobado responde ANTICIPO_SUPERA_PRECIO con detalles', async () => {
    const id = await cita(INICIADA);
    await pago(id, { monto: '5.00' });

    const respuesta = await pedirEstado(id, completarCon(BARATO));

    esperarError(respuesta, 409, 'ANTICIPO_SUPERA_PRECIO');
    expect(respuesta.body.error.detalles).toEqual({ anticipoPagado: '5.00', precioNuevo: '3.00' });
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('un anticipo igual al precio del servicio realizado si se permite', async () => {
    const id = await cita(INICIADA);
    await pago(id, { monto: '3.00' });

    const datos = await cambiarEstado(id, { estado: 'COMPLETADA', servicioId: BARATO });

    expect(datos.estado).toBe('COMPLETADA');
    expect(await pagosFinales(id)).toHaveLength(0);
  });

  it('un anticipo no aprobado no cuenta para el limite (RN-36)', async () => {
    const id = await cita(INICIADA);
    await pago(id, { monto: '5.00', estado: 'PENDIENTE' });

    const datos = await cambiarEstado(id, completarCon(BARATO, '3.00'));

    expect(datos.estado).toBe('COMPLETADA');
  });

  it('AUSENTE con servicioId es DATOS_INVALIDOS, y un servicioId que no es UUID tambien', async () => {
    const id = await cita(INICIADA);

    esperarInvalido(await pedirEstado(id, { estado: 'AUSENTE', servicioId: NUEVO }));
    esperarInvalido(await pedirEstado(id, completarCon('no-es-uuid', '25.00')));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('el estado se comprueba antes que el servicio: una COMPLETADA con servicioId inactivo responde TRANSICION_INVALIDA', async () => {
    const id = await cita(INICIADA, { estado: 'COMPLETADA' });

    esperarTransicionInvalida(await pedirEstado(id, completarCon(INACTIVO, '25.00')));
  });

  it('RN-19 antes que el servicio: una cita que aun no empieza con un servicioId inactivo responde TRANSICION_INVALIDA', async () => {
    const id = await cita(MANANA);

    esperarTransicionInvalida(await pedirEstado(id, completarCon(INACTIVO, '25.00')));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('D-41: el barbero no asignado (Luis) que manda servicioId recibe 404 y la cita no cambia', async () => {
    const id = await cita(INICIADA);

    esperarNoEncontrado(await pedirEstado(id, completarCon(NUEVO, '25.00'), USUARIO_LUIS));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('PO-06: el propietario de otra barberia recibe 404 y la cita no cambia', async () => {
    const id = await cita(INICIADA);

    esperarNoEncontrado(await pedirEstado(id, completarCon(NUEVO, '25.00'), PROPIETARIA_NORTE));
    await esperarSinCambios(id, 'CONFIRMADA');
  });

  it('el propietario de Centro tambien registra el servicio realizado', async () => {
    const id = await cita(INICIADA);

    const datos = await cambiarEstado(id, completarCon(NUEVO, '30.00'), PROPIETARIO);

    expect(datos.estado).toBe('COMPLETADA');
    expect((await leerCita(id)).servicioId).toBe(NUEVO);
  });

  it('no envia CITA_SERVICIO_CAMBIADO al cliente ni a nadie', async () => {
    instalarEnvioNotificacionesDePrueba();
    try {
      await crearDispositivoPushDePrueba({ usuarioId: CLIENTE, token: TOKEN_CLIENTE });
      await crearDispositivoPushDePrueba({
        usuarioId: USUARIO_CARLOS,
        token: 'ExponentPushToken[carlos-d105]',
      });
      const id = await cita(INICIADA);

      await cambiarEstado(id, completarCon(NUEVO, '30.00'));
      await envioNotificacionesDePrueba.esperarSilencio();

      expect(envioNotificacionesDePrueba.avisosA(TOKEN_CLIENTE)).toHaveLength(0);
      expect(envioNotificacionesDePrueba.avisosA('ExponentPushToken[carlos-d105]')).toHaveLength(0);
    } finally {
      desinstalarEnvioNotificacionesDePrueba();
    }
  });
});
