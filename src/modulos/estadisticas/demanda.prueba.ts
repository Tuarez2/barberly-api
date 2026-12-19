// T6.3 (E5.C, D-85): GET /barberias/:id/estadisticas/demanda.
// - HU-EST-02: mapa de calor dia ISO x hora local con citas reservadas (RN-38 en el limite del dia).
// - EST-04: ocupacion por barbero, cancelaciones por quien cancelo y ausencias.
// - EST-05: servicios mas solicitados (COMPLETADA) y que mas ingresan (RN-37); cuentan el servicio
//   realizado al completar (D-105).
// - EST-06: consultas del asesor, las que terminaron en reserva y cortes mas recomendados (RN-27: sin
//   fotos, solo la recomendacion guardada).
// - Aislamiento: otra barberia 404, barbero 403, sin token 401.
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { esquemaRespuestaDemandaEstadisticas } from '../../compartido/contrato';
import { fijarReglaPlan, restaurarReglaPlan } from '../../compartido/plan';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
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
import { tokenDePrueba } from '../../pruebas/sesiones';

// Miercoles 16 de diciembre de 2026, 12:00 en America/Guayaquil (UTC-5).
const AHORA = new Date('2026-12-16T17:00:00.000Z');
const BARBERIA = IDS_PRUEBA.barberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const CORTE = IDS_PRUEBA.servicioCorte;
const BARBA = IDS_PRUEBA.servicioBarba;
const LUIS_USUARIO = idPrueba(151);
const LUIS = idPrueba(351);
const ruta = `/api/v1/barberias/${BARBERIA}/estadisticas/demanda`;
const auth = (usuarioId: string) => ({ Authorization: `Bearer ${tokenDePrueba(usuarioId)}` });
const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}:00.000-05:00`);

type Estado = 'PENDIENTE' | 'CONFIRMADA' | 'COMPLETADA' | 'CANCELADA' | 'AUSENTE';

async function cita(
  fecha: string,
  hora: string,
  opciones: { perfil?: string; servicio?: string; estado?: Estado; pago?: string } = {},
) {
  const creada = await crearCitaDePrueba({
    barberiaId: BARBERIA,
    perfilBarberoId: opciones.perfil ?? CARLOS,
    servicioId: opciones.servicio ?? CORTE,
    iniciaEn: local(fecha, hora),
    estado: opciones.estado ?? 'COMPLETADA',
  });
  if (opciones.pago) {
    await baseDatos.pago.create({
      data: {
        citaId: creada.id,
        barberiaId: BARBERIA,
        tipo: 'FINAL',
        metodo: 'EFECTIVO',
        monto: opciones.pago,
        estado: 'APROBADO',
      },
    });
  }
  return creada;
}

async function crearLuis() {
  await crearUsuarioDePrueba({ id: LUIS_USUARIO, nombre: 'Luis', correo: 'luis.d@barberly.test' });
  return crearBarberoDePrueba({
    usuarioId: LUIS_USUARIO,
    barberiaId: BARBERIA,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE],
  });
}

async function consulta(datos: {
  barberiaId: string | null;
  recomendaciones: unknown[];
  citaId?: string;
  creadoEn?: Date;
}) {
  await baseDatos.consultaEstilo.create({
    data: {
      usuarioId: IDS_PRUEBA.cliente,
      barberiaId: datos.barberiaId,
      rasgos: { formaRostro: 'OVALADO' },
      recomendaciones: datos.recomendaciones as never,
      citaId: datos.citaId ?? null,
      creadoEn: datos.creadoEn ?? local('2026-12-10', '10:00'),
    },
  });
}

async function demanda(consultaHttp: Record<string, string>) {
  const respuesta = await request(app)
    .get(ruta)
    .query(consultaHttp)
    .set(auth(IDS_PRUEBA.propietario));
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return esquemaRespuestaDemandaEstadisticas.parse(respuesta.body).datos;
}

beforeEach(async () => {
  fijarAhora(AHORA);
  await limpiarBase();
  await escenarioBase();
});

afterEach(() => {
  restaurarAhora();
  restaurarReglaPlan();
});

const fijarAltaMembresias = () =>
  baseDatos.membresia.updateMany({ data: { creadoEn: new Date('2026-01-01T00:00:00Z') } });

describe('HU-EST-02, EST-04 (T6.3, D-85): mapa de calor', () => {
  it('cuenta citas reservadas por dia ISO y hora local; las canceladas no; 23:30 del lunes queda en lunes', async () => {
    await crearLuis();
    await fijarAltaMembresias();
    // Martes 15: tres reservadas a las 10:00 (dos de Carlos ya cerradas y una de Luis) y una cancelada.
    await cita('2026-12-15', '10:00', { estado: 'COMPLETADA' });
    await cita('2026-12-15', '10:00', { estado: 'AUSENTE' });
    await cita('2026-12-15', '10:00', { perfil: LUIS, estado: 'CONFIRMADA' });
    await cita('2026-12-15', '10:30', { perfil: LUIS, estado: 'CANCELADA' });
    await cita('2026-12-15', '15:00', { estado: 'CONFIRMADA' });
    // Lunes 14 a las 23:30 locales = martes 15 a las 04:30 UTC (RN-38).
    await cita('2026-12-14', '23:30', { estado: 'COMPLETADA' });

    const datos = await demanda({ periodo: 'semana' });

    expect(datos.mapaCalor).toEqual([
      { diaSemana: 1, hora: 23, citas: 1 },
      { diaSemana: 2, hora: 10, citas: 3 },
      { diaSemana: 2, hora: 15, citas: 1 },
    ]);
  });
});

describe('EST-04 (D-85): ocupacion por barbero, cancelaciones y ausencias', () => {
  it('ocupacion por barbero y total sobre los minutos disponibles de cada uno', async () => {
    await crearLuis();
    await fijarAltaMembresias();
    await crearHorarioDePrueba({ barberiaId: BARBERIA, perfilBarberoId: CARLOS });
    await crearHorarioDePrueba({ barberiaId: BARBERIA, perfilBarberoId: LUIS });
    await cita('2026-12-15', '09:00', { estado: 'COMPLETADA' });
    await cita('2026-12-15', '10:00', { estado: 'CONFIRMADA' });

    const datos = await demanda({ periodo: 'rango', desde: '2026-12-15', hasta: '2026-12-15' });

    expect(datos.ocupacion.total).toBe(5);
    expect(datos.ocupacion.porBarbero).toEqual([
      {
        barberoId: CARLOS,
        nombreVisible: 'Carlos',
        ocupacion: 10,
        minutosReservados: 60,
        minutosDisponibles: 600,
      },
      {
        barberoId: LUIS,
        nombreVisible: 'Luis',
        ocupacion: 0,
        minutosReservados: 0,
        minutosDisponibles: 600,
      },
    ]);
  });

  it('separa cancelaciones del cliente, del personal y del sistema, y cuenta ausencias', async () => {
    await fijarAltaMembresias();
    const porCliente = await cita('2026-12-02', '10:00', { estado: 'CANCELADA' });
    const porPersonal = await cita('2026-12-03', '10:00', { estado: 'CANCELADA' });
    await cita('2026-12-04', '10:00', { estado: 'CANCELADA' }); // anticipo vencido: sin actor
    await cita('2026-12-05', '10:00', { estado: 'AUSENTE' });
    await cita('2026-12-06', '10:00', { estado: 'AUSENTE' });
    await baseDatos.cita.update({
      where: { id: porCliente.id },
      data: { canceladaPorId: IDS_PRUEBA.cliente, canceladaEn: local('2026-12-01', '09:00') },
    });
    await baseDatos.cita.update({
      where: { id: porPersonal.id },
      data: { canceladaPorId: IDS_PRUEBA.barbero, canceladaEn: local('2026-12-03', '09:00') },
    });

    const datos = await demanda({ periodo: 'mes' });

    expect(datos.cancelaciones).toEqual({ total: 3, porCliente: 1, porPersonal: 1, porSistema: 1 });
    expect(datos.ausencias).toBe(2);
  });
});

describe('EST-05 (D-85, RN-37): servicios', () => {
  it('ordena por citas COMPLETADA y por ingresos', async () => {
    await fijarAltaMembresias();
    await cita('2026-12-02', '10:00', { servicio: CORTE, pago: '8.00' });
    await cita('2026-12-03', '10:00', { servicio: CORTE, pago: '8.00' });
    await cita('2026-12-04', '10:00', { servicio: BARBA, pago: '20.00' });
    await cita('2026-12-05', '10:00', { servicio: BARBA, estado: 'CANCELADA' });

    const datos = await demanda({ periodo: 'mes' });

    expect(datos.servicios.masSolicitados.map((s) => [s.servicioId, s.citas])).toEqual([
      [CORTE, 2],
      [BARBA, 1],
    ]);
    expect(datos.servicios.masIngresos.map((s) => [s.servicioId, s.total])).toEqual([
      [BARBA, '20.00'],
      [CORTE, '16.00'],
    ]);
  });

  it('D-105: una cita completada con otro servicio cuenta, en citas e ingresos, el servicio realizado', async () => {
    await fijarAltaMembresias();
    const reservada = await cita('2026-12-15', '10:00', { servicio: CORTE, estado: 'CONFIRMADA' });

    const cierre = await request(app)
      .patch(`/api/v1/citas/${reservada.id}/estado`)
      .set(auth(IDS_PRUEBA.barbero))
      .send({ estado: 'COMPLETADA', servicioId: BARBA, metodo: 'EFECTIVO', monto: '5.00' });
    expect(cierre.status, JSON.stringify(cierre.body)).toBe(200);

    const datos = await demanda({ periodo: 'mes' });

    expect(datos.servicios.masSolicitados.map((s) => [s.servicioId, s.citas])).toEqual([
      [BARBA, 1],
    ]);
    expect(datos.servicios.masIngresos.map((s) => [s.servicioId, s.total])).toEqual([
      [BARBA, '5.00'],
    ]);
  });
});

describe('EST-06 (D-85, RN-27): asesor', () => {
  it('cuenta consultas de la barberia y las del asesor general que terminaron en una cita suya', async () => {
    await fijarAltaMembresias();
    const confirmada = await cita('2026-12-12', '10:00', { estado: 'CONFIRMADA' });
    const cancelada = await cita('2026-12-12', '11:00', { estado: 'CANCELADA' });
    const completada = await cita('2026-12-13', '10:00', { estado: 'COMPLETADA' });

    await consulta({
      barberiaId: BARBERIA,
      recomendaciones: [
        { servicioId: CORTE, motivo: 'a' },
        { servicioId: BARBA, motivo: 'b' },
      ],
      citaId: confirmada.id,
    });
    await consulta({
      barberiaId: BARBERIA,
      recomendaciones: [{ servicioId: CORTE, motivo: 'c' }],
      citaId: cancelada.id,
    });
    await consulta({ barberiaId: BARBERIA, recomendaciones: [{ servicioId: CORTE, motivo: 'd' }] });
    // Asesor general (sin barberia): cuenta solo si termino en una cita de esta barberia.
    await consulta({
      barberiaId: null,
      recomendaciones: [{ codigoEstilo: 'taper' }],
      citaId: completada.id,
    });
    await consulta({ barberiaId: null, recomendaciones: [{ codigoEstilo: 'taper' }] });
    // Otra barberia y fuera del periodo: no cuentan.
    await consulta({
      barberiaId: IDS_PRUEBA.otraBarberia,
      recomendaciones: [{ servicioId: IDS_PRUEBA.servicioOtra, motivo: 'e' }],
    });
    await consulta({
      barberiaId: BARBERIA,
      recomendaciones: [{ servicioId: BARBA, motivo: 'f' }],
      creadoEn: local('2026-11-20', '10:00'),
    });

    const datos = await demanda({ periodo: 'mes' });

    expect(datos.asesor.consultas).toBe(4);
    expect(datos.asesor.conReserva).toBe(2);
    expect(datos.asesor.conversion).toBe(50);
    expect(datos.asesor.cortesMasRecomendados).toEqual([
      { servicioId: CORTE, nombre: 'Corte clasico', veces: 3 },
      { servicioId: BARBA, nombre: expect.any(String), veces: 1 },
    ]);
  });
});

describe('RN-38, AUT-09: aislamiento y filtro por barbero', () => {
  it('otra barberia → 404, barbero → 403, sin token → 401', async () => {
    const pedir = (usuarioId: string) =>
      request(app).get(ruta).query({ periodo: 'mes' }).set(auth(usuarioId));
    expect((await pedir(IDS_PRUEBA.propietarioOtra)).status).toBe(404);
    expect((await pedir(IDS_PRUEBA.barbero)).status).toBe(403);
    expect((await request(app).get(ruta).query({ periodo: 'mes' })).status).toBe(401);
  });

  it('S2 (D-85): el punto unico del plan ya protege la demanda; las estadisticas basicas siguen', async () => {
    fijarReglaPlan((_barberiaId, funcionalidad) => funcionalidad !== 'ESTADISTICAS_AVANZADAS');
    const avanzada = await request(app)
      .get(ruta)
      .query({ periodo: 'mes' })
      .set(auth(IDS_PRUEBA.propietario));
    expect(avanzada.status).toBe(403);
    expect(avanzada.body.error.codigo).toBe('PLAN_PRO_REQUERIDO');
    const basica = await request(app)
      .get(`/api/v1/barberias/${BARBERIA}/estadisticas`)
      .query({ periodo: 'mes' })
      .set(auth(IDS_PRUEBA.propietario));
    expect(basica.status).toBe(200);
  });

  it('barberoId filtra mapa, servicios y cancelaciones a ese barbero', async () => {
    await crearLuis();
    await fijarAltaMembresias();
    await cita('2026-12-15', '10:00', { estado: 'COMPLETADA' });
    await cita('2026-12-15', '11:00', { perfil: LUIS, estado: 'COMPLETADA' });

    const datos = await demanda({ periodo: 'mes', barberoId: LUIS });

    expect(datos.mapaCalor).toEqual([{ diaSemana: 2, hora: 11, citas: 1 }]);
    expect(datos.servicios.masSolicitados).toEqual([
      { servicioId: CORTE, nombre: 'Corte clasico', citas: 1 },
    ]);
    expect(datos.ocupacion.porBarbero.map((b) => b.barberoId)).toEqual([LUIS]);
  });
});

describe('EST-07, RN-EST-C (T6.9, D-85): clientes del periodo', () => {
  const TEL_A = '+593990000001';

  async function clienteNuevo(n: number) {
    await crearUsuarioDePrueba({
      id: idPrueba(n),
      nombre: `Cliente ${n}`,
      correo: `c${n}@barberly.test`,
    });
    return idPrueba(n);
  }

  it('nuevos, frecuentes y recurrentes con fusión por teléfono (D-82); sin visitas en 45 días es fijo', async () => {
    await fijarAltaMembresias();
    // A: recurrente; su cita sin cuenta con el mismo teléfono se fusiona con su cuenta.
    await baseDatos.usuario.update({
      where: { id: IDS_PRUEBA.cliente },
      data: { telefono: TEL_A },
    });
    await cita('2026-10-01', '10:00');
    await cita('2026-12-05', '10:00');
    await crearCitaDePrueba({
      barberiaId: BARBERIA,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: null,
      nombreCliente: 'A sin cuenta',
      telefonoCliente: TEL_A,
      iniciaEn: local('2026-12-08', '10:00'),
      estado: 'COMPLETADA',
    });
    // B: nuevo (primera COMPLETADA en diciembre).
    const b = await clienteNuevo(160);
    await crearCitaDePrueba({
      barberiaId: BARBERIA,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: b,
      iniciaEn: local('2026-12-03', '11:00'),
      estado: 'COMPLETADA',
    });
    // C: frecuente (4 antes + 1 en el periodo = 5).
    const c = await clienteNuevo(161);
    for (const fecha of ['2026-09-01', '2026-09-15', '2026-10-01', '2026-10-15', '2026-12-10']) {
      await crearCitaDePrueba({
        barberiaId: BARBERIA,
        perfilBarberoId: CARLOS,
        servicioId: CORTE,
        clienteId: c,
        iniciaEn: local(fecha, '12:00'),
        estado: 'COMPLETADA',
      });
    }
    // E: última COMPLETADA hace exactamente 45 días (1 de noviembre) → sin visitas en 45 días.
    const e = await clienteNuevo(162);
    await crearCitaDePrueba({
      barberiaId: BARBERIA,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: e,
      iniciaEn: local('2026-11-01', '15:00'),
      estado: 'COMPLETADA',
    });
    // F: hace 44 días → todavía no.
    const f = await clienteNuevo(163);
    await crearCitaDePrueba({
      barberiaId: BARBERIA,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: f,
      iniciaEn: local('2026-11-02', '15:00'),
      estado: 'COMPLETADA',
    });
    // G: hace 76 días, pero con una cita futura activa → no.
    const g = await clienteNuevo(164);
    await crearCitaDePrueba({
      barberiaId: BARBERIA,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: g,
      iniciaEn: local('2026-10-01', '16:00'),
      estado: 'COMPLETADA',
    });
    await crearCitaDePrueba({
      barberiaId: BARBERIA,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: g,
      iniciaEn: local('2026-12-20', '16:00'),
      estado: 'CONFIRMADA',
    });

    const datos = await demanda({ periodo: 'mes' });

    expect(datos.clientes).toEqual({
      total: 3,
      nuevos: 1,
      frecuentes: 1,
      recurrentes: 1,
      sinVisitas45: 1,
    });
  });

  it('RN-38: no fusiona con una cuenta que solo tiene historial en otra barbería ni cuenta sus citas', async () => {
    await fijarAltaMembresias();
    const TEL = '+593990000077';
    const x = await clienteNuevo(170);
    await baseDatos.usuario.update({ where: { id: x }, data: { telefono: TEL } });
    // Historial de X solo en la otra barbería (también dentro del periodo).
    for (const fecha of ['2026-10-01', '2026-12-05']) {
      await crearCitaDePrueba({
        barberiaId: IDS_PRUEBA.otraBarberia,
        perfilBarberoId: IDS_PRUEBA.perfilBarberoOtra,
        servicioId: IDS_PRUEBA.servicioOtra,
        clienteId: x,
        iniciaEn: local(fecha, '10:00'),
        estado: 'COMPLETADA',
      });
    }
    // Aquí X solo tiene una cita futura; la cita sin cuenta con su teléfono es vieja.
    await crearCitaDePrueba({
      barberiaId: BARBERIA,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: x,
      iniciaEn: local('2026-12-20', '10:00'),
      estado: 'CONFIRMADA',
    });
    await crearCitaDePrueba({
      barberiaId: BARBERIA,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: null,
      nombreCliente: 'Sin cuenta',
      telefonoCliente: TEL,
      iniciaEn: local('2026-10-01', '11:00'),
      estado: 'COMPLETADA',
    });

    const datos = await demanda({ periodo: 'mes' });

    // Sin fusionar, la cita sin cuenta es otro cliente sin cita futura: sin visitas en 45 días.
    // (Si se fusionara con X, la cita futura de X lo sacaría.) Las COMPLETADA de la otra
    // barbería no cuentan en el periodo.
    expect(datos.clientes).toEqual({
      total: 0,
      nuevos: 0,
      frecuentes: 0,
      recurrentes: 0,
      sinVisitas45: 1,
    });
  });
});
