// T8.9 (E4B.D, D-54, RN-NOT-A, RN-NOT-C): bandeja de notificaciones persistente, guardado en todo
// envio (incluso sin dispositivos push), paginacion por cursor sin duplicados, marcado de lectura,
// aislamiento entre usuarios y contador `notificacionesNoLeidas` en GET /usuarios/yo.
import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
import { enviarAvisoAUsuario } from './servicio';

const AHORA = new Date('2026-12-04T15:00:00.000Z');
const HORA_CITA = '2026-12-08T15:00:00.000Z';

const auth = (usuarioId: string) => ({ Authorization: `Bearer ${tokenDePrueba(usuarioId)}` });

// Espera a que el aviso lanzado sin esperar (avisarCita) termine sus escrituras asincronas.
async function esperarAvisos(esperados: number): Promise<void> {
  for (let intento = 0; intento < 40; intento += 1) {
    const total = await baseDatos.notificacion.count();
    if (total >= esperados) return;
    await new Promise((resolver) => setTimeout(resolver, 25));
  }
}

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

afterEach(() => {
  vi.restoreAllMocks();
  desinstalarEnvioNotificacionesDePrueba();
  restaurarAhora();
});

describe('T8.9 (E4B.D, D-54): guardado automatico en bandeja en todo envio', () => {
  it('RN-NOT-C: un usuario sin DispositivoPush recibe la fila en Notificacion y sube notificacionesNoLeidas', async () => {
    // Sin ningun DispositivoPush registrado para cliente ni barbero.
    const creacion = await request(app).post('/api/v1/citas').set(auth(IDS_PRUEBA.cliente)).send({
      barberiaId: IDS_PRUEBA.barberia,
      servicioId: IDS_PRUEBA.servicioCorte,
      barberoId: IDS_PRUEBA.perfilBarbero,
      iniciaEn: HORA_CITA,
      claveIdempotencia: randomUUID(),
    });

    expect(creacion.status).toBe(201);
    const citaId = creacion.body.datos.id as string;
    await esperarAvisos(2);

    // No hubo envios a Expo porque no hay dispositivos, pero si filas en Notificacion.
    expect(envio.enviados).toHaveLength(0);

    const perfilCliente = await request(app)
      .get('/api/v1/usuarios/yo')
      .set(auth(IDS_PRUEBA.cliente));
    expect(perfilCliente.status).toBe(200);
    expect(perfilCliente.body.datos.notificacionesNoLeidas).toBe(1);

    const perfilBarbero = await request(app)
      .get('/api/v1/usuarios/yo')
      .set(auth(IDS_PRUEBA.barbero));
    expect(perfilBarbero.status).toBe(200);
    expect(perfilBarbero.body.datos.notificacionesNoLeidas).toBe(1);

    const bandeja = await request(app).get('/api/v1/notificaciones').set(auth(IDS_PRUEBA.cliente));
    expect(bandeja.status).toBe(200);
    expect(esquemaRespuestaNotificaciones.safeParse(bandeja.body).success).toBe(true);
    expect(bandeja.body.datos).toHaveLength(1);
    expect(bandeja.body.datos[0]).toMatchObject({
      tipo: 'CITA_CREADA',
      titulo: 'Cita confirmada',
      datos: { tipo: 'CITA_CREADA', citaId },
      leidaEn: null,
    });
    expect(bandeja.body.meta).toEqual({
      limite: 20,
      siguienteCursor: null,
      noLeidas: 1,
    });
  });

  it('RN-NOT-C: registra en bandeja los 4 tipos actuales (CITA_CREADA, CITA_CANCELADA, RECORDATORIO_CITA, HORARIO_LIBERADO)', async () => {
    // D-126: un aviso por cita; cada tipo va con su propia cita (los de vigencia, con una real).
    const cita = (hora: string) =>
      crearCitaDePrueba({
        barberiaId: IDS_PRUEBA.barberia,
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        servicioId: IDS_PRUEBA.servicioCorte,
        clienteId: IDS_PRUEBA.cliente,
        iniciaEn: new Date(`2026-12-08T${hora}:00.000Z`),
      });
    const [creada, cancelada, recordada] = [
      await cita('15:00'),
      await cita('16:00'),
      await cita('17:00'),
    ];
    await enviarAvisoAUsuario(IDS_PRUEBA.cliente, {
      titulo: 'Cita confirmada',
      cuerpo: 'Corte clasico en Barberia Centro',
      datos: { tipo: 'CITA_CREADA', citaId: creada.id },
    });
    await enviarAvisoAUsuario(IDS_PRUEBA.cliente, {
      titulo: 'Cita cancelada',
      cuerpo: 'Cita cancelada: Corte clasico',
      datos: { tipo: 'CITA_CANCELADA', citaId: cancelada.id },
    });
    await enviarAvisoAUsuario(IDS_PRUEBA.cliente, {
      titulo: 'Tu cita es mañana',
      cuerpo: 'Corte clasico en Barberia Centro',
      datos: { tipo: 'RECORDATORIO_CITA', citaId: recordada.id },
    });
    await enviarAvisoAUsuario(IDS_PRUEBA.cliente, {
      titulo: 'Se liberó un horario',
      cuerpo: 'Hay espacio para Corte clasico',
      datos: {
        tipo: 'HORARIO_LIBERADO',
        barberiaId: IDS_PRUEBA.barberia,
        servicioId: IDS_PRUEBA.servicioCorte,
        fecha: '2026-12-08',
      },
    });

    const filas = await baseDatos.notificacion.findMany({
      where: { usuarioId: IDS_PRUEBA.cliente },
      select: { tipo: true },
    });
    expect(filas.map((f) => f.tipo).sort()).toEqual([
      'CITA_CANCELADA',
      'CITA_CREADA',
      'HORARIO_LIBERADO',
      'RECORDATORIO_CITA',
    ]);
  });

  it('RN-NOT-A: un fallo al guardar en la bandeja no frena ni revierte la cita y tampoco bloquea el push', async () => {
    await crearDispositivoPushDePrueba({
      usuarioId: IDS_PRUEBA.cliente,
      token: 'ExponentPushToken[cliente-ok]',
    });
    vi.spyOn(baseDatos.notificacion, 'create').mockRejectedValue(new Error('fallo simulado BD'));

    const creacion = await request(app).post('/api/v1/citas').set(auth(IDS_PRUEBA.cliente)).send({
      barberiaId: IDS_PRUEBA.barberia,
      servicioId: IDS_PRUEBA.servicioCorte,
      barberoId: IDS_PRUEBA.perfilBarbero,
      iniciaEn: HORA_CITA,
      claveIdempotencia: randomUUID(),
    });

    expect(creacion.status).toBe(201);
    for (let i = 0; i < 30 && envio.enviados.length === 0; i += 1) {
      await new Promise((resolver) => setTimeout(resolver, 25));
    }
    expect(envio.enviados).toHaveLength(1);
    expect(envio.enviados[0]?.tokens).toEqual(['ExponentPushToken[cliente-ok]']);
  });
});

describe('T8.9 (E4B.D, D-54): paginacion por cursor, lectura y aislamiento', () => {
  async function insertarNotificacion(datos: {
    usuarioId?: string;
    id?: string;
    titulo: string;
    creadoEn: Date;
    leidaEn?: Date | null;
  }) {
    return baseDatos.notificacion.create({
      data: {
        ...(datos.id ? { id: datos.id } : {}),
        usuarioId: datos.usuarioId ?? IDS_PRUEBA.cliente,
        tipo: 'CITA_CREADA',
        titulo: datos.titulo,
        cuerpo: `Cuerpo de ${datos.titulo}`,
        datos: { tipo: 'CITA_CREADA', citaId: randomUUID() },
        creadoEn: datos.creadoEn,
        leidaEn: datos.leidaEn ?? null,
      },
    });
  }

  it('pagina por cursor (creadoEn DESC, id DESC) sin duplicados aunque lleguen avisos durante el scroll y devuelve noLeidas solo en la primera pagina', async () => {
    const mismaFecha = new Date('2026-12-04T12:00:00.000Z');
    const n1 = await insertarNotificacion({
      id: '00000000-0000-4000-8000-000000000001',
      titulo: 'N1 mas vieja',
      creadoEn: new Date('2026-12-04T10:00:00.000Z'),
    });
    const n2 = await insertarNotificacion({
      id: '00000000-0000-4000-8000-000000000002',
      titulo: 'N2 empate menor',
      creadoEn: mismaFecha,
    });
    const n3 = await insertarNotificacion({
      id: '00000000-0000-4000-8000-000000000003',
      titulo: 'N3 empate mayor',
      creadoEn: mismaFecha,
    });
    const n4 = await insertarNotificacion({
      id: '00000000-0000-4000-8000-000000000004',
      titulo: 'N4 reciente',
      creadoEn: new Date('2026-12-04T14:00:00.000Z'),
    });

    // Primera pagina: limite 2 → N4 y N3 (desempate por id DESC), incluye noLeidas = 4.
    const pagina1 = await request(app)
      .get('/api/v1/notificaciones?limite=2')
      .set(auth(IDS_PRUEBA.cliente));
    expect(pagina1.status).toBe(200);
    expect(pagina1.body.datos.map((d: { id: string }) => d.id)).toEqual([n4.id, n3.id]);
    expect(pagina1.body.meta.noLeidas).toBe(4);
    expect(typeof pagina1.body.meta.siguienteCursor).toBe('string');

    // Llega una nueva notificacion mas reciente durante el scroll: no debe provocar duplicados.
    await insertarNotificacion({
      titulo: 'N5 recien llegada',
      creadoEn: new Date('2026-12-04T14:30:00.000Z'),
    });

    // Segunda pagina usando antesDe: devuelve N2 y N1 sin repetir N3, y SIN noLeidas en meta.
    const pagina2 = await request(app)
      .get(
        `/api/v1/notificaciones?limite=2&antesDe=${encodeURIComponent(pagina1.body.meta.siguienteCursor as string)}`,
      )
      .set(auth(IDS_PRUEBA.cliente));
    expect(pagina2.status).toBe(200);
    expect(pagina2.body.datos.map((d: { id: string }) => d.id)).toEqual([n2.id, n1.id]);
    expect(pagina2.body.meta).toEqual({ limite: 2, siguienteCursor: null });
    expect('noLeidas' in pagina2.body.meta).toBe(false);
  });

  it('valida parametros de GET /notificaciones (limite > 50, cursor invalido, campo extra y sin sesion)', async () => {
    expect((await request(app).get('/api/v1/notificaciones')).status).toBe(401);

    const limiteAlto = await request(app)
      .get('/api/v1/notificaciones?limite=51')
      .set(auth(IDS_PRUEBA.cliente));
    expect(limiteAlto.status).toBe(422);
    expect(limiteAlto.body.error.codigo).toBe('DATOS_INVALIDOS');

    const extra = await request(app)
      .get('/api/v1/notificaciones?pagina=1')
      .set(auth(IDS_PRUEBA.cliente));
    expect(extra.status).toBe(422);

    const cursorMalo = await request(app)
      .get('/api/v1/notificaciones?antesDe=no-es-cursor')
      .set(auth(IDS_PRUEBA.cliente));
    expect(cursorMalo.status).toBe(422);
  });

  it('PATCH /notificaciones/:id/leida es idempotente, aisla por usuario (404) y PATCH /notificaciones/leidas marca todas las propias', async () => {
    const otro = await crearUsuarioDePrueba({ correo: 'otro.bandeja@barberly.test' });
    const a1 = await insertarNotificacion({
      titulo: 'A1',
      creadoEn: new Date('2026-12-04T11:00:00.000Z'),
    });
    const a2 = await insertarNotificacion({
      titulo: 'A2',
      creadoEn: new Date('2026-12-04T12:00:00.000Z'),
    });
    const a3 = await insertarNotificacion({
      titulo: 'A3',
      creadoEn: new Date('2026-12-04T13:00:00.000Z'),
    });
    const b1 = await insertarNotificacion({
      usuarioId: otro.id,
      titulo: 'B1 ajena',
      creadoEn: new Date('2026-12-04T14:00:00.000Z'),
    });

    // Marca a1 como leida
    const leida1 = await request(app)
      .patch(`/api/v1/notificaciones/${a1.id}/leida`)
      .set(auth(IDS_PRUEBA.cliente));
    expect(leida1.status).toBe(200);
    expect(esquemaRespuestaNotificacion.safeParse(leida1.body).success).toBe(true);
    expect(leida1.body.datos.leidaEn).toBe(AHORA.toISOString());

    // Repetir mas tarde conserva el primer leidaEn (idempotente)
    fijarAhora(new Date('2026-12-04T16:00:00.000Z'));
    const leida1OtraVez = await request(app)
      .patch(`/api/v1/notificaciones/${a1.id}/leida`)
      .set(auth(IDS_PRUEBA.cliente));
    expect(leida1OtraVez.status).toBe(200);
    expect(leida1OtraVez.body.datos.leidaEn).toBe(AHORA.toISOString());

    // Contador baja de 3 a 2
    const perfil = await request(app).get('/api/v1/usuarios/yo').set(auth(IDS_PRUEBA.cliente));
    expect(perfil.body.datos.notificacionesNoLeidas).toBe(2);

    // Ajena o inexistente → 404; no UUID → 422
    const ajena = await request(app)
      .patch(`/api/v1/notificaciones/${b1.id}/leida`)
      .set(auth(IDS_PRUEBA.cliente));
    expect(ajena.status).toBe(404);
    expect(ajena.body.error.codigo).toBe('NO_ENCONTRADO');

    const invalido = await request(app)
      .patch('/api/v1/notificaciones/no-uuid/leida')
      .set(auth(IDS_PRUEBA.cliente));
    expect(invalido.status).toBe(422);

    // Marcar todas las propias como leidas → 204; a1 conserva su fecha, a2 y a3 se marcan, b1 intacta
    const todas = await request(app)
      .patch('/api/v1/notificaciones/leidas')
      .set(auth(IDS_PRUEBA.cliente));
    expect(todas.status).toBe(204);

    const perfilDespues = await request(app)
      .get('/api/v1/usuarios/yo')
      .set(auth(IDS_PRUEBA.cliente));
    expect(perfilDespues.body.datos.notificacionesNoLeidas).toBe(0);

    const filaA1 = await baseDatos.notificacion.findUnique({ where: { id: a1.id } });
    const filaA2 = await baseDatos.notificacion.findUnique({ where: { id: a2.id } });
    const filaA3 = await baseDatos.notificacion.findUnique({ where: { id: a3.id } });
    const filaB1 = await baseDatos.notificacion.findUnique({ where: { id: b1.id } });
    expect(filaA1?.leidaEn?.toISOString()).toBe(AHORA.toISOString());
    expect(filaA2?.leidaEn?.toISOString()).toBe('2026-12-04T16:00:00.000Z');
    expect(filaA3?.leidaEn?.toISOString()).toBe('2026-12-04T16:00:00.000Z');
    expect(filaB1?.leidaEn).toBeNull();
  });

  it('existen el indice compuesto de cursor y el indice parcial de no leidas en PostgreSQL', async () => {
    const indices = await baseDatos.$queryRaw<{ indexname: string; indexdef: string }[]>`
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE tablename = 'notificaciones'
    `;
    const parcial = indices.find((idx) => idx.indexname === 'idx_notificaciones_usuario_no_leidas');
    const cursor = indices.find((idx) => idx.indexname === 'idx_notificaciones_usuario_creado_id');
    expect(parcial?.indexdef).toContain('WHERE ("leidaEn" IS NULL)');
    expect(cursor?.indexdef).toContain('"creadoEn" DESC');
  });
});
