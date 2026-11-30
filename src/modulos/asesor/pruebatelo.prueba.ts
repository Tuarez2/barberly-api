// Pruebatelo, POST /api/v1/barberias/:id/asesor-estilo/pruebatelo, y pruebateloDisponible en
// POST /api/v1/barberias/:id/asesor-estilo (T5.7, IA-10, D-36, D-34, RN-28, SEG-02, SEG-14, D-31).
// Especificacion: docs/especificaciones/asesor.md (Modelo, Contratos, Criterios). Solo con
// ProveedorSimulado, el doble de src/pruebas/asesor-estilo.ts y las banderas en memoria de
// src/pruebas/banderas.ts; nunca Gemini ni PostHog.
// RN-27, RN-IA-B y SEG-13 (foto e imagen generada fuera de logs, base y disco) viven en
// pruebatelo-seguridad.prueba.ts.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  CINCO_MB,
  crearConsultasEstiloDePrueba,
  crearUsosPruebateloDePrueba,
  desinstalarProveedorAsesorDePrueba,
  gifDePrueba,
  imagenGeneradaDePrueba,
  instalarProveedorAsesorDePrueba,
  instalarProveedorSimulado,
  jpegDePrueba,
  MARCA_ROSTRO,
  pdfDePrueba,
  pngDePrueba,
  proveedorAsesorDePrueba as proveedor,
} from '../../pruebas/asesor-estilo';
import {
  banderasDePrueba as banderas,
  desinstalarBanderasDePrueba,
  instalarBanderasDePrueba,
} from '../../pruebas/banderas';
import {
  crearClienteDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CORTE = IDS_PRUEBA.servicioCorte; // Centro, 'Corte clasico'
const BARBA = IDS_PRUEBA.servicioBarba; // Centro
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const OTRA_PROPIETARIA = IDS_PRUEBA.propietarioOtra;
const OTRO_CLIENTE = idPrueba(106);
const INACTIVO = idPrueba(407); // servicio inactivo de Centro
const INEXISTENTE = idPrueba(499);

const BANDERA = 'pruebatelo';

// America/Guayaquil es UTC-5 todo el ano. 2026-11-30 es lunes; 2026-12-01, martes.
const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}-05:00`);
const LUNES = '2026-11-30';
const MARTES = '2026-12-01';
const AHORA = local(MARTES, '10:00:00'); // 15:00 UTC
const MEDIANOCHE_MARTES = '2026-12-01T05:00:00.000Z';
const MEDIANOCHE_MIERCOLES = '2026-12-02T05:00:00.000Z';

const OPCIONES_LENTAS = 30_000; // ms por caso: archivos de 5 MB y esperas del tiempo maximo
const CONSENTIMIENTO_EN = new Date('2026-11-01T15:00:00.000Z');

const GENERADA = imagenGeneradaDePrueba();

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let limiteConsultasOriginal: number;
let limitePruebasOriginal: number;
let tiempoOriginal: number;

// Cada prueba sale de una IP distinta para no llegar al limite global de app.ts.
let numeroPrueba = 0;
let ip = '10.7.0.1';

type Configurable = Record<string, unknown>;
const limitePruebatelo = () =>
  (configuracion as unknown as Configurable).IA_LIMITE_PRUEBATELO_DIARIO;
const fijarLimitePruebatelo = (valor: unknown) => {
  (configuracion as unknown as Configurable).IA_LIMITE_PRUEBATELO_DIARIO = valor;
};

// ---------------------------------------------------------------------------------------------

interface OpcionesPrueba {
  barberiaId?: string;
  usuarioId?: string | null;
  // null: no envia servicioId.
  servicioId?: string | null;
  imagen?: Buffer;
  nombre?: string;
  tipo?: string;
}

function ruta(barberiaId: string = CENTRO) {
  return `/api/v1/barberias/${barberiaId}/asesor-estilo/pruebatelo`;
}

function peticion(opciones: OpcionesPrueba = {}) {
  const usuarioId = opciones.usuarioId === undefined ? CLIENTE : opciones.usuarioId;
  let prueba = request(app).post(ruta(opciones.barberiaId)).set('X-Forwarded-For', ip);
  if (usuarioId) prueba = prueba.set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  if (opciones.servicioId !== null)
    prueba = prueba.field('servicioId', opciones.servicioId ?? CORTE);
  return prueba;
}

function probar(opciones: OpcionesPrueba = {}) {
  return peticion(opciones).attach('imagen', opciones.imagen ?? jpegDePrueba(), {
    filename: opciones.nombre ?? 'rostro.jpg',
    contentType: opciones.tipo ?? 'image/jpeg',
  });
}

// Exige 200 primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function probarConExito(opciones: OpcionesPrueba = {}) {
  const respuesta = await probar(opciones);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos;
}

function consultarAsesor(usuarioId: string = CLIENTE, barberiaId: string = CENTRO) {
  return request(app)
    .post(`/api/v1/barberias/${barberiaId}/asesor-estilo`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .attach('imagen', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' });
}

async function consultarAsesorConExito(usuarioId: string = CLIENTE, barberiaId: string = CENTRO) {
  const respuesta = await consultarAsesor(usuarioId, barberiaId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos;
}

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}

function esperarInvalido(respuesta: request.Response) {
  esperarError(respuesta, 422, 'DATOS_INVALIDOS');
  expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
}

const usos = (usuarioId: string = CLIENTE) =>
  baseDatos.usoPruebatelo.findMany({ where: { usuarioId }, orderBy: { creadoEn: 'asc' } });
const totalUsos = () => baseDatos.usoPruebatelo.count();

async function darConsentimiento(usuarioId: string) {
  await baseDatos.usuario.update({
    where: { id: usuarioId },
    data: { consentimientoIaEn: CONSENTIMIENTO_EN },
  });
}

async function quitarConsentimiento(usuarioId: string = CLIENTE) {
  await baseDatos.usuario.update({ where: { id: usuarioId }, data: { consentimientoIaEn: null } });
}

// Sin llamar al proveedor ni insertar UsoPruebatelo.
async function esperarSinEfectos() {
  expect(proveedor.llamadasPruebatelo).toHaveLength(0);
  expect(await totalUsos()).toBe(0);
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
  limiteConsultasOriginal = configuracion.IA_LIMITE_DIARIO;
  limitePruebasOriginal = limitePruebatelo() as number;
  tiempoOriginal = configuracion.IA_TIEMPO_MAXIMO_MS;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.7.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  await escenarioBase();
  await baseDatos.servicio.create({
    data: {
      id: INACTIVO,
      barberiaId: CENTRO,
      nombre: 'Tinte',
      precio: '12.00',
      duracionMinutos: 60,
      activo: false,
    },
  });
  await crearClienteDePrueba({ id: OTRO_CLIENTE, nombre: 'Otro', correo: 'otro@barberly.test' });
  await darConsentimiento(CLIENTE);
  await darConsentimiento(OTRO_CLIENTE);
  await darConsentimiento(OTRA_PROPIETARIA);
  instalarProveedorAsesorDePrueba();
  proveedor.responderPruebatelo({ imagen: GENERADA, tipoMime: 'image/png' });
  instalarBanderasDePrueba();
  banderas.encender(BANDERA);
  fijarAhora(AHORA);
});

afterEach(async () => {
  restaurarAhora();
  desinstalarProveedorAsesorDePrueba();
  desinstalarBanderasDePrueba();
  configuracion.IA_LIMITE_DIARIO = limiteConsultasOriginal;
  fijarLimitePruebatelo(limitePruebasOriginal);
  configuracion.IA_TIEMPO_MAXIMO_MS = tiempoOriginal;
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

// ---------------------------------------------------------------------------------------------

describe('IA-10 (D-36): POST /api/v1/barberias/:id/asesor-estilo/pruebatelo', () => {
  it('IA-10: con la bandera encendida responde 200 { datos } con imagen en base64, tipoMime, pruebasRestantes 1 y renuevaEn', async () => {
    const respuesta = await probar();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    const { datos } = respuesta.body;
    expect(Object.keys(datos).sort()).toEqual([
      'imagen',
      'pruebasRestantes',
      'renuevaEn',
      'tipoMime',
    ]);
    // Base64 crudo (sin data URI) de la imagen que devolvio el proveedor.
    expect(datos.imagen).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(Buffer.from(datos.imagen, 'base64').equals(GENERADA)).toBe(true);
    expect(datos.tipoMime).toBe('image/png');
    expect(datos.pruebasRestantes).toBe(1);
    expect(datos.renuevaEn).toBe(MEDIANOCHE_MIERCOLES);
  });

  it('IA-10: inserta un UsoPruebatelo con usuario, barberia, servicio y creadoEn del reloj, sin imagen', async () => {
    await probarConExito();

    const filas = await usos();
    expect(filas).toHaveLength(1);
    const [fila] = filas;
    expect(Object.keys(fila!).sort()).toEqual([
      'actualizadoEn',
      'barberiaId',
      'creadoEn',
      'id',
      'servicioId',
      'usuarioId',
    ]);
    expect(fila).toMatchObject({ usuarioId: CLIENTE, barberiaId: CENTRO, servicioId: CORTE });
    expect(fila!.creadoEn.toISOString()).toBe(AHORA.toISOString());
    // Pruebatelo no crea consultas del asesor.
    expect(await baseDatos.consultaEstilo.count()).toBe(0);
  });

  it('IA-10: el proveedor recibe la foto exacta, su tipo y el servicio elegido de esa barberia', async () => {
    const imagen = jpegDePrueba(8192);

    await probarConExito({ imagen, servicioId: BARBA });

    expect(proveedor.llamadasPruebatelo).toHaveLength(1);
    const [llamada] = proveedor.llamadasPruebatelo;
    expect(llamada!.imagen.equals(imagen)).toBe(true);
    expect(llamada!.tipoMime).toBe('image/jpeg');
    expect(llamada!.servicio).toMatchObject({ id: BARBA, nombre: 'Barba' });
    // No analiza: Pruebatelo no pasa por analizar().
    expect(proveedor.llamadas).toHaveLength(0);
  });

  it('SEG-14: el tipo sale del contenido y no de la extension: un PNG llamado .jpg llega como image/png', async () => {
    await probarConExito({ imagen: pngDePrueba(), nombre: 'rostro.jpg', tipo: 'image/jpeg' });

    expect(proveedor.llamadasPruebatelo[0]?.tipoMime).toBe('image/png');
  });

  it('IA-10: con ProveedorSimulado devuelve una imagen fija y determinista, que no es la foto', async () => {
    instalarProveedorSimulado();

    const primera = await probarConExito({ imagen: jpegDePrueba(4096) });
    const segunda = await probarConExito({ imagen: pngDePrueba(4096), tipo: 'image/png' });

    expect(['image/jpeg', 'image/png']).toContain(primera.tipoMime);
    expect(segunda.imagen).toBe(primera.imagen);
    expect(segunda.tipoMime).toBe(primera.tipoMime);
    const bytes = Buffer.from(primera.imagen, 'base64');
    expect(bytes.length).toBeGreaterThan(0);
    const firma = primera.tipoMime === 'image/png' ? '89504e47' : 'ffd8ff';
    expect(bytes.subarray(0, firma.length / 2).toString('hex')).toBe(firma);
    expect(bytes.includes(MARCA_ROSTRO, 0, 'latin1')).toBe(false);
    expect(segunda.pruebasRestantes).toBe(0);
  });

  it('D-31: cualquier usuario autenticado actua como cliente (la propietaria de otra barberia prueba en Centro)', async () => {
    const datos = await probarConExito({ usuarioId: OTRA_PROPIETARIA });

    expect(datos.pruebasRestantes).toBe(1);
    expect(await usos(OTRA_PROPIETARIA)).toEqual([
      expect.objectContaining({ barberiaId: CENTRO, servicioId: CORTE }),
    ]);
  });

  it('SEG-02: en la otra barberia (Norte) funciona con su propio servicio y el uso queda en Norte', async () => {
    await probarConExito({ barberiaId: NORTE, servicioId: CORTE_NORTE });

    expect(proveedor.llamadasPruebatelo[0]?.servicio).toMatchObject({ id: CORTE_NORTE });
    expect(await usos()).toEqual([
      expect.objectContaining({ barberiaId: NORTE, servicioId: CORTE_NORTE }),
    ]);
  });
});

describe('IA-10 (D-36): bandera pruebatelo', () => {
  it('D-36: con la bandera apagada responde 404 NO_ENCONTRADO sin llamar al proveedor ni guardar; encendida, la misma solicitud pasa', async () => {
    banderas.apagar(BANDERA);

    esperarError(await probar(), 404, 'NO_ENCONTRADO');
    await esperarSinEfectos();

    // Control: la ruta existe y responde al encender la bandera.
    banderas.encender(BANDERA);
    await probarConExito();
  });

  it('D-36: con la bandera apagada, el asesor responde pruebateloDisponible false', async () => {
    banderas.apagar(BANDERA);

    const datos = await consultarAsesorConExito();

    expect(datos.pruebateloDisponible).toBe(false);
  });

  it('D-36: con la bandera encendida, el asesor responde pruebateloDisponible true', async () => {
    const datos = await consultarAsesorConExito();

    expect(datos.pruebateloDisponible).toBe(true);
  });

  it('D-36: la bandera se evalua para el usuario autenticado (encendida solo para Cliente)', async () => {
    banderas.reiniciar();
    banderas.encender(BANDERA, [CLIENTE]);

    esperarError(await probar({ usuarioId: OTRO_CLIENTE }), 404, 'NO_ENCONTRADO');
    expect((await consultarAsesorConExito(OTRO_CLIENTE)).pruebateloDisponible).toBe(false);
    expect((await consultarAsesorConExito(CLIENTE)).pruebateloDisponible).toBe(true);
    await probarConExito({ usuarioId: CLIENTE });

    expect(banderas.llamadas).toContainEqual({ nombre: BANDERA, usuarioId: OTRO_CLIENTE });
    expect(banderas.llamadas).toContainEqual({ nombre: BANDERA, usuarioId: CLIENTE });
    expect(await usos(OTRO_CLIENTE)).toHaveLength(0);
  });

  it('Orden: la bandera se revisa antes que el consentimiento (apagada y sin consentimiento: 404)', async () => {
    banderas.apagar(BANDERA);
    await quitarConsentimiento();

    esperarError(await probar(), 404, 'NO_ENCONTRADO');

    // Control: encendida, el mismo usuario sin consentimiento recibe 403.
    banderas.encender(BANDERA);
    esperarError(await probar(), 403, 'CONSENTIMIENTO_IA_REQUERIDO');
  });

  it('Orden: la bandera se revisa antes que el limite y el archivo (apagada, limite lleno y un GIF: 404)', async () => {
    banderas.apagar(BANDERA);
    await crearUsosPruebateloDePrueba(2, {
      usuarioId: CLIENTE,
      barberiaId: CENTRO,
      servicioId: CORTE,
      creadoEn: local(MARTES, '08:00:00'),
    });

    esperarError(
      await probar({ imagen: gifDePrueba(), nombre: 'r.gif', tipo: 'image/gif' }),
      404,
      'NO_ENCONTRADO',
    );

    banderas.encender(BANDERA);
    esperarError(await probar(), 429, 'LIMITE_IA_ALCANZADO');
  });
});

describe('SEG-02: autenticacion, barberia publicada y activa y servicio activo de esa barberia', () => {
  it('SEG-02: sin token responde 401 AUTENTICACION_REQUERIDA sin llamar al proveedor', async () => {
    esperarError(await probar({ usuarioId: null }), 401, 'AUTENTICACION_REQUERIDA');
    await esperarSinEfectos();
  });

  it('Orden: la autenticacion se revisa antes que la bandera (sin token y bandera apagada: 401)', async () => {
    banderas.apagar(BANDERA);

    esperarError(await probar({ usuarioId: null }), 401, 'AUTENTICACION_REQUERIDA');
    await esperarSinEfectos();
    expect(banderas.llamadas).toHaveLength(0);
  });

  it('SEG-02: con un token invalido responde 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await request(app)
      .post(ruta())
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba('no-es-un-jwt'))
      .field('servicioId', CORTE)
      .attach('imagen', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' });

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
    await esperarSinEfectos();
  });

  it.each([
    ['una barberia inexistente', 'inexistente'],
    ['una barberia inactiva', 'inactiva'],
    ['una barberia no publicada', 'no-publicada'],
    ['un :id que no es UUID', 'no-uuid'],
  ] as const)(
    'SEG-02: con %s responde 404 NO_ENCONTRADO sin llamar al proveedor',
    async (_caso, tipo) => {
      let barberiaId: string = NORTE;
      if (tipo === 'inexistente') barberiaId = idPrueba(299);
      if (tipo === 'no-uuid') barberiaId = 'centro';
      if (tipo === 'inactiva') {
        await baseDatos.barberia.update({ where: { id: NORTE }, data: { activo: false } });
      }
      if (tipo === 'no-publicada') {
        await baseDatos.barberia.update({ where: { id: NORTE }, data: { publicada: false } });
      }

      esperarError(await probar({ barberiaId, servicioId: CORTE_NORTE }), 404, 'NO_ENCONTRADO');
      await esperarSinEfectos();

      // Control: la ruta existe y Centro sigue funcionando.
      await probarConExito();
    },
  );

  it.each([
    ['de otra barberia (Norte, en la ruta de Centro)', CENTRO, CORTE_NORTE],
    ['de otra barberia (Centro, en la ruta de Norte)', NORTE, CORTE],
    ['inactivo', CENTRO, INACTIVO],
    ['inexistente', CENTRO, INEXISTENTE],
  ])(
    'SEG-02: con un servicioId %s responde 404 NO_ENCONTRADO sin llamar al proveedor ni descontar',
    async (_caso, barberiaId, servicioId) => {
      esperarError(await probar({ barberiaId, servicioId }), 404, 'NO_ENCONTRADO');
      await esperarSinEfectos();

      // Control: con un servicio propio y activo, la misma barberia responde 200 con 1 restante.
      const propio = barberiaId === NORTE ? CORTE_NORTE : CORTE;
      const datos = await probarConExito({ barberiaId, servicioId: propio });
      expect(datos.pruebasRestantes).toBe(1);
    },
  );

  it('Orden: la barberia y el servicio se revisan antes que el consentimiento (servicio de otra barberia y sin consentimiento: 404)', async () => {
    await quitarConsentimiento();

    esperarError(await probar({ servicioId: CORTE_NORTE }), 404, 'NO_ENCONTRADO');

    esperarError(await probar(), 403, 'CONSENTIMIENTO_IA_REQUERIDO');
  });
});

describe('IA-10, RN-28: consentimiento', () => {
  it('RN-28: sin consentimiento responde 403 CONSENTIMIENTO_IA_REQUERIDO sin llamar al proveedor ni guardar', async () => {
    await quitarConsentimiento();

    esperarError(await probar(), 403, 'CONSENTIMIENTO_IA_REQUERIDO');
    await esperarSinEfectos();

    // Control: tras PUT true, pasa.
    const respuesta = await request(app)
      .put('/api/v1/usuarios/yo/consentimiento-ia')
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .send({ consentimiento: true });
    expect(respuesta.status).toBe(200);
    await probarConExito();
  });

  it('Orden: el consentimiento se revisa antes que el archivo (sin consentimiento y con un GIF: 403)', async () => {
    await quitarConsentimiento();

    const respuesta = await probar({ imagen: gifDePrueba(), nombre: 'r.gif', tipo: 'image/gif' });

    esperarError(respuesta, 403, 'CONSENTIMIENTO_IA_REQUERIDO');
    await esperarSinEfectos();
  });
});

describe('IA-10 (D-36, D-34): limite propio de 2 pruebas al dia', () => {
  const usoDeHoy = (
    cambios: { usuarioId?: string; barberiaId?: string; servicioId?: string; creadoEn?: Date } = {},
  ) => ({
    usuarioId: CLIENTE,
    barberiaId: CENTRO,
    servicioId: CORTE,
    creadoEn: local(MARTES, '08:00:00'),
    ...cambios,
  });

  it('D-36: el valor por defecto de IA_LIMITE_PRUEBATELO_DIARIO es 2', () => {
    expect(limitePruebasOriginal).toBe(2);
  });

  it('D-36: con 2 pruebas hoy, la tercera es 429 LIMITE_IA_ALCANZADO con detalles.renuevaEn y sin llamar al proveedor', async () => {
    await crearUsosPruebateloDePrueba(2, usoDeHoy());

    const respuesta = await probar();

    esperarError(respuesta, 429, 'LIMITE_IA_ALCANZADO');
    expect(respuesta.body.error.detalles).toMatchObject({ renuevaEn: MEDIANOCHE_MIERCOLES });
    expect(proveedor.llamadasPruebatelo).toHaveLength(0);
    expect(await totalUsos()).toBe(2);
  });

  it('D-36: por la API, la primera deja 1, la segunda 0 y la tercera es LIMITE_IA_ALCANZADO', async () => {
    expect((await probarConExito()).pruebasRestantes).toBe(1);
    expect((await probarConExito({ servicioId: BARBA })).pruebasRestantes).toBe(0);

    esperarError(await probar(), 429, 'LIMITE_IA_ALCANZADO');
    expect(proveedor.llamadasPruebatelo).toHaveLength(2);
    expect(await totalUsos()).toBe(2);
  });

  it('D-36: las pruebas no tocan el limite de 5 consultas: tras 2 pruebas, el asesor responde 200 con consultasRestantes 4', async () => {
    await probarConExito();
    await probarConExito();

    const datos = await consultarAsesorConExito();

    expect(datos.consultasRestantes).toBe(4);
    expect(await baseDatos.consultaEstilo.count()).toBe(1);
    esperarError(await probar(), 429, 'LIMITE_IA_ALCANZADO');
  });

  it('D-36: las consultas no tocan el limite de pruebas: con 5 consultas hoy (su limite lleno) la prueba pasa con pruebasRestantes 1', async () => {
    await crearConsultasEstiloDePrueba(5, {
      usuarioId: CLIENTE,
      barberiaId: CENTRO,
      creadoEn: local(MARTES, '08:00:00'),
    });
    esperarError(await consultarAsesor(), 429, 'LIMITE_IA_ALCANZADO');

    const datos = await probarConExito();

    expect(datos.pruebasRestantes).toBe(1);
  });

  it('D-34: el limite suma todas las barberias (1 en Centro y 1 en Norte bloquean en las dos)', async () => {
    await crearUsosPruebateloDePrueba(1, usoDeHoy());
    await crearUsosPruebateloDePrueba(1, usoDeHoy({ barberiaId: NORTE, servicioId: CORTE_NORTE }));

    esperarError(await probar(), 429, 'LIMITE_IA_ALCANZADO');
    esperarError(
      await probar({ barberiaId: NORTE, servicioId: CORTE_NORTE }),
      429,
      'LIMITE_IA_ALCANZADO',
    );
  });

  it('D-36: el limite es por usuario: las 2 pruebas de otro usuario no cuentan', async () => {
    await crearUsosPruebateloDePrueba(2, usoDeHoy({ usuarioId: OTRO_CLIENTE }));

    expect((await probarConExito()).pruebasRestantes).toBe(1);
    esperarError(await probar({ usuarioId: OTRO_CLIENTE }), 429, 'LIMITE_IA_ALCANZADO');
  });

  it('D-36: IA_LIMITE_PRUEBATELO_DIARIO se lee en cada solicitud (con 3 y 2 pruebas hoy, la tercera pasa con 0 restantes)', async () => {
    fijarLimitePruebatelo(3);
    await crearUsosPruebateloDePrueba(2, usoDeHoy());

    expect((await probarConExito()).pruebasRestantes).toBe(0);
    esperarError(await probar(), 429, 'LIMITE_IA_ALCANZADO');
  });

  it('Orden: el limite se revisa antes que el archivo (limite alcanzado y un GIF: 429)', async () => {
    await crearUsosPruebateloDePrueba(2, usoDeHoy());

    const respuesta = await probar({ imagen: gifDePrueba(), nombre: 'r.gif', tipo: 'image/gif' });

    esperarError(respuesta, 429, 'LIMITE_IA_ALCANZADO');
  });

  it('D-34: con 2 pruebas el lunes a las 23:50, a las 23:59 es LIMITE_IA_ALCANZADO con renuevaEn martes 00:00 local (05:00 UTC); a las 00:00 del martes pasa', async () => {
    await crearUsosPruebateloDePrueba(2, usoDeHoy({ creadoEn: local(LUNES, '23:50:00') }));
    fijarAhora(local(LUNES, '23:59:00'));

    const respuesta = await probar();

    esperarError(respuesta, 429, 'LIMITE_IA_ALCANZADO');
    expect(respuesta.body.error.detalles).toMatchObject({ renuevaEn: MEDIANOCHE_MARTES });

    fijarAhora(local(MARTES, '00:00:00'));
    const datos = await probarConExito();
    expect(datos.pruebasRestantes).toBe(1);
    expect(datos.renuevaEn).toBe(MEDIANOCHE_MIERCOLES);
  });

  it('D-34: 2 pruebas el lunes a las 20:00 locales (martes 01:00 UTC) no cuentan el martes a las 00:30 locales', async () => {
    await crearUsosPruebateloDePrueba(2, usoDeHoy({ creadoEn: local(LUNES, '20:00:00') }));
    fijarAhora(local(MARTES, '00:30:00'));

    expect((await probarConExito()).pruebasRestantes).toBe(1);
  });
});

describe('SEG-14: imagen JPEG o PNG hasta 5 MB; una imagen no valida no descuenta', () => {
  const casos: [string, OpcionesPrueba][] = [
    ['un GIF', { imagen: gifDePrueba(), nombre: 'rostro.gif', tipo: 'image/gif' }],
    [
      'un PDF con extension .jpg',
      { imagen: pdfDePrueba(), nombre: 'rostro.jpg', tipo: 'image/jpeg' },
    ],
  ];

  it.each(casos)(
    'SEG-14: con %s responde 422 DATOS_INVALIDOS, sin llamar al proveedor ni descontar',
    async (_caso, opciones) => {
      esperarInvalido(await probar(opciones));
      await esperarSinEfectos();

      expect((await probarConExito()).pruebasRestantes).toBe(1);
    },
  );

  it(
    'SEG-14: con un PNG de 5 MB + 1 byte responde 422 DATOS_INVALIDOS sin descontar',
    async () => {
      const imagen = pngDePrueba(CINCO_MB + 1);

      esperarInvalido(await probar({ imagen, nombre: 'rostro.png', tipo: 'image/png' }));
      await esperarSinEfectos();
    },
    OPCIONES_LENTAS,
  );

  it(
    'SEG-14: un PNG de 5 MB exactos pasa',
    async () => {
      const imagen = pngDePrueba(CINCO_MB);

      await probarConExito({ imagen, nombre: 'rostro.png', tipo: 'image/png' });

      expect(proveedor.llamadasPruebatelo[0]?.imagen.equals(imagen)).toBe(true);
    },
    OPCIONES_LENTAS,
  );

  it('SEG-14: sin archivo responde 422 DATOS_INVALIDOS', async () => {
    esperarInvalido(await peticion());
    await esperarSinEfectos();
  });

  it('SEG-14: con dos archivos responde 422 DATOS_INVALIDOS', async () => {
    const respuesta = await peticion()
      .attach('imagen', jpegDePrueba(), { filename: 'a.jpg', contentType: 'image/jpeg' })
      .attach('imagen', jpegDePrueba(), { filename: 'b.jpg', contentType: 'image/jpeg' });

    esperarInvalido(respuesta);
    await esperarSinEfectos();
  });

  it('SEG-14: con un campo extra responde 422 DATOS_INVALIDOS', async () => {
    const respuesta = await peticion()
      .field('estilo', 'degradado')
      .attach('imagen', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' });

    esperarInvalido(respuesta);
    await esperarSinEfectos();
  });

  it.each([
    ['sin servicioId', null],
    ['con un servicioId que no es UUID', 'corte'],
  ] as const)(
    'IA-10: %s responde 422 DATOS_INVALIDOS sin llamar al proveedor ni descontar',
    async (_caso, servicioId) => {
      esperarInvalido(await probar({ servicioId }));
      await esperarSinEfectos();

      // Control: con un servicioId valido, la misma solicitud pasa con 1 restante.
      expect((await probarConExito()).pruebasRestantes).toBe(1);
    },
  );

  it('SEG-14: el archivo en otro campo que no es imagen responde 422 DATOS_INVALIDOS', async () => {
    const respuesta = await peticion().attach('foto', jpegDePrueba(), {
      filename: 'rostro.jpg',
      contentType: 'image/jpeg',
    });

    esperarInvalido(respuesta);
    await esperarSinEfectos();
  });
});

describe('IA-10: IA_NO_DISPONIBLE no descuenta', () => {
  async function esperarNoDisponible() {
    esperarError(await probar(), 503, 'IA_NO_DISPONIBLE');
    expect(proveedor.llamadasPruebatelo).toHaveLength(1);
    expect(await totalUsos()).toBe(0);
    // No descuenta: la siguiente con exito deja 1 restante.
    proveedor.responderPruebatelo({ imagen: GENERADA, tipoMime: 'image/png' });
    expect((await probarConExito()).pruebasRestantes).toBe(1);
  }

  it.each([
    ['rechaza la promesa', 'rechazo'],
    ['lanza antes de devolver la promesa', 'excepcion'],
  ] as const)(
    'IA-10: si generarPruebatelo %s responde 503 IA_NO_DISPONIBLE, sin UsoPruebatelo y sin descontar',
    async (_caso, fallo) => {
      proveedor.fallarPruebatelo(fallo);
      await esperarNoDisponible();
    },
  );

  it.each([
    ['null', null],
    ['un objeto vacio', {}],
    ['la imagen como texto', { imagen: 'no-es-un-buffer', tipoMime: 'image/png' }],
    ['una imagen vacia', { imagen: Buffer.alloc(0), tipoMime: 'image/png' }],
    ['un tipoMime que no es JPEG ni PNG', { imagen: GENERADA, tipoMime: 'image/gif' }],
  ])(
    'IA-10: si generarPruebatelo devuelve %s responde 503 IA_NO_DISPONIBLE y no descuenta',
    async (_caso, salida) => {
      proveedor.responderPruebatelo(salida);
      await esperarNoDisponible();
    },
  );

  it(
    'IA-10: si generarPruebatelo no responde dentro de IA_TIEMPO_MAXIMO_MS responde 503 IA_NO_DISPONIBLE y no descuenta',
    async () => {
      configuracion.IA_TIEMPO_MAXIMO_MS = 200;
      proveedor.colgarPruebatelo();
      const inicio = Date.now();

      await esperarNoDisponible();

      expect(Date.now() - inicio).toBeLessThan(5_000);
    },
    OPCIONES_LENTAS,
  );

  it(
    'IA-10: una imagen que llega despues del tiempo maximo no se guarda ni descuenta',
    async () => {
      configuracion.IA_TIEMPO_MAXIMO_MS = 200;
      proveedor.pausar();

      esperarError(await probar(), 503, 'IA_NO_DISPONIBLE');
      proveedor.liberar();
      await new Promise((resolver) => setTimeout(resolver, 300));

      expect(await totalUsos()).toBe(0);
    },
    OPCIONES_LENTAS,
  );
});
