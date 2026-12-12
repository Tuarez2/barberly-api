// T8.15 (E4B.F-05, D-57, RN-NOT-D): funcion pura solicitarResenas() con fijarAhora, sin pg-boss.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { baseDatos } from '../compartido/base-datos';
import {
  fijarEnvioNotificaciones,
  restaurarEnvioNotificaciones,
} from '../compartido/envio-notificaciones';
import { fijarAhora, restaurarAhora } from '../compartido/reloj';
import { envioNotificacionesDePrueba } from '../pruebas/envio-notificaciones';
import {
  crearCitaDePrueba,
  crearClienteDePrueba,
  crearDispositivoPushDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  limpiarBase,
} from '../pruebas/fabricas';
import { solicitarResenas } from './solicitar-resenas';

const AHORA = new Date('2026-12-10T18:00:00.000Z');
const MS_MINUTO = 60 * 1000;
const MS_HORA = 60 * MS_MINUTO;

beforeEach(async () => {
  fijarAhora(AHORA);
  envioNotificacionesDePrueba.reiniciar();
  fijarEnvioNotificaciones(envioNotificacionesDePrueba);
  await limpiarBase();
  await escenarioBase();
});

afterEach(() => {
  restaurarAhora();
  restaurarEnvioNotificaciones();
});

describe('T8.15 (D-57): trabajo periodico solicitarResenas()', () => {
  it('respeta la ventana de 2 h a 48 h, guarda Notificacion, envia push RESENA_SOLICITADA y no duplica en paralelo', async () => {
    await crearDispositivoPushDePrueba({
      usuarioId: IDS_PRUEBA.cliente,
      token: 'ExponentPushToken[resena-cliente]',
    });

    // 1) Hace 1 h 59 min -> demasiado reciente (NO).
    const muyReciente = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: new Date(AHORA.getTime() - 3 * MS_HORA),
      completadaEn: new Date(AHORA.getTime() - (2 * MS_HORA - MS_MINUTO)),
      estado: 'COMPLETADA',
    });

    // 2) Hace 2 h 1 min -> elegible (SI).
    const elegible = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: new Date(AHORA.getTime() - 4 * MS_HORA),
      completadaEn: new Date(AHORA.getTime() - (2 * MS_HORA + MS_MINUTO)),
      estado: 'COMPLETADA',
    });

    // 3) Hace 49 h -> fuera de ventana (NO).
    const muyVieja = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: new Date(AHORA.getTime() - 50 * MS_HORA),
      completadaEn: new Date(AHORA.getTime() - 49 * MS_HORA),
      estado: 'COMPLETADA',
    });

    // 4) Elegible pero ya tiene resena -> NO.
    const yaResenada = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: new Date(AHORA.getTime() - 6 * MS_HORA),
      completadaEn: new Date(AHORA.getTime() - 5 * MS_HORA),
      estado: 'COMPLETADA',
    });
    await baseDatos.resena.create({
      data: {
        citaId: yaResenada.id,
        barberiaId: IDS_PRUEBA.barberia,
        clienteId: IDS_PRUEBA.cliente,
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        calificacion: 5,
      },
    });

    // Dos ejecuciones en paralelo -> solo 1 aviso enviado.
    const [r1, r2] = await Promise.all([solicitarResenas(), solicitarResenas()]);
    expect(r1.enviadas + r2.enviadas).toBe(1);

    expect(envioNotificacionesDePrueba.enviados).toHaveLength(1);
    expect(envioNotificacionesDePrueba.enviados[0]?.aviso).toEqual({
      titulo: '¿Cómo te fue?',
      cuerpo: 'Cuéntanos qué tal estuvo tu visita en Barberia Centro',
      datos: {
        notificacionId: expect.any(String),
        tipo: 'RESENA_SOLICITADA',
        citaId: elegible.id,
        barberiaId: IDS_PRUEBA.barberia,
      },
    });

    const notificaciones = await baseDatos.notificacion.findMany({
      where: { usuarioId: IDS_PRUEBA.cliente },
    });
    expect(notificaciones).toHaveLength(1);
    expect(notificaciones[0]?.tipo).toBe('RESENA_SOLICITADA');

    const [cReciente, cElegible, cVieja] = await Promise.all([
      baseDatos.cita.findUniqueOrThrow({ where: { id: muyReciente.id } }),
      baseDatos.cita.findUniqueOrThrow({ where: { id: elegible.id } }),
      baseDatos.cita.findUniqueOrThrow({ where: { id: muyVieja.id } }),
    ]);
    expect(cReciente.resenaSolicitadaEn).toBeNull();
    expect(cElegible.resenaSolicitadaEn?.toISOString()).toBe(AHORA.toISOString());
    expect(cVieja.resenaSolicitadaEn).toBeNull();
  });

  it('RN-NOT-D: con preferencia resenas=false marca resenaSolicitadaEn sin enviar push ni insertar Notificacion', async () => {
    await crearDispositivoPushDePrueba({
      usuarioId: IDS_PRUEBA.cliente,
      token: 'ExponentPushToken[resena-apagada]',
    });
    await baseDatos.preferenciaNotificacion.create({
      data: { usuarioId: IDS_PRUEBA.cliente, resenas: false },
    });

    const cita = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: new Date(AHORA.getTime() - 4 * MS_HORA),
      completadaEn: new Date(AHORA.getTime() - 3 * MS_HORA),
      estado: 'COMPLETADA',
    });

    await solicitarResenas();

    const actualizada = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } });
    expect(actualizada.resenaSolicitadaEn?.toISOString()).toBe(AHORA.toISOString());
    expect(envioNotificacionesDePrueba.enviados).toHaveLength(0);
    expect(await baseDatos.notificacion.count({ where: { usuarioId: IDS_PRUEBA.cliente } })).toBe(
      0,
    );
  });

  it('no notifica ni crea Notificacion si el cliente elimino su cuenta (activo=false) dentro de las 48 h', async () => {
    const clienteInactivo = await crearClienteDePrueba({
      nombre: 'Usuario eliminado',
      correo: 'eliminado-test@barberly.invalid',
      activo: false,
    });
    const cita = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: clienteInactivo.id,
      iniciaEn: new Date(AHORA.getTime() - 4 * MS_HORA),
      completadaEn: new Date(AHORA.getTime() - 3 * MS_HORA),
      estado: 'COMPLETADA',
    });

    const resultado = await solicitarResenas();
    expect(resultado.enviadas).toBe(0);
    expect(envioNotificacionesDePrueba.enviados).toHaveLength(0);
    expect(await baseDatos.notificacion.count({ where: { usuarioId: clienteInactivo.id } })).toBe(
      0,
    );
    const citaDespues = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } });
    expect(citaDespues.resenaSolicitadaEn).toBeNull();
  });
  it('D-67: una cita COMPLETADA sin cliente con cuenta (clienteId nulo) se ignora: sin aviso, sin Notificacion y sin marca', async () => {
    await crearDispositivoPushDePrueba({
      usuarioId: IDS_PRUEBA.cliente,
      token: 'ExponentPushToken[resena-control]',
    });
    const manual = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: null,
      nombreCliente: 'Ana Perez',
      telefonoCliente: '+593991234567',
      iniciaEn: new Date(AHORA.getTime() - 4 * MS_HORA),
      completadaEn: new Date(AHORA.getTime() - 3 * MS_HORA),
      estado: 'COMPLETADA',
    });
    // Control: una con cuenta, en la misma ventana, si se solicita.
    const conCuenta = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: new Date(AHORA.getTime() - 5 * MS_HORA),
      completadaEn: new Date(AHORA.getTime() - 3 * MS_HORA),
      estado: 'COMPLETADA',
    });

    const resultado = await solicitarResenas();

    expect(resultado.enviadas).toBe(1);
    expect(envioNotificacionesDePrueba.enviados).toHaveLength(1);
    expect(await baseDatos.notificacion.count()).toBe(1);
    expect(
      (await baseDatos.cita.findUniqueOrThrow({ where: { id: manual.id } })).resenaSolicitadaEn,
    ).toBeNull();
    expect(
      (await baseDatos.cita.findUniqueOrThrow({ where: { id: conCuenta.id } })).resenaSolicitadaEn,
    ).not.toBeNull();
  });
});
