// Reasignar una cita a otro barbero, PATCH /api/v1/citas/:id/reasignar (T9.7, ADM-09, RN-PNL-B, D-64,
// D-18, D-41, NOT-02, RN-NOT-B). Especificacion: docs/especificaciones/panel-2.md (PATCH
// /citas/:id/reasignar; Avisos de las acciones del panel; Criterios "Reasignar").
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
  crearBloqueoDePrueba,
  crearCitaDePrueba,
  crearDispositivoPushDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
  POLITICA_ANTICIPO_DE_PRUEBA,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const ANDRES = IDS_PRUEBA.perfilBarberoOtra;
const CORTE = IDS_PRUEBA.servicioCorte; // 30 min
const BARBA = IDS_PRUEBA.servicioBarba; // 30 min; Diego no lo ofrece
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const PROPIETARIO = IDS_PRUEBA.propietario;
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_LUIS = idPrueba(106);
const LUIS = idPrueba(303);
const USUARIO_DIEGO = idPrueba(108);
const DIEGO = idPrueba(304);
const ANA = idPrueba(107);

const T_LUIS = 'ExponentPushToken[luis]';
const T_DIEGO = 'ExponentPushToken[diego]';
const T_CARLOS = 'ExponentPushToken[carlos]';
const T_CLIENTE = 'ExponentPushToken[cliente]';
const T_PROPIETARIO = 'ExponentPushToken[propietario]';
const T_ANDRES = 'ExponentPushToken[andres]';

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const GUAYAQUIL = '-05:00';
const HOY = '2026-12-01';
const MARTES = '2026-12-08';
const MINUTO = 60_000;
const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}:00${GUAYAQUIL}`);
const AHORA = local(HOY, '10:00');
const FOTO = (id: string) => `citas/${id}/referencia-${idPrueba(777)}.jpg`;

let numeroPrueba = 0;
let ip = '10.10.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

interface OpcionesCita {
  perfilBarberoId?: string;
  servicioId?: string;
  clienteId?: string | null;
  estado?: EstadoCita;
  hora?: string;
  fecha?: string;
}

// Por defecto: CONFIRMADA del cliente con Luis el martes a las 10:00, con foto, anticipo APROBADO
// y recordatorios enviados.
async function cita(opciones: OpcionesCita = {}) {
  const clienteId = opciones.clienteId === undefined ? CLIENTE : opciones.clienteId;
  const creada = await crearCitaDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: opciones.perfilBarberoId ?? LUIS,
    servicioId: opciones.servicioId ?? CORTE,
    clienteId,
    nombreCliente: clienteId === null ? 'Pedro Mora' : undefined,
    telefonoCliente: clienteId === null ? '+593987654321' : undefined,
    iniciaEn: local(opciones.fecha ?? MARTES, opciones.hora ?? '10:00'),
    estado: opciones.estado,
    recordatorio24hEnviadoEn: new Date(AHORA.getTime() - 60 * MINUTO),
    recordatorio1hEnviadoEn: new Date(AHORA.getTime() - 30 * MINUTO),
  });
  await baseDatos.cita.update({
    where: { id: creada.id },
    data: { archivoFotoReferencia: FOTO(creada.id), notas: 'Corte bajo' },
  });
  await baseDatos.pago.create({
    data: {
      citaId: creada.id,
      barberiaId: CENTRO,
      tipo: 'ANTICIPO',
      metodo: 'TARJETA',
      monto: '3.00',
      estado: 'APROBADO',
    },
  });
  return creada.id;
}

function pedirReasignar(
  id: string,
  cuerpo: unknown = { barberoId: DIEGO },
  usuarioId: string = PROPIETARIO,
) {
  return request(app)
    .patch(`/api/v1/citas/${id}/reasignar`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo as object);
}
// Exige 200 primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function reasignar(
  id: string,
  cuerpo: unknown = { barberoId: DIEGO },
  usuarioId: string = PROPIETARIO,
) {
  const respuesta = await pedirReasignar(id, cuerpo, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as {
    id: string;
    estado: string;
    barbero: { id: string };
  };
}
// Control para los casos de rechazo: una reasignacion valida a otra hora prueba que la ruta existe.
// Espera sus tres avisos, que salen sin esperar: uno tardio contaria como del caso que sigue.
async function control() {
  await reasignar(await cita({ hora: '16:00' }));
  await envio.esperar(
    () => [T_LUIS, T_DIEGO, T_CLIENTE].every((token) => avisosA(token).length > 0),
    'los avisos del control',
  );
  envio.reiniciar();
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

const leerCita = (id: string) => baseDatos.cita.findUniqueOrThrow({ where: { id } });
const auditoriasDe = (id: string) =>
  baseDatos.registroAuditoria.findMany({ where: { entidadId: id, accion: 'CITA_REASIGNADA' } });

// La cita no cambio: sigue con Luis, con sus datos y sin auditoria ni avisos.
async function esperarSinCambios(id: string) {
  const fila = await leerCita(id);
  expect(fila.perfilBarberoId).toBe(LUIS);
  expect(fila.estado).not.toBe('CANCELADA');
  expect(await auditoriasDe(id)).toHaveLength(0);
}

const avisosA = (token: string) => envio.avisosA(token);
const destinos = () => [...new Set(envio.enviados.flatMap((capturado) => capturado.tokens))].sort();

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.10.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  await crearUsuarioDePrueba({ id: USUARIO_LUIS, nombre: 'Luis', correo: 'luis@barberly.test' });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_LUIS,
    barberiaId: CENTRO,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE, BARBA],
  });
  await crearUsuarioDePrueba({ id: USUARIO_DIEGO, nombre: 'Diego', correo: 'diego@barberly.test' });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_DIEGO,
    barberiaId: CENTRO,
    perfilId: DIEGO,
    nombreVisible: 'Diego',
    servicioIds: [CORTE], // no ofrece Barba
  });
  for (const perfil of [CARLOS, LUIS, DIEGO]) {
    await crearHorarioDePrueba({ barberiaId: CENTRO, perfilBarberoId: perfil });
  }
  await crearHorarioDePrueba({ barberiaId: NORTE, perfilBarberoId: ANDRES });
  for (const [usuarioId, token] of [
    [USUARIO_LUIS, T_LUIS],
    [USUARIO_DIEGO, T_DIEGO],
    [USUARIO_CARLOS, T_CARLOS],
    [CLIENTE, T_CLIENTE],
    [PROPIETARIO, T_PROPIETARIO],
    [IDS_PRUEBA.barberoOtra, T_ANDRES],
  ] as const) {
    await crearDispositivoPushDePrueba({ usuarioId, token });
  }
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
});

describe('ADM-09, RN-PNL-B, D-64: PATCH /api/v1/citas/:id/reasignar', () => {
  it('ADM-09: P reasigna una CONFIRMADA de Luis a Diego: 200 { datos } con barbero.id = Diego', async () => {
    const id = await cita();

    const respuesta = await pedirReasignar(id, { barberoId: DIEGO, motivo: 'Luis se enferma' });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    expect(respuesta.body.datos).toMatchObject({
      id,
      estado: 'CONFIRMADA',
      barbero: { id: DIEGO, nombreVisible: 'Diego' },
    });
    expect((await leerCita(id)).perfilBarberoId).toBe(DIEGO);
  });

  it('D-64: conserva precio, duracion, notas, foto, horario, cliente y el Pago ANTICIPO', async () => {
    const id = await cita();
    const antes = await leerCita(id);

    await reasignar(id);

    const despues = await leerCita(id);
    expect(despues).toMatchObject({
      precioReserva: antes.precioReserva,
      duracionReserva: antes.duracionReserva,
      notas: 'Corte bajo',
      archivoFotoReferencia: FOTO(id),
      iniciaEn: antes.iniciaEn,
      terminaEn: antes.terminaEn,
      clienteId: CLIENTE,
      estado: 'CONFIRMADA',
      perfilBarberoId: DIEGO,
    });
    const pagos = await baseDatos.pago.findMany({ where: { citaId: id } });
    expect(pagos).toHaveLength(1);
    expect(pagos[0]).toMatchObject({ tipo: 'ANTICIPO', estado: 'APROBADO' });
    expect(pagos[0]?.monto.toString()).toBe('3');
  });

  it('RN-PNL-B: conserva recordatorio24hEnviadoEn y recordatorio1hEnviadoEn', async () => {
    const id = await cita();
    const antes = await leerCita(id);
    expect(antes.recordatorio24hEnviadoEn).not.toBeNull();

    await reasignar(id);

    const despues = await leerCita(id);
    expect(despues.recordatorio24hEnviadoEn).toEqual(antes.recordatorio24hEnviadoEn);
    expect(despues.recordatorio1hEnviadoEn).toEqual(antes.recordatorio1hEnviadoEn);
  });

  it('ADM-09: tambien reasigna una PENDIENTE y una cita sin cuenta (clienteId nulo)', async () => {
    const pendiente = await cita({ estado: 'PENDIENTE', hora: '11:00' });
    await baseDatos.cita.update({
      where: { id: pendiente },
      data: { anticipoVenceEn: new Date(AHORA.getTime() + 15 * MINUTO) },
    });
    const sinCuenta = await cita({ clienteId: null, hora: '12:00' });

    expect((await reasignar(pendiente)).estado).toBe('PENDIENTE');
    expect((await reasignar(sinCuenta)).barbero.id).toBe(DIEGO);
  });

  it('RN-PNL-B: audita CITA_REASIGNADA con el barbero anterior y el nuevo, y el motivo', async () => {
    const id = await cita();

    await reasignar(id, { barberoId: DIEGO, motivo: 'Luis se enferma' });

    const registros = await auditoriasDe(id);
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      accion: 'CITA_REASIGNADA',
      actorId: PROPIETARIO,
      barberiaId: CENTRO,
      entidadId: id,
    });
    const texto = JSON.stringify(registros[0]);
    expect(texto).toContain(LUIS);
    expect(texto).toContain(DIEGO);
    expect(texto).not.toContain('991234567');
  });

  it('NOT-02, RN-NOT-B: Luis recibe CITA_CANCELADA; Diego y el cliente reciben CITA_CREADA; el propietario no recibe nada', async () => {
    const id = await cita();

    await reasignar(id);

    await envio.esperar(
      () =>
        avisosA(T_LUIS).length > 0 && avisosA(T_DIEGO).length > 0 && avisosA(T_CLIENTE).length > 0,
      'avisos para Luis, Diego y el cliente',
    );
    expect(avisosA(T_LUIS)).toEqual([
      {
        titulo: 'Cita reasignada',
        cuerpo: expect.stringContaining('Diego atenderá'),
        datos: { tipo: 'CITA_CANCELADA', citaId: id },
      },
    ]);
    expect(avisosA(T_DIEGO)).toEqual([
      {
        titulo: 'Nueva cita',
        cuerpo: expect.stringMatching(/^Corte.+, /),
        datos: { tipo: 'CITA_CREADA', citaId: id },
      },
    ]);
    expect(avisosA(T_CLIENTE)).toEqual([
      {
        titulo: 'Tu cita cambió de barbero',
        // D-126: todo aviso al cliente sobre una cita nombra la barberia.
        cuerpo: expect.stringMatching(
          /^Diego te atenderá · Corte.+ en Barberia Centro · martes 8 dic, 10:00\.$/,
        ),
        datos: { tipo: 'CITA_CREADA', citaId: id },
      },
    ]);
    expect(destinos()).toEqual([T_LUIS, T_DIEGO, T_CLIENTE].sort());
  });

  it('D-126: reasignar una PENDIENTE por anticipo no avisa a nadie y no deja avisos en la bandeja', async () => {
    const id = await cita({ estado: 'PENDIENTE', hora: '11:00' });
    await baseDatos.cita.update({
      where: { id },
      data: {
        anticipoVenceEn: new Date(AHORA.getTime() + 15 * MINUTO),
        politicaAnticipo: POLITICA_ANTICIPO_DE_PRUEBA,
      },
    });

    await reasignar(id);
    await envio.esperarSilencio();

    expect(envio.enviados).toEqual([]);
    expect(await baseDatos.notificacion.count()).toBe(0);
  });

  it('D-67: una cita sin cuenta avisa solo a Luis y a Diego (nunca a un cliente sin cuenta)', async () => {
    const id = await cita({ clienteId: null });

    await reasignar(id);

    await envio.esperar(
      () => avisosA(T_LUIS).length > 0 && avisosA(T_DIEGO).length > 0,
      'avisos para Luis y Diego',
    );
    expect(destinos()).toEqual([T_LUIS, T_DIEGO].sort());
  });

  it('RN-NOT-A: el aviso sale despues del commit: al enviar, la cita ya se lee con Diego', async () => {
    const id = await cita();
    envio.alEnviar(({ aviso }) =>
      'citaId' in aviso.datos
        ? baseDatos.cita.findUnique({ where: { id: aviso.datos.citaId } })
        : Promise.resolve(null),
    );

    await reasignar(id);

    await envio.esperar(() => envio.observaciones.length >= 3, 'los tres avisos');
    for (const vista of await Promise.all(envio.observaciones)) {
      expect(vista).toMatchObject({ id, perfilBarberoId: DIEGO });
    }
  });

  it.each(['excepcion', 'rechazo'] as const)(
    'RN-NOT-A: con EnvioNotificaciones fallando (%s) responde 200 y la cita queda con Diego',
    async (fallo) => {
      const id = await cita();
      envio.fallar(fallo);

      await reasignar(id);

      await envio.esperar(() => envio.enviados.length > 0, 'el intento de envio');
      expect((await leerCita(id)).perfilBarberoId).toBe(DIEGO);
    },
  );

  it('RN-04: Diego libre justo antes y justo despues (09:30-10:00 y 10:30-11:00) permite reasignar a las 10:00', async () => {
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: DIEGO,
      servicioId: CORTE,
      clienteId: ANA,
      iniciaEn: local(MARTES, '09:30'),
    });
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: DIEGO,
      servicioId: CORTE,
      clienteId: ANA,
      iniciaEn: local(MARTES, '10:30'),
    });

    expect((await reasignar(await cita())).barbero.id).toBe(DIEGO);
  });

  it('HORARIO_OCUPADO: con una cita activa de Diego que se solapa; la cita sigue con Luis', async () => {
    await control();
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: DIEGO,
      servicioId: CORTE,
      clienteId: ANA,
      iniciaEn: local(MARTES, '10:15'),
    });
    const id = await cita();
    envio.reiniciar();

    esperarError(await pedirReasignar(id), 409, 'HORARIO_OCUPADO');

    await esperarSinCambios(id);
    await envio.esperarSilencio();
    expect(envio.enviados).toEqual([]);
    expect(await baseDatos.pago.count({ where: { citaId: id } })).toBe(1);
  });

  it('RN-34: una PENDIENTE vencida de Diego no ocupa su horario', async () => {
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: DIEGO,
      servicioId: CORTE,
      clienteId: ANA,
      iniciaEn: local(MARTES, '10:00'),
      estado: 'PENDIENTE',
      anticipoVenceEn: new Date(AHORA.getTime() - MINUTO),
    });

    expect((await reasignar(await cita())).barbero.id).toBe(DIEGO);
  });

  it('SERVICIO_NO_OFRECIDO: Diego no ofrece Barba; la cita sigue con Luis', async () => {
    await control();
    const id = await cita({ servicioId: BARBA });

    esperarError(await pedirReasignar(id), 422, 'SERVICIO_NO_OFRECIDO');

    await esperarSinCambios(id);
  });

  it('FUERA_DE_HORARIO: la cita a las 18:45 con Diego que cierra a las 18:00', async () => {
    await baseDatos.horarioAtencion.updateMany({
      where: { perfilBarberoId: DIEGO },
      data: { horaCierre: '18:00' },
    });
    await control();
    const id = await cita({ hora: '18:45' });

    esperarError(await pedirReasignar(id), 422, 'FUERA_DE_HORARIO');

    await esperarSinCambios(id);
  });

  it('BARBERO_NO_DISPONIBLE: con un bloqueo de Diego sobre el horario de la cita', async () => {
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: DIEGO,
      iniciaEn: local(MARTES, '09:00'),
      terminaEn: local(MARTES, '12:00'),
    });
    await control();
    const id = await cita({ hora: '10:00' });

    esperarError(await pedirReasignar(id), 409, 'BARBERO_NO_DISPONIBLE');

    await esperarSinCambios(id);
  });

  it('RECURSO_INACTIVO: Diego con membresia INACTIVO', async () => {
    await control();
    const id = await cita({ hora: '17:00' });
    await baseDatos.membresia.updateMany({
      where: { usuarioId: USUARIO_DIEGO, barberiaId: CENTRO },
      data: { estado: 'INACTIVO' },
    });

    esperarError(await pedirReasignar(id), 409, 'RECURSO_INACTIVO');

    await esperarSinCambios(id);
  });

  it('TRANSICION_INVALIDA: una cita ya iniciada (iniciaEn <= ahora)', async () => {
    await control();
    const iniciada = await cita({ fecha: HOY, hora: '09:30' });
    const justoAhora = await cita({ fecha: HOY, hora: '10:00', clienteId: null });

    esperarError(await pedirReasignar(iniciada), 409, 'TRANSICION_INVALIDA');
    esperarError(await pedirReasignar(justoAhora), 409, 'TRANSICION_INVALIDA');

    await esperarSinCambios(iniciada);
    await esperarSinCambios(justoAhora);
  });

  it('ADM-09: una cita que empieza un minuto despues de ahora si se reasigna', async () => {
    const id = await cita({ fecha: HOY, hora: '10:01' });

    expect((await reasignar(id)).barbero.id).toBe(DIEGO);
  });

  it('TRANSICION_INVALIDA: una PENDIENTE con anticipoVenceEn ya pasado no se reasigna (RN-34)', async () => {
    await control();
    const id = await cita({ estado: 'PENDIENTE', hora: '17:00' });
    await baseDatos.cita.update({
      where: { id },
      data: { anticipoVenceEn: new Date(AHORA.getTime() - MINUTO) },
    });

    esperarError(await pedirReasignar(id), 409, 'TRANSICION_INVALIDA');

    await esperarSinCambios(id);
  });

  it.each<EstadoCita>(['COMPLETADA', 'AUSENTE', 'CANCELADA'])(
    'TRANSICION_INVALIDA: una cita %s no se reasigna',
    async (estado) => {
      await control();
      const id = await cita({ estado, hora: '17:00' });

      esperarError(await pedirReasignar(id), 409, 'TRANSICION_INVALIDA');

      expect((await leerCita(id)).perfilBarberoId).toBe(LUIS);
      expect(await auditoriasDe(id)).toHaveLength(0);
    },
  );

  it('DATOS_INVALIDOS: reasignar al mismo barbero', async () => {
    await control();
    const id = await cita();

    esperarInvalido(await pedirReasignar(id, { barberoId: LUIS }));

    await esperarSinCambios(id);
  });

  it.each<[string, unknown]>([
    ['sin barberoId', {}],
    ['barberoId que no es UUID', { barberoId: 'diego' }],
    ['motivo de 201 caracteres', { barberoId: DIEGO, motivo: 'a'.repeat(201) }],
    ['campo extra', { barberoId: DIEGO, estado: 'CANCELADA' }],
  ])('DATOS_INVALIDOS: %s', async (_nombre, cuerpo) => {
    await control();
    const id = await cita();

    esperarInvalido(await pedirReasignar(id, cuerpo));

    await esperarSinCambios(id);
  });

  it('ADM-09: el motivo de 200 caracteres es valido', async () => {
    expect(
      (await reasignar(await cita(), { barberoId: DIEGO, motivo: 'a'.repeat(200) })).barbero.id,
    ).toBe(DIEGO);
  });

  it('sin token → 401', async () => {
    const id = await cita();

    const respuesta = await request(app)
      .patch(`/api/v1/citas/${id}/reasignar`)
      .set('X-Forwarded-For', ip)
      .send({ barberoId: DIEGO });

    expect(respuesta.status).toBe(401);
  });

  it('ADM-09, D-18: B (el barbero asignado y otro de la barberia) recibe ACCESO_DENEGADO', async () => {
    await control();
    const id = await cita();

    esperarError(
      await pedirReasignar(id, { barberoId: DIEGO }, USUARIO_LUIS),
      403,
      'ACCESO_DENEGADO',
    );
    esperarError(
      await pedirReasignar(id, { barberoId: DIEGO }, USUARIO_CARLOS),
      403,
      'ACCESO_DENEGADO',
    );

    await esperarSinCambios(id);
  });

  it('ADM-09: el cliente dueno de la cita recibe 403 ACCESO_DENEGADO y la cita no cambia', async () => {
    await control();
    const id = await cita();

    const respuesta = await pedirReasignar(id, { barberoId: DIEGO }, CLIENTE);

    esperarError(respuesta, 403, 'ACCESO_DENEGADO');
    await esperarSinCambios(id);
  });

  it('aislamiento: la propietaria de otra barberia recibe NO_ENCONTRADO y la cita no cambia', async () => {
    await control();
    const id = await cita();

    esperarNoEncontrado(await pedirReasignar(id, { barberoId: DIEGO }, PROPIETARIA_NORTE));

    await esperarSinCambios(id);
  });

  it('aislamiento: una cita de Norte (id ajeno) → NO_ENCONTRADO para el propietario de Centro', async () => {
    await control();
    const ajena = await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      servicioId: CORTE_NORTE,
      clienteId: ANA,
      iniciaEn: local(MARTES, '10:00'),
    });

    esperarNoEncontrado(await pedirReasignar(ajena.id, { barberoId: DIEGO }));
    esperarNoEncontrado(await pedirReasignar(ajena.id, { barberoId: ANDRES }));

    expect((await leerCita(ajena.id)).perfilBarberoId).toBe(ANDRES);
  });

  it('aislamiento: un barbero de otra barberia como destino → NO_ENCONTRADO', async () => {
    await control();
    const id = await cita();

    esperarNoEncontrado(await pedirReasignar(id, { barberoId: ANDRES }));

    await esperarSinCambios(id);
  });

  it('una cita inexistente → NO_ENCONTRADO', async () => {
    await control();

    esperarNoEncontrado(await pedirReasignar(idPrueba(999_999)));
  });
});

describe('ADM-09, PO-05: concurrencia de PATCH /citas/:id/reasignar', () => {
  const OPCIONES_LENTAS = 60_000;

  it(
    'ADM-09: dos reasignaciones simultaneas de citas distintas al mismo horario de Diego: solo una tiene exito',
    async () => {
      // Luis y Carlos tienen cada uno una cita a las 10:00; Diego solo puede tomar una.
      const deLuis = await cita();
      const deCarlos = await cita({ perfilBarberoId: CARLOS, clienteId: ANA });

      const respuestas = await Promise.all([pedirReasignar(deLuis), pedirReasignar(deCarlos)]);

      expect(respuestas.filter((r) => r.status === 200)).toHaveLength(1);
      const ocupadas = respuestas.filter((r) => r.body.error?.codigo === 'HORARIO_OCUPADO');
      expect(ocupadas).toHaveLength(1);
      expect(ocupadas[0]?.status).toBe(409);
      expect(await baseDatos.cita.count({ where: { perfilBarberoId: DIEGO } })).toBe(1);
      expect(
        await baseDatos.registroAuditoria.count({ where: { accion: 'CITA_REASIGNADA' } }),
      ).toBe(1);
    },
    OPCIONES_LENTAS,
  );

  it(
    'ADM-09: reasignaciones cruzadas simultaneas (Luis a Diego y Diego a Luis) terminan sin bloqueo mutuo',
    async () => {
      const deLuis = await cita({ hora: '10:00' });
      const deDiego = await cita({ perfilBarberoId: DIEGO, hora: '11:00', clienteId: ANA });

      const respuestas = await Promise.all([
        pedirReasignar(deLuis, { barberoId: DIEGO }),
        pedirReasignar(deDiego, { barberoId: LUIS }),
      ]);

      expect(respuestas.map((r) => r.status)).toEqual([200, 200]);
      expect((await leerCita(deLuis)).perfilBarberoId).toBe(DIEGO);
      expect((await leerCita(deDiego)).perfilBarberoId).toBe(LUIS);
    },
    OPCIONES_LENTAS,
  );
});
