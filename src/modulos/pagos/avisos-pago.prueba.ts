// Avisos que dependen del estado de la cita y no del pago (E4D.AR, T10.201, D-126, NOT-02,
// RN-NOT-A, RN-NOT-B, D-24): una cita PENDIENTE por anticipo no avisa a nadie; al confirmarse avisa
// al cliente y al barbero una sola vez; si no se confirma, solo avisa al cliente.
// Especificacion: docs/especificaciones/notificaciones.md (Avisos, E4D.AR) y pagos.md.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import type { Cita } from '../../compartido/contrato';
import { firmarAviso } from '../../compartido/pasarelas';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba as envio,
  instalarEnvioNotificacionesDePrueba,
} from '../../pruebas/envio-notificaciones';
import {
  crearDispositivoPushDePrueba,
  crearHorarioDePrueba,
  escenarioBase,
  IDS_PRUEBA as ids,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import { esperarAvisosBloqueoEnCurso } from '../notificaciones/servicio';
import { vencerAnticipos } from '../../tareas/vencer-anticipos';

const original = { ...configuracion };
const barberiaId = ids.barberia;
const ruta = `/api/v1/barberias/${barberiaId}`;
const citas = '/api/v1/citas';
const cabecera = (id: string) => cabeceraDePrueba(tokenDePrueba(id));
const T_CLIENTE = 'ExponentPushToken[cliente]';
const T_BARBERO = 'ExponentPushToken[barbero]';
const T_PROPIETARIO = 'ExponentPushToken[propietario]';
const momento = new Date('2026-12-01T15:00:00Z');
// Miercoles 2 dic 10:00 en Guayaquil.
const iniciaEn = '2026-12-02T15:00:00.000Z';
const clave = Buffer.alloc(32, 9).toString('base64');
const DETALLE = 'Corte clasico en Barberia Centro · miércoles 2 dic, 10:00';

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  await crearHorarioDePrueba({ barberiaId, perfilBarberoId: ids.perfilBarbero });
  for (const [usuarioId, token] of [
    [ids.cliente, T_CLIENTE],
    [ids.barbero, T_BARBERO],
    [ids.propietario, T_PROPIETARIO],
  ] as const) {
    await crearDispositivoPushDePrueba({ usuarioId, token });
  }
  instalarEnvioNotificacionesDePrueba();
  fijarAhora(momento);
  configuracion.PASARELA_PAGOS = 'simulada';
  configuracion.PAGOS_CLAVE_CIFRADO = clave;
});
afterEach(() => {
  Object.assign(configuracion, original);
  vi.unstubAllGlobals();
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
});

async function reservar(inicio = iniciaEn): Promise<Cita> {
  await request(app)
    .put(`${ruta}/cuenta-pagos`)
    .set(cabecera(ids.propietario))
    .send({ proveedor: 'simulada' })
    .expect(200);
  await request(app)
    .patch(`${ruta}/reglas`)
    .set(cabecera(ids.propietario))
    .send({
      anticipoActivo: true,
      tipoAnticipo: 'FIJO',
      montoAnticipo: '6.00',
      minutosPagoAnticipo: 15,
      alcanceAnticipo: 'TODOS',
    })
    .expect(200);
  const respuesta = await request(app)
    .post(citas)
    .set(cabecera(ids.cliente))
    .send({
      barberiaId,
      servicioId: ids.servicioCorte,
      barberoId: ids.perfilBarbero,
      iniciaEn: inicio,
      claveIdempotencia: randomUUID(),
    })
    .expect(201);
  return respuesta.body.datos;
}
async function abrir(id: string) {
  const resultado = await request(app)
    .post(`${citas}/${id}/anticipo`)
    .set(cabecera(ids.cliente))
    .send({ acepto: true })
    .expect(201);
  const url = new URL(resultado.body.datos.url);
  return url.pathname + url.search;
}
const referenciaDe = async (citaId: string) =>
  (await baseDatos.pago.findFirstOrThrow({ where: { citaId, tipo: 'ANTICIPO' } }))
    .referenciaPasarela!;
function notificar(referencia: string, aprobado = true) {
  const cuerpo = JSON.stringify({ referencia, aprobado });
  return request(app)
    .post('/api/v1/pagos/webhook')
    .type('json')
    .set('X-Firma', firmarAviso(Buffer.from(cuerpo)))
    .send(cuerpo);
}
// Los avisos salen en segundo plano: se espera a que terminen antes de mirar.
async function asentar() {
  await esperarAvisosBloqueoEnCurso();
  await new Promise((resolver) => setTimeout(resolver, 50));
  await esperarAvisosBloqueoEnCurso();
}
const avisosA = (token: string) => envio.avisosA(token);
const filas = (usuarioId: string, citaId: string) =>
  baseDatos.notificacion.findMany({
    where: { usuarioId, barberiaId: null, datos: { path: ['citaId'], equals: citaId } },
  });
const filasDelPanel = () => baseDatos.notificacion.count({ where: { barberiaId: { not: null } } });

describe('T10.201, D-126: sin pago no hay aviso', () => {
  it('reservar con anticipo no avisa a nadie: ni push, ni bandeja, ni panel', async () => {
    const cita = await reservar();
    expect(cita.estado).toBe('PENDIENTE');
    await asentar();

    expect(envio.enviados).toEqual([]);
    expect(await baseDatos.notificacion.count()).toBe(0);
  });

  it('anticipo aprobado: «Cita confirmada» al cliente y «Nueva cita» al barbero, una vez cada uno (crear y pagar enseguida)', async () => {
    const cita = await reservar();
    await abrir(cita.id);
    await notificar(await referenciaDe(cita.id)).expect(200);
    await asentar();

    expect(avisosA(T_CLIENTE)).toEqual([
      {
        titulo: 'Cita confirmada',
        cuerpo: DETALLE,
        datos: { tipo: 'CITA_CREADA', citaId: cita.id },
      },
    ]);
    expect(avisosA(T_BARBERO)).toEqual([
      {
        titulo: 'Nueva cita',
        cuerpo: 'Corte clasico · miércoles 2 dic, 10:00.',
        datos: { tipo: 'CITA_CREADA', citaId: cita.id },
      },
    ]);
    expect(avisosA(T_PROPIETARIO)).toEqual([]);
    expect(await filas(ids.cliente, cita.id)).toHaveLength(1);
    expect(await filas(ids.barbero, cita.id)).toHaveLength(1);
  });

  it('la confirmacion que llega por dos vias a la vez avisa una sola vez', async () => {
    const cita = await reservar();
    await abrir(cita.id);
    const referencia = await referenciaDe(cita.id);
    await Promise.all([notificar(referencia), notificar(referencia)]);
    await notificar(referencia).expect(200);
    await asentar();

    expect(avisosA(T_CLIENTE)).toHaveLength(1);
    expect(avisosA(T_BARBERO)).toHaveLength(1);
    expect(await filas(ids.cliente, cita.id)).toHaveLength(1);
  });

  it('pago rechazado: «No se completó tu pago» solo al cliente; el barbero y el panel no se enteran', async () => {
    const cita = await reservar();
    const pagina = await abrir(cita.id);
    await request(app).post(pagina).type('form').send({ accion: 'rechazar' }).expect(200);
    await asentar();

    expect(avisosA(T_CLIENTE)).toEqual([
      {
        titulo: 'No se completó tu pago',
        cuerpo: `Tu cita no quedó reservada. ${DETALLE}.`,
        datos: { tipo: 'CITA_CANCELADA', citaId: cita.id },
      },
    ]);
    expect(avisosA(T_BARBERO)).toEqual([]);
    expect(avisosA(T_PROPIETARIO)).toEqual([]);
    expect(await filasDelPanel()).toBe(0);
    expect(await filas(ids.barbero, cita.id)).toEqual([]);
  });

  it('anticipo vencido: «Tu reserva venció» solo al cliente; el barbero y el panel no se enteran', async () => {
    const cita = await reservar();
    fijarAhora(new Date(momento.getTime() + 15 * 60_000));
    expect(await vencerAnticipos()).toBe(1);
    await asentar();

    expect(avisosA(T_CLIENTE)).toEqual([
      {
        titulo: 'Tu reserva venció',
        cuerpo: `No recibimos el anticipo a tiempo. ${DETALLE}.`,
        datos: { tipo: 'CITA_CANCELADA', citaId: cita.id },
      },
    ]);
    expect(avisosA(T_BARBERO)).toEqual([]);
    expect(await filasDelPanel()).toBe(0);
  });

  it('cancelar una PENDIENTE: el cliente que cancela no recibe nada; si cancela la barberia, solo el cliente avisa de siempre', async () => {
    const propia = await reservar();
    await request(app)
      .patch(`${citas}/${propia.id}/cancelar`)
      .set(cabecera(ids.cliente))
      .send({ motivo: 'No voy' })
      .expect(200);
    await asentar();
    expect(envio.enviados).toEqual([]);
    expect(await baseDatos.notificacion.count()).toBe(0);

    const otra = await reservar('2026-12-02T16:00:00.000Z');
    await request(app)
      .patch(`${citas}/${otra.id}/cancelar`)
      .set(cabecera(ids.propietario))
      .send({ motivo: 'Cerramos ese dia' })
      .expect(200);
    await asentar();
    expect(avisosA(T_CLIENTE)).toEqual([
      {
        titulo: 'Cita cancelada',
        cuerpo: 'Corte clasico en Barberia Centro · miércoles 2 dic, 11:00.',
        datos: { tipo: 'CITA_CANCELADA', citaId: otra.id },
      },
    ]);
    expect(avisosA(T_BARBERO)).toEqual([]);
    expect(avisosA(T_PROPIETARIO)).toEqual([]);
    expect(await filasDelPanel()).toBe(0);
  });

  it('reprogramar una PENDIENTE no avisa; al pagarla, avisa al barbero con la hora nueva', async () => {
    const cita = await reservar();
    await request(app)
      .patch(`${citas}/${cita.id}/reprogramar`)
      .set(cabecera(ids.cliente))
      .send({ iniciaEn: '2026-12-02T16:00:00.000Z' })
      .expect(200);
    await asentar();
    expect(envio.enviados).toEqual([]);

    await abrir(cita.id);
    await notificar(await referenciaDe(cita.id)).expect(200);
    await asentar();
    expect(avisosA(T_BARBERO)).toEqual([
      expect.objectContaining({
        titulo: 'Nueva cita',
        cuerpo: 'Corte clasico · miércoles 2 dic, 11:00.',
      }),
    ]);
    expect(avisosA(T_CLIENTE)).toEqual([
      expect.objectContaining({
        titulo: 'Cita confirmada',
        cuerpo: 'Corte clasico en Barberia Centro · miércoles 2 dic, 11:00',
      }),
    ]);
  });

  it('una cita que si estuvo CONFIRMADA avisa su cancelacion como siempre, con la frase de la devolucion', async () => {
    const cita = await reservar();
    await abrir(cita.id);
    await notificar(await referenciaDe(cita.id)).expect(200);
    await asentar();
    const antes = envio.enviados.length;

    await request(app)
      .patch(`${citas}/${cita.id}/cancelar`)
      .set(cabecera(ids.cliente))
      .send({ motivo: 'No puedo' })
      .expect(200);
    await asentar();

    const nuevos = envio.enviados.slice(antes);
    const alBarbero = nuevos.filter((n) => n.tokens.includes(T_BARBERO));
    expect(alBarbero.map((n) => n.aviso.titulo)).toEqual(['Cita cancelada']);
    // Quien cancela (el cliente) no recibe aviso (RN-NOT-B) y pierde los anteriores de esa cita.
    expect(nuevos.filter((n) => n.tokens.includes(T_CLIENTE))).toEqual([]);
    expect(await filas(ids.cliente, cita.id)).toEqual([]);
    expect(await filas(ids.barbero, cita.id)).toHaveLength(1);
  });
});

describe('T10.201, D-126: pago que llega tarde', () => {
  it('con la cita ya CANCELADA por vencimiento: «Tu pago llegó tarde» con el monto, una vez, y reemplaza a «Tu reserva venció»', async () => {
    const cita = await reservar();
    await abrir(cita.id);
    const referencia = await referenciaDe(cita.id);
    fijarAhora(new Date(momento.getTime() + 15 * 60_000));
    await vencerAnticipos();
    await asentar();
    expect(avisosA(T_CLIENTE).map((a) => a.titulo)).toEqual(['Tu reserva venció']);

    await Promise.all([notificar(referencia), notificar(referencia)]);
    await notificar(referencia).expect(200);
    await asentar();

    const tardios = avisosA(T_CLIENTE).filter((a) => a.titulo === 'Tu pago llegó tarde');
    expect(tardios).toEqual([
      {
        titulo: 'Tu pago llegó tarde',
        cuerpo: `La reserva ya no estaba activa. Vamos a devolverte $4.00. ${DETALLE}.`,
        datos: { tipo: 'CITA_CANCELADA', citaId: cita.id },
      },
    ]);
    expect(avisosA(T_BARBERO)).toEqual([]);
    expect(avisosA(T_PROPIETARIO)).toEqual([]);
    const guardadas = await filas(ids.cliente, cita.id);
    expect(guardadas.map((f) => f.titulo)).toEqual(['Tu pago llegó tarde']);
    // No promete plazo ni dice que ya se devolvió.
    expect(tardios[0]?.cuerpo).not.toMatch(/ya (te )?devolvimos|en \d+ d[ií]as|hoy mismo/i);
  });

  it('con la cita aun PENDIENTE pero vencida: el mismo texto, sin «Tu reserva venció» ni aviso al barbero', async () => {
    const cita = await reservar();
    await abrir(cita.id);
    const referencia = await referenciaDe(cita.id);
    fijarAhora(new Date(momento.getTime() + 20 * 60_000));

    // Dos vias a la vez sobre la PENDIENTE vencida: una sola cancela y avisa.
    await Promise.all([notificar(referencia), notificar(referencia)]);
    await asentar();

    expect(avisosA(T_CLIENTE)).toEqual([
      {
        titulo: 'Tu pago llegó tarde',
        cuerpo: `La reserva ya no estaba activa. Vamos a devolverte $4.00. ${DETALLE}.`,
        datos: { tipo: 'CITA_CANCELADA', citaId: cita.id },
      },
    ]);
    expect(avisosA(T_BARBERO)).toEqual([]);
    expect(await filasDelPanel()).toBe(0);
    expect(await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } })).toMatchObject({
      estado: 'CANCELADA',
    });

    // Una segunda via no repite el aviso.
    await notificar(referencia).expect(200);
    await asentar();
    expect(avisosA(T_CLIENTE)).toHaveLength(1);
  });
});
