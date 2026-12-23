// T10.67 (D-102, RN-28, RN-29, RN-IA-A, IA-07): el analisis no tiene limite visible, solo el tope
// antiabuso diario de 5 (IA_LIMITE_ANALISIS_DIARIO, dia calendario de America/Guayaquil, UTC-5 todo
// el ano); "Pruebatelo" (manual o automatico) tiene 6 al mes (IA_LIMITE_PRUEBATELO_MENSUAL, mes
// calendario). Casos del cambio de dia y de mes, y del consentimiento con fecha de corte
// (IA_CONSENTIMIENTO_VIGENTE_DESDE).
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
// El escenario base tiene la barberia publicada y con suscripcion vigente en diciembre de 2026.
const DIA_CON_SUSCRIPCION = '2026-12-10';
const INICIO_ENERO = '2027-01-01T05:00:00.000Z';
const CONSENTIMIENTO_ANTERIOR = new Date('2026-11-01T15:00:00.000Z');

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let limiteAnalisis: number;
let limitePruebas: number;
let vigenteDesde: Date;
let numeroPrueba = 0;
let ip = '10.33.0.1';

function analizar(ruta = '/api/v1/asesor-estilo') {
  return request(app)
    .post(ruta)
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

function yo() {
  return request(app)
    .get('/api/v1/usuarios/yo')
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
}

async function perfil() {
  const respuesta = await yo();
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos;
}

function consentir(consentimiento: boolean) {
  return request(app)
    .put('/api/v1/usuarios/yo/consentimiento-ia')
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
    .send({ consentimiento });
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
  limiteAnalisis = configuracion.IA_LIMITE_ANALISIS_DIARIO;
  limitePruebas = configuracion.IA_LIMITE_PRUEBATELO_MENSUAL;
  vigenteDesde = configuracion.IA_CONSENTIMIENTO_VIGENTE_DESDE;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.33.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  configuracion.IA_LIMITE_ANALISIS_DIARIO = 5;
  configuracion.IA_LIMITE_PRUEBATELO_MENSUAL = 6;
  await limpiarBase();
  await escenarioBase();
  // Los casos llegan hasta 2027: la barberia tiene que seguir aceptando reservas para ofrecer
  // cortes (D-131).
  await baseDatos.suscripcion.updateMany({
    data: { graciaVenceEn: new Date('2028-01-01T00:00:00.000Z') },
  });
  await baseDatos.usuario.update({
    where: { id: CLIENTE },
    data: { consentimientoIaEn: CONSENTIMIENTO_ANTERIOR },
  });
  instalarProveedorAsesorDePrueba();
  instalarBanderasDePrueba();
  banderas.encender('pruebatelo');
});

afterEach(() => {
  restaurarAhora();
  desinstalarProveedorAsesorDePrueba();
  desinstalarBanderasDePrueba();
  configuracion.IA_LIMITE_ANALISIS_DIARIO = limiteAnalisis;
  configuracion.IA_LIMITE_PRUEBATELO_MENSUAL = limitePruebas;
  configuracion.IA_CONSENTIMIENTO_VIGENTE_DESDE = vigenteDesde;
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('RN-29, D-102: tope antiabuso diario de analisis', () => {
  it('con 5 analisis el 31 de enero, a las 23:59 la sexta es 429 con renuevaEn la medianoche local; el 1 de febrero a las 00:00 pasa', async () => {
    await crearConsultasEstiloDePrueba(5, {
      usuarioId: CLIENTE,
      barberiaId: null,
      creadoEn: local(ULTIMO_DE_ENERO, '00:00:00'),
    });

    fijarAhora(local(ULTIMO_DE_ENERO, '23:59:00'));
    const bloqueada = await analizar();
    expect(bloqueada.status).toBe(429);
    expect(bloqueada.body.error.codigo).toBe('LIMITE_IA_ALCANZADO');
    expect(bloqueada.body.error.detalles).toEqual({ renuevaEn: INICIO_FEBRERO });
    expect(proveedor.llamadasEstilos).toHaveLength(0);

    fijarAhora(local(PRIMERO_DE_FEBRERO, '00:00:00'));
    const renovada = await analizar();
    expect(renovada.status, JSON.stringify(renovada.body)).toBe(200);
  });

  it('el tope tambien frena a POST /barberias/:id/asesor-estilo y suma todas las barberias', async () => {
    await crearConsultasEstiloDePrueba(3, {
      usuarioId: CLIENTE,
      barberiaId: null,
      creadoEn: local(DIA_CON_SUSCRIPCION, '08:00:00'),
    });
    await crearConsultasEstiloDePrueba(2, {
      usuarioId: CLIENTE,
      barberiaId: IDS_PRUEBA.barberia,
      creadoEn: local(DIA_CON_SUSCRIPCION, '09:00:00'),
    });
    fijarAhora(local(DIA_CON_SUSCRIPCION, '12:00:00'));

    const conBarberia = await analizar(`/api/v1/barberias/${IDS_PRUEBA.barberia}/asesor-estilo`);
    expect(conBarberia.status).toBe(429);
    expect(conBarberia.body.error.codigo).toBe('LIMITE_IA_ALCANZADO');
    const sinBarberia = await analizar();
    expect(sinBarberia.status).toBe(429);
    expect(proveedor.llamadas).toHaveLength(0);
    expect(proveedor.llamadasEstilos).toHaveLength(0);
  });

  it('no hay limite mensual: con 5 analisis en 5 dias distintos del mismo mes, el sexto dia responde 200 y no devuelve contador de consultas', async () => {
    for (const dia of ['10', '11', '12', '13', '14']) {
      await crearConsultasEstiloDePrueba(1, {
        usuarioId: CLIENTE,
        barberiaId: null,
        creadoEn: local(`2027-01-${dia}`, '10:00:00'),
      });
    }
    fijarAhora(local('2027-01-15', '10:00:00'));

    const respuesta = await analizar();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.datos).not.toHaveProperty('consultasRestantes');
    expect((await perfil()).consultasIaRestantes).toBeUndefined();
  });

  it('RN-IA-A: un analisis que falla en el proveedor no cuenta para el tope', async () => {
    fijarAhora(local(ULTIMO_DE_ENERO, '10:00:00'));
    proveedor.responder(salidaEstilosDePrueba([], { imagenUtil: false }));

    const fallida = await analizar();

    expect(fallida.status).toBe(422);
    expect(fallida.body.error.codigo).toBe('IMAGEN_NO_VALIDA');
    expect(await baseDatos.consultaEstilo.count()).toBe(0);
  });

  it('las respuestas del analisis traen pruebasRestantes y renuevaEn (dia 1 del mes siguiente) en vez de consultasRestantes', async () => {
    await crearUsosPruebateloDePrueba(2, {
      usuarioId: CLIENTE,
      creadoEn: local('2026-12-05', '09:00:00'),
    });
    fijarAhora(local(DIA_CON_SUSCRIPCION, '10:00:00'));

    const app_ = await analizar();
    const barberia = await analizar(`/api/v1/barberias/${IDS_PRUEBA.barberia}/asesor-estilo`);

    for (const respuesta of [app_, barberia]) {
      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
      expect(respuesta.body.datos).not.toHaveProperty('consultasRestantes');
      expect(respuesta.body.datos.pruebasRestantes).toBe(4);
      expect(respuesta.body.datos.renuevaEn).toBe(INICIO_ENERO);
    }
  });
});

describe('D-36, D-76, D-102: 6 simulaciones al mes', () => {
  it('con 6 simulaciones en enero, el 31 a las 23:59 la septima es 429 sin llamar al proveedor ni tocar el tope de analisis; el 1 de febrero a las 00:00 pasa y quedan 5', async () => {
    await crearUsosPruebateloDePrueba(6, {
      usuarioId: CLIENTE,
      creadoEn: local('2027-01-10', '09:00:00'),
    });

    fijarAhora(local(ULTIMO_DE_ENERO, '23:59:00'));
    const bloqueada = await probar();
    expect(bloqueada.status).toBe(429);
    expect(bloqueada.body.error.codigo).toBe('LIMITE_IA_ALCANZADO');
    expect(bloqueada.body.error.detalles).toMatchObject({ renuevaEn: INICIO_FEBRERO });
    expect(proveedor.llamadasPruebatelo).toHaveLength(0);
    expect(await baseDatos.usoPruebatelo.count()).toBe(6);
    expect(await perfil()).toMatchObject({ pruebasIaRestantes: 0, renuevaEn: INICIO_FEBRERO });

    fijarAhora(local(PRIMERO_DE_FEBRERO, '00:00:00'));
    const renovada = await probar();
    expect(renovada.status, JSON.stringify(renovada.body)).toBe(200);
    expect(renovada.body.datos.pruebasRestantes).toBe(5);
    expect(renovada.body.datos.renuevaEn).toBe(INICIO_MARZO);
    expect(await perfil()).toMatchObject({ pruebasIaRestantes: 5, renuevaEn: INICIO_MARZO });
  });

  it('D-102: la simulacion automatica de la app (analisis + pruebatelo con el primer estilo) descuenta una sola', async () => {
    fijarAhora(local(ULTIMO_DE_ENERO, '10:00:00'));

    const analisis = await analizar();
    expect(analisis.status, JSON.stringify(analisis.body)).toBe(200);
    expect(analisis.body.datos.pruebateloDisponible).toBe(true);
    expect(analisis.body.datos.pruebasRestantes).toBe(6);
    const codigo = analisis.body.datos.recomendaciones[0].estilo.codigo as string;

    const simulacion = await request(app)
      .post('/api/v1/asesor-estilo/pruebatelo')
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .field('estilo', codigo)
      .attach('imagen', jpegDePrueba(), { filename: 'perfil.jpg', contentType: 'image/jpeg' });

    expect(simulacion.status, JSON.stringify(simulacion.body)).toBe(200);
    expect(simulacion.body.datos.pruebasRestantes).toBe(5);
    expect(await baseDatos.usoPruebatelo.count()).toBe(1);
    expect((await perfil()).pruebasIaRestantes).toBe(5);
  });

  it('con la bandera pruebatelo apagada el analisis responde pruebateloDisponible false y Pruebatelo es 404 sin llamar al proveedor ni descontar', async () => {
    banderas.apagar('pruebatelo');
    fijarAhora(local(ULTIMO_DE_ENERO, '10:00:00'));

    const analisis = await analizar();
    const simulacion = await probar();

    expect(analisis.status).toBe(200);
    expect(analisis.body.datos.pruebateloDisponible).toBe(false);
    expect(simulacion.status).toBe(404);
    expect(proveedor.llamadasPruebatelo).toHaveLength(0);
    expect(await baseDatos.usoPruebatelo.count()).toBe(0);
  });

  it('si el proveedor de la simulacion falla responde 503 IA_NO_DISPONIBLE sin descontar', async () => {
    fijarAhora(local(ULTIMO_DE_ENERO, '10:00:00'));
    proveedor.fallarPruebatelo('rechazo');

    const simulacion = await probar();

    expect(simulacion.status).toBe(503);
    expect(simulacion.body.error.codigo).toBe('IA_NO_DISPONIBLE');
    expect(await baseDatos.usoPruebatelo.count()).toBe(0);
    expect((await perfil()).pruebasIaRestantes).toBe(6);
  });
});

describe('RN-28, D-102: consentimiento con fecha de corte', () => {
  it('un consentimiento anterior a IA_CONSENTIMIENTO_VIGENTE_DESDE no vale: perfil con consentimientoIaEn null y 403 en el analisis y en Pruebatelo, sin llamar al proveedor', async () => {
    configuracion.IA_CONSENTIMIENTO_VIGENTE_DESDE = new Date('2026-12-17T00:00:00-05:00');

    expect((await perfil()).consentimientoIaEn).toBeNull();
    for (const respuesta of [
      await analizar(),
      await analizar(`/api/v1/barberias/${IDS_PRUEBA.barberia}/asesor-estilo`),
      await probar(),
    ]) {
      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(403);
      expect(respuesta.body.error.codigo).toBe('CONSENTIMIENTO_IA_REQUERIDO');
    }
    expect(proveedor.llamadas).toHaveLength(0);
    expect(proveedor.llamadasEstilos).toHaveLength(0);
    expect(proveedor.llamadasPruebatelo).toHaveLength(0);
  });

  it('PUT con true renueva la fecha vieja con la hora de ahora, queda auditado y ya puede consultar', async () => {
    configuracion.IA_CONSENTIMIENTO_VIGENTE_DESDE = new Date('2026-12-17T00:00:00-05:00');
    const ahora = local(ULTIMO_DE_ENERO, '10:00:00');
    fijarAhora(ahora);

    const respuesta = await consentir(true);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.datos.consentimientoIaEn).toBe(ahora.toISOString());
    expect((await perfil()).consentimientoIaEn).toBe(ahora.toISOString());
    const auditoria = await baseDatos.registroAuditoria.findMany({
      where: { entidadId: CLIENTE, accion: 'CONSENTIMIENTO_IA_DADO' },
    });
    expect(auditoria).toHaveLength(1);
    expect((await analizar()).status).toBe(200);
  });

  it('un consentimiento vigente se conserva: PUT con true no cambia la fecha', async () => {
    configuracion.IA_CONSENTIMIENTO_VIGENTE_DESDE = new Date('2026-10-01T00:00:00-05:00');

    const respuesta = await consentir(true);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.consentimientoIaEn).toBe(CONSENTIMIENTO_ANTERIOR.toISOString());
  });
});
