// T8.11 (E4B.E, NOT-07, D-55, RN-NOT-D): preferencias de notificaciones opcionales y filtrado en
// el punto unico de envio (categoriaNotificacionActiva).
import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba,
  instalarEnvioNotificacionesDePrueba,
} from '../../pruebas/envio-notificaciones';
import {
  crearCitaDePrueba,
  crearDispositivoPushDePrueba,
  crearHorarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  limpiarBase,
} from '../../pruebas/fabricas';
import { tokenDePrueba } from '../../pruebas/sesiones';
import { ofrecerHorariosLiberados } from '../../tareas/ofrecer-horarios-liberados';
import { recordarCitas } from '../../tareas/recordar-citas';

const AHORA = new Date('2026-12-04T15:00:00.000Z'); // vie 4 dic 10:00 Guayaquil

beforeEach(async () => {
  await limpiarBase();
  fijarAhora(AHORA);
  instalarEnvioNotificacionesDePrueba();
  await escenarioBase();
  await crearHorarioDePrueba({
    barberiaId: IDS_PRUEBA.barberia,
    perfilBarberoId: IDS_PRUEBA.perfilBarbero,
  });
});

afterEach(() => {
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('T8.11 (NOT-07, D-55): GET y PATCH /usuarios/yo/preferencias-notificaciones', () => {
  it('sin fila creada devuelve los 3 valores en true y PATCH hace upsert parcial', async () => {
    const token = tokenDePrueba(IDS_PRUEBA.cliente);

    const inicial = await request(app)
      .get('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set('Authorization', `Bearer ${token}`);

    expect(inicial.status).toBe(200);
    expect(inicial.body).toEqual({
      datos: {
        recordatorios: true,
        listaEspera: true,
        resenas: true,
        volver: null,
        volverPreguntadoVeces: 0,
        volverPreguntadoCitaId: null,
      },
    });

    const editado = await request(app)
      .patch('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set('Authorization', `Bearer ${token}`)
      .send({ recordatorios: false });

    expect(editado.status).toBe(200);
    expect(editado.body).toEqual({
      datos: {
        recordatorios: false,
        listaEspera: true,
        resenas: true,
        volver: null,
        volverPreguntadoVeces: 0,
        volverPreguntadoCitaId: null,
      },
    });

    const segundo = await request(app)
      .patch('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set('Authorization', `Bearer ${token}`)
      .send({ listaEspera: false, resenas: false, volver: true });

    expect(segundo.status).toBe(200);
    expect(segundo.body).toEqual({
      datos: {
        recordatorios: false,
        listaEspera: false,
        resenas: false,
        volver: true,
        volverPreguntadoVeces: 0,
        volverPreguntadoCitaId: null,
      },
    });

    // Aislamiento: otro usuario sigue con todas por defecto y volver en null.
    const otro = await request(app)
      .get('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.barbero)}`);
    expect(otro.body).toEqual({
      datos: {
        recordatorios: true,
        listaEspera: true,
        resenas: true,
        volver: null,
        volverPreguntadoVeces: 0,
        volverPreguntadoCitaId: null,
      },
    });
  });

  it('D-68: los tres caminos de consentimiento volver (aceptar, rechazar y omitir 2 veces)', async () => {
    const tokenCliente = tokenDePrueba(IDS_PRUEBA.cliente);
    const tokenBarbero = tokenDePrueba(IDS_PRUEBA.barbero);
    const cita1 = randomUUID();
    const cita2 = randomUUID();

    // Camino 1: aceptar directamente ("Sí, avísame")
    const aceptado = await request(app)
      .patch('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set('Authorization', `Bearer ${tokenBarbero}`)
      .send({ volver: true });
    expect(aceptado.status).toBe(200);
    expect(aceptado.body.datos.volver).toBe(true);

    // Camino 2: rechazar directamente ("Ahora no")
    const rechazado = await request(app)
      .patch('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set('Authorization', `Bearer ${tokenBarbero}`)
      .send({ volver: false });
    expect(rechazado.status).toBe(200);
    expect(rechazado.body.datos.volver).toBe(false);

    // Camino 3: cerrar sin responder (1.a ocasion mantiene null y cuenta 1)
    const primeraOmision = await request(app)
      .patch('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ omitirVolverCitaId: cita1 });
    expect(primeraOmision.status).toBe(200);
    expect(primeraOmision.body.datos).toMatchObject({
      volver: null,
      volverPreguntadoVeces: 1,
      volverPreguntadoCitaId: cita1,
    });

    // Idempotente para la misma cita completada: no sube a 2 ni rechaza.
    const repetida = await request(app)
      .patch('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ omitirVolverCitaId: cita1 });
    expect(repetida.status).toBe(200);
    expect(repetida.body.datos).toMatchObject({
      volver: null,
      volverPreguntadoVeces: 1,
      volverPreguntadoCitaId: cita1,
    });

    // 2.a ocasion tras completar otra cita distinta sin responder: guarda false y no vuelve a preguntar.
    const segundaOmision = await request(app)
      .patch('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ omitirVolverCitaId: cita2 });
    expect(segundaOmision.status).toBe(200);
    expect(segundaOmision.body.datos).toMatchObject({
      volver: false,
      volverPreguntadoVeces: 2,
      volverPreguntadoCitaId: cita2,
    });

    // Combinar volver + omitirVolverCitaId en el mismo PATCH devuelve 422.
    const invalido = await request(app)
      .patch('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ volver: true, omitirVolverCitaId: randomUUID() });
    expect(invalido.status).toBe(422);
  });

  it('valida cuerpo estricto (vacio, tipo invalido o campo extra -> 422) y exige autenticacion', async () => {
    const token = tokenDePrueba(IDS_PRUEBA.cliente);

    const sinToken = await request(app).get('/api/v1/usuarios/yo/preferencias-notificaciones');
    expect(sinToken.status).toBe(401);

    const vacio = await request(app)
      .patch('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(vacio.status).toBe(422);

    const extra = await request(app)
      .patch('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set('Authorization', `Bearer ${token}`)
      .send({ recordatorios: false, novedades: false });
    expect(extra.status).toBe(422);

    const tipoMalo = await request(app)
      .patch('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set('Authorization', `Bearer ${token}`)
      .send({ resenas: 'si' });
    expect(tipoMalo.status).toBe(422);
  });
});

describe('T8.11 (RN-NOT-D): aplicacion de preferencias en envios y bandeja', () => {
  it('con recordatorios: false, recordarCitas marca la cita pero no envia push ni guarda en bandeja', async () => {
    await crearDispositivoPushDePrueba({
      usuarioId: IDS_PRUEBA.cliente,
      token: 'ExponentPushToken[cliente-pref-1]',
    });
    await baseDatos.preferenciaNotificacion.create({
      data: { usuarioId: IDS_PRUEBA.cliente, recordatorios: false },
    });

    const cita = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: new Date(AHORA.getTime() + 24 * 60 * 60 * 1000),
      creadoEn: new Date(AHORA.getTime() - 6 * 60 * 60 * 1000),
    });

    await recordarCitas();

    expect(envioNotificacionesDePrueba.enviados).toHaveLength(0);
    expect(await baseDatos.notificacion.count({ where: { usuarioId: IDS_PRUEBA.cliente } })).toBe(
      0,
    );

    const actualizada = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } });
    expect(actualizada.recordatorio24hEnviadoEn).not.toBeNull();
  });

  it('con listaEspera: false, ofrecerHorariosLiberados borra la inscripcion sin enviar push ni guardar en bandeja', async () => {
    await crearDispositivoPushDePrueba({
      usuarioId: IDS_PRUEBA.cliente,
      token: 'ExponentPushToken[cliente-pref-2]',
    });
    await baseDatos.preferenciaNotificacion.create({
      data: { usuarioId: IDS_PRUEBA.cliente, listaEspera: false },
    });
    await baseDatos.listaEspera.create({
      data: {
        clienteId: IDS_PRUEBA.cliente,
        barberiaId: IDS_PRUEBA.barberia,
        servicioId: IDS_PRUEBA.servicioCorte,
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        fecha: '2026-12-06',
      },
    });

    await ofrecerHorariosLiberados();

    expect(envioNotificacionesDePrueba.enviados).toHaveLength(0);
    expect(await baseDatos.notificacion.count({ where: { usuarioId: IDS_PRUEBA.cliente } })).toBe(
      0,
    );
    expect(await baseDatos.listaEspera.count({ where: { clienteId: IDS_PRUEBA.cliente } })).toBe(0);
  });

  it('CITA_CREADA y CITA_CANCELADA siempre llegan y se guardan aunque todas las opcionales esten en false', async () => {
    await crearDispositivoPushDePrueba({
      usuarioId: IDS_PRUEBA.cliente,
      token: 'ExponentPushToken[cliente-pref-3]',
    });
    await crearDispositivoPushDePrueba({
      usuarioId: IDS_PRUEBA.barbero,
      token: 'ExponentPushToken[barbero-pref-3]',
    });
    await baseDatos.preferenciaNotificacion.createMany({
      data: [
        {
          usuarioId: IDS_PRUEBA.cliente,
          recordatorios: false,
          listaEspera: false,
          resenas: false,
        },
        {
          usuarioId: IDS_PRUEBA.barbero,
          recordatorios: false,
          listaEspera: false,
          resenas: false,
        },
      ],
    });

    const creada = await request(app)
      .post('/api/v1/citas')
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.cliente)}`)
      .send({
        barberiaId: IDS_PRUEBA.barberia,
        servicioId: IDS_PRUEBA.servicioCorte,
        barberoId: IDS_PRUEBA.perfilBarbero,
        iniciaEn: '2026-12-06T15:00:00.000Z',
        claveIdempotencia: randomUUID(),
      });
    expect(creada.status).toBe(201);
    const citaId = creada.body.datos.id as string;

    // Esperar a que los avisos asincronos sin await terminen.
    await new Promise((resolver) => setTimeout(resolver, 150));

    const notifsCliente = await baseDatos.notificacion.findMany({
      where: { usuarioId: IDS_PRUEBA.cliente, tipo: 'CITA_CREADA' },
    });
    const notifsBarbero = await baseDatos.notificacion.findMany({
      where: { usuarioId: IDS_PRUEBA.barbero, tipo: 'CITA_CREADA' },
    });
    expect(notifsCliente).toHaveLength(1);
    expect(notifsBarbero).toHaveLength(1);

    const cancelada = await request(app)
      .patch(`/api/v1/citas/${citaId}/cancelar`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.cliente)}`)
      .send({ motivo: 'No puedo asistir' });
    expect(cancelada.status).toBe(200);

    await new Promise((resolver) => setTimeout(resolver, 150));

    const cancelBarbero = await baseDatos.notificacion.findMany({
      where: { usuarioId: IDS_PRUEBA.barbero, tipo: 'CITA_CANCELADA' },
    });
    expect(cancelBarbero).toHaveLength(1);
  });
});
