// Servicios que ofrece cada barbero (T2.6, ADM-03, RN-23, PO-06, PO-07).
// Especificacion: docs/especificaciones/administracion.md (Contratos: PATCH /personal/:membresiaId;
// Criterio ADM-03, RN-23; Decisiones menores).
// - PATCH /barberias/:id/personal/:membresiaId { serviciosIds, ... } reemplaza el conjunto de
//   ServicioBarbero (admite []). Todos deben ser servicios de la barberia (activos o inactivos); si
//   alguno no existe o pertenece a otra barberia: 404 NO_ENCONTRADO y no aplica ningun cambio.
// - No aplica a propietarios ni a membresias sin PerfilBarbero (INVITADO o INACTIVO sin perfil):
//   422 DATOS_INVALIDOS. UUID repetidos o invalidos: 422 DATOS_INVALIDOS.
// - El recalculo de `publicada` llega con T2.7 (estas pruebas no afirman nada sobre `publicada`).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { reiniciarLimites } from '../../compartido/limites';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarEnvioNotificacionesDePrueba,
  instalarEnvioNotificacionesDePrueba,
} from '../../pruebas/envio-notificaciones';
import {
  crearBarberoDePrueba,
  crearCitaDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/barberias';
const CENTRO = IDS_PRUEBA.barberia;
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro: tiene [CORTE, BARBA] en escenarioBase
const CORTE = IDS_PRUEBA.servicioCorte;
const BARBA = IDS_PRUEBA.servicioBarba;
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const PROPIETARIO = IDS_PRUEBA.propietario;
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const CLIENTE = IDS_PRUEBA.cliente;

// Personal y servicios extra de Centro.
const USUARIO_LUIS = idPrueba(111); // BARBERO ACTIVO con solo [CORTE]
const LUIS = idPrueba(305);
const USUARIO_DIEGO = idPrueba(112); // BARBERO INVITADO sin perfil
const MEMBRESIA_DIEGO = idPrueba(611);
const USUARIO_MARIO = idPrueba(113); // BARBERO INACTIVO con PerfilBarbero
const MARIO = idPrueba(306);
const USUARIO_ERNESTO = idPrueba(114); // BARBERO INACTIVO sin perfil
const MEMBRESIA_ERNESTO = idPrueba(612);
const SERVICIO_INACTIVO = idPrueba(411);

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el año.
const HOY = '2026-12-01';
const MANANA = '2026-12-02';

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00-05:00`);
}

function editar(
  membresiaId: string,
  cuerpo: unknown,
  usuarioId: string = PROPIETARIO,
  barberiaId: string = CENTRO,
) {
  return request(app)
    .patch(`${RUTA}/${barberiaId}/personal/${membresiaId}`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo as object);
}

async function membresiaDe(usuarioId: string, barberiaId: string = CENTRO): Promise<string> {
  const fila = await baseDatos.membresia.findUniqueOrThrow({
    where: { usuarioId_barberiaId: { usuarioId, barberiaId } },
    select: { id: true },
  });
  return fila.id;
}

async function serviciosEnBase(perfilBarberoId: string): Promise<string[]> {
  const filas = await baseDatos.servicioBarbero.findMany({
    where: { perfilBarberoId },
    orderBy: { servicioId: 'asc' },
    select: { servicioId: true },
  });
  return filas.map((fila) => fila.servicioId);
}

beforeEach(async () => {
  await limpiarBase();
  reiniciarLimites();
  instalarEnvioNotificacionesDePrueba();
  fijarAhora(local(HOY, '10:00'));
  await escenarioBase();

  // Servicio inactivo en Centro para verificar que ADM-03 acepta activos o inactivos de la barberia.
  await baseDatos.servicio.create({
    data: {
      id: SERVICIO_INACTIVO,
      barberiaId: CENTRO,
      nombre: 'Tinte clasico',
      precio: '15.00',
      duracionMinutos: 45,
      activo: false,
    },
  });

  // Luis: barbero ACTIVO en Centro que inicialmente ofrece solo CORTE y tiene horario.
  await crearUsuarioDePrueba({
    id: USUARIO_LUIS,
    nombre: 'Luis Gomez',
    correo: 'luis@centro.test',
  });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_LUIS,
    barberiaId: CENTRO,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE],
  });
  await crearHorarioDePrueba({ barberiaId: CENTRO, perfilBarberoId: LUIS });

  // Diego: barbero INVITADO sin PerfilBarbero.
  await crearUsuarioDePrueba({
    id: USUARIO_DIEGO,
    nombre: 'Diego Ruiz',
    correo: 'diego@centro.test',
  });
  await baseDatos.membresia.create({
    data: {
      id: MEMBRESIA_DIEGO,
      usuarioId: USUARIO_DIEGO,
      barberiaId: CENTRO,
      rol: 'BARBERO',
      estado: 'INVITADO',
    },
  });

  // Mario: barbero INACTIVO con PerfilBarbero y sin servicios.
  await crearUsuarioDePrueba({
    id: USUARIO_MARIO,
    nombre: 'Mario Vega',
    correo: 'mario@centro.test',
  });
  const { membresia: membresiaMario } = await crearBarberoDePrueba({
    usuarioId: USUARIO_MARIO,
    barberiaId: CENTRO,
    perfilId: MARIO,
    nombreVisible: 'Mario',
    servicioIds: [],
  });
  await baseDatos.membresia.update({
    where: { id: membresiaMario.id },
    data: { estado: 'INACTIVO' },
  });

  // Ernesto: barbero INACTIVO sin PerfilBarbero (rechazo su invitacion).
  await crearUsuarioDePrueba({
    id: USUARIO_ERNESTO,
    nombre: 'Ernesto Cruz',
    correo: 'ernesto@centro.test',
  });
  await baseDatos.membresia.create({
    data: {
      id: MEMBRESIA_ERNESTO,
      usuarioId: USUARIO_ERNESTO,
      barberiaId: CENTRO,
      rol: 'BARBERO',
      estado: 'INACTIVO',
    },
  });
});

afterEach(() => {
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('ADM-03, RN-23: PATCH /barberias/:id/personal/:membresiaId con serviciosIds', () => {
  it('ADM-03: dado un barbero con [CORTE], al enviar [CORTE, BARBA] ofrece ambos y audita PERSONAL_EDITADO', async () => {
    const membresiaLuis = await membresiaDe(USUARIO_LUIS);

    const respuesta = await editar(membresiaLuis, { serviciosIds: [BARBA, CORTE] });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.barbero.servicios).toEqual([CORTE, BARBA]);
    expect(await serviciosEnBase(LUIS)).toEqual([CORTE, BARBA]);

    const auditoria = await baseDatos.registroAuditoria.findFirstOrThrow({
      where: { accion: 'PERSONAL_EDITADO', entidadId: membresiaLuis },
    });
    expect(auditoria.antes).toEqual({ serviciosIds: [CORTE] });
    expect(auditoria.despues).toEqual({ serviciosIds: [CORTE, BARBA] });
  });

  it('ADM-03: reemplaza el conjunto completo y [] quita todos los servicios', async () => {
    const membresiaLuis = await membresiaDe(USUARIO_LUIS);

    const soloBarba = await editar(membresiaLuis, { serviciosIds: [BARBA] });
    expect(soloBarba.status).toBe(200);
    expect(soloBarba.body.datos.barbero.servicios).toEqual([BARBA]);
    expect(await serviciosEnBase(LUIS)).toEqual([BARBA]);

    const vacio = await editar(membresiaLuis, { serviciosIds: [] });
    expect(vacio.status).toBe(200);
    expect(vacio.body.datos.barbero.servicios).toEqual([]);
    expect(await serviciosEnBase(LUIS)).toEqual([]);
  });

  it('ADM-03: acepta servicios inactivos de la propia barberia y UUIDs en mayusculas', async () => {
    const membresiaLuis = await membresiaDe(USUARIO_LUIS);

    const respuesta = await editar(membresiaLuis, {
      serviciosIds: [CORTE.toUpperCase(), SERVICIO_INACTIVO.toUpperCase()],
    });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.barbero.servicios).toEqual([CORTE, SERVICIO_INACTIVO]);
    expect(await serviciosEnBase(LUIS)).toEqual([CORTE, SERVICIO_INACTIVO]);
  });

  it('ADM-03: combina serviciosIds con reactivacion, permiso de horario y nombreVisible en una peticion', async () => {
    const membresiaMario = await membresiaDe(USUARIO_MARIO);

    const respuesta = await editar(membresiaMario, {
      estado: 'ACTIVO',
      serviciosIds: [CORTE, BARBA],
      puedeEditarHorario: true,
      nombreVisible: 'Mario V.',
    });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.estado).toBe('ACTIVO');
    expect(respuesta.body.datos.barbero).toMatchObject({
      id: MARIO,
      nombreVisible: 'Mario V.',
      puedeEditarHorario: true,
      servicios: [CORTE, BARBA],
    });
    expect(await serviciosEnBase(MARIO)).toEqual([CORTE, BARBA]);

    const auditoria = await baseDatos.registroAuditoria.findFirstOrThrow({
      where: { accion: 'PERSONAL_EDITADO', entidadId: membresiaMario },
    });
    expect(auditoria.antes).toEqual({
      estado: 'INACTIVO',
      puedeEditarHorario: false,
      nombreVisible: 'Mario',
      serviciosIds: [],
    });
    expect(auditoria.despues).toEqual({
      estado: 'ACTIVO',
      puedeEditarHorario: true,
      nombreVisible: 'Mario V.',
      serviciosIds: [CORTE, BARBA],
    });
  });

  it('ADM-03: quitar un servicio al barbero con cita futura de ese servicio no cancela ni altera la cita', async () => {
    const membresiaLuis = await membresiaDe(USUARIO_LUIS);
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: CLIENTE,
      perfilBarberoId: LUIS,
      servicioId: CORTE,
      iniciaEn: local(MANANA, '11:00'),
      estado: 'CONFIRMADA',
    });

    const respuesta = await editar(membresiaLuis, { serviciosIds: [BARBA] });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.barbero.servicios).toEqual([BARBA]);
    const citaEnBase = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } });
    expect(citaEnBase.estado).toBe('CONFIRMADA');
  });

  it('RN-23: asignar y quitar servicios actualiza de inmediato GET /barberos, disponibilidad y POST /citas', async () => {
    const membresiaLuis = await membresiaDe(USUARIO_LUIS);

    // Antes: Luis solo ofrece CORTE, asi que reservar BARBA con el da SERVICIO_NO_OFRECIDO.
    const reservaAntes = await request(app)
      .post('/api/v1/citas')
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .send({
        barberiaId: CENTRO,
        servicioId: BARBA,
        barberoId: LUIS,
        iniciaEn: local(MANANA, '11:00').toISOString(),
        claveIdempotencia: idPrueba(910),
      });
    expect(reservaAntes.status).toBe(422);
    expect(reservaAntes.body.error.codigo).toBe('SERVICIO_NO_OFRECIDO');

    // Asignar [CORTE, BARBA]: ahora GET /barberos incluye BARBA en Luis y POST /citas responde 201.
    const asignar = await editar(membresiaLuis, { serviciosIds: [CORTE, BARBA] });
    expect(asignar.status).toBe(200);

    const barberosConBarba = await request(app)
      .get(`${RUTA}/${CENTRO}/barberos`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(barberosConBarba.status).toBe(200);
    const luisConBarba = barberosConBarba.body.datos.find((b: { id: string }) => b.id === LUIS);
    expect(luisConBarba.servicios).toEqual(expect.arrayContaining([CORTE, BARBA]));

    const reservaConBarba = await request(app)
      .post('/api/v1/citas')
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .send({
        barberiaId: CENTRO,
        servicioId: BARBA,
        barberoId: LUIS,
        iniciaEn: local(MANANA, '11:00').toISOString(),
        claveIdempotencia: idPrueba(911),
      });
    expect(reservaConBarba.status).toBe(201);

    // Quitar BARBA: desaparece de sus servicios en GET /barberos y disponibilidad da SERVICIO_NO_OFRECIDO.
    const quitar = await editar(membresiaLuis, { serviciosIds: [CORTE] });
    expect(quitar.status).toBe(200);

    const barberosSinBarba = await request(app)
      .get(`${RUTA}/${CENTRO}/barberos`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(barberosSinBarba.status).toBe(200);
    const luisSinBarba = barberosSinBarba.body.datos.find((b: { id: string }) => b.id === LUIS);
    expect(luisSinBarba.servicios).toEqual([CORTE]);

    const disponibilidad = await request(app)
      .get(`${RUTA}/${CENTRO}/disponibilidad`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .query({ servicioId: BARBA, barberoId: LUIS, fecha: MANANA });
    expect(disponibilidad.status).toBe(422);
    expect(disponibilidad.body.error.codigo).toBe('SERVICIO_NO_OFRECIDO');
  });

  describe('servicios inexistentes o de otra barberia (404 NO_ENCONTRADO)', () => {
    it('ADM-03, PO-06: servicio de otra barberia responde NO_ENCONTRADO y no cambia nada ni audita', async () => {
      const membresiaLuis = await membresiaDe(USUARIO_LUIS);

      const respuesta = await editar(membresiaLuis, {
        serviciosIds: [CORTE, CORTE_NORTE],
        nombreVisible: 'No deberia guardarse',
      });

      expect(respuesta.status).toBe(404);
      expect(respuesta.body.error.codigo).toBe('NO_ENCONTRADO');
      expect(await serviciosEnBase(LUIS)).toEqual([CORTE]);
      const perfil = await baseDatos.perfilBarbero.findUniqueOrThrow({ where: { id: LUIS } });
      expect(perfil.nombreVisible).toBe('Luis');
      expect(
        await baseDatos.registroAuditoria.count({ where: { accion: 'PERSONAL_EDITADO' } }),
      ).toBe(0);
    });

    it('ADM-03: servicio inexistente responde NO_ENCONTRADO y mantiene los servicios previos', async () => {
      const membresiaLuis = await membresiaDe(USUARIO_LUIS);

      const respuesta = await editar(membresiaLuis, { serviciosIds: [idPrueba(999)] });

      expect(respuesta.status).toBe(404);
      expect(respuesta.body.error.codigo).toBe('NO_ENCONTRADO');
      expect(await serviciosEnBase(LUIS)).toEqual([CORTE]);
    });
  });

  describe('validaciones y atomicidad', () => {
    it('serviciosIds en una membresia PROPIETARIO responde 422 DATOS_INVALIDOS', async () => {
      const membresiaProp = await membresiaDe(PROPIETARIO);

      const respuesta = await editar(membresiaProp, { serviciosIds: [CORTE] });

      expect(respuesta.status).toBe(422);
      expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
      expect(respuesta.body.error.detalles).toEqual(
        expect.arrayContaining([expect.objectContaining({ campo: 'serviciosIds' })]),
      );
    });

    it('serviciosIds en INVITADO (sin perfil o ex barbero reinvitado) o INACTIVO sin perfil responde 422 DATOS_INVALIDOS', async () => {
      // Diego: INVITADO sin perfil.
      const sobreInvitado = await editar(MEMBRESIA_DIEGO, { serviciosIds: [CORTE] });
      expect(sobreInvitado.status).toBe(422);
      expect(sobreInvitado.body.error.codigo).toBe('DATOS_INVALIDOS');

      // Ernesto: INACTIVO sin perfil.
      const sobreInactivoSinPerfil = await editar(MEMBRESIA_ERNESTO, { serviciosIds: [CORTE] });
      expect(sobreInactivoSinPerfil.status).toBe(422);
      expect(sobreInactivoSinPerfil.body.error.codigo).toBe('DATOS_INVALIDOS');

      // Mario (ex barbero con PerfilBarbero) reinvitado → vuelve a INVITADO; no acepta serviciosIds.
      const membresiaMario = await membresiaDe(USUARIO_MARIO);
      await baseDatos.membresia.update({
        where: { id: membresiaMario },
        data: { estado: 'INVITADO' },
      });
      const sobreReinvitado = await editar(membresiaMario, { serviciosIds: [CORTE] });
      expect(sobreReinvitado.status).toBe(422);
      expect(sobreReinvitado.body.error.codigo).toBe('DATOS_INVALIDOS');
      expect(await serviciosEnBase(MARIO)).toEqual([]);
    });

    it.each([
      ['UUID repetido', [CORTE, CORTE]],
      ['UUID repetido con distinta caja', [CORTE, CORTE.toUpperCase()]],
      ['elemento que no es UUID', ['no-es-uuid']],
      ['texto en vez de arreglo', CORTE],
      ['nulo', null],
    ])('rechaza serviciosIds (%s) con 422 DATOS_INVALIDOS', async (_caso, serviciosIds) => {
      const membresiaLuis = await membresiaDe(USUARIO_LUIS);

      const respuesta = await editar(membresiaLuis, { serviciosIds });

      expect(respuesta.status).toBe(422);
      expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
      expect(await serviciosEnBase(LUIS)).toEqual([CORTE]);
    });

    it('RN-25: si falla desactivar por BARBERO_CON_CITAS, tampoco aplica serviciosIds', async () => {
      const membresiaCarlos = await membresiaDe(USUARIO_CARLOS);
      await crearCitaDePrueba({
        barberiaId: CENTRO,
        clienteId: CLIENTE,
        perfilBarberoId: CARLOS,
        servicioId: CORTE,
        iniciaEn: local(MANANA, '10:00'),
        estado: 'CONFIRMADA',
      });

      const respuesta = await editar(membresiaCarlos, { estado: 'INACTIVO', serviciosIds: [] });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.error.codigo).toBe('BARBERO_CON_CITAS');
      expect(await serviciosEnBase(CARLOS)).toEqual([CORTE, BARBA]);
    });
  });

  describe('autorizacion y aislamiento (PO-06, PO-07)', () => {
    it('PO-06: propietario de otra barberia recibe 404 NO_ENCONTRADO', async () => {
      const membresiaLuis = await membresiaDe(USUARIO_LUIS);

      const respuesta = await editar(membresiaLuis, { serviciosIds: [BARBA] }, PROPIETARIA_NORTE);

      expect(respuesta.status).toBe(404);
      expect(respuesta.body.error.codigo).toBe('NO_ENCONTRADO');
      expect(await serviciosEnBase(LUIS)).toEqual([CORTE]);
    });

    it('PO-07: un barbero recibe 403 ACCESO_DENEGADO, un cliente 404 y sin token 401', async () => {
      const membresiaLuis = await membresiaDe(USUARIO_LUIS);

      const comoBarbero = await editar(membresiaLuis, { serviciosIds: [BARBA] }, USUARIO_CARLOS);
      expect(comoBarbero.status).toBe(403);
      expect(comoBarbero.body.error.codigo).toBe('ACCESO_DENEGADO');

      const comoCliente = await editar(membresiaLuis, { serviciosIds: [BARBA] }, CLIENTE);
      expect(comoCliente.status).toBe(404);
      expect(comoCliente.body.error.codigo).toBe('NO_ENCONTRADO');

      const sinToken = await request(app)
        .patch(`${RUTA}/${CENTRO}/personal/${membresiaLuis}`)
        .send({ serviciosIds: [BARBA] });
      expect(sinToken.status).toBe(401);
      expect(sinToken.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');

      expect(await serviciosEnBase(LUIS)).toEqual([CORTE]);
    });
  });
});
