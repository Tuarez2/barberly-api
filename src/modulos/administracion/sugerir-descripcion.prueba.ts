// Sugerir descripcion de servicio y de barberia con IA asistida (E4B.M, T8.49, ADM-01, ADM-02,
// D-77, I1, S2, RN-IA-A). Pruebas: permisos (solo PROPIETARIO; barbero -> 403; otra barberia o
// cliente -> 404), validacion 422, limpieza de HTML/enlaces y recorte (300 servicio, 500 barberia),
// S2 (puedeUsarSugerenciasIa=false -> 403), falla/timeout (8 s) sin descontar limite ni registrar
// texto del usuario, limite mensual compartido por barberia y garantia de que nada se guarda.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import {
  fijarAccesoSugerenciasIa,
  restaurarAccesoSugerenciasIa,
} from '../../compartido/ia-asistida';
import {
  fijarProveedorIaAsistida,
  type ProveedorIaAsistida,
  restaurarProveedorIaAsistida,
} from '../../compartido/proveedores-ia/ia-asistida';
import { registro } from '../../compartido/registro';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import { escenarioBase, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/barberias';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const PROPIETARIO = IDS_PRUEBA.propietario;
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const BARBERO = IDS_PRUEBA.barbero;
const CLIENTE = IDS_PRUEBA.cliente;

const AHORA = new Date('2026-12-12T15:00:00.000Z');
const INICIO_ENERO = '2027-01-01T05:00:00.000Z';

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let limiteOriginal: number;
let tiempoOriginal: number;
let numeroPrueba = 0;
let ip = '10.13.0.1';

const rutaServicio = (barberiaId: string = CENTRO) =>
  `${RUTA}/${barberiaId}/servicios/sugerir-descripcion`;
const rutaBarberia = (barberiaId: string = CENTRO) => `${RUTA}/${barberiaId}/sugerir-descripcion`;

function postJson(ruta: string, usuarioId: string | null = PROPIETARIO) {
  const prueba = request(app).post(ruta).set('X-Forwarded-For', ip);
  return usuarioId ? prueba.set(cabeceraDePrueba(tokenDePrueba(usuarioId))) : prueba;
}

function proveedorCon(parcial: Partial<ProveedorIaAsistida>): ProveedorIaAsistida {
  return {
    resumirSemana:
      parcial.resumirSemana ??
      (async () => ({ texto: 'Resumen.', recomendacion: 'Recomendacion.' })),
    analizarPortafolio:
      parcial.analizarPortafolio ??
      (async () => ({
        estilo: 'fade',
        descripcion: 'Fade limpio.',
        confianza: 'alta',
        rostroFrontal: false,
      })),
    sugerirDescripcionServicio:
      parcial.sugerirDescripcionServicio ??
      (async ({ nombre }) => ({
        descripcion: `${nombre} con acabado limpio y atención personalizada.`,
      })),
    sugerirDescripcionBarberia:
      parcial.sugerirDescripcionBarberia ??
      (async ({ nombre }) => ({
        descripcion: `${nombre}, barbería tradicional con cortes precisos y atención puntual.`,
      })),
  };
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
  limiteOriginal = configuracion.IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL;
  tiempoOriginal = configuracion.IA_SUGERENCIA_TIEMPO_MAXIMO_MS;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.13.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  fijarAhora(AHORA);
  configuracion.IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL = limiteOriginal;
  configuracion.IA_SUGERENCIA_TIEMPO_MAXIMO_MS = tiempoOriginal;
  restaurarProveedorIaAsistida();
  restaurarAccesoSugerenciasIa();
  await limpiarBase();
  await escenarioBase();
});

afterEach(() => {
  restaurarAhora();
  restaurarProveedorIaAsistida();
  restaurarAccesoSugerenciasIa();
  vi.restoreAllMocks();
});

afterAll(() => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  configuracion.IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL = limiteOriginal;
  configuracion.IA_SUGERENCIA_TIEMPO_MAXIMO_MS = tiempoOriginal;
});

describe('POST /barberias/:id/servicios/sugerir-descripcion y /barberias/:id/sugerir-descripcion (D-77, T8.49)', () => {
  it('sugiere descripcion de servicio y de barberia al propietario sin guardar cambios ni crear auditoria', async () => {
    const barberiaAntes = await baseDatos.barberia.findUnique({ where: { id: CENTRO } });
    const serviciosAntes = await baseDatos.servicio.count({ where: { barberiaId: CENTRO } });

    const resServicio = await postJson(rutaServicio()).send({
      nombre: 'Corte fade',
      duracionMinutos: 45,
      precio: '12.00',
      etiquetasEstilo: ['fade', 'taper'],
    });
    expect(resServicio.status).toBe(200);
    expect(resServicio.body.datos.descripcion).toContain('Corte fade');
    expect(resServicio.body.datos.descripcion.length).toBeLessThanOrEqual(300);

    const resBarberia = await postJson(rutaBarberia()).send({
      nombre: 'Barbería Centro',
      direccion: 'Av. 9 de Octubre 100',
    });
    expect(resBarberia.status).toBe(200);
    expect(resBarberia.body.datos.descripcion).toContain('Barbería Centro');
    expect(resBarberia.body.datos.descripcion.length).toBeLessThanOrEqual(500);

    // Nada se guarda en Servicio, Barberia ni RegistroAuditoria.
    const barberiaDespues = await baseDatos.barberia.findUnique({ where: { id: CENTRO } });
    expect(barberiaDespues?.descripcion).toBe(barberiaAntes?.descripcion);
    expect(await baseDatos.servicio.count({ where: { barberiaId: CENTRO } })).toBe(serviciosAntes);
    expect(await baseDatos.registroAuditoria.count()).toBe(0);

    // Uso registrado sin datos personales: solo barberiaId, tipo y creadoEn.
    const usos = await baseDatos.usoIaAsistida.findMany({ orderBy: { tipo: 'asc' } });
    expect(usos.map((u) => ({ barberiaId: u.barberiaId, tipo: u.tipo }))).toEqual([
      { barberiaId: CENTRO, tipo: 'SERVICIO' },
      { barberiaId: CENTRO, tipo: 'BARBERIA' },
    ]);
  });

  it('permisos: 401 sin sesion, 403 barbero de la misma barberia, 404 otra barberia o cliente', async () => {
    for (const [ruta, cuerpo] of [
      [rutaServicio(), { nombre: 'Corte' }],
      [rutaBarberia(), {}],
    ] as const) {
      expect((await postJson(ruta, null).send(cuerpo)).status).toBe(401);
      expect((await postJson(ruta, BARBERO).send(cuerpo)).status).toBe(403);
      expect((await postJson(ruta, PROPIETARIA_NORTE).send(cuerpo)).status).toBe(404);
      expect((await postJson(ruta, CLIENTE).send(cuerpo)).status).toBe(404);
    }
    expect(await baseDatos.usoIaAsistida.count()).toBe(0);
  });

  it('valida entrada (422) y limpia HTML, enlaces y largo maximo (300 servicio, 500 barberia)', async () => {
    expect((await postJson(rutaServicio()).send({ nombre: '' })).status).toBe(422);
    expect((await postJson(rutaServicio()).send({ nombre: 'Corte', extra: 1 })).status).toBe(422);
    expect((await postJson(rutaBarberia()).send({ extra: 1 })).status).toBe(422);

    fijarProveedorIaAsistida(
      proveedorCon({
        sugerirDescripcionServicio: async () => ({
          descripcion: `<script>x()</script><b>Servicio</b> https://barlis.app ${'acabado profesional '.repeat(30)}`,
        }),
        sugerirDescripcionBarberia: async () => ({
          descripcion: `<a href="https://barlis.app">Barlis</a> www.sitio.ec ${'atencion de primera '.repeat(40)}`,
        }),
      }),
    );

    const resServicio = await postJson(rutaServicio()).send({ nombre: 'Corte clásico' });
    expect(resServicio.status).toBe(200);
    expect(resServicio.body.datos.descripcion.length).toBeLessThanOrEqual(300);
    expect(resServicio.body.datos.descripcion).not.toMatch(/[<>]|https?:|www\./i);

    const resBarberia = await postJson(rutaBarberia()).send({});
    expect(resBarberia.status).toBe(200);
    expect(resBarberia.body.datos.descripcion.length).toBeLessThanOrEqual(500);
    expect(resBarberia.body.datos.descripcion).not.toMatch(/[<>]|https?:|www\./i);
  });

  it('S2: si puedeUsarSugerenciasIa devuelve false, responde 403 sin llamar al proveedor ni descontar limite', async () => {
    fijarAccesoSugerenciasIa(() => false);
    const llamada = vi.fn(async () => ({ descripcion: 'No deberia correr' }));
    fijarProveedorIaAsistida(
      proveedorCon({
        sugerirDescripcionServicio: llamada,
        sugerirDescripcionBarberia: llamada,
      }),
    );

    const resServicio = await postJson(rutaServicio()).send({ nombre: 'Corte' });
    const resBarberia = await postJson(rutaBarberia()).send({});

    expect(resServicio.status).toBe(403);
    expect(resServicio.body.error.codigo).toBe('PLAN_PRO_REQUERIDO');
    expect(resBarberia.status).toBe(403);
    expect(resBarberia.body.error.codigo).toBe('PLAN_PRO_REQUERIDO');
    expect(llamada).not.toHaveBeenCalled();
    expect(await baseDatos.usoIaAsistida.count()).toBe(0);
  });

  it('falla o timeout (> 8 s) responde 503 sin descontar limite ni registrar texto del usuario', async () => {
    const warn = vi.spyOn(registro, 'warn').mockImplementation(() => undefined);
    const nombreSecreto = 'SERVICIO-CONFIDENCIAL-999';
    fijarProveedorIaAsistida(
      proveedorCon({
        sugerirDescripcionServicio: async () => {
          throw new Error(`Error con ${nombreSecreto}`);
        },
        sugerirDescripcionBarberia: () =>
          new Promise((resolver) => {
            setTimeout(() => resolver({ descripcion: 'Tardia' }), 300);
          }),
      }),
    );

    const resFallo = await postJson(rutaServicio()).send({ nombre: nombreSecreto });
    expect(resFallo.status).toBe(503);
    expect(resFallo.body.error.codigo).toBe('IA_NO_DISPONIBLE');
    expect(JSON.stringify(warn.mock.calls)).not.toContain(nombreSecreto);

    configuracion.IA_SUGERENCIA_TIEMPO_MAXIMO_MS = 40;
    const resTimeout = await postJson(rutaBarberia()).send({ nombre: 'Barbería Lenta' });
    expect(resTimeout.status).toBe(503);
    expect(resTimeout.body.error.codigo).toBe('IA_NO_DISPONIBLE');
    expect(await baseDatos.usoIaAsistida.count()).toBe(0);
  });

  it('comparte el limite mensual por barberia entre servicio y barberia y aisla otras barberias', async () => {
    configuracion.IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL = 2;

    expect(
      (await postJson(rutaServicio(CENTRO), PROPIETARIO).send({ nombre: 'Corte' })).status,
    ).toBe(200);
    expect((await postJson(rutaBarberia(CENTRO), PROPIETARIO).send({})).status).toBe(200);

    const limiteServicio = await postJson(rutaServicio(CENTRO), PROPIETARIO).send({
      nombre: 'Barba',
    });
    expect(limiteServicio.status).toBe(429);
    expect(limiteServicio.body.error.codigo).toBe('LIMITE_IA_ALCANZADO');
    expect(limiteServicio.body.error.detalles).toEqual({ renuevaEn: INICIO_ENERO });

    const limiteBarberia = await postJson(rutaBarberia(CENTRO), PROPIETARIO).send({});
    expect(limiteBarberia.status).toBe(429);
    expect(limiteBarberia.body.error.codigo).toBe('LIMITE_IA_ALCANZADO');

    // Otra barberia tiene su propio limite intacto.
    expect((await postJson(rutaBarberia(NORTE), PROPIETARIA_NORTE).send({})).status).toBe(200);
  });
});
