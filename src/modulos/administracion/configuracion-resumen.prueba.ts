// T9.3 (E4C.E, PNL-02, PNL-03, ADM-13, D-07, RN-ADM-B, RN-20, RN-37, RN-38, D-18, D-41).
// Especificacion: docs/especificaciones/panel-2.md ("Configura tu barberia" y API).
// - GET /barberias/:id/configuracion → 200 { datos: { publicada, activo, progreso: { completos, total },
//   pasos: [{ codigo, requerido, completo, cantidad? }] } } en el orden de la tabla de la spec.
// - GET /barberias/:id/resumen?fecha? → 200 { datos: { fecha, citas: { total, completadas, porAtender,
//   canceladas, ausentes }, ingresos, ocupacion, proximas: [<citaAgenda>], avisos: [{ tipo, cantidad,
//   barberoId?, nombre?, membresiaId? }] } }. barberoId = id del PerfilBarbero (como citaAgenda.barbero.id).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { reiniciarLimites } from '../../compartido/limites';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import type { EstadoCita, EstadoPago, TipoPago } from '../../generado/prisma/client';
import {
  crearBarberiaDePrueba,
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
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const CORTE = IDS_PRUEBA.servicioCorte; // 30 min
const PROPIETARIO = IDS_PRUEBA.propietario;
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const CLIENTE = IDS_PRUEBA.cliente;
const NUEVA = idPrueba(210);

const HOY = '2026-12-01';
const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}:00-05:00`);

const CODIGOS = [
  'DATOS',
  'UBICACION',
  'SERVICIOS',
  'HORARIO',
  'EQUIPO',
  'HORARIO_BARBEROS',
  'PORTADA',
];
const HISTORICOS = ['DATOS', 'SERVICIOS', 'HORARIO', 'EQUIPO'];

interface Paso {
  codigo: string;
  requerido: boolean;
  completo: boolean;
  cantidad?: number;
}
interface Aviso {
  tipo: string;
  cantidad: number;
  barberoId?: string;
  nombre?: string;
  membresiaId?: string;
}

const como = (usuarioId: string) => cabeceraDePrueba(tokenDePrueba(usuarioId));

function configuracion(barberiaId: string, usuarioId: string = PROPIETARIO) {
  return request(app).get(`${RUTA}/${barberiaId}/configuracion`).set(como(usuarioId));
}
function resumen(barberiaId: string, consulta = '', usuarioId: string = PROPIETARIO) {
  return request(app).get(`${RUTA}/${barberiaId}/resumen${consulta}`).set(como(usuarioId));
}
function paso(cuerpo: { datos: { pasos: Paso[] } }, codigo: string): Paso {
  const encontrado = cuerpo.datos.pasos.find((p) => p.codigo === codigo);
  expect(encontrado, `paso ${codigo}`).toBeDefined();
  return encontrado!;
}
function esperarError(
  respuesta: { status: number; body: { error?: { codigo: string } } },
  estado: number,
  codigo: string,
) {
  expect(respuesta.status).toBe(estado);
  expect(respuesta.body.error?.codigo).toBe(codigo);
}

// Horario propio de Carlos (D-31), los 7 dias.
const horarioDeCarlos = (horaApertura = '09:00', horaCierre = '13:00') =>
  crearHorarioDePrueba({ barberiaId: CENTRO, perfilBarberoId: CARLOS, horaApertura, horaCierre });

async function pago(
  citaId: string,
  tipo: TipoPago,
  monto: string,
  estado: EstadoPago = 'APROBADO',
  barberiaId: string = CENTRO,
) {
  return baseDatos.pago.create({
    data: { citaId, barberiaId, tipo, metodo: 'EFECTIVO', monto, estado },
  });
}
async function cita(hora: string, estado: EstadoCita = 'CONFIRMADA', fecha: string = HOY) {
  return crearCitaDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: CARLOS,
    servicioId: CORTE,
    iniciaEn: local(fecha, hora),
    estado,
  });
}

beforeEach(async () => {
  await limpiarBase();
  reiniciarLimites();
  fijarAhora(local(HOY, '20:00'));
  await escenarioBase();
});
afterEach(() => restaurarAhora());
afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('PNL-03, ADM-13: GET /barberias/:id/configuracion', () => {
  it('barberia recien creada: solo DATOS completo, progreso 1/6, publicada false', async () => {
    await crearBarberiaDePrueba({
      id: NUEVA,
      propietarioId: PROPIETARIO,
      servicios: [],
      conHorario: false,
    });
    const r = await configuracion(NUEVA);
    expect(r.status).toBe(200);
    expect(r.body.datos.publicada).toBe(false);
    expect(r.body.datos.activo).toBe(true);
    expect(r.body.datos.progreso).toEqual({ completos: 1, total: 6 });
    expect(paso(r.body, 'DATOS').completo).toBe(true);
    for (const codigo of ['SERVICIOS', 'HORARIO', 'EQUIPO']) {
      expect(paso(r.body, codigo).completo).toBe(false);
    }
  });

  it('D-07: servicio y horario sin barbero da 3/6 con EQUIPO incompleto', async () => {
    await crearBarberiaDePrueba({ id: NUEVA, propietarioId: PROPIETARIO });
    const r = await configuracion(NUEVA);
    expect(r.status).toBe(200);
    expect(r.body.datos.publicada).toBe(false);
    expect(r.body.datos.progreso).toEqual({ completos: 3, total: 6 });
    expect(paso(r.body, 'SERVICIOS').completo).toBe(true);
    expect(paso(r.body, 'HORARIO').completo).toBe(true);
    expect(paso(r.body, 'EQUIPO').completo).toBe(false);
  });

  it('RN-ADM-B: completa da 4/4 y publicada coincide con Barberia.publicada', async () => {
    const r = await configuracion(CENTRO);
    expect(r.status).toBe(200);
    const fila = await baseDatos.barberia.findUniqueOrThrow({ where: { id: CENTRO } });
    expect(fila.publicada).toBe(true);
    expect(r.body.datos.publicada).toBe(true);
    expect(r.body.datos.publicada).toBe(fila.publicada);
    expect(r.body.datos.progreso).toEqual({ completos: 4, total: 4 });
    for (const codigo of HISTORICOS) expect(paso(r.body, codigo).completo).toBe(true);
  });

  it('RN-ADM-B: publicada es el valor guardado aunque la regla diga otra cosa', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });
    const r = await configuracion(CENTRO);
    expect(r.status).toBe(200);
    expect(r.body.datos.publicada).toBe(false);
    for (const codigo of HISTORICOS) expect(paso(r.body, codigo).completo).toBe(true);
    expect(r.body.datos.progreso).toEqual({ completos: 4, total: 6 });
  });

  it('devuelve los 7 pasos en orden, con 4 requeridos si ya estaba publicada sin pin ni horario propio', async () => {
    const r = await configuracion(CENTRO);
    const pasos = r.body.datos.pasos as Paso[];
    expect(pasos.map((p) => p.codigo)).toEqual(CODIGOS);
    expect(pasos.map((p) => p.requerido)).toEqual([true, false, true, true, true, false, false]);
  });

  it('HORARIO_BARBEROS: incompleto con cantidad de barberos sin horario propio (D-31)', async () => {
    const r = await configuracion(CENTRO);
    const p = paso(r.body, 'HORARIO_BARBEROS');
    expect(p.completo).toBe(false);
    expect(p.cantidad).toBe(1);
    // No afecta el progreso: cuenta solo los requeridos.
    expect(r.body.datos.progreso).toEqual({ completos: 4, total: 4 });

    await horarioDeCarlos();
    const despues = await configuracion(CENTRO);
    expect(paso(despues.body, 'HORARIO_BARBEROS').completo).toBe(true);
  });

  it('PORTADA y UBICACION (D-58): completos solo con portada y con latitud y longitud', async () => {
    const antes = await configuracion(CENTRO);
    expect(paso(antes.body, 'PORTADA').completo).toBe(false);
    expect(paso(antes.body, 'UBICACION').completo).toBe(false);

    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { archivoPortada: 'portadas/centro.jpg' },
    });
    const conPortada = await configuracion(CENTRO);
    expect(paso(conPortada.body, 'PORTADA').completo).toBe(true);
    expect(paso(conPortada.body, 'UBICACION').completo).toBe(false);

    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { latitud: '-2.170998', longitud: '-79.922359' },
    });
    const conUbicacion = await configuracion(CENTRO);
    expect(paso(conUbicacion.body, 'UBICACION').completo).toBe(true);
  });

  describe('acceso', () => {
    it('sin token responde 401 AUTENTICACION_REQUERIDA', async () => {
      const r = await request(app).get(`${RUTA}/${CENTRO}/configuracion`);
      esperarError(r, 401, 'AUTENTICACION_REQUERIDA');
    });
    it('barbero responde 403 ACCESO_DENEGADO', async () => {
      esperarError(await configuracion(CENTRO, USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
    });
    it('D-18: cliente sin membresia responde 404 NO_ENCONTRADO', async () => {
      esperarError(await configuracion(CENTRO, CLIENTE), 404, 'NO_ENCONTRADO');
    });
    it('D-18: usuario sin membresia en la barberia responde 404 NO_ENCONTRADO', async () => {
      await crearUsuarioDePrueba({ id: idPrueba(150), correo: 'sin.membresia@barberly.test' });
      esperarError(await configuracion(CENTRO, idPrueba(150)), 404, 'NO_ENCONTRADO');
    });
    it('otra barberia: propietario de Norte sobre Centro responde 404 NO_ENCONTRADO', async () => {
      esperarError(await configuracion(CENTRO, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
      esperarError(await configuracion(NORTE, PROPIETARIO), 404, 'NO_ENCONTRADO');
    });
  });
});

describe('PNL-02: GET /barberias/:id/resumen', () => {
  it('RN-37: ingresos "25.00" con dos COMPLETADAS (FINAL 10.00 y 15.00); la CONFIRMADA no suma', async () => {
    const a = await cita('09:00', 'COMPLETADA');
    const b = await cita('10:00', 'COMPLETADA');
    const c = await cita('11:00', 'CONFIRMADA');
    await pago(a.id, 'FINAL', '10.00');
    await pago(b.id, 'FINAL', '15.00');
    await pago(c.id, 'FINAL', '20.00', 'PENDIENTE');
    const r = await resumen(CENTRO, `?fecha=${HOY}`);
    expect(r.status).toBe(200);
    expect(r.body.datos.fecha).toBe(HOY);
    expect(r.body.datos.ingresos).toBe('25.00');
    expect(r.body.datos.citas).toEqual({
      total: 3,
      completadas: 2,
      porAtender: 1,
      canceladas: 0,
      ausentes: 0,
    });
  });

  it('RN-37: sin pagos los ingresos son "0.00"', async () => {
    await cita('09:00', 'COMPLETADA');
    const r = await resumen(CENTRO, `?fecha=${HOY}`);
    expect(r.body.datos.ingresos).toBe('0.00');
  });

  it('RN-37: anticipo APROBADO de cita CANCELADA tarde suma (conservado); REEMBOLSADO no', async () => {
    const conservado = await cita('09:00', 'CANCELADA');
    const devuelto = await cita('10:00', 'CANCELADA');
    await pago(conservado.id, 'ANTICIPO', '2.00', 'APROBADO');
    await pago(devuelto.id, 'ANTICIPO', '3.00', 'REEMBOLSADO');
    const r = await resumen(CENTRO, `?fecha=${HOY}`);
    expect(r.body.datos.ingresos).toBe('2.00');
    expect(r.body.datos.citas.canceladas).toBe(2);
  });

  it('cuenta AUSENTE y PENDIENTE (por atender)', async () => {
    await cita('09:00', 'AUSENTE');
    await cita('10:00', 'PENDIENTE');
    const r = await resumen(CENTRO, `?fecha=${HOY}`);
    expect(r.body.datos.citas).toMatchObject({ total: 2, ausentes: 1, porAtender: 1 });
  });

  it('RN-38: no mezcla citas ni pagos de otra barberia', async () => {
    const ajena = await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: IDS_PRUEBA.perfilBarberoOtra,
      servicioId: IDS_PRUEBA.servicioOtra,
      iniciaEn: local(HOY, '09:00'),
      estado: 'COMPLETADA',
    });
    await pago(ajena.id, 'FINAL', '99.00', 'APROBADO', NORTE);
    const r = await resumen(CENTRO, `?fecha=${HOY}`);
    expect(r.body.datos.citas.total).toBe(0);
    expect(r.body.datos.ingresos).toBe('0.00');
  });

  it('ocupacion 25: barbero 09:00-13:00 (240 min) con 60 min de citas activas y completadas', async () => {
    await horarioDeCarlos('09:00', '13:00');
    await cita('09:00', 'COMPLETADA');
    await cita('10:00', 'CONFIRMADA');
    await cita('11:00', 'CANCELADA'); // no ocupa
    const r = await resumen(CENTRO, `?fecha=${HOY}`);
    expect(r.body.datos.ocupacion).toBe(25);
  });

  it('ocupacion 0 sin minutos laborables (barbero sin horario propio)', async () => {
    await cita('09:00', 'COMPLETADA');
    const r = await resumen(CENTRO, `?fecha=${HOY}`);
    expect(r.body.datos.ocupacion).toBe(0);
  });

  it('RN-38: sin fecha usa hoy en zonaHoraria, no la fecha UTC (22:30 local del 30/11 = 03:30Z del 01/12)', async () => {
    fijarAhora(new Date('2026-12-01T03:30:00Z'));
    const r = await resumen(CENTRO);
    expect(r.status).toBe(200);
    expect(r.body.datos.fecha).toBe('2026-11-30');
  });

  it('RN-34: PENDIENTE con anticipo vencido no cuenta en porAtender, ocupacion ni proximas; la vigente si', async () => {
    fijarAhora(local(HOY, '10:00'));
    await horarioDeCarlos('09:00', '13:00');
    const vencida = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: local(HOY, '11:00'),
      estado: 'PENDIENTE',
      anticipoVenceEn: new Date(local(HOY, '10:00').getTime() - 60_000),
    });
    const vigenteA = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: local(HOY, '12:00'),
      estado: 'PENDIENTE',
      anticipoVenceEn: new Date(local(HOY, '10:00').getTime() + 10 * 60_000),
    });
    const vigenteB = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      iniciaEn: local(HOY, '12:30'),
      estado: 'PENDIENTE',
      anticipoVenceEn: new Date(local(HOY, '10:00').getTime() + 10 * 60_000),
    });
    const r = await resumen(CENTRO, `?fecha=${HOY}`);
    expect(r.status).toBe(200);
    expect(r.body.datos.citas.porAtender).toBe(2);
    expect(r.body.datos.ocupacion).toBe(25); // 60 de 240 min; la vencida no suma
    const ids = (r.body.datos.proximas as { id: string }[]).map((c) => c.id);
    expect(ids).toEqual([vigenteA.id, vigenteB.id]);
    expect(ids).not.toContain(vencida.id);
  });

  it('fecha inexistente "2026-02-30" responde 422 DATOS_INVALIDOS', async () => {
    esperarError(await resumen(CENTRO, '?fecha=2026-02-30'), 422, 'DATOS_INVALIDOS');
  });

  it('fecha explicita se devuelve tal cual', async () => {
    const r = await resumen(CENTRO, '?fecha=2026-12-15');
    expect(r.status).toBe(200);
    expect(r.body.datos.fecha).toBe('2026-12-15');
  });

  it.each(['2026-13-45', 'hoy', '01-12-2026', '2026-12-1'])(
    'fecha invalida "%s" responde 422 DATOS_INVALIDOS',
    async (fecha) => {
      esperarError(await resumen(CENTRO, `?fecha=${fecha}`), 422, 'DATOS_INVALIDOS');
    },
  );

  it('campo extra en la consulta responde 422 DATOS_INVALIDOS', async () => {
    esperarError(await resumen(CENTRO, '?otro=1'), 422, 'DATOS_INVALIDOS');
  });

  describe('proximas', () => {
    it('como mucho 5 citas activas desde ahora, en orden y con forma citaAgenda', async () => {
      fijarAhora(local(HOY, '10:00'));
      await cita('09:00', 'CONFIRMADA'); // ya paso
      await cita('10:30', 'CANCELADA'); // no activa
      for (const hora of ['11:00', '12:00', '14:00', '15:00', '16:00', '17:00']) {
        await cita(hora, 'CONFIRMADA');
      }
      const r = await resumen(CENTRO);
      const proximas = r.body.datos.proximas as {
        id: string;
        estado: string;
        iniciaEn: string;
        pendienteDeCierre: boolean;
        barbero: { id: string; nombreVisible: string };
        servicio: { id: string };
      }[];
      expect(proximas).toHaveLength(5);
      expect(proximas.map((c) => c.iniciaEn)).toEqual([
        local(HOY, '11:00').toISOString(),
        local(HOY, '12:00').toISOString(),
        local(HOY, '14:00').toISOString(),
        local(HOY, '15:00').toISOString(),
        local(HOY, '16:00').toISOString(),
      ]);
      expect(proximas[0]).toMatchObject({
        estado: 'CONFIRMADA',
        pendienteDeCierre: false,
        barbero: { id: CARLOS, nombreVisible: 'Carlos' },
        servicio: { id: CORTE },
      });
    });

    it('vacia sin citas futuras', async () => {
      const r = await resumen(CENTRO);
      expect(r.body.datos.proximas).toEqual([]);
    });
  });

  describe('avisos', () => {
    const avisos = (r: { body: { datos: { avisos: Aviso[] } } }) => r.body.datos.avisos;

    it('RN-20: CITAS_SIN_CERRAR por barbero, con cantidad de confirmadas con fin hace mas de 24 h', async () => {
      fijarAhora(local(HOY, '10:00'));
      await cita('09:00', 'CONFIRMADA', '2026-11-28');
      await cita('11:00', 'CONFIRMADA', '2026-11-29');
      await cita('10:00', 'CONFIRMADA', '2026-11-30'); // termina 10:30: aun no pasan 24 h
      const r = await resumen(CENTRO);
      const aviso = avisos(r).find((a) => a.tipo === 'CITAS_SIN_CERRAR');
      expect(aviso).toMatchObject({ cantidad: 2, barberoId: CARLOS, nombre: 'Carlos' });
    });

    it('INVITACION_PENDIENTE: una por membresia INVITADO', async () => {
      const invitado = await crearUsuarioDePrueba({
        id: idPrueba(160),
        correo: 'inv@barberly.test',
      });
      const membresia = await baseDatos.membresia.create({
        data: { usuarioId: invitado.id, barberiaId: CENTRO, rol: 'BARBERO', estado: 'INVITADO' },
      });
      const r = await resumen(CENTRO);
      const aviso = avisos(r).find((a) => a.tipo === 'INVITACION_PENDIENTE');
      expect(aviso).toMatchObject({ cantidad: 1, membresiaId: membresia.id });
    });

    it('D-31: BARBERO_SIN_HORARIO por barbero sin horario propio; desaparece al tenerlo', async () => {
      const r = await resumen(CENTRO);
      const aviso = avisos(r).find((a) => a.tipo === 'BARBERO_SIN_HORARIO');
      expect(aviso).toMatchObject({ cantidad: 1, barberoId: CARLOS, nombre: 'Carlos' });

      await horarioDeCarlos();
      const despues = await resumen(CENTRO);
      expect(avisos(despues).some((a) => a.tipo === 'BARBERO_SIN_HORARIO')).toBe(false);
    });

    it('RN-05: CITAS_FUERA_DE_HORARIO cuenta citas futuras activas fuera del horario vigente', async () => {
      fijarAhora(local(HOY, '10:00'));
      await horarioDeCarlos('09:00', '13:00');
      await cita('10:00', 'CONFIRMADA', '2026-12-02'); // dentro
      await cita('16:00', 'CONFIRMADA', '2026-12-02'); // fuera
      await cita('17:00', 'CANCELADA', '2026-12-02'); // cancelada: no cuenta
      const r = await resumen(CENTRO);
      const aviso = avisos(r).find((a) => a.tipo === 'CITAS_FUERA_DE_HORARIO');
      expect(aviso).toMatchObject({ cantidad: 1 });
    });

    it('sin novedades: avisos vacios', async () => {
      await horarioDeCarlos();
      const r = await resumen(CENTRO);
      expect(avisos(r)).toEqual([]);
    });
  });

  describe('T8.65: ingresosEsperados, serieSemanal y comparacionSemanaAnterior', () => {
    it('calcula ingresosEsperados = cobrado + PENDIENTE vigentes y CONFIRMADA (sin vencidas ni canceladas)', async () => {
      fijarAhora(local(HOY, '10:00'));
      const completada = await cita('09:00', 'COMPLETADA');
      await pago(completada.id, 'FINAL', '12.50');
      // Precio de CORTE en fabrica es 10.00 (o el configurado)
      const confirmada = await cita('11:00', 'CONFIRMADA');
      const pendienteVigente = await crearCitaDePrueba({
        barberiaId: CENTRO,
        perfilBarberoId: CARLOS,
        servicioId: CORTE,
        iniciaEn: local(HOY, '12:00'),
        estado: 'PENDIENTE',
        anticipoVenceEn: new Date(local(HOY, '10:00').getTime() + 10 * 60_000),
      });
      await baseDatos.cita.update({
        where: { id: pendienteVigente.id },
        data: { precioReserva: '15.25' },
      });
      const pendienteVencida = await crearCitaDePrueba({
        barberiaId: CENTRO,
        perfilBarberoId: CARLOS,
        servicioId: CORTE,
        iniciaEn: local(HOY, '13:00'),
        estado: 'PENDIENTE',
        anticipoVenceEn: new Date(local(HOY, '10:00').getTime() - 60_000), // vencida: no suma
      });
      await baseDatos.cita.update({
        where: { id: pendienteVencida.id },
        data: { precioReserva: '50.00' },
      });
      await cita('14:00', 'CANCELADA'); // no suma

      const esperado = (12.5 + Number(confirmada.precioReserva) + 15.25).toFixed(2);
      const r = await resumen(CENTRO, `?fecha=${HOY}`);
      expect(r.status).toBe(200);
      expect(r.body.datos.ingresos).toBe('12.50');
      expect(r.body.datos.ingresosEsperados).toBe(esperado);
    });

    it('devuelve serieSemanal de 7 dias locales y comparacionSemanaAnterior aislada por barberia y zona horaria', async () => {
      // HOY = 2026-12-01 (martes). Semana actual: 2026-11-25..2026-12-01. Semana anterior: 2026-11-18..2026-11-24.
      fijarAhora(local(HOY, '12:00'));
      await horarioDeCarlos('09:00', '13:00'); // 240 min diarios (lunes a sabado)

      // 2026-11-30 22:30 local = 2026-12-01T03:30Z UTC -> debe caer en 2026-11-30 (RN-38), no en HOY.
      const citaNoche = await cita('22:30', 'COMPLETADA', '2026-11-30');
      await pago(citaNoche.id, 'FINAL', '18.50');

      const citaHoy = await cita('10:00', 'COMPLETADA', HOY);
      await pago(citaHoy.id, 'FINAL', '11.50');

      // Semana anterior: 2026-11-24 (martes)
      const citaPrevia = await cita('09:00', 'COMPLETADA', '2026-11-24');
      await pago(citaPrevia.id, 'FINAL', '10.00');

      // Otra barberia en el mismo rango: nunca debe contaminar la serie ni la comparacion.
      const ajena = await crearCitaDePrueba({
        barberiaId: NORTE,
        perfilBarberoId: IDS_PRUEBA.perfilBarberoOtra,
        servicioId: IDS_PRUEBA.servicioOtra,
        iniciaEn: local(HOY, '09:00'),
        estado: 'COMPLETADA',
      });
      await pago(ajena.id, 'FINAL', '999.00', 'APROBADO', NORTE);

      const r = await resumen(CENTRO, `?fecha=${HOY}`);
      expect(r.status).toBe(200);
      const serie = r.body.datos.serieSemanal as {
        fecha: string;
        citas: number;
        ingresos: string;
        ocupacion: number;
      }[];
      expect(serie).toHaveLength(7);
      expect(serie[0]!.fecha).toBe('2026-11-25');
      expect(serie[5]).toMatchObject({ fecha: '2026-11-30', citas: 1, ingresos: '18.50' });
      expect(serie[6]).toMatchObject({ fecha: HOY, citas: 1, ingresos: '11.50' });
      expect(r.body.datos.comparacionSemanaAnterior).toMatchObject({
        citasActual: 2,
        citasAnterior: 1,
        ingresosActual: '30.00',
        ingresosAnterior: '10.00',
      });
    });
  });

  describe('acceso', () => {
    it('sin token responde 401 AUTENTICACION_REQUERIDA', async () => {
      const r = await request(app).get(`${RUTA}/${CENTRO}/resumen`);
      esperarError(r, 401, 'AUTENTICACION_REQUERIDA');
    });
    it('barbero responde 403 ACCESO_DENEGADO', async () => {
      esperarError(await resumen(CENTRO, '', USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
    });
    it('D-18: cliente sin membresia responde 404 NO_ENCONTRADO', async () => {
      esperarError(await resumen(CENTRO, '', CLIENTE), 404, 'NO_ENCONTRADO');
    });
    it('D-18: usuario sin membresia en la barberia responde 404 NO_ENCONTRADO', async () => {
      await crearUsuarioDePrueba({ id: idPrueba(150), correo: 'sin.membresia@barberly.test' });
      esperarError(await resumen(CENTRO, '', idPrueba(150)), 404, 'NO_ENCONTRADO');
    });
    it('otra barberia: propietario de Norte sobre Centro responde 404 NO_ENCONTRADO', async () => {
      esperarError(await resumen(CENTRO, '', PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
      esperarError(await resumen(NORTE, '', PROPIETARIO), 404, 'NO_ENCONTRADO');
    });
  });
});
