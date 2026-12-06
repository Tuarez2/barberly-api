// Pruebas de GET /api/v1/almacen/* (§8.7, skill almacen-archivos):
// - Claves publicas (barberias/, barberos/): 200 con Cross-Origin-Resource-Policy: cross-origin y
//   Cache-Control: public, max-age=300.
// - Claves privadas (citas/, usuarios/): con firma vigente -> 200, cross-origin y private, no-store;
//   sin firma, con firma alterada o vencida -> 404 sin encabezado cross-origin.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../app';

import { AlmacenLocal, fijarAlmacenArchivos, restaurarAlmacenArchivos } from './almacen-archivos';
import { configuracion } from './configuracion';
import { fijarAhora, restaurarAhora } from './reloj';

const AHORA = new Date('2026-12-06T12:00:00.000Z');
const CONTENIDO_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

describe('GET /api/v1/almacen/* (AlmacenLocal y CORP)', () => {
  let carpeta = '';
  let almacen!: AlmacenLocal;
  let tipoOriginal = '';

  beforeEach(async () => {
    fijarAhora(AHORA);
    carpeta = await mkdtemp(join(tmpdir(), 'barberly-rutas-almacen-'));
    almacen = new AlmacenLocal(carpeta);
    tipoOriginal = configuracion.ALMACEN_TIPO;
    fijarAlmacenArchivos(almacen);
    (configuracion as { ALMACEN_TIPO: string }).ALMACEN_TIPO = 'local';
  });

  afterEach(async () => {
    (configuracion as { ALMACEN_TIPO: string }).ALMACEN_TIPO = tipoOriginal;
    restaurarAlmacenArchivos();
    restaurarAhora();
    await rm(carpeta, { recursive: true, force: true });
  });

  it.each([
    ['portada de barberia', 'barberias/11111111-1111-4111-8111-111111111111/portada-1.jpg'],
    ['foto de barbero', 'barberos/22222222-2222-4222-8222-222222222222/foto-1.jpg'],
  ])('clave publica (%s): responde 200 con cross-origin y cache publica', async (_caso, clave) => {
    await almacen.guardar(clave, CONTENIDO_JPEG);

    const respuesta = await request(app).get(almacen.urlPublica(clave));

    expect(respuesta.status).toBe(200);
    expect(respuesta.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(respuesta.headers['cache-control']).toBe('public, max-age=300');
    expect(respuesta.headers['content-type']).toContain('image/jpeg');
  });

  it('clave publica inexistente: responde 404 sin encabezado cross-origin', async () => {
    const respuesta = await request(app).get(
      almacen.urlPublica('barberias/11111111-1111-4111-8111-111111111111/no-existe.jpg'),
    );

    expect(respuesta.status).toBe(404);
    expect(respuesta.headers['cross-origin-resource-policy']).not.toBe('cross-origin');
  });

  it.each([
    ['foto de referencia (citas/)', 'citas/33333333-3333-4333-8333-333333333333/referencia-1.jpg'],
    ['foto de perfil (usuarios/)', 'usuarios/44444444-4444-4444-8444-444444444444/foto-1.jpg'],
  ])(
    'clave privada (%s): con firma vigente responde 200 con cross-origin y private, no-store',
    async (_caso, clave) => {
      await almacen.guardar(clave, CONTENIDO_JPEG);
      const urlFirmada = await almacen.urlTemporal(clave, 600);

      const respuesta = await request(app).get(urlFirmada);

      expect(respuesta.status).toBe(200);
      expect(respuesta.headers['cross-origin-resource-policy']).toBe('cross-origin');
      expect(respuesta.headers['cache-control']).toBe('private, no-store');
      expect(respuesta.headers['content-type']).toContain('image/jpeg');
    },
  );

  it.each([
    ['citas/', 'citas/33333333-3333-4333-8333-333333333333/referencia-2.jpg'],
    ['usuarios/', 'usuarios/44444444-4444-4444-8444-444444444444/foto-2.jpg'],
  ])(
    'clave privada (%s): sin firma, alterada o vencida responde 404 sin cross-origin',
    async (_prefijo, clave) => {
      await almacen.guardar(clave, CONTENIDO_JPEG);
      const urlFirmada = await almacen.urlTemporal(clave, 600);
      const rutaBase = urlFirmada.split('?')[0]!;

      const sinFirma = await request(app).get(rutaBase);
      expect(sinFirma.status).toBe(404);
      expect(sinFirma.headers['cross-origin-resource-policy']).not.toBe('cross-origin');

      const ultima = urlFirmada.at(-1) === 'a' ? 'b' : 'a';
      const alterada = await request(app).get(`${urlFirmada.slice(0, -1)}${ultima}`);
      expect(alterada.status).toBe(404);
      expect(alterada.headers['cross-origin-resource-policy']).not.toBe('cross-origin');

      fijarAhora(new Date(AHORA.getTime() + 601_000));
      const vencida = await request(app).get(urlFirmada);
      expect(vencida.status).toBe(404);
      expect(vencida.headers['cross-origin-resource-policy']).not.toBe('cross-origin');
    },
  );
});
