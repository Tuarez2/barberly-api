// D-134: el analisis mira el corte que la persona ya lleva y la API descarta lo que casi no cambia,
// en los dos analisis (cortes y servicios). `corteActual` y `cambio` nunca fallan la consulta, no se
// guardan ni se responden.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearBarberiaQueOfreceDePrueba,
  desinstalarProveedorAsesorDePrueba,
  instalarProveedorAsesorDePrueba,
  jpegDePrueba,
  proveedorAsesorDePrueba as proveedor,
  RASGOS_PRUEBA,
} from '../../pruebas/asesor-estilo';
import { desinstalarBanderasDePrueba, instalarBanderasDePrueba } from '../../pruebas/banderas';
import { escenarioBase, idPrueba, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import { capturarRegistro } from '../../pruebas/rastros';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const CLIENTE = IDS_PRUEBA.cliente;
const CENTRO = IDS_PRUEBA.barberia;
const AHORA = new Date('2026-12-01T10:00:00-05:00');
const CODIGOS = ['taper', 'side-part', 'crew-cut', 'texturizado', 'fade', 'french-crop'];
const EXTRA = [idPrueba(971), idPrueba(972), idPrueba(973), idPrueba(974)];
const SERVICIOS = [IDS_PRUEBA.servicioCorte, IDS_PRUEBA.servicioBarba, ...EXTRA];
// Un texto que solo puede salir de corteActual.
const MARCA = 'corte-actual-b4rb3rly';
const CORTE_ACTUAL = { laterales: MARCA, nuca: MARCA, arriba: MARCA, frente: MARCA };

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let numeroPrueba = 0;
let ip = '10.51.0.1';

// Candidata: posicion en la lista de claves y el `cambio` que manda la IA (sin el, no viaja).
type Candidata = [indice: number, cambio?: unknown];

interface Flujo {
  nombre: string;
  ruta: string;
  clave: 'codigoEstilo' | 'servicioId';
  claves: string[];
  claveRespondida: (recomendada: {
    estilo?: { codigo: string };
    servicio?: { id: string };
  }) => string;
}

const FLUJOS: Flujo[] = [
  {
    nombre: 'por cortes',
    ruta: '/api/v1/asesor-estilo',
    clave: 'codigoEstilo',
    claves: CODIGOS,
    claveRespondida: (recomendada) => recomendada.estilo!.codigo,
  },
  {
    nombre: 'por servicios',
    ruta: `/api/v1/barberias/${CENTRO}/asesor-estilo`,
    clave: 'servicioId',
    claves: SERVICIOS,
    claveRespondida: (recomendada) => recomendada.servicio!.id,
  },
];

function responder(flujo: Flujo, candidatas: Candidata[], extra: Record<string, unknown> = {}) {
  proveedor.responder({
    imagenUtil: true,
    rasgos: { ...RASGOS_PRUEBA },
    recomendaciones: candidatas.map(([indice, cambio]) => ({
      [flujo.clave]: flujo.claves[indice],
      motivo: 'Te da orden.',
      ...(cambio === undefined ? {} : { cambio }),
    })),
    ...extra,
  });
}

async function consultar(flujo: Flujo) {
  const respuesta = await request(app)
    .post(flujo.ruta)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
    .attach('frente', jpegDePrueba(), { filename: 'frente.jpg', contentType: 'image/jpeg' });
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos;
}

async function elegidas(flujo: Flujo): Promise<number[]> {
  const datos = await consultar(flujo);
  return datos.recomendaciones.map((recomendada: Parameters<Flujo['claveRespondida']>[0]) =>
    flujo.claves.indexOf(flujo.claveRespondida(recomendada)),
  );
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.51.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  await escenarioBase();
  // Centro sin cortes marcados recomienda servicios; los cortes los ofrece otra barberia.
  await baseDatos.servicio.updateMany({ data: { etiquetasEstilo: [] } });
  await crearBarberiaQueOfreceDePrueba(CODIGOS);
  for (const [posicion, id] of EXTRA.entries()) {
    await baseDatos.servicio.create({
      data: {
        id,
        barberiaId: CENTRO,
        nombre: `Extra ${posicion + 1}`,
        precio: '8.00',
        duracionMinutos: 30,
      },
    });
  }
  await baseDatos.usuario.update({
    where: { id: CLIENTE },
    data: { consentimientoIaEn: new Date('2026-11-01T15:00:00.000Z') },
  });
  instalarProveedorAsesorDePrueba();
  instalarBanderasDePrueba();
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
  desinstalarProveedorAsesorDePrueba();
  desinstalarBanderasDePrueba();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe.each(FLUJOS)('D-134: analisis $nombre', (flujo) => {
  const casos: [string, Candidata[], number[]][] = [
    [
      'quita una «poco» entre otras',
      [
        [0, 'claro'],
        [1, 'poco'],
        [2, 'grande'],
      ],
      [0, 2],
    ],
    [
      'si todas son «poco», conserva solo la primera',
      [
        [0, 'poco'],
        [1, 'poco'],
        [2, 'poco'],
      ],
      [0],
    ],
    ['sin cambio cuenta como «claro»', [[0], [1, 'poco']], [0]],
    [
      'un cambio raro cuenta como «claro»',
      [
        [0, 'mucho'],
        [1, 'poco'],
        [2, 5],
        [3, null],
      ],
      [0, 2, 3],
    ],
    [
      'quita las repetidas antes que las «poco»',
      [
        [0, 'claro'],
        [0, 'grande'],
        [1, 'poco'],
        [1, 'claro'],
        [2, 'claro'],
      ],
      [0, 2],
    ],
    [
      'de 5 candidatas con 2 «poco» devuelve 3',
      [
        [0, 'claro'],
        [1, 'poco'],
        [2, 'grande'],
        [3, 'poco'],
        [4, 'claro'],
      ],
      [0, 2, 4],
    ],
  ];

  it.each(casos)('%s', async (_caso, candidatas, esperadas) => {
    responder(flujo, candidatas);

    expect(await elegidas(flujo)).toEqual(esperadas);
  });

  it.each([
    ['falta', undefined],
    ['viene incompleto', { laterales: 'cortos', nuca: 'corta' }],
    ['pasa de 80 caracteres', { ...CORTE_ACTUAL, arriba: 'a'.repeat(81) }],
    ['no es un objeto', 'lados cortos'],
    ['trae una clave extra', { ...CORTE_ACTUAL, otra: 'x' }],
  ])('si corteActual %s, las recomendaciones siguen', async (_caso, corteActual) => {
    responder(flujo, [[0, 'claro']], corteActual === undefined ? {} : { corteActual });

    expect(await elegidas(flujo)).toEqual([0]);
  });

  it('corteActual y cambio no llegan a la base ni a la respuesta, y el log dice solo cuantas', async () => {
    responder(
      flujo,
      [
        [0, 'grande'],
        [1, 'poco'],
      ],
      { corteActual: CORTE_ACTUAL },
    );
    const captura = capturarRegistro();
    let datos: unknown;
    try {
      datos = await consultar(flujo);
    } finally {
      captura.restaurar();
    }

    const consulta = await baseDatos.consultaEstilo.findFirstOrThrow();
    const logs = captura.lineas.join('\n');
    for (const texto of [JSON.stringify(datos), JSON.stringify(consulta), logs]) {
      expect(texto).not.toContain(MARCA);
      expect(texto).not.toMatch(/corteActual|"cambio"|grande/);
    }
    expect(logs).toContain('"descartadasPorCambio":1');
  });
});
