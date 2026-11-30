// Pruebatelo: ni la foto del rostro ni la imagen generada salen de la memoria (T5.7, IA-10, D-36,
// RN-27, RN-IA-B, SEG-13). La respuesta solo trae la imagen generada; los logs, la base
// (UsoPruebatelo, ConsultaEstilo, RegistroAuditoria) y el disco no contienen ninguna de las dos,
// ni sus bytes, base64 o hex; tampoco ante un error. Las carpetas vigiladas incluyen almacen/
// (AlmacenArchivos local).
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  CINCO_MB,
  desinstalarProveedorAsesorDePrueba,
  gifDePrueba,
  imagenGeneradaDePrueba,
  instalarProveedorAsesorDePrueba,
  jpegDePrueba,
  MARCA_GENERADA,
  MARCA_ROSTRO,
  pngDePrueba,
  proveedorAsesorDePrueba as proveedor,
} from '../../pruebas/asesor-estilo';
import {
  banderasDePrueba as banderas,
  desinstalarBanderasDePrueba,
  instalarBanderasDePrueba,
} from '../../pruebas/banderas';
import { escenarioBase, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import {
  archivosConMarcas,
  type Captura,
  capturarRegistro,
  esperarSinHuellas,
  fotografiarDisco,
} from '../../pruebas/rastros';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const CENTRO = IDS_PRUEBA.barberia;
const CORTE = IDS_PRUEBA.servicioCorte;
const CLIENTE = IDS_PRUEBA.cliente;
const AHORA = new Date('2026-12-01T15:00:00.000Z');
const OPCIONES_LENTAS = 30_000;

const FOTO = jpegDePrueba(64 * 1024);
const GENERADA = imagenGeneradaDePrueba(64 * 1024);

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let tiempoOriginal: number;
let numeroPrueba = 0;
let ip = '10.6.0.1';

function probar(imagen: Buffer = FOTO, tipo = 'image/jpeg', nombre = 'rostro.jpg') {
  return request(app)
    .post(`/api/v1/barberias/${CENTRO}/asesor-estilo/pruebatelo`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
    .field('servicioId', CORTE)
    .attach('imagen', imagen, { filename: nombre, contentType: tipo });
}

let captura: Captura;
let discoAntes: Map<string, number>;

async function textoDeLaBase(): Promise<string> {
  return JSON.stringify([
    await baseDatos.usoPruebatelo.findMany(),
    await baseDatos.consultaEstilo.findMany(),
    await baseDatos.registroAuditoria.findMany(),
  ]);
}

// Revisa todo lo observable despues de una prueba. La respuesta puede traer la imagen generada
// (es su resultado), nunca la foto.
async function inspeccionar(respuesta: request.Response, foto: Buffer = FOTO) {
  // El log de peticiones de app.ts siempre escribe algo: si no hay lineas, la captura no sirve.
  expect(captura.lineas.length).toBeGreaterThan(0);
  esperarSinHuellas(JSON.stringify(respuesta.body), 'La respuesta', foto, MARCA_ROSTRO);
  for (const [imagen, marca] of [
    [foto, MARCA_ROSTRO],
    [GENERADA, MARCA_GENERADA],
  ] as const) {
    esperarSinHuellas(JSON.stringify(respuesta.headers), 'Las cabeceras', imagen, marca);
    esperarSinHuellas(captura.lineas.join('\n'), 'Los logs', imagen, marca);
    esperarSinHuellas(await textoDeLaBase(), 'La base', imagen, marca);
  }
  expect(archivosConMarcas(discoAntes, [MARCA_ROSTRO, MARCA_GENERADA])).toEqual([]);
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
  tiempoOriginal = configuracion.IA_TIEMPO_MAXIMO_MS;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.6.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  await escenarioBase();
  await baseDatos.usuario.update({
    where: { id: CLIENTE },
    data: { consentimientoIaEn: new Date('2026-11-01T15:00:00.000Z') },
  });
  instalarProveedorAsesorDePrueba();
  proveedor.responderPruebatelo({ imagen: GENERADA, tipoMime: 'image/png' });
  instalarBanderasDePrueba();
  banderas.encender('pruebatelo');
  fijarAhora(AHORA);
  discoAntes = fotografiarDisco();
  captura = capturarRegistro();
});

afterEach(async () => {
  captura.restaurar();
  restaurarAhora();
  desinstalarProveedorAsesorDePrueba();
  desinstalarBanderasDePrueba();
  configuracion.IA_TIEMPO_MAXIMO_MS = tiempoOriginal;
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('IA-10, RN-27, RN-IA-B, SEG-13: la foto y la imagen generada se procesan en memoria y se descartan', () => {
  it('RN-IA-B: tras una prueba con exito, solo la respuesta trae la imagen generada y UsoPruebatelo no guarda imagen', async () => {
    const respuesta = await probar();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Buffer.from(respuesta.body.datos.imagen, 'base64').equals(GENERADA)).toBe(true);
    // El proveedor si recibio la foto (en memoria).
    expect(proveedor.llamadasPruebatelo[0]?.imagen.equals(FOTO)).toBe(true);
    await inspeccionar(respuesta);
    const filas = await baseDatos.usoPruebatelo.findMany();
    expect(filas).toHaveLength(1);
    expect(Object.keys(filas[0]!).sort()).toEqual([
      'actualizadoEn',
      'barberiaId',
      'creadoEn',
      'id',
      'servicioId',
      'usuarioId',
    ]);
  });

  it(
    'RN-27: con un PNG de 5 MB exactos tampoco queda rastro',
    async () => {
      const foto = pngDePrueba(CINCO_MB);

      const respuesta = await probar(foto, 'image/png', 'rostro.png');

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
      await inspeccionar(respuesta, foto);
    },
    OPCIONES_LENTAS,
  );

  it('RN-27: si generarPruebatelo rechaza con la foto en base64 en el mensaje, ni la respuesta ni los logs la incluyen', async () => {
    proveedor.fallarPruebatelo(
      'rechazo',
      `Gemini rechazo la solicitud: ${FOTO.toString('base64')}`,
    );

    const respuesta = await probar();

    expect(respuesta.status).toBe(503);
    expect(respuesta.body.error.codigo).toBe('IA_NO_DISPONIBLE');
    expect(await baseDatos.usoPruebatelo.count()).toBe(0);
    await inspeccionar(respuesta);
  });

  it('RN-27: si generarPruebatelo lanza en sincronia con la foto como data URI, tampoco queda rastro', async () => {
    proveedor.fallarPruebatelo('excepcion', `data:image/jpeg;base64,${FOTO.toString('base64')}`);

    const respuesta = await probar();

    expect(respuesta.status).toBe(503);
    expect(respuesta.body.error.codigo).toBe('IA_NO_DISPONIBLE');
    await inspeccionar(respuesta);
  });

  it('RN-IA-B: una salida malformada que trae la imagen generada no llega a la respuesta, los logs ni la base', async () => {
    proveedor.responderPruebatelo({ imagen: GENERADA, tipoMime: 'image/gif', extra: 1 });

    const respuesta = await probar();

    expect(respuesta.status).toBe(503);
    expect(respuesta.body.error.codigo).toBe('IA_NO_DISPONIBLE');
    esperarSinHuellas(JSON.stringify(respuesta.body), 'La respuesta', GENERADA, MARCA_GENERADA);
    await inspeccionar(respuesta);
  });

  it(
    'RN-27: si generarPruebatelo no responde a tiempo, no queda rastro',
    async () => {
      configuracion.IA_TIEMPO_MAXIMO_MS = 200;
      proveedor.colgarPruebatelo();

      const respuesta = await probar();

      expect(respuesta.status).toBe(503);
      expect(respuesta.body.error.codigo).toBe('IA_NO_DISPONIBLE');
      await inspeccionar(respuesta);
    },
    OPCIONES_LENTAS,
  );

  it('SEG-13: un GIF rechazado con DATOS_INVALIDOS no deja rastro', async () => {
    const foto = gifDePrueba();

    const respuesta = await probar(foto, 'image/gif', 'rostro.gif');

    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
    expect(proveedor.llamadasPruebatelo).toHaveLength(0);
    await inspeccionar(respuesta, foto);
  });

  it(
    'SEG-13: un archivo de 5 MB + 1 byte rechazado con DATOS_INVALIDOS no deja rastro',
    async () => {
      const foto = pngDePrueba(CINCO_MB + 1);

      const respuesta = await probar(foto, 'image/png', 'rostro.png');

      expect(respuesta.status).toBe(422);
      expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
      await inspeccionar(respuesta, foto);
    },
    OPCIONES_LENTAS,
  );

  it('SEG-13: sin consentimiento (403) la foto tampoco queda en ningun lado', async () => {
    await baseDatos.usuario.update({ where: { id: CLIENTE }, data: { consentimientoIaEn: null } });

    const respuesta = await probar();

    expect(respuesta.status).toBe(403);
    expect(respuesta.body.error.codigo).toBe('CONSENTIMIENTO_IA_REQUERIDO');
    await inspeccionar(respuesta);
  });

  it('SEG-13: con la bandera apagada (404) la foto tampoco queda en ningun lado; encendida, pasa', async () => {
    banderas.apagar('pruebatelo');

    const respuesta = await probar();

    expect(respuesta.status).toBe(404);
    expect(respuesta.body.error.codigo).toBe('NO_ENCONTRADO');
    await inspeccionar(respuesta);

    banderas.encender('pruebatelo');
    expect((await probar()).status).toBe(200);
  });
});
