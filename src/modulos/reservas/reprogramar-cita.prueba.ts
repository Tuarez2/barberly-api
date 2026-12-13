// Reprogramar cita, PATCH /api/v1/citas/:id/reprogramar (E4D.C, T10.9, RES-11, D-71).
// Cubre autorizacion, plazo, reglas de horario, maxCitasActivas, concurrencia (2 reprogramaciones
// simultaneas al mismo hueco), cambio de barbero, mismo barbero, conservacion de precio/duracion/
// notas/foto/anticipo, reinicio de recordatorios, auditoria CITA_REPROGRAMADA, avisos (nunca al
// cliente), excluirCitaId en disponibilidad, hora nueva dentro del plazo y lista de espera (D-52).
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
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
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import { ofrecerHorariosLiberados } from '../../tareas/ofrecer-horarios-liberados';

const RUTA = '/api/v1/citas';
const CENTRO = IDS_PRUEBA.barberia;
const CARLOS = IDS_PRUEBA.perfilBarbero; // usuario: IDS_PRUEBA.barbero
const BARBERO_USUARIO = IDS_PRUEBA.barbero;
const PROPIETARIO = IDS_PRUEBA.propietario;
const CORTE = IDS_PRUEBA.servicioCorte; // 30 min, $10.00
const BARBA = IDS_PRUEBA.servicioBarba;
const CLIENTE = IDS_PRUEBA.cliente;
const ANA = idPrueba(107);
const LUIS_USUARIO = idPrueba(108);
const TELEFONO_BARBERIA = '042345678';

// 2026-12-01 es martes (diaSemana = 2); 2026-12-02 es miercoles (diaSemana = 3).
const HOY = '2026-12-01';
const MANANA = '2026-12-02';
const GUAYAQUIL = '-05:00';
const MINUTO = 60_000;

const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}:00${GUAYAQUIL}`);
const AHORA = local(HOY, '09:00');

let numeroPrueba = 0;
let ip = '10.6.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let luisBarberoId = '';

const auth = (usuarioId: string) => ({
  ...cabeceraDePrueba(tokenDePrueba(usuarioId)),
  'X-Forwarded-For': ip,
});

async function esperarAvisos(esperados: number): Promise<void> {
  await envio.esperar(() => envio.enviados.length >= esperados, `${esperados} aviso(s)`);
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
  instalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  desinstalarEnvioNotificacionesDePrueba();
  restaurarAhora();
  await limpiarBase();
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.6.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  envio.reiniciar();
  fijarAhora(AHORA);
  await limpiarBase();
  await escenarioBase();

  await crearUsuarioDePrueba({
    id: ANA,
    nombre: 'Ana Cliente',
    correo: 'ana.reprog@barberly.test',
  });
  await crearUsuarioDePrueba({
    id: LUIS_USUARIO,
    nombre: 'Luis Barbero',
    correo: 'luis.reprog@barberly.test',
  });
  const luis = await crearBarberoDePrueba({
    barberiaId: CENTRO,
    usuarioId: LUIS_USUARIO,
    nombreVisible: 'Luis',
    servicioIds: [CORTE, BARBA],
  });
  luisBarberoId = luis.perfil.id;

  // Horarios martes (2) y miercoles (3): 09:00 a 18:00 para barberia, Carlos y Luis.
  await baseDatos.horarioAtencion.createMany({
    data: [2, 3].flatMap((diaSemana) => [
      {
        barberiaId: CENTRO,
        perfilBarberoId: null,
        diaSemana,
        horaApertura: '09:00',
        horaCierre: '18:00',
      },
      {
        barberiaId: CENTRO,
        perfilBarberoId: CARLOS,
        diaSemana,
        horaApertura: '09:00',
        horaCierre: '18:00',
      },
      {
        barberiaId: CENTRO,
        perfilBarberoId: luisBarberoId,
        diaSemana,
        horaApertura: '09:00',
        horaCierre: '18:00',
      },
    ]),
  });

  await crearDispositivoPushDePrueba({
    usuarioId: BARBERO_USUARIO,
    token: 'ExponentPushToken[carlos-reprog]',
  });
  await crearDispositivoPushDePrueba({
    usuarioId: LUIS_USUARIO,
    token: 'ExponentPushToken[luis-reprog]',
  });
  await crearDispositivoPushDePrueba({
    usuarioId: CLIENTE,
    token: 'ExponentPushToken[cliente-reprog]',
  });
});

afterEach(() => {
  restaurarAhora();
});

describe('E4D.C (T10.9, RES-11, D-71): PATCH /api/v1/citas/:id/reprogramar', () => {
  it('exige autenticacion (401), devuelve 404 para cita ajena o id invalido y 403 al personal', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: local(MANANA, '10:00'),
    });
    const nuevaHora = local(MANANA, '11:00').toISOString();

    const sinSesion = await request(app)
      .patch(`${RUTA}/${cita.id}/reprogramar`)
      .set('X-Forwarded-For', ip)
      .send({ iniciaEn: nuevaHora });
    expect(sinSesion.status).toBe(401);

    const ajena = await request(app)
      .patch(`${RUTA}/${cita.id}/reprogramar`)
      .set(auth(ANA))
      .send({ iniciaEn: nuevaHora });
    expect(ajena.status).toBe(404);
    expect(ajena.body.error.codigo).toBe('NO_ENCONTRADO');

    const noUuid = await request(app)
      .patch(`${RUTA}/no-es-uuid/reprogramar`)
      .set(auth(CLIENTE))
      .send({ iniciaEn: nuevaHora });
    expect(noUuid.status).toBe(404);

    const barbero = await request(app)
      .patch(`${RUTA}/${cita.id}/reprogramar`)
      .set(auth(BARBERO_USUARIO))
      .send({ iniciaEn: nuevaHora });
    expect(barbero.status).toBe(403);
    expect(barbero.body.error.codigo).toBe('ACCESO_DENEGADO');

    const propietario = await request(app)
      .patch(`${RUTA}/${cita.id}/reprogramar`)
      .set(auth(PROPIETARIO))
      .send({ iniciaEn: nuevaHora });
    expect(propietario.status).toBe(403);
    expect(propietario.body.error.codigo).toBe('ACCESO_DENEGADO');
  });

  it('rechaza fuera de plazo (CANCELACION_TARDIA con telefono), estado final y PENDIENTE vencida', async () => {
    // minutosMinCancelacion = 120; AHORA = 09:00 -> cita a las 10:30 esta a 90 min (fuera de plazo).
    const fueraPlazo = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: local(HOY, '10:30'),
    });

    const respTardia = await request(app)
      .patch(`${RUTA}/${fueraPlazo.id}/reprogramar`)
      .set(auth(CLIENTE))
      .send({ iniciaEn: local(MANANA, '11:00').toISOString() });
    expect(respTardia.status).toBe(409);
    expect(respTardia.body.error.codigo).toBe('CANCELACION_TARDIA');
    expect(respTardia.body.error.detalles).toEqual({ telefono: TELEFONO_BARBERIA });

    const cancelada = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: local(MANANA, '10:00'),
      estado: 'CANCELADA',
    });
    const respCancelada = await request(app)
      .patch(`${RUTA}/${cancelada.id}/reprogramar`)
      .set(auth(CLIENTE))
      .send({ iniciaEn: local(MANANA, '11:00').toISOString() });
    expect(respCancelada.status).toBe(409);
    expect(respCancelada.body.error.codigo).toBe('TRANSICION_INVALIDA');

    const pendienteVencida = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: local(MANANA, '12:00'),
      estado: 'PENDIENTE',
      anticipoVenceEn: new Date(AHORA.getTime() - MINUTO),
    });
    const respVencida = await request(app)
      .patch(`${RUTA}/${pendienteVencida.id}/reprogramar`)
      .set(auth(CLIENTE))
      .send({ iniciaEn: local(MANANA, '13:00').toISOString() });
    expect(respVencida.status).toBe(409);
    expect(respVencida.body.error.codigo).toBe('TRANSICION_INVALIDA');
  });

  it('valida horario ocupado, bloqueo, fuera de horario, cruce del cliente, misma hora y no cuenta maxCitasActivas', async () => {
    // Barberia con maxCitasActivas = 2; cliente ya tiene 2 citas activas.
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { maxCitasActivas: 2 } });

    const citaPropia = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: local(MANANA, '10:00'),
    });
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: local(MANANA, '15:00'),
    });
    // Cita de otro cliente a las 11:00 con Carlos.
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: ANA,
      iniciaEn: local(MANANA, '11:00'),
    });
    // Bloqueo de Carlos de 12:00 a 13:00.
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      iniciaEn: local(MANANA, '12:00'),
      terminaEn: local(MANANA, '13:00'),
    });

    // Horario ocupado.
    const ocupado = await request(app)
      .patch(`${RUTA}/${citaPropia.id}/reprogramar`)
      .set(auth(CLIENTE))
      .send({ iniciaEn: local(MANANA, '11:00').toISOString() });
    expect(ocupado.status).toBe(409);
    expect(ocupado.body.error.codigo).toBe('HORARIO_OCUPADO');

    // Bloqueo.
    const bloqueado = await request(app)
      .patch(`${RUTA}/${citaPropia.id}/reprogramar`)
      .set(auth(CLIENTE))
      .send({ iniciaEn: local(MANANA, '12:00').toISOString() });
    expect(bloqueado.status).toBe(409);
    expect(bloqueado.body.error.codigo).toBe('BARBERO_NO_DISPONIBLE');

    // Fuera de horario (18:00 es cierre).
    const fueraHorario = await request(app)
      .patch(`${RUTA}/${citaPropia.id}/reprogramar`)
      .set(auth(CLIENTE))
      .send({ iniciaEn: local(MANANA, '18:00').toISOString() });
    expect(fueraHorario.status).toBe(422);
    expect(fueraHorario.body.error.codigo).toBe('FUERA_DE_HORARIO');

    // Cruce con otra cita del cliente (15:00 con Luis).
    const cruce = await request(app)
      .patch(`${RUTA}/${citaPropia.id}/reprogramar`)
      .set(auth(CLIENTE))
      .send({ iniciaEn: local(MANANA, '15:00').toISOString(), barberoId: luisBarberoId });
    expect(cruce.status).toBe(409);
    expect(cruce.body.error.codigo).toBe('CRUCE_DEL_CLIENTE');

    // Misma hora y mismo barbero -> 422.
    const igual = await request(app)
      .patch(`${RUTA}/${citaPropia.id}/reprogramar`)
      .set(auth(CLIENTE))
      .send({ iniciaEn: local(MANANA, '10:00').toISOString() });
    expect(igual.status).toBe(422);
    expect(igual.body.error.codigo).toBe('DATOS_INVALIDOS');

    // Con 2/2 citas activas, si permite reprogramar a las 14:00 (no dispara LIMITE_DE_CITAS).
    const exito = await request(app)
      .patch(`${RUTA}/${citaPropia.id}/reprogramar`)
      .set(auth(CLIENTE))
      .send({ iniciaEn: local(MANANA, '14:00').toISOString() });
    expect(exito.status).toBe(200);
    expect(exito.body.datos.iniciaEn).toBe(local(MANANA, '14:00').toISOString());
    expect(exito.body.datos.barbero.id).toBe(CARLOS);

    // Mismo barbero: un solo aviso CITA_CREADA al barbero y ninguno al cliente.
    await esperarAvisos(1);
    expect(envio.enviados).toHaveLength(1);
    expect(envio.enviados[0]?.tokens).toEqual(['ExponentPushToken[carlos-reprog]']);
    expect(envio.enviados[0]?.aviso.datos).toEqual({
      tipo: 'CITA_CREADA',
      citaId: citaPropia.id,
      notificacionId: expect.any(String),
    });
    expect(envio.enviados[0]?.aviso.titulo).toBe('Cita reprogramada');
  });

  it('cambio de barbero conserva precio, duracion, notas, foto y anticipo, reinicia recordatorios, audita y avisa a ambos barberos (nunca al cliente)', async () => {
    const citaOriginal = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: local(MANANA, '10:00'),
    });
    // Marcar recordatorios enviados, notas, foto de referencia y Pago ANTICIPO APROBADO.
    await baseDatos.cita.update({
      where: { id: citaOriginal.id },
      data: {
        notas: 'Degradado bajo',
        archivoFotoReferencia: `citas/${citaOriginal.id}/referencia-test.jpg`,
        recordatorio24hEnviadoEn: AHORA,
        recordatorio1hEnviadoEn: AHORA,
        precioReserva: '12.50',
        duracionReserva: 45,
        terminaEn: new Date(local(MANANA, '10:00').getTime() + 45 * MINUTO),
      },
    });
    await baseDatos.pago.create({
      data: {
        citaId: citaOriginal.id,
        barberiaId: CENTRO,
        tipo: 'ANTICIPO',
        metodo: 'TARJETA',
        monto: '5.00',
        estado: 'APROBADO',
      },
    });
    // Aunque el servicio cambie de precio y duracion despues, se conservan los de la reserva original.
    await baseDatos.servicio.update({
      where: { id: CORTE },
      data: { precio: '20.00', duracionMinutos: 60 },
    });

    const nuevaHora = local(MANANA, '13:00');
    const resp = await request(app)
      .patch(`${RUTA}/${citaOriginal.id}/reprogramar`)
      .set(auth(CLIENTE))
      .send({ iniciaEn: nuevaHora.toISOString(), barberoId: luisBarberoId });

    expect(resp.status).toBe(200);
    expect(resp.body.datos).toMatchObject({
      id: citaOriginal.id,
      iniciaEn: nuevaHora.toISOString(),
      terminaEn: new Date(nuevaHora.getTime() + 45 * MINUTO).toISOString(),
      precioReserva: '12.50',
      duracionReserva: 45,
      notas: 'Degradado bajo',
      barbero: { id: luisBarberoId, nombreVisible: 'Luis' },
    });

    const enBase = await baseDatos.cita.findUniqueOrThrow({
      where: { id: citaOriginal.id },
      include: { pagos: true },
    });
    expect(enBase.archivoFotoReferencia).toBe(`citas/${citaOriginal.id}/referencia-test.jpg`);
    expect(enBase.recordatorio24hEnviadoEn).toBeNull();
    expect(enBase.recordatorio1hEnviadoEn).toBeNull();
    expect(enBase.pagos).toHaveLength(1);
    expect(enBase.pagos[0]?.tipo).toBe('ANTICIPO');
    expect(enBase.pagos[0]?.monto.toFixed(2)).toBe('5.00');

    const auditoria = await baseDatos.registroAuditoria.findFirst({
      where: { entidadId: citaOriginal.id, accion: 'CITA_REPROGRAMADA' },
    });
    expect(auditoria).not.toBeNull();
    expect(auditoria?.actorId).toBe(CLIENTE);
    expect(auditoria?.antes).toEqual({
      perfilBarberoId: CARLOS,
      iniciaEn: local(MANANA, '10:00').toISOString(),
      terminaEn: new Date(local(MANANA, '10:00').getTime() + 45 * MINUTO).toISOString(),
    });
    expect(auditoria?.despues).toEqual({
      perfilBarberoId: luisBarberoId,
      iniciaEn: nuevaHora.toISOString(),
      terminaEn: new Date(nuevaHora.getTime() + 45 * MINUTO).toISOString(),
    });

    // Avisos: Carlos recibe CITA_CANCELADA, Luis recibe CITA_CREADA, cliente ninguno.
    await esperarAvisos(2);
    expect(envio.enviados).toHaveLength(2);
    const paraCarlos = envio.enviados.find((e) =>
      e.tokens.includes('ExponentPushToken[carlos-reprog]'),
    );
    const paraLuis = envio.enviados.find((e) =>
      e.tokens.includes('ExponentPushToken[luis-reprog]'),
    );
    const paraCliente = envio.enviados.find((e) =>
      e.tokens.includes('ExponentPushToken[cliente-reprog]'),
    );
    expect(paraCarlos?.aviso.datos).toEqual({
      tipo: 'CITA_CANCELADA',
      citaId: citaOriginal.id,
      notificacionId: expect.any(String),
    });
    expect(paraLuis?.aviso.datos).toEqual({
      tipo: 'CITA_CREADA',
      citaId: citaOriginal.id,
      notificacionId: expect.any(String),
    });
    expect(paraCliente).toBeUndefined();
  });

  it('dos reprogramaciones simultaneas al mismo hueco: solo una gana y la perdedora conserva su horario anterior', async () => {
    const citaCliente = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: local(MANANA, '10:00'),
    });
    const citaAna = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: ANA,
      iniciaEn: local(MANANA, '11:00'),
    });
    const destinoComun = local(MANANA, '14:00').toISOString();

    const [r1, r2] = await Promise.all([
      request(app)
        .patch(`${RUTA}/${citaCliente.id}/reprogramar`)
        .set(auth(CLIENTE))
        .send({ iniciaEn: destinoComun }),
      request(app)
        .patch(`${RUTA}/${citaAna.id}/reprogramar`)
        .set(auth(ANA))
        .send({ iniciaEn: destinoComun }),
    ]);

    const estados = [r1.status, r2.status].sort((a, b) => a - b);
    expect(estados).toEqual([200, 409]);
    const fallo = r1.status === 409 ? r1 : r2;
    expect(fallo.body.error.codigo).toBe('HORARIO_OCUPADO');

    const [enBaseCliente, enBaseAna] = await Promise.all([
      baseDatos.cita.findUniqueOrThrow({ where: { id: citaCliente.id } }),
      baseDatos.cita.findUniqueOrThrow({ where: { id: citaAna.id } }),
    ]);
    if (r1.status === 200) {
      expect(enBaseCliente.iniciaEn.toISOString()).toBe(destinoComun);
      expect(enBaseAna.iniciaEn.toISOString()).toBe(local(MANANA, '11:00').toISOString());
    } else {
      expect(enBaseAna.iniciaEn.toISOString()).toBe(destinoComun);
      expect(enBaseCliente.iniciaEn.toISOString()).toBe(local(MANANA, '10:00').toISOString());
    }
  });

  it('permite mover a una hora cuyo nuevo plazo de cancelacion ya vencio (devuelve puedeCancelar: false) y soporta excluirCitaId solo para el duenio', async () => {
    // Servicio de 60 min para probar corrimiento parcial de 10:00-11:00 a 10:30-11:30.
    await baseDatos.servicio.update({ where: { id: CORTE }, data: { duracionMinutos: 60 } });
    const citaPropia = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: local(MANANA, '10:00'),
    });
    await baseDatos.cita.update({
      where: { id: citaPropia.id },
      data: {
        duracionReserva: 60,
        terminaEn: new Date(local(MANANA, '10:00').getTime() + 60 * MINUTO),
      },
    });

    const inicioCorrer = local(MANANA, '10:30').toISOString();
    // Para el duenio, excluirCitaId libera las 10:30; para otro cliente se ignora.
    const dispDuenio = await request(app)
      .get(`/api/v1/barberias/${CENTRO}/disponibilidad`)
      .query({
        servicioId: CORTE,
        barberoId: CARLOS,
        fecha: MANANA,
        excluirCitaId: citaPropia.id,
      })
      .set(auth(CLIENTE));
    expect(dispDuenio.status).toBe(200);
    expect(
      (dispDuenio.body.datos.horarios as Array<{ iniciaEn: string }>).some(
        (h) => h.iniciaEn === inicioCorrer,
      ),
    ).toBe(true);

    const dispAjena = await request(app)
      .get(`/api/v1/barberias/${CENTRO}/disponibilidad`)
      .query({
        servicioId: CORTE,
        barberoId: CARLOS,
        fecha: MANANA,
        excluirCitaId: citaPropia.id,
      })
      .set(auth(ANA));
    expect(dispAjena.status).toBe(200);
    expect(
      (dispAjena.body.datos.horarios as Array<{ iniciaEn: string }>).some(
        (h) => h.iniciaEn === inicioCorrer,
      ),
    ).toBe(false);

    // Ahora reprograma la cita de mañana a HOY 10:00 (AHORA=09:00, anticipacion=30m -> valido;
    // pero minutosMinCancelacion=120 -> 10:00 - 120m = 08:00 <= 09:00 -> puedeCancelar: false).
    const resp = await request(app)
      .patch(`${RUTA}/${citaPropia.id}/reprogramar`)
      .set(auth(CLIENTE))
      .send({ iniciaEn: local(HOY, '10:00').toISOString() });
    expect(resp.status).toBe(200);
    expect(resp.body.datos.iniciaEn).toBe(local(HOY, '10:00').toISOString());
    expect(resp.body.datos.puedeCancelar).toBe(false);
  });

  it('el horario liberado al reprogramar se ofrece a la lista de espera (D-52)', async () => {
    // Jornada de Carlos mañana reducida a un solo bloque de 10:00 a 10:30 ocupado por citaPropia.
    await baseDatos.horarioAtencion.updateMany({
      where: { barberiaId: CENTRO, perfilBarberoId: CARLOS, diaSemana: 3 },
      data: { horaApertura: '10:00', horaCierre: '10:30' },
    });
    const citaPropia = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: local(MANANA, '10:00'),
    });
    // Ana esta en lista de espera para Carlos mañana.
    await baseDatos.listaEspera.create({
      data: {
        barberiaId: CENTRO,
        clienteId: ANA,
        servicioId: CORTE,
        perfilBarberoId: CARLOS,
        fecha: MANANA,
      },
    });
    await crearDispositivoPushDePrueba({
      usuarioId: ANA,
      token: 'ExponentPushToken[ana-espera]',
    });

    // Antes de reprogramar no hay huecos para Carlos mañana.
    expect(await ofrecerHorariosLiberados()).toEqual({ avisados: 0, descartados: 0 });

    // Cliente reprograma a hoy 14:00 (libera mañana 10:00).
    const resp = await request(app)
      .patch(`${RUTA}/${citaPropia.id}/reprogramar`)
      .set(auth(CLIENTE))
      .send({ iniciaEn: local(HOY, '14:00').toISOString() });
    expect(resp.status).toBe(200);

    await esperarAvisos(1);
    envio.reiniciar();

    const ofrecidos = await ofrecerHorariosLiberados();
    expect(ofrecidos).toEqual({ avisados: 1, descartados: 0 });
    expect(envio.enviados.some((e) => e.tokens.includes('ExponentPushToken[ana-espera]'))).toBe(
      true,
    );
  });
});
