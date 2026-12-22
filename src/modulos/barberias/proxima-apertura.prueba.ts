// D-118: abreEn, la proxima apertura de una barberia cerrada (BUS-01). Calculo puro: horario general
// por dia (0 = domingo), apertura inclusive, cierre y pausa exclusivos, y bloqueos de toda la barberia.
// America/Guayaquil es UTC-5 todo el ano; 2026-12-01 es martes.
import { describe, expect, it } from 'vitest';

import { type BloqueoBarberia, calcularAbreEn, type HorarioGeneral } from './proxima-apertura';

const ZONA = 'America/Guayaquil';
const MARTES = 2;

// Hora local de Guayaquil del dia dado de diciembre de 2026 (1 = martes, 2 = miercoles...).
const local = (dia: number, hora: string) =>
  new Date(`2026-12-${String(dia).padStart(2, '0')}T${hora}:00-05:00`);
const iso = (fecha: Date | null) => (fecha ? fecha.toISOString() : null);

const horarioDeTodosLosDias: HorarioGeneral[] = [0, 1, 2, 3, 4, 5, 6].map((diaSemana) => ({
  diaSemana,
  horaApertura: '09:00',
  horaCierre: '18:00',
  inicioPausa: '13:00',
  finPausa: '14:00',
}));
const soloMartes: HorarioGeneral[] = [
  {
    diaSemana: MARTES,
    horaApertura: '09:00',
    horaCierre: '18:00',
    inicioPausa: null,
    finPausa: null,
  },
];
const bloqueo = (desde: Date, hasta: Date): BloqueoBarberia => ({
  iniciaEn: desde,
  terminaEn: hasta,
});

describe('D-118: abreEn sin bloqueos', () => {
  it('antes de abrir es la apertura de hoy (09:00 inclusive)', () => {
    expect(iso(calcularAbreEn(local(1, '05:00'), ZONA, horarioDeTodosLosDias, []))).toBe(
      iso(local(1, '09:00')),
    );
    expect(
      iso(
        calcularAbreEn(new Date(local(1, '09:00').getTime() - 1), ZONA, horarioDeTodosLosDias, []),
      ),
    ).toBe(iso(local(1, '09:00')));
  });

  it('en la pausa vuelve en finPausa, desde su inicio exacto hasta el ultimo instante', () => {
    for (const hora of ['13:00', '13:30']) {
      expect(iso(calcularAbreEn(local(1, hora), ZONA, horarioDeTodosLosDias, []))).toBe(
        iso(local(1, '14:00')),
      );
    }
    expect(
      iso(
        calcularAbreEn(new Date(local(1, '14:00').getTime() - 1), ZONA, horarioDeTodosLosDias, []),
      ),
    ).toBe(iso(local(1, '14:00')));
  });

  it('despues de cerrar (18:00 exacto incluido) abre al dia siguiente', () => {
    for (const hora of ['18:00', '20:15']) {
      expect(iso(calcularAbreEn(local(1, hora), ZONA, horarioDeTodosLosDias, []))).toBe(
        iso(local(2, '09:00')),
      );
    }
  });

  it('el dia cambia en la zona de la barberia, no en UTC', () => {
    // 23:30 del martes en Guayaquil ya es miercoles 04:30 UTC.
    const ahora = local(1, '23:30');
    expect(ahora.toISOString()).toBe('2026-12-02T04:30:00.000Z');
    expect(iso(calcularAbreEn(ahora, ZONA, horarioDeTodosLosDias, []))).toBe(
      '2026-12-02T14:00:00.000Z',
    );
    // 00:30 local del miercoles (05:30 UTC): todavia antes de abrir ese mismo dia local.
    expect(iso(calcularAbreEn(local(2, '00:30'), ZONA, horarioDeTodosLosDias, []))).toBe(
      iso(local(2, '09:00')),
    );
  });

  it('un dia sin atencion salta al siguiente dia que atiende', () => {
    // Miercoles 10:00 con atencion solo los martes: el proximo martes (8 de diciembre).
    expect(iso(calcularAbreEn(local(2, '10:00'), ZONA, soloMartes, []))).toBe(
      iso(local(8, '09:00')),
    );
    // Martes tras cerrar: el martes siguiente, a 6 dias y 15 horas.
    expect(iso(calcularAbreEn(local(1, '18:30'), ZONA, soloMartes, []))).toBe(
      iso(local(8, '09:00')),
    );
  });

  it('sin ningun horario general no abre', () => {
    expect(calcularAbreEn(local(1, '10:00'), ZONA, [], [])).toBeNull();
  });

  it('solo cuenta el horizonte de 7 dias: apertura a mas de 7 dias es null, exactamente 7 dias entra', () => {
    // Martes 10:00 (abierto). Un bloqueo hasta exactamente 7 dias despues (martes 10:00) lo reabre justo ahi.
    const ahora = local(1, '10:00');
    const exacto = local(8, '10:00');
    expect(exacto.getTime() - ahora.getTime()).toBe(7 * 24 * 3600 * 1000);
    expect(iso(calcularAbreEn(ahora, ZONA, soloMartes, [bloqueo(local(1, '09:00'), exacto)]))).toBe(
      iso(exacto),
    );
    // Un minuto mas: ya pasa del limite.
    const pasado = local(8, '10:01');
    expect(
      calcularAbreEn(ahora, ZONA, soloMartes, [bloqueo(local(1, '09:00'), pasado)]),
    ).toBeNull();
  });

  it('un bloqueo de diez dias deja la apertura fuera del horizonte: null', () => {
    expect(
      calcularAbreEn(local(2, '10:00'), ZONA, soloMartes, [
        bloqueo(local(1, '00:00'), local(12, '00:00')),
      ]),
    ).toBeNull();
  });
});

describe('D-118: abreEn con bloqueos de toda la barberia', () => {
  const AHORA = local(1, '10:00');

  it('un bloqueo que termina a media jornada reabre al terminar', () => {
    expect(
      iso(
        calcularAbreEn(AHORA, ZONA, horarioDeTodosLosDias, [
          bloqueo(local(1, '09:00'), local(1, '11:15')),
        ]),
      ),
    ).toBe(iso(local(1, '11:15')));
  });

  it('bloqueos seguidos (incluso fuera de orden o solapados) se encadenan', () => {
    const encadenados = [
      bloqueo(local(1, '11:00'), local(1, '12:30')),
      bloqueo(local(1, '09:30'), local(1, '11:00')),
      bloqueo(local(1, '12:00'), local(1, '12:10')),
    ];
    expect(iso(calcularAbreEn(AHORA, ZONA, horarioDeTodosLosDias, encadenados))).toBe(
      iso(local(1, '12:30')),
    );
  });

  it('si el bloqueo termina durante la pausa, la apertura es finPausa', () => {
    expect(
      iso(
        calcularAbreEn(AHORA, ZONA, horarioDeTodosLosDias, [
          bloqueo(local(1, '09:00'), local(1, '13:30')),
        ]),
      ),
    ).toBe(iso(local(1, '14:00')));
    // Termina justo cuando empieza la pausa: tampoco abre a las 13:00.
    expect(
      iso(
        calcularAbreEn(AHORA, ZONA, horarioDeTodosLosDias, [
          bloqueo(local(1, '09:00'), local(1, '13:00')),
        ]),
      ),
    ).toBe(iso(local(1, '14:00')));
  });

  it('si el bloqueo termina despues del cierre, es el siguiente dia que atiende', () => {
    expect(
      iso(
        calcularAbreEn(AHORA, ZONA, horarioDeTodosLosDias, [
          bloqueo(local(1, '09:00'), local(1, '19:00')),
        ]),
      ),
    ).toBe(iso(local(2, '09:00')));
    // Con atencion solo los martes, el siguiente dia que atiende es el martes de la semana siguiente.
    expect(
      iso(calcularAbreEn(AHORA, ZONA, soloMartes, [bloqueo(local(1, '09:00'), local(1, '19:00'))])),
    ).toBe(iso(local(8, '09:00')));
  });

  it('un bloqueo de varios dias empuja a la apertura posterior a su fin', () => {
    const ceroDosMiercoles = local(3, '00:00');
    expect(
      iso(
        calcularAbreEn(AHORA, ZONA, horarioDeTodosLosDias, [
          bloqueo(local(1, '09:00'), ceroDosMiercoles),
        ]),
      ),
    ).toBe(iso(local(3, '09:00')));
  });

  it('un bloqueo ya terminado o que empieza despues de abrir no mueve la apertura', () => {
    const ahora = local(1, '05:00');
    expect(
      iso(
        calcularAbreEn(ahora, ZONA, horarioDeTodosLosDias, [
          bloqueo(local(1, '01:00'), local(1, '05:00')),
          bloqueo(local(1, '10:00'), local(1, '12:00')),
        ]),
      ),
    ).toBe(iso(local(1, '09:00')));
  });

  it('un bloqueo que cubre la apertura de hoy pasa a la de mañana si cubre todo el dia', () => {
    expect(
      iso(
        calcularAbreEn(local(1, '05:00'), ZONA, horarioDeTodosLosDias, [
          bloqueo(local(1, '00:00'), local(2, '08:00')),
        ]),
      ),
    ).toBe(iso(local(2, '09:00')));
  });
});
