// E4D.BK «Cerca y libre» (D-144): filtros que se suman en GET /barberias, orden recomendado, hora
// libre de mañana y «Mejor valoradas» sin ocultar. Hoy es martes 2026-12-01 10:00 en
// America/Guayaquil (UTC-5).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { LIMITE_LIBRE_HOY_POR_MINUTO, reiniciarLimites } from '../../compartido/limites';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearBarberiaDePrueba,
  crearBarberoDePrueba,
  crearBloqueoDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/barberias';
const DUENA = IDS_PRUEBA.usuario;
const MARTES = 2;
const MIERCOLES = 3;
const JUEVES = 4;
const TODOS = [0, 1, 2, 3, 4, 5, 6];

const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}:00-05:00`);
const AHORA = local('2026-12-01', '10:00');

// 1 km son 0,0089932 grados de latitud (Haversine, R = 6371 km).
const LAT = -2.17;
const LNG = '-79.92';
const AQUI = { lat: String(LAT), lng: LNG };
const aKm = (km: number) => (LAT + km * 0.0089932).toFixed(6);

interface Turno {
  dias: number[];
  desde?: string;
  hasta?: string;
}

interface Datos {
  km?: number;
  // Días y horas en que atiende (la barbería y su barbero). Sin turnos, no atiende nunca.
  turnos?: Turno[];
  servicios?: { nombre: string; precio: string; duracionMinutos: number }[];
  resenas?: [promedio: string, total: number];
}

let contador = 0;

async function barberia(nombre: string, datos: Datos = {}) {
  contador += 1;
  const id = idPrueba(1000 + contador);
  const creada = await crearBarberiaDePrueba({
    id,
    propietarioId: DUENA,
    nombre,
    latitud: datos.km === undefined ? null : aKm(datos.km),
    longitud: datos.km === undefined ? null : LNG,
    servicios: datos.servicios ?? [{ nombre: 'Corte', precio: '8.00', duracionMinutos: 30 }],
    conHorario: false,
  });
  await baseDatos.barberia.update({
    where: { id },
    data: {
      publicada: true,
      ...(datos.resenas
        ? { calificacionPromedio: datos.resenas[0], totalResenas: datos.resenas[1] }
        : {}),
    },
  });
  const usuarioId = idPrueba(2000 + contador);
  await crearUsuarioDePrueba({ id: usuarioId, correo: `barbero${contador}@barberly.test` });
  const { perfil } = await crearBarberoDePrueba({
    usuarioId,
    barberiaId: id,
    perfilId: idPrueba(3000 + contador),
    servicioIds: creada.servicios.map((servicio) => servicio.id),
  });
  for (const turno of datos.turnos ?? [{ dias: TODOS }]) {
    const horas = { horaApertura: turno.desde ?? '09:00', horaCierre: turno.hasta ?? '19:00' };
    await crearHorarioDePrueba({ barberiaId: id, dias: turno.dias, ...horas });
    await crearHorarioDePrueba({
      barberiaId: id,
      perfilBarberoId: perfil.id,
      dias: turno.dias,
      ...horas,
    });
  }
  return { id, perfilId: perfil.id };
}

function listar(consulta: Record<string, string | number> = {}) {
  return request(app)
    .get(RUTA)
    .query(consulta)
    .set(cabeceraDePrueba(tokenDePrueba(IDS_PRUEBA.cliente)));
}

interface Fila {
  nombre: string;
  distanciaKm: number | null;
  proximoHorarioHoy: string | null;
  proximoHorarioManana: string | null;
}

async function filas(consulta: Record<string, string | number> = {}) {
  const respuesta = await listar(consulta);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Fila[];
}
const nombres = async (consulta: Record<string, string | number> = {}) =>
  (await filas(consulta)).map((fila) => fila.nombre);

beforeEach(async () => {
  contador = 0;
  reiniciarLimites();
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: DUENA, nombre: 'Duena', correo: 'duena@barberly.test' });
  // Las del escenario base no entran en el listado.
  await baseDatos.barberia.updateMany({ data: { publicada: false } });
  fijarAhora(AHORA);
});

afterEach(() => restaurarAhora());

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('D-144: radioKm', () => {
  it('incluye hasta el radio exacto y excluye las de más lejos y las sin coordenadas', async () => {
    await barberia('Dentro', { km: 4.999 });
    await barberia('Fuera', { km: 5.001 });
    await barberia('Sin pin');

    const respuesta = await listar({ ...AQUI, radioKm: 5 });

    expect((respuesta.body.datos as Fila[]).map((fila) => fila.nombre)).toEqual(['Dentro']);
    expect(respuesta.body.meta.total).toBe(1);
  });

  it.each([
    ['sin lat ni lng', { radioKm: '5' }],
    ['cero', { ...AQUI, radioKm: '0' }],
    ['más de 100', { ...AQUI, radioKm: '101' }],
    ['con decimales', { ...AQUI, radioKm: '2.5' }],
  ])('rechaza %s', async (_caso, consulta) => {
    const respuesta = await listar(consulta);

    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
  });
});

describe('D-144: orden recomendado', () => {
  const cerrada = { turnos: [{ dias: [MIERCOLES] }] };

  it('hasta 25 km las abiertas van primero; más lejos, solo por distancia', async () => {
    await barberia('Cerrada a 1 km', { km: 1, ...cerrada });
    await barberia('Abierta a 5 km', { km: 5 });
    await barberia('Abierta a 40 km', { km: 40 });
    await barberia('Cerrada a 30 km', { km: 30, ...cerrada });
    await barberia('Sin pin');
    const consulta = { ...AQUI, orden: 'recomendado' };
    const esperado = [
      'Abierta a 5 km',
      'Cerrada a 1 km',
      'Cerrada a 30 km',
      'Abierta a 40 km',
      'Sin pin',
    ];

    expect(await nombres(consulta)).toEqual(esperado);

    const paginas: string[] = [];
    for (let pagina = 1; pagina <= 3; pagina += 1) {
      paginas.push(...(await nombres({ ...consulta, pagina, limite: 2 })));
    }
    expect(paginas).toEqual(esperado);
  });

  it('sin lat ni lng equivale a nombre', async () => {
    await barberia('B cerrada', { km: 1, ...cerrada });
    await barberia('C abierta', { km: 50 });
    await barberia('A abierta');

    expect(await nombres({ orden: 'recomendado' })).toEqual([
      'A abierta',
      'C abierta',
      'B cerrada',
    ]);
  });
});

describe('D-144: calificacionMinima', () => {
  it('compara el promedio como se muestra y exige 3 reseñas', async () => {
    await barberia('Se ve 4.0', { resenas: ['3.96', 3] });
    await barberia('En el borde', { resenas: ['3.95', 3] });
    await barberia('Se ve 3.9', { resenas: ['3.94', 3] });
    await barberia('Pocas', { resenas: ['5.00', 2] });
    await barberia('Sobrada', { km: 1, resenas: ['4.80', 12] });

    expect(await nombres({ calificacionMinima: 4 })).toEqual([
      'En el borde',
      'Se ve 4.0',
      'Sobrada',
    ]);
    expect(await nombres({ ...AQUI, radioKm: 25, calificacionMinima: 4 })).toEqual(['Sobrada']);
  });

  it.each(['0', '6', '4.25', 'x'])('rechaza %s', async (valor) => {
    expect((await listar({ calificacionMinima: valor })).status).toBe(422);
  });
});

describe('D-144 (RN-BUS-B): «Mejor valoradas» ordena y no oculta', () => {
  it('las de menos de 3 reseñas van al final, por nombre', async () => {
    await barberia('Zeta buena', { resenas: ['4.60', 5] });
    await barberia('Muy buena', { resenas: ['4.90', 3] });
    await barberia('B con dos', { resenas: ['5.00', 2] });
    await barberia('A sin reseñas');

    const respuesta = await listar({ orden: 'valoracion' });

    expect((respuesta.body.datos as Fila[]).map((fila) => fila.nombre)).toEqual([
      'Muy buena',
      'Zeta buena',
      'A sin reseñas',
      'B con dos',
    ]);
    expect(respuesta.body.meta.total).toBe(4);
  });
});

describe('D-144: libreManana', () => {
  it('deja las libres mañana y trae su primera hora', async () => {
    await barberia('Abre el miércoles', { turnos: [{ dias: [MIERCOLES], desde: '11:00' }] });
    await barberia('Solo hoy', { turnos: [{ dias: [MARTES] }] });
    const tapada = await barberia('Cerrada mañana por bloqueo');
    await crearBloqueoDePrueba({
      barberiaId: tapada.id,
      iniciaEn: local('2026-12-02', '00:00'),
      terminaEn: local('2026-12-03', '00:00'),
    });
    const parcial = await barberia('Bloqueo de la mañana');
    await crearBloqueoDePrueba({
      barberiaId: parcial.id,
      iniciaEn: local('2026-12-02', '09:00'),
      terminaEn: local('2026-12-02', '12:00'),
    });

    const datos = await filas({ libreManana: 'true' });

    expect(datos.map((fila) => [fila.nombre, fila.proximoHorarioManana])).toEqual([
      ['Bloqueo de la mañana', local('2026-12-02', '12:00').toISOString()],
      ['Abre el miércoles', local('2026-12-02', '11:00').toISOString()],
    ]);
    // La hora de hoy se sigue enviando; sin el filtro, la de mañana es null.
    expect(datos[0]?.proximoHorarioHoy).not.toBeNull();
    expect((await filas()).every((fila) => fila.proximoHorarioManana === null)).toBe(true);
  });

  it('a las 23:59 «mañana» es el día siguiente y a las 00:00 pasa al otro', async () => {
    await barberia('Semana', {
      turnos: [
        { dias: [MIERCOLES], desde: '09:00' },
        { dias: [JUEVES], desde: '10:00' },
      ],
    });
    const hora = async () => (await filas({ libreManana: 'true' }))[0]?.proximoHorarioManana;

    fijarAhora(local('2026-12-01', '23:59'));
    expect(await hora()).toBe(local('2026-12-02', '09:00').toISOString());
    fijarAhora(local('2026-12-02', '00:00'));
    expect(await hora()).toBe(local('2026-12-03', '10:00').toISOString());
  });

  it('usa el día de cada barbería según su zona horaria', async () => {
    // 00:30 del miércoles en Guayaquil son las 23:30 del martes en Galápagos (UTC-6).
    const turnos = [
      { dias: [MIERCOLES], desde: '09:00' },
      { dias: [JUEVES], desde: '10:00' },
    ];
    const galapagos = await barberia('Galápagos', { turnos });
    await baseDatos.barberia.update({
      where: { id: galapagos.id },
      data: { zonaHoraria: 'Pacific/Galapagos' },
    });
    await barberia('Guayaquil', { turnos });
    fijarAhora(local('2026-12-02', '00:30'));

    const datos = await filas({ libreManana: 'true' });

    expect(datos.map((fila) => fila.proximoHorarioManana)).toEqual([
      new Date('2026-12-02T09:00:00-06:00').toISOString(),
      local('2026-12-03', '10:00').toISOString(),
    ]);
  });

  it('pagina sin repetir y respeta el orden pedido con cerca', async () => {
    await barberia('C a 3 km', { km: 3 });
    await barberia('A a 1 km', { km: 1 });
    await barberia('B a 2 km', { km: 2 });
    await barberia('Lejos', { km: 40 });
    const consulta = { ...AQUI, radioKm: 25, libreManana: 'true', orden: 'recomendado', limite: 2 };

    const paginas = [
      ...(await nombres({ ...consulta, pagina: 1 })),
      ...(await nombres({ ...consulta, pagina: 2 })),
    ];

    expect(paginas).toEqual(['A a 1 km', 'B a 2 km', 'C a 3 km']);
    expect((await listar(consulta)).body.meta.total).toBe(3);
  });

  it('no va junto con libreHoy', async () => {
    const respuesta = await listar({ libreHoy: 'true', libreManana: 'true' });

    expect(respuesta.status).toBe(422);
  });

  it('comparte con libreHoy el límite por minuto', async () => {
    for (let i = 0; i < LIMITE_LIBRE_HOY_POR_MINUTO; i += 1) {
      await listar(i % 2 ? { libreHoy: 'true' } : { libreManana: 'true' }).expect(200);
    }

    await listar({ libreManana: 'true' }).expect(429);
    await listar().expect(200);
  });
});

describe('D-144: los filtros nuevos no muestran barberías sin publicar o pausadas', () => {
  it.each([
    ['radioKm', { ...AQUI, radioKm: 25 }],
    ['calificacionMinima', { calificacionMinima: 4 }],
    ['libreManana', { libreManana: 'true' }],
  ])('%s', async (_, consulta) => {
    const datos: Datos = { km: 1, resenas: ['4.50', 5] };
    await barberia('A la vista', datos);
    const oculta = await barberia('Sin publicar', datos);
    const pausada = await barberia('Pausada', datos);
    await baseDatos.barberia.update({ where: { id: oculta.id }, data: { publicada: false } });
    await baseDatos.barberia.update({
      where: { id: pausada.id },
      data: { visibleParaClientes: false },
    });

    expect(await nombres(consulta)).toEqual(['A la vista']);
  });
});

describe('D-144: la hora libre con filtro de servicio', () => {
  const servicios = [
    { nombre: 'Corte', precio: '8.00', duracionMinutos: 30 },
    { nombre: 'Tinte', precio: '30.00', duracionMinutos: 120 },
  ];
  // Hoy solo queda una hora; mañana, todo el día.
  const turnos = [
    { dias: [MARTES], desde: '10:00', hasta: '11:00' },
    { dias: [MIERCOLES], desde: '09:00' },
  ];

  it('se calcula con el servicio que coincide, hoy y mañana', async () => {
    await barberia('Corta y tiñe', { km: 1, servicios, turnos });

    expect(await nombres({ libreHoy: 'true' })).toEqual(['Corta y tiñe']);
    expect(await nombres({ libreHoy: 'true', servicio: 'tinte' })).toEqual([]);
    expect((await filas({ servicio: 'tinte' }))[0]?.proximoHorarioHoy).toBeNull();
    expect(
      (await filas({ ...AQUI, radioKm: 25, libreManana: 'true', servicio: 'tinte' }))[0]
        ?.proximoHorarioManana,
    ).toBe(local('2026-12-02', '09:00').toISOString());
  });

  it('cerca y libre hoy se suman', async () => {
    await barberia('Cerca y libre', { km: 2, turnos });
    await barberia('Cerca sin hueco', { km: 3, turnos: [{ dias: [MIERCOLES] }] });
    await barberia('Lejos y libre', { km: 40, turnos });

    expect(await nombres({ ...AQUI, radioKm: 25, libreHoy: 'true' })).toEqual(['Cerca y libre']);
  });
});
