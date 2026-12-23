// D-131: asesor desde una barberia que marca cortes. La IA elige entre los cortes ofrecidos y cada
// uno lleva su servicio activo mas barato con barbero; sin ninguno, se recomienda por servicios.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { FICHAS_CORTE } from '../../compartido/fichas-corte/fichas';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarProveedorAsesorDePrueba,
  instalarProveedorAsesorDePrueba,
  jpegDePrueba,
  ofrecerCortesDePrueba,
  proveedorAsesorDePrueba as proveedor,
  RASGOS_PRUEBA,
} from '../../pruebas/asesor-estilo';
import { escenarioBase, idPrueba, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const CLIENTE = IDS_PRUEBA.cliente;
const CENTRO = IDS_PRUEBA.barberia;
const AHORA = new Date('2026-12-01T10:00:00-05:00');
const COMPLETO = idPrueba(961);
const PREMIUM = idPrueba(962);

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let numeroPrueba = 0;
let ip = '10.44.0.1';

function consultar() {
  return request(app)
    .post(`/api/v1/barberias/${CENTRO}/asesor-estilo`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
    .attach('frente', jpegDePrueba(), { filename: 'frente.jpg', contentType: 'image/jpeg' });
}

interface Recomendada {
  servicio: { id: string; nombre: string; precio: string };
  estilo: { codigo: string; nombre: string; descripcion: string } | null;
  indicacionBarbero: string | null;
  semanasMantenimiento: number | null;
  barberos: { nombreVisible: string }[];
}

async function recomendadas(): Promise<Recomendada[]> {
  const respuesta = await consultar();
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos.recomendaciones;
}

const elegir = (...codigos: string[]) =>
  proveedor.responder({
    imagenUtil: true,
    rasgos: { ...RASGOS_PRUEBA },
    recomendaciones: codigos.map((codigoEstilo) => ({ codigoEstilo, motivo: 'Te da orden.' })),
  });

const enviados = () => proveedor.llamadasEstilos[0]!.estilos.map((estilo) => estilo.codigo);

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.44.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  await escenarioBase();
  await baseDatos.servicio.updateMany({
    where: { barberiaId: CENTRO },
    data: { etiquetasEstilo: [] },
  });
  await baseDatos.usuario.update({
    where: { id: CLIENTE },
    data: { consentimientoIaEn: new Date('2026-11-01T15:00:00.000Z') },
  });
  // El ejemplo del plan: un servicio con tres cortes y otro mas caro que repite uno.
  await ofrecerCortesDePrueba(['fade-bajo', 'french-crop', 'mullet'], {
    id: COMPLETO,
    nombre: 'Corte completo',
    precio: '12.00',
  });
  await ofrecerCortesDePrueba(['french-crop', 'edgar'], {
    id: PREMIUM,
    nombre: 'Corte premium',
    precio: '18.00',
  });
  instalarProveedorAsesorDePrueba();
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
  desinstalarProveedorAsesorDePrueba();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('D-131: desde una barberia que marca cortes', () => {
  it('la IA recibe los cortes ofrecidos, sin repetir, y no los servicios', async () => {
    await recomendadas();

    expect([...enviados()].sort()).toEqual(['edgar', 'fade-bajo', 'french-crop', 'mullet']);
    expect(proveedor.llamadas).toHaveLength(0);
  });

  it('D-134: descarta las «poco» y no guarda ni responde corteActual ni cambio', async () => {
    proveedor.responder({
      imagenUtil: true,
      rasgos: { ...RASGOS_PRUEBA },
      corteActual: { laterales: 'cortos', nuca: 'corta', arriba: 'rizo', frente: 'suelta' },
      recomendaciones: [
        { codigoEstilo: 'french-crop', motivo: 'Te da orden.', cambio: 'poco' },
        { codigoEstilo: 'mullet', motivo: 'Te da orden.', cambio: 'grande' },
        { codigoEstilo: 'edgar', motivo: 'Te da orden.', cambio: 'claro' },
      ],
    });

    const lista = await recomendadas();

    expect(lista.map((recomendada) => recomendada.estilo?.codigo)).toEqual(['mullet', 'edgar']);
    const consulta = await baseDatos.consultaEstilo.findFirstOrThrow();
    expect(JSON.stringify([lista, consulta])).not.toMatch(/corteActual|cambio/);
  });

  it('cada corte lleva su servicio mas barato, aunque dos caigan en el mismo', async () => {
    elegir('french-crop', 'mullet', 'edgar');

    const [frenchCrop, mullet, edgar] = await recomendadas();

    expect(frenchCrop!.estilo?.codigo).toBe('french-crop');
    expect([frenchCrop!.servicio.id, mullet!.servicio.id, edgar!.servicio.id]).toEqual([
      COMPLETO,
      COMPLETO,
      PREMIUM,
    ]);
    // La ficha es la del corte elegido, no la de la primera etiqueta del servicio.
    expect(mullet).toMatchObject({
      estilo: { codigo: 'mullet', nombre: 'Mullet' },
      indicacionBarbero: FICHAS_CORTE.mullet!.indicacionBase,
      semanasMantenimiento: FICHAS_CORTE.mullet!.semanasMantenimiento,
      barberos: [{ nombreVisible: 'Carlos' }],
    });
    const consulta = await baseDatos.consultaEstilo.findFirstOrThrow();
    expect(consulta.recomendaciones).toEqual(
      [
        ['french-crop', COMPLETO],
        ['mullet', COMPLETO],
        ['edgar', PREMIUM],
      ].map(([codigoEstilo, servicioId]) => ({
        servicioId,
        codigoEstilo,
        motivo: 'Te da orden.',
        indicacionBarbero: expect.any(String),
      })),
    );
  });

  it('descarta un corte que la barberia no ofrece y los repetidos', async () => {
    elegir('pompadour', 'waves', 'mullet', 'mullet');

    const lista = await recomendadas();

    expect(lista.map((r) => r.estilo?.codigo)).toEqual(['mullet']);
  });

  it('si el barato se queda sin barbero, el corte pasa al siguiente con barbero', async () => {
    await baseDatos.servicioBarbero.deleteMany({ where: { servicioId: COMPLETO } });
    elegir('french-crop', 'mullet');

    const lista = await recomendadas();

    expect([...enviados()].sort()).toEqual(['edgar', 'french-crop']);
    expect(lista.map((r) => r.servicio.id)).toEqual([PREMIUM]);
  });

  const sinOferta: [string, () => Promise<unknown>][] = [
    [
      'ningun barbero atiende',
      () => baseDatos.perfilBarbero.updateMany({ data: { atiende: false } }),
    ],
    [
      'solo marca cortes de catalogo',
      () => baseDatos.servicio.updateMany({ data: { etiquetasEstilo: ['waves'] } }),
    ],
    ['no marca ninguno', () => baseDatos.servicio.updateMany({ data: { etiquetasEstilo: [] } })],
  ];

  it.each(sinOferta)('si %s, recomienda por servicios como antes', async (_caso, preparar) => {
    await preparar();

    const lista = await recomendadas();

    expect(proveedor.llamadasEstilos).toHaveLength(0);
    expect(proveedor.llamadas).toHaveLength(1);
    expect(lista.length).toBeGreaterThan(0);
    expect(lista.every((r) => r.estilo === null)).toBe(true);
  });
});
