// T8.33 (D-76, RN-29, RN-IA-A, IA-07): los limites del asesor son mensuales, por mes calendario de
// America/Guayaquil (UTC-5 todo el ano). IA_LIMITE_ANALISIS_MENSUAL (5) y
// IA_LIMITE_PRUEBATELO_MENSUAL (2); renuevaEn es el dia 1 del mes siguiente a las 00:00 locales.
// Casos del cambio de mes: el 31 de enero a las 23:59 y el 1 de febrero a las 00:00.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearConsultasEstiloDePrueba,
  crearUsosPruebateloDePrueba,
  desinstalarProveedorAsesorDePrueba,
  instalarProveedorAsesorDePrueba,
  jpegDePrueba,
  proveedorAsesorDePrueba as proveedor,
  salidaEstilosDePrueba,
} from '../../pruebas/asesor-estilo';
import {
  banderasDePrueba as banderas,
  desinstalarBanderasDePrueba,
  instalarBanderasDePrueba,
} from '../../pruebas/banderas';
import { escenarioBase, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const CLIENTE = IDS_PRUEBA.cliente;
const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}-05:00`);
const ULTIMO_DE_ENERO = '2027-01-31';
const PRIMERO_DE_FEBRERO = '2027-02-01';
const INICIO_FEBRERO = '2027-02-01T05:00:00.000Z';
const INICIO_MARZO = '2027-03-01T05:00:00.000Z';

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let limiteAnalisis: number;
let limitePruebas: number;
let numeroPrueba = 0;
let ip = '10.33.0.1';

function analizar() {
  return request(app)
    .post('/api/v1/asesor-estilo')
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
    .attach('frente', jpegDePrueba(), { filename: 'frente.jpg', contentType: 'image/jpeg' });
}

function probar() {
  return request(app)
    .post('/api/v1/asesor-estilo/pruebatelo')
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
    .field('estilo', 'fade')
    .attach('imagen', jpegDePrueba(), { filename: 'perfil.jpg', contentType: 'image/jpeg' });
}

async function perfil() {
  const respuesta = await request(app)
    .get('/api/v1/usuarios/yo')
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  const { consultasIaRestantes, pruebasIaRestantes, renuevaEn } = respuesta.body.datos;
  return { consultasIaRestantes, pruebasIaRestantes, renuevaEn };
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
  limiteAnalisis = configuracion.IA_LIMITE_ANALISIS_MENSUAL;
  limitePruebas = configuracion.IA_LIMITE_PRUEBATELO_MENSUAL;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.33.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  configuracion.IA_LIMITE_ANALISIS_MENSUAL = 5;
  configuracion.IA_LIMITE_PRUEBATELO_MENSUAL = 2;
  await limpiarBase();
  await escenarioBase();
  await baseDatos.usuario.update({
    where: { id: CLIENTE },
    data: { consentimientoIaEn: new Date('2026-11-01T15:00:00.000Z') },
  });
  instalarProveedorAsesorDePrueba();
  instalarBanderasDePrueba();
  banderas.encender('pruebatelo');
});

afterEach(() => {
  restaurarAhora();
  desinstalarProveedorAsesorDePrueba();
  desinstalarBanderasDePrueba();
  configuracion.IA_LIMITE_ANALISIS_MENSUAL = limiteAnalisis;
  configuracion.IA_LIMITE_PRUEBATELO_MENSUAL = limitePruebas;
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('RN-29, D-76: limite mensual de analisis', () => {
  it('con 5 analisis en enero (el primero el 1 a las 00:00), el 31 a las 23:59 responde 429 con renuevaEn el 1 de febrero; el 1 de febrero a las 00:00 pasa y quedan 4', async () => {
    await crearConsultasEstiloDePrueba(1, {
      usuarioId: CLIENTE,
      barberiaId: null,
      creadoEn: local('2027-01-01', '00:00:00'),
    });
    await crearConsultasEstiloDePrueba(4, {
      usuarioId: CLIENTE,
      barberiaId: null,
      creadoEn: local('2027-01-15', '12:00:00'),
    });

    fijarAhora(local(ULTIMO_DE_ENERO, '23:59:00'));
    const bloqueada = await analizar();
    expect(bloqueada.status).toBe(429);
    expect(bloqueada.body.error.codigo).toBe('LIMITE_IA_ALCANZADO');
    expect(bloqueada.body.error.detalles).toEqual({ renuevaEn: INICIO_FEBRERO });
    expect(proveedor.llamadasEstilos).toHaveLength(0);
    expect(await perfil()).toMatchObject({ consultasIaRestantes: 0, renuevaEn: INICIO_FEBRERO });

    fijarAhora(local(PRIMERO_DE_FEBRERO, '00:00:00'));
    const renovada = await analizar();
    expect(renovada.status, JSON.stringify(renovada.body)).toBe(200);
    expect(renovada.body.datos.consultasRestantes).toBe(4);
    expect(renovada.body.datos.renuevaEn).toBe(INICIO_MARZO);
    expect(await perfil()).toMatchObject({ consultasIaRestantes: 4, renuevaEn: INICIO_MARZO });
  });

  it('una consulta del 31 de enero a las 23:59 cuenta en enero y no en febrero', async () => {
    fijarAhora(local(ULTIMO_DE_ENERO, '23:59:00'));
    const enEnero = await analizar();
    expect(enEnero.status).toBe(200);
    expect(enEnero.body.datos.consultasRestantes).toBe(4);
    expect(enEnero.body.datos.renuevaEn).toBe(INICIO_FEBRERO);

    fijarAhora(local(PRIMERO_DE_FEBRERO, '00:00:00'));
    expect(await perfil()).toMatchObject({ consultasIaRestantes: 5, renuevaEn: INICIO_MARZO });
  });

  it('RN-IA-A: un analisis que falla en el proveedor no descuenta del mes', async () => {
    fijarAhora(local(ULTIMO_DE_ENERO, '10:00:00'));
    proveedor.responder(salidaEstilosDePrueba([], { imagenUtil: false }));

    const fallida = await analizar();

    expect(fallida.status).toBe(422);
    expect(fallida.body.error.codigo).toBe('IMAGEN_NO_VALIDA');
    expect((await perfil()).consultasIaRestantes).toBe(5);
  });
});

describe('D-36, D-76: limite mensual de Pruebatelo', () => {
  it('con 2 pruebas en enero, el 31 a las 23:59 la tercera es 429 sin tocar los analisis; el 1 de febrero a las 00:00 pasa y queda 1', async () => {
    await crearUsosPruebateloDePrueba(2, {
      usuarioId: CLIENTE,
      creadoEn: local('2027-01-10', '09:00:00'),
    });

    fijarAhora(local(ULTIMO_DE_ENERO, '23:59:00'));
    const bloqueada = await probar();
    expect(bloqueada.status).toBe(429);
    expect(bloqueada.body.error.codigo).toBe('LIMITE_IA_ALCANZADO');
    expect(bloqueada.body.error.detalles).toMatchObject({ renuevaEn: INICIO_FEBRERO });
    expect(await perfil()).toMatchObject({ pruebasIaRestantes: 0, consultasIaRestantes: 5 });

    fijarAhora(local(PRIMERO_DE_FEBRERO, '00:00:00'));
    const renovada = await probar();
    expect(renovada.status, JSON.stringify(renovada.body)).toBe(200);
    expect(renovada.body.datos.pruebasRestantes).toBe(1);
    expect(renovada.body.datos.renuevaEn).toBe(INICIO_MARZO);
    expect(await perfil()).toMatchObject({ pruebasIaRestantes: 1, renuevaEn: INICIO_MARZO });
  });
});
