// E4D.BM (D-146, T10.324): PATCH /citas/:id/reprogramar con servicioId cambia servicio y hora a la
// vez, todo o nada.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba as envio,
  instalarEnvioNotificacionesDePrueba,
} from '../../pruebas/envio-notificaciones';
import {
  crearBarberoDePrueba,
  crearBloqueoDePrueba,
  crearCitaDePrueba,
  crearDispositivoPushDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA as ids,
  idPrueba,
  limpiarBase,
  POLITICA_ANTICIPO_DE_PRUEBA,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const CENTRO = ids.barberia;
const CARLOS = ids.perfilBarbero;
const CORTE = ids.servicioCorte; // 30 min
const LARGO = idPrueba(701); // 45 min, $15.00
const CORTO = idPrueba(702); // 15 min, $3.00
const ANA = idPrueba(107);
const LUIS_USUARIO = idPrueba(108);
const TOKEN_CARLOS = 'ExponentPushToken[carlos-bm]';
const TOKEN_LUIS = 'ExponentPushToken[luis-bm]';
const TOKEN_CLIENTE = 'ExponentPushToken[cliente-bm]';

// 2026-12-02 es miércoles; Guayaquil es UTC-5.
const hora = (texto: string) => new Date(`2026-12-02T${texto}:00-05:00`);
const AHORA = new Date('2026-12-01T09:00:00-05:00');

let luis = '';

beforeAll(() => instalarEnvioNotificacionesDePrueba());
afterAll(async () => {
  desinstalarEnvioNotificacionesDePrueba();
  await limpiarBase();
});
afterEach(() => restaurarAhora());

beforeEach(async () => {
  envio.reiniciar();
  fijarAhora(AHORA);
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana.bm@barberly.test' });
  await crearUsuarioDePrueba({
    id: LUIS_USUARIO,
    nombre: 'Luis Barbero',
    correo: 'luis.bm@barberly.test',
  });
  for (const [id, nombre, duracionMinutos, precio] of [
    [LARGO, 'Corte y barba', 45, '15.00'],
    [CORTO, 'Perfilado', 15, '3.00'],
  ] as const) {
    await baseDatos.servicio.create({
      data: { id, barberiaId: CENTRO, nombre, duracionMinutos, precio },
    });
  }
  await baseDatos.servicioBarbero.createMany({
    data: [LARGO, CORTO].map((servicioId) => ({
      perfilBarberoId: CARLOS,
      servicioId,
      barberiaId: CENTRO,
    })),
  });
  luis = (
    await crearBarberoDePrueba({
      barberiaId: CENTRO,
      usuarioId: LUIS_USUARIO,
      nombreVisible: 'Luis',
      servicioIds: [CORTE, LARGO],
    })
  ).perfil.id;
  for (const perfilBarberoId of [CARLOS, luis]) {
    await crearHorarioDePrueba({ barberiaId: CENTRO, perfilBarberoId });
  }
  await crearDispositivoPushDePrueba({ usuarioId: ids.barbero, token: TOKEN_CARLOS });
  await crearDispositivoPushDePrueba({ usuarioId: LUIS_USUARIO, token: TOKEN_LUIS });
  await crearDispositivoPushDePrueba({ usuarioId: ids.cliente, token: TOKEN_CLIENTE });
});

const cita = (cambios: Partial<Parameters<typeof crearCitaDePrueba>[0]> = {}) =>
  crearCitaDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: CARLOS,
    servicioId: CORTE,
    clienteId: ids.cliente,
    iniciaEn: hora('10:00'),
    ...cambios,
  });

const cambiar = (
  id: string,
  cuerpo: { iniciaEn: Date; servicioId?: string; barberoId?: string },
  usuarioId: string = ids.cliente,
) =>
  request(app)
    .patch(`/api/v1/citas/${id}/reprogramar`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send({ ...cuerpo, iniciaEn: cuerpo.iniciaEn.toISOString() });

const enBase = (id: string) =>
  baseDatos.cita.findUniqueOrThrow({
    where: { id },
    select: {
      servicioId: true,
      perfilBarberoId: true,
      iniciaEn: true,
      terminaEn: true,
      precioReserva: true,
      duracionReserva: true,
      recordatorio24hEnviadoEn: true,
    },
  });

const auditorias = async (entidadId: string) =>
  (
    await baseDatos.registroAuditoria.findMany({
      where: { entidadId },
      orderBy: { accion: 'asc' },
      select: { accion: true },
    })
  ).map(({ accion }) => accion);

const titulos = (token: string) => envio.avisosA(token).map((aviso) => aviso.titulo);

describe('D-146: cambiar servicio y hora a la vez', () => {
  it('mueve y cambia en una sola operación, con un aviso al barbero y ninguno al cliente', async () => {
    const original = await cita();

    const respuesta = await cambiar(original.id, {
      iniciaEn: hora('15:00'),
      servicioId: LARGO,
    }).expect(200);

    expect(respuesta.body.datos).toMatchObject({
      servicio: { id: LARGO, nombre: 'Corte y barba' },
      iniciaEn: hora('15:00').toISOString(),
      terminaEn: hora('15:45').toISOString(),
      precioReserva: '15.00',
      duracionReserva: 45,
    });
    expect(await auditorias(original.id)).toEqual(['CITA_REPROGRAMADA', 'CITA_SERVICIO_CAMBIADO']);
    await envio.esperar(() => envio.avisosA(TOKEN_CARLOS).length === 1, 'aviso al barbero');
    expect(titulos(TOKEN_CARLOS)).toEqual(['Cita cambiada']);
    expect(envio.avisosA(TOKEN_CARLOS)[0]?.cuerpo).toContain('Corte clasico → Corte y barba');
    expect(envio.avisosA(TOKEN_CARLOS)[0]?.datos).toEqual({
      tipo: 'CITA_SERVICIO_CAMBIADO',
      citaId: original.id,
    });
    expect(envio.avisosA(TOKEN_CLIENTE)).toHaveLength(0);
    // D-84: y uno solo en la bandeja del propietario.
    await expect
      .poll(() =>
        baseDatos.notificacion.count({
          where: {
            usuarioId: ids.propietario,
            barberiaId: CENTRO,
            tipo: 'CITA_SERVICIO_CAMBIADO',
          },
        }),
      )
      .toBe(1);
  });

  it('con otro barbero, cada uno recibe un solo aviso', async () => {
    const original = await cita();

    await cambiar(original.id, {
      iniciaEn: hora('15:00'),
      servicioId: LARGO,
      barberoId: luis,
    }).expect(200);

    await envio.esperar(() => envio.enviados.length >= 2, 'los dos avisos');
    expect(titulos(TOKEN_CARLOS)).toEqual(['Cita cancelada']);
    expect(titulos(TOKEN_LUIS)).toEqual(['Nueva cita']);
    expect(envio.avisosA(TOKEN_CARLOS)[0]?.cuerpo).toContain('Corte clasico');
    expect(envio.avisosA(TOKEN_LUIS)[0]?.cuerpo).toContain('Corte y barba');
    expect(envio.avisosA(TOKEN_CLIENTE)).toHaveLength(0);
  });

  it('si el servicio nuevo no cabe a la hora pedida no cambia nada', async () => {
    const original = await cita();
    await cita({ clienteId: ANA, iniciaEn: hora('15:30') });
    const antes = await enBase(original.id);

    const respuesta = await cambiar(original.id, {
      iniciaEn: hora('15:00'),
      servicioId: LARGO,
    }).expect(409);

    expect(respuesta.body.error.codigo).toBe('HORARIO_OCUPADO');
    expect(await enBase(original.id)).toEqual(antes);
    expect(await auditorias(original.id)).toEqual([]);
  });

  it('a la misma hora, un servicio más largo que choca no se aplica', async () => {
    const original = await cita();
    await cita({ clienteId: ANA, iniciaEn: hora('10:30') });

    const respuesta = await cambiar(original.id, {
      iniciaEn: hora('10:00'),
      servicioId: LARGO,
    }).expect(409);

    expect(respuesta.body.error.codigo).toBe('HORARIO_OCUPADO');
    expect((await enBase(original.id)).servicioId).toBe(CORTE);
  });

  it('un servicio más corto a la misma hora funciona aunque haya un bloqueo encima', async () => {
    const original = await cita();
    await baseDatos.cita.update({
      where: { id: original.id },
      data: { recordatorio24hEnviadoEn: AHORA },
    });
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      iniciaEn: hora('10:00'),
      terminaEn: hora('11:00'),
    });

    const respuesta = await cambiar(original.id, {
      iniciaEn: hora('10:00'),
      servicioId: CORTO,
    }).expect(200);

    expect(respuesta.body.datos).toMatchObject({
      terminaEn: hora('10:15').toISOString(),
      precioReserva: '3.00',
      duracionReserva: 15,
    });
    // Sin moverse no se reinician los recordatorios ni se audita una reprogramación.
    expect((await enBase(original.id)).recordatorio24hEnviadoEn).not.toBeNull();
    expect(await auditorias(original.id)).toEqual(['CITA_SERVICIO_CAMBIADO']);
  });

  it('un servicio más corto en otra hora también funciona', async () => {
    const original = await cita();

    const respuesta = await cambiar(original.id, {
      iniciaEn: hora('17:45'),
      servicioId: CORTO,
    }).expect(200);

    expect(respuesta.body.datos.terminaEn).toBe(hora('18:00').toISOString());
  });

  it('RN-36: el anticipo pagado no puede superar el precio nuevo', async () => {
    const original = await cita();
    await baseDatos.pago.create({
      data: {
        citaId: original.id,
        barberiaId: CENTRO,
        tipo: 'ANTICIPO',
        metodo: 'TARJETA',
        monto: '4.00',
        estado: 'APROBADO',
      },
    });

    const respuesta = await cambiar(original.id, {
      iniciaEn: hora('15:00'),
      servicioId: CORTO,
    }).expect(409);

    expect(respuesta.body.error).toMatchObject({
      codigo: 'ANTICIPO_SUPERA_PRECIO',
      detalles: { anticipoPagado: '4.00', precioNuevo: '3.00' },
    });
    expect((await enBase(original.id)).iniciaEn).toEqual(hora('10:00'));
  });

  it('una cita PENDIENTE se mueve, pero no cambia de servicio', async () => {
    const original = await cita({
      estado: 'PENDIENTE',
      anticipoVenceEn: new Date('2026-12-01T09:10:00-05:00'),
      politicaAnticipo: POLITICA_ANTICIPO_DE_PRUEBA,
    });

    const respuesta = await cambiar(original.id, {
      iniciaEn: hora('15:00'),
      servicioId: LARGO,
    }).expect(409);
    expect(respuesta.body.error.codigo).toBe('TRANSICION_INVALIDA');

    // El mismo servicio no cuenta como cambio.
    await cambiar(original.id, { iniciaEn: hora('15:00'), servicioId: CORTE }).expect(200);
  });

  it('nada que cambiar es DATOS_INVALIDOS', async () => {
    const original = await cita();

    const respuesta = await cambiar(original.id, {
      iniciaEn: hora('10:00'),
      servicioId: CORTE,
    }).expect(422);

    expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
  });

  it('valida servicio ajeno, inactivo y no ofrecido por el barbero', async () => {
    const original = await cita();

    const ajeno = await cambiar(original.id, {
      iniciaEn: hora('15:00'),
      servicioId: ids.servicioOtra,
    }).expect(404);
    expect(ajeno.body.error.codigo).toBe('NO_ENCONTRADO');

    const noOfrecido = await cambiar(original.id, {
      iniciaEn: hora('15:00'),
      servicioId: CORTO,
      barberoId: luis,
    }).expect(422);
    expect(noOfrecido.body.error.codigo).toBe('SERVICIO_NO_OFRECIDO');

    await baseDatos.servicio.update({ where: { id: LARGO }, data: { activo: false } });
    const inactivo = await cambiar(original.id, {
      iniciaEn: hora('15:00'),
      servicioId: LARGO,
    }).expect(409);
    expect(inactivo.body.error.codigo).toBe('RECURSO_INACTIVO');
    expect((await enBase(original.id)).servicioId).toBe(CORTE);
  });

  it('RN-08: rechaza el cruce con otra cita propia', async () => {
    const original = await cita();
    await cita({ perfilBarberoId: luis, iniciaEn: hora('15:30') });

    const respuesta = await cambiar(original.id, {
      iniciaEn: hora('15:00'),
      servicioId: LARGO,
    }).expect(409);

    expect(respuesta.body.error.codigo).toBe('CRUCE_DEL_CLIENTE');
  });

  it('solo el cliente dueño puede hacerlo', async () => {
    const original = await cita();

    await cambiar(original.id, { iniciaEn: hora('15:00'), servicioId: LARGO }, ids.barbero).expect(
      403,
    );
    await cambiar(original.id, { iniciaEn: hora('15:00'), servicioId: LARGO }, ANA).expect(404);
  });

  it('RN-13: fuera de plazo no cambia ni la hora ni el servicio', async () => {
    const original = await cita();
    fijarAhora(new Date(hora('10:00').getTime() - 60_000));

    const respuesta = await cambiar(original.id, {
      iniciaEn: hora('15:00'),
      servicioId: LARGO,
    }).expect(409);

    expect(respuesta.body.error.codigo).toBe('CANCELACION_TARDIA');
    expect(await enBase(original.id)).toMatchObject({ servicioId: CORTE, iniciaEn: hora('10:00') });
  });

  it('RN-04: dos cambios a la vez al mismo hueco, solo entra uno', async () => {
    const mia = await cita();
    const ajena = await cita({ clienteId: ANA, iniciaEn: hora('11:00') });

    const respuestas = await Promise.all([
      cambiar(mia.id, { iniciaEn: hora('15:00'), servicioId: LARGO }),
      cambiar(ajena.id, { iniciaEn: hora('15:30'), servicioId: LARGO }, ANA),
    ]);

    expect(respuestas.map((respuesta) => respuesta.status).sort()).toEqual([200, 409]);
    const rechazada = respuestas.find((respuesta) => respuesta.status === 409)!;
    expect(rechazada.body.error.codigo).toBe('HORARIO_OCUPADO');
  });
});
