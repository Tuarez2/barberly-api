// Editar un bloqueo, PATCH /barberias/:id/bloqueos/:bloqueoId (D-80, T8.41, AGE-08, RN-10, RN-26,
// RN-AGE-B, D-41, D-42, PO-06). Solo el propietario; mismas validaciones que al crear.
// Especificacion: docs/especificaciones/agenda.md, seccion E4B.L.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearBloqueoDePrueba,
  crearCitaDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  idPrueba,
  escenarioBase,
  IDS_PRUEBA,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/barberias';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const ANDRES = IDS_PRUEBA.perfilBarberoOtra;
const CORTE = IDS_PRUEBA.servicioCorte;
const PROPIETARIO = IDS_PRUEBA.propietario;
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const MIERCOLES = '2026-12-02';
const iso = (hora: string, fecha: string = MIERCOLES) =>
  new Date(`${fecha}T${hora}:00-05:00`).toISOString();

let numeroPrueba = 0;
let ip = '10.8.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

function editar(
  bloqueoId: string,
  cuerpo: Record<string, unknown>,
  usuarioId: string = PROPIETARIO,
  barberiaId: string = CENTRO,
) {
  return request(app)
    .patch(`${RUTA}/${barberiaId}/bloqueos/${bloqueoId}`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo);
}
function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error.codigo).toBe(codigo);
}
const bloqueo = (
  opciones: {
    inicio?: string;
    fin?: string;
    perfilBarberoId?: string | null;
    barberiaId?: string;
    estado?: 'APROBADO' | 'PENDIENTE';
  } = {},
) =>
  crearBloqueoDePrueba({
    barberiaId: opciones.barberiaId ?? CENTRO,
    perfilBarberoId: opciones.perfilBarberoId === undefined ? CARLOS : opciones.perfilBarberoId,
    iniciaEn: new Date(opciones.inicio ?? iso('14:00')),
    terminaEn: new Date(opciones.fin ?? iso('15:00')),
    motivo: 'Tramite',
    estado: opciones.estado,
  });
const enBase = (id: string) => baseDatos.bloqueo.findUniqueOrThrow({ where: { id } });
const auditorias = (entidadId: string) =>
  baseDatos.registroAuditoria.findMany({ where: { entidadId }, orderBy: { creadoEn: 'asc' } });

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.8.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  await escenarioBase();
  await crearHorarioDePrueba({ barberiaId: CENTRO, perfilBarberoId: CARLOS });
  await crearHorarioDePrueba({ barberiaId: NORTE, perfilBarberoId: ANDRES });
  fijarAhora(new Date('2026-12-01T08:00:00-05:00'));
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
});

describe('D-80: el propietario edita un bloqueo', () => {
  it('cambia el rango y el motivo, conserva estado y barbero, y audita BLOQUEO_EDITADO', async () => {
    const pendiente = await bloqueo({ estado: 'PENDIENTE' });
    const respuesta = await editar(pendiente.id, {
      iniciaEn: iso('14:30'),
      terminaEn: iso('15:00'),
      motivo: '  Banco  ',
    });
    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.datos).toEqual({
      id: pendiente.id,
      barberoId: CARLOS,
      iniciaEn: iso('14:30'),
      terminaEn: iso('15:00'),
      motivo: 'Banco',
      estado: 'PENDIENTE',
    });
    const [auditoria] = await auditorias(pendiente.id);
    expect(auditoria).toMatchObject({
      accion: 'BLOQUEO_EDITADO',
      actorId: PROPIETARIO,
      antes: { iniciaEn: iso('14:00'), terminaEn: iso('15:00'), motivo: 'Tramite' },
      despues: { iniciaEn: iso('14:30'), terminaEn: iso('15:00'), motivo: 'Banco' },
    });
  });

  it('un solo extremo se valida contra el otro guardado; motivo null lo borra', async () => {
    const aprobado = await bloqueo();
    esperarError(await editar(aprobado.id, { terminaEn: iso('13:00') }), 422, 'DATOS_INVALIDOS');
    const respuesta = await editar(aprobado.id, { terminaEn: iso('16:00'), motivo: null });
    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.datos).toMatchObject({
      iniciaEn: iso('14:00'),
      terminaEn: iso('16:00'),
      motivo: null,
      estado: 'APROBADO',
    });
  });

  it('RN-AGE-B: un rango nuevo que tapa una cita activa responde HORARIO_OCUPADO y no cambia nada', async () => {
    const aprobado = await bloqueo();
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: new Date(iso('15:00')),
    });
    const respuesta = await editar(aprobado.id, {
      iniciaEn: iso('14:30'),
      terminaEn: iso('15:30'),
    });
    esperarError(respuesta, 409, 'HORARIO_OCUPADO');
    expect(respuesta.body.error.detalles).toEqual([
      expect.objectContaining({ id: cita.id, iniciaEn: iso('15:00') }),
    ]);
    const fila = await enBase(aprobado.id);
    expect(fila.iniciaEn.toISOString()).toBe(iso('14:00'));
    expect(fila.terminaEn.toISOString()).toBe(iso('15:00'));
    expect(await auditorias(aprobado.id)).toEqual([]);
    // Termina justo cuando empieza la cita: no se solapan (RN-04).
    const contiguo = await editar(aprobado.id, { iniciaEn: iso('14:30'), terminaEn: iso('15:00') });
    expect(contiguo.status, JSON.stringify(contiguo.body)).toBe(200);
  });

  it('un cierre de toda la barberia revisa las citas de todos los barberos', async () => {
    const cierre = await bloqueo({ perfilBarberoId: null });
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: new Date(iso('16:00')),
    });
    esperarError(await editar(cierre.id, { terminaEn: iso('17:00') }), 409, 'HORARIO_OCUPADO');
  });

  it('HORARIO_PASADO si el inicio nuevo ya paso; RN-10 y campos: DATOS_INVALIDOS', async () => {
    const aprobado = await bloqueo();
    esperarError(
      await editar(aprobado.id, { iniciaEn: iso('07:00', '2026-12-01') }),
      422,
      'HORARIO_PASADO',
    );
    esperarError(await editar(aprobado.id, { iniciaEn: iso('14:10') }), 422, 'DATOS_INVALIDOS');
    esperarError(await editar(aprobado.id, {}), 422, 'DATOS_INVALIDOS');
    esperarError(await editar(aprobado.id, { barberoId: ANDRES }), 422, 'DATOS_INVALIDOS');
    esperarError(await editar(aprobado.id, { estado: 'APROBADO' }), 422, 'DATOS_INVALIDOS');
  });

  it('PO-06, D-41: barbero: ACCESO_DENEGADO; otra barberia o inexistente: NO_ENCONTRADO; sin sesion: 401', async () => {
    const aprobado = await bloqueo();
    const cuerpo = { motivo: 'Otro' };
    esperarError(await editar(aprobado.id, cuerpo, USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
    esperarError(await editar(aprobado.id, cuerpo, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
    const deNorte = await bloqueo({ barberiaId: NORTE, perfilBarberoId: ANDRES });
    esperarError(await editar(deNorte.id, cuerpo), 404, 'NO_ENCONTRADO');
    esperarError(
      await editar('00000000-0000-4000-8000-000000000999', cuerpo),
      404,
      'NO_ENCONTRADO',
    );
    esperarError(await editar('no-es-uuid', cuerpo), 404, 'NO_ENCONTRADO');
    const sinSesion = await request(app)
      .patch(`${RUTA}/${CENTRO}/bloqueos/${aprobado.id}`)
      .set('X-Forwarded-For', ip)
      .send(cuerpo);
    esperarError(sinSesion, 401, 'AUTENTICACION_REQUERIDA');
    expect((await enBase(aprobado.id)).motivo).toBe('Tramite');
  });

  it('bloqueo en curso: se alarga sin HORARIO_PASADO aunque su inicio ya paso; el fin no puede quedar en el pasado', async () => {
    // Hoy 07:00 a 09:00; ahora son las 08:00.
    const enCurso = await bloqueo({
      inicio: iso('07:00', '2026-12-01'),
      fin: iso('09:00', '2026-12-01'),
    });
    const alargado = await editar(enCurso.id, { terminaEn: iso('10:00', '2026-12-01') });
    expect(alargado.status, JSON.stringify(alargado.body)).toBe(200);
    esperarError(
      await editar(enCurso.id, { terminaEn: iso('07:45', '2026-12-01') }),
      422,
      'HORARIO_PASADO',
    );
  });

  it('solo el motivo: no revisa citas; motivo vacio queda null', async () => {
    // Una cita que el bloqueo ya tapaba (p. ej. creada antes del bloqueo por el propietario).
    const aprobado = await bloqueo();
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: new Date(iso('14:30')),
    });
    const respuesta = await editar(aprobado.id, { motivo: '' });
    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.datos.motivo).toBeNull();
  });

  it('RN-AGE-B: no cuentan las citas que el rango anterior ya tapaba; si las nuevas', async () => {
    const aprobado = await bloqueo();
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: new Date(iso('14:30')),
    });
    const alargado = await editar(aprobado.id, { terminaEn: iso('15:30') });
    expect(alargado.status, JSON.stringify(alargado.body)).toBe(200);
    const nueva = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: new Date(iso('16:00')),
    });
    const respuesta = await editar(aprobado.id, { terminaEn: iso('16:30') });
    esperarError(respuesta, 409, 'HORARIO_OCUPADO');
    expect(respuesta.body.error.detalles.map((c: { id: string }) => c.id)).toEqual([nueva.id]);
  });

  it('RN-26, RN-11: PATCH que alarga y POST /citas en el hueco nuevo a la vez: gana uno solo', async () => {
    const cliente = idPrueba(640);
    await crearUsuarioDePrueba({
      id: cliente,
      nombre: 'Cliente',
      correo: 'carrera-edicion@barberly.test',
    });
    for (let vuelta = 0; vuelta < 3; vuelta += 1) {
      const aprobado = await bloqueo({ inicio: iso('14:00'), fin: iso('15:00') });
      const [edicion, cita] = await Promise.all([
        editar(aprobado.id, { terminaEn: iso('16:00') }),
        request(app)
          .post('/api/v1/citas')
          .set('X-Forwarded-For', ip)
          .set(cabeceraDePrueba(tokenDePrueba(cliente)))
          .send({
            barberiaId: CENTRO,
            servicioId: CORTE,
            barberoId: CARLOS,
            iniciaEn: iso('15:15'),
            claveIdempotencia: idPrueba(820_000 + vuelta),
          }),
      ]);
      const detalle = JSON.stringify([edicion.status, edicion.body, cita.status, cita.body]);
      if (edicion.status === 200) {
        expect(cita.status, detalle).toBe(409);
      } else {
        expect(edicion.body.error?.codigo, detalle).toBe('HORARIO_OCUPADO');
        expect(cita.status, detalle).toBe(201);
      }
      await baseDatos.cita.deleteMany({});
      await baseDatos.bloqueo.deleteMany({});
    }
  });
});
