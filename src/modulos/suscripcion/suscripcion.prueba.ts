import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import { agregarDias } from '../../compartido/suscripcion';
import {
  crearBarberoDePrueba,
  crearCitaDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA as ids,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import { ejecutarAdministracionSuscripcion } from './administracion-local';
import { revisarSuscripciones } from './servicio';

const inicio = new Date('2026-12-15T15:00:00.000Z');
const base = `/api/v1/barberias/${ids.barberia}`;
const suscripcion = base + '/suscripcion';
const tabla = { where: { barberiaId: ids.barberia } };
const sesion = (id = ids.propietario) => cabeceraDePrueba(tokenDePrueba(id));
const pasarelaOriginal = configuracion.PASARELA_PAGOS;

beforeEach(async () => {
  fijarAhora(inicio);
  await limpiarBase();
  await escenarioBase();
  await crearHorarioDePrueba({ barberiaId: ids.barberia, perfilBarberoId: ids.perfilBarbero });
});
afterEach(() => {
  restaurarAhora();
  configuracion.PASARELA_PAGOS = pasarelaOriginal;
});

const consultar = () => request(app).get(suscripcion).set(sesion()).expect(200);
const cli = (args: string[]) =>
  ejecutarAdministracionSuscripcion([
    ...args,
    '--barberia',
    ids.barberia,
    '--operador',
    'operador-pruebas',
    '--motivo',
    'Defensa',
  ]);
const pago = () =>
  request(app)
    .post(suscripcion + '/pago')
    .set(sesion());
const avisos = () =>
  baseDatos.notificacion.findMany({
    where: { barberiaId: ids.barberia, usuarioId: ids.propietario, tipo: 'SUSCRIPCION' },
    orderBy: { creadoEn: 'asc' },
  });

describe('D-94, ciclo de la prueba', () => {
  it('avisa a 7, 3 y 1 día una sola vez por hito y cambia de estado en el instante exacto', async () => {
    expect((await consultar()).body.datos).toMatchObject({ plan: 'PRO', estado: 'PRUEBA' });
    const prueba = await baseDatos.suscripcion.findUniqueOrThrow(tabla);
    for (const dias of [7, 3, 1]) {
      const instante = agregarDias(prueba.pruebaVenceEn, -dias);
      fijarAhora(instante);
      await Promise.all([revisarSuscripciones(instante), revisarSuscripciones(instante)]);
    }
    expect((await avisos()).map(({ titulo }) => titulo)).toEqual([
      'Tu prueba termina en 7 días',
      'Tu prueba termina en 3 días',
      'Tu prueba termina en 1 día',
    ]);
    fijarAhora(new Date(prueba.pruebaVenceEn.getTime() - 1));
    expect((await consultar()).body.datos.estado).toBe('PRUEBA');
    fijarAhora(prueba.pruebaVenceEn);
    expect((await consultar()).body.datos).toMatchObject({ estado: 'GRACIA', plan: 'PRO' });
    await revisarSuscripciones(prueba.pruebaVenceEn);
    fijarAhora(new Date(prueba.graciaVenceEn.getTime() - 1));
    expect((await consultar()).body.datos.estado).toBe('GRACIA');
    fijarAhora(prueba.graciaVenceEn);
    expect((await consultar()).body.datos.estado).toBe('SUSPENDIDA');
    await Promise.all([
      revisarSuscripciones(prueba.graciaVenceEn),
      revisarSuscripciones(prueba.graciaVenceEn),
    ]);
    expect((await avisos()).slice(3).map(({ titulo }) => titulo)).toEqual([
      'Comenzó el período de gracia',
      'Suscripción suspendida',
    ]);
    expect(await baseDatos.suscripcion.findUniqueOrThrow(tabla)).toMatchObject({
      estado: 'SUSPENDIDA',
      suspendidaEn: prueba.graciaVenceEn,
      retenerHastaEn: agregarDias(prueba.graciaVenceEn, 90),
    });
  });
});

describe('D-95, D-96 y D-98', () => {
  it('mantiene las estadísticas básicas y bloquea los endpoints Pro al bajar de plan', async () => {
    for (const path of ['demanda', 'resumen-semanal', 'exportar']) {
      await request(app).get(`${base}/estadisticas/${path}`).set(sesion()).expect(200);
    }
    await baseDatos.barberia.update({
      where: { id: ids.barberia },
      data: {
        alcanceAnticipo: 'CON_AUSENCIAS',
      },
    });
    await cli(['activar', '--plan', 'BASICO', '--confirmar']);
    const capacidades = (await consultar()).body.datos;
    expect(capacidades).toMatchObject({ estado: 'ACTIVA', plan: 'BASICO', funcionalidades: [] });
    expect((await avisos()).at(-1)).toMatchObject({ titulo: 'Revisa el alcance del anticipo' });
    expect(await baseDatos.barberia.findUnique({ where: { id: ids.barberia } })).toMatchObject({
      alcanceAnticipo: 'CON_AUSENCIAS',
    });
    for (const path of [
      'estadisticas/demanda',
      'estadisticas/resumen-semanal',
      'estadisticas/exportar',
      'estadisticas?periodo=semana',
    ]) {
      const respuesta = await request(app).get(`${base}/${path}`).set(sesion()).expect(403);
      expect(respuesta.body.error.codigo).toBe('PLAN_PRO_REQUERIDO');
    }
    const basicas = await request(app)
      .get(base + '/estadisticas')
      .set(sesion())
      .expect(200);
    expect(basicas.body.datos).toEqual({ citas: 0, ingresos: '0.00' });
    const sugerencia = await request(app)
      .post(base + '/sugerir-descripcion')
      .set(sesion())
      .send({})
      .expect(403);
    expect(sugerencia.body.error.codigo).toBe('PLAN_PRO_REQUERIDO');
    const espera = await request(app)
      .post(base + '/lista-espera')
      .set(sesion(ids.cliente))
      .send({ servicioId: ids.servicioCorte, fecha: '2026-12-16' })
      .expect(403);
    expect(espera.body.error.codigo).toBe('PLAN_PRO_REQUERIDO');
    await cli(['cambiar-plan', '--plan', 'PRO', '--confirmar']);
    expect((await consultar()).body.datos.funcionalidades).toContain('LISTA_ESPERA');
    await request(app)
      .get(base + '/estadisticas/demanda')
      .set(sesion())
      .expect(200);
  });

  it('deja citas futuras en su perfil y valida la selección al bajar a Básico', async () => {
    const perfiles = [ids.perfilBarbero];
    for (let numero = 2; numero <= 4; numero += 1) {
      const usuario = await crearUsuarioDePrueba({
        nombre: `Barbero ${numero}`,
        correo: `barbero-${numero}@suscripcion.test`,
      });
      const { perfil } = await crearBarberoDePrueba({
        usuarioId: usuario.id,
        barberiaId: ids.barberia,
        servicioIds: [ids.servicioCorte],
      });
      perfiles.push(perfil.id);
    }
    const propietario = await baseDatos.membresia.findFirstOrThrow({
      where: { barberiaId: ids.barberia, usuarioId: ids.propietario },
    });
    const perfilPropietario = await baseDatos.perfilBarbero.create({
      data: { barberiaId: ids.barberia, membresiaId: propietario.id, nombreVisible: 'Propietario' },
    });
    expect((await consultar()).body.datos.barberos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: perfilPropietario.id, propietario: true }),
      ]),
    );
    const cuarto = perfiles[3]!;
    const cita = await crearCitaDePrueba({
      barberiaId: ids.barberia,
      perfilBarberoId: cuarto,
      servicioId: ids.servicioCorte,
      iniciaEn: new Date('2026-12-16T16:00:00.000Z'),
    });
    await expect(cli(['activar', '--plan', 'BASICO', '--confirmar'])).rejects.toMatchObject({
      codigo: 'DATOS_INVALIDOS',
    });
    await cli([
      'activar',
      '--plan',
      'BASICO',
      '--confirmar',
      ...perfiles.slice(0, 3).flatMap((id) => ['--barbero', id]),
    ]);
    expect(
      (await consultar()).body.datos.barberos.map(({ id }: { id: string }) => id),
    ).not.toContain(cuarto);
    expect(await baseDatos.cita.findUnique({ where: { id: cita.id } })).toMatchObject({
      estado: 'CONFIRMADA',
      perfilBarberoId: cuarto,
    });
    expect(
      await baseDatos.perfilBarbero.findUnique({ where: { id: perfilPropietario.id } }),
    ).toMatchObject({ atiende: false });
    expect(await baseDatos.membresia.findUnique({ where: { id: propietario.id } })).toMatchObject({
      estado: 'ACTIVO',
      rol: 'PROPIETARIO',
    });
    const perfil = await baseDatos.perfilBarbero.findUniqueOrThrow({ where: { id: cuarto } });
    await request(app)
      .patch(`${base}/personal/${perfil.membresiaId}`)
      .set(sesion())
      .send({ estado: 'ACTIVO' })
      .expect(409);
  });

  it('suspensión efectiva sin reservas nuevas, sin motivo público y con acceso a citas y devoluciones', async () => {
    const prueba = await baseDatos.suscripcion.findUniqueOrThrow(tabla);
    const cita = await crearCitaDePrueba({
      barberiaId: ids.barberia,
      perfilBarberoId: ids.perfilBarbero,
      servicioId: ids.servicioCorte,
      iniciaEn: agregarDias(prueba.graciaVenceEn, 1),
    });
    await request(app)
      .put(base + '/favorito')
      .set(sesion(ids.cliente))
      .expect(204);
    fijarAhora(prueba.graciaVenceEn);
    const detalle = await request(app).get(base).set(sesion(ids.cliente)).expect(200);
    expect(detalle.body.datos).toMatchObject({
      visibleParaClientes: false,
      abierta: false,
      fechaRegresoEn: null,
    });
    expect(detalle.body.datos).not.toHaveProperty('suscripcion');
    const favoritas = await request(app)
      .get('/api/v1/barberias')
      .query({ favoritas: true })
      .set(sesion(ids.cliente))
      .expect(200);
    expect(favoritas.body.datos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: ids.barberia,
          visibleParaClientes: false,
        }),
      ]),
    );
    const publica = await request(app)
      .get('/api/v1/barberias')
      .set(sesion(ids.cliente))
      .expect(200);
    expect(publica.body.datos).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: ids.barberia })]),
    );
    const reserva = await request(app)
      .post('/api/v1/citas')
      .set(sesion(ids.cliente))
      .send({
        barberiaId: ids.barberia,
        servicioId: ids.servicioCorte,
        barberoId: ids.perfilBarbero,
        iniciaEn: cita.iniciaEn.toISOString(),
        claveIdempotencia: randomUUID(),
      })
      .expect(409);
    expect(reserva.body.error.codigo).toBe('BARBERIA_PAUSADA');
    await request(app).get(`/api/v1/citas/${cita.id}`).set(sesion()).expect(200);
    await request(app)
      .get(base + '/devoluciones')
      .set(sesion())
      .expect(200);
    await request(app)
      .patch(`/api/v1/citas/${cita.id}/cancelar`)
      .set(sesion())
      .send({ motivo: 'Cierre temporal' })
      .expect(200);
  });

  it('aísla la suscripción por barbería y rol', async () => {
    await request(app).get(suscripcion).set(sesion(ids.propietarioOtra)).expect(404);
    await request(app).get(suscripcion).set(sesion(ids.barbero)).expect(403);
    await request(app)
      .post(suscripcion + '/pago')
      .set(sesion(ids.propietarioOtra))
      .send({ plan: 'PRO' })
      .expect(404);
    await request(app)
      .post(suscripcion + '/pago')
      .set(sesion(ids.barbero))
      .send({ plan: 'PRO' })
      .expect(403);
  });
});

describe('D-97, operación sin cobros reales', () => {
  it('simula un mes y aplica la confirmación concurrente una sola vez', async () => {
    configuracion.PASARELA_PAGOS = 'simulada';
    const respuesta = await pago().send({ plan: 'PRO' }).expect(201);
    const url = new URL(respuesta.body.datos.url);
    const ruta = url.pathname + url.search;
    const vista = await request(app)
      .get(ruta)
      .expect('Content-Type', /html/)
      .expect('Cache-Control', 'no-store')
      .expect('Referrer-Policy', 'no-referrer')
      .expect(200);
    expect(vista.text).toContain('MODO DE PRUEBA');
    expect(vista.text).toContain('<form method="post">');
    expect(vista.text).toContain('<h1>Suscripción Pro</h1>');
    expect(vista.text).toContain('font-family:"Fraunces"');
    await Promise.all([request(app).post(ruta).expect(200), request(app).post(ruta).expect(200)]);
    expect(await baseDatos.suscripcion.findUniqueOrThrow(tabla)).toMatchObject({
      estado: 'ACTIVA',
      periodoVenceEn: new Date('2027-01-15T15:00:00.000Z'),
    });
    expect(
      await baseDatos.registroAuditoria.count({
        where: { barberiaId: ids.barberia, accion: 'SUSCRIPCION_ACTIVADA' },
      }),
    ).toBe(1);
    const renovacion = new URL((await pago().send({ plan: 'PRO' }).expect(201)).body.datos.url);
    await request(app)
      .post(renovacion.pathname + renovacion.search)
      .expect(200);
    const renovada = await baseDatos.suscripcion.findUniqueOrThrow(tabla);
    expect(renovada.periodoVenceEn).toEqual(new Date('2027-02-15T15:00:00.000Z'));
    fijarAhora(renovada.periodoVenceEn!);
    expect((await consultar()).body.datos).toMatchObject({ estado: 'GRACIA', plan: 'PRO' });
    fijarAhora(renovada.graciaVenceEn);
    expect((await consultar()).body.datos.estado).toBe('SUSPENDIDA');
    configuracion.PASARELA_PAGOS = 'desactivada';
    await pago().send({ plan: 'BASICO' }).expect(409);
    await request(app).get(ruta).expect(404);
  });

  it('el comando simula por defecto, exige operador y registra la extensión confirmada', async () => {
    const anterior = await baseDatos.suscripcion.findUniqueOrThrow(tabla);
    const opciones = ['extender', '--hasta', '2027-02-28'];
    await expect(
      ejecutarAdministracionSuscripcion([
        ...opciones,
        '--barberia',
        ids.barberia,
        '--motivo',
        'Defensa',
      ]),
    ).rejects.toThrow();
    expect(await cli(opciones)).toMatchObject({ simulacion: true });
    expect(await baseDatos.suscripcion.findUniqueOrThrow(tabla)).toEqual(anterior);
    expect(await cli([...opciones, '--confirmar'])).toMatchObject({ simulacion: false });
    expect(await baseDatos.suscripcion.findUniqueOrThrow(tabla)).toMatchObject({
      estado: 'PRUEBA',
      pruebaVenceEn: new Date('2027-03-01T05:00:00.000Z'),
    });
    expect(
      await baseDatos.registroAuditoria.findFirst({
        where: { barberiaId: ids.barberia, accion: 'SUSCRIPCION_PRUEBA_EXTENDIDA' },
      }),
    ).toMatchObject({
      despues: expect.objectContaining({ operador: 'operador-pruebas', motivo: 'Defensa' }),
    });
  });
});
