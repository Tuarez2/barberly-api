// T8.15 (E4B.F, D-57, RN-RES-A a RN-RES-C): resenas de citas completadas, promedio concurrente,
// detector de enlaces, reportes, aislamiento PO-06/PO-07 y cuenta eliminada "Cliente de Barlis".
import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  fijarVerificadorFirebase,
  restaurarVerificadorFirebase,
} from '../../compartido/verificador-firebase';
import {
  crearCitaDePrueba,
  crearClienteDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  limpiarBase,
} from '../../pruebas/fabricas';
import { tokenDePrueba } from '../../pruebas/sesiones';

const AHORA = new Date('2026-12-10T15:00:00.000Z');
const HACE_5_DIAS = new Date(AHORA.getTime() - 5 * 24 * 60 * 60 * 1000);
const HACE_20_DIAS = new Date(AHORA.getTime() - 20 * 24 * 60 * 60 * 1000);
const HACE_31_DIAS = new Date(AHORA.getTime() - 31 * 24 * 60 * 60 * 1000);

beforeEach(async () => {
  fijarAhora(AHORA);
  await limpiarBase();
  await escenarioBase();
});

afterEach(() => {
  restaurarAhora();
  restaurarVerificadorFirebase();
});

describe('T8.15 (RN-RES-A): crear resena, validaciones, enlaces y completadaEn', () => {
  it('PATCH /citas/:id/estado COMPLETADA fija completadaEn y habilita puedeResenar; POST /citas/:id/resena crea y recalcula promedio', async () => {
    await baseDatos.usuario.update({
      where: { id: IDS_PRUEBA.cliente },
      data: { nombre: 'Mateo Vera' },
    });
    const inicioPasado = new Date(AHORA.getTime() - 60 * 60 * 1000);
    const cita = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: inicioPasado,
      estado: 'CONFIRMADA',
    });

    const cerrar = await request(app)
      .patch(`/api/v1/citas/${cita.id}/estado`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.barbero)}`)
      .send({ estado: 'COMPLETADA', metodo: 'EFECTIVO', monto: cita.precioReserva.toFixed(2) });
    expect(cerrar.status).toBe(200);

    const citaEnBd = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } });
    expect(citaEnBd.completadaEn?.toISOString()).toBe(AHORA.toISOString());

    const tokenCliente = tokenDePrueba(IDS_PRUEBA.cliente);
    const detalleAntes = await request(app)
      .get(`/api/v1/citas/${cita.id}`)
      .set('Authorization', `Bearer ${tokenCliente}`);
    expect(detalleAntes.status).toBe(200);
    expect(detalleAntes.body.datos.tieneResena).toBe(false);
    expect(detalleAntes.body.datos.puedeResenar).toBe(true);
    expect(detalleAntes.body.datos.resena).toBeNull();

    const listaAntes = await request(app)
      .get('/api/v1/citas/mias?estado=COMPLETADA')
      .set('Authorization', `Bearer ${tokenCliente}`);
    expect(listaAntes.status).toBe(200);
    expect(listaAntes.body.datos[0].tieneResena).toBe(false);
    expect(listaAntes.body.datos[0].puedeResenar).toBe(true);

    const crear = await request(app)
      .post(`/api/v1/citas/${cita.id}/resena`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ calificacion: 5, comentario: 'Excelente degradado' });

    expect(crear.status).toBe(201);
    expect(crear.body.datos).toMatchObject({
      citaId: cita.id,
      calificacion: 5,
      comentario: 'Excelente degradado',
      autor: 'Mateo V.',
      esPropia: true,
      barbero: { id: IDS_PRUEBA.perfilBarbero, nombreVisible: 'Carlos' },
      servicio: { id: IDS_PRUEBA.servicioCorte, nombre: 'Corte clasico' },
    });
    expect(crear.body.datos.editableHastaEn).toBe(
      new Date(AHORA.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    );

    // Barberia actualizada en GET /barberias y GET /barberias/:id (adelanto T8.18).
    const listado = await request(app)
      .get('/api/v1/barberias')
      .set('Authorization', `Bearer ${tokenCliente}`);
    const centro = listado.body.datos.find((b: { id: string }) => b.id === IDS_PRUEBA.barberia);
    expect(centro.calificacionPromedio).toBe('5.00');
    expect(centro.totalResenas).toBe(1);

    const detalleBarberia = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}`)
      .set('Authorization', `Bearer ${tokenCliente}`);
    expect(detalleBarberia.body.datos.calificacionPromedio).toBe('5.00');
    expect(detalleBarberia.body.datos.totalResenas).toBe(1);

    // Detalle y Mis citas reflejan la resena creada.
    const detalleDespues = await request(app)
      .get(`/api/v1/citas/${cita.id}`)
      .set('Authorization', `Bearer ${tokenCliente}`);
    expect(detalleDespues.body.datos.tieneResena).toBe(true);
    expect(detalleDespues.body.datos.puedeResenar).toBe(false);
    expect(detalleDespues.body.datos.resena.id).toBe(crear.body.datos.id);

    // Auditoria sin comentario completo.
    const auditoria = await baseDatos.registroAuditoria.findFirst({
      where: { accion: 'CREAR_RESENA', entidadId: crear.body.datos.id },
    });
    expect(auditoria).not.toBeNull();
    expect(JSON.stringify(auditoria?.despues)).not.toContain('Excelente degradado');
  });

  it('valida limites y detector de enlaces (rechaza enlaces y "bien.me gustó", permite "Me cobraron 5.50", "Sr. Vera" y "Excelente corte. Me gustó")', async () => {
    const tokenCliente = tokenDePrueba(IDS_PRUEBA.cliente);
    const citaBase = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: HACE_5_DIAS,
      completadaEn: HACE_5_DIAS,
      estado: 'COMPLETADA',
    });

    for (const calificacion of [0, 6, 3.5]) {
      const res = await request(app)
        .post(`/api/v1/citas/${citaBase.id}/resena`)
        .set('Authorization', `Bearer ${tokenCliente}`)
        .send({ calificacion });
      expect(res.status).toBe(422);
      expect(res.body.error.codigo).toBe('DATOS_INVALIDOS');
    }

    const largo = await request(app)
      .post(`/api/v1/citas/${citaBase.id}/resena`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ calificacion: 5, comentario: 'a'.repeat(501) });
    expect(largo.status).toBe(422);

    for (const spam of [
      'Miren https://spam.com',
      'Visita http://barato.ec hoy',
      'visita www.ejemplo.ec',
      'Entra a ofertas.net/promo',
      'bien.me gustó',
    ]) {
      const res = await request(app)
        .post(`/api/v1/citas/${citaBase.id}/resena`)
        .set('Authorization', `Bearer ${tokenCliente}`)
        .send({ calificacion: 5, comentario: spam });
      expect(res.status).toBe(422);
      expect(res.body.error.codigo).toBe('DATOS_INVALIDOS');
      expect(res.body.error.detalles).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            campo: 'comentario',
            mensaje: 'No se permiten enlaces en el comentario',
          }),
        ]),
      );
    }

    // Textos validos con puntos que NO son enlaces.
    for (const valido of ['Me cobraron 5.50', 'Sr. Vera', 'Excelente corte. Me gustó']) {
      const citaValida = await crearCitaDePrueba({
        barberiaId: IDS_PRUEBA.barberia,
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        servicioId: IDS_PRUEBA.servicioCorte,
        clienteId: IDS_PRUEBA.cliente,
        iniciaEn: HACE_5_DIAS,
        completadaEn: HACE_5_DIAS,
        estado: 'COMPLETADA',
      });
      const res = await request(app)
        .post(`/api/v1/citas/${citaValida.id}/resena`)
        .set('Authorization', `Bearer ${tokenCliente}`)
        .send({ calificacion: 4, comentario: valido });
      expect(res.status).toBe(201);
      expect(res.body.datos.comentario).toBe(valido);
    }
  });

  it('respeta orden de validacion: id no UUID (422), cita ajena/barbero (404), estado no completado (409), duplicada (409) y plazo >30 dias (409)', async () => {
    const tokenCliente = tokenDePrueba(IDS_PRUEBA.cliente);

    const noUuid = await request(app)
      .post('/api/v1/citas/no-es-uuid/resena')
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ calificacion: 5 });
    expect(noUuid.status).toBe(422);
    expect(noUuid.body.error.codigo).toBe('DATOS_INVALIDOS');

    const inexistente = await request(app)
      .post(`/api/v1/citas/${randomUUID()}/resena`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ calificacion: 5 });
    expect(inexistente.status).toBe(404);

    const confirmada = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: HACE_5_DIAS,
      estado: 'CONFIRMADA',
    });
    // Barbero intentando resenar una cita de su cliente -> 404.
    const porBarbero = await request(app)
      .post(`/api/v1/citas/${confirmada.id}/resena`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.barbero)}`)
      .send({ calificacion: 5 });
    expect(porBarbero.status).toBe(404);

    const noCompletada = await request(app)
      .post(`/api/v1/citas/${confirmada.id}/resena`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ calificacion: 5 });
    expect(noCompletada.status).toBe(409);
    expect(noCompletada.body.error.codigo).toBe('TRANSICION_INVALIDA');

    const vencida = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: HACE_31_DIAS,
      completadaEn: HACE_31_DIAS,
      estado: 'COMPLETADA',
    });
    const detalleVencida = await request(app)
      .get(`/api/v1/citas/${vencida.id}`)
      .set('Authorization', `Bearer ${tokenCliente}`);
    expect(detalleVencida.body.datos.puedeResenar).toBe(false);

    const resVencida = await request(app)
      .post(`/api/v1/citas/${vencida.id}/resena`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ calificacion: 5 });
    expect(resVencida.status).toBe(409);
    expect(resVencida.body.error.codigo).toBe('PLAZO_RESENA_VENCIDO');
  });
});

describe('T8.15 (concurrencia): promedio exacto y unicidad en paralelo', () => {
  it('2 resenas creadas en paralelo en la misma barberia dejan totalResenas = 2 y promedio exacto', async () => {
    const cliente2 = await crearClienteDePrueba({
      nombre: 'Mateo Vera',
      correo: 'mateo@barberly.test',
    });
    const cita1 = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: HACE_5_DIAS,
      completadaEn: HACE_5_DIAS,
      estado: 'COMPLETADA',
    });
    const cita2 = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: cliente2.id,
      iniciaEn: HACE_5_DIAS,
      completadaEn: HACE_5_DIAS,
      estado: 'COMPLETADA',
    });

    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/v1/citas/${cita1.id}/resena`)
        .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.cliente)}`)
        .send({ calificacion: 5 }),
      request(app)
        .post(`/api/v1/citas/${cita2.id}/resena`)
        .set('Authorization', `Bearer ${tokenDePrueba(cliente2.id)}`)
        .send({ calificacion: 4 }),
    ]);

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);

    const barberia = await baseDatos.barberia.findUniqueOrThrow({
      where: { id: IDS_PRUEBA.barberia },
    });
    expect(barberia.totalResenas).toBe(2);
    expect(barberia.calificacionPromedio.toFixed(2)).toBe('4.50');
  });

  it('2 POST en paralelo sobre la misma cita: uno crea (201) y el otro responde RESENA_YA_EXISTE (409)', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: HACE_5_DIAS,
      completadaEn: HACE_5_DIAS,
      estado: 'COMPLETADA',
    });
    const tokenCliente = tokenDePrueba(IDS_PRUEBA.cliente);

    const [a, b] = await Promise.all([
      request(app)
        .post(`/api/v1/citas/${cita.id}/resena`)
        .set('Authorization', `Bearer ${tokenCliente}`)
        .send({ calificacion: 5 }),
      request(app)
        .post(`/api/v1/citas/${cita.id}/resena`)
        .set('Authorization', `Bearer ${tokenCliente}`)
        .send({ calificacion: 3 }),
    ]);

    const estados = [a.status, b.status].sort((x, y) => x - y);
    expect(estados).toEqual([201, 409]);
    const conflicto = a.status === 409 ? a : b;
    expect(conflicto.body.error.codigo).toBe('RESENA_YA_EXISTE');

    const barberia = await baseDatos.barberia.findUniqueOrThrow({
      where: { id: IDS_PRUEBA.barberia },
    });
    expect(barberia.totalResenas).toBe(1);
  });
});

describe('T8.15 (RN-RES-B): editar dentro de 7 dias, borrar siempre y re-resenar dentro de 30 dias', () => {
  it('edita dentro de 7 dias recalculando promedio, rechaza tras 7 dias + 1 min y permite borrar y volver a resenar', async () => {
    const tokenCliente = tokenDePrueba(IDS_PRUEBA.cliente);
    const cita = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: HACE_20_DIAS,
      completadaEn: HACE_20_DIAS,
      estado: 'COMPLETADA',
    });

    fijarAhora(new Date(HACE_20_DIAS.getTime() + 60 * 60 * 1000));
    const creada = await request(app)
      .post(`/api/v1/citas/${cita.id}/resena`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ calificacion: 5, comentario: 'Muy bueno' });
    expect(creada.status).toBe(201);
    const resenaId = creada.body.datos.id as string;

    // 3 dias despues: edita sin problema.
    fijarAhora(new Date(HACE_20_DIAS.getTime() + 3 * 24 * 60 * 60 * 1000));
    const editada = await request(app)
      .patch(`/api/v1/resenas/${resenaId}`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ calificacion: 4 });
    expect(editada.status).toBe(200);
    expect(editada.body.datos.calificacion).toBe(4);

    let barberia = await baseDatos.barberia.findUniqueOrThrow({
      where: { id: IDS_PRUEBA.barberia },
    });
    expect(barberia.calificacionPromedio.toFixed(2)).toBe('4.00');

    // Otro usuario no puede editarla (404).
    const ajena = await request(app)
      .patch(`/api/v1/resenas/${resenaId}`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.barbero)}`)
      .send({ calificacion: 1 });
    expect(ajena.status).toBe(404);

    // 7 dias + 1 min tras creacion -> PLAZO_EDICION_RESENA_VENCIDO.
    fijarAhora(new Date(HACE_20_DIAS.getTime() + 7 * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000));
    const vencida = await request(app)
      .patch(`/api/v1/resenas/${resenaId}`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ calificacion: 2 });
    expect(vencida.status).toBe(409);
    expect(vencida.body.error.codigo).toBe('PLAZO_EDICION_RESENA_VENCIDO');

    // Borrar a los 20 dias si funciona (sin limite), resetea promedio y permite volver a resenar (aun < 30 dias).
    fijarAhora(AHORA);
    const borrada = await request(app)
      .delete(`/api/v1/resenas/${resenaId}`)
      .set('Authorization', `Bearer ${tokenCliente}`);
    expect(borrada.status).toBe(204);

    barberia = await baseDatos.barberia.findUniqueOrThrow({
      where: { id: IDS_PRUEBA.barberia },
    });
    expect(barberia.totalResenas).toBe(0);
    expect(barberia.calificacionPromedio.toFixed(2)).toBe('0.00');

    const nueva = await request(app)
      .post(`/api/v1/citas/${cita.id}/resena`)
      .set('Authorization', `Bearer ${tokenCliente}`)
      .send({ calificacion: 5, comentario: 'Nueva calificacion' });
    expect(nueva.status).toBe(201);
  });
});

describe('T8.15 (RN-RES-C): listado paginado, cuenta eliminada, reportes y aislamiento', () => {
  it('lista 12 visibles sin la oculta, formatea autores y muestra "Cliente de Barlis" tras eliminar cuenta', async () => {
    const clienteEliminado = await crearClienteDePrueba({
      nombre: 'Pedro Salas',
      correo: 'pedro@barberly.test',
      firebaseUid: 'uid-pedro',
    });

    // 11 resenas del cliente normal + 1 del cliente que luego elimina cuenta + 1 oculta.
    for (let i = 0; i < 11; i += 1) {
      const fecha = new Date(AHORA.getTime() - (i + 1) * 60 * 60 * 1000);
      const cita = await crearCitaDePrueba({
        barberiaId: IDS_PRUEBA.barberia,
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        servicioId: IDS_PRUEBA.servicioCorte,
        clienteId: IDS_PRUEBA.cliente,
        iniciaEn: fecha,
        completadaEn: fecha,
        estado: 'COMPLETADA',
      });
      await baseDatos.resena.create({
        data: {
          citaId: cita.id,
          barberiaId: IDS_PRUEBA.barberia,
          clienteId: IDS_PRUEBA.cliente,
          perfilBarberoId: IDS_PRUEBA.perfilBarbero,
          calificacion: 5,
          comentario: `Resena ${i}`,
          creadoEn: fecha,
        },
      });
    }

    const citaEliminado = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: clienteEliminado.id,
      iniciaEn: HACE_5_DIAS,
      completadaEn: HACE_5_DIAS,
      estado: 'COMPLETADA',
    });
    const resenaEliminado = await request(app)
      .post(`/api/v1/citas/${citaEliminado.id}/resena`)
      .set('Authorization', `Bearer ${tokenDePrueba(clienteEliminado.id)}`)
      .send({ calificacion: 4, comentario: 'Buen servicio' });
    expect(resenaEliminado.status).toBe(201);

    // Una resena oculta que no debe salir ni contar.
    const citaOculta = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: HACE_5_DIAS,
      completadaEn: HACE_5_DIAS,
      estado: 'COMPLETADA',
    });
    await baseDatos.resena.create({
      data: {
        citaId: citaOculta.id,
        barberiaId: IDS_PRUEBA.barberia,
        clienteId: IDS_PRUEBA.cliente,
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        calificacion: 1,
        oculta: true,
      },
    });

    // Pedro elimina su cuenta via DELETE /usuarios/yo (sin tocar eliminarCuentaEnTx).
    fijarVerificadorFirebase({
      verificarIdToken: async () => ({
        uid: 'uid-pedro',
        correo: 'pedro@barberly.test',
        correoVerificado: true,
        nombre: 'Pedro Salas',
        authTime: Math.floor(AHORA.getTime() / 1000) - 10,
      }),
    });
    const borrarCuenta = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${tokenDePrueba(clienteEliminado.id)}`)
      .send({ idToken: 'tok-pedro', confirmacion: 'ELIMINAR' });
    expect(borrarCuenta.status).toBe(204);

    // Primera pagina: 10 mas recientes; la mas reciente es la de Pedro (creada en AHORA).
    const pagina1 = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/resenas?pagina=1&limite=10`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.cliente)}`);

    expect(pagina1.status).toBe(200);
    expect(pagina1.body.datos).toHaveLength(10);
    expect(pagina1.body.meta.total).toBe(12);
    expect(pagina1.body.datos[0].id).toBe(resenaEliminado.body.datos.id);
    expect(pagina1.body.datos[0].autor).toBe('Cliente de Barlis');
    expect(pagina1.body.datos[0].esPropia).toBe(false);
    expect(pagina1.body.datos[0].editableHastaEn).toBeNull();
    expect(pagina1.body.datos[1].autor).toBe('Cliente');
    expect(pagina1.body.datos[1].esPropia).toBe(true);
    expect(JSON.stringify(pagina1.body.datos)).not.toContain('pedro@barberly.test');
    expect(JSON.stringify(pagina1.body.datos)).not.toContain('clienteId');
  });

  it('propietario reporta sin ocultar, repetir da RESENA_YA_REPORTADA, barbero recibe 403 y otro propietario 404', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: HACE_5_DIAS,
      completadaEn: HACE_5_DIAS,
      estado: 'COMPLETADA',
    });
    const creada = await request(app)
      .post(`/api/v1/citas/${cita.id}/resena`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.cliente)}`)
      .send({ calificacion: 2, comentario: 'No me convencio' });
    const resenaId = creada.body.datos.id as string;

    // Barbero de la barberia -> 403 ACCESO_DENEGADO.
    const porBarbero = await request(app)
      .post(`/api/v1/barberias/${IDS_PRUEBA.barberia}/resenas/${resenaId}/reportar`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.barbero)}`)
      .send({ motivo: 'Comentario ofensivo' });
    expect(porBarbero.status).toBe(403);
    expect(porBarbero.body.error.codigo).toBe('ACCESO_DENEGADO');

    // Propietario de otra barberia -> 404 NO_ENCONTRADO (PO-07).
    const porOtroProp = await request(app)
      .post(`/api/v1/barberias/${IDS_PRUEBA.barberia}/resenas/${resenaId}/reportar`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.propietarioOtra)}`)
      .send({ motivo: 'Comentario ofensivo' });
    expect(porOtroProp.status).toBe(404);

    // Propietario de otra barberia intentando reportar esa resena en su propia barberia -> 404.
    const resenaAjena = await request(app)
      .post(`/api/v1/barberias/${IDS_PRUEBA.otraBarberia}/resenas/${resenaId}/reportar`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.propietarioOtra)}`)
      .send({ motivo: 'Comentario ofensivo' });
    expect(resenaAjena.status).toBe(404);

    // Propietario dueno -> 201 PENDIENTE y resena sigue visible (oculta = false).
    const reporte = await request(app)
      .post(`/api/v1/barberias/${IDS_PRUEBA.barberia}/resenas/${resenaId}/reportar`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.propietario)}`)
      .send({ motivo: 'Comentario ofensivo' });
    expect(reporte.status).toBe(201);
    expect(reporte.body.datos).toMatchObject({
      resenaId,
      motivo: 'Comentario ofensivo',
      estado: 'PENDIENTE',
    });

    const resenaDespues = await baseDatos.resena.findUniqueOrThrow({ where: { id: resenaId } });
    expect(resenaDespues.oculta).toBe(false);

    // Repetir reporte -> 409 RESENA_YA_REPORTADA.
    const repetido = await request(app)
      .post(`/api/v1/barberias/${IDS_PRUEBA.barberia}/resenas/${resenaId}/reportar`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.propietario)}`)
      .send({ motivo: 'Otro motivo' });
    expect(repetido.status).toBe(409);
    expect(repetido.body.error.codigo).toBe('RESENA_YA_REPORTADA');
  });

  it('T8.65: filtra por barberoId y calificacion y devuelve meta.distribucion y meta.porBarbero globales sin mezclar otra barberia', async () => {
    // Creamos un segundo barbero en la misma barberia.
    const usuarioB2 = await crearClienteDePrueba({
      nombre: 'Mateo Barbero',
      correo: 'mateo.barbero@barberly.test',
      firebaseUid: 'uid-mateo-barbero',
    });
    const membresiaB2 = await baseDatos.membresia.create({
      data: {
        usuarioId: usuarioB2.id,
        barberiaId: IDS_PRUEBA.barberia,
        rol: 'BARBERO',
        estado: 'ACTIVO',
      },
    });
    const barbero2 = await baseDatos.perfilBarbero.create({
      data: {
        membresiaId: membresiaB2.id,
        barberiaId: IDS_PRUEBA.barberia,
        nombreVisible: 'Mateo',
      },
    });

    const crearResenaDirecta = async (
      barberiaId: string,
      perfilBarberoId: string,
      servicioId: string,
      calificacion: number,
      minOffset: number,
      oculta = false,
    ) => {
      const fecha = new Date(AHORA.getTime() - minOffset * 60_000);
      const cita = await crearCitaDePrueba({
        barberiaId,
        perfilBarberoId,
        servicioId,
        clienteId: IDS_PRUEBA.cliente,
        iniciaEn: fecha,
        completadaEn: fecha,
        estado: 'COMPLETADA',
      });
      await baseDatos.resena.create({
        data: {
          citaId: cita.id,
          barberiaId,
          clienteId: IDS_PRUEBA.cliente,
          perfilBarberoId,
          calificacion,
          comentario: `Nota ${minOffset}`,
          oculta,
          creadoEn: fecha,
        },
      });
    };

    // Barberia principal: Barbero 1 (5, 3) -> 4.00 (2); Barbero 2 (5) -> 5.00 (1); 1 oculta (1) ignorada.
    await crearResenaDirecta(
      IDS_PRUEBA.barberia,
      IDS_PRUEBA.perfilBarbero,
      IDS_PRUEBA.servicioCorte,
      5,
      10,
    );
    await crearResenaDirecta(
      IDS_PRUEBA.barberia,
      IDS_PRUEBA.perfilBarbero,
      IDS_PRUEBA.servicioCorte,
      3,
      20,
    );
    await crearResenaDirecta(IDS_PRUEBA.barberia, barbero2.id, IDS_PRUEBA.servicioCorte, 5, 30);
    await crearResenaDirecta(
      IDS_PRUEBA.barberia,
      barbero2.id,
      IDS_PRUEBA.servicioCorte,
      1,
      40,
      true,
    );
    // Otra barberia: nunca debe filtrarse ni sumarse.
    await crearResenaDirecta(
      IDS_PRUEBA.otraBarberia,
      IDS_PRUEBA.perfilBarberoOtra,
      IDS_PRUEBA.servicioOtra,
      2,
      50,
    );

    // Filtrando por barbero2 y calificacion=5 -> datos: 1, meta.total: 1, pero distribucion y porBarbero son globales de la barberia!
    const filtrada = await request(app)
      .get(
        `/api/v1/barberias/${IDS_PRUEBA.barberia}/resenas?barberoId=${barbero2.id}&calificacion=5`,
      )
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.propietario)}`);
    expect(filtrada.status).toBe(200);
    expect(filtrada.body.datos).toHaveLength(1);
    expect(filtrada.body.datos[0].barbero.id).toBe(barbero2.id);
    expect(filtrada.body.meta.total).toBe(1);
    expect(filtrada.body.meta.distribucion).toEqual({ '1': 0, '2': 0, '3': 1, '4': 0, '5': 2 });
    expect(filtrada.body.meta.porBarbero).toEqual([
      {
        barberoId: IDS_PRUEBA.perfilBarbero,
        nombreVisible: 'Carlos',
        promedio: '4.00',
        total: 2,
      },
      {
        barberoId: barbero2.id,
        nombreVisible: 'Mateo',
        promedio: '5.00',
        total: 1,
      },
    ]);

    // barberoId de otra barberia devuelve lista vacia sin revelar datos ajenos.
    const ajeno = await request(app)
      .get(
        `/api/v1/barberias/${IDS_PRUEBA.barberia}/resenas?barberoId=${IDS_PRUEBA.perfilBarberoOtra}`,
      )
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.propietario)}`);
    expect(ajeno.status).toBe(200);
    expect(ajeno.body.datos).toEqual([]);
    expect(ajeno.body.meta.total).toBe(0);

    // Barberia no publicada para usuario sin membresia -> 404 NO_ENCONTRADO (PO-06/PO-07).
    await baseDatos.barberia.update({
      where: { id: IDS_PRUEBA.otraBarberia },
      data: { publicada: false },
    });
    const noPublicada = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.otraBarberia}/resenas`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.propietario)}`);
    expect(noPublicada.status).toBe(404);

    // Validacion de filtros invalidos -> 422.
    expect(
      (
        await request(app)
          .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/resenas?calificacion=6`)
          .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.propietario)}`)
      ).status,
    ).toBe(422);
    expect(
      (
        await request(app)
          .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/resenas?barberoId=no-uuid`)
          .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.propietario)}`)
      ).status,
    ).toBe(422);
  });
});
