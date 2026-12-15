import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import type { Cita } from '../../compartido/contrato';
import { sumarIngresos } from '../../compartido/ingresos';
import { firmarAviso, PasarelaMemoria } from '../../compartido/pasarelas';
import {
  descifrar,
  validarEntornoPagos,
  validarInicioPagos,
} from '../../compartido/pasarelas/cuentas';
import { registro } from '../../compartido/registro';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearHorarioDePrueba,
  escenarioBase,
  IDS_PRUEBA as ids,
  limpiarBase,
} from '../../pruebas/fabricas';
import { capturarRegistro } from '../../pruebas/rastros';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import { vencerAnticipos } from '../../tareas/vencer-anticipos';

const original = { ...configuracion };
const barberiaId = ids.barberia;
const ruta = '/api/v1/barberias/' + barberiaId;
const cuenta = ruta + '/cuenta-pagos';
const citas = '/api/v1/citas';
const avisos = '/api/v1/pagos/webhook';
const cabecera = (id: string) => cabeceraDePrueba(tokenDePrueba(id));
const propietario = () => cabecera(ids.propietario);
const momento = new Date('2026-12-01T15:00:00Z');
const iniciaEn = '2026-12-02T15:00:00.000Z';
const payphone = {
  proveedor: 'payphone',
  token: 'token-ficticio-0123',
  tienda: 'tienda-ficticia',
  pruebas: true,
};
const simulada = { proveedor: 'simulada' };
const clave = Buffer.alloc(32, 9).toString('base64');

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  await crearHorarioDePrueba({ barberiaId, perfilBarberoId: ids.perfilBarbero });
  fijarAhora(momento);
  configuracion.PASARELA_PAGOS = 'simulada';
  configuracion.PAGOS_CLAVE_CIFRADO = clave;
});
afterEach(() => {
  Object.assign(configuracion, original);
  configuracion.PAGOS_CLAVE_CIFRADO = original.PAGOS_CLAVE_CIFRADO;
  vi.unstubAllGlobals();
  restaurarAhora();
});

const conectar = (datos: object = simulada) =>
  request(app).put(cuenta).set(propietario()).send(datos);
async function reservar(minutosPagoAnticipo = 15, inicio = iniciaEn): Promise<Cita> {
  await conectar(configuracion.PASARELA_PAGOS === 'payphone' ? payphone : simulada).expect(200);
  await request(app)
    .patch(ruta + '/reglas')
    .set(propietario())
    .send({
      anticipoActivo: true,
      tipoAnticipo: 'FIJO',
      montoAnticipo: '6.00',
      minutosPagoAnticipo,
    })
    .expect(200);
  const respuesta = await request(app)
    .post(citas)
    .set(cabecera(ids.cliente))
    .send({
      barberiaId,
      servicioId: ids.servicioCorte,
      barberoId: ids.perfilBarbero,
      iniciaEn: inicio,
      claveIdempotencia: randomUUID(),
    })
    .expect(201);
  return respuesta.body.datos;
}
const aceptar = (id: string, usuario: string = ids.cliente) =>
  request(app)
    .post(citas + '/' + id + '/anticipo')
    .set(cabecera(usuario))
    .send({ acepto: true });
async function abrir(id: string) {
  const resultado = await aceptar(id).expect(201);
  const url = new URL(resultado.body.datos.url);
  return url.pathname + url.search;
}
const pago = () =>
  baseDatos.pago.findFirstOrThrow({
    where: { barberiaId, tipo: 'ANTICIPO' },
    include: { cita: true },
  });
function notificar(referencia: string, aprobado = true, firma?: string) {
  const cuerpo = JSON.stringify({ referencia, aprobado });
  return request(app)
    .post(avisos)
    .type('json')
    .set('X-Firma', firma ?? firmarAviso(Buffer.from(cuerpo)))
    .send(cuerpo);
}

describe('CU-24, anticipo de prueba', () => {
  it('P8 congela las condiciones, exige aceptar y solo abre el cobro al cliente', async () => {
    const cita = await reservar();
    expect(cita.estado).toBe('PENDIENTE');
    expect(cita.politicaAnticipo).toMatchObject({
      monto: '4.00',
      venceEn: '2026-12-01T15:15:00.000Z',
      devolucionHastaEn: '2026-12-02T13:00:00.000Z',
    });
    await aceptar(cita.id, ids.propietarioOtra).expect(404);
    await request(app)
      .post(citas + '/' + cita.id + '/anticipo')
      .set(cabecera(ids.cliente))
      .send({ acepto: false })
      .expect(422);
    expect((await pago()).cita.anticipoAceptadoEn).toBeNull();
    const pagina = await abrir(cita.id);
    expect(await abrir(cita.id)).toBe(pagina);
    await request(app)
      .get(pagina)
      .expect(200, /MODO DE PRUEBA/);
    await request(app).post(pagina).type('form').send({ accion: 'aprobar' }).expect(200);
    await baseDatos.barberia.update({
      where: { id: barberiaId },
      data: { minutosMinCancelacion: 30 },
    });
    const detalle = await request(app)
      .get(citas + '/' + cita.id)
      .set(cabecera(ids.cliente))
      .expect(200);
    expect(detalle.body.datos).toMatchObject({
      estado: 'CONFIRMADA',
      anticipoPagado: '4.00',
      anticipoAceptadoEn: momento.toISOString(),
      politicaAnticipo: cita.politicaAnticipo,
      cancelableHastaEn: cita.politicaAnticipo?.devolucionHastaEn,
    });
  });
  it('A1 rechazar cancela, libera y no deja que otro aviso la reactive', async () => {
    const cita = await reservar();
    const pagina = await abrir(cita.id);
    await request(app).post(pagina).type('form').send({ accion: 'rechazar' }).expect(200);
    await notificar((await pago()).referenciaPasarela!).expect(200);
    expect(await pago()).toMatchObject({ estado: 'FALLIDO', cita: { estado: 'CANCELADA' } });
    expect((await reservar()).id).not.toBe(cita.id);
  });
  it('A2 avisos simultaneos y reintentos registran un solo ingreso y evento', async () => {
    const cita = await reservar();
    await abrir(cita.id);
    const referencia = (await pago()).referenciaPasarela!;
    await Promise.all([notificar(referencia).expect(200), notificar(referencia).expect(200)]);
    await notificar(referencia).expect(200);
    expect(await baseDatos.pago.count()).toBe(1);
    expect(
      await baseDatos.registroAuditoria.count({ where: { accion: 'ANTICIPO_APROBADO' } }),
    ).toBe(1);
    expect(await pago()).toMatchObject({ estado: 'APROBADO', cita: { estado: 'CONFIRMADA' } });
  });
  it.each([true, false])(
    'A1 y A3 al minuto 15 exacto, con tarea previa %s, revierte una sola vez',
    async (conTarea) => {
      const cita = await reservar();
      await abrir(cita.id);
      fijarAhora(new Date(momento.getTime() + 900000));
      if (conTarea) expect(await vencerAnticipos()).toBe(1);
      const vencido = await aceptar(cita.id).expect(409);
      expect(vencido.body.error.codigo).toBe('ANTICIPO_VENCIDO');
      const referencia = (await pago()).referenciaPasarela!;
      await notificar(referencia).expect(200);
      await notificar(referencia).expect(200);
      expect(await pago()).toMatchObject({ estado: 'REEMBOLSADO', cita: { estado: 'CANCELADA' } });
      expect(
        await baseDatos.registroAuditoria.count({ where: { accion: 'ANTICIPO_REEMBOLSADO' } }),
      ).toBe(1);
    },
  );
  it('D-89 conserva plazos configurables y los limita al inicio', async () => {
    const cita = await reservar(60, '2026-12-01T15:30:00.000Z');
    expect(cita.anticipoVenceEn).toBe(cita.iniciaEn);
  });
  it('A4 rechaza la firma incorrecta o reutilizada sobre otros bytes', async () => {
    const pagina = await abrir((await reservar()).id);
    const referencia = (await pago()).referenciaPasarela!;
    const firma = firmarAviso(Buffer.from(JSON.stringify({ referencia, aprobado: false })));
    const resultado = await notificar(referencia, true, firma).expect(401);
    expect(resultado.body.error.codigo).toBe('FIRMA_INVALIDA');
    await request(app)
      .get(pagina.replace(/firma=.*/, 'firma=' + '0'.repeat(64)))
      .expect(404);
    expect((await pago()).estado).toBe('PENDIENTE');
  });
  it('A5 el anticipo solo suma al ingreso una vez declarada la ausencia', async () => {
    const cita = await reservar();
    await abrir(cita.id);
    await notificar((await pago()).referenciaPasarela!).expect(200);
    const ingresos = () => sumarIngresos(baseDatos, barberiaId, momento, new Date('2026-12-03'));
    expect((await ingresos()).toFixed(2)).toBe('0.00');
    fijarAhora(new Date('2026-12-02T15:10:00Z'));
    await request(app)
      .patch(citas + '/' + cita.id + '/estado')
      .set(cabecera(ids.barbero))
      .send({ estado: 'AUSENTE' })
      .expect(200);
    expect((await ingresos()).toFixed(2)).toBe('4.00');
  });
});

describe('P2, SEG-04, SEG-16 y D-24', () => {
  it('solo el propietario de la barberia puede ver o conectar su cuenta', async () => {
    await request(app).get(cuenta).set(cabecera(ids.propietarioOtra)).expect(404);
    await request(app).put(cuenta).set(cabecera(ids.propietarioOtra)).send(simulada).expect(404);
    await request(app).put(cuenta).set(cabecera(ids.barbero)).send(simulada).expect(403);
    expect(await baseDatos.cuentaPagos.count()).toBe(0);
  });
  it('cifra por cuenta y version. Ni las respuestas ni las trazas ni la auditoria contienen credenciales', async () => {
    const captura = capturarRegistro();
    try {
      const escritura = await conectar(payphone).expect(200);
      const lectura = await request(app).get(cuenta).set(propietario()).expect(200);
      const fila = await baseDatos.cuentaPagos.findFirstOrThrow();
      expect(fila.versionClave).toBe(configuracion.PAGOS_VERSION_CLAVE);
      expect(descifrar(fila)).toMatchObject({ token: payphone.token });
      expect(() => descifrar({ ...fila, barberiaId: ids.otraBarberia })).toThrow();
      expect(() => descifrar({ ...fila, versionClave: 999 })).toThrow();
      expect(lectura.body.datos.terminacionPayphone).toBe('0123');
      registro.info({ req: { body: payphone } }, 'redaccion');
      const rastros = JSON.stringify([
        escritura.body,
        lectura.body,
        await baseDatos.registroAuditoria.findMany(),
        captura.lineas,
        fila,
      ]);
      for (const secreto of [payphone.tienda, payphone.token, clave])
        expect(rastros).not.toContain(secreto);
    } finally {
      captura.restaurar();
    }
  });
  it('impide seleccionar modos inseguros o sin cuenta al arrancar', async () => {
    expect(() => validarEntornoPagos({ ...configuracion, NODE_ENV: 'production' })).toThrow(
      /payphone/,
    );
    expect(() =>
      validarEntornoPagos({ ...configuracion, NODE_ENV: 'development', PASARELA_PAGOS: 'memoria' }),
    ).toThrow(/memoria/);
    configuracion.PASARELA_PAGOS = 'payphone';
    expect(() => validarEntornoPagos({ ...configuracion, PAGOS_CLAVE_CIFRADO: undefined })).toThrow(
      /CLAVE/,
    );
    expect(() =>
      validarEntornoPagos({ ...configuracion, PAGOS_URL_PUBLICA: 'https://localhost' }),
    ).toThrow(/HTTPS/);
    configuracion.PAGOS_URL_PUBLICA = 'https://api.example.org';
    await expect(validarInicioPagos()).rejects.toThrow(/credenciales/);
    await conectar().expect(409);
    await conectar(payphone).expect(200);
    await expect(
      validarInicioPagos(async () => [{ address: '192.168.1.7', family: 4 }]),
    ).rejects.toThrow(/públicas/);
    await validarInicioPagos(async () => [{ address: '8.8.8.8', family: 4 }]);
  });
  it('memoria permite inspeccionar los reversos por referencia', async () => {
    const memoria = new PasarelaMemoria();
    const cobro = { referencia: randomUUID(), cuenta: payphone, monto: '4.00' };
    await memoria.devolver(cobro);
    expect(memoria.devoluciones.has(cobro.referencia)).toBe(true);
  });
  it('A3 conserva el reverso si falla la red y lo recupera con la tarea de vencimiento', async () => {
    configuracion.PASARELA_PAGOS = 'payphone';
    const cita = await reservar();
    const referencia = (await pago()).referenciaPasarela!;
    const red = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ payWithCard: 'https://pay.payphonetodoesposible.com/formulario' }),
      )
      .mockResolvedValueOnce(
        Response.json({
          transactionId: 55,
          clientTransactionId: referencia,
          currency: 'USD',
          statusCode: 3,
          transactionStatus: 'Approved',
          amount: 400,
        }),
      )
      .mockRejectedValueOnce(new Error('Error de transporte'))
      .mockResolvedValueOnce(Response.json(true));
    vi.stubGlobal('fetch', red);
    await abrir(cita.id);
    fijarAhora(new Date(momento.getTime() + 900000));
    await request(app)
      .post(avisos)
      .send({ ClientTransactionId: referencia, TransactionId: 55 })
      .expect(200);
    expect(await pago()).toMatchObject({
      estado: 'PENDIENTE',
      cita: { estado: 'CANCELADA' },
      reembolsoPendienteEn: expect.any(Date),
    });
    fijarAhora(new Date(momento.getTime() + 960000));
    await vencerAnticipos();
    await vencerAnticipos();
    expect((await pago()).estado).toBe('REEMBOLSADO');
    expect(red).toHaveBeenCalledTimes(4);
    expect(red).toHaveBeenLastCalledWith(
      expect.stringMatching(/Reverse\/Client$/),
      expect.objectContaining({ body: JSON.stringify({ clientId: referencia }) }),
    );
  });
  it('Payphone confirma de inmediato con la cuenta original, ignora el estado externo y serializa retorno y aviso', async () => {
    configuracion.PASARELA_PAGOS = 'payphone';
    const cita = await reservar();
    const referencia = (await pago()).referenciaPasarela!;
    const confirmar = {
      transactionId: 41,
      clientTransactionId: referencia,
      currency: 'USD',
      statusCode: 3,
      transactionStatus: 'Approved',
      amount: 400,
      storeId: payphone.tienda,
    };
    const red = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ payWithCard: 'https://pay.payphonetodoesposible.com/formulario' }),
      )
      .mockResolvedValueOnce(Response.json({ ...confirmar, amount: 401 }))
      .mockResolvedValueOnce(Response.json(confirmar));
    vi.stubGlobal('fetch', red);
    const url = await abrir(cita.id);
    await request(app)
      .get(url)
      .expect('Referrer-Policy', 'origin')
      .expect(200, /Continuar en Payphone/);
    await conectar({ ...payphone, token: 'otra-cuenta-9876' }).expect(200);
    const aviso = () =>
      request(app)
        .post(avisos)
        .send({ ClientTransactionId: referencia, TransactionId: 41, StatusCode: 3 });
    await aviso().expect(409);
    expect((await pago()).estado).toBe('PENDIENTE');
    await Promise.all([
      aviso().expect(200),
      request(app)
        .get('/api/v1/pagos/retorno')
        .query({ clientTransactionId: referencia, id: 41 })
        .expect(200),
    ]);
    expect(red).toHaveBeenCalledTimes(3);
    expect(red).toHaveBeenLastCalledWith(
      expect.stringMatching(/button\/V2\/Confirm$/),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer ' + payphone.token }),
        body: JSON.stringify({ id: 41, clientTxId: referencia }),
      }),
    );
    expect((await pago()).estado).toBe('APROBADO');
    expect(url).not.toContain(payphone.token);
  });
});
