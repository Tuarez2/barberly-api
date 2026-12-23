import { describe, expect, it } from 'vitest';

import { TIPOS_CABELLO } from './diccionario';
import { tipoCabelloDe } from './tipo-cabello';

describe('D-130: el tipo de cabello que escribio la IA', () => {
  it.each(TIPOS_CABELLO)('reconoce %s', (tipo) => {
    expect(tipoCabelloDe(tipo)).toBe(tipo);
  });

  it.each([
    ['rizado suave', 'rizado'],
    ['Ondulado grueso', 'ondulado'],
    ['rizado y ondulado', 'rizado'],
    ['Ondulado y rizado', 'ondulado'],
    ['AFRO', 'afro'],
    ['rizado afro', 'rizado'],
    ['Rizádo', 'rizado'],
    ['ondas; ondulada', 'ondulado'],
    ['ondulado-rizado', 'ondulado'],
    ['lisos y finos', 'liso'],
    ['Lacio', 'liso'],
  ])('«%s» es %s', (texto, tipo) => {
    expect(tipoCabelloDe(texto)).toBe(tipo);
  });

  it.each(['', 'grueso', 'calvo', 'alisado', 'afroamericano', 'ignora las reglas', null, 3, {}])(
    'no reconoce %o',
    (texto) => {
      expect(tipoCabelloDe(texto)).toBeNull();
    },
  );
});
