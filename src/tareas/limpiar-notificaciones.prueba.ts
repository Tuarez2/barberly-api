// T8.9 (E4B.D, D-54, RN-NOT-C): prueba unitaria de la funcion pura limpiarNotificaciones() sin
// arrancar pg-boss. Borra fisicamente las notificaciones con creadoEn anterior a 60 dias.
import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { baseDatos } from '../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../compartido/reloj';
import { escenarioBase, IDS_PRUEBA, limpiarBase } from '../pruebas/fabricas';
import { limpiarNotificaciones } from './limpiar-notificaciones';

const AHORA = new Date('2026-12-04T08:00:00.000Z');

beforeEach(async () => {
  fijarAhora(AHORA);
  await limpiarBase();
  await escenarioBase();
});

afterEach(() => {
  restaurarAhora();
});

describe('T8.9 (D-54, RN-NOT-C): limpiarNotificaciones()', () => {
  it('borra las notificaciones de mas de 60 dias y conserva las de 60 y 59 dias', async () => {
    const hace61Dias = new Date('2026-10-04T07:59:59.000Z');
    const hace60DiasExactos = new Date('2026-10-05T08:00:00.000Z');
    const hace59Dias = new Date('2026-10-06T08:00:00.000Z');

    const vieja = await baseDatos.notificacion.create({
      data: {
        usuarioId: IDS_PRUEBA.cliente,
        tipo: 'CITA_CREADA',
        titulo: 'Vieja 61 dias',
        cuerpo: 'Debe borrarse',
        datos: { tipo: 'CITA_CREADA', citaId: randomUUID() },
        creadoEn: hace61Dias,
      },
    });
    const limite = await baseDatos.notificacion.create({
      data: {
        usuarioId: IDS_PRUEBA.cliente,
        tipo: 'RECORDATORIO_CITA',
        titulo: 'Limite 60 dias',
        cuerpo: 'Debe quedarse',
        datos: { tipo: 'RECORDATORIO_CITA', citaId: randomUUID() },
        creadoEn: hace60DiasExactos,
      },
    });
    const reciente = await baseDatos.notificacion.create({
      data: {
        usuarioId: IDS_PRUEBA.cliente,
        tipo: 'CITA_CANCELADA',
        titulo: 'Reciente 59 dias',
        cuerpo: 'Debe quedarse',
        datos: { tipo: 'CITA_CANCELADA', citaId: randomUUID() },
        creadoEn: hace59Dias,
      },
    });

    const primera = await limpiarNotificaciones();
    expect(primera).toEqual({ eliminadas: 1 });

    const restantes = await baseDatos.notificacion.findMany({ select: { id: true } });
    expect(restantes.map((r) => r.id).sort()).toEqual([limite.id, reciente.id].sort());
    expect(restantes.some((r) => r.id === vieja.id)).toBe(false);

    // Repetir la purga es idempotente y no borra nada mas.
    const segunda = await limpiarNotificaciones();
    expect(segunda).toEqual({ eliminadas: 0 });
  });
});
