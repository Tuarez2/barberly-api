// O4 "Visible para clientes" (E4D.H, T10.35, D-83, RN-PAU-A, RN-PAU-B).
// Verifica PATCH /barberias/:id/visibilidad, calculo unico en publicacion.ts, ocultamiento en
// Explorar/busqueda/asesor/recordar-volver, visibilidad 200 en detalle directo y favoritas,
// bloqueo BARBERIA_PAUSADA (409) en reservas/lista-espera/personal, citas existentes intactas
// y aviso BARBERIA_PAUSADA en Resumen cuando paso fechaRegresoEn.
import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import {
  barberiaAceptaReservas,
  filtroBarberiaAceptaReservas,
  filtroSuscripcionVigente,
} from '../../compartido/publicacion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba,
  instalarEnvioNotificacionesDePrueba,
} from '../../pruebas/envio-notificaciones';
import { crearCitaDePrueba, escenarioBase, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import { ofrecerHorariosLiberados } from '../../tareas/ofrecer-horarios-liberados';
import { recordarVolver } from '../../tareas/recordar-volver';

const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const PROPIETARIO = IDS_PRUEBA.propietario;
const PROPIETARIO_NORTE = IDS_PRUEBA.propietarioOtra;
const BARBERO = IDS_PRUEBA.barbero;
const PERFIL_BARBERO = IDS_PRUEBA.perfilBarbero;
const CLIENTE = IDS_PRUEBA.cliente;
const SERVICIO = IDS_PRUEBA.servicioCorte;

// Lunes 2026-12-07 10:00 America/Guayaquil (15:00 UTC): horario laboral 09:00-18:00.
const AHORA = new Date('2026-12-07T15:00:00.000Z');
// Viernes 2026-12-11 00:00 America/Guayaquil (05:00 UTC).
const REGRESO_FUTURO = '2026-12-11T05:00:00.000Z';
// Martes 2026-12-08 10:00 America/Guayaquil (15:00 UTC).
const CITA_MANANA = '2026-12-08T15:00:00.000Z';

function cambiarVisibilidad(
  barberiaId: string,
  cuerpo: Record<string, unknown>,
  usuarioId: string = PROPIETARIO,
) {
  return request(app)
    .patch(`/api/v1/barberias/${barberiaId}/visibilidad`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo);
}

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  fijarAhora(AHORA);
  instalarEnvioNotificacionesDePrueba();
});

afterEach(() => {
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  await limpiarBase();
});

describe('O4 — PATCH /barberias/:id/visibilidad y cálculo único (D-83)', () => {
  it('pausa con fechaRegresoEn futura sin tocar publicada, audita y permite reactivar limpiando la fecha', async () => {
    const pausar = await cambiarVisibilidad(CENTRO, {
      visibleParaClientes: false,
      fechaRegresoEn: REGRESO_FUTURO,
    });
    expect(pausar.status, JSON.stringify(pausar.body)).toBe(200);
    expect(pausar.body.datos).toEqual({
      id: CENTRO,
      publicada: true,
      visibleParaClientes: false,
      fechaRegresoEn: REGRESO_FUTURO,
    });

    const config = await request(app)
      .get(`/api/v1/barberias/${CENTRO}/configuracion`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));
    expect(config.status).toBe(200);
    expect(config.body.datos.publicada).toBe(true);
    expect(config.body.datos.visibleParaClientes).toBe(false);
    expect(config.body.datos.fechaRegresoEn).toBe(REGRESO_FUTURO);

    // Reactivar limpia fechaRegresoEn.
    const reactivar = await cambiarVisibilidad(CENTRO, { visibleParaClientes: true });
    expect(reactivar.status, JSON.stringify(reactivar.body)).toBe(200);
    expect(reactivar.body.datos).toEqual({
      id: CENTRO,
      publicada: true,
      visibleParaClientes: true,
      fechaRegresoEn: null,
    });

    const auditorias = await baseDatos.registroAuditoria.findMany({
      where: { barberiaId: CENTRO, accion: 'BARBERIA_VISIBILIDAD_CAMBIADA' },
      orderBy: { creadoEn: 'asc' },
    });
    expect(auditorias).toHaveLength(2);
    expect(auditorias[0]?.antes).toEqual({ visibleParaClientes: true, fechaRegresoEn: null });
    expect(auditorias[0]?.despues).toEqual({
      visibleParaClientes: false,
      fechaRegresoEn: REGRESO_FUTURO,
    });
    expect(auditorias[1]?.despues).toEqual({ visibleParaClientes: true, fechaRegresoEn: null });
  });

  it('valida fechaRegresoEn futura, rechaza enviarla al reactivar, y aisla por rol y barberia', async () => {
    const pasada = await cambiarVisibilidad(CENTRO, {
      visibleParaClientes: false,
      fechaRegresoEn: AHORA.toISOString(),
    });
    expect(pasada.status).toBe(422);
    expect(pasada.body.error.codigo).toBe('DATOS_INVALIDOS');

    const conFechaAlActivar = await cambiarVisibilidad(CENTRO, {
      visibleParaClientes: true,
      fechaRegresoEn: REGRESO_FUTURO,
    });
    expect(conFechaAlActivar.status).toBe(422);
    expect(conFechaAlActivar.body.error.codigo).toBe('DATOS_INVALIDOS');

    const barbero = await cambiarVisibilidad(CENTRO, { visibleParaClientes: false }, BARBERO);
    expect(barbero.status).toBe(403);
    expect(barbero.body.error.codigo).toBe('ACCESO_DENEGADO');

    const otroProp = await cambiarVisibilidad(
      CENTRO,
      { visibleParaClientes: false },
      PROPIETARIO_NORTE,
    );
    expect(otroProp.status).toBe(404);
    expect(otroProp.body.error.codigo).toBe('NO_ENCONTRADO');

    expect(
      barberiaAceptaReservas({
        activo: true,
        publicada: true,
        visibleParaClientes: false,
        suscripcion: null,
      }),
    ).toBe(false);
    // D-96: el filtro unico agrega la suscripcion vigente al instante evaluado.
    const instante = new Date('2026-12-01T15:00:00.000Z');
    expect(filtroBarberiaAceptaReservas(instante)).toEqual({
      activo: true,
      publicada: true,
      visibleParaClientes: true,
      suscripcion: filtroSuscripcionVigente(instante),
    });
  });
});

describe('O4 — Explorar, Favoritas, Detalle directo/QR y Asesor (D-83)', () => {
  it('oculta de Explorar, busqueda y asesor, pero sigue en Favoritas y en detalle directo 200', async () => {
    await baseDatos.servicio.update({
      where: { id: SERVICIO },
      data: { etiquetasEstilo: ['fade'] },
    });
    await request(app)
      .put(`/api/v1/barberias/${CENTRO}/favorito`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    await cambiarVisibilidad(CENTRO, {
      visibleParaClientes: false,
      fechaRegresoEn: REGRESO_FUTURO,
    });

    // Explorar general: solo NORTE (CENTRO esta pausada).
    const explorar = await request(app)
      .get('/api/v1/barberias')
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(explorar.status).toBe(200);
    const idsExplorar = (explorar.body.datos as { id: string }[]).map((b) => b.id);
    expect(idsExplorar).not.toContain(CENTRO);
    expect(idsExplorar).toContain(NORTE);

    // Busqueda por nombre: no aparece.
    const busqueda = await request(app)
      .get('/api/v1/barberias?q=Centro')
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(busqueda.status).toBe(200);
    expect(busqueda.body.datos).toHaveLength(0);

    // Favoritas: SI aparece con visibleParaClientes false, abierta false y proximoHorarioHoy null.
    const favoritas = await request(app)
      .get('/api/v1/barberias?favoritas=true')
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(favoritas.status).toBe(200);
    expect(favoritas.body.datos).toHaveLength(1);
    expect(favoritas.body.datos[0]).toMatchObject({
      id: CENTRO,
      visibleParaClientes: false,
      fechaRegresoEn: REGRESO_FUTURO,
      abierta: false,
      proximoHorarioHoy: null,
    });

    // Detalle por enlace directo o QR: 200 con Cerrada temporalmente (abierta false, cierraA null).
    const detalle = await request(app)
      .get(`/api/v1/barberias/${CENTRO}`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(detalle.status).toBe(200);
    expect(detalle.body.datos).toMatchObject({
      id: CENTRO,
      visibleParaClientes: false,
      fechaRegresoEn: REGRESO_FUTURO,
      abierta: false,
      cierraA: null,
    });

    // Asesor "Donde hacertelo": omite la barberia pausada.
    const donde = await request(app)
      .get('/api/v1/asesor-estilo/barberias?estilo=fade')
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(donde.status).toBe(200);
    const idsDonde = (donde.body.datos as { barberia: { id: string } }[]).map((f) => f.barberia.id);
    expect(idsDonde).not.toContain(CENTRO);

    // Asesor desde barberia pausada: BARBERIA_PAUSADA (409).
    await baseDatos.usuario.update({
      where: { id: CLIENTE },
      data: { consentimientoIaEn: AHORA },
    });
    const asesorDesde = await request(app)
      .post(`/api/v1/barberias/${CENTRO}/asesor-estilo`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .attach('frente', Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'foto.jpg');
    expect(asesorDesde.status).toBe(409);
    expect(asesorDesde.body.error.codigo).toBe('BARBERIA_PAUSADA');
    expect(asesorDesde.body.error.detalles).toEqual({ fechaRegresoEn: REGRESO_FUTURO });
  });
});

describe('O4 — Reservas, lista de espera, citas existentes y aviso de Resumen (D-83)', () => {
  it('bloquea reservas, reprogramar, cita personal y lista de espera con BARBERIA_PAUSADA; citas existentes siguen intactas', async () => {
    // Cita existente antes de pausar.
    const citaExistente = await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: CLIENTE,
      perfilBarberoId: PERFIL_BARBERO,
      servicioId: SERVICIO,
      iniciaEn: new Date(CITA_MANANA),
      estado: 'CONFIRMADA',
    });

    // Inscripcion en lista de espera antes de pausar.
    await baseDatos.listaEspera.create({
      data: {
        barberiaId: CENTRO,
        clienteId: CLIENTE,
        servicioId: SERVICIO,
        perfilBarberoId: PERFIL_BARBERO,
        fecha: '2026-12-09',
      },
    });

    // Pausar barberia.
    await cambiarVisibilidad(CENTRO, {
      visibleParaClientes: false,
      fechaRegresoEn: REGRESO_FUTURO,
    });

    // Disponibilidad por horas y dias -> BARBERIA_PAUSADA.
    const disp = await request(app)
      .get(`/api/v1/barberias/${CENTRO}/disponibilidad?servicioId=${SERVICIO}&fecha=2026-12-09`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(disp.status).toBe(409);
    expect(disp.body.error.codigo).toBe('BARBERIA_PAUSADA');
    expect(disp.body.error.detalles).toEqual({ fechaRegresoEn: REGRESO_FUTURO });

    const dispDias = await request(app)
      .get(
        `/api/v1/barberias/${CENTRO}/disponibilidad/dias?servicioId=${SERVICIO}&desde=2026-12-08&hasta=2026-12-10`,
      )
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(dispDias.status).toBe(409);
    expect(dispDias.body.error.codigo).toBe('BARBERIA_PAUSADA');

    // Crear cita cliente -> BARBERIA_PAUSADA.
    const crear = await request(app)
      .post('/api/v1/citas')
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .send({
        barberiaId: CENTRO,
        servicioId: SERVICIO,
        barberoId: PERFIL_BARBERO,
        iniciaEn: '2026-12-09T15:00:00.000Z',
        claveIdempotencia: randomUUID(),
      });
    expect(crear.status).toBe(409);
    expect(crear.body.error.codigo).toBe('BARBERIA_PAUSADA');
    expect(crear.body.error.detalles).toEqual({ fechaRegresoEn: REGRESO_FUTURO });

    // Reprogramar cita existente en barberia pausada -> BARBERIA_PAUSADA.
    const reprog = await request(app)
      .patch(`/api/v1/citas/${citaExistente.id}/reprogramar`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .send({ iniciaEn: '2026-12-09T15:00:00.000Z' });
    expect(reprog.status).toBe(409);
    expect(reprog.body.error.codigo).toBe('BARBERIA_PAUSADA');

    // Crear cita manual por el personal -> BARBERIA_PAUSADA (nadie crea citas nuevas).
    const crearPersonal = await request(app)
      .post(`/api/v1/barberias/${CENTRO}/citas`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({
        servicioId: SERVICIO,
        barberoId: PERFIL_BARBERO,
        iniciaEn: '2026-12-09T15:00:00.000Z',
        nombreCliente: 'Mateo Gomez',
        telefonoCliente: '0991234567',
        claveIdempotencia: randomUUID(),
      });
    expect(crearPersonal.status).toBe(409);
    expect(crearPersonal.body.error.codigo).toBe('BARBERIA_PAUSADA');

    // Lista de espera nueva -> BARBERIA_PAUSADA.
    const espera = await request(app)
      .post(`/api/v1/barberias/${CENTRO}/lista-espera`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .send({ servicioId: SERVICIO, fecha: '2026-12-09' });
    expect(espera.status).toBe(409);
    expect(espera.body.error.codigo).toBe('BARBERIA_PAUSADA');

    // Trabajo ofrecerHorariosLiberados: no avisa y conserva la inscripcion mientras esta pausada.
    const resultadoEspera = await ofrecerHorariosLiberados();
    expect(resultadoEspera).toEqual({ avisados: 0, descartados: 0 });
    expect(await baseDatos.listaEspera.count({ where: { barberiaId: CENTRO } })).toBe(1);
    expect(envioNotificacionesDePrueba.enviados).toHaveLength(0);

    // Trabajo recordarVolver: tampoco ofrece volver a barberia pausada.
    await baseDatos.preferenciaNotificacion.create({
      data: { usuarioId: CLIENTE, volver: true },
    });
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: CLIENTE,
      perfilBarberoId: PERFIL_BARBERO,
      servicioId: SERVICIO,
      iniciaEn: new Date('2026-10-01T15:00:00.000Z'),
      estado: 'COMPLETADA',
    });
    const resultadoVolver = await recordarVolver();
    expect(resultadoVolver.enviadas).toBe(0);

    // Citas existentes siguen intactas: se puede ver detalle y cancelar (o completar).
    const detalleCita = await request(app)
      .get(`/api/v1/citas/${citaExistente.id}`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(detalleCita.status).toBe(200);
    expect(detalleCita.body.datos.estado).toBe('CONFIRMADA');

    const cancelar = await request(app)
      .patch(`/api/v1/citas/${citaExistente.id}/cancelar`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .send({ motivo: 'No puedo asistir' });
    expect(cancelar.status).toBe(200);
    expect(cancelar.body.datos.estado).toBe('CANCELADA');
  });

  it('no reactiva sola al pasar fechaRegresoEn y emite aviso BARBERIA_PAUSADA en Resumen', async () => {
    await cambiarVisibilidad(CENTRO, {
      visibleParaClientes: false,
      fechaRegresoEn: REGRESO_FUTURO,
    });

    // Antes de la fecha de regreso: Resumen no incluye el aviso de fecha vencida.
    const resumenAntes = await request(app)
      .get(`/api/v1/barberias/${CENTRO}/resumen`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));
    expect(resumenAntes.status).toBe(200);
    expect(
      (resumenAntes.body.datos.avisos as { tipo: string }[]).some(
        (a) => a.tipo === 'BARBERIA_PAUSADA',
      ),
    ).toBe(false);

    // Pasa la fecha de regreso: sigue pausada y Resumen emite BARBERIA_PAUSADA.
    fijarAhora(new Date('2026-12-11T15:00:00.000Z'));
    const resumenDespues = await request(app)
      .get(`/api/v1/barberias/${CENTRO}/resumen`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));
    expect(resumenDespues.status).toBe(200);
    expect(resumenDespues.body.datos.avisos).toContainEqual({
      tipo: 'BARBERIA_PAUSADA',
      cantidad: 1,
    });

    const enBd = await baseDatos.barberia.findUniqueOrThrow({ where: { id: CENTRO } });
    expect(enBd.visibleParaClientes).toBe(false);
  });
});
