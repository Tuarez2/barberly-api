// T8.11 (E4B.E, D-56, SEG-14): foto de perfil privada del usuario (PUT y DELETE /usuarios/yo/foto,
// urlFoto temporal en GET /usuarios/yo y POST /autenticacion/firebase, acceso firmado en /almacen).
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import {
  AlmacenLocal,
  esClavePrivada,
  fijarAlmacenArchivos,
  restaurarAlmacenArchivos,
} from '../../compartido/almacen-archivos';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  fijarVerificadorFirebase,
  restaurarVerificadorFirebase,
} from '../../compartido/verificador-firebase';
import {
  type AlmacenArchivosDePrueba,
  desinstalarAlmacenDePrueba,
  instalarAlmacenDePrueba,
} from '../../pruebas/almacen-archivos';
import { crearUsuarioDePrueba, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import { tokenDePrueba } from '../../pruebas/sesiones';

const AHORA = new Date('2026-12-04T15:00:00.000Z');
const FIRMA_JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const CABECERA_GIF = Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!');

async function crearJpeg(ancho = 64, alto = 64): Promise<Buffer> {
  return sharp({
    create: { width: ancho, height: alto, channels: 3, background: { r: 180, g: 40, b: 40 } },
  })
    .jpeg()
    .toBuffer();
}

async function crearPng(ancho = 64, alto = 64): Promise<Buffer> {
  return sharp({
    create: {
      width: ancho,
      height: alto,
      channels: 4,
      background: { r: 20, g: 120, b: 200, alpha: 0.5 },
    },
  })
    .png()
    .toBuffer();
}

let almacen!: AlmacenArchivosDePrueba;

beforeEach(async () => {
  await limpiarBase();
  fijarAhora(AHORA);
  almacen = instalarAlmacenDePrueba();
  await crearUsuarioDePrueba({
    id: IDS_PRUEBA.cliente,
    nombre: 'Ana Perez',
    correo: 'ana@barberly.test',
    firebaseUid: 'uid-ana',
  });
  await crearUsuarioDePrueba({
    id: IDS_PRUEBA.barbero,
    nombre: 'Luis Ruiz',
    correo: 'luis@barberly.test',
    firebaseUid: 'uid-luis',
  });
});

afterEach(() => {
  restaurarAhora();
  restaurarVerificadorFirebase();
  desinstalarAlmacenDePrueba();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('T8.11 (E4B.E, D-56): foto de perfil privada del usuario', () => {
  it('PUT /usuarios/yo/foto guarda imagen privada bajo usuarios/<id>/, devuelve urlFoto temporal y la expone en GET /usuarios/yo', async () => {
    const token = tokenDePrueba(IDS_PRUEBA.cliente);
    const jpeg = await crearJpeg(1200, 800);

    const subida = await request(app)
      .put('/api/v1/usuarios/yo/foto')
      .set('Authorization', `Bearer ${token}`)
      .attach('imagen', jpeg, { filename: 'avatar.jpg', contentType: 'image/jpeg' });

    expect(subida.status).toBe(200);
    const urlFoto = subida.body.datos.urlFoto as string;
    expect(urlFoto).toContain(`/api/v1/almacen/usuarios/${IDS_PRUEBA.cliente}/foto-`);
    expect(urlFoto).toContain('vence=');
    expect(urlFoto).toContain('firma=');

    const claves = await almacen.listar(`usuarios/${IDS_PRUEBA.cliente}/`);
    expect(claves).toHaveLength(1);
    expect(esClavePrivada(claves[0]!)).toBe(true);
    expect(almacen.urlsTemporales.some((u) => u.clave === claves[0] && u.segundos === 600)).toBe(
      true,
    );

    const perfil = await request(app)
      .get('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${token}`);
    expect(perfil.status).toBe(200);
    expect(perfil.body.datos.urlFoto).toContain(`/api/v1/almacen/${claves[0]}`);
    expect(perfil.body.datos.urlFoto).toContain('firma=');

    // Otro usuario no recibe la foto de Ana.
    const perfilOtro = await request(app)
      .get('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.barbero)}`);
    expect(perfilOtro.status).toBe(200);
    expect(perfilOtro.body.datos.urlFoto).toBeNull();
  });

  it('reemplazar la foto acepta PNG, la convierte a JPEG y borra la clave anterior del almacen', async () => {
    const token = tokenDePrueba(IDS_PRUEBA.cliente);

    const primera = await request(app)
      .put('/api/v1/usuarios/yo/foto')
      .set('Authorization', `Bearer ${token}`)
      .attach('imagen', await crearJpeg(), 'uno.jpg');
    expect(primera.status).toBe(200);
    const [clavePrimera] = await almacen.listar(`usuarios/${IDS_PRUEBA.cliente}/`);

    const segunda = await request(app)
      .put('/api/v1/usuarios/yo/foto')
      .set('Authorization', `Bearer ${token}`)
      .attach('imagen', await crearPng(), 'dos.png');
    expect(segunda.status).toBe(200);

    const claves = await almacen.listar(`usuarios/${IDS_PRUEBA.cliente}/`);
    expect(claves).toHaveLength(1);
    expect(claves[0]).not.toBe(clavePrimera);
    expect(almacen.eliminados).toContain(clavePrimera);
    const guardada = almacen.guardados.at(-1);
    expect(guardada?.contenido.subarray(0, FIRMA_JPEG.length).equals(FIRMA_JPEG)).toBe(true);
  });

  it('POST /autenticacion/firebase tambien incluye urlFoto temporal', async () => {
    const token = tokenDePrueba(IDS_PRUEBA.cliente);
    await request(app)
      .put('/api/v1/usuarios/yo/foto')
      .set('Authorization', `Bearer ${token}`)
      .attach('imagen', await crearJpeg(), 'avatar.jpg');

    fijarVerificadorFirebase({
      verificarIdToken: async () => ({
        uid: 'uid-ana',
        correo: 'ana@barberly.test',
        correoVerificado: true,
        nombre: 'Ana Perez',
      }),
    });

    const canje = await request(app)
      .post('/api/v1/autenticacion/firebase')
      .send({ idToken: 'token-valido' });

    expect(canje.status).toBe(200);
    expect(canje.body.datos.usuario.urlFoto).toContain(
      `/api/v1/almacen/usuarios/${IDS_PRUEBA.cliente}/foto-`,
    );
    expect(canje.body.datos.usuario.urlFoto).toContain('firma=');
  });

  it('DELETE /usuarios/yo/foto borra la foto, deja urlFoto en null y es idempotente sin foto', async () => {
    const token = tokenDePrueba(IDS_PRUEBA.cliente);

    const sinFoto = await request(app)
      .delete('/api/v1/usuarios/yo/foto')
      .set('Authorization', `Bearer ${token}`);
    expect(sinFoto.status).toBe(204);

    await request(app)
      .put('/api/v1/usuarios/yo/foto')
      .set('Authorization', `Bearer ${token}`)
      .attach('imagen', await crearJpeg(), 'avatar.jpg');

    const borrado = await request(app)
      .delete('/api/v1/usuarios/yo/foto')
      .set('Authorization', `Bearer ${token}`);
    expect(borrado.status).toBe(204);
    expect(await almacen.listar(`usuarios/${IDS_PRUEBA.cliente}/`)).toEqual([]);

    const perfil = await request(app)
      .get('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${token}`);
    expect(perfil.body.datos.urlFoto).toBeNull();
  });

  it('rechaza GIF, archivo mayor a 5 MB o falta de autenticacion', async () => {
    const token = tokenDePrueba(IDS_PRUEBA.cliente);

    const sinToken = await request(app)
      .put('/api/v1/usuarios/yo/foto')
      .attach('imagen', await crearJpeg(), 'a.jpg');
    expect(sinToken.status).toBe(401);

    const gif = await request(app)
      .put('/api/v1/usuarios/yo/foto')
      .set('Authorization', `Bearer ${token}`)
      .attach('imagen', CABECERA_GIF, 'animado.gif');
    expect(gif.status).toBe(422);
    expect(gif.body.error.codigo).toBe('DATOS_INVALIDOS');

    const gigante = Buffer.alloc(5 * 1024 * 1024 + 1, 0xff);
    const grande = await request(app)
      .put('/api/v1/usuarios/yo/foto')
      .set('Authorization', `Bearer ${token}`)
      .attach('imagen', gigante, 'grande.jpg');
    expect(grande.status).toBe(422);
    expect(grande.body.error.codigo).toBe('DATOS_INVALIDOS');
  });

  it('en AlmacenLocal la ruta /api/v1/almacen/usuarios/... exige firma vigente y responde private, no-store', async () => {
    const carpeta = await mkdtemp(join(tmpdir(), 'barberly-foto-perfil-'));
    const tipoOriginal = configuracion.ALMACEN_TIPO;
    desinstalarAlmacenDePrueba();
    fijarAlmacenArchivos(new AlmacenLocal(carpeta));
    (configuracion as { ALMACEN_TIPO: string }).ALMACEN_TIPO = 'local';

    try {
      const token = tokenDePrueba(IDS_PRUEBA.cliente);
      const subida = await request(app)
        .put('/api/v1/usuarios/yo/foto')
        .set('Authorization', `Bearer ${token}`)
        .attach('imagen', await crearJpeg(), 'avatar.jpg');

      expect(subida.status).toBe(200);
      const urlFirmada = subida.body.datos.urlFoto as string;
      const rutaSinFirma = urlFirmada.split('?')[0]!;

      const sinFirma = await request(app).get(rutaSinFirma);
      expect(sinFirma.status).toBe(404);

      const conFirma = await request(app).get(urlFirmada);
      expect(conFirma.status).toBe(200);
      expect(conFirma.headers['cache-control']).toBe('private, no-store');
      expect(conFirma.headers['content-type']).toContain('image/jpeg');

      // Al vencer los 10 minutos la firma ya no sirve.
      fijarAhora(new Date(AHORA.getTime() + 601_000));
      const vencida = await request(app).get(urlFirmada);
      expect(vencida.status).toBe(404);
    } finally {
      (configuracion as { ALMACEN_TIPO: string }).ALMACEN_TIPO = tipoOriginal;
      restaurarAlmacenArchivos();
      await rm(carpeta, { recursive: true, force: true });
    }
  });
});
