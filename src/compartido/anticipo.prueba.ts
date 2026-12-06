// calcularMontoAnticipo (D-61, RN-PAG-A, ADM-15). Especificacion: docs/especificaciones/panel-2.md
// (`calcularMontoAnticipo`). Firma: (precio: string, config: { tipoAnticipo, montoAnticipo?,
// porcentajeAnticipo? }) => string. Centavos enteros, mitad hacia arriba, minimo "1.00", tope = precio.
import { describe, expect, it } from 'vitest';

import { calcularMontoAnticipo } from './contrato';

const porcentaje = (precio: string, porcentajeAnticipo: number) =>
  calcularMontoAnticipo(precio, { tipoAnticipo: 'PORCENTAJE', porcentajeAnticipo });
const fijo = (precio: string, montoAnticipo: string) =>
  calcularMontoAnticipo(precio, { tipoAnticipo: 'FIJO', montoAnticipo });

describe('ADM-15, D-61, RN-PAG-A: calcularMontoAnticipo', () => {
  it('15 % de "8.30" → "1.25" (124,5 centavos redondea a 125)', () => {
    expect(porcentaje('8.30', 15)).toBe('1.25');
  });

  it('33 % de "10.00" → "3.30"', () => {
    expect(porcentaje('10.00', 33)).toBe('3.30');
  });

  it('100 % de "5.00" → "5.00"', () => {
    expect(porcentaje('5.00', 100)).toBe('5.00');
  });

  it('1 % de "5.00" → "1.00" por el minimo', () => {
    expect(porcentaje('5.00', 1)).toBe('1.00');
  });

  it('fijo "12.00" sobre "10.00" → "10.00" (nunca mayor que el precio)', () => {
    expect(fijo('10.00', '12.00')).toBe('10.00');
  });

  it('fijo "2.00" sobre "10.00" → "2.00"', () => {
    expect(fijo('10.00', '2.00')).toBe('2.00');
  });

  it('la salida siempre es un texto con 2 decimales', () => {
    const salidas = [
      porcentaje('8.30', 15),
      porcentaje('10', 50),
      porcentaje('7.5', 20),
      fijo('10.00', '3'),
      fijo('25.00', '2.5'),
    ];
    for (const salida of salidas) {
      expect(typeof salida).toBe('string');
      expect(salida).toMatch(/^\d+\.\d{2}$/);
    }
  });

  it('el tope del precio gana al minimo: "0.50" con 20 % → "0.50"; "0.00" → "0.00"', () => {
    expect(porcentaje('0.50', 20)).toBe('0.50');
    expect(porcentaje('0.00', 20)).toBe('0.00');
    expect(fijo('0.00', '2.00')).toBe('0.00');
  });

  it('precio "1" y "1.5" se aceptan como "1.00" y "1.50"', () => {
    expect(porcentaje('1', 100)).toBe('1.00');
    expect(porcentaje('1.5', 100)).toBe('1.50');
  });

  it.each([' 1.00', '-1', 'abc', '1.234', ''])('precio %j → lanza error', (precio) => {
    expect(() => porcentaje(precio, 20)).toThrow();
    expect(() => fijo(precio, '2.00')).toThrow();
  });

  it.each([0, 101])('porcentaje %s → lanza error', (valor) => {
    expect(() => porcentaje('10.00', valor)).toThrow();
  });

  it('FIJO sin monto y PORCENTAJE sin porcentaje → lanzan error', () => {
    expect(() => calcularMontoAnticipo('10.00', { tipoAnticipo: 'FIJO' })).toThrow();
    expect(() =>
      calcularMontoAnticipo('10.00', { tipoAnticipo: 'FIJO', montoAnticipo: null }),
    ).toThrow();
    expect(() => calcularMontoAnticipo('10.00', { tipoAnticipo: 'PORCENTAJE' })).toThrow();
    expect(() =>
      calcularMontoAnticipo('10.00', { tipoAnticipo: 'PORCENTAJE', porcentajeAnticipo: null }),
    ).toThrow();
  });
});
