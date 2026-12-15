import { describe, expect, it } from 'vitest';

import { venceDevolucion } from './devoluciones';

describe('D-91, cinco días hábiles en Guayaquil', () => {
  it.each([
    ['2026-12-04T23:59:00.000-05:00', '2026-12-12T04:59:59.999Z'],
    ['2026-12-05T00:00:00.000-05:00', '2026-12-12T04:59:59.999Z'],
    ['2026-12-07T12:00:00.000-05:00', '2026-12-15T04:59:59.999Z'],
    ['2026-12-31T12:00:00.000-05:00', '2027-01-08T04:59:59.999Z'],
  ])('para una solicitud del %s', (solicitud, vencimiento) => {
    expect(venceDevolucion(new Date(solicitud)).toISOString()).toBe(vencimiento);
  });
});
