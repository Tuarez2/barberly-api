// E4D.B, T10.7 (D-68, D-69, D-70, NOT-07, RN-NOT-D): calculo de intervalo habitual y tarea
// periodica recordar-volver con reclamo atomico, ventana horaria local y aislamiento entre barberias.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { baseDatos } from '../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../compartido/reloj';
import {
  barberoHabitualDe,
  calcularIntervaloDias,
  enHorarioAvisoVolver,
  umbralInactivoDias,
} from '../compartido/retencion';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba,
  instalarEnvioNotificacionesDePrueba,
} from '../pruebas/envio-notificaciones';
import {
  crearBarberiaDePrueba,
  crearBarberoDePrueba,
  crearCitaDePrueba,
  crearDispositivoPushDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  limpiarBase,
} from '../pruebas/fabricas';
import { recordarVolver } from './recordar-volver';

const ZONA_GYE = 'America/Guayaquil';
const MS_DIA = 24 * 60 * 60 * 1000;
// Domingo 6 dic 2026, 15:00 UTC = 10:00 America/Guayaquil (dentro de 9 <= hora < 20).
const AHORA_EN_VENTANA = new Date('2026-12-06T15:00:00.000Z');

function haceDias(base: Date, dias: number): Date {
  return new Date(base.getTime() - dias * MS_DIA);
}

beforeEach(async () => {
  await limpiarBase();
  fijarAhora(AHORA_EN_VENTANA);
  instalarEnvioNotificacionesDePrueba();
  await escenarioBase();
});

afterEach(() => {
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('D-69: calculo de intervalo habitual, umbral inactivo y ventana horaria', () => {
  it('con 1 cita devuelve 28 dias; con varias promedia hasta 5 y acota entre 7 y 90 dias', () => {
    expect(calcularIntervaloDias([haceDias(AHORA_EN_VENTANA, 28)], ZONA_GYE)).toBe(28);

    // 3 citas cada 14 dias -> promedio 14.
    expect(
      calcularIntervaloDias(
        [
          haceDias(AHORA_EN_VENTANA, 10),
          haceDias(AHORA_EN_VENTANA, 24),
          haceDias(AHORA_EN_VENTANA, 38),
        ],
        ZONA_GYE,
      ),
    ).toBe(14);

    // 6 citas: la 6.a (de hace 200 dias) no entra; las 5 mas recientes van cada 15 dias -> 15.
    expect(
      calcularIntervaloDias(
        [
          haceDias(AHORA_EN_VENTANA, 10),
          haceDias(AHORA_EN_VENTANA, 25),
          haceDias(AHORA_EN_VENTANA, 40),
          haceDias(AHORA_EN_VENTANA, 55),
          haceDias(AHORA_EN_VENTANA, 70),
          haceDias(AHORA_EN_VENTANA, 270),
        ],
        ZONA_GYE,
      ),
    ).toBe(15);

    // Limites inferior (7) y superior (90).
    expect(
      calcularIntervaloDias(
        [haceDias(AHORA_EN_VENTANA, 2), haceDias(AHORA_EN_VENTANA, 5)],
        ZONA_GYE,
      ),
    ).toBe(7);
    expect(
      calcularIntervaloDias(
        [haceDias(AHORA_EN_VENTANA, 10), haceDias(AHORA_EN_VENTANA, 160)],
        ZONA_GYE,
      ),
    ).toBe(90);
  });

  it('umbralInactivoDias aplica max(30, round(1.5 * intervalo)) y barberoHabitualDe resuelve empates al mas reciente', () => {
    expect(umbralInactivoDias(14)).toBe(30);
    expect(umbralInactivoDias(20)).toBe(30);
    expect(umbralInactivoDias(28)).toBe(42);
    expect(umbralInactivoDias(60)).toBe(90);

    const a = { id: 'b1', nombreVisible: 'Ana' };
    const b = { id: 'b2', nombreVisible: 'Beto' };
    expect(barberoHabitualDe([a, b, b])).toEqual(b);
    expect(barberoHabitualDe([a, b])).toEqual(a);
  });

  it('enHorarioAvisoVolver exige 9 <= hora local < 20 (sin incluir las 20:00)', () => {
    // Guayaquil es UTC-5: 08:59 -> 13:59Z, 09:00 -> 14:00Z, 19:59 -> 00:59Z, 20:00 -> 01:00Z.
    expect(enHorarioAvisoVolver(new Date('2026-12-06T13:59:00.000Z'), ZONA_GYE)).toBe(false);
    expect(enHorarioAvisoVolver(new Date('2026-12-06T14:00:00.000Z'), ZONA_GYE)).toBe(true);
    expect(enHorarioAvisoVolver(new Date('2026-12-07T00:59:00.000Z'), ZONA_GYE)).toBe(true);
    expect(enHorarioAvisoVolver(new Date('2026-12-07T01:00:00.000Z'), ZONA_GYE)).toBe(false);
  });
});

describe('T10.7 (D-68, D-70): recordarVolver()', () => {
  async function habilitarCliente(usuarioId = IDS_PRUEBA.cliente, volver: boolean | null = true) {
    await crearDispositivoPushDePrueba({
      usuarioId,
      token: `ExponentPushToken[volver-${usuarioId}]`,
    });
    if (volver !== null) {
      await baseDatos.preferenciaNotificacion.upsert({
        where: { usuarioId },
        create: { usuarioId, volver },
        update: { volver },
      });
    }
  }

  it('no envia cuando volver es null (sin fila o explicito) ni cuando volver es false', async () => {
    await crearDispositivoPushDePrueba({
      usuarioId: IDS_PRUEBA.cliente,
      token: 'ExponentPushToken[volver-null]',
    });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: haceDias(AHORA_EN_VENTANA, 30),
      estado: 'COMPLETADA',
    });

    // Sin fila de preferencias (volver = null).
    expect(await recordarVolver()).toEqual({ enviadas: 0 });
    expect(envioNotificacionesDePrueba.enviados).toHaveLength(0);

    // Con fila y volver = null (1.a omision).
    await baseDatos.preferenciaNotificacion.create({
      data: { usuarioId: IDS_PRUEBA.cliente, volver: null, volverPreguntadoVeces: 1 },
    });
    expect(await recordarVolver()).toEqual({ enviadas: 0 });

    // Con volver = false.
    await baseDatos.preferenciaNotificacion.update({
      where: { usuarioId: IDS_PRUEBA.cliente },
      data: { volver: false },
    });
    expect(await recordarVolver()).toEqual({ enviadas: 0 });
    expect(await baseDatos.notificacion.count({ where: { usuarioId: IDS_PRUEBA.cliente } })).toBe(
      0,
    );
  });

  it('envia TOCA_VOLVER con barberiaId, barberoId y servicioId y guarda Notificacion al cumplirse el intervalo', async () => {
    await habilitarCliente(IDS_PRUEBA.cliente, true);
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: haceDias(AHORA_EN_VENTANA, 27),
      estado: 'COMPLETADA',
    });

    // Con 27 dias todavia no cumple los 28 dias por defecto.
    expect(await recordarVolver()).toEqual({ enviadas: 0 });

    // Avanza 1 dia (28 dias locales) dentro de ventana 10:00 Guayaquil.
    fijarAhora(new Date(AHORA_EN_VENTANA.getTime() + MS_DIA));
    expect(await recordarVolver()).toEqual({ enviadas: 1 });

    expect(envioNotificacionesDePrueba.enviados).toHaveLength(1);
    expect(envioNotificacionesDePrueba.enviados[0]?.aviso.datos).toEqual({
      notificacionId: expect.any(String),
      tipo: 'TOCA_VOLVER',
      barberiaId: IDS_PRUEBA.barberia,
      barberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
    });

    const bandeja = await baseDatos.notificacion.findMany({
      where: { usuarioId: IDS_PRUEBA.cliente, tipo: 'TOCA_VOLVER' },
    });
    expect(bandeja).toHaveLength(1);
    expect(bandeja[0]?.datos).toEqual({
      tipo: 'TOCA_VOLVER',
      barberiaId: IDS_PRUEBA.barberia,
      barberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
    });
  });

  it('respeta la zona horaria local (9 <= hora < 20): a las 13:00Z envia en Madrid (14:00) pero no en Guayaquil (08:00)', async () => {
    await habilitarCliente(IDS_PRUEBA.cliente, true);
    const propietario2 = await crearUsuarioDePrueba({ correo: 'madrid@barberly.test' });
    const usuarioBarbero2 = await crearUsuarioDePrueba({ correo: 'barbero-madrid@barberly.test' });
    const { barberia: barberiaMadrid, servicios: serviciosMadrid } = await crearBarberiaDePrueba({
      propietarioId: propietario2.id,
      nombre: 'Corte Madrid',
    });
    await baseDatos.barberia.update({
      where: { id: barberiaMadrid.id },
      data: { zonaHoraria: 'Europe/Madrid', publicada: true },
    });
    const servicioMadrid = serviciosMadrid[0]!;
    const barberoMadrid = await crearBarberoDePrueba({
      barberiaId: barberiaMadrid.id,
      usuarioId: usuarioBarbero2.id,
      nombreVisible: 'Diego',
      servicioIds: [servicioMadrid.id],
    });

    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: haceDias(AHORA_EN_VENTANA, 30),
      estado: 'COMPLETADA',
    });
    await crearCitaDePrueba({
      barberiaId: barberiaMadrid.id,
      perfilBarberoId: barberoMadrid.perfil.id,
      servicioId: servicioMadrid.id,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: haceDias(AHORA_EN_VENTANA, 30),
      estado: 'COMPLETADA',
    });

    // 13:00Z = 08:00 en Guayaquil (fuera) y 14:00 en Madrid (dentro).
    fijarAhora(new Date('2026-12-06T13:00:00.000Z'));
    expect(await recordarVolver()).toEqual({ enviadas: 1 });
    expect(envioNotificacionesDePrueba.enviados).toHaveLength(1);
    expect(envioNotificacionesDePrueba.enviados[0]?.aviso.datos).toMatchObject({
      tipo: 'TOCA_VOLVER',
      barberiaId: barberiaMadrid.id,
    });

    // A las 20:00 exactas en Guayaquil (01:00Z del 7 dic) tampoco envia para Guayaquil.
    fijarAhora(new Date('2026-12-07T01:00:00.000Z'));
    expect(await recordarVolver()).toEqual({ enviadas: 0 });
  });

  it('no envia si tiene cita futura activa en esa barberia, pero si para otra barberia aislada', async () => {
    await habilitarCliente(IDS_PRUEBA.cliente, true);
    const propietario2 = await crearUsuarioDePrueba({ correo: 'otra@barberly.test' });
    const usuarioBarbero2 = await crearUsuarioDePrueba({ correo: 'barbero-sur@barberly.test' });
    const { barberia: barberia2, servicios: servicios2 } = await crearBarberiaDePrueba({
      propietarioId: propietario2.id,
      nombre: 'Barberia Sur',
    });
    await baseDatos.barberia.update({
      where: { id: barberia2.id },
      data: { publicada: true },
    });
    const servicio2 = servicios2[0]!;
    const barbero2 = await crearBarberoDePrueba({
      barberiaId: barberia2.id,
      usuarioId: usuarioBarbero2.id,
      nombreVisible: 'Leo',
      servicioIds: [servicio2.id],
    });

    // En barberia 1 tiene completada hace 35 dias PERO ya reservo para manana.
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: haceDias(AHORA_EN_VENTANA, 35),
      estado: 'COMPLETADA',
    });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: new Date(AHORA_EN_VENTANA.getTime() + MS_DIA),
      estado: 'CONFIRMADA',
    });

    // En barberia 2 tiene completada hace 35 dias y SIN cita futura.
    await crearCitaDePrueba({
      barberiaId: barberia2.id,
      perfilBarberoId: barbero2.perfil.id,
      servicioId: servicio2.id,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: haceDias(AHORA_EN_VENTANA, 35),
      estado: 'COMPLETADA',
    });

    expect(await recordarVolver()).toEqual({ enviadas: 1 });
    expect(envioNotificacionesDePrueba.enviados).toHaveLength(1);
    expect(envioNotificacionesDePrueba.enviados[0]?.aviso.datos).toEqual({
      notificacionId: expect.any(String),
      tipo: 'TOCA_VOLVER',
      barberiaId: barberia2.id,
      barberoId: barbero2.perfil.id,
      servicioId: servicio2.id,
    });
  });

  it('reclamo atomico en paralelo envia exactamente 1 aviso por ciclo y habilita un nuevo ciclo tras otra visita', async () => {
    await habilitarCliente(IDS_PRUEBA.cliente, true);
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: haceDias(AHORA_EN_VENTANA, 30),
      estado: 'COMPLETADA',
    });

    // 3 ejecuciones simultaneas: solo 1 gana el reclamo.
    const resultados = await Promise.all([recordarVolver(), recordarVolver(), recordarVolver()]);
    expect(resultados.reduce((suma, r) => suma + r.enviadas, 0)).toBe(1);
    expect(envioNotificacionesDePrueba.enviados).toHaveLength(1);
    expect(
      await baseDatos.notificacion.count({
        where: { usuarioId: IDS_PRUEBA.cliente, tipo: 'TOCA_VOLVER' },
      }),
    ).toBe(1);

    // Otra ejecucion en el mismo ciclo no vuelve a enviar.
    expect(await recordarVolver()).toEqual({ enviadas: 0 });

    // El cliente vuelve hoy (hace 0 dias respecto a AHORA_EN_VENTANA) y completa nueva cita -> intervalo = 30 dias.
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: AHORA_EN_VENTANA,
      estado: 'COMPLETADA',
    });

    // A los 30 dias de esa nueva cita, dos ejecuciones paralelas reclaman el nuevo ciclo una sola vez.
    fijarAhora(new Date(AHORA_EN_VENTANA.getTime() + 30 * MS_DIA));
    const segundoCiclo = await Promise.all([recordarVolver(), recordarVolver()]);
    expect(segundoCiclo.reduce((suma, r) => suma + r.enviadas, 0)).toBe(1);
    expect(envioNotificacionesDePrueba.enviados).toHaveLength(2);
  });
});
