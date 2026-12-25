// E4D.BM (D-146, T10.323): saber antes de confirmar si se pedirá anticipo y cuánto.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { LIMITE_ANTICIPO_PREVISTO_POR_MINUTO, reiniciarLimites } from '../../compartido/limites';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearCitaDePrueba,
  crearHorarioDePrueba,
  escenarioBase,
  IDS_PRUEBA as ids,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const original = { ...configuracion };
const barberiaId = ids.barberia;
const ruta = `/api/v1/barberias/${barberiaId}`;
const cabecera = (id: string) => cabeceraDePrueba(tokenDePrueba(id));
const momento = new Date('2026-12-01T15:00:00Z');
const iniciaEn = '2026-12-02T15:00:00.000Z';

beforeEach(async () => {
  reiniciarLimites();
  await limpiarBase();
  await escenarioBase();
  await crearHorarioDePrueba({ barberiaId, perfilBarberoId: ids.perfilBarbero });
  await baseDatos.servicio.update({ where: { id: ids.servicioCorte }, data: { precio: '15.00' } });
  fijarAhora(momento);
  configuracion.PASARELA_PAGOS = 'simulada';
  configuracion.PAGOS_CLAVE_CIFRADO = Buffer.alloc(32, 9).toString('base64');
});
afterEach(() => {
  Object.assign(configuracion, original);
  configuracion.PAGOS_CLAVE_CIFRADO = original.PAGOS_CLAVE_CIFRADO;
  restaurarAhora();
});
afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

async function activarAnticipo(alcanceAnticipo: 'TODOS' | 'CON_AUSENCIAS' = 'TODOS') {
  const propietario = cabecera(ids.propietario);
  await request(app)
    .put(`${ruta}/cuenta-pagos`)
    .set(propietario)
    .send({ proveedor: 'simulada' })
    .expect(200);
  await request(app)
    .patch(`${ruta}/reglas`)
    .set(propietario)
    .send({
      anticipoActivo: true,
      tipoAnticipo: 'FIJO',
      montoAnticipo: '2.00',
      minutosPagoAnticipo: 15,
      alcanceAnticipo,
    })
    .expect(200);
}

const consultar = (consulta: Record<string, string> = {}, usuarioId: string = ids.cliente) =>
  request(app)
    .get(`${ruta}/anticipo-previsto`)
    .query({ servicioId: ids.servicioCorte, iniciaEn, ...consulta })
    .set(cabecera(usuarioId));

async function ausencias(cuantas: number) {
  for (let posicion = 0; posicion < cuantas; posicion += 1) {
    await crearCitaDePrueba({
      barberiaId,
      servicioId: ids.servicioCorte,
      perfilBarberoId: ids.perfilBarbero,
      iniciaEn: new Date(momento.getTime() - (posicion + 1) * 86_400_000),
      estado: 'AUSENTE',
    });
  }
}

const huella = async () => ({
  citas: await baseDatos.cita.count(),
  pagos: await baseDatos.pago.count(),
  auditoria: await baseDatos.registroAuditoria.count(),
});

describe('D-146: anticipo previsto', () => {
  it('para todos: dice importe, saldo y plazos, y coincide con lo que se cobra al crear', async () => {
    await activarAnticipo();
    const antes = await huella();

    const respuesta = await consultar().expect(200);

    const { minutosMinCancelacion } = await baseDatos.barberia.findUniqueOrThrow({
      where: { id: barberiaId },
      select: { minutosMinCancelacion: true },
    });
    const devolucionHastaEn = new Date(
      Date.parse(iniciaEn) - minutosMinCancelacion * 60_000,
    ).toISOString();
    expect(respuesta.body.datos).toEqual({
      requiereAnticipo: true,
      monto: '2.00',
      saldo: '13.00',
      minutosParaPagar: 15,
      devolucionHastaEn,
    });
    expect(respuesta.headers['cache-control']).toBe('no-store');
    expect(await huella()).toEqual(antes);

    const cita = await request(app)
      .post('/api/v1/citas')
      .set(cabecera(ids.cliente))
      .send({
        barberiaId,
        servicioId: ids.servicioCorte,
        barberoId: ids.perfilBarbero,
        iniciaEn,
        claveIdempotencia: randomUUID(),
      })
      .expect(201);
    expect(cita.body.datos.politicaAnticipo).toMatchObject({ monto: '2.00', devolucionHastaEn });
  });

  it('con la cita encima, los minutos para pagar son los que quedan', async () => {
    await activarAnticipo();
    fijarAhora(new Date(Date.parse(iniciaEn) - 10 * 60_000 - 30_000));

    const respuesta = await consultar().expect(200);

    expect(respuesta.body.datos.minutosParaPagar).toBe(10);
  });

  it('no bloquea la barbería', async () => {
    await activarAnticipo();
    await baseDatos.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${barberiaId}::uuid FOR UPDATE`;
      await consultar().expect(200);
    });
  });

  it.each([
    { cuantas: 0, requiere: false },
    { cuantas: 2, requiere: true },
  ])('solo por ausencias, con $cuantas no dice el motivo', async ({ cuantas, requiere }) => {
    await activarAnticipo('CON_AUSENCIAS');
    await ausencias(cuantas);

    const respuesta = await consultar().expect(200);

    expect(respuesta.body.datos.requiereAnticipo).toBe(requiere);
    expect(Object.keys(respuesta.body.datos).sort()).toEqual(
      requiere
        ? ['devolucionHastaEn', 'minutosParaPagar', 'monto', 'requiereAnticipo', 'saldo']
        : ['requiereAnticipo'],
    );
    expect(JSON.stringify(respuesta.body)).not.toMatch(/ausenc|riesgo/i);
  });

  const crear = () =>
    request(app)
      .post('/api/v1/citas')
      .set(cabecera(ids.cliente))
      .send({
        barberiaId,
        servicioId: ids.servicioCorte,
        barberoId: ids.perfilBarbero,
        iniciaEn,
        claveIdempotencia: randomUUID(),
      })
      .expect(201);

  const ponerTelefono = (telefono: string) =>
    baseDatos.usuario.update({ where: { id: ids.cliente }, data: { telefono } });

  // Citas que el personal registró sin cuenta, solo con el teléfono.
  async function ausenciasPorTelefono(telefono: string) {
    for (let posicion = 1; posicion <= 2; posicion += 1) {
      await crearCitaDePrueba({
        barberiaId,
        servicioId: ids.servicioCorte,
        perfilBarberoId: ids.perfilBarbero,
        clienteId: null,
        nombreCliente: 'Sin cuenta',
        telefonoCliente: telefono,
        iniciaEn: new Date(momento.getTime() - posicion * 86_400_000),
        estado: 'AUSENTE',
      });
    }
  }

  it('las ausencias solo por teléfono no salen en la consulta, pero la reserva sí las cuenta', async () => {
    await activarAnticipo('CON_AUSENCIAS');
    await ponerTelefono('0991234567');
    await ausenciasPorTelefono('0991234567');

    const respuesta = await consultar().expect(200);
    expect(respuesta.body.datos).toEqual({ requiereAnticipo: false });

    const cita = await crear();
    expect(cita.body.datos).toMatchObject({
      estado: 'PENDIENTE',
      politicaAnticipo: { monto: '2.00' },
    });
  });

  it('cambiar el teléfono del perfil no cambia la respuesta de la consulta', async () => {
    await activarAnticipo('CON_AUSENCIAS');
    await ausenciasPorTelefono('0991234567');

    const respuestas = [];
    for (const telefono of ['0987654321', '0991234567']) {
      await ponerTelefono(telefono);
      respuestas.push((await consultar().expect(200)).body.datos);
    }

    expect(respuestas).toEqual([{ requiereAnticipo: false }, { requiereAnticipo: false }]);
  });

  it('con ausencias en la cuenta, la consulta y la reserva coinciden', async () => {
    await activarAnticipo('CON_AUSENCIAS');
    await ausencias(2);

    const respuesta = await consultar().expect(200);
    expect(respuesta.body.datos).toMatchObject({ requiereAnticipo: true, monto: '2.00' });

    const cita = await crear();
    expect(cita.body.datos).toMatchObject({
      estado: 'PENDIENTE',
      politicaAnticipo: { monto: '2.00' },
    });
  });

  it('cada usuario consulta lo suyo: las ausencias de otro no cuentan', async () => {
    await activarAnticipo('CON_AUSENCIAS');
    await ausencias(2);

    const respuesta = await consultar({}, ids.barbero).expect(200);

    expect(respuesta.body.datos).toEqual({ requiereAnticipo: false });
  });

  it('servicio exento o anticipo apagado: no se pide', async () => {
    const apagado = await consultar().expect(200);
    expect(apagado.body.datos).toEqual({ requiereAnticipo: false });

    await activarAnticipo();
    await baseDatos.servicio.update({
      where: { id: ids.servicioCorte },
      data: { sinAnticipo: true },
    });
    const exento = await consultar().expect(200);
    expect(exento.body.datos).toEqual({ requiereAnticipo: false });
  });

  it('sin cuenta de pagos responde lo mismo que al crear', async () => {
    await activarAnticipo();
    await baseDatos.cuentaPagos.updateMany({ where: { barberiaId }, data: { activa: false } });

    const respuesta = await consultar().expect(409);

    expect(respuesta.body.error.codigo).toBe('ANTICIPO_NO_DISPONIBLE');
  });

  it('valida sesión, entrada y pertenencia', async () => {
    await request(app)
      .get(`${ruta}/anticipo-previsto`)
      .query({ servicioId: ids.servicioCorte, iniciaEn })
      .expect(401);
    await consultar({ clienteId: ids.cliente }).expect(422);
    await consultar({ iniciaEn: '2026-12-02T15:07:00.000Z' }).expect(422);
    const ajeno = await consultar({ servicioId: ids.servicioOtra }).expect(404);
    expect(ajeno.body.error.codigo).toBe('NO_ENCONTRADO');

    await baseDatos.servicio.update({ where: { id: ids.servicioCorte }, data: { activo: false } });
    const inactivo = await consultar().expect(409);
    expect(inactivo.body.error.codigo).toBe('RECURSO_INACTIVO');
  });

  it('una barbería sin publicar responde NO_ENCONTRADO', async () => {
    await baseDatos.barberia.update({ where: { id: barberiaId }, data: { publicada: false } });

    const respuesta = await consultar().expect(404);

    expect(respuesta.body.error.codigo).toBe('NO_ENCONTRADO');
  });

  it('tiene límite por minuto y por usuario', async () => {
    for (let intento = 0; intento < LIMITE_ANTICIPO_PREVISTO_POR_MINUTO; intento += 1) {
      await consultar().expect(200);
    }
    const respuesta = await consultar().expect(429);
    expect(respuesta.body.error.codigo).toBe('DEMASIADAS_SOLICITUDES');
    await consultar({}, ids.barbero).expect(200);
  });
});
