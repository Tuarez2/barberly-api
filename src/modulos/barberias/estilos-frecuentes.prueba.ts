// Especialidad de cada barbero, `estilosFrecuentes` en GET /barberias/:id/barberos (BUS-07, D-123, T10.189).
import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { esquemaRespuestaBarberosBarberia } from '../../compartido/contrato';
import {
  crearBarberoDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';

const RUTA = '/api/v1/barberias';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const ANDRES = IDS_PRUEBA.perfilBarberoOtra;
const LUIS = idPrueba(303);
const BASE = new Date('2026-12-01T12:00:00Z').getTime();
const DIA = 24 * 60 * 60 * 1000;

// `dias` = antigüedad en días: una foto más reciente tiene menos días.
async function foto(perfilBarberoId: string, estilo: string, dias: number, barberiaId = CENTRO) {
  await baseDatos.fotoPortafolio.create({
    data: {
      id: randomUUID(),
      perfilBarberoId,
      barberiaId,
      clave: `barberos/${perfilBarberoId}/portafolio-${randomUUID()}.jpg`,
      estilo,
      descripcion: null,
      consentimientoPor: barberiaId === CENTRO ? IDS_PRUEBA.barbero : IDS_PRUEBA.barberoOtra,
      consentimientoEn: new Date(BASE),
      creadaEn: new Date(BASE - dias * DIA),
    },
  });
}
const fotos = async (
  perfilBarberoId: string,
  estilo: string,
  cantidad: number,
  dias: number,
  barberiaId = CENTRO,
) => {
  for (let i = 0; i < cantidad; i += 1)
    await foto(perfilBarberoId, estilo, dias + i / 100, barberiaId);
};

async function estilosDe(
  perfilId: string,
  consulta: Record<string, string> = {},
  barberiaId = CENTRO,
) {
  const respuesta = await request(app).get(`${RUTA}/${barberiaId}/barberos`).query(consulta);
  expect(respuesta.status).toBe(200);
  expect(() => esquemaRespuestaBarberosBarberia.parse(respuesta.body)).not.toThrow();
  const fila = (respuesta.body.datos as { id: string; estilosFrecuentes?: string[] }[]).find(
    (b) => b.id === perfilId,
  );
  return fila?.estilosFrecuentes;
}

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('BUS-07, D-123: estilosFrecuentes', () => {
  it('sin trabajos: lista vacía (siempre presente)', async () => {
    expect(await estilosDe(CARLOS)).toEqual([]);
  });

  it('con menos de 3 trabajos: vacía, aunque tengan estilo', async () => {
    await fotos(CARLOS, 'fade', 2, 1);

    expect(await estilosDe(CARLOS)).toEqual([]);
  });

  it('con 3 trabajos o más: hasta 2 estilos, el más repetido primero', async () => {
    await fotos(CARLOS, 'fade', 3, 5);
    await fotos(CARLOS, 'taper', 2, 1);
    await fotos(CARLOS, 'crew-cut', 1, 1);

    expect(await estilosDe(CARLOS)).toEqual(['fade', 'taper']);
  });

  it('con 3 trabajos de un solo estilo: un estilo', async () => {
    await fotos(CARLOS, 'fade', 3, 5);

    expect(await estilosDe(CARLOS)).toEqual(['fade']);
  });

  it('empate en cantidad: gana el estilo con la foto más reciente', async () => {
    await fotos(CARLOS, 'fade', 2, 10);
    await fotos(CARLOS, 'taper', 2, 2);
    await fotos(CARLOS, 'side-part', 1, 1);

    expect(await estilosDe(CARLOS)).toEqual(['taper', 'fade']);
  });

  it('empate por el segundo lugar: entra el de la foto más reciente', async () => {
    await fotos(CARLOS, 'fade', 3, 20);
    await foto(CARLOS, 'taper', 9);
    await foto(CARLOS, 'crew-cut', 3);

    expect(await estilosDe(CARLOS)).toEqual(['fade', 'crew-cut']);
  });

  it('empate total (misma cantidad y misma fecha): el código alfabético', async () => {
    await fotos(CARLOS, 'fade', 3, 20);
    await foto(CARLOS, 'taper', 4);
    await foto(CARLOS, 'crew-cut', 4);

    expect(await estilosDe(CARLOS)).toEqual(['fade', 'crew-cut']);
  });

  it('cuenta solo el portafolio del propio barbero y de su barbería', async () => {
    await crearUsuarioDePrueba({ id: idPrueba(203), nombre: 'Luis', correo: 'luis@barberly.test' });
    await crearBarberoDePrueba({
      usuarioId: idPrueba(203),
      barberiaId: CENTRO,
      perfilId: LUIS,
      nombreVisible: 'Luis',
      servicioIds: [IDS_PRUEBA.servicioCorte],
    });
    await fotos(CARLOS, 'fade', 3, 5);
    await fotos(LUIS, 'taper', 3, 5);
    await fotos(ANDRES, 'crew-cut', 5, 1, NORTE);

    expect(await estilosDe(CARLOS)).toEqual(['fade']);
    expect(await estilosDe(LUIS)).toEqual(['taper']);
    expect(await estilosDe(ANDRES, {}, NORTE)).toEqual(['crew-cut']);
  });

  it('no depende de ?estilo=: se calcula con todo el portafolio', async () => {
    await fotos(CARLOS, 'fade', 3, 5);
    await fotos(CARLOS, 'taper', 2, 1);

    expect(await estilosDe(CARLOS, { estilo: 'taper' })).toEqual(['fade', 'taper']);
  });

  it('hace una sola consulta agrupada por estilo, con 1 o con varios barberos', async () => {
    const espia = vi.spyOn(baseDatos.fotoPortafolio, 'groupBy');
    const contar = async () => {
      espia.mockClear();
      await estilosDe(CARLOS);
      return espia.mock.calls.filter(([argumentos]) =>
        (argumentos as { by: string[] }).by.includes('estilo'),
      ).length;
    };
    const conUno = await contar();
    await crearUsuarioDePrueba({ id: idPrueba(203), nombre: 'Luis', correo: 'luis@barberly.test' });
    await crearBarberoDePrueba({
      usuarioId: idPrueba(203),
      barberiaId: CENTRO,
      perfilId: LUIS,
      nombreVisible: 'Luis',
      servicioIds: [IDS_PRUEBA.servicioCorte],
    });
    await fotos(LUIS, 'fade', 3, 1);

    expect(conUno).toBe(1);
    expect(await contar()).toBe(1);
  });
});
