// Privacidad del logger (D-67, SEG-04, RES-16): `redact` y el serializador de errores de registro.ts
// ocultan telefono, nombreCliente y telefonoCliente, y la fila que PostgreSQL pega en sus errores.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type Captura, capturarRegistro } from '../pruebas/rastros';
import { registro } from './registro';

const TELEFONO = '+593991234567';
const NOMBRE = 'Ana Pérez';

let captura: Captura;
beforeEach(() => {
  captura = capturarRegistro();
});
afterEach(() => {
  captura.restaurar();
});

const salida = () => captura.lineas.join('\n');
function esperarOculto() {
  expect(captura.lineas.length).toBeGreaterThan(0);
  expect(salida()).not.toContain('991234567');
  expect(salida()).not.toContain('Pérez');
}

describe('SEG-04, D-67: redact de datos de clientes sin cuenta', () => {
  it('oculta telefono, nombreCliente y telefonoCliente en la raiz', () => {
    registro.info({ telefono: TELEFONO, nombreCliente: NOMBRE, telefonoCliente: TELEFONO }, 'raiz');

    esperarOculto();
    expect(salida()).toContain('[oculto]');
  });

  it('los oculta dentro de un cuerpo (uno y dos niveles)', () => {
    registro.info(
      {
        cuerpo: { telefono: TELEFONO, nombreCliente: NOMBRE, telefonoCliente: TELEFONO },
        req: { body: { telefonoCliente: TELEFONO, nombreCliente: NOMBRE, telefono: TELEFONO } },
      },
      'cuerpo',
    );

    esperarOculto();
  });

  it('los oculta dentro de un error', () => {
    registro.error(
      { err: Object.assign(new Error('fallo'), { telefono: TELEFONO, nombreCliente: NOMBRE }) },
      'error',
    );
    registro.error({ error: { telefonoCliente: TELEFONO, nombreCliente: NOMBRE } }, 'error 2');

    esperarOculto();
  });

  it('un valor que no es de cliente sigue visible (el redact no tapa todo)', () => {
    registro.info({ barberiaId: 'abc-123' }, 'normal');

    expect(salida()).toContain('abc-123');
  });
});

describe('SEG-04: errores de PostgreSQL con la fila fallida', () => {
  const fila = `Failing row contains (id-1, Ana Pérez, ${TELEFONO}, 2026-12-08)`;

  it('el message del error no deja el telefono en la salida', () => {
    registro.error({ err: new Error(`new row violates check constraint. ${fila}`) }, 'db');

    esperarOculto();
    expect(salida()).toContain('Failing row contains ([oculto])');
  });

  it('el stack del error tampoco', () => {
    const error = new Error('violacion');
    error.stack = `Error: violacion\n    ${fila}\n    at algo (archivo.ts:1:1)`;

    registro.error({ err: error }, 'db');

    esperarOculto();
  });

  it('un error con detail o meta no los deja pasar', () => {
    registro.error(
      { err: Object.assign(new Error('x'), { detail: fila, meta: { fila: TELEFONO } }) },
      'db',
    );

    esperarOculto();
  });
});
