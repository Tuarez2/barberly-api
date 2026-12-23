// Bloqueos con aprobacion del propietario (O1, D-80, T8.40, AGE-08, AGE-09, RN-26, D-41, PO-06):
// modoBloqueos en PATCH /barberias/:id/reglas, estado del bloqueo, aprobar y rechazar con sus
// avisos, y aprobacion automatica al volver a "Avisarme".
// Especificacion: docs/especificaciones/agenda.md, seccion E4B.L.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba as envio,
  instalarEnvioNotificacionesDePrueba,
} from '../../pruebas/envio-notificaciones';
import {
  crearBloqueoDePrueba,
  crearDispositivoPushDePrueba,
  crearHorarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import { esperarAvisosBloqueoEnCurso, rangoLocal } from '../notificaciones/servicio';

const RUTA = '/api/v1/barberias';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro
const ANDRES = IDS_PRUEBA.perfilBarberoOtra; // Norte
const CORTE = IDS_PRUEBA.servicioCorte;
const CLIENTE = IDS_PRUEBA.cliente;
const PROPIETARIO = IDS_PRUEBA.propietario; // Centro
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;

const T_CARLOS = 'ExponentPushToken[carlos]';
const T_PROPIETARIO = 'ExponentPushToken[propietario]';
const T_PROPIETARIA_NORTE = 'ExponentPushToken[propietaria-norte]';

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const MIERCOLES = '2026-12-02';
const iso = (hora: string, fecha: string = MIERCOLES) =>
  new Date(`${fecha}T${hora}:00-05:00`).toISOString();
const RANGO = { iniciaEn: iso('14:00'), terminaEn: iso('15:00') };

let numeroPrueba = 0;
let ip = '10.7.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

interface Bloqueo {
  id: string;
  barberoId: string | null;
  iniciaEn: string;
  terminaEn: string;
  motivo: string | null;
  estado: 'APROBADO' | 'PENDIENTE';
}

const conToken = (prueba: request.Test, usuarioId: string) =>
  prueba.set('X-Forwarded-For', ip).set(cabeceraDePrueba(tokenDePrueba(usuarioId)));

function bloquear(datos: Record<string, unknown> = RANGO, usuarioId: string = USUARIO_CARLOS) {
  return conToken(request(app).post(`${RUTA}/${CENTRO}/bloqueos`).send(datos), usuarioId);
}
async function crear(datos: Record<string, unknown> = RANGO, usuarioId: string = USUARIO_CARLOS) {
  const respuesta = await bloquear(datos, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
  return respuesta.body.datos as Bloqueo;
}
function accion(
  bloqueoId: string,
  nombre: 'aprobar' | 'rechazar',
  usuarioId: string = PROPIETARIO,
  barberiaId: string = CENTRO,
) {
  return conToken(
    request(app).post(`${RUTA}/${barberiaId}/bloqueos/${bloqueoId}/${nombre}`).send({}),
    usuarioId,
  );
}
function cambiarModo(modoBloqueos: unknown, usuarioId: string = PROPIETARIO) {
  return conToken(request(app).patch(`${RUTA}/${CENTRO}/reglas`).send({ modoBloqueos }), usuarioId);
}
async function fijarModo(modo: 'AVISAR' | 'APROBAR') {
  const respuesta = await cambiarModo(modo);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  expect(respuesta.body.datos.modoBloqueos).toBe(modo);
}
function listar(consulta: Record<string, string>, usuarioId: string = PROPIETARIO) {
  return conToken(request(app).get(`${RUTA}/${CENTRO}/bloqueos`).query(consulta), usuarioId);
}
async function horariosDeCarlos(): Promise<string[]> {
  const respuesta = await conToken(
    request(app)
      .get(`${RUTA}/${CENTRO}/disponibilidad`)
      .query({ servicioId: CORTE, barberoId: CARLOS, fecha: MIERCOLES }),
    CLIENTE,
  );
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos.horarios.map((h: { iniciaEn: string }) => h.iniciaEn);
}
function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error.codigo).toBe(codigo);
}
const pendienteEnBase = (perfilBarberoId: string | null = CARLOS, barberiaId: string = CENTRO) =>
  crearBloqueoDePrueba({
    barberiaId,
    perfilBarberoId,
    iniciaEn: new Date(RANGO.iniciaEn),
    terminaEn: new Date(RANGO.terminaEn),
    estado: 'PENDIENTE',
  });
const tipos = (token: string) => envio.avisosA(token).map((aviso) => aviso.datos.tipo);
const auditorias = (entidadId: string) =>
  baseDatos.registroAuditoria.findMany({ where: { entidadId }, orderBy: { creadoEn: 'asc' } });

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.7.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  await escenarioBase();
  await crearHorarioDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: CARLOS,
    inicioPausa: '13:00',
    finPausa: '13:30',
  });
  await crearHorarioDePrueba({ barberiaId: NORTE, perfilBarberoId: ANDRES });
  for (const [usuarioId, token] of [
    [USUARIO_CARLOS, T_CARLOS],
    [PROPIETARIO, T_PROPIETARIO],
    [PROPIETARIA_NORTE, T_PROPIETARIA_NORTE],
  ] as const) {
    await crearDispositivoPushDePrueba({ usuarioId, token });
  }
  instalarEnvioNotificacionesDePrueba();
  fijarAhora(new Date('2026-12-01T08:00:00-05:00'));
});

afterEach(() => {
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
});

describe('D-80: modoBloqueos en las reglas de la barberia', () => {
  it('por defecto es AVISAR y el propietario lo cambia a APROBAR', async () => {
    // El personal ACTIVO ve las reglas completas en GET /barberias/:id (asi la app sabe el modo).
    const actuales = await conToken(request(app).get(`${RUTA}/${CENTRO}`), USUARIO_CARLOS);
    expect(actuales.status, JSON.stringify(actuales.body)).toBe(200);
    expect(actuales.body.datos.reglas.modoBloqueos).toBe('AVISAR');
    await fijarModo('APROBAR');
  });

  it('valor desconocido: DATOS_INVALIDOS; barbero: ACCESO_DENEGADO', async () => {
    esperarError(await cambiarModo('SIEMPRE'), 422, 'DATOS_INVALIDOS');
    esperarError(await cambiarModo('APROBAR', USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
  });
});

describe('D-80: modo AVISAR', () => {
  it('el bloqueo del barbero nace APROBADO y el propietario recibe BLOQUEO_CREADO solo en la bandeja del panel (D-84)', async () => {
    const bloqueo = await crear();
    expect(bloqueo.estado).toBe('APROBADO');
    await esperarAvisosBloqueoEnCurso();
    // D-84: BLOQUEO_CREADO va solo a la bandeja del panel (barberiaId presente), sin push por Expo.
    expect(tipos(T_PROPIETARIO)).toEqual([]);
    expect(tipos(T_CARLOS)).toEqual([]);
    expect(tipos(T_PROPIETARIA_NORTE)).toEqual([]);
    const bandeja = await baseDatos.notificacion.findMany({ where: { usuarioId: PROPIETARIO } });
    expect(bandeja).toHaveLength(1);
    expect(bandeja[0]).toMatchObject({
      tipo: 'BLOQUEO_CREADO',
      barberiaId: CENTRO,
      cuerpo: expect.stringContaining('Carlos'),
      datos: {
        tipo: 'BLOQUEO_CREADO',
        barberiaId: CENTRO,
        bloqueoId: bloqueo.id,
      },
    });
  });

  it('el bloqueo que crea el propietario nace APROBADO y no genera aviso', async () => {
    const bloqueo = await crear({ ...RANGO, barberoId: CARLOS }, PROPIETARIO);
    expect(bloqueo.estado).toBe('APROBADO');
    await envio.esperar(() => true, 'ningun aviso');
    expect(envio.enviados).toEqual([]);
  });
});

describe('D-80: modo APROBAR', () => {
  beforeEach(() => fijarModo('APROBAR'));

  it('el bloqueo del barbero queda PENDIENTE, ocupa el horario y avisa BLOQUEO_POR_APROBAR', async () => {
    const bloqueo = await crear();
    expect(bloqueo.estado).toBe('PENDIENTE');
    const horarios = await horariosDeCarlos();
    expect(horarios).not.toContain(iso('14:00'));
    expect(horarios).not.toContain(iso('14:30'));
    expect(horarios).toContain(iso('15:00'));
    await envio.esperar(() => tipos(T_PROPIETARIO).length > 0, 'BLOQUEO_POR_APROBAR');
    expect(tipos(T_PROPIETARIO)).toEqual(['BLOQUEO_POR_APROBAR']);
    expect(tipos(T_CARLOS)).toEqual([]);
  });

  it('GET ?estado=PENDIENTE lista solo los pendientes y meta.total los cuenta', async () => {
    const pendiente = await crear();
    await crear(
      { iniciaEn: iso('16:00'), terminaEn: iso('17:00'), barberoId: CARLOS },
      PROPIETARIO,
    );
    const respuesta = await listar({ estado: 'PENDIENTE' });
    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.datos.map((b: Bloqueo) => b.id)).toEqual([pendiente.id]);
    expect(respuesta.body.meta.total).toBe(1);
    esperarError(await listar({ estado: 'RECHAZADO' }), 422, 'DATOS_INVALIDOS');
  });

  it('aprobar lo deja APROBADO, audita y no avisa; aprobar otra vez: TRANSICION_INVALIDA', async () => {
    const bloqueo = await crear();
    await envio.esperar(() => tipos(T_PROPIETARIO).length > 0, 'BLOQUEO_POR_APROBAR');
    const respuesta = await accion(bloqueo.id, 'aprobar');
    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.datos).toMatchObject({ id: bloqueo.id, estado: 'APROBADO' });
    expect((await auditorias(bloqueo.id)).map((a) => a.accion)).toEqual([
      'BLOQUEO_CREADO',
      'BLOQUEO_APROBADO',
    ]);
    await envio.esperar(() => true, 'sin aviso al aprobar');
    expect(tipos(T_CARLOS)).toEqual([]);
    esperarError(await accion(bloqueo.id, 'aprobar'), 409, 'TRANSICION_INVALIDA');
  });

  it('rechazar borra el bloqueo, libera el horario, audita y avisa BLOQUEO_RECHAZADO al barbero', async () => {
    const bloqueo = await crear();
    const respuesta = await accion(bloqueo.id, 'rechazar');
    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);
    expect(await baseDatos.bloqueo.findUnique({ where: { id: bloqueo.id } })).toBeNull();
    expect(await horariosDeCarlos()).toContain(iso('14:00'));
    expect((await auditorias(bloqueo.id)).map((a) => a.accion)).toEqual([
      'BLOQUEO_CREADO',
      'BLOQUEO_RECHAZADO',
    ]);
    await envio.esperar(() => tipos(T_CARLOS).length > 0, 'BLOQUEO_RECHAZADO');
    expect(envio.avisosA(T_CARLOS)).toEqual([
      {
        titulo: expect.any(String),
        cuerpo: expect.any(String),
        datos: expect.objectContaining({
          tipo: 'BLOQUEO_RECHAZADO',
          barberiaId: CENTRO,
          bloqueoId: bloqueo.id,
        }),
      },
    ]);
  });

  it('rechazar un bloqueo APROBADO: TRANSICION_INVALIDA y sigue', async () => {
    const aprobado = await crear({ ...RANGO, barberoId: CARLOS }, PROPIETARIO);
    esperarError(await accion(aprobado.id, 'rechazar'), 409, 'TRANSICION_INVALIDA');
    expect(await baseDatos.bloqueo.findUnique({ where: { id: aprobado.id } })).not.toBeNull();
  });

  it('PO-06, D-41: barbero que aprueba o rechaza: ACCESO_DENEGADO; otra barberia o inexistente: NO_ENCONTRADO', async () => {
    const bloqueo = await crear();
    esperarError(await accion(bloqueo.id, 'aprobar', USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
    esperarError(await accion(bloqueo.id, 'rechazar', USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
    esperarError(await accion(bloqueo.id, 'aprobar', PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
    const enNorte = await pendienteEnBase(ANDRES, NORTE);
    esperarError(await accion(enNorte.id, 'aprobar'), 404, 'NO_ENCONTRADO');
    esperarError(
      await accion('00000000-0000-4000-8000-000000000999', 'rechazar'),
      404,
      'NO_ENCONTRADO',
    );
    esperarError(await accion('no-es-uuid', 'aprobar'), 404, 'NO_ENCONTRADO');
    const sinToken = await request(app)
      .post(`${RUTA}/${CENTRO}/bloqueos/${bloqueo.id}/aprobar`)
      .set('X-Forwarded-For', ip);
    esperarError(sinToken, 401, 'AUTENTICACION_REQUERIDA');
  });

  it('volver a AVISAR aprueba todos los pendientes con una auditoria por cada uno', async () => {
    const uno = await pendienteEnBase();
    const dos = await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      iniciaEn: new Date(iso('16:00')),
      terminaEn: new Date(iso('17:00')),
      estado: 'PENDIENTE',
    });
    const deNorte = await pendienteEnBase(ANDRES, NORTE);
    await fijarModo('AVISAR');
    const estados = await baseDatos.bloqueo.findMany({
      where: { id: { in: [uno.id, dos.id, deNorte.id] } },
      select: { id: true, estado: true },
    });
    expect(Object.fromEntries(estados.map((b) => [b.id, b.estado]))).toEqual({
      [uno.id]: 'APROBADO',
      [dos.id]: 'APROBADO',
      [deNorte.id]: 'PENDIENTE',
    });
    for (const id of [uno.id, dos.id]) {
      expect((await auditorias(id)).map((a) => a.accion)).toEqual(['BLOQUEO_APROBADO']);
    }
  });

  it('aprobar y rechazar a la vez: pasa uno solo, el otro TRANSICION_INVALIDA y hay una sola decision auditada', async () => {
    const bloqueo = await crear();
    const respuestas = await Promise.all([
      accion(bloqueo.id, 'aprobar'),
      accion(bloqueo.id, 'rechazar'),
    ]);
    const estados = respuestas.map((respuesta) => respuesta.status).sort();
    expect([
      [200, 409],
      [204, 409],
    ]).toContainEqual(estados);
    const decisiones = (await auditorias(bloqueo.id)).filter((a) => a.accion !== 'BLOQUEO_CREADO');
    expect(decisiones).toHaveLength(1);
  });

  it('volver a AVISAR mientras se rechaza un pendiente: sin auditoria de aprobacion de una fila borrada', async () => {
    const bloqueo = await pendienteEnBase();
    const [rechazo, cambio] = await Promise.all([
      accion(bloqueo.id, 'rechazar'),
      cambiarModo('AVISAR'),
    ]);
    expect(cambio.status, JSON.stringify(cambio.body)).toBe(200);
    const fila = await baseDatos.bloqueo.findUnique({ where: { id: bloqueo.id } });
    const acciones = (await auditorias(bloqueo.id)).map((a) => a.accion);
    if (rechazo.status === 204) {
      expect(fila).toBeNull();
      expect(acciones).toEqual(['BLOQUEO_RECHAZADO']);
    } else {
      esperarError(rechazo, 409, 'TRANSICION_INVALIDA');
      expect(fila?.estado).toBe('APROBADO');
      expect(acciones).toEqual(['BLOQUEO_APROBADO']);
    }
  });
});

describe('D-113 (T10.135): texto rangoLocal en avisos de bloqueos', () => {
  const guayaquil = 'America/Guayaquil';
  const madrid = 'Europe/Madrid'; // UTC+1 en diciembre, distinta de UTC y de Guayaquil
  const fechaUtc = (fecha: string, hora: string, desfase = '-05:00') =>
    new Date(`${fecha}T${hora}:00${desfase}`);

  it('formatea todos los casos en la zona horaria de la barberia (America/Guayaquil)', () => {
    // 1. Un dia completo: lunes 28 dic 00:00 a martes 29 dic 00:00
    expect(
      rangoLocal(fechaUtc('2026-12-28', '00:00'), fechaUtc('2026-12-29', '00:00'), guayaquil),
    ).toBe('lunes 28 dic, día completo');

    // 2. Varios dias completos: lunes 28 dic 00:00 a lunes 4 ene 00:00
    expect(
      rangoLocal(fechaUtc('2026-12-28', '00:00'), fechaUtc('2027-01-04', '00:00'), guayaquil),
    ).toBe('lunes 28 dic a domingo 3 ene');

    // 3. Desde una hora hasta medianoche de otro dia: mie 23 dic 14:15 a lunes 28 dic 00:00
    expect(
      rangoLocal(fechaUtc('2026-12-23', '14:15'), fechaUtc('2026-12-28', '00:00'), guayaquil),
    ).toBe('miércoles 23 dic, 14:15 a domingo 27 dic');

    // 4. Mismo dia sin medianoche: lunes 28 dic 14:00 a 15:00
    expect(
      rangoLocal(fechaUtc('2026-12-28', '14:00'), fechaUtc('2026-12-28', '15:00'), guayaquil),
    ).toBe('lunes 28 dic, 14:00 a 15:00');

    // 5. Mismo dia terminando en la medianoche siguiente: viernes 4 dic 12:00 a sab 5 dic 00:00
    expect(
      rangoLocal(fechaUtc('2026-12-04', '12:00'), fechaUtc('2026-12-05', '00:00'), guayaquil),
    ).toBe('viernes 4 dic, 12:00 a 24:00');

    // 6. Termina otro dia a hora no medianoche (empezando a una hora): sab 5 dic 09:00 a domingo 6 dic 09:00
    expect(
      rangoLocal(fechaUtc('2026-12-05', '09:00'), fechaUtc('2026-12-06', '09:00'), guayaquil),
    ).toBe('sábado 5 dic, 09:00 a domingo 6 dic, 09:00');

    // 7. Empieza en medianoche y termina otro dia a hora no medianoche: sab 5 dic 00:00 a domingo 6 dic 09:00
    expect(
      rangoLocal(fechaUtc('2026-12-05', '00:00'), fechaUtc('2026-12-06', '09:00'), guayaquil),
    ).toBe('sábado 5 dic, 00:00 a domingo 6 dic, 09:00');
  });

  it('usa la zona horaria de la barberia (Europe/Madrid) en los avisos al propietario y al barbero', async () => {
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { zonaHoraria: madrid },
    });
    await baseDatos.perfilBarbero.update({
      where: { id: CARLOS },
      data: { puedeEditarHorario: true },
    });
    await fijarModo('APROBAR');

    const casos: { iniciaEn: string; terminaEn: string; esperado: string }[] = [
      {
        iniciaEn: fechaUtc('2026-12-28', '00:00', '+01:00').toISOString(),
        terminaEn: fechaUtc('2026-12-29', '00:00', '+01:00').toISOString(),
        esperado: 'lunes 28 dic, día completo',
      },
      {
        iniciaEn: fechaUtc('2026-12-23', '14:15', '+01:00').toISOString(),
        terminaEn: fechaUtc('2026-12-28', '00:00', '+01:00').toISOString(),
        esperado: 'miércoles 23 dic, 14:15 a domingo 27 dic',
      },
      {
        iniciaEn: fechaUtc('2026-12-04', '12:00', '+01:00').toISOString(),
        terminaEn: fechaUtc('2026-12-05', '00:00', '+01:00').toISOString(),
        esperado: 'viernes 4 dic, 12:00 a 24:00',
      },
      {
        iniciaEn: fechaUtc('2026-12-28', '14:00', '+01:00').toISOString(),
        terminaEn: fechaUtc('2026-12-28', '15:00', '+01:00').toISOString(),
        esperado: 'lunes 28 dic, 14:00 a 15:00',
      },
      {
        iniciaEn: fechaUtc('2026-12-05', '00:00', '+01:00').toISOString(),
        terminaEn: fechaUtc('2026-12-06', '09:00', '+01:00').toISOString(),
        esperado: 'sábado 5 dic, 00:00 a domingo 6 dic, 09:00',
      },
      {
        iniciaEn: fechaUtc('2026-12-28', '00:00', '+01:00').toISOString(),
        terminaEn: fechaUtc('2027-01-04', '00:00', '+01:00').toISOString(),
        esperado: 'lunes 28 dic a domingo 3 ene',
      },
    ];

    let bloqueoRechazableId = '';
    for (const caso of casos) {
      const creado = await crear({ iniciaEn: caso.iniciaEn, terminaEn: caso.terminaEn });
      if (caso.esperado === 'lunes 28 dic a domingo 3 ene') {
        bloqueoRechazableId = creado.id;
      }
      // RN-AGE-C (T10.142): los casos comparten fechas para probar los formatos de rangoLocal,
      // así que limpiamos los bloqueos previos antes del siguiente caso (salvo el que se rechaza).
      if (creado.id !== bloqueoRechazableId) {
        await baseDatos.bloqueo.delete({ where: { id: creado.id } });
      }
    }
    await esperarAvisosBloqueoEnCurso();

    const cuerposPropietario = envio.avisosA(T_PROPIETARIO).map((aviso) => aviso.cuerpo);
    for (const caso of casos) {
      expect(cuerposPropietario).toContain(
        `Carlos pide bloquear ${caso.esperado}. Apruébalo o recházalo en el panel.`,
      );
    }

    const rechazo = await accion(bloqueoRechazableId, 'rechazar');
    expect(rechazo.status).toBe(204);
    await esperarAvisosBloqueoEnCurso();

    expect(envio.avisosA(T_CARLOS).map((aviso) => aviso.cuerpo)).toContain(
      'Tu bloqueo del lunes 28 dic a domingo 3 ene no fue aprobado. Ese horario vuelve a estar disponible.',
    );
  });
});
