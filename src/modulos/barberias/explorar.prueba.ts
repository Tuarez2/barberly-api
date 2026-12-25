// Explorar 2.0 (T8.18, E4B.G): GET /barberias con distancia, orden por cercania y valoracion,
// favoritas, proximoHorarioHoy, libreHoy, precioDesde; favoritos PUT/DELETE y campos nuevos del
// detalle. Especificacion: docs/especificaciones/busqueda.md (BUS-01 a BUS-05, BUS-09, RN-BUS-A,
// RN-BUS-B, D-58). Hoy es martes 2026-12-01 10:00 en America/Guayaquil (UTC-5).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { nuevaPrueba } from '../../compartido/suscripcion';
import { baseDatos } from '../../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearBarberiaDePrueba,
  crearBarberoDePrueba,
  crearBloqueoDePrueba,
  crearFavoritoDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { capturarRegistro } from '../../pruebas/rastros';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/barberias';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CLIENTE = IDS_PRUEBA.cliente;
const OTRO_CLIENTE = idPrueba(150);
const DUENA = IDS_PRUEBA.usuario;
const MARTES = 2;
const MIERCOLES = 3;

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00-05:00`);
}
const AHORA = local('2026-12-01', '10:00');

type Consulta = Record<string, string | number>;

function listar(consulta: Consulta = {}, usuarioId: string = CLIENTE) {
  return request(app)
    .get(RUTA)
    .query(consulta)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}
function detalle(id: string, usuarioId: string = CLIENTE) {
  return request(app)
    .get(`${RUTA}/${id}`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}
function marcar(id: string, usuarioId: string = CLIENTE) {
  return request(app)
    .put(`${RUTA}/${id}/favorito`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}
function desmarcar(id: string, usuarioId: string = CLIENTE) {
  return request(app)
    .delete(`${RUTA}/${id}/favorito`)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}

// Exigen 200 primero: mientras la funcion no exista, el fallo muestra el estado y el cuerpo.
function filas(respuesta: request.Response) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as {
    id: string;
    nombre: string;
    esFavorita: boolean;
    distanciaKm: number | null;
    proximoHorarioHoy: string | null;
    precioDesde: string;
  }[];
}
const nombres = (respuesta: request.Response) => filas(respuesta).map((fila) => fila.nombre);
const ids = (respuesta: request.Response) => filas(respuesta).map((fila) => fila.id);

function esperarInvalido(respuesta: request.Response) {
  expect(respuesta.status).toBe(422);
  expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
  expect(respuesta.body.datos).toBeUndefined();
}

// El cuerpo del error no repite los valores enviados (RN-BUS-A, BUS-04).
function esperarSinValores(respuesta: request.Response, valores: string[]) {
  const texto = JSON.stringify(respuesta.body);
  for (const valor of valores) expect(texto).not.toContain(valor);
}

async function crearBarberia(opciones: {
  id: string;
  nombre: string;
  latitud?: string | null;
  longitud?: string | null;
  direccion?: string;
  servicios?: { nombre: string; precio: string; duracionMinutos: number }[];
  conHorario?: boolean;
}) {
  const { barberia, servicios } = await crearBarberiaDePrueba({
    id: opciones.id,
    propietarioId: DUENA,
    nombre: opciones.nombre,
    latitud: opciones.latitud,
    longitud: opciones.longitud,
    servicios: opciones.servicios,
    conHorario: opciones.conHorario,
  });
  await baseDatos.barberia.update({
    where: { id: barberia.id },
    data: { publicada: true, ...(opciones.direccion ? { direccion: opciones.direccion } : {}) },
  });
  return { barberia, servicios };
}

// Horario propio de los barberos del escenario para hoy (martes): D-31, sin el no hay huecos.
async function horarioDeCarlos(horaApertura: string, horaCierre: string, dias = [MARTES]) {
  await crearHorarioDePrueba({
    barberiaId: CENTRO,
    perfilBarberoId: IDS_PRUEBA.perfilBarbero,
    dias,
    horaApertura,
    horaCierre,
  });
}
async function horarioDeAndres(horaApertura: string, horaCierre: string, dias = [MARTES]) {
  await crearHorarioDePrueba({
    barberiaId: NORTE,
    perfilBarberoId: IDS_PRUEBA.perfilBarberoOtra,
    dias,
    horaApertura,
    horaCierre,
  });
}

// 1 km son 0,0089932 grados de latitud y 5 km 0,044966 (Haversine, R = 6371 km).
const LAT = '-2.17';
const LNG = '-79.92';
const A_1KM = '-2.161007';
const B_5KM = '-2.125034';

// A (1 km), B (5 km) y C (sin coordenadas); Centro y Norte quedan sin publicar.
async function crearABC() {
  await baseDatos.barberia.updateMany({
    where: { id: { in: [CENTRO, NORTE] } },
    data: { publicada: false },
  });
  await crearBarberia({ id: idPrueba(701), nombre: 'A Cercana', latitud: A_1KM, longitud: LNG });
  await crearBarberia({ id: idPrueba(702), nombre: 'B Media', latitud: B_5KM, longitud: LNG });
  await crearBarberia({ id: idPrueba(703), nombre: 'C Sin pin' });
}

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: DUENA, nombre: 'Duena', correo: 'duena@barberly.test' });
  await crearUsuarioDePrueba({ id: OTRO_CLIENTE, correo: 'otro.cliente@barberly.test' });
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('BUS-04 (RN-BUS-A, D-58): orden por cercania', () => {
  it('A a 1 km, B a 5 km y C sin coordenadas: [A, B, C] con distanciaKm de 1 decimal y null en C', async () => {
    await crearABC();

    const respuesta = await listar({ orden: 'cercania', lat: LAT, lng: LNG });

    expect(nombres(respuesta)).toEqual(['A Cercana', 'B Media', 'C Sin pin']);
    const [a, b, c] = filas(respuesta);
    expect(a?.distanciaKm).toBe(1);
    expect(b?.distanciaKm).toBe(5);
    expect(c?.distanciaKm).toBeNull();
    expect(respuesta.body.meta).toEqual({ pagina: 1, limite: 10, total: 3 });
  });

  it('RN-BUS-B: las sin coordenadas van al final y empatan por nombre', async () => {
    await crearABC();
    await crearBarberia({ id: idPrueba(704), nombre: 'AA Sin pin' });

    const respuesta = await listar({ orden: 'cercania', lat: LAT, lng: LNG });

    expect(nombres(respuesta)).toEqual(['A Cercana', 'B Media', 'AA Sin pin', 'C Sin pin']);
  });

  it('la paginacion sale de la base: pagina 2 con limite 1 no repite ni salta filas', async () => {
    await crearABC();

    const base = { orden: 'cercania', lat: LAT, lng: LNG, limite: 1 };
    const p1 = await listar({ ...base, pagina: 1 });
    const p2 = await listar({ ...base, pagina: 2 });
    const p3 = await listar({ ...base, pagina: 3 });

    expect(nombres(p1)).toEqual(['A Cercana']);
    expect(nombres(p2)).toEqual(['B Media']);
    expect(nombres(p3)).toEqual(['C Sin pin']);
    expect(p2.body.meta).toEqual({ pagina: 2, limite: 1, total: 3 });
  });

  it('con lat y lng y orden por nombre (o sin orden), el orden es por nombre y distanciaKm viene calculado', async () => {
    await crearABC();
    // Se invierte el orden alfabetico respecto a la cercania: B mas cerca que A.
    await baseDatos.barberia.update({
      where: { id: idPrueba(701) },
      data: { latitud: B_5KM },
    });
    await baseDatos.barberia.update({
      where: { id: idPrueba(702) },
      data: { latitud: A_1KM },
    });

    const sinOrden = await listar({ lat: LAT, lng: LNG });
    const porNombre = await listar({ orden: 'nombre', lat: LAT, lng: LNG });

    for (const respuesta of [sinOrden, porNombre]) {
      expect(nombres(respuesta)).toEqual(['A Cercana', 'B Media', 'C Sin pin']);
      expect(filas(respuesta).map((fila) => fila.distanciaKm)).toEqual([5, 1, null]);
    }
  });

  it('sin lat ni lng, distanciaKm es null en todas', async () => {
    await crearABC();

    const respuesta = await listar();

    expect(filas(respuesta).map((fila) => fila.distanciaKm)).toEqual([null, null, null]);
  });

  it('BUS-04: lat sin lng, lng sin lat, fuera de rango o cercania sin ambos: DATOS_INVALIDOS sin repetir valores', async () => {
    await crearABC();
    // Control: la consulta valida funciona, asi las pruebas no pasan mientras no exista la funcion.
    expect(filas(await listar({ lat: LAT, lng: LNG }))).toHaveLength(3);

    const casos: [Consulta, string[]][] = [
      [{ lat: '-2.17' }, ['-2.17']],
      [{ lng: '-79.92' }, ['-79.92']],
      [{ lat: '91.123456', lng: '0' }, ['91.123456']],
      [{ lat: '0', lng: '-181.654321' }, ['181.654321']],
      [{ lat: '-90.5', lng: '-79.92' }, ['-90.5']],
      [{ orden: 'cercania' }, []],
      [{ orden: 'cercania', lat: '-2.17' }, ['-2.17']],
      [{ lat: 'abc', lng: 'xyz' }, ['abc', 'xyz']],
    ];
    for (const [consulta, valores] of casos) {
      const respuesta = await listar(consulta);
      esperarInvalido(respuesta);
      esperarSinValores(respuesta, valores);
    }
  });

  it('BUS-04: lat y lng en los limites exactos (-90, 180) son validos', async () => {
    await crearABC();

    expect(filas(await listar({ lat: '-90', lng: '180' }))).toHaveLength(3);
    expect(filas(await listar({ lat: '90', lng: '-180' }))).toHaveLength(3);
  });

  it('BUS-01, D-115: sin token es invitado y también puede ordenar por cercanía', async () => {
    const respuesta = await request(app).get(RUTA).query({ orden: 'cercania', lat: LAT, lng: LNG });

    expect(respuesta.status).toBe(200);
  });
});

describe('RN-BUS-A: las coordenadas del cliente no se registran ni se guardan', () => {
  it('ningun registro (pino, con la URL y la query) contiene lat ni lng, en exito ni en error, y no se audita', async () => {
    await crearABC();
    const lat = '-2.1712345';
    const lng = '-79.9254321';
    const captura = capturarRegistro();
    let exito: request.Response;
    let invalida: request.Response;
    try {
      exito = await listar({ orden: 'cercania', lat, lng });
      invalida = await listar({ orden: 'cercania', lat, lng: '999.7654321' });
    } finally {
      captura.restaurar();
    }

    expect(exito.status).toBe(200);
    expect(invalida.status).toBe(422);
    const texto = captura.lineas.join('\n');
    for (const valor of [lat, lng, '2.1712345', '79.9254321', '999.7654321', 'lat=', 'lng=']) {
      expect(texto, `el registro contiene ${valor}`).not.toContain(valor);
    }
    expect(await baseDatos.registroAuditoria.count()).toBe(0);
  });

  it('la consulta no escribe nada: Barberia y Favorito no cambian', async () => {
    await crearABC();
    const antes = await baseDatos.barberia.findMany({ orderBy: { id: 'asc' } });

    const respuesta = await listar({ orden: 'cercania', lat: '-2.1712345', lng: '-79.9254321' });

    expect(respuesta.status).toBe(200);
    expect(await baseDatos.barberia.findMany({ orderBy: { id: 'asc' } })).toEqual(antes);
    expect(await baseDatos.favorito.count()).toBe(0);
  });
});

describe('BUS-04 (RN-BUS-B): mejor valoradas', () => {
  async function valorar(id: string, promedio: string, total: number) {
    await baseDatos.barberia.update({
      where: { id },
      data: { calificacionPromedio: promedio, totalResenas: total },
    });
  }

  it('A (5.0, 2 resenas), B (4.6, 5) y C (4.9, 3): sale [C, B] y A al final, sin ocultarla', async () => {
    await crearABC();
    await valorar(idPrueba(701), '5.00', 2);
    await valorar(idPrueba(702), '4.60', 5);
    await valorar(idPrueba(703), '4.90', 3);

    const respuesta = await listar({ orden: 'valoracion' });

    expect(nombres(respuesta)).toEqual(['C Sin pin', 'B Media', 'A Cercana']);
    expect(respuesta.body.meta).toEqual({ pagina: 1, limite: 10, total: 3 });
  });

  it('desempata por totalResenas descendente y luego por nombre', async () => {
    await crearABC();
    await valorar(idPrueba(701), '4.50', 4);
    await valorar(idPrueba(702), '4.50', 9);
    await valorar(idPrueba(703), '4.50', 4);

    const respuesta = await listar({ orden: 'valoracion' });

    expect(nombres(respuesta)).toEqual(['B Media', 'A Cercana', 'C Sin pin']);
  });

  it('exactamente 3 resenas entra; la paginacion sale de la base y pagina 2 es coherente', async () => {
    await crearABC();
    await valorar(idPrueba(701), '4.00', 3);
    await valorar(idPrueba(702), '4.80', 3);
    await valorar(idPrueba(703), '4.40', 10);

    const p1 = await listar({ orden: 'valoracion', limite: 2, pagina: 1 });
    const p2 = await listar({ orden: 'valoracion', limite: 2, pagina: 2 });

    expect(nombres(p1)).toEqual(['B Media', 'C Sin pin']);
    expect(nombres(p2)).toEqual(['A Cercana']);
    expect(p2.body.meta).toEqual({ pagina: 2, limite: 2, total: 3 });
  });

  it('valoracion con lat y lng devuelve distanciaKm sin cambiar el orden', async () => {
    await crearABC();
    await valorar(idPrueba(701), '4.00', 3);
    await valorar(idPrueba(702), '4.80', 3);

    const respuesta = await listar({ orden: 'valoracion', lat: LAT, lng: LNG });

    expect(nombres(respuesta)).toEqual(['B Media', 'A Cercana', 'C Sin pin']);
    expect(filas(respuesta).map((fila) => fila.distanciaKm)).toEqual([5, 1, null]);
  });
});

describe('BUS-02, BUS-03: q tambien busca en la direccion', () => {
  it('"Clasica Norte" (Av. Amazonas, Urdesa) y "Barber Sur" (Centro): q=urdesa solo encuentra la primera', async () => {
    await baseDatos.barberia.updateMany({ data: { publicada: false } });
    await crearBarberia({
      id: idPrueba(710),
      nombre: 'Clasica Norte',
      direccion: 'Av. Amazonas, Urdesa',
    });
    await crearBarberia({ id: idPrueba(711), nombre: 'Barber Sur', direccion: 'Centro' });
    // D-140: q tambien mira los servicios; el de ejemplo ("Corte clasico") coincidiria con "clas".
    await baseDatos.servicio.updateMany({
      where: { nombre: 'Corte clasico' },
      data: { nombre: 'Corte de tijera' },
    });

    expect(nombres(await listar({ q: 'urdesa' }))).toEqual(['Clasica Norte']);
    expect(nombres(await listar({ q: 'URDÉSA' }))).toEqual(['Clasica Norte']);
    expect(nombres(await listar({ q: 'clas' }))).toEqual(['Clasica Norte']);
    expect(nombres(await listar({ q: 'centro' }))).toEqual(['Barber Sur']);
    const vacia = await listar({ q: 'zzz' });
    expect(vacia.status).toBe(200);
    expect(vacia.body).toEqual({ datos: [], meta: { pagina: 1, limite: 10, total: 0 } });
  });
});

describe('BUS-09 (D-58): favoritas en el listado', () => {
  it('esFavorita es por usuario: true para quien marco, false para otro cliente y para otras barberias', async () => {
    await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: CENTRO });

    const propio = await listar({}, CLIENTE);
    const ajeno = await listar({}, OTRO_CLIENTE);

    expect(filas(propio).map((fila) => [fila.id, fila.esFavorita])).toEqual([
      [CENTRO, true],
      [NORTE, false],
    ]);
    expect(filas(ajeno).map((fila) => fila.esFavorita)).toEqual([false, false]);
  });

  it('favoritas=true solo trae las del usuario autenticado y total las cuenta', async () => {
    await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: CENTRO });
    await crearFavoritoDePrueba({ usuarioId: OTRO_CLIENTE, barberiaId: NORTE });

    const propio = await listar({ favoritas: 'true' }, CLIENTE);
    const ajeno = await listar({ favoritas: 'true' }, OTRO_CLIENTE);
    const sinFiltro = await listar({}, CLIENTE);

    expect(ids(propio)).toEqual([CENTRO]);
    expect(propio.body.meta.total).toBe(1);
    expect(ids(ajeno)).toEqual([NORTE]);
    expect(ids(sinFiltro)).toEqual([CENTRO, NORTE]);
  });

  it('una favorita que luego se despublica o se desactiva desaparece, aunque la fila Favorito se conserve', async () => {
    await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: CENTRO });
    await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: NORTE });
    expect(ids(await listar({ favoritas: 'true' }))).toEqual([CENTRO, NORTE]);

    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { activo: false } });

    const respuesta = await listar({ favoritas: 'true' });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ datos: [], meta: { pagina: 1, limite: 10, total: 0 } });
    expect(await baseDatos.favorito.count({ where: { usuarioId: CLIENTE } })).toBe(2);
  });

  it('favoritas combina con el orden por cercania', async () => {
    await crearABC();
    await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: idPrueba(702) });
    await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: idPrueba(701) });

    const respuesta = await listar({ favoritas: 'true', orden: 'cercania', lat: LAT, lng: LNG });

    expect(nombres(respuesta)).toEqual(['A Cercana', 'B Media']);
  });
});

describe('BUS-01 (D-58): zonaHoraria en el listado', () => {
  it('cada fila trae la zonaHoraria IANA de su barberia, tambien una en otra zona', async () => {
    await baseDatos.barberia.update({
      where: { id: NORTE },
      data: { zonaHoraria: 'Pacific/Galapagos' },
    });

    const porId = Object.fromEntries(
      (await listar()).body.datos.map((fila: { id: string; zonaHoraria: string }) => [
        fila.id,
        fila.zonaHoraria,
      ]),
    );

    expect(porId[CENTRO]).toBe('America/Guayaquil');
    expect(porId[NORTE]).toBe('Pacific/Galapagos');
  });
});

describe('BUS-01: precioDesde en el listado', () => {
  it('es el precio del servicio activo mas economico, con dos decimales; uno desactivado no cuenta', async () => {
    const { servicios } = await crearBarberia({
      id: idPrueba(720),
      nombre: 'Precios',
      servicios: [
        { nombre: 'Corte', precio: '12.50', duracionMinutos: 30 },
        { nombre: 'Barato', precio: '3.00', duracionMinutos: 15 },
      ],
    });
    const centro = filas(await listar()).find((fila) => fila.id === CENTRO);
    expect(centro?.precioDesde).toBe('5.00'); // Barba

    expect(filas(await listar({ q: 'Precios' }))[0]?.precioDesde).toBe('3.00');
    await baseDatos.servicio.update({ where: { id: servicios[1]!.id }, data: { activo: false } });
    expect(filas(await listar({ q: 'Precios' }))[0]?.precioDesde).toBe('12.50');
  });
});

describe('E4B.G: proximoHorarioHoy y libreHoy', () => {
  it('primer hueco hoy a las 15:30 local: ISO UTC 20:30Z; la otra sin huecos hoy trae null; libreHoy solo la primera', async () => {
    await horarioDeCarlos('15:30', '19:00');
    await horarioDeAndres('09:00', '10:00'); // termina antes de ahora + minimo de anticipacion

    const todas = await listar();
    const libres = await listar({ libreHoy: 'true' });

    const porId = Object.fromEntries(filas(todas).map((fila) => [fila.id, fila]));
    expect(porId[CENTRO]?.proximoHorarioHoy).toBe('2026-12-01T20:30:00.000Z');
    expect(porId[NORTE]?.proximoHorarioHoy).toBeNull();
    expect(ids(libres)).toEqual([CENTRO]);
    expect(libres.body.meta).toEqual({ pagina: 1, limite: 10, total: 1 });
  });

  it('solo hoy: un hueco manana no cuenta para proximoHorarioHoy ni para libreHoy', async () => {
    await horarioDeCarlos('15:30', '19:00', [MIERCOLES]);
    await horarioDeAndres('09:00', '19:00', [MIERCOLES]);

    const todas = await listar();
    const libres = await listar({ libreHoy: 'true' });

    expect(filas(todas).map((fila) => fila.proximoHorarioHoy)).toEqual([null, null]);
    expect(libres.status).toBe(200);
    expect(libres.body).toEqual({ datos: [], meta: { pagina: 1, limite: 10, total: 0 } });
  });

  it('el hueco se calcula con la duracion minima del servicio activo mas corto: con 15 min cabe antes del cierre', async () => {
    await baseDatos.servicio.updateMany({ where: { barberiaId: CENTRO }, data: { activo: false } });
    await baseDatos.servicio.update({
      where: { id: IDS_PRUEBA.servicioCorte },
      data: { activo: true, duracionMinutos: 45 },
    });
    await baseDatos.servicio.update({
      where: { id: IDS_PRUEBA.servicioBarba },
      data: { activo: true, duracionMinutos: 15 },
    });
    await horarioDeCarlos('18:45', '19:00'); // solo cabe el servicio de 15 min
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { publicada: false } });

    const respuesta = await listar();

    expect(filas(respuesta).map((fila) => fila.proximoHorarioHoy)).toEqual([
      '2026-12-01T23:45:00.000Z',
    ]);
  });

  it('con 2 barberos del mismo servicio, proximoHorarioHoy es el hueco mas temprano de ambos aunque el de id menor lo tenga mas tarde', async () => {
    const MENOR = idPrueba(5);
    const MAYOR = idPrueba(900);
    for (const [perfil, usuario, correo] of [
      [MENOR, idPrueba(6), 'menor@barberly.test'],
      [MAYOR, idPrueba(901), 'mayor@barberly.test'],
    ] as const) {
      await crearUsuarioDePrueba({ id: usuario, correo });
      await crearBarberoDePrueba({
        usuarioId: usuario,
        barberiaId: CENTRO,
        perfilId: perfil,
        servicioIds: [IDS_PRUEBA.servicioCorte],
      });
    }
    // Carlos (perfil del escenario) no tiene horario propio: solo cuentan los dos nuevos.
    await crearHorarioDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: MENOR,
      dias: [MARTES],
      horaApertura: '17:00',
      horaCierre: '19:00',
    });
    await crearHorarioDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: MAYOR,
      dias: [MARTES],
      horaApertura: '15:30',
      horaCierre: '19:00',
    });
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { publicada: false } });

    const respuesta = await listar();

    expect(filas(respuesta).map((fila) => fila.proximoHorarioHoy)).toEqual([
      '2026-12-01T20:30:00.000Z', // 15:30 local del barbero de id mayor, no las 17:00 del menor
    ]);
  });

  it('proximoHorarioHoy se calcula para la pagina devuelta en el orden pedido (pagina 2 trae su propio valor)', async () => {
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { latitud: A_1KM, longitud: LNG },
    });
    await baseDatos.barberia.update({
      where: { id: NORTE },
      data: { latitud: B_5KM, longitud: LNG },
    });
    await horarioDeCarlos('15:30', '19:00');
    await horarioDeAndres('16:00', '19:00');

    const base = { orden: 'cercania', lat: LAT, lng: LNG, limite: 1 };
    const p1 = await listar({ ...base, pagina: 1 });
    const p2 = await listar({ ...base, pagina: 2 });

    expect(filas(p1)[0]).toMatchObject({
      id: CENTRO,
      proximoHorarioHoy: '2026-12-01T20:30:00.000Z',
    });
    expect(filas(p2)[0]).toMatchObject({
      id: NORTE,
      proximoHorarioHoy: '2026-12-01T21:00:00.000Z',
    });
  });

  it('libreHoy: sin fila de horario para hoy, ya cerrada por hora, con Bloqueo de la barberia vigente o sin barbero activo con servicio activo, no sale', async () => {
    // Control: Centro con hueco hoy sale.
    await horarioDeCarlos('15:30', '19:00');
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { publicada: false } });
    expect(ids(await listar({ libreHoy: 'true' }))).toEqual([CENTRO]);

    // (1) Sin fila de horario general para hoy (martes).
    const { barberia: sinFila } = await crearBarberia({
      id: idPrueba(730),
      nombre: 'Sin fila hoy',
      conHorario: false,
    });
    await crearHorarioDePrueba({ barberiaId: sinFila.id, dias: [MIERCOLES] });
    // (2) Ya cerrada por hora: cierra a las 09:30 y ahora son las 10:00.
    const { barberia: cerrada } = await crearBarberia({
      id: idPrueba(731),
      nombre: 'Cerrada por hora',
      conHorario: false,
    });
    await crearHorarioDePrueba({
      barberiaId: cerrada.id,
      dias: [MARTES],
      horaApertura: '08:00',
      horaCierre: '09:30',
    });
    // (3) Bloqueo de toda la barberia vigente ahora.
    const { barberia: bloqueada } = await crearBarberia({
      id: idPrueba(732),
      nombre: 'Bloqueada',
      conHorario: false,
    });
    await crearHorarioDePrueba({ barberiaId: bloqueada.id, dias: [MARTES] });
    await crearBloqueoDePrueba({
      barberiaId: bloqueada.id,
      iniciaEn: local('2026-12-01', '09:00'),
      terminaEn: local('2026-12-01', '12:00'),
    });
    // (4) Sin barbero activo con servicio activo.
    const { barberia: sinBarbero } = await crearBarberia({
      id: idPrueba(733),
      nombre: 'Sin barbero',
      conHorario: false,
    });
    await crearHorarioDePrueba({ barberiaId: sinBarbero.id, dias: [MARTES] });

    const respuesta = await listar({ libreHoy: 'true' });

    expect(ids(respuesta)).toEqual([CENTRO]);
    expect(respuesta.body.meta.total).toBe(1);
  });

  it('libreHoy se combina con otros filtros', async () => {
    await horarioDeCarlos('15:30', '19:00');
    await horarioDeAndres('15:30', '19:00');

    const ambas = await listar({ libreHoy: 'true' });
    const soloNorte = await listar({ libreHoy: 'true', q: 'norte' });

    expect(ids(ambas)).toEqual([CENTRO, NORTE]);
    expect(ids(soloNorte)).toEqual([NORTE]);
  });

  // Tope de 100 candidatas: 101 barberias con hueco hoy, creadas en lote (createMany) para que la
  // prueba no sea lenta; solo se evalua la disponibilidad de las 100 primeras por nombre.
  it('libreHoy: con 101 candidatas con hueco solo se evaluan las 100 primeras en el orden pedido y total no pasa de 100', async () => {
    await baseDatos.barberia.updateMany({ data: { publicada: false } });
    const cantidad = 101;
    const barbero = idPrueba(740);
    await crearUsuarioDePrueba({ id: barbero, correo: 'barbero.tope@barberly.test' });
    const rango = Array.from({ length: cantidad }, (_, i) => i);
    const clave = (base: number, i: number) => idPrueba(base + i);
    await baseDatos.barberia.createMany({
      data: rango.map((i) => ({
        id: clave(50_000, i),
        nombre: `Tope ${i.toString().padStart(3, '0')}`,
        direccion: 'Av. Tope 1',
        telefono: '042345678',
        publicada: true,
      })),
    });
    await baseDatos.suscripcion.createMany({
      data: rango.map((i) => ({ ...nuevaPrueba(), barberiaId: clave(50_000, i) })),
    });
    await baseDatos.membresia.createMany({
      data: rango.flatMap((i) => [
        {
          id: clave(51_000, i),
          usuarioId: DUENA,
          barberiaId: clave(50_000, i),
          rol: 'PROPIETARIO' as const,
          estado: 'ACTIVO' as const,
        },
        {
          id: clave(52_000, i),
          usuarioId: barbero,
          barberiaId: clave(50_000, i),
          rol: 'BARBERO' as const,
          estado: 'ACTIVO' as const,
        },
      ]),
    });
    await baseDatos.perfilBarbero.createMany({
      data: rango.map((i) => ({
        id: clave(53_000, i),
        membresiaId: clave(52_000, i),
        barberiaId: clave(50_000, i),
        nombreVisible: 'Tope',
      })),
    });
    await baseDatos.servicio.createMany({
      data: rango.map((i) => ({
        id: clave(54_000, i),
        barberiaId: clave(50_000, i),
        nombre: 'Corte',
        precio: '8.00',
        duracionMinutos: 30,
      })),
    });
    await baseDatos.servicioBarbero.createMany({
      data: rango.map((i) => ({
        perfilBarberoId: clave(53_000, i),
        servicioId: clave(54_000, i),
        barberiaId: clave(50_000, i),
      })),
    });
    await baseDatos.horarioAtencion.createMany({
      data: rango.flatMap((i) => [
        {
          id: clave(55_000, i),
          barberiaId: clave(50_000, i),
          diaSemana: MARTES,
          horaApertura: '09:00',
          horaCierre: '19:00',
        },
        {
          id: clave(56_000, i),
          barberiaId: clave(50_000, i),
          perfilBarberoId: clave(53_000, i),
          diaSemana: MARTES,
          horaApertura: '15:30',
          horaCierre: '19:00',
        },
      ]),
    });

    const p1 = await listar({ libreHoy: 'true', limite: 50, pagina: 1 });
    const p2 = await listar({ libreHoy: 'true', limite: 50, pagina: 2 });
    const p3 = await listar({ libreHoy: 'true', limite: 50, pagina: 3 });

    expect(p1.body.meta).toEqual({ pagina: 1, limite: 50, total: 100 });
    expect(nombres(p1)[0]).toBe('Tope 000');
    expect(nombres(p2)).toHaveLength(50);
    expect(nombres(p2).at(-1)).toBe('Tope 099'); // Tope 100 (la 101) no se evalua
    expect(nombres(p3)).toEqual([]);
  }, 60_000);
});

describe('E4B.G (zona horaria, fijarAhora): 23:30 local es ya el dia siguiente en UTC', () => {
  beforeEach(async () => {
    // 2026-12-01 23:30 -05:00 = 2026-12-02T04:30Z. Barberia abierta hasta 23:59 con hueco a las 23:30 (servicio de 15 min).
    fijarAhora(local('2026-12-01', '23:30'));
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { minutosMinAnticipacion: 0 },
    });
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { publicada: false } });
    await baseDatos.horarioAtencion.deleteMany({ where: { barberiaId: CENTRO } });
    await crearHorarioDePrueba({
      barberiaId: CENTRO,
      dias: [MARTES],
      horaApertura: '09:00',
      horaCierre: '23:59',
    });
    await horarioDeCarlos('23:30', '23:59');
    await baseDatos.servicio.updateMany({
      where: { barberiaId: CENTRO },
      data: { duracionMinutos: 15 }, // minimo permitido por ck_servicios_duracion
    });
  });

  it('el listado usa el dia local: proximoHorarioHoy es el hueco en ISO UTC, libreHoy y abierta la incluyen', async () => {
    const todas = await listar();

    expect(filas(todas)).toHaveLength(1);
    expect(filas(todas)[0]?.proximoHorarioHoy).toBe('2026-12-02T04:30:00.000Z');
    expect(ids(await listar({ libreHoy: 'true' }))).toEqual([CENTRO]);
    expect(ids(await listar({ abierta: 'true' }))).toEqual([CENTRO]);
  });

  it('el detalle usa el dia local: abierta true y cierraA "23:59"', async () => {
    const respuesta = await detalle(CENTRO);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos).toMatchObject({ abierta: true, cierraA: '23:59' });
  });
});

describe('BUS-09 (D-58): PUT y DELETE /barberias/:id/favorito', () => {
  it('PUT responde 204 sin cuerpo, es idempotente y deja una sola fila; listado y detalle muestran esFavorita', async () => {
    const primera = await marcar(CENTRO);
    const segunda = await marcar(CENTRO);

    expect(primera.status).toBe(204);
    expect(primera.body).toEqual({});
    expect(segunda.status).toBe(204);
    expect(await baseDatos.favorito.count({ where: { usuarioId: CLIENTE } })).toBe(1);
    expect(filas(await listar()).find((fila) => fila.id === CENTRO)?.esFavorita).toBe(true);
    expect((await detalle(CENTRO)).body.datos.esFavorita).toBe(true);
    expect(ids(await listar({ favoritas: 'true' }))).toEqual([CENTRO]);
  });

  it('PUT en Centro no marca Norte ni afecta a otro usuario', async () => {
    expect((await marcar(CENTRO)).status).toBe(204);

    const guardados = await baseDatos.favorito.findMany();
    expect(guardados.map((f) => [f.usuarioId, f.barberiaId])).toEqual([[CLIENTE, CENTRO]]);
    expect((await detalle(NORTE)).body.datos.esFavorita).toBe(false);
    expect((await detalle(CENTRO, OTRO_CLIENTE)).body.datos.esFavorita).toBe(false);
  });

  it('DELETE responde 204, quita la favorita y repetirlo o borrar una no marcada sigue dando 204', async () => {
    expect((await marcar(CENTRO)).status).toBe(204);

    const primera = await desmarcar(CENTRO);
    const segunda = await desmarcar(CENTRO);
    const nuncaMarcada = await desmarcar(NORTE);

    expect(primera.status).toBe(204);
    expect(segunda.status).toBe(204);
    expect(nuncaMarcada.status).toBe(204);
    expect(ids(await listar({ favoritas: 'true' }))).toEqual([]);
    expect(await baseDatos.favorito.count()).toBe(0);
  });

  it('DELETE solo quita la fila del usuario autenticado', async () => {
    await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: CENTRO });
    await crearFavoritoDePrueba({ usuarioId: OTRO_CLIENTE, barberiaId: CENTRO });

    expect((await desmarcar(CENTRO, CLIENTE)).status).toBe(204);

    const restantes = await baseDatos.favorito.findMany();
    expect(restantes.map((f) => f.usuarioId)).toEqual([OTRO_CLIENTE]);
  });

  it('PUT sobre una no publicada o inactiva: NO_ENCONTRADO, tambien para su propietario; no crea fila', async () => {
    expect((await marcar(CENTRO)).status).toBe(204); // control
    await baseDatos.favorito.deleteMany();

    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { activo: false } });

    for (const [id, usuario] of [
      [CENTRO, CLIENTE],
      [CENTRO, IDS_PRUEBA.propietario],
      [NORTE, CLIENTE],
      [NORTE, IDS_PRUEBA.propietarioOtra],
    ] as const) {
      const respuesta = await marcar(id, usuario);
      expect(respuesta.status).toBe(404);
      expect(respuesta.body.error.codigo).toBe('NO_ENCONTRADO');
    }
    expect(await baseDatos.favorito.count()).toBe(0);
  });

  it('PUT sobre un UUID inexistente: NO_ENCONTRADO; con un id que no es UUID: DATOS_INVALIDOS', async () => {
    expect((await marcar(CENTRO)).status).toBe(204); // control

    const inexistente = await marcar(idPrueba(999));
    expect(inexistente.status).toBe(404);
    expect(inexistente.body.error.codigo).toBe('NO_ENCONTRADO');

    esperarInvalido(await marcar('no-es-uuid'));
  });

  it('sin token: AUTENTICACION_REQUERIDA en PUT y DELETE', async () => {
    const put = await request(app).put(`${RUTA}/${CENTRO}/favorito`);
    const borrar = await request(app).delete(`${RUTA}/${CENTRO}/favorito`);

    for (const respuesta of [put, borrar]) {
      expect(respuesta.status).toBe(401);
      expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
    }
  });
});

describe('BUS-05 (D-58): campos nuevos del detalle', () => {
  it('cierraA, precioDesde, latitud, longitud, calificacionPromedio, totalResenas y esFavorita', async () => {
    const { barberia } = await crearBarberia({
      id: idPrueba(760),
      nombre: 'Detalle 2.0',
      latitud: '-2.170000',
      longitud: '-79.920000',
      servicios: [{ nombre: 'Corte', precio: '8.00', duracionMinutos: 30 }],
      conHorario: false,
    });
    await crearHorarioDePrueba({
      barberiaId: barberia.id,
      dias: [MARTES],
      horaApertura: '09:00',
      horaCierre: '20:00',
    });
    await baseDatos.barberia.update({
      where: { id: barberia.id },
      data: { calificacionPromedio: '4.60', totalResenas: 5 },
    });
    await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: barberia.id });

    const respuesta = await detalle(barberia.id);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const datos = respuesta.body.datos;
    expect(datos).toMatchObject({
      cierraA: '20:00',
      precioDesde: '8.00',
      calificacionPromedio: '4.60',
      totalResenas: 5,
      esFavorita: true,
    });
    expect(Number(datos.latitud)).toBeCloseTo(-2.17, 6);
    expect(Number(datos.longitud)).toBeCloseTo(-79.92, 6);
    expect(JSON.stringify(datos)).not.toContain('claveArchivo');
  });

  it('cierraA es el inicio de la pausa antes de ella, la hora de cierre despues, y null si esta cerrada', async () => {
    fijarAhora(local('2026-12-01', '10:00'));
    expect((await detalle(CENTRO)).body.datos.cierraA).toBe('13:00');
    fijarAhora(local('2026-12-01', '14:00'));
    expect((await detalle(CENTRO)).body.datos.cierraA).toBe('19:00');
    fijarAhora(local('2026-12-01', '13:30'));
    expect((await detalle(CENTRO)).body.datos).toMatchObject({ abierta: false, cierraA: null });
    fijarAhora(local('2026-12-01', '19:00'));
    expect((await detalle(CENTRO)).body.datos).toMatchObject({ abierta: false, cierraA: null });
  });

  it('latitud y longitud son null sin pin; precioDesde ignora servicios desactivados', async () => {
    await baseDatos.servicio.update({
      where: { id: IDS_PRUEBA.servicioBarba },
      data: { activo: false },
    });

    const datos = (await detalle(CENTRO)).body.datos;

    expect(datos.latitud).toBeNull();
    expect(datos.longitud).toBeNull();
    expect(datos.precioDesde).toBe('8.00');
  });

  it('esFavorita es por usuario y no se mezcla entre barberias', async () => {
    await crearFavoritoDePrueba({ usuarioId: OTRO_CLIENTE, barberiaId: NORTE });

    expect((await detalle(NORTE, OTRO_CLIENTE)).body.datos.esFavorita).toBe(true);
    expect((await detalle(NORTE, CLIENTE)).body.datos.esFavorita).toBe(false);
    expect((await detalle(CENTRO, OTRO_CLIENTE)).body.datos.esFavorita).toBe(false);
  });
});

describe('D-118: abreEn y orden por abiertas primero en el listado', () => {
  // Hoy es martes 10:00 en Guayaquil; CENTRO y NORTE abren 09:00-19:00 todos los dias.
  const abreEnDe = (respuesta: request.Response, id: string) =>
    (respuesta.body.datos as { id: string; abreEn: string | null }[]).find((fila) => fila.id === id)
      ?.abreEn;

  it('abreEn es null si esta abierta y la apertura de manana si ya cerro', async () => {
    expect(abreEnDe(await listar(), CENTRO)).toBeNull();

    fijarAhora(local('2026-12-01', '20:00'));
    const cerrada = await listar();
    expect(abreEnDe(cerrada, CENTRO)).toBe(local('2026-12-02', '09:00').toISOString());
    expect(abreEnDe(cerrada, NORTE)).toBe(local('2026-12-02', '09:00').toISOString());
  });

  it('en la pausa vuelve en finPausa y antes de abrir es la apertura de hoy', async () => {
    await baseDatos.horarioAtencion.updateMany({
      where: { barberiaId: CENTRO },
      data: { inicioPausa: '13:00', finPausa: '14:00' },
    });

    fijarAhora(local('2026-12-01', '13:30'));
    expect(abreEnDe(await listar(), CENTRO)).toBe(local('2026-12-01', '14:00').toISOString());

    fijarAhora(local('2026-12-01', '06:00'));
    expect(abreEnDe(await listar(), CENTRO)).toBe(local('2026-12-01', '09:00').toISOString());
  });

  it('un bloqueo de toda la barberia empuja la apertura; el de un barbero no', async () => {
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      iniciaEn: local('2026-12-01', '09:00'),
      terminaEn: local('2026-12-01', '12:00'),
    });
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      iniciaEn: local('2026-12-01', '12:00'),
      terminaEn: local('2026-12-01', '15:30'),
    });

    expect(abreEnDe(await listar(), CENTRO)).toBe(local('2026-12-01', '15:30').toISOString());
    expect(abreEnDe(await listar(), NORTE)).toBeNull();
  });

  it('un bloqueo que termina durante la pausa reabre en finPausa', async () => {
    await baseDatos.horarioAtencion.updateMany({
      where: { barberiaId: CENTRO },
      data: { inicioPausa: '13:00', finPausa: '14:00' },
    });
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      iniciaEn: local('2026-12-01', '09:00'),
      terminaEn: local('2026-12-01', '13:30'),
    });

    expect(abreEnDe(await listar(), CENTRO)).toBe(local('2026-12-01', '14:00').toISOString());
  });

  it('un bloqueo que termina despues del cierre lleva al siguiente dia que atiende', async () => {
    await baseDatos.horarioAtencion.deleteMany({
      where: { barberiaId: CENTRO, diaSemana: MIERCOLES },
    });
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      iniciaEn: local('2026-12-01', '09:00'),
      terminaEn: local('2026-12-01', '19:30'),
    });

    // El miercoles no atiende: el siguiente dia que atiende es el jueves.
    expect(abreEnDe(await listar(), CENTRO)).toBe(local('2026-12-03', '09:00').toISOString());
  });

  it('el cambio de dia usa la zona de la barberia y mas de 7 dias es null', async () => {
    await baseDatos.barberia.update({
      where: { id: NORTE },
      data: { zonaHoraria: 'Pacific/Galapagos' },
    });
    fijarAhora(local('2026-12-01', '23:30'));
    const respuesta = await listar();
    // Galapagos es UTC-6: son las 22:30 del martes y abre el miercoles a las 09:00 locales.
    expect(abreEnDe(respuesta, NORTE)).toBe('2026-12-02T15:00:00.000Z');
    expect(abreEnDe(respuesta, CENTRO)).toBe(local('2026-12-02', '09:00').toISOString());

    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      iniciaEn: local('2026-12-01', '00:00'),
      terminaEn: local('2026-12-20', '00:00'),
    });
    expect(abreEnDe(await listar(), CENTRO)).toBeNull();
  });

  it('una barberia pausada tiene abreEn null y va al final, tras las cerradas (favoritas)', async () => {
    await crearBarberia({ id: idPrueba(711), nombre: 'A Pausada' });
    await crearBarberia({ id: idPrueba(712), nombre: 'B Cerrada' });
    await crearBarberia({ id: idPrueba(713), nombre: 'C Abierta' });
    await baseDatos.barberia.update({
      where: { id: idPrueba(711) },
      data: { visibleParaClientes: false },
    });
    await baseDatos.horarioAtencion.deleteMany({
      where: { barberiaId: idPrueba(712), diaSemana: MARTES },
    });
    for (const id of [CENTRO, NORTE, idPrueba(711), idPrueba(712), idPrueba(713)]) {
      await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: id });
    }
    // Centro y Norte quedan abiertas hoy; la 712 no atiende los martes.
    const respuesta = await listar({ favoritas: 'true' });

    expect(nombres(respuesta)).toEqual([
      'Barberia Centro',
      'Barberia Norte',
      'C Abierta',
      'B Cerrada',
      'A Pausada',
    ]);
    expect(abreEnDe(respuesta, idPrueba(711))).toBeNull();
    expect(abreEnDe(respuesta, idPrueba(712))).toBe(local('2026-12-02', '09:00').toISOString());
  });

  it('orden=nombre pone primero las abiertas; cercania y valoracion no cambian', async () => {
    await crearABC();
    // Cierra la A (la mas cercana): sin horario hoy.
    await baseDatos.horarioAtencion.deleteMany({
      where: { barberiaId: idPrueba(701), diaSemana: MARTES },
    });

    const porNombre = await listar();
    const porCercania = await listar({ orden: 'cercania', lat: LAT, lng: LNG });

    expect(nombres(porNombre).indexOf('A Cercana')).toBe(nombres(porNombre).length - 1);
    expect(nombres(porCercania)[0]).toBe('A Cercana');
    expect(abreEnDe(porNombre, idPrueba(701))).toBe(local('2026-12-02', '09:00').toISOString());
  });
});
