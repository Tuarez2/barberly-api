// O6 "Cambiar el servicio de una cita" — PATCH /api/v1/citas/:id/servicio (E4D.H, T10.36, T10.37,
// D-83, D-105, RN-02, RN-03, RN-04, RN-13, RN-16, RN-23, RN-34, RN-36, RN-CS-A, RN-CS-B, §11.7).
import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba,
  instalarEnvioNotificacionesDePrueba,
} from '../../pruebas/envio-notificaciones';
import {
  crearBarberoDePrueba,
  crearCitaDePrueba,
  crearDispositivoPushDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import { ofrecerHorariosLiberados } from '../../tareas/ofrecer-horarios-liberados';

const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const PROPIETARIO = IDS_PRUEBA.propietario;
const PROPIETARIO_NORTE = IDS_PRUEBA.propietarioOtra;
const BARBERO = IDS_PRUEBA.barbero;
const PERFIL_BARBERO = IDS_PRUEBA.perfilBarbero;
const PERFIL_BARBERO_NORTE = IDS_PRUEBA.perfilBarberoOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const SERVICIO_CORTE = IDS_PRUEBA.servicioCorte; // $10.00, 30 min
const SERVICIO_BARBA = IDS_PRUEBA.servicioBarba; // $5.00, 15 min
const SERVICIO_OTRA = IDS_PRUEBA.servicioOtra;

// Martes 2026-12-08 10:00 America/Guayaquil (15:00 UTC); horario 09:00-19:00, pausa 13:00-14:00.
const INICIO_CITA = new Date('2026-12-08T15:00:00.000Z');
// 2 horas exactas antes (minutosMinCancelacion = 120): 2026-12-08 08:00 local (13:00 UTC).
const LIMITE_EXACTO = new Date('2026-12-08T13:00:00.000Z');

const SERVICIO_LARGO = idPrueba(490); // $18.00, 60 min (ofrecido por Carlos)
const SERVICIO_NO_OFRECIDO = idPrueba(491); // $12.00, 30 min (NO asignado a Carlos)
const SERVICIO_INACTIVO = idPrueba(492); // $12.00, 30 min (activo: false)
const OTRO_CLIENTE = idPrueba(190);
const OTRO_BARBERO_USUARIO = idPrueba(191);

const TOKEN_BARBERO = 'ExponentPushToken[barbero-o6]';
const TOKEN_CLIENTE = 'ExponentPushToken[cliente-o6]';
const TOKEN_PROPIETARIO = 'ExponentPushToken[propietario-o6]';

function cambiarServicio(citaId: string, cuerpo: Record<string, unknown>, usuarioId = CLIENTE) {
  return request(app)
    .patch(`/api/v1/citas/${citaId}/servicio`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo);
}

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  fijarAhora(new Date('2026-12-08T12:00:00.000Z')); // 3 h antes
  instalarEnvioNotificacionesDePrueba();

  // Horario propio del barbero Carlos para martes (diaSemana = 2): 09:00-19:00, pausa 13:00-14:00.
  await crearHorarioDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: PERFIL_BARBERO,
    dias: [2],
    horaApertura: '09:00',
    horaCierre: '19:00',
    inicioPausa: '13:00',
    finPausa: '14:00',
  });

  await baseDatos.servicio.createMany({
    data: [
      {
        id: SERVICIO_LARGO,
        barberiaId: CENTRO,
        nombre: 'Corte y barba completa',
        precio: '18.00',
        duracionMinutos: 60,
        activo: true,
      },
      {
        id: SERVICIO_NO_OFRECIDO,
        barberiaId: CENTRO,
        nombre: 'Tinte capilar',
        precio: '12.00',
        duracionMinutos: 30,
        activo: true,
      },
      {
        id: SERVICIO_INACTIVO,
        barberiaId: CENTRO,
        nombre: 'Servicio retirado',
        precio: '12.00',
        duracionMinutos: 30,
        activo: false,
      },
    ],
  });
  await baseDatos.servicioBarbero.createMany({
    data: [
      { barberiaId: CENTRO, perfilBarberoId: PERFIL_BARBERO, servicioId: SERVICIO_LARGO },
      { barberiaId: CENTRO, perfilBarberoId: PERFIL_BARBERO, servicioId: SERVICIO_INACTIVO },
    ],
  });

  await crearDispositivoPushDePrueba({ usuarioId: BARBERO, token: TOKEN_BARBERO });
  await crearDispositivoPushDePrueba({ usuarioId: CLIENTE, token: TOKEN_CLIENTE });
  await crearDispositivoPushDePrueba({ usuarioId: PROPIETARIO, token: TOKEN_PROPIETARIO });
});

afterEach(() => {
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  await limpiarBase();
});

describe('O6 — Plazo RN-13, precio/duración congelados, notas/foto, auditoría y avisos', () => {
  it('permite al cliente en el límite exacto de RN-13, conserva notas/foto, audita y avisa solo al barbero', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: CLIENTE,
      perfilBarberoId: PERFIL_BARBERO,
      servicioId: SERVICIO_CORTE,
      iniciaEn: INICIO_CITA,
      estado: 'CONFIRMADA',
      archivoFotoReferencia: `citas/${idPrueba(999)}/ref.jpg`,
    });
    await baseDatos.cita.update({
      where: { id: cita.id },
      data: { notas: 'Laterales bien bajos' },
    });

    // Exactamente en el limite (120 min antes): permitido.
    fijarAhora(LIMITE_EXACTO);
    const res = await cambiarServicio(cita.id, { servicioId: SERVICIO_LARGO }, CLIENTE);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.datos).toMatchObject({
      id: cita.id,
      estado: 'CONFIRMADA',
      precioReserva: '18.00',
      duracionReserva: 60,
      iniciaEn: INICIO_CITA.toISOString(),
      terminaEn: '2026-12-08T16:00:00.000Z',
      notas: 'Laterales bien bajos',
      servicio: { id: SERVICIO_LARGO, nombre: 'Corte y barba completa' },
    });

    // Foto de referencia y notas intactas en BD.
    const enBd = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } });
    expect(enBd.archivoFotoReferencia).toBe(`citas/${idPrueba(999)}/ref.jpg`);
    expect(enBd.notas).toBe('Laterales bien bajos');

    // RN-03: editar el precio del servicio despues no cambia el precio congelado de la cita.
    await baseDatos.servicio.update({
      where: { id: SERVICIO_LARGO },
      data: { precio: '25.00', duracionMinutos: 75 },
    });
    const congelada = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } });
    expect(congelada.precioReserva.toFixed(2)).toBe('18.00');
    expect(congelada.duracionReserva).toBe(60);

    // Auditoria §11.7 con antes y despues.
    const auditoria = await baseDatos.registroAuditoria.findFirst({
      where: { entidadId: cita.id, accion: 'CITA_SERVICIO_CAMBIADO' },
    });
    expect(auditoria).not.toBeNull();
    expect(auditoria?.antes).toMatchObject({
      servicioId: SERVICIO_CORTE,
      precioReserva: '8.00',
      duracionReserva: 30,
      terminaEn: '2026-12-08T15:30:00.000Z',
    });
    expect(auditoria?.despues).toMatchObject({
      servicioId: SERVICIO_LARGO,
      precioReserva: '18.00',
      duracionReserva: 60,
      terminaEn: '2026-12-08T16:00:00.000Z',
    });

    // Push al barbero (y nunca al cliente que hizo el cambio).
    await envioNotificacionesDePrueba.esperar(
      () => envioNotificacionesDePrueba.avisosA(TOKEN_BARBERO).length === 1,
      'aviso al barbero',
    );
    expect(envioNotificacionesDePrueba.avisosA(TOKEN_BARBERO)[0]?.datos).toEqual({
      tipo: 'CITA_SERVICIO_CAMBIADO',
      citaId: cita.id,
    });
    expect(envioNotificacionesDePrueba.avisosA(TOKEN_CLIENTE)).toHaveLength(0);
  });

  it('rechaza al cliente 1 segundo después del límite RN-13 con CANCELACION_TARDIA y teléfono', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: CLIENTE,
      perfilBarberoId: PERFIL_BARBERO,
      servicioId: SERVICIO_CORTE,
      iniciaEn: INICIO_CITA,
      estado: 'CONFIRMADA',
    });

    fijarAhora(new Date(LIMITE_EXACTO.getTime() + 1_000));
    const res = await cambiarServicio(cita.id, { servicioId: SERVICIO_BARBA }, CLIENTE);
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('CANCELACION_TARDIA');
    expect(res.body.error.detalles).toEqual({ telefono: '042345678' });
  });
});

describe('O6 — Validaciones de servicio, estados (PENDIENTE/finales) y aislamiento', () => {
  it('rechaza servicio no ofrecido (422), inactivo (409), mismo servicio (422) y de otra barbería (404)', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: CLIENTE,
      perfilBarberoId: PERFIL_BARBERO,
      servicioId: SERVICIO_CORTE,
      iniciaEn: INICIO_CITA,
      estado: 'CONFIRMADA',
    });

    const noOfrecido = await cambiarServicio(cita.id, { servicioId: SERVICIO_NO_OFRECIDO });
    expect(noOfrecido.status).toBe(422);
    expect(noOfrecido.body.error.codigo).toBe('SERVICIO_NO_OFRECIDO');

    const inactivo = await cambiarServicio(cita.id, { servicioId: SERVICIO_INACTIVO });
    expect(inactivo.status).toBe(409);
    expect(inactivo.body.error.codigo).toBe('RECURSO_INACTIVO');

    const mismo = await cambiarServicio(cita.id, { servicioId: SERVICIO_CORTE });
    expect(mismo.status).toBe(422);
    expect(mismo.body.error.codigo).toBe('DATOS_INVALIDOS');

    const otraBarberia = await cambiarServicio(cita.id, { servicioId: SERVICIO_OTRA });
    expect(otraBarberia.status).toBe(404);
    expect(otraBarberia.body.error.codigo).toBe('NO_ENCONTRADO');
  });

  it('rechaza PENDIENTE (Ajuste A) y estados finales con TRANSICION_INVALIDA tanto para cliente como personal', async () => {
    for (const estado of ['PENDIENTE', 'COMPLETADA', 'CANCELADA', 'AUSENTE'] as const) {
      const cita = await crearCitaDePrueba({
        barberiaId: CENTRO,
        clienteId: CLIENTE,
        perfilBarberoId: PERFIL_BARBERO,
        servicioId: SERVICIO_CORTE,
        iniciaEn: INICIO_CITA,
        estado,
        anticipoVenceEn: estado === 'PENDIENTE' ? new Date('2026-12-08T12:30:00.000Z') : null,
      });

      for (const actor of [CLIENTE, BARBERO, PROPIETARIO]) {
        const res = await cambiarServicio(cita.id, { servicioId: SERVICIO_BARBA }, actor);
        expect(res.status, `estado=${estado} actor=${actor}`).toBe(409);
        expect(res.body.error.codigo).toBe('TRANSICION_INVALIDA');
      }
    }
  });

  it('responde 404 NO_ENCONTRADO a otra barbería, otro barbero no asignado y otro cliente', async () => {
    await crearUsuarioDePrueba({
      id: OTRO_CLIENTE,
      nombre: 'Otro Cliente',
      correo: 'otro-cliente-o6@barberly.test',
    });
    await crearUsuarioDePrueba({
      id: OTRO_BARBERO_USUARIO,
      nombre: 'Segundo Barbero',
      correo: 'segundo-barbero-o6@barberly.test',
    });
    await crearBarberoDePrueba({
      usuarioId: OTRO_BARBERO_USUARIO,
      barberiaId: CENTRO,
      servicioIds: [SERVICIO_CORTE, SERVICIO_BARBA],
    });

    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: CLIENTE,
      perfilBarberoId: PERFIL_BARBERO,
      servicioId: SERVICIO_CORTE,
      iniciaEn: INICIO_CITA,
      estado: 'CONFIRMADA',
    });

    for (const intruso of [PROPIETARIO_NORTE, OTRO_BARBERO_USUARIO, OTRO_CLIENTE]) {
      const res = await cambiarServicio(cita.id, { servicioId: SERVICIO_BARBA }, intruso);
      expect(res.status).toBe(404);
      expect(res.body.error.codigo).toBe('NO_ENCONTRADO');
    }
  });
});

describe('O6 — Anticipo (RN-36), personal fuera de plazo, choques, concurrencia y lista de espera', () => {
  it('rechaza si anticipo aprobado > nuevo precio y permite si anticipo <= nuevo precio descontándolo del final', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: CLIENTE,
      perfilBarberoId: PERFIL_BARBERO,
      servicioId: SERVICIO_CORTE, // $10.00
      iniciaEn: INICIO_CITA,
      estado: 'CONFIRMADA',
    });
    await baseDatos.pago.create({
      data: {
        citaId: cita.id,
        barberiaId: CENTRO,
        tipo: 'ANTICIPO',
        metodo: 'TARJETA',
        monto: '7.00',
        estado: 'APROBADO',
      },
    });

    // Barba vale $5.00 < $7.00 de anticipo -> ANTICIPO_SUPERA_PRECIO 409.
    const supera = await cambiarServicio(cita.id, { servicioId: SERVICIO_BARBA }, CLIENTE);
    expect(supera.status).toBe(409);
    expect(supera.body.error.codigo).toBe('ANTICIPO_SUPERA_PRECIO');
    expect(supera.body.error.detalles).toEqual({
      anticipoPagado: '7.00',
      precioNuevo: '5.00',
    });

    // Corte y barba vale $18.00 >= $7.00 -> 200, sin nuevo anticipo, montoSugerido = 18 - 7 = 11.00.
    const ok = await cambiarServicio(cita.id, { servicioId: SERVICIO_LARGO }, CLIENTE);
    expect(ok.status).toBe(200);
    expect(ok.body.datos.precioReserva).toBe('18.00');
    expect(await baseDatos.pago.count({ where: { citaId: cita.id, tipo: 'ANTICIPO' } })).toBe(1);

    const detallePersonal = await request(app)
      .get(`/api/v1/citas/${cita.id}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));
    expect(detallePersonal.status).toBe(200);
    expect(detallePersonal.body.datos.anticipoPagado).toBe('7.00');
    expect(detallePersonal.body.datos.montoSugerido).toBe('11.00');
  });

  it('permite al barbero asignado y al propietario fuera de plazo y con cita ya iniciada, avisando a las partes', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: CLIENTE,
      perfilBarberoId: PERFIL_BARBERO,
      servicioId: SERVICIO_CORTE,
      iniciaEn: INICIO_CITA,
      estado: 'CONFIRMADA',
    });

    // 10 minutos despues de iniciada la cita (fuera de plazo del cliente, aun CONFIRMADA).
    fijarAhora(new Date(INICIO_CITA.getTime() + 10 * 60_000));

    // Barbero asignado cambia a servicio largo -> 200 y avisa al cliente (no a si mismo).
    const porBarbero = await cambiarServicio(cita.id, { servicioId: SERVICIO_LARGO }, BARBERO);
    expect(porBarbero.status, JSON.stringify(porBarbero.body)).toBe(200);
    await envioNotificacionesDePrueba.esperar(
      () => envioNotificacionesDePrueba.avisosA(TOKEN_CLIENTE).length === 1,
      'aviso al cliente',
    );
    expect(envioNotificacionesDePrueba.avisosA(TOKEN_BARBERO)).toHaveLength(0);

    // Propietario cambia a servicio barba -> 200 y avisa tanto al barbero como al cliente.
    envioNotificacionesDePrueba.reiniciar();
    const porPropietario = await cambiarServicio(
      cita.id,
      { servicioId: SERVICIO_BARBA },
      PROPIETARIO,
    );
    expect(porPropietario.status).toBe(200);
    await envioNotificacionesDePrueba.esperar(
      () =>
        envioNotificacionesDePrueba.avisosA(TOKEN_BARBERO).length === 1 &&
        envioNotificacionesDePrueba.avisosA(TOKEN_CLIENTE).length === 1,
      'avisos al barbero y cliente',
    );
    expect(envioNotificacionesDePrueba.avisosA(TOKEN_PROPIETARIO)).toHaveLength(0);
  });

  it('rechaza choques de barbero, bloqueo, horario y cruce del cliente, y resiste concurrencia simultánea', async () => {
    // 1) Choque con cita siguiente del mismo barbero (10:30-11:00).
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: CLIENTE,
      perfilBarberoId: PERFIL_BARBERO,
      servicioId: SERVICIO_CORTE, // 10:00-10:30
      iniciaEn: INICIO_CITA,
      estado: 'CONFIRMADA',
    });
    const otraCita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: null,
      nombreCliente: 'Juan Perez',
      telefonoCliente: '+593991112233',
      perfilBarberoId: PERFIL_BARBERO,
      servicioId: SERVICIO_CORTE, // 10:30-11:00
      iniciaEn: new Date('2026-12-08T15:30:00.000Z'),
      estado: 'CONFIRMADA',
    });

    const choqueBarbero = await cambiarServicio(cita.id, { servicioId: SERVICIO_LARGO }, CLIENTE);
    expect(choqueBarbero.status).toBe(409);
    expect(choqueBarbero.body.error.codigo).toBe('HORARIO_OCUPADO');

    // Quitar la cita siguiente y poner un bloqueo 10:30-11:00 -> BARBERO_NO_DISPONIBLE.
    await baseDatos.cita.delete({ where: { id: otraCita.id } });
    const bloqueo = await baseDatos.bloqueo.create({
      data: {
        barberiaId: CENTRO,
        perfilBarberoId: PERFIL_BARBERO,
        iniciaEn: new Date('2026-12-08T15:30:00.000Z'),
        terminaEn: new Date('2026-12-08T16:00:00.000Z'),
      },
    });
    const choqueBloqueo = await cambiarServicio(cita.id, { servicioId: SERVICIO_LARGO }, CLIENTE);
    expect(choqueBloqueo.status).toBe(409);
    expect(choqueBloqueo.body.error.codigo).toBe('BARBERO_NO_DISPONIBLE');
    await baseDatos.bloqueo.delete({ where: { id: bloqueo.id } });

    // Cruce con otra cita del mismo cliente en otra barberia (10:30-11:00 en NORTE).
    const citaClienteNorte = await crearCitaDePrueba({
      barberiaId: NORTE,
      clienteId: CLIENTE,
      perfilBarberoId: PERFIL_BARBERO_NORTE,
      servicioId: SERVICIO_OTRA,
      iniciaEn: new Date('2026-12-08T15:30:00.000Z'),
      estado: 'CONFIRMADA',
    });
    const choqueCliente = await cambiarServicio(cita.id, { servicioId: SERVICIO_LARGO }, CLIENTE);
    expect(choqueCliente.status).toBe(409);
    expect(choqueCliente.body.error.codigo).toBe('CRUCE_DEL_CLIENTE');
    await baseDatos.cita.delete({ where: { id: citaClienteNorte.id } });

    // Concurrencia simultanea: alargar 10:00-10:30 -> 10:00-11:00 vs otro cliente reservando 10:30-11:00.
    await crearUsuarioDePrueba({
      id: OTRO_CLIENTE,
      nombre: 'Competidor',
      correo: 'competidor-o6@barberly.test',
    });
    const [resCambio, resReserva] = await Promise.all([
      cambiarServicio(cita.id, { servicioId: SERVICIO_LARGO }, CLIENTE),
      request(app)
        .post('/api/v1/citas')
        .set(cabeceraDePrueba(tokenDePrueba(OTRO_CLIENTE)))
        .send({
          barberiaId: CENTRO,
          servicioId: SERVICIO_CORTE,
          barberoId: PERFIL_BARBERO,
          iniciaEn: '2026-12-08T15:30:00.000Z',
          claveIdempotencia: randomUUID(),
        }),
    ]);

    const estados = [resCambio.status, resReserva.status].sort((a, b) => a - b);
    expect(
      estados.length === 2 && (estados[0] === 200 || estados[0] === 201) && estados[1] === 409,
      `cambio=${resCambio.status} ${JSON.stringify(resCambio.body)} reserva=${resReserva.status} ${JSON.stringify(resReserva.body)}`,
    ).toBe(true);
    const fallida = resCambio.status === 409 ? resCambio : resReserva;
    expect(fallida.body.error.codigo).toBe('HORARIO_OCUPADO');

    // Fuera de horario (cita a las 12:30-13:00 con pausa 13:00-14:00, alargar a 60 min -> 12:30-13:30).
    const citaAntesPausa = await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: OTRO_CLIENTE,
      perfilBarberoId: PERFIL_BARBERO,
      servicioId: SERVICIO_CORTE,
      iniciaEn: new Date('2026-12-08T17:30:00.000Z'), // 12:30 local
      estado: 'CONFIRMADA',
    });
    const fueraHorario = await cambiarServicio(
      citaAntesPausa.id,
      { servicioId: SERVICIO_LARGO },
      OTRO_CLIENTE,
    );
    expect(fueraHorario.status).toBe(422);
    expect(fueraHorario.body.error.codigo).toBe('FUERA_DE_HORARIO');
  });

  it('acortar duración libera el tramo y ofrecerHorariosLiberados avisa a la lista de espera', async () => {
    // Reducimos el horario del martes de Carlos a solo 10:00-11:00 para que la cita de 60 min llene el dia.
    await baseDatos.horarioAtencion.updateMany({
      where: { barberiaId: CENTRO, perfilBarberoId: PERFIL_BARBERO, diaSemana: 2 },
      data: { horaApertura: '10:00', horaCierre: '11:00', inicioPausa: null, finPausa: null },
    });

    const citaLarga = await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: CLIENTE,
      perfilBarberoId: PERFIL_BARBERO,
      servicioId: SERVICIO_LARGO, // 10:00-11:00
      iniciaEn: INICIO_CITA,
      estado: 'CONFIRMADA',
    });

    await crearUsuarioDePrueba({
      id: OTRO_CLIENTE,
      nombre: 'Cliente Espera',
      correo: 'espera-o6@barberly.test',
    });
    const tokenEspera = 'ExponentPushToken[espera-o6]';
    await crearDispositivoPushDePrueba({ usuarioId: OTRO_CLIENTE, token: tokenEspera });

    // Inscribir a OTRO_CLIENTE en lista de espera para martes 2026-12-08 (servicio Corte 30 min).
    const inscripcion = await request(app)
      .post(`/api/v1/barberias/${CENTRO}/lista-espera`)
      .set(cabeceraDePrueba(tokenDePrueba(OTRO_CLIENTE)))
      .send({ servicioId: SERVICIO_CORTE, barberoId: PERFIL_BARBERO, fecha: '2026-12-08' });
    expect(inscripcion.status, JSON.stringify(inscripcion.body)).toBe(201);

    // Acortar la cita de 60 min a 30 min (libera 10:30-11:00).
    const res = await cambiarServicio(citaLarga.id, { servicioId: SERVICIO_CORTE }, CLIENTE);
    expect(res.status).toBe(200);
    expect(res.body.datos.terminaEn).toBe('2026-12-08T15:30:00.000Z');

    // ofrecerHorariosLiberados detecta el nuevo hueco 10:30-11:00 y avisa al cliente en espera.
    const resultado = await ofrecerHorariosLiberados();
    expect(resultado.avisados).toBe(1);
    expect(envioNotificacionesDePrueba.avisosA(tokenEspera)).toHaveLength(1);
    expect(envioNotificacionesDePrueba.avisosA(tokenEspera)[0]?.datos).toMatchObject({
      tipo: 'HORARIO_LIBERADO',
      barberiaId: CENTRO,
      servicioId: SERVICIO_CORTE,
      fecha: '2026-12-08',
    });
  });
});

describe('D-105, RN-CS-A: el personal cambia el servicio solo mientras ahora < terminaEn', () => {
  const MS_MINUTO = 60_000;
  // Corte de 30 min: 10:00 a 10:30 locales.
  const TERMINA_EN = new Date(INICIO_CITA.getTime() + 30 * MS_MINUTO);
  const MENSAJE = 'La cita ya terminó. Registra el servicio realizado al completarla.';

  async function citaConfirmada() {
    return crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: CLIENTE,
      perfilBarberoId: PERFIL_BARBERO,
      servicioId: SERVICIO_CORTE,
      iniciaEn: INICIO_CITA,
      estado: 'CONFIRMADA',
    });
  }
  const servicioDe = async (id: string) =>
    (await baseDatos.cita.findUniqueOrThrow({ where: { id } })).servicioId;

  it.each([
    ['el barbero asignado', BARBERO],
    ['el propietario', PROPIETARIO],
  ])(
    '%s cambia a 1 ms de terminaEn y desde terminaEn exacto recibe TRANSICION_INVALIDA',
    async (_quien, actor) => {
      const cita = await citaConfirmada();

      fijarAhora(new Date(TERMINA_EN.getTime() - 1));
      const dentro = await cambiarServicio(cita.id, { servicioId: SERVICIO_BARBA }, actor);
      expect(dentro.status, JSON.stringify(dentro.body)).toBe(200);
      // La barba dura distinto del corte: el limite pasa a su nuevo terminaEn.
      const nuevoTermina = (await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } }))
        .terminaEn;
      expect(nuevoTermina.getTime()).toBeGreaterThan(INICIO_CITA.getTime());

      fijarAhora(nuevoTermina);
      const enElLimite = await cambiarServicio(cita.id, { servicioId: SERVICIO_CORTE }, actor);
      expect(enElLimite.status).toBe(409);
      expect(enElLimite.body.error.codigo).toBe('TRANSICION_INVALIDA');
      expect(enElLimite.body.error.mensaje).toBe(MENSAJE);
      expect(await servicioDe(cita.id)).toBe(SERVICIO_BARBA);
    },
  );

  it('con terminaEn exacto y despues el personal no cambia nada, y no se audita ni se avisa', async () => {
    const cita = await citaConfirmada();

    for (const instante of [TERMINA_EN, new Date(TERMINA_EN.getTime() + 24 * 60 * MS_MINUTO)]) {
      fijarAhora(instante);
      const respuesta = await cambiarServicio(cita.id, { servicioId: SERVICIO_LARGO }, BARBERO);
      expect(respuesta.status).toBe(409);
      expect(respuesta.body.error).toMatchObject({
        codigo: 'TRANSICION_INVALIDA',
        mensaje: MENSAJE,
      });
    }

    expect(await servicioDe(cita.id)).toBe(SERVICIO_CORTE);
    const auditorias = await baseDatos.registroAuditoria.findMany({
      where: { entidadId: cita.id, accion: 'CITA_SERVICIO_CAMBIADO' },
    });
    expect(auditorias).toHaveLength(0);
    expect(envioNotificacionesDePrueba.avisosA(TOKEN_CLIENTE)).toHaveLength(0);
  });

  it('una cita ya cerrada conserva el mensaje de estado (no el de terminada)', async () => {
    const cita = await citaConfirmada();
    await baseDatos.cita.update({ where: { id: cita.id }, data: { estado: 'COMPLETADA' } });
    fijarAhora(new Date(TERMINA_EN.getTime() + MS_MINUTO));

    const respuesta = await cambiarServicio(cita.id, { servicioId: SERVICIO_BARBA }, BARBERO);

    expect(respuesta.status).toBe(409);
    expect(respuesta.body.error.codigo).toBe('TRANSICION_INVALIDA');
    expect(respuesta.body.error.mensaje).toBe(
      'Solo puedes cambiar el servicio de una cita confirmada',
    );
  });

  it('el cliente sigue con su plazo RN-13: despues del plazo recibe CANCELACION_TARDIA, no el mensaje de terminada', async () => {
    const cita = await citaConfirmada();
    fijarAhora(new Date(TERMINA_EN.getTime() + MS_MINUTO));

    const respuesta = await cambiarServicio(cita.id, { servicioId: SERVICIO_BARBA }, CLIENTE);

    expect(respuesta.status).toBe(409);
    expect(respuesta.body.error.codigo).toBe('CANCELACION_TARDIA');
  });

  it('otra barberia sigue recibiendo NO_ENCONTRADO antes que cualquier limite', async () => {
    const cita = await citaConfirmada();
    fijarAhora(new Date(TERMINA_EN.getTime() + MS_MINUTO));

    const respuesta = await cambiarServicio(
      cita.id,
      { servicioId: SERVICIO_BARBA },
      PROPIETARIO_NORTE,
    );

    expect(respuesta.status).toBe(404);
  });
});
