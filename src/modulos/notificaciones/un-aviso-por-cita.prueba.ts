// Un aviso por cita en la bandeja de la app (E4D.AR, T10.202, T10.203, D-126, NOT-02, RN-NOT-B,
// RN-NOT-C, RN-NOT-E): al guardar un aviso de cita se borran los anteriores de esa cita y ese usuario
// en la misma transaccion; el push sale igual. Fechas con el dia completo.
// Especificacion: docs/especificaciones/notificaciones.md (E4D.AR).
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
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
  IDS_PRUEBA as ids,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import {
  diaLocalTexto,
  enviarAvisoAUsuario,
  esperarAvisosBloqueoEnCurso,
  fechaLocal,
  retirarAvisosDeCita,
} from './servicio';

const GUAYAQUIL = '-05:00';
const AHORA = new Date(`2026-12-01T10:00:00${GUAYAQUIL}`);
const MARTES = new Date(`2026-12-08T10:00:00${GUAYAQUIL}`);
const T_CLIENTE = 'ExponentPushToken[cliente]';
const T_BARBERO = 'ExponentPushToken[barbero]';
const OTRO = idPrueba(150);
const cabecera = (id: string) => cabeceraDePrueba(tokenDePrueba(id));

async function citaDelCliente(iniciaEn: Date = MARTES, clienteId: string = ids.cliente) {
  return crearCitaDePrueba({
    barberiaId: ids.barberia,
    perfilBarberoId: ids.perfilBarbero,
    servicioId: ids.servicioCorte,
    clienteId,
    iniciaEn,
  });
}
type TipoAviso = 'CITA_CREADA' | 'CITA_CANCELADA' | 'CITA_SERVICIO_CAMBIADO';
const aviso = (tipo: TipoAviso, citaId: string, titulo: string = tipo) => ({
  titulo,
  cuerpo: `cuerpo ${titulo}`,
  datos: { tipo, citaId },
});
const filas = (usuarioId: string) =>
  baseDatos.notificacion.findMany({
    where: { usuarioId, barberiaId: null },
    orderBy: { creadoEn: 'asc' },
  });
async function asentar() {
  await esperarAvisosBloqueoEnCurso();
  await new Promise((resolver) => setTimeout(resolver, 50));
  await esperarAvisosBloqueoEnCurso();
}

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  await crearHorarioDePrueba({ barberiaId: ids.barberia, perfilBarberoId: ids.perfilBarbero });
  await crearUsuarioDePrueba({ id: OTRO, nombre: 'Otro', correo: 'otro@barberly.test' });
  await crearDispositivoPushDePrueba({ usuarioId: ids.cliente, token: T_CLIENTE });
  await crearDispositivoPushDePrueba({ usuarioId: ids.barbero, token: T_BARBERO });
  instalarEnvioNotificacionesDePrueba();
  fijarAhora(AHORA);
});
afterEach(() => {
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
});

describe('T10.202, D-126: fechas con el dia completo', () => {
  it('fechaLocal y diaLocalTexto dicen el dia de la semana completo en la zona de la barberia', () => {
    expect(fechaLocal(new Date('2026-12-22T14:30:00Z'), 'America/Guayaquil')).toBe(
      'martes 22 dic, 09:30',
    );
    expect(fechaLocal(new Date('2026-12-23T04:30:00Z'), 'America/Guayaquil')).toBe(
      'martes 22 dic, 23:30',
    );
    expect(diaLocalTexto('2026-12-23', 'America/Guayaquil')).toBe('miércoles 23 dic');
    expect(diaLocalTexto('2026-12-27', 'America/Guayaquil')).toBe('domingo 27 dic');
  });
});

describe('T10.203, D-126: un aviso por cita y usuario', () => {
  it('el aviso nuevo reemplaza al anterior de esa cita, el push sale con el id de la fila nueva y el conteo es 1', async () => {
    const cita = await citaDelCliente();
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CREADA', cita.id, 'Cita confirmada'));
    const [primera] = await filas(ids.cliente);
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CANCELADA', cita.id, 'Cita cancelada'));

    const guardadas = await filas(ids.cliente);
    expect(guardadas.map((f) => f.titulo)).toEqual(['Cita cancelada']);
    expect(guardadas[0]?.id).not.toBe(primera?.id);
    // El push de los dos salio, cada uno con su fila.
    expect(envio.avisosA(T_CLIENTE).map((a) => a.titulo)).toEqual([
      'Cita confirmada',
      'Cita cancelada',
    ]);
    const ultimoPush = envio.enviados.at(-1)?.aviso.datos as { notificacionId?: string };
    expect(ultimoPush.notificacionId).toBe(guardadas[0]?.id);
    const yo = await request(app).get('/api/v1/usuarios/yo').set(cabecera(ids.cliente)).expect(200);
    expect(yo.body.datos.notificacionesNoLeidas).toBe(1);
    const bandeja = await request(app)
      .get('/api/v1/notificaciones')
      .set(cabecera(ids.cliente))
      .expect(200);
    expect(bandeja.body.datos).toHaveLength(1);
    expect(bandeja.body.meta.noLeidas).toBe(1);
  });

  it('el reemplazo cubre los cinco tipos de aviso de cita', async () => {
    const cita = await citaDelCliente();
    const tipos = [
      'CITA_CREADA',
      'CITA_SERVICIO_CAMBIADO',
      'RECORDATORIO_CITA',
      'RESENA_SOLICITADA',
      'CITA_CANCELADA',
    ] as const;
    for (const tipo of tipos) {
      const datos =
        tipo === 'RESENA_SOLICITADA'
          ? { tipo, citaId: cita.id, barberiaId: ids.barberia }
          : { tipo, citaId: cita.id };
      await enviarAvisoAUsuario(ids.cliente, { titulo: tipo, cuerpo: 'x', datos });
      expect(await filas(ids.cliente), tipo).toHaveLength(1);
    }
    expect((await filas(ids.cliente))[0]?.tipo).toBe('CITA_CANCELADA');
  });

  it('dos citas distintas conservan cada una su aviso', async () => {
    const una = await citaDelCliente();
    const otra = await citaDelCliente(new Date(`2026-12-08T12:00:00${GUAYAQUIL}`));
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CREADA', una.id));
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CREADA', otra.id));
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CANCELADA', una.id));

    const guardadas = await filas(ids.cliente);
    expect(guardadas).toHaveLength(2);
    expect(guardadas.map((f) => (f.datos as { citaId: string }).citaId).sort()).toEqual(
      [una.id, otra.id].sort(),
    );
  });

  it('dos usuarios de la misma cita conservan cada uno el suyo', async () => {
    const cita = await citaDelCliente();
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CREADA', cita.id));
    await enviarAvisoAUsuario(ids.barbero, aviso('CITA_CREADA', cita.id));
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CANCELADA', cita.id));

    expect((await filas(ids.cliente)).map((f) => f.tipo)).toEqual(['CITA_CANCELADA']);
    expect((await filas(ids.barbero)).map((f) => f.tipo)).toEqual(['CITA_CREADA']);
  });

  it('dos avisos simultaneos de la misma cita dejan una sola fila', async () => {
    const cita = await citaDelCliente();
    await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        enviarAvisoAUsuario(ids.cliente, aviso('CITA_CANCELADA', cita.id, `aviso ${i}`)),
      ),
    );
    expect(await filas(ids.cliente)).toHaveLength(1);
  });

  it('preferencia apagada: el aviso nuevo no se guarda ni se envia y el anterior se conserva', async () => {
    const cita = await citaDelCliente();
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CREADA', cita.id, 'Cita confirmada'));
    await request(app)
      .patch('/api/v1/usuarios/yo/preferencias-notificaciones')
      .set(cabecera(ids.cliente))
      .send({ recordatorios: false })
      .expect(200);
    envio.reiniciar();

    await enviarAvisoAUsuario(ids.cliente, {
      titulo: 'Tu cita es mañana',
      cuerpo: 'x',
      datos: { tipo: 'RECORDATORIO_CITA', citaId: cita.id },
    });

    expect((await filas(ids.cliente)).map((f) => f.titulo)).toEqual(['Cita confirmada']);
    expect(envio.enviados).toEqual([]);
  });

  it('fallo al guardar: el aviso anterior se conserva y el push sale igual, sin notificacionId', async () => {
    const cita = await citaDelCliente();
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CREADA', cita.id, 'Cita confirmada'));
    envio.reiniciar();
    const espia = vi
      .spyOn(baseDatos, '$transaction')
      .mockRejectedValueOnce(new Error('fallo simulado BD') as never);
    try {
      await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CANCELADA', cita.id, 'Cita cancelada'));
    } finally {
      espia.mockRestore();
    }

    expect((await filas(ids.cliente)).map((f) => f.titulo)).toEqual(['Cita confirmada']);
    expect(envio.avisosA(T_CLIENTE)).toEqual([
      {
        titulo: 'Cita cancelada',
        cuerpo: 'cuerpo Cita cancelada',
        datos: { tipo: 'CITA_CANCELADA', citaId: cita.id },
      },
    ]);
  });

  it('la bandeja del panel y los avisos sin cita no se tocan', async () => {
    const cita = await citaDelCliente();
    await baseDatos.notificacion.create({
      data: {
        usuarioId: ids.propietario,
        barberiaId: ids.barberia,
        tipo: 'CITA_CANCELADA',
        titulo: 'Cita cancelada (panel)',
        cuerpo: 'x',
        datos: { tipo: 'CITA_CANCELADA', barberiaId: ids.barberia, citaId: cita.id },
      },
    });
    await baseDatos.notificacion.create({
      data: {
        usuarioId: ids.propietario,
        barberiaId: null,
        tipo: 'HORARIO_LIBERADO',
        titulo: 'Se liberó un horario',
        cuerpo: 'x',
        datos: { tipo: 'HORARIO_LIBERADO', barberiaId: ids.barberia, fecha: '2026-12-08' },
      },
    });
    await enviarAvisoAUsuario(ids.propietario, aviso('CITA_CANCELADA', cita.id, 'Aviso de app'));
    await enviarAvisoAUsuario(
      ids.propietario,
      aviso('CITA_CANCELADA', cita.id, 'Otro aviso de app'),
    );
    await retirarAvisosDeCita(ids.propietario, cita.id);

    const todas = await baseDatos.notificacion.findMany({ where: { usuarioId: ids.propietario } });
    expect(todas.map((f) => f.titulo).sort()).toEqual([
      'Cita cancelada (panel)',
      'Se liberó un horario',
    ]);
  });

  it('tocar un push cuyo aviso ya fue reemplazado: marcarlo leido responde NO_ENCONTRADO y la app abre la cita igual', async () => {
    const cita = await citaDelCliente();
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CREADA', cita.id, 'Cita confirmada'));
    const viejo = (envio.enviados[0]?.aviso.datos as { notificacionId: string }).notificacionId;
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CANCELADA', cita.id, 'Cita cancelada'));

    const respuesta = await request(app)
      .patch(`/api/v1/notificaciones/${viejo}/leida`)
      .set(cabecera(ids.cliente));
    expect(respuesta.status).toBe(404);
    expect(respuesta.body.error.codigo).toBe('NO_ENCONTRADO');
    // La cita sigue siendo accesible: el destino del push antiguo se abre sin error.
    await request(app).get(`/api/v1/citas/${cita.id}`).set(cabecera(ids.cliente)).expect(200);
  });
});

describe('T10.203, RN-NOT-B, D-126: quien cambia o cancela su propia cita pierde sus avisos anteriores', () => {
  async function crearPorApi() {
    const respuesta = await request(app)
      .post('/api/v1/citas')
      .set(cabecera(ids.cliente))
      .send({
        barberiaId: ids.barberia,
        servicioId: ids.servicioCorte,
        barberoId: ids.perfilBarbero,
        iniciaEn: MARTES.toISOString(),
        claveIdempotencia: randomUUID(),
      })
      .expect(201);
    await asentar();
    return respuesta.body.datos as { id: string };
  }

  it('reprogramar: el cliente no recibe aviso y su «Cita confirmada» vieja desaparece; el barbero queda con «Cita reprogramada»', async () => {
    const cita = await crearPorApi();
    expect((await filas(ids.cliente)).map((f) => f.titulo)).toEqual(['Cita confirmada']);

    await request(app)
      .patch(`/api/v1/citas/${cita.id}/reprogramar`)
      .set(cabecera(ids.cliente))
      .send({ iniciaEn: new Date(`2026-12-08T15:00:00${GUAYAQUIL}`).toISOString() })
      .expect(200);
    await asentar();

    expect(await filas(ids.cliente)).toEqual([]);
    const delBarbero = await filas(ids.barbero);
    expect(delBarbero.map((f) => f.titulo)).toEqual(['Cita reprogramada']);
    expect(delBarbero[0]?.cuerpo).toBe('Corte clasico, martes 8 dic, 15:00');
  });

  it('cancelar: el cliente no recibe aviso, pierde el anterior, y el barbero queda con «Cita cancelada»', async () => {
    const cita = await crearPorApi();
    await request(app)
      .patch(`/api/v1/citas/${cita.id}/cancelar`)
      .set(cabecera(ids.cliente))
      .send({ motivo: 'No puedo' })
      .expect(200);
    await asentar();

    expect(await filas(ids.cliente)).toEqual([]);
    expect((await filas(ids.barbero)).map((f) => f.titulo)).toEqual(['Cita cancelada']);
  });

  it('cambiar el servicio: el cliente pierde sus avisos anteriores y el barbero recibe el cambio', async () => {
    const cita = await crearPorApi();
    await request(app)
      .patch(`/api/v1/citas/${cita.id}/servicio`)
      .set(cabecera(ids.cliente))
      .send({ servicioId: ids.servicioBarba })
      .expect(200);
    await asentar();

    expect(await filas(ids.cliente)).toEqual([]);
    expect((await filas(ids.barbero)).map((f) => f.tipo)).toEqual(['CITA_SERVICIO_CAMBIADO']);
  });

  it('reprogramar justo despues de crear: nunca queda un «Cita confirmada» con la hora vieja, gane quien gane la carrera', async () => {
    const { id } = (
      await request(app)
        .post('/api/v1/citas')
        .set(cabecera(ids.cliente))
        .send({
          barberiaId: ids.barberia,
          servicioId: ids.servicioCorte,
          barberoId: ids.perfilBarbero,
          iniciaEn: MARTES.toISOString(),
          claveIdempotencia: randomUUID(),
        })
        .expect(201)
    ).body.datos as { id: string };
    // Sin esperar los avisos en segundo plano de la creacion.
    await request(app)
      .patch(`/api/v1/citas/${id}/reprogramar`)
      .set(cabecera(ids.cliente))
      .send({ iniciaEn: new Date(`2026-12-08T15:00:00${GUAYAQUIL}`).toISOString() })
      .expect(200);
    await asentar();

    expect(await filas(ids.cliente)).toEqual([]);
    const delBarbero = await filas(ids.barbero);
    expect(delBarbero).toHaveLength(1);
    expect(delBarbero[0]?.cuerpo).toContain('martes 8 dic, 15:00');
  });

  it('cancelar justo despues de crear: nunca queda un «Cita confirmada» viejo, gane quien gane la carrera', async () => {
    const envioCreacion = request(app).post('/api/v1/citas').set(cabecera(ids.cliente)).send({
      barberiaId: ids.barberia,
      servicioId: ids.servicioCorte,
      barberoId: ids.perfilBarbero,
      iniciaEn: MARTES.toISOString(),
      claveIdempotencia: randomUUID(),
    });
    const { id } = (await envioCreacion.expect(201)).body.datos as { id: string };
    // Sin esperar los avisos en segundo plano de la creacion.
    await request(app)
      .patch(`/api/v1/citas/${id}/cancelar`)
      .set(cabecera(ids.cliente))
      .send({ motivo: 'Me equivoque' })
      .expect(200);
    await asentar();

    expect(await filas(ids.cliente)).toEqual([]);
    expect((await filas(ids.barbero)).map((f) => f.titulo)).toEqual(['Cita cancelada']);
  });
});

describe('T10.203, D-126: avisos que llegan tarde a la bandeja', () => {
  it('un «Cita confirmada» de una cita ya cancelada ni se guarda ni se envia', async () => {
    const cita = await citaDelCliente();
    await baseDatos.cita.update({ where: { id: cita.id }, data: { estado: 'CANCELADA' } });
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CREADA', cita.id, 'Cita confirmada'), {
      iniciaEn: cita.iniciaEn,
    });

    expect(await filas(ids.cliente)).toEqual([]);
    expect(envio.enviados).toEqual([]);
  });

  it('un «Cita confirmada» armado con la hora anterior de una cita reprogramada se descarta', async () => {
    const cita = await citaDelCliente();
    const horaVieja = cita.iniciaEn;
    await baseDatos.cita.update({
      where: { id: cita.id },
      data: {
        iniciaEn: new Date(`2026-12-08T15:00:00${GUAYAQUIL}`),
        terminaEn: new Date(`2026-12-08T15:30:00${GUAYAQUIL}`),
      },
    });
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CREADA', cita.id), { iniciaEn: horaVieja });

    expect(await filas(ids.cliente)).toEqual([]);
    expect(envio.enviados).toEqual([]);
  });

  it('un aviso para quien ya no es destinatario de la cita se descarta (otro barbero, otro cliente)', async () => {
    const cita = await citaDelCliente();
    await enviarAvisoAUsuario(OTRO, aviso('CITA_CREADA', cita.id));
    expect(await filas(OTRO)).toEqual([]);
  });

  it('un «Servicio de cita cambiado» atrasado no borra el «Cita cancelada» mas reciente', async () => {
    const cita = await citaDelCliente();
    await baseDatos.cita.update({ where: { id: cita.id }, data: { estado: 'CANCELADA' } });
    await enviarAvisoAUsuario(ids.barbero, aviso('CITA_CANCELADA', cita.id, 'Cita cancelada'));
    envio.reiniciar();
    await enviarAvisoAUsuario(ids.barbero, aviso('CITA_SERVICIO_CAMBIADO', cita.id));

    expect((await filas(ids.barbero)).map((f) => f.titulo)).toEqual(['Cita cancelada']);
    expect(envio.enviados).toEqual([]);
  });

  it('«Tu reserva venció» atrasado no borra «Tu pago llegó tarde» si el anticipo ya se cobro', async () => {
    const cita = await citaDelCliente();
    await baseDatos.pago.create({
      data: {
        citaId: cita.id,
        barberiaId: ids.barberia,
        tipo: 'ANTICIPO',
        metodo: 'TARJETA',
        monto: '3.00',
        estado: 'PENDIENTE',
        anticipoCobradoEn: AHORA,
      },
    });
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CANCELADA', cita.id, 'Tu pago llegó tarde'));
    envio.reiniciar();
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CANCELADA', cita.id, 'Tu reserva venció'), {
      soloSinCobro: true,
    });

    expect((await filas(ids.cliente)).map((f) => f.titulo)).toEqual(['Tu pago llegó tarde']);
    expect(envio.enviados).toEqual([]);
    // Sin cobro, el aviso de vencimiento si reemplaza al anterior.
    await baseDatos.pago.updateMany({
      where: { citaId: cita.id },
      data: { anticipoCobradoEn: null },
    });
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CANCELADA', cita.id, 'Tu reserva venció'), {
      soloSinCobro: true,
    });
    expect((await filas(ids.cliente)).map((f) => f.titulo)).toEqual(['Tu reserva venció']);
  });

  it('un aviso vigente de una cita CONFIRMADA se guarda y se envia', async () => {
    const cita = await citaDelCliente();
    await enviarAvisoAUsuario(ids.cliente, aviso('CITA_CREADA', cita.id), {
      iniciaEn: cita.iniciaEn,
    });
    expect(await filas(ids.cliente)).toHaveLength(1);
    expect(envio.avisosA(T_CLIENTE)).toHaveLength(1);
  });
});
