// Pin de la barberia en PATCH /barberias/:id (T8.18, ADM-01, D-58): latitud y longitud juntas,
// ambas null quitan el pin si no esta publicada (D-152). Una sola o fuera de rango es DATOS_INVALIDOS.
// Especificacion: docs/especificaciones/administracion.md (criterio ADM-01, D-58) y busqueda.md (Modelo).
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { escenarioBase, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/barberias';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;

function editar(id: string, cuerpo: unknown, usuarioId: string = IDS_PRUEBA.propietario) {
  return request(app)
    .patch(`${RUTA}/${id}`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo as object);
}
const leer = (id: string = CENTRO) => baseDatos.barberia.findUniqueOrThrow({ where: { id } });
const pin = async (id: string = CENTRO) => {
  const { latitud, longitud } = await leer(id);
  return [latitud === null ? null : Number(latitud), longitud === null ? null : Number(longitud)];
};

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('ADM-01, D-58: latitud y longitud en PATCH /api/v1/barberias/:id', () => {
  it('con ambas guarda el pin y el GET del detalle las devuelve', async () => {
    const respuesta = await editar(CENTRO, { latitud: -2.17, longitud: -79.92 });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(await pin()).toEqual([-2.17, -79.92]);
    const detalle = await request(app)
      .get(`${RUTA}/${CENTRO}`)
      .set(cabeceraDePrueba(tokenDePrueba(IDS_PRUEBA.cliente)));
    expect(Number(detalle.body.datos.latitud)).toBeCloseTo(-2.17, 6);
    expect(Number(detalle.body.datos.longitud)).toBeCloseTo(-79.92, 6);
  });

  it('el 200 del PATCH incluye latitud y longitud (y null al quitar el pin)', async () => {
    const puesta = await editar(CENTRO, { latitud: -2.17, longitud: -79.92 });

    expect(puesta.status, JSON.stringify(puesta.body)).toBe(200);
    expect(puesta.body.datos.latitud).toBeCloseTo(-2.17, 6);
    expect(puesta.body.datos.longitud).toBeCloseTo(-79.92, 6);

    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });
    const quitada = await editar(CENTRO, { latitud: null, longitud: null });
    expect(quitada.status, JSON.stringify(quitada.body)).toBe(200);
    expect(quitada.body.datos.latitud).toBeNull();
    expect(quitada.body.datos.longitud).toBeNull();
  });

  it('un PATCH sin pin devuelve latitud y longitud existentes como numeros (o null sin pin)', async () => {
    const sinPin = await editar(CENTRO, { nombre: 'Sin pin' });
    expect(sinPin.status, JSON.stringify(sinPin.body)).toBe(200);
    expect(sinPin.body.datos.latitud).toBeNull();
    expect(sinPin.body.datos.longitud).toBeNull();

    expect((await editar(CENTRO, { latitud: -2.17, longitud: -79.92 })).status).toBe(200);
    const conPin = await editar(CENTRO, { nombre: 'Con pin guardado' });

    expect(conPin.status, JSON.stringify(conPin.body)).toBe(200);
    expect(conPin.body.datos.latitud).toBeCloseTo(-2.17, 6);
    expect(conPin.body.datos.longitud).toBeCloseTo(-79.92, 6);
    expect(typeof conPin.body.datos.latitud).toBe('number');
    expect(typeof conPin.body.datos.longitud).toBe('number');
  });

  it('un PATCH que solo cambia el pin audita BARBERIA_EDITADA con latitud y longitud en antes y despues', async () => {
    expect((await editar(CENTRO, { latitud: 1, longitud: 2 })).status).toBe(200);
    await baseDatos.registroAuditoria.deleteMany();

    const respuesta = await editar(CENTRO, { latitud: -2.17, longitud: -79.92 });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const registros = await baseDatos.registroAuditoria.findMany();
    expect(registros).toHaveLength(1);
    const registro = registros[0]!;
    expect(registro).toMatchObject({
      accion: 'BARBERIA_EDITADA',
      barberiaId: CENTRO,
      actorId: IDS_PRUEBA.propietario,
      entidadId: CENTRO,
    });
    const antes = registro.antes as Record<string, unknown>;
    const despues = registro.despues as Record<string, unknown>;
    expect([Number(antes.latitud), Number(antes.longitud)]).toEqual([1, 2]);
    expect(Number(despues.latitud)).toBeCloseTo(-2.17, 6);
    expect(Number(despues.longitud)).toBeCloseTo(-79.92, 6);
  });

  it('los limites exactos son validos: latitud 90 y longitud -180', async () => {
    const respuesta = await editar(CENTRO, { latitud: 90, longitud: -180 });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(await pin()).toEqual([90, -180]);
  });

  it('junto con otros datos edita todo en una sola llamada', async () => {
    const respuesta = await editar(CENTRO, {
      nombre: 'Centro con pin',
      latitud: -2.17,
      longitud: -79.92,
    });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect((await leer()).nombre).toBe('Centro con pin');
    expect(await pin()).toEqual([-2.17, -79.92]);
  });

  it('con null en ambas quita el pin', async () => {
    expect((await editar(CENTRO, { latitud: -2.17, longitud: -79.92 })).status).toBe(200);

    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });
    const respuesta = await editar(CENTRO, { latitud: null, longitud: null });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(await pin()).toEqual([null, null]);
  });

  it.each([
    ['solo latitud', { latitud: -2.17 }],
    ['solo longitud', { longitud: -79.92 }],
    ['latitud null con longitud', { latitud: null, longitud: -79.92 }],
    ['latitud con longitud null', { latitud: -2.17, longitud: null }],
    ['solo latitud null', { latitud: null }],
    ['latitud 91', { latitud: 91, longitud: 0 }],
    ['latitud -90.000001', { latitud: -90.000001, longitud: 0 }],
    ['longitud -181', { latitud: 0, longitud: -181 }],
    ['longitud 180.5', { latitud: 0, longitud: 180.5 }],
    ['latitud texto', { latitud: 'abc', longitud: 0 }],
  ])('%s: DATOS_INVALIDOS y nada cambia', async (_caso, cuerpo) => {
    // Control: el pin valido funciona (la ruta acepta latitud y longitud).
    expect((await editar(CENTRO, { latitud: 10, longitud: 20 })).status).toBe(200);
    const antes = await leer();
    const auditoriasAntes = await baseDatos.registroAuditoria.count();

    const respuesta = await editar(CENTRO, cuerpo);

    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
    expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
    expect(await leer()).toEqual(antes);
    expect(await baseDatos.registroAuditoria.count()).toBe(auditoriasAntes);
  });

  it('PO-06: otra barberia: la propietaria de Norte recibe NO_ENCONTRADO y el pin de Centro no cambia', async () => {
    expect((await editar(CENTRO, { latitud: 1, longitud: 2 })).status).toBe(200); // control

    const respuesta = await editar(CENTRO, { latitud: 5, longitud: 6 }, IDS_PRUEBA.propietarioOtra);

    expect(respuesta.status).toBe(404);
    expect(respuesta.body.error.codigo).toBe('NO_ENCONTRADO');
    expect(await pin(CENTRO)).toEqual([1, 2]);
  });

  it('PO-06: editar el pin de Centro no toca el de Norte', async () => {
    expect((await editar(CENTRO, { latitud: 1, longitud: 2 })).status).toBe(200);

    expect(await pin(NORTE)).toEqual([null, null]);
  });

  it('el barbero de la barberia recibe ACCESO_DENEGADO', async () => {
    expect((await editar(CENTRO, { latitud: 1, longitud: 2 })).status).toBe(200); // control

    const respuesta = await editar(CENTRO, { latitud: 5, longitud: 6 }, IDS_PRUEBA.barbero);

    expect(respuesta.status).toBe(403);
    expect(respuesta.body.error.codigo).toBe('ACCESO_DENEGADO');
    expect(await pin()).toEqual([1, 2]);
  });
});
