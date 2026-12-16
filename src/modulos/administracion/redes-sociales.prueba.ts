import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { escenarioBase, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const base = `/api/v1/barberias/${IDS_PRUEBA.barberia}`;
const redes = { instagram: 'https://instagram.com/cortefino' };
const sesion = (id: string) => cabeceraDePrueba(tokenDePrueba(id));
const cliente = sesion(IDS_PRUEBA.cliente);
const propietario = sesion(IDS_PRUEBA.propietario);
const barbero = sesion(IDS_PRUEBA.barbero);

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('T10.55 · redes sociales profesionales', () => {
  it('solo publica las redes del propietario activo cuando autoriza su publicación', async () => {
    await request(app)
      .put(`${base}/mis-redes`)
      .set(propietario)
      .send({ enlaces: redes, publicar: false })
      .expect(200);
    const misRedes = await request(app).get(`${base}/mis-redes`).set(propietario).expect(200);
    expect(misRedes.body.datos).toEqual({ enlaces: redes, publicar: false });
    expect(
      (await request(app).get(base).set(cliente).expect(200)).body.datos.redesPropietarios,
    ).toBeUndefined();

    await request(app)
      .put(`${base}/mis-redes`)
      .set(propietario)
      .send({ enlaces: redes, publicar: true })
      .expect(200);
    expect(
      (await request(app).get(base).set(cliente).expect(200)).body.datos.redesPropietarios,
    ).toEqual([redes]);

    await baseDatos.membresia.updateMany({
      where: { usuarioId: IDS_PRUEBA.propietario, barberiaId: IDS_PRUEBA.barberia },
      data: { estado: 'INACTIVO' },
    });
    expect(
      (await request(app).get(base).set(cliente).expect(200)).body.datos.redesPropietarios,
    ).toBeUndefined();
  });

  it('guarda el portafolio propio y rechaza una escritura en otra barbería', async () => {
    await request(app)
      .put(`/api/v1/barberias/${IDS_PRUEBA.otraBarberia}/mis-redes`)
      .set(barbero)
      .send({ enlaces: redes, publicar: true })
      .expect(404);
    await request(app)
      .put(`${base}/mis-redes`)
      .set(barbero)
      .send({ enlaces: redes, publicar: true })
      .expect(200);

    const rutaPortafolio = `${base}/barberos/${IDS_PRUEBA.perfilBarbero}/portafolio`;
    expect(
      (await request(app).get(rutaPortafolio).set(cliente).expect(200)).body.meta.redesSociales,
    ).toEqual(redes);
    await request(app)
      .put(`${base}/mis-redes`)
      .set(barbero)
      .send({ enlaces: {}, publicar: true })
      .expect(200);
    expect(
      (await request(app).get(rutaPortafolio).set(cliente).expect(200)).body.meta.redesSociales,
    ).toBeUndefined();
  });

  it('reserva las redes del local al propietario y rechaza dominios ajenos a la plataforma', async () => {
    await request(app).patch(base).set(barbero).send({ redesSociales: redes }).expect(403);
    const invalida = { instagram: 'https://instagram.com@ejemplo.test/cortefino' };
    await request(app).patch(base).set(propietario).send({ redesSociales: invalida }).expect(422);
    await request(app)
      .patch(base)
      .set(propietario)
      .send({ redesSociales: { instagram: `${redes.instagram}?igsh=ejemplo` } })
      .expect(200);
    const detalle = await request(app).get(base).set(cliente).expect(200);
    expect(detalle.body.datos.redesSociales).toEqual(redes);
    expect(detalle.body.datos.redesPropietarios).toBeUndefined();
  });
});
