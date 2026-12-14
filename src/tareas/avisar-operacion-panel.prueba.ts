// T10.45 (E4D.I, O3, D-83, D-84): pruebas unitarias/integracion de la funcion pura
// avisarOperacionPanel() sin arrancar pg-boss (D-22): ventana horaria local >= 09:00,
// CITAS_SIN_CERRAR de ayer, BARBERIA_PAUSADA vencida, idempotencia diaria y concurrencia.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { baseDatos } from '../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../compartido/reloj';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba as envio,
  instalarEnvioNotificacionesDePrueba,
} from '../pruebas/envio-notificaciones';
import {
  crearCitaDePrueba,
  crearDispositivoPushDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  limpiarBase,
} from '../pruebas/fabricas';
import { avisarOperacionPanel } from './avisar-operacion-panel';

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  instalarEnvioNotificacionesDePrueba();
  await crearDispositivoPushDePrueba({
    usuarioId: IDS_PRUEBA.propietario,
    token: 'ExponentPushToken[prop-diario]',
  });
});

afterEach(() => {
  desinstalarEnvioNotificacionesDePrueba();
  restaurarAhora();
});

describe('T10.45 (D-84): avisarOperacionPanel() — citas sin cerrar de ayer y barberia pausada', () => {
  it('antes de las 09:00 locales no emite avisos aunque haya citas sin cerrar o pausa vencida', async () => {
    // 08:30 America/Guayaquil (UTC-5) = 13:30 UTC
    fijarAhora(new Date('2026-12-09T13:30:00.000Z'));
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      estado: 'CONFIRMADA',
      iniciaEn: new Date('2026-12-08T15:00:00.000Z'),
    });
    await baseDatos.barberia.update({
      where: { id: IDS_PRUEBA.barberia },
      data: {
        publicada: true,
        visibleParaClientes: false,
        fechaRegresoEn: new Date('2026-12-09T05:00:00.000Z'),
      },
    });

    const resultado = await avisarOperacionPanel();
    expect(resultado).toEqual({ citasSinCerrar: 0, barberiasPausadas: 0 });
    expect(await baseDatos.notificacion.count()).toBe(0);
    expect(envio.enviados).toHaveLength(0);
  });

  it('a las 09:00 locales emite CITAS_SIN_CERRAR (solo CONFIRMADA de ayer) y BARBERIA_PAUSADA (solo vencida), sin push y sin duplicar en paralelo', async () => {
    // 09:00 America/Guayaquil (UTC-5) = 14:00 UTC del 2026-12-09 -> ayer local es 2026-12-08.
    fijarAhora(new Date('2026-12-09T14:00:00.000Z'));

    // 2 citas CONFIRMADA terminadas ayer local (cuentan).
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      estado: 'CONFIRMADA',
      iniciaEn: new Date('2026-12-08T15:00:00.000Z'),
    });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      estado: 'CONFIRMADA',
      iniciaEn: new Date('2026-12-08T20:00:00.000Z'),
    });
    // 1 COMPLETADA de ayer (NO cuenta) y 1 CONFIRMADA de hoy (NO cuenta).
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      estado: 'COMPLETADA',
      iniciaEn: new Date('2026-12-08T17:00:00.000Z'),
      completadaEn: new Date('2026-12-08T17:35:00.000Z'),
    });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      estado: 'CONFIRMADA',
      iniciaEn: new Date('2026-12-09T12:00:00.000Z'),
    });

    // Barberia principal pausada con fechaRegresoEn ya vencida (cuenta).
    await baseDatos.barberia.update({
      where: { id: IDS_PRUEBA.barberia },
      data: {
        publicada: true,
        visibleParaClientes: false,
        fechaRegresoEn: new Date('2026-12-09T05:00:00.000Z'),
      },
    });
    // Otra barberia pausada con fechaRegresoEn futura (NO cuenta).
    await baseDatos.barberia.update({
      where: { id: IDS_PRUEBA.otraBarberia },
      data: {
        publicada: true,
        visibleParaClientes: false,
        fechaRegresoEn: new Date('2026-12-12T05:00:00.000Z'),
      },
    });

    // Ejecucion en paralelo: nunca debe duplicar avisos del mismo dia.
    const [r1, r2] = await Promise.all([avisarOperacionPanel(), avisarOperacionPanel()]);
    expect(r1.citasSinCerrar + r2.citasSinCerrar).toBe(1);
    expect(r1.barberiasPausadas + r2.barberiasPausadas).toBe(1);

    // Repetir mas tarde el mismo dia (16:00 local) no crea duplicados.
    fijarAhora(new Date('2026-12-09T21:00:00.000Z'));
    expect(await avisarOperacionPanel()).toEqual({ citasSinCerrar: 0, barberiasPausadas: 0 });

    // Cero push por Expo.
    expect(envio.enviados).toHaveLength(0);

    const filas = await baseDatos.notificacion.findMany({
      where: { usuarioId: IDS_PRUEBA.propietario },
      orderBy: { tipo: 'asc' },
    });
    expect(filas).toHaveLength(2);
    expect(filas[0]).toMatchObject({
      barberiaId: IDS_PRUEBA.barberia,
      tipo: 'BARBERIA_PAUSADA',
      datos: { tipo: 'BARBERIA_PAUSADA', barberiaId: IDS_PRUEBA.barberia },
    });
    expect(filas[1]).toMatchObject({
      barberiaId: IDS_PRUEBA.barberia,
      tipo: 'CITAS_SIN_CERRAR',
      cuerpo: 'Tienes 2 citas de ayer pendientes de cerrar.',
      datos: { tipo: 'CITAS_SIN_CERRAR', barberiaId: IDS_PRUEBA.barberia, fecha: '2026-12-08' },
    });

    // Al dia siguiente a las 09:00 locales vuelve a avisar si sigue pausada.
    fijarAhora(new Date('2026-12-10T14:00:00.000Z'));
    const diaSiguiente = await avisarOperacionPanel();
    expect(diaSiguiente.barberiasPausadas).toBe(1);
    expect(diaSiguiente.citasSinCerrar).toBe(1); // la confirmada del 2026-12-09 paso a ser de ayer
  });
});
