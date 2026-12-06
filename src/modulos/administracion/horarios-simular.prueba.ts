// Simulacion de PUT /barberias/:id/horarios?simular=true (T9.15, ADM-05, RN-24, D-44, HU-ADM-02).
// Especificacion: docs/especificaciones/administracion.md (PUT horarios con `?simular=true`; criterios
// HU-ADM-02 T9.15).
// - simular=true: misma validacion, permisos, errores y citasAfectadas que el guardado real, pero no
//   guarda nada (ni HorarioAtencion, ni auditoria, ni recalculo de `publicada`); 200 con la misma forma.
// - `simular` solo acepta `true` o `false`; otro valor: DATOS_INVALIDOS.
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearBarberoDePrueba,
  crearCitaDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/barberias';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro
const ANDRES = IDS_PRUEBA.perfilBarberoOtra; // Norte
const CORTE = IDS_PRUEBA.servicioCorte;
const PROPIETARIO = IDS_PRUEBA.propietario;
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_LUIS = idPrueba(106);
const LUIS = idPrueba(303);

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el año.
const HOY = '2026-12-01';
const DOMINGO = '2026-12-06';
const MARTES = '2026-12-08';
const MIERCOLES = '2026-12-09';
const DIAS = [0, 1, 2, 3, 4, 5, 6];

const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}:00-05:00`);

interface Horario {
  barberoId: string | null;
  diaSemana: number;
  horaApertura: string;
  horaCierre: string;
  inicioPausa: string | null;
  finPausa: string | null;
}
interface Entrada {
  diaSemana: number;
  horaApertura: string;
  horaCierre: string;
  inicioPausa?: string | null;
  finPausa?: string | null;
}
interface CitaAfectada {
  id: string;
  iniciaEn: string;
  terminaEn: string;
  barbero: { id: string; nombreVisible: string };
  servicio: { id: string; nombre: string };
}

function fila(
  barberoId: string | null,
  diaSemana: number,
  horaApertura: string,
  horaCierre: string,
  inicioPausa: string | null = null,
  finPausa: string | null = null,
): Horario {
  return { barberoId, diaSemana, horaApertura, horaCierre, inicioPausa, finPausa };
}
const entrada = (filas: Horario[]): Entrada[] => filas.map(({ barberoId: _b, ...resto }) => resto);

const GENERAL_INICIAL = DIAS.map((d) => fila(null, d, '09:00', '19:00', '13:00', '14:00'));
const CARLOS_INICIAL = DIAS.map((d) => fila(CARLOS, d, '09:00', '19:00', '13:00', '14:00'));

function ordenar<T extends { barberoId?: string | null; diaSemana: number }>(lista: T[]): T[] {
  return [...lista].sort(
    (a, b) => (a.barberoId ?? '').localeCompare(b.barberoId ?? '') || a.diaSemana - b.diaSemana,
  );
}

// PUT con `simular` (por omision, sin el parametro).
function poner(
  id: string,
  cuerpo: unknown,
  opciones: { usuarioId?: string; simular?: string } = {},
) {
  const { usuarioId = PROPIETARIO, simular } = opciones;
  return request(app)
    .put(`${RUTA}/${id}/horarios`)
    .query(simular === undefined ? {} : { simular })
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(cuerpo as object);
}

async function ponerBien(
  cuerpo: Record<string, unknown>,
  opciones: { usuarioId?: string; simular?: string } = {},
) {
  const respuesta = await poner(CENTRO, cuerpo, opciones);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  expect(Object.keys(respuesta.body)).toEqual(['datos']);
  return respuesta.body.datos as { horarios: Horario[]; citasAfectadas: CitaAfectada[] };
}

const todasLasFilas = () =>
  baseDatos.horarioAtencion.findMany({ orderBy: [{ barberiaId: 'asc' }, { id: 'asc' }] });
const auditorias = () => baseDatos.registroAuditoria.findMany({ orderBy: { creadoEn: 'asc' } });
const publicada = async (id = CENTRO) =>
  (await baseDatos.barberia.findUniqueOrThrow({ where: { id } })).publicada;
const estadoCita = async (id: string) =>
  (await baseDatos.cita.findUniqueOrThrow({ where: { id } })).estado;

async function esperarSinCambios(antes: Awaited<ReturnType<typeof todasLasFilas>>) {
  expect(await todasLasFilas()).toEqual(antes);
  expect(await auditorias()).toEqual([]);
  expect(await publicada()).toBe(true);
}

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error?.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}

async function permisoHorario(perfilBarberoId: string, puedeEditarHorario: boolean) {
  await baseDatos.perfilBarbero.update({
    where: { id: perfilBarberoId },
    data: { puedeEditarHorario },
  });
}

const citaDe = (perfilBarberoId: string, fecha: string, hora: string) =>
  crearCitaDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId,
    servicioId: CORTE,
    iniciaEn: local(fecha, hora),
  });

// Control: el PUT real del propietario funciona (evita que un caso de error pase solo porque la ruta no existe).
async function control() {
  const respuesta = await poner(CENTRO, { horarios: entrada(GENERAL_INICIAL) });
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
}

const LUNES_VALIDO: Entrada = { diaSemana: 1, horaApertura: '09:00', horaCierre: '18:00' };
// General igual que el inicial salvo el martes, que cierra a las 17:00.
const CIERRE_MARTES = entrada(
  GENERAL_INICIAL.map((f) => (f.diaSemana === 2 ? { ...f, horaCierre: '17:00' } : f)),
);

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: USUARIO_LUIS, nombre: 'Luis', correo: 'luis@barberly.test' });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_LUIS,
    barberiaId: CENTRO,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE],
  });
  await crearHorarioDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: CARLOS,
    inicioPausa: '13:00',
    finPausa: '14:00',
  });
  await crearHorarioDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: LUIS,
    dias: [1, 2, 3, 4, 5],
    horaApertura: '10:00',
    horaCierre: '16:00',
  });
  await crearHorarioDePrueba({ barberiaId: NORTE, perfilBarberoId: ANDRES });
  fijarAhora(local(HOY, '10:00'));
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('HU-ADM-02, RN-24, T9.15: simular=true no guarda', () => {
  it('HU-ADM-02: cerrar el martes a las 17:00 con una cita a las 17:30 → 200 con citasAfectadas y la base no cambia', async () => {
    const cita = await citaDe(CARLOS, MARTES, '17:30');
    expect(await publicada()).toBe(true);
    const antes = await todasLasFilas();

    const datos = await ponerBien({ horarios: CIERRE_MARTES }, { simular: 'true' });

    expect(datos.citasAfectadas.map((c) => c.id)).toEqual([cita.id]);
    expect(datos.citasAfectadas[0]).toEqual(
      expect.objectContaining({
        iniciaEn: local(MARTES, '17:30').toISOString(),
        terminaEn: local(MARTES, '18:00').toISOString(),
        barbero: { id: CARLOS, nombreVisible: 'Carlos' },
        servicio: { id: CORTE, nombre: 'Corte clasico' },
      }),
    );
    // `horarios` es lo que quedaria.
    expect(ordenar(datos.horarios as unknown as Entrada[])).toEqual(
      ordenar(CIERRE_MARTES as unknown as Horario[]).map((e) => expect.objectContaining(e)),
    );
    await esperarSinCambios(antes);
    expect(await estadoCita(cita.id)).toBe('CONFIRMADA');
  });

  it('T9.15: quitar todos los dias (el guardado real despublicaria) → 200 y `publicada` sigue verdadero', async () => {
    expect(await publicada()).toBe(true);
    const antes = await todasLasFilas();

    const datos = await ponerBien({ horarios: [] }, { simular: 'true' });

    expect(datos.horarios).toEqual([]);
    await esperarSinCambios(antes);

    // Control: el guardado real del mismo cuerpo si cambia `publicada`.
    await ponerBien({ horarios: [] });
    expect(await publicada()).toBe(false);
  });

  it('T9.15: simular=false guarda como siempre (horarios, auditoria y citasAfectadas)', async () => {
    const cita = await citaDe(CARLOS, MARTES, '17:30');

    const datos = await ponerBien({ horarios: CIERRE_MARTES }, { simular: 'false' });

    expect(datos.citasAfectadas.map((c) => c.id)).toEqual([cita.id]);
    const general = await baseDatos.horarioAtencion.findMany({
      where: { barberiaId: CENTRO, perfilBarberoId: null, diaSemana: 2 },
    });
    expect(general.map((f) => f.horaCierre)).toEqual(['17:00']);
    expect(await auditorias()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ barberiaId: CENTRO, actorId: PROPIETARIO }),
      ]),
    );
  });
});

describe('HU-ADM-02, T9.15: simular y guardar dan lo mismo', () => {
  it('RN-24: mismo cuerpo con simular y despues real → mismos ids de citasAfectadas en el mismo orden y mismos horarios', async () => {
    await citaDe(CARLOS, MARTES, '17:30');
    await citaDe(CARLOS, MARTES, '12:15'); // en la pausa nueva
    await citaDe(CARLOS, DOMINGO, '10:00'); // dia omitido
    await citaDe(LUIS, MIERCOLES, '10:00'); // antes de la apertura nueva
    await citaDe(CARLOS, MARTES, '16:30'); // cabe
    const nuevo = entrada(
      GENERAL_INICIAL.filter((f) => f.diaSemana !== 0).map((f) => {
        if (f.diaSemana === 2)
          return { ...f, horaCierre: '17:00', inicioPausa: '12:00', finPausa: '13:00' };
        if (f.diaSemana === 3) return { ...f, horaApertura: '11:00' };
        return f;
      }),
    );

    const simulado = await ponerBien({ horarios: nuevo }, { simular: 'true' });
    const real = await ponerBien({ horarios: nuevo });

    expect(simulado.citasAfectadas).toHaveLength(4);
    expect(simulado.citasAfectadas.map((c) => c.id)).toEqual(real.citasAfectadas.map((c) => c.id));
    expect(simulado.citasAfectadas).toEqual(real.citasAfectadas);
    expect(ordenar(simulado.horarios)).toEqual(ordenar(real.horarios));
  });
});

describe('D-44, T9.15: simular con barberoId', () => {
  it('D-44: Carlos con puedeEditarHorario simula el suyo → 200 con citasAfectadas y no guarda', async () => {
    await permisoHorario(CARLOS, true);
    const cita = await citaDe(CARLOS, MARTES, '17:30');
    const antes = await todasLasFilas();
    const nuevo = entrada(
      CARLOS_INICIAL.map((f) => (f.diaSemana === 2 ? { ...f, horaCierre: '17:00' } : f)),
    );

    const datos = await ponerBien(
      { barberoId: CARLOS, horarios: nuevo },
      { usuarioId: USUARIO_CARLOS, simular: 'true' },
    );

    expect(datos.citasAfectadas.map((c) => c.id)).toEqual([cita.id]);
    expect(datos.horarios).toHaveLength(7);
    await esperarSinCambios(antes);
  });

  it('D-44: el propietario simula el horario de Carlos → 200, solo sus citas, y no guarda', async () => {
    const deCarlos = await citaDe(CARLOS, MARTES, '15:00');
    await citaDe(LUIS, MARTES, '15:00');
    const antes = await todasLasFilas();
    const nuevo = entrada(
      CARLOS_INICIAL.map((f) =>
        f.diaSemana === 2 ? { ...f, horaCierre: '12:00', inicioPausa: null, finPausa: null } : f,
      ),
    );

    const datos = await ponerBien({ barberoId: CARLOS, horarios: nuevo }, { simular: 'true' });

    expect(datos.citasAfectadas.map((c) => c.id)).toEqual([deCarlos.id]);
    await esperarSinCambios(antes);
  });
});

describe('ADM-05, RN-05, D-44, PO-06, T9.15: los mismos errores que el PUT normal, sin guardar', () => {
  async function esperarErrorSimulado(
    estado: number,
    codigo: string,
    cuerpo: unknown,
    opciones: { id?: string; usuarioId?: string } = {},
  ) {
    const antes = await todasLasFilas();
    const respuesta = await poner(opciones.id ?? CENTRO, cuerpo, {
      usuarioId: opciones.usuarioId,
      simular: 'true',
    });

    esperarError(respuesta, estado, codigo);
    if (codigo === 'DATOS_INVALIDOS') {
      expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
    }
    await esperarSinCambios(antes);
    await control();
  }

  it.each([
    ['cierre antes de la apertura', { horaApertura: '18:00', horaCierre: '09:00' }],
    ['bloque que no es de 15 minutos', { horaApertura: '09:10' }],
  ])('ADM-05: %s → 422 DATOS_INVALIDOS', async (_caso, cambio) => {
    await esperarErrorSimulado(422, 'DATOS_INVALIDOS', {
      horarios: [{ ...LUNES_VALIDO, ...cambio }],
    });
  });

  it('RN-05: horario de barbero fuera del de la barberia → 422 FUERA_DE_HORARIO', async () => {
    await baseDatos.horarioAtencion.updateMany({
      where: { barberiaId: CENTRO, perfilBarberoId: null, diaSemana: 2 },
      data: { horaCierre: '18:00' },
    });

    await esperarErrorSimulado(422, 'FUERA_DE_HORARIO', {
      barberoId: CARLOS,
      horarios: [{ diaSemana: 2, horaApertura: '09:00', horaCierre: '19:00' }],
    });
  });

  it('D-44: Carlos sin puedeEditarHorario → 403 ACCESO_DENEGADO', async () => {
    await esperarErrorSimulado(
      403,
      'ACCESO_DENEGADO',
      { barberoId: CARLOS, horarios: [LUNES_VALIDO] },
      { usuarioId: USUARIO_CARLOS },
    );
  });

  it.each([
    ['de otra barberia (Andres)', ANDRES],
    ['inexistente', idPrueba(99_999)],
  ])(
    'D-44, PO-06: el propietario con un barberoId %s → 404 NO_ENCONTRADO',
    async (_caso, barberoId) => {
      await esperarErrorSimulado(404, 'NO_ENCONTRADO', { barberoId, horarios: [LUNES_VALIDO] });
    },
  );

  it('D-44: Carlos con permiso y el barberoId de Andres (otra barberia) → 404 NO_ENCONTRADO', async () => {
    await permisoHorario(CARLOS, true);

    await esperarErrorSimulado(
      404,
      'NO_ENCONTRADO',
      { barberoId: ANDRES, horarios: [LUNES_VALIDO] },
      { usuarioId: USUARIO_CARLOS },
    );
  });

  it('PO-06: otra barberia: el propietario de Centro simulando sobre Norte → 404 NO_ENCONTRADO', async () => {
    await esperarErrorSimulado(404, 'NO_ENCONTRADO', { horarios: [LUNES_VALIDO] }, { id: NORTE });
  });

  it('PO-06: el propietario de Centro simulando el barberoId de Norte sobre Norte → 404 NO_ENCONTRADO', async () => {
    await esperarErrorSimulado(
      404,
      'NO_ENCONTRADO',
      { barberoId: ANDRES, horarios: [LUNES_VALIDO] },
      { id: NORTE },
    );
  });

  it('PO-06: la propietaria de Norte simulando sobre Centro → 404 NO_ENCONTRADO', async () => {
    await esperarErrorSimulado(
      404,
      'NO_ENCONTRADO',
      { horarios: [LUNES_VALIDO] },
      { usuarioId: PROPIETARIA_NORTE },
    );
  });

  it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
    const antes = await todasLasFilas();

    esperarError(
      await request(app)
        .put(`${RUTA}/${CENTRO}/horarios`)
        .query({ simular: 'true' })
        .send({ horarios: [LUNES_VALIDO] }),
      401,
      'AUTENTICACION_REQUERIDA',
    );
    await esperarSinCambios(antes);
    await control();
  });
});

describe('T9.15: valor de simular', () => {
  it.each(['si', '1', 'TRUE', ''])(
    'simular=%j → 422 DATOS_INVALIDOS y nada cambia',
    async (valor) => {
      const antes = await todasLasFilas();
      const respuesta = await poner(CENTRO, { horarios: CIERRE_MARTES }, { simular: valor });

      esperarError(respuesta, 422, 'DATOS_INVALIDOS');
      expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
      await esperarSinCambios(antes);
      await control();
    },
  );
});
