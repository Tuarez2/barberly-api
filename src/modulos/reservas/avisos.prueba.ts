// Avisos push de citas (T2.14, NOT-02, RN-NOT-A, RN-NOT-B, RN-34, D-21, D-30): POST /api/v1/citas y
// PATCH /api/v1/citas/:id/cancelar avisan por EnvioNotificaciones, capturado por el doble de
// src/pruebas/envio-notificaciones.ts. Fuera: POST /barberias/:id/citas y cancelacion por el
// barbero o el propietario (etapa 4).
// Especificacion: docs/especificaciones/notificaciones.md (Avisos, Criterios NOT-02).
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import type { EstadoCita } from '../../generado/prisma/client';
import {
  type EnvioPushCapturado,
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
  idPrueba,
  limpiarBase,
  POLITICA_ANTICIPO_DE_PRUEBA,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/citas';
const RUTA_TOKEN_PUSH = '/api/v1/usuarios/yo/token-push';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro; su usuario es IDS_PRUEBA.barbero
const ANDRES = IDS_PRUEBA.perfilBarberoOtra; // Norte; su usuario es IDS_PRUEBA.barberoOtra
const CORTE = IDS_PRUEBA.servicioCorte; // 'Corte clasico', 30 min
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const ANA = idPrueba(107);

// Un dispositivo por usuario (Carlos tiene dos y uno inactivo).
const T_CARLOS = 'ExponentPushToken[carlos-1]';
const T_CARLOS_2 = 'ExpoPushToken[carlos-2]';
const T_CARLOS_INACTIVO = 'ExponentPushToken[carlos-viejo]';
const T_CLIENTE = 'ExponentPushToken[cliente]';
const T_ANA = 'ExponentPushToken[ana]';
const T_ANDRES = 'ExponentPushToken[andres]';
const T_PROPIETARIO = 'ExponentPushToken[propietario]';
const T_PROPIETARIA_OTRA = 'ExponentPushToken[propietaria-otra]';

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano. La cita es el martes siguiente.
const GUAYAQUIL = '-05:00';
const AHORA = new Date(`2026-12-01T10:00:00${GUAYAQUIL}`);
const MARTES = '2026-12-08';
const MINUTO = 60_000;
const local = (hora: string, fecha: string = MARTES) => new Date(`${fecha}T${hora}:00${GUAYAQUIL}`);
// "martes 8 dic, 10:00" en la zona de la barberia (D-126): en UTC serian las 15:00.
const TEXTO_CREADA = 'Corte clasico · martes 8 dic, 10:00.';
const TEXTO_CANCELADA = 'Corte clasico · martes 8 dic, 10:00.';
// D-126: todo aviso al cliente sobre una cita nombra la barberia.
const TEXTO_CLIENTE_CONFIRMADA = 'Corte clasico en Barberia Centro · martes 8 dic, 10:00';

let numeroPrueba = 0;
let ip = '10.6.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let numeroClave = 0;
const nuevaClave = () => idPrueba(830_000 + ++numeroClave);

function reservar(cambios: Record<string, unknown> = {}, usuarioId: string = CLIENTE) {
  return request(app)
    .post(RUTA)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send({
      barberiaId: CENTRO,
      servicioId: CORTE,
      barberoId: CARLOS,
      iniciaEn: local('10:00').toISOString(),
      claveIdempotencia: nuevaClave(),
      ...cambios,
    });
}
// Exige 201 primero: si falla, se ve la respuesta y no un TypeError.
async function crear(cambios: Record<string, unknown> = {}, usuarioId: string = CLIENTE) {
  const respuesta = await reservar(cambios, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
  return respuesta.body.datos as { id: string; estado: EstadoCita };
}
const crearEnNorte = (usuarioId: string = CLIENTE) =>
  crear({ barberiaId: NORTE, servicioId: CORTE_NORTE, barberoId: ANDRES }, usuarioId);

function pedirCancelar(id: string, usuarioId: string = CLIENTE) {
  return request(app)
    .patch(`${RUTA}/${id}/cancelar`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send({ motivo: 'No puedo ir' });
}
async function cancelar(id: string, usuarioId: string = CLIENTE) {
  const respuesta = await pedirCancelar(id, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as { id: string; estado: EstadoCita };
}

function pedirToken(metodo: 'put' | 'delete', cuerpo: object, usuarioId: string) {
  return request(app)
    [metodo](RUTA_TOKEN_PUSH)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo);
}

// Cita del cliente con Carlos el martes, creada directo en la base.
async function citaDelCliente(hora = '10:00', clienteId: string = CLIENTE) {
  return crearCitaDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: CARLOS,
    servicioId: CORTE,
    clienteId,
    iniciaEn: local(hora),
  });
}

const avisosA = (token: string) => envio.avisosA(token);
const tipos = (token: string) => avisosA(token).map((aviso) => aviso.datos.tipo);
// Ningun envio debe llegar a esos tokens.
function esperarSinAvisos(...tokens: string[]) {
  for (const token of tokens) expect(avisosA(token), token).toEqual([]);
}
// Los tokens que recibieron algun aviso, sin repetir.
const destinos = () => [...new Set(envio.enviados.flatMap((capturado) => capturado.tokens))].sort();

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroClave = 0;
  numeroPrueba += 1;
  ip = `10.6.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  // Centro (propietario; Carlos) y Norte (propietaria otra; Andres), publicadas; el cliente y Ana.
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  // D-31: cada barbero necesita horario propio para que POST /citas acepte la reserva.
  await crearHorarioDePrueba({ barberiaId: CENTRO, perfilBarberoId: CARLOS });
  await crearHorarioDePrueba({ barberiaId: NORTE, perfilBarberoId: ANDRES });
  for (const [usuarioId, token, activo] of [
    [IDS_PRUEBA.barbero, T_CARLOS, true],
    [IDS_PRUEBA.barbero, T_CARLOS_2, true],
    [IDS_PRUEBA.barbero, T_CARLOS_INACTIVO, false],
    [CLIENTE, T_CLIENTE, true],
    [ANA, T_ANA, true],
    [IDS_PRUEBA.barberoOtra, T_ANDRES, true],
    [IDS_PRUEBA.propietario, T_PROPIETARIO, true],
    [IDS_PRUEBA.propietarioOtra, T_PROPIETARIA_OTRA, true],
  ] as const) {
    await crearDispositivoPushDePrueba({ usuarioId, token, activo });
  }
  instalarEnvioNotificacionesDePrueba();
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
});

describe('E4B.L: el push lleva el id de su fila en la bandeja', () => {
  it('cada push suma notificacionId (la fila del destinatario); la fila guardada no lo repite', async () => {
    const cita = await crear();
    await envio.esperar(
      () => avisosA(T_CARLOS).length > 0 && avisosA(T_CLIENTE).length > 0,
      'CITA_CREADA para Carlos y el cliente',
    );
    for (const [usuarioId, token] of [
      [CLIENTE, T_CLIENTE],
      [IDS_PRUEBA.barbero, T_CARLOS],
    ] as const) {
      const [fila] = await baseDatos.notificacion.findMany({ where: { usuarioId } });
      expect(fila?.datos).toEqual({ tipo: 'CITA_CREADA', citaId: cita.id });
      const capturados = envio.enviados.filter((capturado) => capturado.tokens.includes(token));
      expect(capturados.map((capturado) => capturado.aviso.datos)).toEqual([
        { tipo: 'CITA_CREADA', citaId: cita.id, notificacionId: fila?.id },
      ]);
    }
  });
});

describe('NOT-02: aviso CITA_CREADA con POST /citas', () => {
  it('NOT-02: avisa CITA_CREADA a los dispositivos activos del barbero y a los del cliente, con citaId', async () => {
    const cita = await crear();

    await envio.esperar(
      () => avisosA(T_CARLOS).length > 0 && avisosA(T_CLIENTE).length > 0,
      'CITA_CREADA para Carlos y el cliente',
    );
    for (const token of [T_CARLOS, T_CARLOS_2]) {
      expect(avisosA(token), token).toEqual([
        {
          titulo: 'Nueva cita',
          cuerpo: TEXTO_CREADA,
          datos: { tipo: 'CITA_CREADA', citaId: cita.id },
        },
      ]);
    }
    // D-126: el cliente recibe «Cita confirmada» con la barberia.
    expect(avisosA(T_CLIENTE)).toEqual([
      {
        titulo: 'Cita confirmada',
        cuerpo: TEXTO_CLIENTE_CONFIRMADA,
        datos: { tipo: 'CITA_CREADA', citaId: cita.id },
      },
    ]);
    // Solo los dispositivos activos del barbero y del cliente; ni el inactivo ni terceros.
    expect(destinos()).toEqual([T_CARLOS, T_CARLOS_2, T_CLIENTE].sort());
  });

  it('NOT-02: el texto usa la hora local de la barberia ("martes 8 dic, 10:00", no 15:00 UTC) y un titulo no vacio', async () => {
    await crear();

    await envio.esperar(() => avisosA(T_CARLOS).length > 0, 'CITA_CREADA para Carlos');
    const [aviso] = avisosA(T_CARLOS);
    expect(aviso?.cuerpo).toBe(TEXTO_CREADA);
    expect(aviso?.titulo.trim()).not.toBe('');
  });

  it('NOT-02: datos solo tiene tipo y citaId; ni el aviso ni sus textos llevan telefono ni correo', async () => {
    const cita = await crear();

    await envio.esperar(() => envio.enviados.length >= 2, 'los dos avisos CITA_CREADA');
    for (const { aviso } of envio.enviados) {
      expect(Object.keys(aviso).sort()).toEqual(['cuerpo', 'datos', 'titulo']);
      // E4B.L: el push suma notificacionId (su fila en la bandeja).
      expect(Object.keys(aviso.datos).sort()).toEqual(['citaId', 'notificacionId', 'tipo']);
      expect(aviso.datos).toEqual({
        tipo: 'CITA_CREADA',
        citaId: cita.id,
        notificacionId: expect.any(String),
      });
      const texto = JSON.stringify(aviso);
      expect(texto).not.toContain('0991234567');
      expect(texto).not.toContain('@barberly.test');
    }
  });

  it('RN-NOT-A: el envio ocurre despues del commit: al enviar, la cita ya se lee en la base', async () => {
    envio.alEnviar(({ aviso }) =>
      'citaId' in aviso.datos
        ? baseDatos.cita.findUnique({ where: { id: aviso.datos.citaId } })
        : Promise.resolve(null),
    );

    const cita = await crear();

    await envio.esperar(() => envio.observaciones.length >= 2, 'los dos avisos CITA_CREADA');
    const vistas = await Promise.all(envio.observaciones);
    expect(vistas).toEqual(vistas.map(() => expect.objectContaining({ id: cita.id })));
  });

  it('NOT-02: un cliente sin dispositivos recibe 201 y la cita queda guardada; el barbero recibe su aviso', async () => {
    await baseDatos.dispositivoPush.deleteMany({ where: { usuarioId: CLIENTE } });

    const cita = await crear();

    expect(await baseDatos.cita.findUnique({ where: { id: cita.id } })).not.toBeNull();
    await envio.esperar(() => avisosA(T_CARLOS).length > 0, 'CITA_CREADA para Carlos');
    expect(tipos(T_CARLOS)).toEqual(['CITA_CREADA']);
    expect(destinos()).toEqual([T_CARLOS, T_CARLOS_2].sort());
  });

  it.each(['excepcion', 'rechazo'] as const)(
    'RN-NOT-A: con EnvioNotificaciones fallando (%s) responde 201 y la cita queda guardada',
    async (fallo) => {
      envio.fallar(fallo);

      const respuesta = await reservar();

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
      expect(respuesta.body.datos).toMatchObject({ estado: 'CONFIRMADA' });
      await envio.esperar(() => envio.enviados.length > 0, 'el intento de envio');
      expect(
        await baseDatos.cita.findUnique({ where: { id: respuesta.body.datos.id } }),
      ).toMatchObject({ estado: 'CONFIRMADA', clienteId: CLIENTE });
    },
  );

  it('NOT-02, D-30: un token que Expo marca DeviceNotRegistered queda activo falso; los demas siguen activos', async () => {
    envio.marcarNoRegistrados(T_CARLOS_2);

    await crear();

    await envio.esperar(() => avisosA(T_CARLOS_2).length > 0, 'CITA_CREADA para Carlos');
    let fila = await baseDatos.dispositivoPush.findUniqueOrThrow({ where: { token: T_CARLOS_2 } });
    const limite = Date.now() + 2_000;
    while (fila.activo && Date.now() < limite) {
      await new Promise((resolver) => setTimeout(resolver, 20));
      fila = await baseDatos.dispositivoPush.findUniqueOrThrow({ where: { token: T_CARLOS_2 } });
    }
    expect(fila.activo).toBe(false);
    const activos = await baseDatos.dispositivoPush.findMany({
      where: { token: { in: [T_CARLOS, T_CLIENTE] } },
    });
    expect(activos.map((dispositivo) => dispositivo.activo)).toEqual([true, true]);
  });

  it('aislamiento: una cita en Norte avisa solo a Andres y al cliente; nada a Centro ni a los propietarios', async () => {
    const cita = await crearEnNorte();

    await envio.esperar(
      () => avisosA(T_ANDRES).length > 0 && avisosA(T_CLIENTE).length > 0,
      'CITA_CREADA para Andres y el cliente',
    );
    expect(avisosA(T_ANDRES)).toEqual([
      expect.objectContaining({ datos: { tipo: 'CITA_CREADA', citaId: cita.id } }),
    ]);
    esperarSinAvisos(T_CARLOS, T_CARLOS_2, T_ANA, T_PROPIETARIO, T_PROPIETARIA_OTRA);
  });

  it('aislamiento: la cita de Ana no avisa al cliente (otro usuario)', async () => {
    const cita = await crear({}, ANA);

    await envio.esperar(() => avisosA(T_ANA).length > 0, 'CITA_CREADA para Ana');
    expect(avisosA(T_ANA)).toEqual([
      expect.objectContaining({ datos: { tipo: 'CITA_CREADA', citaId: cita.id } }),
    ]);
    esperarSinAvisos(T_CLIENTE, T_ANDRES, T_PROPIETARIO, T_PROPIETARIA_OTRA);
  });

  it('NOT-03, D-30: si Ana registra el token del cliente, el cliente ya no recibe avisos en ese dispositivo', async () => {
    const respuesta = await pedirToken('put', { token: T_CLIENTE, plataforma: 'ANDROID' }, ANA);
    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);

    await crear();

    await envio.esperar(() => avisosA(T_CARLOS).length > 0, 'CITA_CREADA para Carlos');
    esperarSinAvisos(T_CLIENTE);
  });

  it('NOT-03: tras DELETE del token, el cliente no recibe mas avisos en ese dispositivo', async () => {
    const respuesta = await pedirToken('delete', { token: T_CLIENTE }, CLIENTE);
    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);

    await crear();

    await envio.esperar(() => avisosA(T_CARLOS).length > 0, 'CITA_CREADA para Carlos');
    esperarSinAvisos(T_CLIENTE);
  });
});

describe('NOT-02, RN-NOT-B: aviso CITA_CANCELADA con PATCH /citas/:id/cancelar', () => {
  it('RN-NOT-B: cuando cancela el cliente, avisa CITA_CANCELADA al barbero y no al cliente', async () => {
    const { id } = await citaDelCliente();

    await cancelar(id);

    await envio.esperar(() => avisosA(T_CARLOS).length > 0, 'CITA_CANCELADA para Carlos');
    for (const token of [T_CARLOS, T_CARLOS_2]) {
      expect(avisosA(token), token).toEqual([
        {
          titulo: expect.any(String),
          cuerpo: TEXTO_CANCELADA,
          datos: { tipo: 'CITA_CANCELADA', citaId: id },
        },
      ]);
    }
    esperarSinAvisos(T_CLIENTE, T_CARLOS_INACTIVO, T_ANA, T_PROPIETARIO, T_ANDRES);
  });

  it('RN-NOT-A: el aviso de cancelacion se envia despues del commit: la cita ya se lee CANCELADA', async () => {
    const { id } = await citaDelCliente();
    envio.alEnviar(({ aviso }) =>
      'citaId' in aviso.datos
        ? baseDatos.cita.findUnique({ where: { id: aviso.datos.citaId } })
        : Promise.resolve(null),
    );

    await cancelar(id);

    await envio.esperar(() => envio.observaciones.length > 0, 'CITA_CANCELADA para Carlos');
    for (const vista of await Promise.all(envio.observaciones)) {
      expect(vista).toMatchObject({ id, estado: 'CANCELADA', canceladaPorId: CLIENTE });
    }
  });

  it.each(['excepcion', 'rechazo'] as const)(
    'RN-NOT-A: con EnvioNotificaciones fallando (%s) responde 200 y la cita queda CANCELADA',
    async (fallo) => {
      const { id } = await citaDelCliente();
      envio.fallar(fallo);

      const respuesta = await pedirCancelar(id);

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
      expect(respuesta.body.datos).toMatchObject({ id, estado: 'CANCELADA' });
      await envio.esperar(() => envio.enviados.length > 0, 'el intento de envio');
      expect(await baseDatos.cita.findUniqueOrThrow({ where: { id } })).toMatchObject({
        estado: 'CANCELADA',
        canceladaPorId: CLIENTE,
      });
    },
  );

  it('aislamiento: cancelar una cita en Norte avisa solo a Andres', async () => {
    const { id } = await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      servicioId: CORTE_NORTE,
      clienteId: CLIENTE,
      iniciaEn: local('10:00'),
    });

    await cancelar(id);

    await envio.esperar(() => avisosA(T_ANDRES).length > 0, 'CITA_CANCELADA para Andres');
    expect(tipos(T_ANDRES)).toEqual(['CITA_CANCELADA']);
    esperarSinAvisos(T_CLIENTE, T_CARLOS, T_CARLOS_2, T_PROPIETARIO, T_PROPIETARIA_OTRA, T_ANA);
  });

  it('aislamiento: una cancelacion rechazada (cita ajena → 404) no avisa a nadie', async () => {
    const { id } = await citaDelCliente('10:00', ANA);

    const respuesta = await pedirCancelar(id, CLIENTE);

    expect(respuesta.status).toBe(404);
    expect(respuesta.body.error.codigo).toBe('NO_ENCONTRADO');
    await envio.esperarSilencio();
    // Control: la ruta y el envio existen (si no, esta prueba pasaria sin implementar nada).
    await cancelar((await citaDelCliente('15:00')).id);
    await envio.esperar(() => envio.enviados.length > 0, 'el aviso del control');
    expect(
      envio.enviados.every(
        (capturado: EnvioPushCapturado) =>
          !('citaId' in capturado.aviso.datos) || capturado.aviso.datos.citaId !== id,
      ),
    ).toBe(true);
    esperarSinAvisos(T_ANA);
  });
});

describe('NOT-02, RN-34: la PENDIENTE vencida que POST /citas cancela avisa al cliente y al barbero', () => {
  it('RN-34, NOT-02: avisa CITA_CANCELADA a Ana y a Carlos (el sistema no excluye a nadie) y CITA_CREADA a Carlos y al cliente', async () => {
    const vencida = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: ANA,
      iniciaEn: local('10:00'),
      estado: 'PENDIENTE',
      anticipoVenceEn: new Date(AHORA.getTime() - MINUTO),
      politicaAnticipo: POLITICA_ANTICIPO_DE_PRUEBA,
    });

    const nueva = await crear();

    await envio.esperar(
      () =>
        avisosA(T_CARLOS).length >= 1 && avisosA(T_ANA).length > 0 && avisosA(T_CLIENTE).length > 0,
      'Tu reserva venció para Ana y CITA_CREADA para Carlos y el cliente',
    );
    // D-126: una reserva que nunca se confirmó avisa solo a su cliente («Tu reserva venció»); el
    // barbero no se entera. La creada nueva (sin anticipo) avisa a Carlos y al cliente.
    expect(avisosA(T_ANA)).toEqual([
      {
        titulo: 'Tu reserva venció',
        cuerpo: `No recibimos el anticipo a tiempo. ${TEXTO_CLIENTE_CONFIRMADA}.`,
        datos: { tipo: 'CITA_CANCELADA', citaId: vencida.id },
      },
    ]);
    expect(avisosA(T_CLIENTE)).toEqual([
      {
        titulo: 'Cita confirmada',
        cuerpo: TEXTO_CLIENTE_CONFIRMADA,
        datos: { tipo: 'CITA_CREADA', citaId: nueva.id },
      },
    ]);
    for (const token of [T_CARLOS, T_CARLOS_2]) {
      expect(avisosA(token), token).toEqual([
        {
          titulo: 'Nueva cita',
          cuerpo: TEXTO_CREADA,
          datos: { tipo: 'CITA_CREADA', citaId: nueva.id },
        },
      ]);
    }
    esperarSinAvisos(T_CARLOS_INACTIVO, T_PROPIETARIO, T_ANDRES, T_PROPIETARIA_OTRA);
  });

  it('RN-34, RN-NOT-A: el aviso de la vencida sale tras el commit: ya se lee CANCELADA por el Sistema', async () => {
    const vencida = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: ANA,
      iniciaEn: local('10:00'),
      estado: 'PENDIENTE',
      anticipoVenceEn: new Date(AHORA.getTime() - MINUTO),
      politicaAnticipo: POLITICA_ANTICIPO_DE_PRUEBA,
    });
    envio.alEnviar(({ aviso }) =>
      'citaId' in aviso.datos
        ? baseDatos.cita.findUnique({ where: { id: aviso.datos.citaId } })
        : Promise.resolve(null),
    );

    await crear();

    await envio.esperar(() => avisosA(T_ANA).length > 0, 'CITA_CANCELADA para Ana');
    const vistas = await Promise.all(envio.observaciones);
    expect(vistas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: vencida.id, estado: 'CANCELADA', canceladaPorId: null }),
      ]),
    );
  });

  it('RN-34: una PENDIENTE vigente no se cancela ni se avisa como cancelada', async () => {
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: ANA,
      iniciaEn: local('10:00'),
      estado: 'PENDIENTE',
      anticipoVenceEn: new Date(AHORA.getTime() + 10 * MINUTO),
      politicaAnticipo: POLITICA_ANTICIPO_DE_PRUEBA,
    });

    // Otra hora para que la reserva no choque con la vigente.
    await crear({ iniciaEn: local('15:00').toISOString() });

    await envio.esperar(() => avisosA(T_CARLOS).length > 0, 'CITA_CREADA para Carlos');
    expect(tipos(T_CARLOS)).toEqual(['CITA_CREADA']);
    esperarSinAvisos(T_ANA);
  });
});
