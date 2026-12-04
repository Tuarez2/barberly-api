// Pruebas de lista de espera (T4.10, NOT-04, D-52):
// POST /api/v1/barberias/:id/lista-espera, GET /api/v1/lista-espera/mias y DELETE /api/v1/lista-espera/:id.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import { Prisma } from '../../generado/prisma/client';
import {
  crearBloqueoDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const ANDRES = IDS_PRUEBA.perfilBarberoOtra;
const CORTE = IDS_PRUEBA.servicioCorte;
const BARBA = IDS_PRUEBA.servicioBarba;
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const ANA = idPrueba(107);

const GUAYAQUIL = '-05:00';
// Martes 1 de diciembre de 2026, 10:00 en Guayaquil.
const AHORA = new Date(`2026-12-01T10:00:00${GUAYAQUIL}`);
const FECHA_LLENA = '2026-12-04';
const FECHA_LIBRE = '2026-12-05';

let numeroPrueba = 0;
let ip = '10.8.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

function llenarDia(barberiaId: string, perfilBarberoId: string | null, fecha: string) {
  return crearBloqueoDePrueba({
    barberiaId,
    perfilBarberoId,
    iniciaEn: new Date(`${fecha}T09:00:00${GUAYAQUIL}`),
    terminaEn: new Date(`${fecha}T19:00:00${GUAYAQUIL}`),
    motivo: 'Dia completo ocupado',
  });
}

function crear(barberiaId: string, cuerpo: Record<string, unknown>, usuarioId: string = CLIENTE) {
  return request(app)
    .post(`/api/v1/barberias/${barberiaId}/lista-espera`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo);
}

function listar(usuarioId: string = CLIENTE) {
  return request(app)
    .get('/api/v1/lista-espera/mias')
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}

function eliminar(id: string, usuarioId: string = CLIENTE) {
  return request(app)
    .delete(`/api/v1/lista-espera/${id}`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.8.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  await crearHorarioDePrueba({ barberiaId: CENTRO, perfilBarberoId: CARLOS });
  await crearHorarioDePrueba({ barberiaId: NORTE, perfilBarberoId: ANDRES });
  // FECHA_LLENA sin horarios en Centro y Norte.
  await llenarDia(CENTRO, CARLOS, FECHA_LLENA);
  await llenarDia(NORTE, ANDRES, FECHA_LLENA);
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
});

describe('NOT-04, D-52: POST /barberias/:id/lista-espera', () => {
  it('NOT-04: crea inscripcion con barbero y sin barbero (cualquiera), y repetir responde 200 idempotente', async () => {
    const r1 = await crear(CENTRO, { servicioId: CORTE, barberoId: CARLOS, fecha: FECHA_LLENA });
    expect(r1.status, JSON.stringify(r1.body)).toBe(201);
    expect(r1.body.datos).toMatchObject({
      fecha: FECHA_LLENA,
      barberia: { id: CENTRO, nombre: 'Barberia Centro' },
      servicio: { id: CORTE, nombre: 'Corte clasico' },
      barbero: { id: CARLOS, nombreVisible: 'Carlos' },
    });

    // Repetir con el mismo barbero → 200 con la misma inscripcion.
    const r1Repetida = await crear(CENTRO, {
      servicioId: CORTE,
      barberoId: CARLOS,
      fecha: FECHA_LLENA,
    });
    expect(r1Repetida.status).toBe(200);
    expect(r1Repetida.body.datos.id).toBe(r1.body.datos.id);

    // Sin barberoId = Cualquiera disponible → 201 con barbero: null.
    const r2 = await crear(CENTRO, { servicioId: CORTE, fecha: FECHA_LLENA });
    expect(r2.status, JSON.stringify(r2.body)).toBe(201);
    expect(r2.body.datos.barbero).toBeNull();
    expect(r2.body.datos.id).not.toBe(r1.body.datos.id);

    // Repetir sin barberoId → 200 con la misma inscripcion.
    const r2Repetida = await crear(CENTRO, { servicioId: CORTE, fecha: FECHA_LLENA });
    expect(r2Repetida.status).toBe(200);
    expect(r2Repetida.body.datos.id).toBe(r2.body.datos.id);

    expect(await baseDatos.listaEspera.count({ where: { clienteId: CLIENTE } })).toBe(2);
  });

  it('D-52 (NULLS NOT DISTINCT en BD): crear dos veces con perfilBarberoId nulo en Prisma lanza P2002', async () => {
    await baseDatos.listaEspera.create({
      data: {
        barberiaId: CENTRO,
        clienteId: CLIENTE,
        servicioId: CORTE,
        perfilBarberoId: null,
        fecha: FECHA_LLENA,
      },
    });

    let errorCapturado: unknown;
    try {
      await baseDatos.listaEspera.create({
        data: {
          barberiaId: CENTRO,
          clienteId: CLIENTE,
          servicioId: CORTE,
          perfilBarberoId: null,
          fecha: FECHA_LLENA,
        },
      });
    } catch (error) {
      errorCapturado = error;
    }

    expect(errorCapturado).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect((errorCapturado as Prisma.PrismaClientKnownRequestError).code).toBe('P2002');
  });

  it('NOT-04 (concurrencia): dos POST identicos en paralelo dejan una sola fila (201 y 200)', async () => {
    const [a, b] = await Promise.all([
      crear(CENTRO, { servicioId: CORTE, fecha: FECHA_LLENA }),
      crear(CENTRO, { servicioId: CORTE, fecha: FECHA_LLENA }),
    ]);

    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.datos.id).toBe(b.body.datos.id);
    expect(await baseDatos.listaEspera.count({ where: { clienteId: CLIENTE } })).toBe(1);
  });

  it('NOT-04 (HAY_HORARIOS_DISPONIBLES): si el dia tiene horarios libres responde 409 y no crea fila', async () => {
    const respuesta = await crear(CENTRO, {
      servicioId: CORTE,
      barberoId: CARLOS,
      fecha: FECHA_LIBRE,
    });

    expect(respuesta.status).toBe(409);
    expect(respuesta.body.error.codigo).toBe('HAY_HORARIOS_DISPONIBLES');
    expect(await baseDatos.listaEspera.count()).toBe(0);
  });

  it('NOT-04 (LIMITE_LISTA_ESPERA y orden): limite 5 vigentes; repetir una existente con 5 da 200, una 6.a da 409 antes de HAY_HORARIOS_DISPONIBLES', async () => {
    const fechas = ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'];
    const ids: string[] = [];
    for (const fecha of fechas) {
      await llenarDia(CENTRO, CARLOS, fecha);
      const r = await crear(CENTRO, { servicioId: CORTE, barberoId: CARLOS, fecha });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      ids.push(r.body.datos.id as string);
    }

    // Repetir una de las 5 existentes responde 200 (no 409).
    const repetida = await crear(CENTRO, {
      servicioId: CORTE,
      barberoId: CARLOS,
      fecha: fechas[0],
    });
    expect(repetida.status).toBe(200);
    expect(repetida.body.datos.id).toBe(ids[0]);

    // Una 6.a nueva en un dia CON horarios libres igual responde LIMITE_LISTA_ESPERA (orden de D-52).
    const sexta = await crear(CENTRO, {
      servicioId: CORTE,
      barberoId: CARLOS,
      fecha: FECHA_LIBRE,
    });
    expect(sexta.status).toBe(409);
    expect(sexta.body.error.codigo).toBe('LIMITE_LISTA_ESPERA');

    // Una inscripcion caducada (fecha < hoyLocal) NO cuenta para el limite: al avanzar el reloj
    // para que venza 2026-12-06, ya puede crear una nueva.
    fijarAhora(new Date(`2026-12-07T10:00:00${GUAYAQUIL}`));
    await llenarDia(CENTRO, CARLOS, '2026-12-11');
    const nueva = await crear(CENTRO, {
      servicioId: CORTE,
      barberoId: CARLOS,
      fecha: '2026-12-11',
    });
    expect(nueva.status, JSON.stringify(nueva.body)).toBe(201);
  });

  it('NOT-04 (validaciones y aislamiento): errores 401, 404, 409 y 422 en orden', async () => {
    // Sin token → 401.
    const sinToken = await request(app)
      .post(`/api/v1/barberias/${CENTRO}/lista-espera`)
      .set('X-Forwarded-For', ip)
      .send({ servicioId: CORTE, fecha: FECHA_LLENA });
    expect(sinToken.status).toBe(401);

    // Campo extra o fecha inexistente → 422 DATOS_INVALIDOS.
    const extra = await crear(CENTRO, { servicioId: CORTE, fecha: FECHA_LLENA, otro: 1 });
    expect(extra.status).toBe(422);
    expect(extra.body.error.codigo).toBe('DATOS_INVALIDOS');

    const fechaInvalida = await crear(CENTRO, { servicioId: CORTE, fecha: '2026-02-30' });
    expect(fechaInvalida.status).toBe(422);
    expect(fechaInvalida.body.error.codigo).toBe('DATOS_INVALIDOS');

    // Barberia ajena / no UUID / servicio ajeno / barbero ajeno → 404 NO_ENCONTRADO.
    expect((await crear('no-uuid', { servicioId: CORTE, fecha: FECHA_LLENA })).status).toBe(404);
    expect(
      (await crear(CENTRO, { servicioId: CORTE_NORTE, fecha: FECHA_LLENA })).body.error.codigo,
    ).toBe('NO_ENCONTRADO');
    expect(
      (await crear(CENTRO, { servicioId: CORTE, barberoId: ANDRES, fecha: FECHA_LLENA })).body.error
        .codigo,
    ).toBe('NO_ENCONTRADO');

    // Fecha pasada → 422 HORARIO_PASADO; demasiado lejana → 422 FECHA_DEMASIADO_LEJANA.
    const pasada = await crear(CENTRO, { servicioId: CORTE, fecha: '2026-11-30' });
    expect(pasada.status).toBe(422);
    expect(pasada.body.error.codigo).toBe('HORARIO_PASADO');

    const lejana = await crear(CENTRO, { servicioId: CORTE, fecha: '2027-01-15' });
    expect(lejana.status).toBe(422);
    expect(lejana.body.error.codigo).toBe('FECHA_DEMASIADO_LEJANA');

    // Dia sin horario de atencion del barbero → 422 FUERA_DE_HORARIO.
    // 2026-12-06 es domingo (diaSemana 0).
    await baseDatos.horarioAtencion.deleteMany({
      where: { barberiaId: CENTRO, perfilBarberoId: CARLOS, diaSemana: 0 },
    });
    const sinHorario = await crear(CENTRO, {
      servicioId: CORTE,
      barberoId: CARLOS,
      fecha: '2026-12-06',
    });
    expect(sinHorario.status).toBe(422);
    expect(sinHorario.body.error.codigo).toBe('FUERA_DE_HORARIO');

    // Barbero que no ofrece el servicio → 422 SERVICIO_NO_OFRECIDO.
    await baseDatos.servicioBarbero.deleteMany({
      where: { perfilBarberoId: CARLOS, servicioId: BARBA },
    });
    const noOfrecido = await crear(CENTRO, {
      servicioId: BARBA,
      barberoId: CARLOS,
      fecha: FECHA_LLENA,
    });
    expect(noOfrecido.status).toBe(422);
    expect(noOfrecido.body.error.codigo).toBe('SERVICIO_NO_OFRECIDO');

    // Servicio inactivo → 409 RECURSO_INACTIVO.
    await baseDatos.servicio.update({ where: { id: BARBA }, data: { activo: false } });
    const inactivo = await crear(CENTRO, { servicioId: BARBA, fecha: FECHA_LLENA });
    expect(inactivo.status).toBe(409);
    expect(inactivo.body.error.codigo).toBe('RECURSO_INACTIVO');

    // Barberia no publicada → 404 NO_ENCONTRADO.
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { publicada: false } });
    const noPublicada = await crear(NORTE, { servicioId: CORTE_NORTE, fecha: FECHA_LLENA });
    expect(noPublicada.status).toBe(404);
    expect(noPublicada.body.error.codigo).toBe('NO_ENCONTRADO');
  });
});

describe('NOT-04, D-52: GET /lista-espera/mias y DELETE /lista-espera/:id', () => {
  it('lista solo las vigentes propias ordenadas por fecha ascendente y nunca las ajenas ni caducadas', async () => {
    // Una caducada (ayer) insertada directo en BD.
    await baseDatos.listaEspera.create({
      data: {
        barberiaId: CENTRO,
        clienteId: CLIENTE,
        servicioId: CORTE,
        perfilBarberoId: CARLOS,
        fecha: '2026-11-30',
      },
    });
    await llenarDia(CENTRO, CARLOS, '2026-12-08');
    const rTarde = await crear(CENTRO, {
      servicioId: CORTE,
      barberoId: CARLOS,
      fecha: '2026-12-08',
    });
    const rPronto = await crear(CENTRO, {
      servicioId: CORTE,
      barberoId: CARLOS,
      fecha: FECHA_LLENA,
    });
    // Inscripcion de Ana (ajena).
    await crear(NORTE, { servicioId: CORTE_NORTE, fecha: FECHA_LLENA }, ANA);

    const respuesta = await listar(CLIENTE);
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.map((i: { id: string }) => i.id)).toEqual([
      rPronto.body.datos.id,
      rTarde.body.datos.id,
    ]);
  });

  it('DELETE borra una inscripcion propia (204) y rechaza ajena, inexistente o no UUID con 404', async () => {
    const propia = await crear(CENTRO, {
      servicioId: CORTE,
      barberoId: CARLOS,
      fecha: FECHA_LLENA,
    });
    const ajena = await crear(NORTE, { servicioId: CORTE_NORTE, fecha: FECHA_LLENA }, ANA);

    expect((await eliminar(ajena.body.datos.id, CLIENTE)).status).toBe(404);
    expect((await eliminar(idPrueba(999_999), CLIENTE)).status).toBe(404);
    expect((await eliminar('no-uuid', CLIENTE)).status).toBe(404);
    // La de Ana sigue intacta.
    expect(await baseDatos.listaEspera.findUnique({ where: { id: ajena.body.datos.id } })).not.toBe(
      null,
    );

    const borrada = await eliminar(propia.body.datos.id, CLIENTE);
    expect(borrada.status).toBe(204);
    expect(
      await baseDatos.listaEspera.findUnique({ where: { id: propia.body.datos.id } }),
    ).toBeNull();
  });
});
