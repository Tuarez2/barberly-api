// E4D.BK (D-144, T10.317): la aceptación de la política con la fecha límite de devolución vigente.
// Archivo aparte: pagos.prueba.ts ya roza el límite global de peticiones por minuto.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import type { Cita } from '../../compartido/contrato';
import { reiniciarLimites } from '../../compartido/limites';
import { firmarAviso, PasarelaSimulada } from '../../compartido/pasarelas';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearHorarioDePrueba,
  escenarioBase,
  IDS_PRUEBA as ids,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const original = { ...configuracion };
const barberiaId = ids.barberia;
const ruta = '/api/v1/barberias/' + barberiaId;
const citas = '/api/v1/citas';
const cabecera = (id: string) => cabeceraDePrueba(tokenDePrueba(id));
const momento = new Date('2026-12-01T15:00:00Z');
const despues = new Date('2026-12-01T15:01:00Z');

beforeEach(async () => {
  reiniciarLimites();
  await limpiarBase();
  await escenarioBase();
  await crearHorarioDePrueba({ barberiaId, perfilBarberoId: ids.perfilBarbero });
  fijarAhora(momento);
  configuracion.PASARELA_PAGOS = 'simulada';
  configuracion.PAGOS_CLAVE_CIFRADO = Buffer.alloc(32, 9).toString('base64');
});
afterEach(() => {
  Object.assign(configuracion, original);
  configuracion.PAGOS_CLAVE_CIFRADO = original.PAGOS_CLAVE_CIFRADO;
  vi.restoreAllMocks();
  restaurarAhora();
});
afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

async function reservar(): Promise<Cita> {
  const propietario = cabecera(ids.propietario);
  await request(app)
    .put(ruta + '/cuenta-pagos')
    .set(propietario)
    .send({ proveedor: 'simulada' })
    .expect(200);
  await request(app)
    .patch(ruta + '/reglas')
    .set(propietario)
    .send({
      anticipoActivo: true,
      tipoAnticipo: 'FIJO',
      montoAnticipo: '6.00',
      minutosPagoAnticipo: 15,
      alcanceAnticipo: 'TODOS',
    })
    .expect(200);
  const respuesta = await request(app)
    .post(citas)
    .set(cabecera(ids.cliente))
    .send({
      barberiaId,
      servicioId: ids.servicioCorte,
      barberoId: ids.perfilBarbero,
      iniciaEn: '2026-12-02T15:00:00.000Z',
      claveIdempotencia: randomUUID(),
    })
    .expect(201);
  return respuesta.body.datos;
}
async function abrir(id: string): Promise<string> {
  const respuesta = await request(app)
    .post(`${citas}/${id}/anticipo`)
    .set(cabecera(ids.cliente))
    .send({ acepto: true })
    .expect(201);
  return respuesta.body.datos.url;
}
const reprogramar = (id: string) =>
  request(app)
    .patch(`${citas}/${id}/reprogramar`)
    .set(cabecera(ids.cliente))
    .send({ iniciaEn: '2026-12-02T16:00:00.000Z' })
    .expect(200);
const pago = () =>
  baseDatos.pago.findFirstOrThrow({
    where: { barberiaId, tipo: 'ANTICIPO' },
    include: { cita: true },
  });
async function aprobar() {
  const { referenciaPasarela } = await pago();
  const cuerpo = JSON.stringify({ referencia: referenciaPasarela, aprobado: true });
  await request(app)
    .post('/api/v1/pagos/webhook')
    .type('json')
    .set('X-Firma', firmarAviso(Buffer.from(cuerpo)))
    .send(cuerpo)
    .expect(200);
}
const aceptaciones = () =>
  baseDatos.registroAuditoria.findMany({
    where: { barberiaId, accion: 'POLITICA_ANTICIPO_ACEPTADA' },
    orderBy: { creadoEn: 'asc' },
    select: { actorId: true, despues: true },
  });
const aceptacion = (instante: Date, devolucionHastaEn: string) => ({
  actorId: ids.cliente,
  despues: {
    aceptadoEn: instante.toISOString(),
    politica: expect.objectContaining({ devolucionHastaEn }),
  },
});

describe('D-144, T10.317: la aceptación vigente de la política', () => {
  it('reabrir sin cambios no registra nada', async () => {
    const cita = await reservar();
    const url = await abrir(cita.id);
    fijarAhora(despues);

    expect(await abrir(cita.id)).toBe(url);

    expect(await aceptaciones()).toHaveLength(1);
    expect((await pago()).cita.anticipoAceptadoEn).toEqual(momento);
  });

  it('reabrir tras reprogramar registra la nueva, una sola vez y sin otro cobro', async () => {
    const preparar = vi.spyOn(PasarelaSimulada.prototype, 'preparar');
    const cita = await reservar();
    const url = await abrir(cita.id);
    fijarAhora(despues);
    await reprogramar(cita.id);
    // Reprogramar no borra la aceptación: un pago en curso se rechazaría.
    expect((await pago()).cita.anticipoAceptadoEn).toEqual(momento);

    expect(await abrir(cita.id)).toBe(url);
    expect(await abrir(cita.id)).toBe(url);

    expect(await aceptaciones()).toEqual([
      aceptacion(momento, '2026-12-02T13:00:00.000Z'),
      aceptacion(despues, '2026-12-02T14:00:00.000Z'),
    ]);
    expect((await pago()).cita.anticipoAceptadoEn).toEqual(despues);
    expect(preparar).toHaveBeenCalledTimes(1);
  });

  it('pagar con la página abierta mientras se reprograma confirma la cita', async () => {
    const cita = await reservar();
    await abrir(cita.id);
    await reprogramar(cita.id);

    await aprobar();

    expect(await pago()).toMatchObject({ estado: 'APROBADO', cita: { estado: 'CONFIRMADA' } });
    // Límite conocido: sin volver a tocar «Pagar», queda la aceptación anterior.
    expect(await aceptaciones()).toHaveLength(1);
  });

  it('la devolución muestra la aceptación más reciente de las dos', async () => {
    const cita = await reservar();
    await abrir(cita.id);
    fijarAhora(despues);
    await reprogramar(cita.id);
    await abrir(cita.id);
    await aprobar();
    await request(app)
      .patch(`${citas}/${cita.id}/cancelar`)
      .set(cabecera(ids.cliente))
      .send({})
      .expect(200);

    const respuesta = await request(app)
      .get(`${citas}/${cita.id}/devolucion`)
      .set(cabecera(ids.cliente))
      .expect(200);

    expect(respuesta.body.datos).toMatchObject({
      aceptadaEn: despues.toISOString(),
      politica: { devolucionHastaEn: '2026-12-02T14:00:00.000Z' },
    });
  });
});
