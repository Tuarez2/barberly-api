// Cancelacion tardia de la barberia (E4B.L, T8.44, D-80, RES-09, NOT-02). Especificacion:
// docs/especificaciones/reservas.md (E4B.L). Tardia = la cancela el personal con menos de 120 min
// entre canceladaEn e iniciaEn; el cliente recibe un aviso propio y <cita> trae cancelacionTardia.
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
  crearCitaDePrueba,
  crearDispositivoPushDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/citas';
const CENTRO = IDS_PRUEBA.barberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const CORTE = IDS_PRUEBA.servicioCorte;
const CLIENTE = IDS_PRUEBA.cliente;
const PROPIETARIO = IDS_PRUEBA.propietario;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;

const T_CLIENTE = 'ExponentPushToken[cliente-tardia]';
const T_CARLOS = 'ExponentPushToken[carlos-tardia]';

const MINUTO = 60_000;
// 2026-12-01 10:00 en Guayaquil (UTC-5).
const AHORA = new Date('2026-12-01T10:00:00-05:00');
const enMinutos = (minutos: number) => new Date(AHORA.getTime() + minutos * MINUTO);

let numeroPrueba = 0;
let ip = '10.9.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

async function cita(iniciaEn: Date) {
  const creada = await crearCitaDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: CARLOS,
    servicioId: CORTE,
    clienteId: CLIENTE,
    iniciaEn,
  });
  return creada.id;
}

async function cancelar(id: string, usuarioId: string, cuerpo: object = { motivo: 'Imprevisto' }) {
  const respuesta = await request(app)
    .patch(`${RUTA}/${id}/cancelar`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Record<string, unknown>;
}

async function detalleCliente(id: string) {
  const respuesta = await request(app)
    .get(`${RUTA}/${id}`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Record<string, unknown>;
}

const avisosA = (token: string) => envio.avisosA(token);

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.9.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  await escenarioBase();
  // El cliente puede cancelar hasta el inicio: asi se prueba que su cancelacion nunca es tardia.
  await baseDatos.barberia.updateMany({ data: { minutosMinCancelacion: 0 } });
  await crearDispositivoPushDePrueba({ usuarioId: CLIENTE, token: T_CLIENTE });
  await crearDispositivoPushDePrueba({ usuarioId: USUARIO_CARLOS, token: T_CARLOS });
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

describe('E4B.L, D-80: cancelacion tardia de la barberia', () => {
  it('el barbero cancela a 1 h 59 min: aviso tardio al cliente y cancelacionTardia verdadero', async () => {
    const id = await cita(enMinutos(119));
    const respuesta = await cancelar(id, USUARIO_CARLOS);
    expect(respuesta.cancelacionTardia).toBe(true);

    await envio.esperar(() => avisosA(T_CLIENTE).length > 0, 'el aviso al cliente');
    expect(avisosA(T_CLIENTE)).toEqual([
      {
        titulo: 'La barbería canceló tu cita',
        cuerpo:
          'Te avisamos con poco tiempo: Corte clasico en Barberia Centro · martes 1 dic, 11:59. Elige otra hora.',
        datos: { tipo: 'CITA_CANCELADA', citaId: id, tardia: true },
      },
    ]);
    // RN-NOT-B: quien cancelo no recibe aviso.
    expect(avisosA(T_CARLOS)).toEqual([]);
    const [fila] = await baseDatos.notificacion.findMany({ where: { usuarioId: CLIENTE } });
    expect(fila?.titulo).toBe('La barbería canceló tu cita');
    expect(fila?.datos).toEqual({ tipo: 'CITA_CANCELADA', citaId: id, tardia: true });

    expect((await detalleCliente(id)).cancelacionTardia).toBe(true);
  });

  it('el propietario cancela tarde: el cliente recibe el aviso tardio y el barbero el de siempre', async () => {
    const id = await cita(enMinutos(30));
    await cancelar(id, PROPIETARIO);

    await envio.esperar(
      () => avisosA(T_CLIENTE).length > 0 && avisosA(T_CARLOS).length > 0,
      'los avisos al cliente y a Carlos',
    );
    expect(avisosA(T_CLIENTE)[0]?.datos).toEqual({
      tipo: 'CITA_CANCELADA',
      citaId: id,
      tardia: true,
    });
    expect(avisosA(T_CARLOS)).toEqual([
      {
        titulo: 'Cita cancelada',
        cuerpo: 'Corte clasico · martes 1 dic, 10:30.',
        datos: { tipo: 'CITA_CANCELADA', citaId: id },
      },
    ]);
  });

  it('a 2 h exactas: aviso de siempre y cancelacionTardia falso', async () => {
    const id = await cita(enMinutos(120));
    const respuesta = await cancelar(id, USUARIO_CARLOS);
    expect(respuesta.cancelacionTardia).toBe(false);

    await envio.esperar(() => avisosA(T_CLIENTE).length > 0, 'el aviso al cliente');
    expect(avisosA(T_CLIENTE)).toEqual([
      {
        titulo: 'Cita cancelada',
        cuerpo: 'Corte clasico en Barberia Centro · martes 1 dic, 12:00.',
        datos: { tipo: 'CITA_CANCELADA', citaId: id },
      },
    ]);
    expect((await detalleCliente(id)).cancelacionTardia).toBe(false);
  });

  it('el cliente cancela a 30 min: cancelacionTardia falso', async () => {
    const id = await cita(enMinutos(30));
    const respuesta = await cancelar(id, CLIENTE, {});
    expect(respuesta.cancelacionTardia).toBe(false);
    expect((await detalleCliente(id)).cancelacionTardia).toBe(false);
  });

  it('el sistema (anticipo vencido, canceladaPorId nulo) y las citas activas: falso', async () => {
    const vencida = await cita(enMinutos(30));
    await baseDatos.cita.update({
      where: { id: vencida },
      data: { estado: 'CANCELADA', canceladaEn: AHORA, canceladaPorId: null },
    });
    expect((await detalleCliente(vencida)).cancelacionTardia).toBe(false);

    const activa = await cita(enMinutos(60));
    expect((await detalleCliente(activa)).cancelacionTardia).toBe(false);
  });
});
