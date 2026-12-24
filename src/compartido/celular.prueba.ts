// D-139: celular de Ecuador (limpieza unica del contrato).
import { describe, expect, it } from 'vitest';

import { esquemaTelefono, limpiarCelular, mostrarCelular, normalizarTelefono } from './contrato';

const VARIANTES = [
  '0991234567',
  '991234567',
  '593991234567',
  '+593991234567',
  '5930991234567',
  '+5930991234567',
  '00593991234567',
  '099 123 4567',
  '099-123-4567',
  '(099) 123-4567',
  '+593 99 123 4567',
  '+593 (0) 99-123-4567',
];

// Lo que va quedando en la caja al teclear caracter por caracter.
const teclear = (texto: string) => [...texto].reduce((caja, c) => limpiarCelular(caja + c), '');

describe('D-139: celular de Ecuador', () => {
  it.each(VARIANTES)('%s pegado y escrito da 0991234567', (variante) => {
    expect(limpiarCelular(variante)).toBe('0991234567');
    expect(teclear(variante)).toBe('0991234567');
    expect(normalizarTelefono(variante)).toBe('+593991234567');
    expect(esquemaTelefono.parse(variante)).toBe('+593991234567');
  });

  it('lo escrito a medias no cambia', () => {
    for (const parcial of ['', '0', '09', '099123456', '9', '99123456', '593', '00593']) {
      expect(limpiarCelular(parcial)).toBe(parcial);
    }
  });

  it('el 0 se agrega al completar 9 digitos que empiezan en 9', () => {
    expect(limpiarCelular('99123456')).toBe('99123456');
    expect(limpiarCelular('991234567')).toBe('0991234567');
  });

  it('borrar un digito tras completarlo no lo vuelve a armar', () => {
    expect(limpiarCelular('099123456')).toBe('099123456');
    expect(teclear('991234567').slice(0, -1)).toBe('099123456');
  });

  it('corta a 10 digitos despues de limpiar', () => {
    expect(limpiarCelular('099 123 4567 89')).toBe('0991234567');
  });

  it.each(['022345678', '+59322345678', '+19155551234', '1800123456', '+34612345678'])(
    'no toca fijos ni numeros de otros paises: %s',
    (numero) => {
      expect(normalizarTelefono(numero)).toBe(numero);
      expect(mostrarCelular(numero)).toBe(numero);
    },
  );

  it('muestra el celular guardado como 09', () => {
    expect(mostrarCelular('+593991234567')).toBe('0991234567');
  });
});
