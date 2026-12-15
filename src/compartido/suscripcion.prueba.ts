import { describe, expect, it } from 'vitest';

import {
  agregarDias,
  agregarMes,
  estadoSuscripcion,
  limiteBarberos,
  planEfectivo,
} from './suscripcion';

describe('D-94 y D-95, estado efectivo desde el reloj', () => {
  const vence = new Date('2027-01-15T05:00:00.000Z');
  const graciaVenceEn = agregarDias(vence, 5);
  const prueba = {
    plan: 'PRO' as const,
    estado: 'PRUEBA' as const,
    periodoVenceEn: null,
    pruebaVenceEn: vence,
    graciaVenceEn,
  };

  it('usa extremos exclusivos y mantiene el plan durante la gracia', () => {
    expect(estadoSuscripcion(prueba, new Date(vence.getTime() - 1))).toBe('PRUEBA');
    expect(estadoSuscripcion(prueba, vence)).toBe('GRACIA');
    expect(estadoSuscripcion(prueba, new Date(graciaVenceEn.getTime() - 1))).toBe('GRACIA');
    expect(estadoSuscripcion(prueba, graciaVenceEn)).toBe('SUSPENDIDA');
    expect(planEfectivo(prueba)).toBe('PRO');
    const activa = {
      ...prueba,
      plan: 'BASICO' as const,
      estado: 'ACTIVA' as const,
      periodoVenceEn: vence,
    };
    expect(estadoSuscripcion(activa, new Date(vence.getTime() - 1))).toBe('ACTIVA');
    expect(estadoSuscripcion(activa, vence)).toBe('GRACIA');
    expect(planEfectivo(activa)).toBe('BASICO');
    expect(limiteBarberos('BASICO')).toBe(3);
    expect(limiteBarberos('PRO')).toBe(10);
  });

  it('renueva por un mes calendario y resuelve el último día de febrero', () => {
    expect(
      agregarMes(new Date('2027-01-31T20:00:00.000Z'), 'America/Guayaquil').toISOString(),
    ).toBe('2027-02-28T20:00:00.000Z');
  });
});
