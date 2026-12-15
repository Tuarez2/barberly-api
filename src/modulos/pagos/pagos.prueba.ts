import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion, esquemaConfiguracion } from '../../compartido/configuracion';
import { esquemaCuentaPagos, type Cita } from '../../compartido/contrato';
import { sumarIngresos } from '../../compartido/ingresos';
import { firmarAviso, PasarelaMemoria, PasarelaSimulada } from '../../compartido/pasarelas';
import {
  descifrar,
  validarEntornoPagos,
  validarInicioPagos,
} from '../../compartido/pasarelas/cuentas';
import { fijarReglaPlan, restaurarReglaPlan } from '../../compartido/plan';
import { registro } from '../../compartido/registro';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearCitaDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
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
  vi.restoreAllMocks();
  restaurarReglaPlan();
  restaurarAhora();
});

const conectar = (datos: object = simulada) =>
  request(app).put(cuenta).set(propietario()).send(datos);
async function reservar(
  minutosPagoAnticipo = 15,
  inicio = iniciaEn,
  alcanceAnticipo: 'TODOS' | 'CON_AUSENCIAS' = 'TODOS',
): Promise<Cita> {
  await conectar(configuracion.PASARELA_PAGOS === 'payphone' ? payphone : simulada).expect(200);
  await request(app)
    .patch(ruta + '/reglas')
    .set(propietario())
    .send({
      anticipoActivo: true,
      tipoAnticipo: 'FIJO',
      montoAnticipo: '6.00',
      minutosPagoAnticipo,
      alcanceAnticipo,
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
    const vista = await request(app)
      .get(pagina)
      .expect('Content-Type', /html/)
      .expect('Cache-Control', 'no-store')
      .expect('Referrer-Policy', 'no-referrer')
      .expect(200);
    expect(vista.text).toContain('MODO DE PRUEBA');
    expect(vista.text).toContain('<form method="post">');
    expect(vista.text).toContain('name="accion" value="aprobar"');
    expect(vista.text).toContain('name="accion" value="rechazar"');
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
  it('A1, NOT-04: rechazar un anticipo vigente ofrece el horario a la lista de espera', async () => {
    const fecha = iniciaEn.slice(0, 10);
    await baseDatos.horarioAtencion.updateMany({
      where: { barberiaId, perfilBarberoId: ids.perfilBarbero, diaSemana: 3 },
      data: { horaApertura: '10:00', horaCierre: '10:30' },
    });
    const cita = await reservar();
    const pagina = await abrir(cita.id);
    const clienteEspera = await crearUsuarioDePrueba({
      nombre: 'Cliente en espera',
      correo: 'espera-anticipo@barberly.test',
    });
    await request(app)
      .post(ruta + '/lista-espera')
      .set(cabecera(clienteEspera.id))
      .send({ servicioId: ids.servicioCorte, barberoId: ids.perfilBarbero, fecha })
      .expect(201);

    const avisosEspera = () =>
      baseDatos.notificacion.findMany({
        where: { usuarioId: clienteEspera.id, tipo: 'HORARIO_LIBERADO' },
      });
    expect(await avisosEspera()).toHaveLength(0);
    await request(app).post(pagina).type('form').send({ accion: 'rechazar' }).expect(200);

    await vi.waitFor(async () => {
      const notificaciones = await avisosEspera();
      expect(notificaciones).toHaveLength(1);
      expect(notificaciones[0]?.datos).toMatchObject({
        barberiaId,
        servicioId: ids.servicioCorte,
        barberoId: ids.perfilBarbero,
        fecha,
      });
    });
    expect(await baseDatos.listaEspera.count({ where: { clienteId: clienteEspera.id } })).toBe(0);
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

type CasoArranque = readonly [
  'development' | 'test' | 'production',
  'desactivada' | 'simulada' | 'memoria' | 'payphone' | undefined,
  'desactivada' | 'simulada' | 'memoria' | 'payphone',
  RegExp?,
];
const casosArranque: readonly CasoArranque[] = [
  ['development', undefined, 'simulada'],
  ['development', 'desactivada', 'desactivada'],
  ['development', 'simulada', 'simulada'],
  ['development', 'memoria', 'memoria', /solo admite pruebas/],
  ['development', 'payphone', 'payphone'],
  ['test', undefined, 'memoria'],
  ['test', 'desactivada', 'desactivada'],
  ['test', 'simulada', 'simulada'],
  ['test', 'memoria', 'memoria'],
  ['test', 'payphone', 'payphone'],
  ['production', undefined, 'desactivada'],
  ['production', 'desactivada', 'desactivada'],
  ['production', 'simulada', 'simulada', /producción/],
  ['production', 'memoria', 'memoria', /producción/],
  ['production', 'payphone', 'payphone'],
];

describe.each([false, true])('D-86: arranque con cuenta Payphone=%s', (conCuenta) => {
  it.each(casosArranque)(
    'NODE_ENV=%s y PASARELA_PAGOS=%s seleccionan %s',
    async (entorno, pasarela, proveedor, errorEsperado) => {
      if (conCuenta) await conectar(payphone).expect(200);

      Object.assign(
        configuracion,
        esquemaConfiguracion.parse({
          NODE_ENV: entorno,
          PASARELA_PAGOS: pasarela,
          DATABASE_URL: 'postgresql://localhost/barberly_prueba',
          JWT_SECRETO: 'secreto-jwt-ficticio-para-pruebas-de-arranque',
          SECRETO_CLAVE_CLIENTE: 'secreto-cliente-ficticio-para-pruebas-de-arranque',
          ALMACEN_TIPO: 'memoria',
          ENVIO_CORREO: 'memoria',
          ENVIO_PUSH: 'memoria',
          IA_PROVEEDOR: 'simulado',
          URL_PANEL: 'https://panel.example.org',
          PAGOS_URL_PUBLICA: 'https://api.example.org',
          PAGOS_CLAVE_CIFRADO: clave,
          PAGOS_VERSION_CLAVE: original.PAGOS_VERSION_CLAVE,
        }),
      );
      expect(configuracion.PASARELA_PAGOS).toBe(proveedor);
      const resolver = vi.fn(async () => [{ address: '8.8.8.8', family: 4 }]);

      if (errorEsperado) {
        await expect(validarInicioPagos(resolver)).rejects.toThrow(errorEsperado);
      } else {
        await expect(validarInicioPagos(resolver)).resolves.toBeUndefined();
      }
      if (conCuenta && proveedor === 'payphone') {
        expect(resolver).toHaveBeenCalledExactlyOnceWith('api.example.org');
      } else {
        expect(resolver).not.toHaveBeenCalled();
      }
    },
  );
});

describe('P2, SEG-04, SEG-16 y D-24', () => {
  it('D-86: expone la pasarela desactivada en el contrato y bloquea activar el anticipo', async () => {
    configuracion.PASARELA_PAGOS = 'desactivada';
    const respuesta = await request(app).get(cuenta).set(propietario()).expect(200);
    expect(esquemaCuentaPagos.parse(respuesta.body.datos)).toMatchObject({
      proveedor: 'desactivada',
      ultimosCuatro: null,
    });
    const reglas = await request(app)
      .patch(ruta + '/reglas')
      .set(propietario())
      .send({ anticipoActivo: true, tipoAnticipo: 'FIJO', montoAnticipo: '4.00' })
      .expect(409);
    expect(reglas.body.error.codigo).toBe('ANTICIPO_NO_DISPONIBLE');
  });
  it('D-86: con la pasarela desactivada no hay pagina de prueba, webhook ni cobro', async () => {
    const cita = await reservar();
    const destino = await abrir(cita.id);
    const { referenciaPasarela } = await pago();
    configuracion.PASARELA_PAGOS = 'desactivada';
    await request(app).get(destino).expect(404);
    await request(app).post(destino).type('form').send({ accion: 'aprobar' }).expect(404);
    const respuesta = await notificar(referenciaPasarela!);
    expect(respuesta.status).toBe(404);
    expect((await pago()).estado).toBe('PENDIENTE');
    expect((await pago()).cita.estado).toBe('PENDIENTE');
  });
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
  it('D-86: Payphone exige clave y origen HTTPS, y valida las cuentas activas al arrancar', async () => {
    configuracion.PASARELA_PAGOS = 'payphone';
    expect(() => validarEntornoPagos({ ...configuracion, PAGOS_CLAVE_CIFRADO: undefined })).toThrow(
      /CLAVE/,
    );
    expect(() =>
      validarEntornoPagos({ ...configuracion, PAGOS_URL_PUBLICA: 'http://localhost:3000' }),
    ).toThrow(/HTTPS/);
    configuracion.PAGOS_URL_PUBLICA = 'https://api.example.org';
    await conectar().expect(409);
    await conectar(payphone).expect(200);
    await expect(
      validarInicioPagos(async () => [{ address: '192.168.1.7', family: 4 }]),
    ).rejects.toThrow(/públicas/);
    await expect(
      validarInicioPagos(async () => [{ address: '8.8.8.8', family: 4 }]),
    ).resolves.toBeUndefined();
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
    // Promise.withResolvers no esta en la lib ES2023 del proyecto.
    let liberarConfirmaciones: () => void = () => undefined;
    const confirmaciones = {
      promise: new Promise<void>((resolver) => {
        liberarConfirmaciones = resolver;
      }),
      resolve: () => liberarConfirmaciones(),
    };
    let solicitudes = 0;
    const red = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ payWithCard: 'https://pay.payphonetodoesposible.com/formulario' }),
      )
      .mockResolvedValueOnce(Response.json({ ...confirmar, amount: 401 }))
      .mockImplementation(async () => {
        solicitudes += 1;
        if (solicitudes === 2) confirmaciones.resolve();
        await confirmaciones.promise;
        return Response.json(confirmar);
      });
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
    expect(red).toHaveBeenCalledTimes(4);
    expect(red).toHaveBeenLastCalledWith(
      expect.stringMatching(/button\/V2\/Confirm$/),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer ' + payphone.token }),
        body: JSON.stringify({ id: 41, clientTxId: referencia }),
      }),
    );
    expect((await pago()).estado).toBe('APROBADO');
    expect(
      await baseDatos.registroAuditoria.count({ where: { accion: 'ANTICIPO_APROBADO' } }),
    ).toBe(1);
    expect(url).not.toContain(payphone.token);
  });
});

const rutaDevoluciones = ruta + '/devoluciones';
const rutaDevolucion = (id: string) => `${citas}/${id}/devolucion`;
const leerDevolucion = (id: string) =>
  request(app).get(rutaDevolucion(id)).set(cabecera(ids.cliente));
const cancelar = (id: string, actor = ids.cliente) =>
  request(app)
    .patch(`${citas}/${id}/cancelar`)
    .set(cabecera(actor))
    .send(actor === ids.cliente ? {} : { motivo: 'No habrá atención' });
const marcar = (id: string, version: number, comprobante = 'COMP-001') =>
  request(app).patch(`${rutaDevoluciones}/${id}`).set(propietario()).send({ version, comprobante });
const responder = (id: string, version: number, recibido: boolean) =>
  request(app).patch(rutaDevolucion(id)).set(cabecera(ids.cliente)).send({ version, recibido });
const abiertas = () => request(app).get(rutaDevoluciones).set(propietario());

async function anticipoAprobado(inicio = iniciaEn) {
  const cita = await reservar(15, inicio);
  await abrir(cita.id);
  const fila = await baseDatos.pago.findFirstOrThrow({
    where: { citaId: cita.id, barberiaId, tipo: 'ANTICIPO' },
  });
  await notificar(fila.referenciaPasarela!).expect(200);
  return { cita, fila };
}

describe('D-91 y D-92, devoluciones y pausa', () => {
  it.each([ids.cliente, ids.propietario])(
    'devuelve el total el mismo día tras cancelar con %s',
    async (actor) => {
      const reverso = vi.spyOn(PasarelaSimulada.prototype, 'devolver');
      const { cita, fila } = await anticipoAprobado();
      await cancelar(cita.id, actor).expect(200);
      expect(reverso).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          referencia: fila.referenciaPasarela,
          monto: '4.00',
        }),
      );
      const evidencia = (await leerDevolucion(cita.id).expect(200)).body.datos;
      expect(evidencia).toMatchObject({
        estado: 'REVERTIDA',
        aceptadaEn: momento.toISOString(),
        monto: '4.00',
        historial: [{ estado: 'EN_REVERSO' }, { estado: 'REVERTIDA' }],
      });
      expect((await pago()).estado).toBe('REEMBOLSADO');
    },
  );

  it('conserva el anticipo al reprogramar en plazo y al intentar cancelar fuera de plazo', async () => {
    const { cita } = await anticipoAprobado();
    await request(app)
      .patch(`${citas}/${cita.id}/reprogramar`)
      .set(cabecera(ids.cliente))
      .send({ iniciaEn: '2026-12-02T16:00:00.000Z' })
      .expect(200);
    fijarAhora(new Date('2026-12-02T15:59:00Z'));
    await cancelar(cita.id).expect(409);
    expect((await pago()).estado).toBe('APROBADO');
    expect((await leerDevolucion(cita.id).expect(200)).body.datos).toBeNull();
  });

  it('P6 conserva el anticipo por ausencia', async () => {
    const { cita } = await anticipoAprobado();
    fijarAhora(new Date(iniciaEn));
    await request(app)
      .patch(`${citas}/${cita.id}/estado`)
      .set(cabecera(ids.barbero))
      .send({ estado: 'AUSENTE' })
      .expect(200);
    expect((await pago()).estado).toBe('APROBADO');
    expect((await leerDevolucion(cita.id).expect(200)).body.datos).toBeNull();
  });

  it('vence al final del quinto día hábil, excluye el ingreso y pausa las reservas nuevas', async () => {
    const reverso = vi.spyOn(PasarelaSimulada.prototype, 'devolver');
    const { cita, fila } = await anticipoAprobado('2026-12-08T15:00:00.000Z');
    fijarAhora(new Date('2026-12-04T19:00:00Z'));
    await cancelar(cita.id).expect(200);
    expect(reverso).not.toHaveBeenCalled();
    const pendiente = (await leerDevolucion(cita.id).expect(200)).body.datos;
    expect(pendiente).toMatchObject({ estado: 'PENDIENTE', venceEn: '2026-12-12T04:59:59.999Z' });
    expect(
      (await sumarIngresos(baseDatos, barberiaId, momento, new Date('2026-12-31'))).toFixed(2),
    ).toBe('0.00');
    const estadisticas = await request(app)
      .get(`${ruta}/estadisticas`)
      .query({ periodo: 'rango', desde: '2026-12-01', hasta: '2026-12-10' })
      .set(propietario())
      .expect(200);
    expect(estadisticas.body.datos.ingresos.total).toBe('0.00');
    fijarAhora(new Date('2026-12-12T04:59:59.999Z'));
    expect((await abiertas().expect(200)).body.datos.anticipoPausado).toBe(false);
    const reservaExistente = await reservar(15, '2026-12-13T15:00:00.000Z');
    expect(reservaExistente.estado).toBe('PENDIENTE');
    fijarAhora(new Date('2026-12-12T05:00:00.000Z'));
    expect((await abiertas().expect(200)).body.datos).toMatchObject({
      anticipoPausado: true,
      casos: [{ id: fila.id, estado: 'VENCIDA' }],
    });
    const nueva = await reservar(15, '2026-12-14T15:00:00.000Z');
    expect(nueva.estado).toBe('CONFIRMADA');
    expect(nueva.politicaAnticipo).toBeUndefined();
    expect(await baseDatos.cita.findUnique({ where: { id: reservaExistente.id } })).toMatchObject({
      estado: 'PENDIENTE',
    });
    await vencerAnticipos();
    await vencerAnticipos();
    const notificaciones = await baseDatos.notificacion.findMany({
      where: { barberiaId, usuarioId: ids.propietario, tipo: 'DEVOLUCION_ANTICIPO' },
    });
    expect(notificaciones.filter((aviso) => aviso.titulo.includes('vencida'))).toHaveLength(1);
    const caso = (await leerDevolucion(cita.id).expect(200)).body.datos;
    await marcar(fila.id, caso.version).expect(200);
    expect((await abiertas().expect(200)).body.datos.anticipoPausado).toBe(false);
    expect((await reservar(15, '2026-12-15T15:00:00.000Z')).estado).toBe('PENDIENTE');
  });

  it('reclamo, comprobante nuevo, rechazo de una versión anterior y confirmación', async () => {
    vi.spyOn(PasarelaSimulada.prototype, 'devolver').mockResolvedValue(false);
    const { cita, fila } = await anticipoAprobado();
    await cancelar(cita.id).expect(200);
    const pendiente = (await leerDevolucion(cita.id).expect(200)).body.datos;
    const marcada = (await marcar(fila.id, pendiente.version).expect(200)).body.datos;
    expect(marcada).toMatchObject({
      estado: 'MARCADA',
      responderHastaEn: '2026-12-08T15:00:00.000Z',
    });
    const reclamada = (await responder(cita.id, marcada.version, false).expect(200)).body.datos;
    expect(reclamada.estado).toBe('RECLAMADA');
    expect((await abiertas().expect(200)).body.datos.anticipoPausado).toBe(true);
    await marcar(fila.id, reclamada.version).expect(409);
    const corregida = (await marcar(fila.id, reclamada.version, 'COMP-002').expect(200)).body.datos;
    expect((await abiertas().expect(200)).body.datos.anticipoPausado).toBe(false);
    await responder(cita.id, marcada.version, true).expect(409);
    expect(
      (await responder(cita.id, corregida.version, true).expect(200)).body.datos,
    ).toMatchObject({
      estado: 'RECIBIDA',
      historial: expect.arrayContaining([
        expect.objectContaining({ comprobante: 'COMP-001' }),
        expect.objectContaining({ comprobante: 'COMP-002' }),
      ]),
    });
  });

  it('mantiene la pausa hasta resolver todos los casos de esa barbería', async () => {
    vi.spyOn(PasarelaSimulada.prototype, 'devolver').mockResolvedValue(false);
    const primero = await anticipoAprobado();
    const segundo = await anticipoAprobado('2026-12-03T15:00:00.000Z');
    for (const { cita, fila } of [primero, segundo]) {
      await cancelar(cita.id).expect(200);
      const marcada = (await marcar(fila.id, 2).expect(200)).body.datos;
      await responder(cita.id, marcada.version, false).expect(200);
    }
    const otra = await request(app)
      .get(`/api/v1/barberias/${ids.otraBarberia}/devoluciones`)
      .set(cabecera(ids.propietarioOtra))
      .expect(200);
    expect(otra.body.datos).toEqual({ anticipoPausado: false, casos: [] });
    await marcar(primero.fila.id, 4, 'COMP-002').expect(200);
    expect((await abiertas().expect(200)).body.datos.anticipoPausado).toBe(true);
    await marcar(segundo.fila.id, 4, 'COMP-003').expect(200);
    expect((await abiertas().expect(200)).body.datos.anticipoPausado).toBe(false);
  });

  it('cierra sin respuesta exactamente a los siete días corridos y audita una sola vez', async () => {
    vi.spyOn(PasarelaSimulada.prototype, 'devolver').mockResolvedValue(false);
    const { cita, fila } = await anticipoAprobado();
    await cancelar(cita.id).expect(200);
    const pendiente = (await leerDevolucion(cita.id).expect(200)).body.datos;
    const marcada = (await marcar(fila.id, pendiente.version).expect(200)).body.datos;
    fijarAhora(new Date('2026-12-08T14:59:59.999Z'));
    await vencerAnticipos();
    expect((await leerDevolucion(cita.id).expect(200)).body.datos.estado).toBe('MARCADA');
    fijarAhora(new Date('2026-12-08T15:00:00.000Z'));
    await responder(cita.id, marcada.version, false).expect(409);
    await Promise.all([vencerAnticipos(), vencerAnticipos()]);
    const recibida = (await leerDevolucion(cita.id).expect(200)).body.datos;
    expect(recibida.estado).toBe('RECIBIDA');
    expect(
      recibida.historial.filter(
        (evento: { cierreAutomatico?: boolean }) => evento.cierreAutomatico,
      ),
    ).toHaveLength(1);
  });

  it('T6.14: un segundo intento termina mientras la pasarela responde y se audita un solo reverso', async () => {
    let avisarInicio!: () => void;
    const inicio = new Promise<void>((resolver) => {
      avisarInicio = resolver;
    });
    let liberar!: (resultado: boolean) => void;
    const respuestaPasarela = new Promise<boolean>((resolver) => {
      liberar = resolver;
    });
    const reverso = vi.spyOn(PasarelaSimulada.prototype, 'devolver').mockImplementation(() => {
      avisarInicio();
      return respuestaPasarela;
    });
    const { cita, fila } = await anticipoAprobado();

    // La tarea ve el caso con 30 segundos de antigüedad. El intento acaba de reservarse.
    const cancelacion = cancelar(cita.id)
      .expect(200)
      .then(() => undefined);
    try {
      await inicio;
      // Un bloqueo de fila retenido por la llamada externa haría fallar este acceso sin espera.
      await baseDatos.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM pagos WHERE id = ${fila.id}::uuid FOR UPDATE NOWAIT`;
        await tx.pago.update({
          where: { id: fila.id },
          data: { reembolsoPendienteEn: new Date(momento.getTime() - 30_000) },
        });
      });
      await vencerAnticipos();
      expect(reverso).toHaveBeenCalledTimes(1);
    } finally {
      liberar(true);
      await cancelacion;
    }
    expect(await pago()).toMatchObject({
      devolucionEstado: 'REVERTIDA',
      estado: 'REEMBOLSADO',
      reversoIniciadoEn: null,
    });
    expect(
      await baseDatos.registroAuditoria.count({
        where: { entidadId: fila.id, accion: 'ANTICIPO_REEMBOLSADO' },
      }),
    ).toBe(1);
  });

  it('T6.14: si falla guardar un reverso exitoso, la tarea lo deriva a revisión manual sin repetirlo', async () => {
    const { cita, fila } = await anticipoAprobado();
    const reverso = vi
      .spyOn(PasarelaSimulada.prototype, 'devolver')
      .mockImplementationOnce(async () => {
        vi.spyOn(baseDatos, '$transaction').mockRejectedValueOnce(
          new Error('Fallo al guardar el resultado'),
        );
        return true;
      });
    const captura = capturarRegistro();
    try {
      await cancelar(cita.id).expect(200);
      expect(await pago()).toMatchObject({
        devolucionEstado: 'EN_REVERSO',
        reversoIniciadoEn: momento,
      });
      expect(captura.lineas.join(' ')).toContain('no se pudo guardar el resultado');
      expect(captura.lineas.join(' ')).toContain(fila.id);
      fijarAhora(new Date(momento.getTime() + 30_000));
      await vencerAnticipos();
      expect(await pago()).toMatchObject({
        devolucionEstado: 'PENDIENTE',
        reversoIniciadoEn: null,
      });
      expect(captura.lineas.join(' ')).toContain('intento sin resultado guardado');
      expect(reverso).toHaveBeenCalledTimes(1);
      expect(
        await baseDatos.registroAuditoria.count({
          where: { entidadId: fila.id, accion: 'ANTICIPO_REEMBOLSADO' },
        }),
      ).toBe(0);
    } finally {
      captura.restaurar();
    }
  });

  it('concurrencia entre webhook, cancelación y registro de comprobante: un caso y un registro', async () => {
    const reverso = vi.spyOn(PasarelaSimulada.prototype, 'devolver').mockResolvedValue(false);
    const cita = await reservar();
    await abrir(cita.id);
    const fila = await pago();
    const resultados = await Promise.all([
      notificar(fila.referenciaPasarela!).expect(200),
      cancelar(cita.id).expect(200),
      marcar(fila.id, 2),
    ]);
    expect([200, 404, 409]).toContain(resultados[2].status);
    const caso = (await leerDevolucion(cita.id).expect(200)).body.datos;
    if (caso.estado === 'PENDIENTE') {
      const marcas = await Promise.all([
        marcar(fila.id, caso.version),
        marcar(fila.id, caso.version),
      ]);
      expect(marcas.map((r) => r.status).sort()).toEqual([200, 409]);
    }
    expect((await pago()).devolucionEstado).toBe('MARCADA');
    expect(reverso).toHaveBeenCalledTimes(1);
    const marcada = (await leerDevolucion(cita.id).expect(200)).body.datos;
    expect(
      marcada.historial.filter((evento: { estado: string }) => evento.estado === 'MARCADA'),
    ).toHaveLength(1);
  });

  it('devuelve 404 por pertenencia, 403 al barbero y valida el cuerpo', async () => {
    vi.spyOn(PasarelaSimulada.prototype, 'devolver').mockResolvedValue(false);
    const { cita, fila } = await anticipoAprobado();
    await cancelar(cita.id).expect(200);
    await request(app).get(rutaDevoluciones).expect(401);
    await request(app).get(rutaDevoluciones).set(cabecera(ids.propietarioOtra)).expect(404);
    await request(app).get(rutaDevoluciones).set(cabecera(ids.barbero)).expect(403);
    await request(app)
      .patch(`/api/v1/barberias/${ids.otraBarberia}/devoluciones/${fila.id}`)
      .set(cabecera(ids.propietarioOtra))
      .send({ version: 2, comprobante: 'COMP-010' })
      .expect(404);
    await request(app)
      .patch(`${rutaDevoluciones}/${fila.id}`)
      .set(cabecera(ids.barbero))
      .send({ version: 2, comprobante: 'COMP-010' })
      .expect(403);
    await request(app).get(rutaDevolucion(cita.id)).set(cabecera(ids.propietarioOtra)).expect(404);
    await request(app)
      .patch(rutaDevolucion(cita.id))
      .set(cabecera(ids.propietarioOtra))
      .send({ version: 2, recibido: true })
      .expect(404);
    await marcar(fila.id, 2, ' ').expect(422);
  });
});

describe('D-93, riesgo de ausencia', () => {
  async function historial(estados: ('AUSENTE' | 'COMPLETADA' | 'CANCELADA')[], otra = false) {
    for (const [posicion, estado] of estados.entries()) {
      await crearCitaDePrueba({
        barberiaId: otra ? ids.otraBarberia : barberiaId,
        servicioId: otra ? ids.servicioOtra : ids.servicioCorte,
        perfilBarberoId: otra ? ids.perfilBarberoOtra : ids.perfilBarbero,
        iniciaEn: new Date(momento.getTime() - (posicion + 1) * 86_400_000),
        estado,
      });
    }
  }

  it.each([
    { estados: ['AUSENTE', 'AUSENTE'], minuto: 0, estado: 'PENDIENTE' },
    { estados: ['AUSENTE'], minuto: 0, estado: 'CONFIRMADA' },
    { estados: ['AUSENTE'], minuto: 1, estado: 'PENDIENTE' },
    {
      estados: ['COMPLETADA', 'COMPLETADA', 'COMPLETADA', 'COMPLETADA', 'AUSENTE', 'AUSENTE'],
      minuto: 0,
      estado: 'CONFIRMADA',
    },
    { estados: ['CANCELADA', 'AUSENTE', 'AUSENTE'], minuto: 0, estado: 'PENDIENTE' },
    { estados: [], minuto: 1, estado: 'CONFIRMADA' },
  ] as const)(
    'usa las últimas cinco cerradas y el límite estricto de dos horas ($estado)',
    async ({ estados, minuto, estado }) => {
      await historial([...estados]);
      fijarAhora(new Date(momento.getTime() + minuto * 60_000));
      const cita = await reservar(15, '2026-12-01T17:00:00.000Z', 'CON_AUSENCIAS');
      expect(cita.estado).toBe(estado);
      expect(cita).not.toHaveProperty('riesgoAusencia');
    },
  );

  it('ignora historial ajeno y consulta el plan cuando corresponde', async () => {
    await historial(['AUSENTE', 'AUSENTE'], true);
    expect((await reservar(15, iniciaEn, 'CON_AUSENCIAS')).estado).toBe('CONFIRMADA');
    await historial(['AUSENTE', 'AUSENTE']);
    const plan = vi.fn(() => false);
    fijarReglaPlan(plan);
    expect((await reservar(15, '2026-12-03T15:00:00.000Z', 'CON_AUSENCIAS')).estado).toBe(
      'CONFIRMADA',
    );
    expect(plan).toHaveBeenCalledWith(barberiaId, 'RIESGO_AUSENCIA');
    const manual = await request(app)
      .post(`${ruta}/citas`)
      .set(propietario())
      .send({
        servicioId: ids.servicioCorte,
        barberoId: ids.perfilBarbero,
        iniciaEn: '2026-12-04T15:00:00.000Z',
        claveIdempotencia: randomUUID(),
        nombreCliente: 'Cliente manual',
        telefonoCliente: '+593991234567',
      })
      .expect(201);
    expect(manual.body.datos).toMatchObject({ estado: 'CONFIRMADA', anticipoVenceEn: null });
  });
});

describe('arranque con cuentas Payphone dañadas', () => {
  it.each([{ cifrado: 'ilegible' }, { versionClave: 99 }])(
    'aísla solo la cuenta con %o',
    async (cambio) => {
      configuracion.PASARELA_PAGOS = 'payphone';
      configuracion.PAGOS_URL_PUBLICA = 'https://api.example.org';
      await conectar(payphone).expect(200);
      const otraCuenta = `/api/v1/barberias/${ids.otraBarberia}/cuenta-pagos`;
      await request(app)
        .put(otraCuenta)
        .set(cabecera(ids.propietarioOtra))
        .send(payphone)
        .expect(200);
      await baseDatos.cuentaPagos.updateMany({ where: { barberiaId }, data: cambio });
      const captura = capturarRegistro();
      try {
        await expect(
          validarInicioPagos(async () => [{ address: '8.8.8.8', family: 4 }]),
        ).resolves.toBeUndefined();
        expect(captura.lineas.join(' ')).toContain('Cuenta Payphone desactivada');
        expect(captura.lineas.join(' ')).not.toContain(payphone.token);
      } finally {
        captura.restaurar();
      }
      expect(
        (await request(app).get(cuenta).set(propietario()).expect(200)).body.datos.ultimosCuatro,
      ).toBeNull();
      expect(
        (await request(app).get(otraCuenta).set(cabecera(ids.propietarioOtra)).expect(200)).body
          .datos.ultimosCuatro,
      ).toBe('0123');
      await conectar(payphone).expect(200);
      expect(
        (await request(app).get(cuenta).set(propietario()).expect(200)).body.datos.ultimosCuatro,
      ).toBe('0123');
    },
  );
});
