import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import {
  crearBarberoDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  idPrueba,
  IDS_PRUEBA,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const centro = IDS_PRUEBA.barberia;
const carlos = IDS_PRUEBA.perfilBarbero;
const rutaPerfil = (barberiaId: string, perfilId: string) =>
  `/api/v1/barberias/${barberiaId}/barberos/${perfilId}`;

function consultarPerfil(
  usuarioId: string = IDS_PRUEBA.cliente,
  barberiaId: string = centro,
  perfilId: string = carlos,
) {
  return request(app)
    .get(rutaPerfil(barberiaId, perfilId))
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}

function esperarNoEncontrado(respuesta: request.Response) {
  expect(respuesta.status).toBe(404);
  expect(respuesta.body).toEqual({
    error: { codigo: 'NO_ENCONTRADO', mensaje: 'No encontramos ese barbero' },
  });
}

describe('T10.115 (D-109): perfil de barbero', () => {
  beforeEach(async () => {
    await limpiarBase();
    await escenarioBase();
  });

  afterAll(() => baseDatos.$disconnect());

  it('devuelve solo campos públicos y servicios activos asignados', async () => {
    await baseDatos.servicio.update({
      where: { id: IDS_PRUEBA.servicioBarba },
      data: { activo: false },
    });
    const respuesta = await consultarPerfil();

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({
      datos: {
        nombreVisible: 'Carlos',
        urlFoto: null,
        barberia: { id: centro, nombre: 'Barberia Centro' },
        aceptaReservas: true,
        servicios: [{ id: IDS_PRUEBA.servicioCorte, nombre: 'Corte clasico' }],
      },
    });
  });

  it('muestra un perfil activo sin servicios y lo deja fuera del catálogo vigente', async () => {
    const usuarioId = idPrueba(510);
    await crearUsuarioDePrueba({ id: usuarioId, correo: 'activo-sin-servicios@barberly.test' });
    const { perfil } = await crearBarberoDePrueba({
      usuarioId,
      barberiaId: centro,
      nombreVisible: 'Mateo',
      servicioIds: [],
    });

    const respuesta = await consultarPerfil(IDS_PRUEBA.cliente, centro, perfil.id);
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos).toMatchObject({
      nombreVisible: 'Mateo',
      servicios: [],
      aceptaReservas: true,
    });

    const catalogo = await request(app)
      .get(`/api/v1/barberias/${centro}/barberos`)
      .set(cabeceraDePrueba(tokenDePrueba(IDS_PRUEBA.cliente)));
    expect(catalogo.status).toBe(200);
    expect(catalogo.body.datos).toEqual([expect.objectContaining({ id: carlos })]);
  });

  it('solo admite al propietario activo y al propio barbero en una barbería sin publicar', async () => {
    const companeroId = idPrueba(511);
    await crearUsuarioDePrueba({ id: companeroId, correo: 'companero@barberly.test' });
    await crearBarberoDePrueba({
      usuarioId: companeroId,
      barberiaId: centro,
      servicioIds: [IDS_PRUEBA.servicioCorte],
    });
    await baseDatos.barberia.update({ where: { id: centro }, data: { publicada: false } });

    for (const usuarioId of [IDS_PRUEBA.propietario, IDS_PRUEBA.barbero]) {
      const vistaPrevia = await consultarPerfil(usuarioId);
      expect(vistaPrevia.status).toBe(200);
      expect(vistaPrevia.headers['cache-control']).toBe('private, no-store');
      expect(vistaPrevia.body.datos).toMatchObject({
        nombreVisible: 'Carlos',
        aceptaReservas: false,
      });
    }
    esperarNoEncontrado(await consultarPerfil(companeroId));
    esperarNoEncontrado(await consultarPerfil(IDS_PRUEBA.propietarioOtra));
    esperarNoEncontrado(await consultarPerfil());

    await baseDatos.membresia.update({
      where: { usuarioId_barberiaId: { usuarioId: IDS_PRUEBA.propietario, barberiaId: centro } },
      data: { estado: 'INACTIVO' },
    });
    esperarNoEncontrado(await consultarPerfil(IDS_PRUEBA.propietario));
  });

  it.each([{ visibleParaClientes: false }, { activo: false }])(
    'oculta una barbería pausada o inactiva (%o)',
    async (data) => {
      await baseDatos.barberia.update({ where: { id: centro }, data });
      esperarNoEncontrado(await consultarPerfil());
      esperarNoEncontrado(await consultarPerfil(IDS_PRUEBA.propietario));
      esperarNoEncontrado(await consultarPerfil(IDS_PRUEBA.barbero));
    },
  );

  it('responde el mismo 404 para un perfil inexistente, ajeno o con membresía inactiva', async () => {
    esperarNoEncontrado(await consultarPerfil(IDS_PRUEBA.cliente, centro, idPrueba(900)));
    esperarNoEncontrado(
      await consultarPerfil(IDS_PRUEBA.propietario, centro, IDS_PRUEBA.perfilBarberoOtra),
    );
    await baseDatos.membresia.update({
      where: { usuarioId_barberiaId: { usuarioId: IDS_PRUEBA.barbero, barberiaId: centro } },
      data: { estado: 'INACTIVO' },
    });
    esperarNoEncontrado(await consultarPerfil());
    esperarNoEncontrado(await consultarPerfil(IDS_PRUEBA.propietario));
  });

  it('oculta el perfil de una cuenta de barbero inactiva', async () => {
    await baseDatos.usuario.update({
      where: { id: IDS_PRUEBA.barbero },
      data: { activo: false },
    });
    esperarNoEncontrado(await consultarPerfil());
  });

  it('admite al propietario que también atiende y oculta su perfil si deja de atender', async () => {
    const propietario = await baseDatos.membresia.findUniqueOrThrow({
      where: { usuarioId_barberiaId: { usuarioId: IDS_PRUEBA.propietario, barberiaId: centro } },
    });
    const perfil = await baseDatos.perfilBarbero.create({
      data: { nombreVisible: 'Elías', barberiaId: centro, membresiaId: propietario.id },
    });

    const respuesta = await consultarPerfil(IDS_PRUEBA.cliente, centro, perfil.id);
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos).toMatchObject({ nombreVisible: 'Elías', aceptaReservas: true });

    await baseDatos.perfilBarbero.update({ where: { id: perfil.id }, data: { atiende: false } });
    esperarNoEncontrado(await consultarPerfil(IDS_PRUEBA.propietario, centro, perfil.id));
  });

  it('acepta invitado (D-115), rechaza un token malo y valida ambos UUID y la consulta', async () => {
    const sinSesion = await request(app).get(rutaPerfil(centro, carlos));
    expect(sinSesion.status).toBe(200);
    const tokenMalo = await request(app)
      .get(rutaPerfil(centro, carlos))
      .set({ Authorization: 'Bearer no-es-un-jwt' });
    expect(tokenMalo.status).toBe(401);
    expect(tokenMalo.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');

    for (const respuesta of [
      await consultarPerfil(IDS_PRUEBA.cliente, 'invalido'),
      await consultarPerfil(IDS_PRUEBA.cliente, centro, 'invalido'),
      await consultarPerfil().query({ extra: 'true' }),
    ]) {
      expect(respuesta.status).toBe(422);
      expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
    }
  });
});
