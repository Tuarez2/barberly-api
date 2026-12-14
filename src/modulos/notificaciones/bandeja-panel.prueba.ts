// T10.45 (E4D.I, O3, AUT-09, RN-NOT-E, SEG-04, D-10, D-57, D-84):
// - Aislamiento estricto por barberia en /barberias/:id/notificaciones (otra barberia -> 404, barbero -> 403).
// - Frontera app/panel: filas con barberiaId no aparecen en GET /notificaciones ni en /usuarios/yo.
// - Propietario que tambien es barbero: avisos de barbero en app y de propietario solo en panel, sin duplicados.
// - Emisores del propietario (CITA_CANCELADA <= 24 h / < 2 h barbero, CITA_SERVICIO_CAMBIADO cliente,
//   NUEVA_RESENA, RESENA_REPORTADA co-propietario) y privacidad (sin telefono ni correo, nombre corto D-57).
import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import {
  esquemaRespuestaNotificacion,
  esquemaRespuestaNotificaciones,
} from '../../compartido/contrato';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba as envio,
  instalarEnvioNotificacionesDePrueba,
} from '../../pruebas/envio-notificaciones';
import {
  crearCitaDePrueba,
  crearDispositivoPushDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  limpiarBase,
} from '../../pruebas/fabricas';
import { tokenDePrueba } from '../../pruebas/sesiones';
import { enviarAvisoAUsuario, esperarAvisosBloqueoEnCurso } from './servicio';

const AHORA = new Date('2026-12-08T12:00:00.000Z'); // 07:00 America/Guayaquil (martes)
const auth = (usuarioId: string) => ({ Authorization: `Bearer ${tokenDePrueba(usuarioId)}` });

beforeEach(async () => {
  fijarAhora(AHORA);
  await limpiarBase();
  await escenarioBase();
  await crearHorarioDePrueba({
    barberiaId: IDS_PRUEBA.barberia,
    perfilBarberoId: IDS_PRUEBA.perfilBarbero,
  });
  instalarEnvioNotificacionesDePrueba();
});

afterEach(async () => {
  await esperarAvisosBloqueoEnCurso();
  desinstalarEnvioNotificacionesDePrueba();
  restaurarAhora();
});

describe('T10.45 (AUT-09, RN-NOT-E, D-84): aislamiento por barberia, roles, cursor e indices', () => {
  it('aisla listar y marcar leidas entre Barberia A y Barberia B, y rechaza ajenas con 404 y barbero con 403', async () => {
    // El propietario tambien es dueno de otraBarberia (multibarberia AUT-09).
    await baseDatos.membresia.create({
      data: {
        usuarioId: IDS_PRUEBA.propietario,
        barberiaId: IDS_PRUEBA.otraBarberia,
        rol: 'PROPIETARIO',
        estado: 'ACTIVO',
      },
    });

    const nA1 = await baseDatos.notificacion.create({
      data: {
        usuarioId: IDS_PRUEBA.propietario,
        barberiaId: IDS_PRUEBA.barberia,
        tipo: 'NUEVA_RESENA',
        titulo: 'Nueva reseña A1',
        cuerpo: 'Mateo V. calificó con 5★ a Carlos.',
        datos: { tipo: 'NUEVA_RESENA', barberiaId: IDS_PRUEBA.barberia, resenaId: randomUUID() },
        creadoEn: new Date('2026-12-08T10:00:00.000Z'),
      },
    });
    const nA2 = await baseDatos.notificacion.create({
      data: {
        usuarioId: IDS_PRUEBA.propietario,
        barberiaId: IDS_PRUEBA.barberia,
        tipo: 'BARBERIA_PAUSADA',
        titulo: 'Tu barbería sigue pausada',
        cuerpo: 'Pasó la fecha de regreso prevista.',
        datos: { tipo: 'BARBERIA_PAUSADA', barberiaId: IDS_PRUEBA.barberia },
        creadoEn: new Date('2026-12-08T11:00:00.000Z'),
      },
    });
    const nB1 = await baseDatos.notificacion.create({
      data: {
        usuarioId: IDS_PRUEBA.propietario,
        barberiaId: IDS_PRUEBA.otraBarberia,
        tipo: 'NUEVA_RESENA',
        titulo: 'Nueva reseña B1',
        cuerpo: 'Ana P. calificó con 4★ a Andres.',
        datos: {
          tipo: 'NUEVA_RESENA',
          barberiaId: IDS_PRUEBA.otraBarberia,
          resenaId: randomUUID(),
        },
        creadoEn: new Date('2026-12-08T11:30:00.000Z'),
      },
    });
    // Aviso personal de app (barberiaId: null) del mismo usuario.
    const nApp = await baseDatos.notificacion.create({
      data: {
        usuarioId: IDS_PRUEBA.propietario,
        barberiaId: null,
        tipo: 'RECORDATORIO_CITA',
        titulo: 'Recordatorio personal',
        cuerpo: 'Tu cita personal es mañana',
        datos: { tipo: 'RECORDATORIO_CITA', citaId: randomUUID() },
        creadoEn: new Date('2026-12-08T11:45:00.000Z'),
      },
    });

    // Barberia A solo ve nA2 y nA1 (nunca nB1 ni nApp), con noLeidas = 2.
    const listaA = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones?limite=1`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(listaA.status).toBe(200);
    expect(esquemaRespuestaNotificaciones.safeParse(listaA.body).success).toBe(true);
    expect(listaA.body.datos.map((n: { id: string }) => n.id)).toEqual([nA2.id]);
    expect(listaA.body.meta.noLeidas).toBe(2);
    expect(typeof listaA.body.meta.siguienteCursor).toBe('string');

    // Segunda pagina de A con cursor (sin noLeidas en meta).
    const listaA2 = await request(app)
      .get(
        `/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones?limite=1&antesDe=${encodeURIComponent(listaA.body.meta.siguienteCursor as string)}`,
      )
      .set(auth(IDS_PRUEBA.propietario));
    expect(listaA2.status).toBe(200);
    expect(listaA2.body.datos.map((n: { id: string }) => n.id)).toEqual([nA1.id]);
    expect(listaA2.body.meta).toEqual({ limite: 1, siguienteCursor: null });

    // Barberia B solo ve nB1, con noLeidas = 1.
    const listaB = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.otraBarberia}/notificaciones`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(listaB.status).toBe(200);
    expect(listaB.body.datos.map((n: { id: string }) => n.id)).toEqual([nB1.id]);
    expect(listaB.body.meta.noLeidas).toBe(1);

    // Intentar marcar desde Barberia A un aviso de Barberia B o de la app -> 404 NO_ENCONTRADO.
    const marcarAjenaBarberia = await request(app)
      .patch(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones/${nB1.id}/leida`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(marcarAjenaBarberia.status).toBe(404);
    expect(marcarAjenaBarberia.body.error.codigo).toBe('NO_ENCONTRADO');

    const marcarDeAppEnPanel = await request(app)
      .patch(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones/${nApp.id}/leida`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(marcarDeAppEnPanel.status).toBe(404);

    // No UUID -> 422 DATOS_INVALIDOS.
    const idMalo = await request(app)
      .patch(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones/no-uuid/leida`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(idMalo.status).toBe(422);

    // Marcar nA1 como leida es idempotente y baja el contador de A a 1.
    const leidaA1 = await request(app)
      .patch(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones/${nA1.id}/leida`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(leidaA1.status).toBe(200);
    expect(esquemaRespuestaNotificacion.safeParse(leidaA1.body).success).toBe(true);
    expect(leidaA1.body.datos.leidaEn).toBe(AHORA.toISOString());

    fijarAhora(new Date('2026-12-08T13:00:00.000Z'));
    const leidaA1Otra = await request(app)
      .patch(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones/${nA1.id}/leida`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(leidaA1Otra.status).toBe(200);
    expect(leidaA1Otra.body.datos.leidaEn).toBe(AHORA.toISOString());

    // Marcar todas las de A -> 204; deja intactas nB1 y nApp.
    const todasA = await request(app)
      .patch(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones/leidas`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(todasA.status).toBe(204);

    const [fA2, fB1, fApp] = await Promise.all([
      baseDatos.notificacion.findUnique({ where: { id: nA2.id } }),
      baseDatos.notificacion.findUnique({ where: { id: nB1.id } }),
      baseDatos.notificacion.findUnique({ where: { id: nApp.id } }),
    ]);
    expect(fA2?.leidaEn).not.toBeNull();
    expect(fB1?.leidaEn).toBeNull();
    expect(fApp?.leidaEn).toBeNull();

    // Roles: barbero -> 403 ACCESO_DENEGADO; cliente o propietario de otra barberia -> 404.
    const barbero = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones`)
      .set(auth(IDS_PRUEBA.barbero));
    expect(barbero.status).toBe(403);
    expect(barbero.body.error.codigo).toBe('ACCESO_DENEGADO');

    const ajeno = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones`)
      .set(auth(IDS_PRUEBA.propietarioOtra));
    expect(ajeno.status).toBe(404);
    expect(ajeno.body.error.codigo).toBe('NO_ENCONTRADO');
  });

  it('D-10, RN-NOT-E: avisos del panel (barberiaId != null) nunca aparecen en /notificaciones ni en /usuarios/yo', async () => {
    await enviarAvisoAUsuario(
      IDS_PRUEBA.propietario,
      {
        titulo: 'Nueva reseña',
        cuerpo: 'Mateo V. calificó con 5★ a Carlos.',
        datos: { tipo: 'NUEVA_RESENA', barberiaId: IDS_PRUEBA.barberia, resenaId: randomUUID() },
      },
      { barberiaId: IDS_PRUEBA.barberia, enviarPush: false },
    );
    await enviarAvisoAUsuario(IDS_PRUEBA.propietario, {
      titulo: 'Recordatorio',
      cuerpo: 'Corte en otra barberia',
      datos: { tipo: 'RECORDATORIO_CITA', citaId: randomUUID() },
    });

    const filaPanel = await baseDatos.notificacion.findFirstOrThrow({
      where: { usuarioId: IDS_PRUEBA.propietario, barberiaId: IDS_PRUEBA.barberia },
    });

    const yo = await request(app).get('/api/v1/usuarios/yo').set(auth(IDS_PRUEBA.propietario));
    expect(yo.status).toBe(200);
    expect(yo.body.datos.notificacionesNoLeidas).toBe(1);

    const bandejaApp = await request(app)
      .get('/api/v1/notificaciones')
      .set(auth(IDS_PRUEBA.propietario));
    expect(bandejaApp.status).toBe(200);
    expect(bandejaApp.body.datos).toHaveLength(1);
    expect(bandejaApp.body.datos[0].tipo).toBe('RECORDATORIO_CITA');
    expect(bandejaApp.body.meta.noLeidas).toBe(1);

    // Desde la app no se puede marcar una notificacion del panel (404) ni se toca con /notificaciones/leidas.
    const marcarDesdeApp = await request(app)
      .patch(`/api/v1/notificaciones/${filaPanel.id}/leida`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(marcarDesdeApp.status).toBe(404);

    await request(app).patch('/api/v1/notificaciones/leidas').set(auth(IDS_PRUEBA.propietario));
    const sigueNoLeida = await baseDatos.notificacion.findUnique({ where: { id: filaPanel.id } });
    expect(sigueNoLeida?.leidaEn).toBeNull();
  });

  it('existen los indices de bandeja del panel por (usuarioId, barberiaId) en PostgreSQL', async () => {
    const indices = await baseDatos.$queryRaw<{ indexname: string; indexdef: string }[]>`
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE tablename = 'notificaciones'
    `;
    const cursorPanel = indices.find(
      (idx) => idx.indexname === 'idx_notificaciones_usuario_barberia_creado_id',
    );
    const parcialPanel = indices.find(
      (idx) => idx.indexname === 'idx_notificaciones_usuario_barberia_no_leidas',
    );
    expect(cursorPanel?.indexdef).toContain('"barberiaId"');
    expect(parcialPanel?.indexdef).toContain('WHERE ("leidaEn" IS NULL)');
  });
});

describe('T10.45 (D-84): emisores del propietario, frontera propietario-barbero y privacidad D-57', () => {
  const TOKEN_PROPIETARIO = 'ExponentPushToken[propietario-panel]';
  const TOKEN_BARBERO = 'ExponentPushToken[barbero-panel]';

  beforeEach(async () => {
    await crearDispositivoPushDePrueba({
      usuarioId: IDS_PRUEBA.propietario,
      token: TOKEN_PROPIETARIO,
    });
    await crearDispositivoPushDePrueba({
      usuarioId: IDS_PRUEBA.barbero,
      token: TOKEN_BARBERO,
    });
  });

  it('RN-NOT-E, D-84: el push de un aviso del panel (BLOQUEO_POR_APROBAR) no lleva notificacionId, porque la app no puede marcar esa fila', async () => {
    await enviarAvisoAUsuario(
      IDS_PRUEBA.propietario,
      {
        titulo: 'Bloqueo por aprobar',
        cuerpo: 'Carlos pidió bloquear 14:00 a 15:00.',
        datos: {
          tipo: 'BLOQUEO_POR_APROBAR',
          barberiaId: IDS_PRUEBA.barberia,
          bloqueoId: randomUUID(),
        },
      },
      { barberiaId: IDS_PRUEBA.barberia },
    );

    // Envíos capturados tal cual (avisosA() quita notificacionId).
    const capturados = envio.enviados.filter((e) => e.tokens.includes(TOKEN_PROPIETARIO));
    expect(capturados).toHaveLength(1);
    expect(capturados[0]?.aviso.datos).not.toHaveProperty('notificacionId');
    const fila = await baseDatos.notificacion.findFirstOrThrow({
      where: { usuarioId: IDS_PRUEBA.propietario, barberiaId: IDS_PRUEBA.barberia },
    });
    // La app no puede marcarla (frontera app/panel): se marca desde la bandeja del panel.
    const desdeApp = await request(app)
      .patch(`/api/v1/notificaciones/${fila.id}/leida`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(desdeApp.status).toBe(404);
    const desdePanel = await request(app)
      .patch(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones/${fila.id}/leida`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(desdePanel.status).toBe(200);
  });

  it('D-80, D-84: si un propietario cancela con < 2 h, el co-propietario no lee que canceló el barbero', async () => {
    const coPropietario = await crearUsuarioDePrueba({
      nombre: 'Elena Ruiz',
      correo: 'elena.cancela@barberly.test',
    });
    await baseDatos.membresia.create({
      data: {
        usuarioId: coPropietario.id,
        barberiaId: IDS_PRUEBA.barberia,
        rol: 'PROPIETARIO',
        estado: 'ACTIVO',
      },
    });
    const cita = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      iniciaEn: new Date(AHORA.getTime() + 90 * 60 * 1000), // 1 h 30 min
    });

    const resp = await request(app)
      .patch(`/api/v1/citas/${cita.id}/cancelar`)
      .set(auth(IDS_PRUEBA.propietario))
      .send({ motivo: 'Corte de luz' });
    expect(resp.status, JSON.stringify(resp.body)).toBe(200);
    await esperarAvisosBloqueoEnCurso();

    const panel = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones`)
      .set(auth(coPropietario.id));
    expect(panel.body.datos).toHaveLength(1);
    const [aviso] = panel.body.datos;
    expect(aviso.titulo).toBe('Cancelación de último momento');
    expect(aviso.cuerpo).toMatch(/^Se canceló /);
    // RN-NOT-B: quien canceló no recibe su propio aviso.
    const propio = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(propio.body.datos).toHaveLength(0);
  });

  it('CITA_CANCELADA por cliente: <= 24 h avisa al panel sin push ni telefono/correo; > 24 h no avisa al propietario', async () => {
    await baseDatos.usuario.update({
      where: { id: IDS_PRUEBA.cliente },
      data: {
        nombre: 'Mateo Vera',
        telefono: '+593991112233',
        correo: 'mateo.privado@barberly.test',
      },
    });
    // Cita en 10 h (<= 24 h y >= 2 h para cumplir RN-13).
    const citaCercana = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      iniciaEn: new Date(AHORA.getTime() + 10 * 60 * 60 * 1000),
    });
    // Cita en 30 h (> 24 h).
    const citaLejana = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      iniciaEn: new Date(AHORA.getTime() + 30 * 60 * 60 * 1000),
    });

    const r1 = await request(app)
      .patch(`/api/v1/citas/${citaCercana.id}/cancelar`)
      .set(auth(IDS_PRUEBA.cliente))
      .send({ motivo: 'Imprevisto' });
    expect(r1.status).toBe(200);

    const r2 = await request(app)
      .patch(`/api/v1/citas/${citaLejana.id}/cancelar`)
      .set(auth(IDS_PRUEBA.cliente))
      .send({});
    expect(r2.status).toBe(200);
    await esperarAvisosBloqueoEnCurso();

    // El propietario no recibio ningun push.
    expect(envio.avisosA(TOKEN_PROPIETARIO)).toEqual([]);

    // En la bandeja del panel solo aparece la cita cercana (<= 24 h), con nombre corto D-57 y sin PII.
    const panel = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(panel.status).toBe(200);
    expect(panel.body.datos).toHaveLength(1);
    const aviso = panel.body.datos[0];
    expect(aviso.tipo).toBe('CITA_CANCELADA');
    expect(aviso.datos).toEqual({
      tipo: 'CITA_CANCELADA',
      barberiaId: IDS_PRUEBA.barberia,
      citaId: citaCercana.id,
    });
    expect(aviso.cuerpo).toContain('Mateo V.');
    expect(aviso.cuerpo).not.toContain('991112233');
    expect(aviso.cuerpo).not.toContain('mateo.privado');
  });

  it('CITA_CANCELADA por barbero con < 2 h (D-80) avisa al panel con tardia: true y sin push al propietario', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      iniciaEn: new Date(AHORA.getTime() + 90 * 60 * 1000), // 1 h 30 min
    });

    const resp = await request(app)
      .patch(`/api/v1/citas/${cita.id}/cancelar`)
      .set(auth(IDS_PRUEBA.barbero))
      .send({ motivo: 'Emergencia' });
    expect(resp.status).toBe(200);
    await esperarAvisosBloqueoEnCurso();

    expect(envio.avisosA(TOKEN_PROPIETARIO)).toEqual([]);
    const panel = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(panel.body.datos).toHaveLength(1);
    expect(panel.body.datos[0]).toMatchObject({
      tipo: 'CITA_CANCELADA',
      datos: {
        tipo: 'CITA_CANCELADA',
        barberiaId: IDS_PRUEBA.barberia,
        citaId: cita.id,
        tardia: true,
      },
    });
    // Canceló el barbero: el aviso lo nombra.
    expect(panel.body.datos[0].cuerpo).not.toMatch(/^Se canceló /);
  });

  it('propietario que tambien es barbero recibe su aviso de barbero en la app y su aviso de propietario solo en el panel, sin duplicados', async () => {
    // El propietario tambien atiende como barbero en la misma barberia.
    const membresiaPropietario = await baseDatos.membresia.findFirstOrThrow({
      where: { usuarioId: IDS_PRUEBA.propietario, barberiaId: IDS_PRUEBA.barberia },
    });
    const perfilPropietarioBarbero = await baseDatos.perfilBarbero.create({
      data: {
        membresiaId: membresiaPropietario.id,
        barberiaId: IDS_PRUEBA.barberia,
        nombreVisible: 'Propietario Barbero',
      },
    });
    await baseDatos.servicioBarbero.create({
      data: {
        barberiaId: IDS_PRUEBA.barberia,
        perfilBarberoId: perfilPropietarioBarbero.id,
        servicioId: IDS_PRUEBA.servicioCorte,
      },
    });
    await crearHorarioDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: perfilPropietarioBarbero.id,
    });
    const servicioBarba = await baseDatos.servicio.create({
      data: {
        barberiaId: IDS_PRUEBA.barberia,
        nombre: 'Barba express',
        duracionMinutos: 15,
        precio: '8.00',
      },
    });
    await baseDatos.servicioBarbero.create({
      data: {
        barberiaId: IDS_PRUEBA.barberia,
        perfilBarberoId: perfilPropietarioBarbero.id,
        servicioId: servicioBarba.id,
      },
    });

    const cita = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: perfilPropietarioBarbero.id,
      servicioId: IDS_PRUEBA.servicioCorte,
      iniciaEn: new Date('2026-12-08T15:00:00.000Z'), // 10:00 Guayaquil (3 h despues de AHORA)
    });

    const cambio = await request(app)
      .patch(`/api/v1/citas/${cita.id}/servicio`)
      .set(auth(IDS_PRUEBA.cliente))
      .send({ servicioId: servicioBarba.id });
    expect(cambio.status).toBe(200);
    await esperarAvisosBloqueoEnCurso();

    // En la app (GET /notificaciones): exactamente 1 aviso de barbero (sin duplicado del panel).
    const bandejaApp = await request(app)
      .get('/api/v1/notificaciones')
      .set(auth(IDS_PRUEBA.propietario));
    expect(bandejaApp.body.datos).toHaveLength(1);
    expect(bandejaApp.body.datos[0].tipo).toBe('CITA_SERVICIO_CAMBIADO');
    expect(bandejaApp.body.meta.noLeidas).toBe(1);

    // En el panel (GET /barberias/:id/notificaciones): exactamente 1 aviso de propietario (sin duplicado de la app).
    const bandejaPanel = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(bandejaPanel.body.datos).toHaveLength(1);
    expect(bandejaPanel.body.datos[0]).toMatchObject({
      tipo: 'CITA_SERVICIO_CAMBIADO',
      datos: {
        tipo: 'CITA_SERVICIO_CAMBIADO',
        barberiaId: IDS_PRUEBA.barberia,
        citaId: cita.id,
      },
    });
    expect(bandejaPanel.body.meta.noLeidas).toBe(1);

    // Solo 1 push (el de barbero, no un segundo push de propietario).
    expect(envio.avisosA(TOKEN_PROPIETARIO)).toHaveLength(1);
  });

  it('NUEVA_RESENA y RESENA_REPORTADA (solo co-propietario, RN-NOT-B) van solo al panel sin push ni comentario', async () => {
    const coPropietario = await crearUsuarioDePrueba({
      nombre: 'Elena Ruiz',
      correo: 'elena.coprop@barberly.test',
    });
    await baseDatos.membresia.create({
      data: {
        usuarioId: coPropietario.id,
        barberiaId: IDS_PRUEBA.barberia,
        rol: 'PROPIETARIO',
        estado: 'ACTIVO',
      },
    });
    const tokenCo = 'ExponentPushToken[coprop-panel]';
    await crearDispositivoPushDePrueba({ usuarioId: coPropietario.id, token: tokenCo });

    await baseDatos.usuario.update({
      where: { id: IDS_PRUEBA.cliente },
      data: { nombre: 'Sofia Paredes', telefono: '+593987654321' },
    });
    const citaCompletada = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      estado: 'COMPLETADA',
      iniciaEn: new Date('2026-12-07T15:00:00.000Z'),
      completadaEn: new Date('2026-12-07T15:35:00.000Z'),
    });

    const creada = await request(app)
      .post(`/api/v1/citas/${citaCompletada.id}/resena`)
      .set(auth(IDS_PRUEBA.cliente))
      .send({ calificacion: 5, comentario: 'Texto privado del cliente 0987654321' });
    expect(creada.status).toBe(201);
    const resenaId = creada.body.datos.id as string;

    const reporte = await request(app)
      .post(`/api/v1/barberias/${IDS_PRUEBA.barberia}/resenas/${resenaId}/reportar`)
      .set(auth(IDS_PRUEBA.propietario))
      .send({ motivo: 'Contenido ofensivo' });
    expect(reporte.status).toBe(201);
    await esperarAvisosBloqueoEnCurso();

    // Ningun push para propietario ni co-propietario.
    expect(envio.avisosA(TOKEN_PROPIETARIO)).toEqual([]);
    expect(envio.avisosA(tokenCo)).toEqual([]);

    // Propietario (quien reporto) solo recibe NUEVA_RESENA (NO su propio reporte, RN-NOT-B).
    const panelProp = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones`)
      .set(auth(IDS_PRUEBA.propietario));
    expect(panelProp.body.datos.map((n: { tipo: string }) => n.tipo)).toEqual(['NUEVA_RESENA']);
    expect(panelProp.body.datos[0].cuerpo).toContain('Sofia P.');
    expect(panelProp.body.datos[0].cuerpo).toContain('5★');
    expect(panelProp.body.datos[0].cuerpo).not.toContain('Texto privado');
    expect(panelProp.body.datos[0].cuerpo).not.toContain('0987654321');

    // Co-propietario recibe RESENA_REPORTADA y NUEVA_RESENA.
    const panelCo = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/notificaciones`)
      .set(auth(coPropietario.id));
    expect(panelCo.body.datos.map((n: { tipo: string }) => n.tipo).sort()).toEqual([
      'NUEVA_RESENA',
      'RESENA_REPORTADA',
    ]);
  });
});
