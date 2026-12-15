// T6.2 (E5.C, D-85): GET /barberias/:id/estadisticas.
// - HU-EST-01: el total del mes es igual a la suma por barbero (y por dia y por metodo).
// - RN-37: reembolsos y anticipos; RN-38: zona horaria y dias limite; RN-EST-A: periodo anterior.
// - RN-EST-B: ocupacion con estados reservados, bloqueos y barbero desactivado a mitad del periodo.
// - Aislamiento: otra barberia 404, barbero 403, barberoId ajeno 404, consulta invalida 422.
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { esquemaRespuestaEstadisticas } from '../../compartido/contrato';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearBarberoDePrueba,
  crearBloqueoDePrueba,
  crearCitaDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { tokenDePrueba } from '../../pruebas/sesiones';

// Miercoles 16 de diciembre de 2026, 12:00 en America/Guayaquil (UTC-5).
const AHORA = new Date('2026-12-16T17:00:00.000Z');
const BARBERIA = IDS_PRUEBA.barberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const LUIS_USUARIO = idPrueba(150);
const LUIS = idPrueba(350);
const ruta = `/api/v1/barberias/${BARBERIA}/estadisticas`;
const auth = (usuarioId: string) => ({ Authorization: `Bearer ${tokenDePrueba(usuarioId)}` });

// Hora local de Guayaquil (UTC-5, sin horario de verano) a instante UTC.
const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}:00.000-05:00`);

async function cita(
  fecha: string,
  hora: string,
  opciones: {
    perfil?: string;
    estado?: 'PENDIENTE' | 'CONFIRMADA' | 'COMPLETADA' | 'CANCELADA' | 'AUSENTE';
    pago?: {
      tipo?: 'FINAL' | 'ANTICIPO';
      monto: string;
      metodo?: 'EFECTIVO' | 'TRANSFERENCIA' | 'DEUNA' | 'TARJETA';
      estado?: 'APROBADO' | 'PENDIENTE' | 'FALLIDO' | 'REEMBOLSADO';
    };
  } = {},
) {
  const creada = await crearCitaDePrueba({
    barberiaId: BARBERIA,
    perfilBarberoId: opciones.perfil ?? CARLOS,
    servicioId: IDS_PRUEBA.servicioCorte,
    iniciaEn: local(fecha, hora),
    estado: opciones.estado ?? 'COMPLETADA',
  });
  if (opciones.pago) {
    const tipo = opciones.pago.tipo ?? 'FINAL';
    await baseDatos.pago.create({
      data: {
        citaId: creada.id,
        barberiaId: BARBERIA,
        tipo,
        metodo: opciones.pago.metodo ?? (tipo === 'FINAL' ? 'EFECTIVO' : 'TARJETA'),
        monto: opciones.pago.monto,
        estado: opciones.pago.estado ?? 'APROBADO',
      },
    });
  }
  return creada;
}

async function crearLuis() {
  await crearUsuarioDePrueba({ id: LUIS_USUARIO, nombre: 'Luis', correo: 'luis@barberly.test' });
  return crearBarberoDePrueba({
    usuarioId: LUIS_USUARIO,
    barberiaId: BARBERIA,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [IDS_PRUEBA.servicioCorte],
  });
}

async function pedir(consulta: Record<string, string>, usuarioId: string = IDS_PRUEBA.propietario) {
  return request(app).get(ruta).query(consulta).set(auth(usuarioId));
}

async function estadisticas(consulta: Record<string, string>) {
  const respuesta = await pedir(consulta);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return esquemaRespuestaEstadisticas.parse(respuesta.body).datos;
}

beforeEach(async () => {
  fijarAhora(AHORA);
  await limpiarBase();
  await escenarioBase();
});

afterEach(() => {
  restaurarAhora();
});

// Las fabricas crean la membresia con la hora real; se fija antes de los periodos probados para que
// la actividad del barbero (D-85) no dependa del dia en que corren las pruebas.
async function fijarAltaMembresias() {
  await baseDatos.membresia.updateMany({ data: { creadoEn: new Date('2026-01-01T00:00:00Z') } });
}

describe('HU-EST-01, EST-01 a EST-03 (T6.2, RN-37, D-85): ingresos y tarjetas', () => {
  it('HU-EST-01: con Mes, el total es igual a la suma por barbero, por dia y por metodo, y se compara con los mismos dias del mes anterior', async () => {
    await crearLuis();
    await fijarAltaMembresias();
    await cita('2026-12-02', '10:00', { pago: { monto: '30.00', metodo: 'EFECTIVO' } });
    await cita('2026-12-10', '15:00', { pago: { monto: '20.00', metodo: 'TRANSFERENCIA' } });
    await cita('2026-12-05', '11:00', { perfil: LUIS, pago: { monto: '15.00', metodo: 'DEUNA' } });
    // Mes anterior: 1-16 de noviembre suma; el 20 de noviembre queda fuera de la comparacion.
    await cita('2026-11-03', '10:00', { pago: { monto: '40.00' } });
    await cita('2026-11-20', '10:00', { pago: { monto: '99.00' } });

    const datos = await estadisticas({ periodo: 'mes' });

    expect(datos.periodo).toMatchObject({
      periodo: 'mes',
      desde: '2026-12-01',
      hasta: '2026-12-16',
      anteriorDesde: '2026-11-01',
      anteriorHasta: '2026-11-16',
      zonaHoraria: 'America/Guayaquil',
    });
    expect(datos.ingresos.total).toBe('65.00');
    expect(datos.tarjetas.ingresos).toEqual({
      actual: '65.00',
      anterior: '40.00',
      variacion: 62.5,
    });
    const porBarbero = Object.fromEntries(
      datos.ingresos.porBarbero.map((fila) => [fila.nombreVisible, fila.total]),
    );
    expect(porBarbero).toEqual({ Carlos: '50.00', Luis: '15.00' });
    const sumaBarberos = datos.ingresos.porBarbero.reduce((s, f) => s + Number(f.total), 0);
    expect(sumaBarberos.toFixed(2)).toBe(datos.ingresos.total);

    expect(datos.ingresos.porDia).toHaveLength(16);
    expect(datos.ingresos.porDia.find((d) => d.fecha === '2026-12-02')?.total).toBe('30.00');
    expect(datos.ingresos.porDia.find((d) => d.fecha === '2026-12-03')?.total).toBe('0.00');
    const sumaDias = datos.ingresos.porDia.reduce((s, f) => s + Number(f.total), 0);
    expect(sumaDias.toFixed(2)).toBe('65.00');

    expect(Object.fromEntries(datos.ingresos.porMetodo.map((f) => [f.metodo, f.total]))).toEqual({
      EFECTIVO: '30.00',
      TRANSFERENCIA: '20.00',
      DEUNA: '15.00',
      TARJETA: '0.00',
    });
    expect(datos.tarjetas.citas).toEqual({ actual: 3, anterior: 1, variacion: 200 });
    // 65.00 / 3 = 21.666… → 21.67
    expect(datos.tarjetas.ticketPromedio).toEqual({
      actual: '21.67',
      anterior: '40.00',
      variacion: -45.8,
    });
  });

  it('RN-37: un REEMBOLSADO no suma, el anticipo de una AUSENTE suma y el de una CONFIRMADA todavia no', async () => {
    await fijarAltaMembresias();
    await cita('2026-12-04', '10:00', { pago: { monto: '10.00' } });
    await cita('2026-12-03', '10:00', {
      estado: 'AUSENTE',
      pago: { tipo: 'ANTICIPO', monto: '5.00' },
    });
    await cita('2026-12-04', '12:00', {
      estado: 'CANCELADA',
      pago: { tipo: 'ANTICIPO', monto: '6.00', estado: 'REEMBOLSADO' },
    });
    await cita('2026-12-17', '10:00', {
      estado: 'CONFIRMADA',
      pago: { tipo: 'ANTICIPO', monto: '4.00' },
    });

    const datos = await estadisticas({
      periodo: 'rango',
      desde: '2026-12-01',
      hasta: '2026-12-31',
    });

    expect(datos.ingresos.total).toBe('15.00');
    expect(datos.ingresos.porMetodo.find((f) => f.metodo === 'TARJETA')?.total).toBe('5.00');
    // Ticket: solo ingresos de citas COMPLETADA / citas COMPLETADA.
    expect(datos.tarjetas.citas.actual).toBe(1);
    expect(datos.tarjetas.ticketPromedio.actual).toBe('10.00');
  });

  it('RN-38: una cita a las 23:30 locales del 30 de noviembre (04:30 UTC del 1 de diciembre) cuenta en noviembre', async () => {
    await fijarAltaMembresias();
    await cita('2026-11-30', '23:30', { pago: { monto: '12.00' } });
    await cita('2026-12-01', '00:30', { pago: { monto: '7.00' } });

    const noviembre = await estadisticas({
      periodo: 'rango',
      desde: '2026-11-30',
      hasta: '2026-11-30',
    });
    expect(noviembre.ingresos.total).toBe('12.00');
    expect(noviembre.ingresos.porDia).toEqual([{ fecha: '2026-11-30', total: '12.00' }]);

    const diciembre = await estadisticas({ periodo: 'mes' });
    expect(diciembre.ingresos.total).toBe('7.00');
    expect(diciembre.ingresos.porDia[0]).toEqual({ fecha: '2026-12-01', total: '7.00' });
  });

  it('barberoId filtra ingresos, citas y ocupacion a ese barbero', async () => {
    await crearLuis();
    await fijarAltaMembresias();
    await cita('2026-12-02', '10:00', { pago: { monto: '30.00' } });
    await cita('2026-12-05', '11:00', { perfil: LUIS, pago: { monto: '15.00' } });

    const datos = await estadisticas({ periodo: 'mes', barberoId: LUIS });

    expect(datos.ingresos.total).toBe('15.00');
    expect(datos.ingresos.porBarbero).toEqual([
      { barberoId: LUIS, nombreVisible: 'Luis', total: '15.00' },
    ]);
    expect(datos.tarjetas.citas.actual).toBe(1);
  });
});

describe('RN-EST-A (D-85): periodo y periodo anterior', () => {
  it('hoy se compara con ayer, semana con los mismos dias de la semana anterior y rango con los dias justo antes', async () => {
    const hoy = await estadisticas({ periodo: 'hoy' });
    expect(hoy.periodo).toMatchObject({
      desde: '2026-12-16',
      hasta: '2026-12-16',
      anteriorDesde: '2026-12-15',
      anteriorHasta: '2026-12-15',
    });

    const semana = await estadisticas({ periodo: 'semana' });
    expect(semana.periodo).toMatchObject({
      desde: '2026-12-14',
      hasta: '2026-12-16',
      anteriorDesde: '2026-12-07',
      anteriorHasta: '2026-12-09',
    });

    const rango = await estadisticas({
      periodo: 'rango',
      desde: '2026-12-01',
      hasta: '2026-12-14',
    });
    expect(rango.periodo).toMatchObject({
      anteriorDesde: '2026-11-17',
      anteriorHasta: '2026-11-30',
    });
  });

  it('el mes anterior mas corto termina en su ultimo dia, y sin base la variacion es null', async () => {
    fijarAhora(new Date('2027-03-31T17:00:00.000Z'));
    // D-94: para esa fecha la prueba gratuita ya venció; se fija un periodo Pro pagado vigente.
    await baseDatos.suscripcion.update({
      where: { barberiaId: BARBERIA },
      data: {
        plan: 'PRO',
        estado: 'ACTIVA',
        periodoInicioEn: new Date('2027-03-01T05:00:00.000Z'),
        periodoVenceEn: new Date('2027-04-30T05:00:00.000Z'),
        graciaVenceEn: new Date('2027-05-05T05:00:00.000Z'),
      },
    });
    const datos = await estadisticas({ periodo: 'mes' });
    expect(datos.periodo).toMatchObject({
      desde: '2027-03-01',
      hasta: '2027-03-31',
      anteriorDesde: '2027-02-01',
      anteriorHasta: '2027-02-28',
    });
    expect(datos.tarjetas.ingresos).toEqual({ actual: '0.00', anterior: '0.00', variacion: null });
    expect(datos.tarjetas.citas.variacion).toBeNull();
  });
});

describe('RN-EST-B (D-85): ocupacion', () => {
  it('cuenta CONFIRMADA, COMPLETADA y AUSENTE (no CANCELADA) sobre el horario menos pausa y bloqueos', async () => {
    await fijarAltaMembresias();
    // Martes 15: Carlos atiende 09:00-19:00 con pausa 13:00-14:00 y un bloqueo PENDIENTE de 1 h.
    await crearHorarioDePrueba({
      barberiaId: BARBERIA,
      perfilBarberoId: CARLOS,
      inicioPausa: '13:00',
      finPausa: '14:00',
    });
    await crearBloqueoDePrueba({
      barberiaId: BARBERIA,
      perfilBarberoId: CARLOS,
      iniciaEn: local('2026-12-15', '17:00'),
      terminaEn: local('2026-12-15', '18:00'),
      estado: 'PENDIENTE',
    });
    await cita('2026-12-15', '09:00', { estado: 'CONFIRMADA' });
    await cita('2026-12-15', '10:00', { estado: 'COMPLETADA' });
    await cita('2026-12-15', '11:00', { estado: 'AUSENTE' });
    await cita('2026-12-15', '12:00', { estado: 'CANCELADA' });

    const datos = await estadisticas({
      periodo: 'rango',
      desde: '2026-12-15',
      hasta: '2026-12-15',
    });

    // Reservados 3 × 30 = 90 min; disponibles 600 − 60 (pausa) − 60 (bloqueo) = 480 → 18.8 %.
    expect(datos.tarjetas.ocupacion.actual).toBe(18.8);
  });

  it('un barbero desactivado a mitad del periodo solo cuenta mientras estuvo ACTIVO', async () => {
    const { membresia } = await crearLuis();
    await fijarAltaMembresias();
    await crearHorarioDePrueba({ barberiaId: BARBERIA, perfilBarberoId: CARLOS });
    await crearHorarioDePrueba({ barberiaId: BARBERIA, perfilBarberoId: LUIS });
    await cita('2026-12-15', '09:00', { estado: 'COMPLETADA' });
    await cita('2026-12-15', '10:00', { estado: 'COMPLETADA' });
    // Luis se desactivo el martes 15 a las 12:00 locales.
    await baseDatos.membresia.update({ where: { id: membresia.id }, data: { estado: 'INACTIVO' } });
    await baseDatos.registroAuditoria.create({
      data: {
        barberiaId: BARBERIA,
        actorId: IDS_PRUEBA.propietario,
        accion: 'PERSONAL_EDITADO',
        tipoEntidad: 'Membresia',
        entidadId: membresia.id,
        antes: { estado: 'ACTIVO' },
        despues: { estado: 'INACTIVO' },
        creadoEn: local('2026-12-15', '12:00'),
      },
    });

    const datos = await estadisticas({
      periodo: 'rango',
      desde: '2026-12-15',
      hasta: '2026-12-15',
    });

    // Carlos 600 min + Luis 09:00-12:00 = 180 min → 60 / 780 = 7.7 % (no 60 / 1200 = 5.0 %).
    expect(datos.tarjetas.ocupacion.actual).toBe(7.7);
  });
});

describe('RN-38, AUT-09: aislamiento, roles y validacion', () => {
  it('otra barberia → 404, barbero → 403, sin token → 401 y barberoId ajeno → 404', async () => {
    expect((await pedir({ periodo: 'mes' }, IDS_PRUEBA.propietarioOtra)).status).toBe(404);
    expect((await pedir({ periodo: 'mes' }, IDS_PRUEBA.barbero)).status).toBe(403);
    expect((await request(app).get(ruta).query({ periodo: 'mes' })).status).toBe(401);
    const ajeno = await pedir({ periodo: 'mes', barberoId: IDS_PRUEBA.perfilBarberoOtra });
    expect(ajeno.status).toBe(404);
    expect(ajeno.body.error.codigo).toBe('NO_ENCONTRADO');
  });

  it.each([
    [{ periodo: 'rango', desde: '2026-12-01' }],
    [{ periodo: 'rango', desde: '2026-12-10', hasta: '2026-12-01' }],
    [{ periodo: 'rango', desde: '2025-01-01', hasta: '2026-01-02' }],
    [{ periodo: 'mes', desde: '2026-12-01' }],
    [{ periodo: 'anio' }],
    [{ periodo: 'mes', extra: '1' }],
    [{ periodo: 'mes', barberoId: 'no-es-uuid' }],
  ])('consulta invalida %j → 422 DATOS_INVALIDOS', async (consulta) => {
    const respuesta = await pedir(consulta);
    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
  });
});
