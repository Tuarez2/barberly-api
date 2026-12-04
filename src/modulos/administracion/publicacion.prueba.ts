// Estado de publicacion de la barberia (T2.7, ADM-13, HU-AUT-03, D-07, D-32, D-33, RN-ADM-B).
// Especificacion: docs/especificaciones/administracion.md (linea 42 y criterio D-07) y busqueda.md.
// Una sola funcion `recalcularPublicada(tx, barberiaId)` evalua D-07 dentro de la transaccion de:
// - POST /barberias/:id/servicios y PATCH /barberias/:id/servicios/:servicioId (con `activo`)
// - PUT /barberias/:id/horarios (horario general, sin `barberoId`)
// - PATCH /barberias/:id/personal/:membresiaId (con `estado` o `serviciosIds`)
// - PATCH /invitaciones/:id (con `ACEPTAR`)
// - Desactivacion de la barberia (`activo: false`)
// No recalculan: invitar, PATCH /barberias/:id, portada, foto, horario propio de barbero, PATCH de
// servicio sin `activo`, PATCH de personal sin `estado`/`serviciosIds`, RECHAZAR invitacion ni lecturas.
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

beforeEach(async () => {
  await limpiarBase();
  reiniciarLimites();
  fijarAhora(local(HOY, '10:00'));
  await escenarioBase();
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

  it('PUT /horarios con barberoId no recalcula publicada', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });

    const respuesta = await request(app)
      .put(`${RUTA}/${CENTRO}/horarios`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({
        barberoId: IDS_PRUEBA.perfilBarbero,
        horarios: [{ diaSemana: 1, horaApertura: '09:00', horaCierre: '18:00' }],
      });

    expect(respuesta.status).toBe(200);
    expect(await estadoPublicada(CENTRO)).toBe(false);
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

    // 4. Asignar el servicio activo al barbero → publicada pasa a true; propietario y Explorar lo ven.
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
