// D-07 y D-152 (RN-ADM-B, ADM-13): publicación, permanencia y concurrencia.
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sembrarDatos } from '../../../prisma/seed';
import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { reiniciarLimites } from '../../compartido/limites';
import { recalcularPublicada } from '../../compartido/publicacion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearBarberoDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/barberias';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CORTE = IDS_PRUEBA.servicioCorte;
const BARBA = IDS_PRUEBA.servicioBarba;
const PROPIETARIO = IDS_PRUEBA.propietario;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const CLIENTE = IDS_PRUEBA.cliente;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const PIN = { latitud: -2.18, longitud: -79.89 };
const HORARIO = { diaSemana: 1, horaApertura: '09:00', horaCierre: '13:00' };

const HOY = '2026-12-01';

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00-05:00`);
}

async function estadoPublicada(barberiaId: string): Promise<boolean> {
  const fila = await baseDatos.barberia.findUniqueOrThrow({
    where: { id: barberiaId },
    select: { publicada: true },
  });
  return fila.publicada;
}

async function estaEnExplorar(barberiaId: string, usuarioId: string = CLIENTE): Promise<boolean> {
  const respuesta = await request(app)
    .get(RUTA)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  expect(respuesta.status).toBe(200);
  return (respuesta.body.datos as { id: string }[]).some((b) => b.id === barberiaId);
}

async function membresiaDe(usuarioId: string, barberiaId: string = CENTRO): Promise<string> {
  const fila = await baseDatos.membresia.findUniqueOrThrow({
    where: { usuarioId_barberiaId: { usuarioId, barberiaId } },
    select: { id: true },
  });
  return fila.id;
}

const comoDueno = cabeceraDePrueba(tokenDePrueba(PROPIETARIO));
const editar = (cambios: object) =>
  request(app).patch(`${RUTA}/${CENTRO}`).set(comoDueno).send(cambios);
const quitarPin = () => editar({ latitud: null, longitud: null });
const horarioPropio = (usuarioId = PROPIETARIO, simular = false) =>
  request(app)
    .put(`${RUTA}/${CENTRO}/horarios${simular ? '?simular=true' : ''}`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send({ barberoId: CARLOS, horarios: [HORARIO] });

beforeEach(async () => {
  await limpiarBase();
  reiniciarLimites();
  fijarAhora(local(HOY, '10:00'));
  await escenarioBase();
  await baseDatos.barberia.update({ where: { id: CENTRO }, data: PIN });
  await crearHorarioDePrueba({ barberiaId: CENTRO, perfilBarberoId: CARLOS });
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('D-07, RN-ADM-B: escenarioBase y semillas cumplen la regla de publicacion', () => {
  it('escenarioBase cumple D-07: tiene horario general y recalcularPublicada no cambia su valor', async () => {
    for (const barberiaId of [CENTRO, NORTE]) {
      const general = await baseDatos.horarioAtencion.count({
        where: { barberiaId, perfilBarberoId: null },
      });
      expect(general).toBeGreaterThan(0);

      const antes = await estadoPublicada(barberiaId);
      const resultado = await baseDatos.$transaction((tx) => recalcularPublicada(tx, barberiaId));
      expect(antes).toBe(true);
      expect(resultado).toBe(true);
      expect(await estadoPublicada(barberiaId)).toBe(antes);
    }
  });

  it('seed.ts cumple D-07: Centro, Norte y Urdesa quedan publicadas y Borrador sin publicar al recalcular', async () => {
    await sembrarDatos();

    const barberias = await baseDatos.barberia.findMany({
      orderBy: { id: 'asc' },
      select: { id: true, nombre: true, publicada: true },
    });
    expect(barberias).toHaveLength(4);

    for (const barberia of barberias) {
      const general = await baseDatos.horarioAtencion.count({
        where: { barberiaId: barberia.id, perfilBarberoId: null },
      });
      expect(general).toBeGreaterThan(0);

      const recalculada = await baseDatos.$transaction((tx) =>
        recalcularPublicada(tx, barberia.id),
      );
      expect(recalculada).toBe(barberia.publicada);
      expect(await estadoPublicada(barberia.id)).toBe(barberia.publicada);
    }

    const porId = new Map(barberias.map((b) => [b.id, b.publicada]));
    expect(porId.get(CENTRO)).toBe(true);
    expect(porId.get(NORTE)).toBe(true);
    expect(porId.get(idPrueba(204))).toBe(true); // Barberia Urdesa
    expect(porId.get(idPrueba(203))).toBe(false); // Barberia Borrador
  });
});

describe('D-07, ADM-13: servicios (POST y PATCH activo)', () => {
  it('criterio D-07: desactivar el unico servicio activo despublica y reactivarlo vuelve a publicar', async () => {
    // Dejar solo CORTE activo en Centro.
    const desactivarBarba = await request(app)
      .patch(`${RUTA}/${CENTRO}/servicios/${BARBA}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ activo: false });
    expect(desactivarBarba.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(true);
    expect(await estaEnExplorar(CENTRO)).toBe(true);

    // Desactivar el unico servicio activo restante → despublica.
    const desactivarCorte = await request(app)
      .patch(`${RUTA}/${CENTRO}/servicios/${CORTE}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ activo: false });
    expect(desactivarCorte.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(false);
    expect(await estaEnExplorar(CENTRO)).toBe(false);

    // El cliente deja de ver el detalle (404), el propietario lo ve con publicada: false.
    const detalleCliente = await request(app)
      .get(`${RUTA}/${CENTRO}`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(detalleCliente.status).toBe(404);

    const detallePropietario = await request(app)
      .get(`${RUTA}/${CENTRO}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));
    expect(detallePropietario.status).toBe(200);
    expect(detallePropietario.body.datos.publicada).toBe(false);

    // Reactivar el servicio → vuelve a publicar y reaparece en Explorar.
    const reactivarCorte = await request(app)
      .patch(`${RUTA}/${CENTRO}/servicios/${CORTE}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ activo: true });
    expect(reactivarCorte.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(true);
    expect(await estaEnExplorar(CENTRO)).toBe(true);
  });

  it('D-07: si otro servicio activo no lo ofrece ningun barbero, desactivar el unico ofrecido despublica', async () => {
    const membresiaCarlos = await membresiaDe(USUARIO_CARLOS);
    await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaCarlos}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ serviciosIds: [CORTE] });
    expect(await estadoPublicada(CENTRO)).toBe(true);

    // BARBA sigue activo, pero Carlos solo ofrece CORTE: desactivar CORTE despublica.
    const respuesta = await request(app)
      .patch(`${RUTA}/${CENTRO}/servicios/${CORTE}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ activo: false });
    expect(respuesta.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(false);
  });

  it('POST /servicios recalcula publicada (publica si ya cumple y despublica si falta un requisito)', async () => {
    // Si estaba en false pero cumple toda la regla, crear servicio recalcula a true.
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });
    const crear1 = await request(app)
      .post(`${RUTA}/${CENTRO}/servicios`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ nombre: 'Afeitado', precio: '7.00', duracionMinutos: 30 });
    expect(crear1.status).toBe(201);
    expect(await estadoPublicada(CENTRO)).toBe(true);

    // Si falta el horario general aunque estuviera en true, crear servicio recalcula a false.
    await baseDatos.horarioAtencion.deleteMany({
      where: { barberiaId: CENTRO, perfilBarberoId: null },
    });
    const crear2 = await request(app)
      .post(`${RUTA}/${CENTRO}/servicios`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ nombre: 'Cejas', precio: '4.00', duracionMinutos: 15 });
    expect(crear2.status).toBe(201);
    expect(await estadoPublicada(CENTRO)).toBe(false);
  });

  it('PATCH /servicios sin `activo` no recalcula publicada', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });

    const respuesta = await request(app)
      .patch(`${RUTA}/${CENTRO}/servicios/${CORTE}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ precio: '10.00' });

    expect(respuesta.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(false);
  });
});

describe('D-07, ADM-13: horarios (PUT general vs barbero)', () => {
  it('PUT /horarios general vacio despublica y agregar un dia vuelve a publicar', async () => {
    const cerrarTodo = await request(app)
      .put(`${RUTA}/${CENTRO}/horarios`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ horarios: [] });
    expect(cerrarTodo.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(false);
    expect(await estaEnExplorar(CENTRO)).toBe(false);

    const abrirUnDia = await request(app)
      .put(`${RUTA}/${CENTRO}/horarios`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({
        horarios: [{ diaSemana: 1, horaApertura: '09:00', horaCierre: '18:00' }],
      });
    expect(abrirUnDia.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(true);
    expect(await estaEnExplorar(CENTRO)).toBe(true);
  });

  it('D-152: guardar horario propio desde la app publica; simular no publica', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });
    await baseDatos.perfilBarbero.update({
      where: { id: CARLOS },
      data: { puedeEditarHorario: true },
    });
    await baseDatos.horarioAtencion.deleteMany({
      where: { barberiaId: CENTRO, perfilBarberoId: CARLOS },
    });

    expect((await horarioPropio(USUARIO_CARLOS, true)).status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(false);
    expect(await baseDatos.horarioAtencion.count({ where: { perfilBarberoId: CARLOS } })).toBe(0);

    const respuesta = await horarioPropio(USUARIO_CARLOS);
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos).not.toHaveProperty('publicada');
    expect(await estadoPublicada(CENTRO)).toBe(true);
  });
});

describe('D-07, ADM-13: personal (PATCH estado y serviciosIds)', () => {
  it('desactivar al unico barbero ACTIVO despublica y reactivarlo vuelve a publicar', async () => {
    const membresiaCarlos = await membresiaDe(USUARIO_CARLOS);

    const desactivar = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaCarlos}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ estado: 'INACTIVO' });
    expect(desactivar.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(false);
    expect(await estaEnExplorar(CENTRO)).toBe(false);

    const reactivar = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaCarlos}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ estado: 'ACTIVO' });
    expect(reactivar.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(true);
    expect(await estaEnExplorar(CENTRO)).toBe(true);
  });

  it('con dos barberos activos, desactivar solo uno mantiene publicada en true', async () => {
    const usuarioLuis = idPrueba(120);
    await crearUsuarioDePrueba({ id: usuarioLuis, nombre: 'Luis', correo: 'luis@pub.test' });
    await crearBarberoDePrueba({
      usuarioId: usuarioLuis,
      barberiaId: CENTRO,
      perfilId: idPrueba(320),
      nombreVisible: 'Luis',
      servicioIds: [CORTE],
    });
    const membresiaCarlos = await membresiaDe(USUARIO_CARLOS);

    const desactivar = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaCarlos}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ estado: 'INACTIVO' });
    expect(desactivar.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(true);
  });

  it('quitar los servicios del unico barbero ACTIVO despublica y reasignar uno activo publica', async () => {
    const membresiaCarlos = await membresiaDe(USUARIO_CARLOS);

    const vaciar = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaCarlos}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ serviciosIds: [] });
    expect(vaciar.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(false);
    expect(await estaEnExplorar(CENTRO)).toBe(false);

    const asignar = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaCarlos}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ serviciosIds: [CORTE] });
    expect(asignar.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(true);
    expect(await estaEnExplorar(CENTRO)).toBe(true);
  });

  it('asignar solo un servicio inactivo al unico barbero ACTIVO despublica', async () => {
    const servicioInactivo = idPrueba(420);
    await baseDatos.servicio.create({
      data: {
        id: servicioInactivo,
        barberiaId: CENTRO,
        nombre: 'Tinte',
        precio: '12.00',
        duracionMinutos: 45,
        activo: false,
      },
    });
    const membresiaCarlos = await membresiaDe(USUARIO_CARLOS);

    const respuesta = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaCarlos}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ serviciosIds: [servicioInactivo] });

    expect(respuesta.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(false);
  });

  it('PATCH personal solo con nombreVisible o puedeEditarHorario no recalcula publicada', async () => {
    const membresiaCarlos = await membresiaDe(USUARIO_CARLOS);
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });

    const respuesta = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaCarlos}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ nombreVisible: 'Carlos M.', puedeEditarHorario: true });

    expect(respuesta.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(false);
  });
});

describe('D-07, HU-AUT-03: flujo completo de configuracion e invitaciones', () => {
  it('criterio D-07: barberia nueva con servicio y horario sigue sin publicar al aceptar invitacion hasta asignar servicio', async () => {
    const dueno = idPrueba(121);
    const barberoNuevo = idPrueba(122);
    await crearUsuarioDePrueba({ id: dueno, nombre: 'Dueno Nuevo', correo: 'dueno@nueva.test' });
    await crearUsuarioDePrueba({
      id: barberoNuevo,
      nombre: 'Barbero Nuevo',
      correo: 'barbero@nueva.test',
    });

    // 1. Registrar barberia: nace sin publicar.
    const registro = await request(app)
      .post(RUTA)
      .set(cabeceraDePrueba(tokenDePrueba(dueno)))
      .send({
        nombre: 'Barberia Nueva',
        direccion: 'Av. 9 de Octubre 200',
        telefono: '0991112233',
        ...PIN,
      });
    expect(registro.status).toBe(201);
    const nuevaId = registro.body.datos.id as string;
    expect(registro.body.datos.publicada).toBe(false);

    // 2. Crear servicio y horario general: sigue sin publicar (sin barbero ACTIVO).
    const servicio = await request(app)
      .post(`${RUTA}/${nuevaId}/servicios`)
      .set(cabeceraDePrueba(tokenDePrueba(dueno)))
      .send({ nombre: 'Corte', precio: '10.00', duracionMinutos: 30 });
    expect(servicio.status).toBe(201);
    const servicioId = servicio.body.datos.id as string;
    expect(await estadoPublicada(nuevaId)).toBe(false);

    const horario = await request(app)
      .put(`${RUTA}/${nuevaId}/horarios`)
      .set(cabeceraDePrueba(tokenDePrueba(dueno)))
      .send({ horarios: [{ diaSemana: 2, horaApertura: '09:00', horaCierre: '18:00' }] });
    expect(horario.status).toBe(200);
    expect(await estadoPublicada(nuevaId)).toBe(false);

    // 3. Invitar y aceptar: se recalcula y sigue sin publicar (sin servicios asignados).
    const invitar = await request(app)
      .post(`${RUTA}/${nuevaId}/personal/invitaciones`)
      .set(cabeceraDePrueba(tokenDePrueba(dueno)))
      .send({ correo: 'barbero@nueva.test' });
    expect(invitar.status).toBe(201);

    const invitaciones = await request(app)
      .get('/api/v1/invitaciones/mias')
      .set(cabeceraDePrueba(tokenDePrueba(barberoNuevo)));
    const invitacionId = invitaciones.body.datos[0].id as string;

    const aceptar = await request(app)
      .patch(`/api/v1/invitaciones/${invitacionId}`)
      .set(cabeceraDePrueba(tokenDePrueba(barberoNuevo)))
      .send({ respuesta: 'ACEPTAR' });
    expect(aceptar.status).toBe(200);
    expect(await estadoPublicada(nuevaId)).toBe(false);
    expect(await estaEnExplorar(nuevaId)).toBe(false);

    // El horario propio por sí solo no publica. El servicio asignado es el último requisito.
    const perfil = await baseDatos.perfilBarbero.findUniqueOrThrow({
      where: { membresiaId: invitacionId },
    });
    expect(
      (
        await request(app)
          .put(`${RUTA}/${nuevaId}/horarios`)
          .set(cabeceraDePrueba(tokenDePrueba(dueno)))
          .send({ barberoId: perfil.id, horarios: [{ ...HORARIO, diaSemana: 2 }] })
      ).status,
    ).toBe(200);
    expect(await estadoPublicada(nuevaId)).toBe(false);

    const asignar = await request(app)
      .patch(`${RUTA}/${nuevaId}/personal/${invitacionId}`)
      .set(cabeceraDePrueba(tokenDePrueba(dueno)))
      .send({ serviciosIds: [servicioId] });
    expect(asignar.status).toBe(200);
    expect(await estadoPublicada(nuevaId)).toBe(true);

    const detallePropietario = await request(app)
      .get(`${RUTA}/${nuevaId}`)
      .set(cabeceraDePrueba(tokenDePrueba(dueno)));
    expect(detallePropietario.status).toBe(200);
    expect(detallePropietario.body.datos.publicada).toBe(true);
    expect(detallePropietario.body.datos.activo).toBe(true);
    expect(await estaEnExplorar(nuevaId)).toBe(true);
  });

  it('aceptar reinvitacion de un ex barbero con servicio activo vuelve a publicar; rechazar no recalcula', async () => {
    const membresiaCarlos = await membresiaDe(USUARIO_CARLOS);

    // Desactivar a Carlos → despublica.
    await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaCarlos}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ estado: 'INACTIVO' });
    expect(await estadoPublicada(CENTRO)).toBe(false);

    // Reinvitar a Carlos (conserva su PerfilBarbero y sus servicios): invitar no recalcula.
    await request(app)
      .post(`${RUTA}/${CENTRO}/personal/invitaciones`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ correo: 'barbero@barberly.test' });
    expect(await estadoPublicada(CENTRO)).toBe(false);

    // Aceptar la reinvitacion → vuelve a ACTIVO con sus servicios → publica de inmediato.
    const aceptar = await request(app)
      .patch(`/api/v1/invitaciones/${membresiaCarlos}`)
      .set(cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS)))
      .send({ respuesta: 'ACEPTAR' });
    expect(aceptar.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(true);

    // RECHAZAR no recalcula publicada (forzamos publicada: false aunque Centro cumple D-07).
    const invitado = idPrueba(123);
    await crearUsuarioDePrueba({ id: invitado, nombre: 'Rechaza', correo: 'rechaza@centro.test' });
    await request(app)
      .post(`${RUTA}/${CENTRO}/personal/invitaciones`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ correo: 'rechaza@centro.test' });
    const inv = await membresiaDe(invitado);
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });

    const rechazar = await request(app)
      .patch(`/api/v1/invitaciones/${inv}`)
      .set(cabeceraDePrueba(tokenDePrueba(invitado)))
      .send({ respuesta: 'RECHAZAR' });
    expect(rechazar.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(false);
  });
});

describe('D-07, D-33: desactivacion de barberia, usuario inactivo y lecturas', () => {
  it('desactivar la barberia (`activo: false`) deja publicada en false aunque cumpla todo lo demas', async () => {
    const resultado = await baseDatos.$transaction(async (tx) => {
      await tx.barberia.update({ where: { id: CENTRO }, data: { activo: false } });
      return recalcularPublicada(tx, CENTRO);
    });

    expect(resultado).toBe(false);
    expect(await estadoPublicada(CENTRO)).toBe(false);
  });

  it('D-33: si el unico barbero con membresia ACTIVO tiene la cuenta desactivada, recalcular despublica', async () => {
    await baseDatos.usuario.update({ where: { id: USUARIO_CARLOS }, data: { activo: false } });

    const resultado = await baseDatos.$transaction((tx) => recalcularPublicada(tx, CENTRO));

    expect(resultado).toBe(false);
    expect(await estadoPublicada(CENTRO)).toBe(false);
  });

  it('GET /barberias/:id no recalcula publicada: devuelve el valor guardado a miembros ACTIVO', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });

    const detalle = await request(app)
      .get(`${RUTA}/${CENTRO}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));

    expect(detalle.status).toBe(200);
    expect(detalle.body.datos.publicada).toBe(false);
    expect(detalle.body.datos.activo).toBe(true);
    expect(await estadoPublicada(CENTRO)).toBe(false);
  });
});

describe('D-152: requisitos de publicación y pin', () => {
  it.each([
    'activa',
    'datos',
    'horario general',
    'pin',
    'atiende',
    'membresia activa',
    'servicio activo',
    'horario propio',
  ])('no publica sin %s', async (falta) => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });
    switch (falta) {
      case 'activa':
        await baseDatos.barberia.update({ where: { id: CENTRO }, data: { activo: false } });
        break;
      case 'datos':
        await baseDatos.barberia.update({ where: { id: CENTRO }, data: { direccion: ' ' } });
        break;
      case 'horario general':
      case 'horario propio':
        await baseDatos.horarioAtencion.deleteMany({
          where: {
            barberiaId: CENTRO,
            perfilBarberoId: falta === 'horario general' ? null : CARLOS,
          },
        });
        break;
      case 'pin':
        await baseDatos.barberia.update({
          where: { id: CENTRO },
          data: { latitud: null, longitud: null },
        });
        break;
      case 'atiende':
        await baseDatos.perfilBarbero.update({ where: { id: CARLOS }, data: { atiende: false } });
        break;
      case 'membresia activa':
        await baseDatos.membresia.update({
          where: { id: await membresiaDe(USUARIO_CARLOS) },
          data: { estado: 'INACTIVO' },
        });
        break;
      case 'servicio activo':
        await baseDatos.servicio.updateMany({
          where: { barberiaId: CENTRO },
          data: { activo: false },
        });
        break;
    }
    expect(await baseDatos.$transaction((tx) => recalcularPublicada(tx, CENTRO))).toBe(false);
    expect(await estadoPublicada(NORTE)).toBe(true);
  });

  it('no combina servicio y horario de perfiles distintos y señala al barbero con servicio', async () => {
    const luis = idPrueba(120);
    const perfilLuis = idPrueba(320);
    await crearUsuarioDePrueba({ id: luis, nombre: 'Luis', correo: 'luis@pub.test' });
    await crearBarberoDePrueba({
      usuarioId: luis,
      barberiaId: CENTRO,
      perfilId: perfilLuis,
      nombreVisible: 'Luis',
      servicioIds: [],
    });
    await crearHorarioDePrueba({ barberiaId: CENTRO, perfilBarberoId: perfilLuis });
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });
    await baseDatos.horarioAtencion.deleteMany({ where: { perfilBarberoId: CARLOS } });
    expect(await baseDatos.$transaction((tx) => recalcularPublicada(tx, CENTRO))).toBe(false);
    const configuracion = await request(app).get(`${RUTA}/${CENTRO}/configuracion`).set(comoDueno);
    expect(configuracion.body.datos.pasos).toContainEqual({
      codigo: 'HORARIO_BARBEROS',
      requerido: true,
      completo: false,
      cantidad: 1,
      membresiaId: await membresiaDe(USUARIO_CARLOS),
    });
    expect((await horarioPropio()).status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(true);
  });

  it('publica al marcar el pin; devuelve el valor final, permite moverlo y rechaza quitarlo', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });
    expect((await quitarPin()).body.datos.publicada).toBe(false);
    const publicado = await editar(PIN);
    expect(publicado.status).toBe(200);
    expect(publicado.body.datos.publicada).toBe(true);
    const quitado = await quitarPin();
    expect(quitado.status).toBe(409);
    expect(quitado.body.error.codigo).toBe('UBICACION_REQUERIDA');
    const movido = await editar({ ...PIN, latitud: -2.19 });
    expect(movido.status).toBe(200);
    expect(movido.body.datos).toMatchObject({ latitud: -2.19, publicada: true });
    expect(await estadoPublicada(NORTE)).toBe(true);
  });

  it('una publicada antigua sin pin conserva su estado hasta perder la regla anterior', async () => {
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { latitud: null, longitud: null },
    });
    const editada = await editar({ nombre: 'Centro nuevo' });
    expect(editada.status).toBe(200);
    expect(editada.body.datos.publicada).toBe(true);
    const sinPin = await editar({ nombre: 'Centro actualizado', latitud: null, longitud: null });
    expect(sinPin.status).toBe(200);
    expect(sinPin.body.datos.publicada).toBe(true);
    const servicio = (activo: boolean) =>
      request(app).patch(`${RUTA}/${CENTRO}/servicios/${CORTE}`).set(comoDueno).send({ activo });
    expect((await servicio(false)).status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(true);
    expect((await horarioPropio()).status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(true);
    await request(app)
      .patch(`${RUTA}/${CENTRO}/servicios/${BARBA}`)
      .set(comoDueno)
      .send({ activo: false })
      .expect(200);
    expect(await estadoPublicada(CENTRO)).toBe(false);
    expect((await servicio(true)).status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(false);
    expect((await editar(PIN)).body.datos.publicada).toBe(true);
  });

  it('serializa quitar el pin y guardar el último requisito en varias rondas', async () => {
    for (let ronda = 0; ronda < 6; ronda += 1) {
      await baseDatos.barberia.update({
        where: { id: CENTRO },
        data: { ...PIN, publicada: false },
      });
      await baseDatos.horarioAtencion.deleteMany({ where: { perfilBarberoId: CARLOS } });
      const [primera, segunda] =
        ronda % 2 === 0
          ? await Promise.all([quitarPin(), horarioPropio()])
          : await Promise.all([horarioPropio(), quitarPin()]);
      const [quitar, guardar] = ronda % 2 === 0 ? [primera, segunda] : [segunda, primera];
      expect(guardar.status).toBe(200);
      expect([200, 409]).toContain(quitar.status);
      const barberia = await baseDatos.barberia.findUniqueOrThrow({ where: { id: CENTRO } });
      expect(barberia.publicada).toBe(quitar.status === 409);
      expect(barberia.latitud !== null && barberia.longitud !== null).toBe(barberia.publicada);
    }
  });

  it('dos guardados complementarios publican en cualquier orden y no alteran otra barbería', async () => {
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { publicada: false, latitud: null, longitud: null },
    });
    await baseDatos.horarioAtencion.deleteMany({ where: { perfilBarberoId: CARLOS } });
    const ajeno = await request(app).patch(`${RUTA}/${NORTE}`).set(comoDueno).send(PIN);
    expect(ajeno.status).toBe(404);
    const resultados = await Promise.all([editar(PIN), horarioPropio()]);
    expect(resultados.map(({ status }) => status)).toEqual([200, 200]);
    expect(await estadoPublicada(CENTRO)).toBe(true);
    expect(await estadoPublicada(NORTE)).toBe(true);
  });
});
