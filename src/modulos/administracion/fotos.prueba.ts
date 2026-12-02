// Portada de la barberia y foto del barbero (T2.2, ADM-01, PO-06, PO-07, D-07, D-18, D-41).
// Especificacion: docs/especificaciones/administracion.md (Modelo; Contratos PUT/DELETE
// /barberias/:id/portada y foto del barbero; Criterios ADM-01, PO-06/PO-07) y skill almacen-archivos.
// PUT: multipart `imagen` (multer en memoria, 5 MB, JPEG o PNG por contenido; sharp 1024 px, JPEG 80,
// sin metadatos). Portada: rol P, clave `barberias/<id>/portada-<uuid>.jpg`, 200
// `{ datos: { urlPortada } }`. Foto: B (la propia) o P, clave `barberos/<perfilBarberoId>/foto-<uuid>.jpg`,
// 200 `{ datos: { urlFoto } }`. Ambas publicas (urlPublica). Reemplazan: la clave vieja se elimina tras
// el commit. DELETE → 204, tambien sin imagen. Auditan; no recalculan `publicada` (RN-ADM-B).
// RN-27 no aplica: no son fotos del rostro del asesor.
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import {
  type AlmacenArchivosDePrueba,
  desinstalarAlmacenDePrueba,
  dimensionesJpeg,
  instalarAlmacenDePrueba,
  jpegConExifDePrueba,
  MARCA_EXIF,
  metadatosJpeg,
  pngGrandeDePrueba,
  tablaLuminanciaEsperada,
  tablaLuminanciaJpeg,
} from '../../pruebas/almacen-archivos';
import {
  CINCO_MB,
  gifDePrueba,
  jpegDePrueba,
  pdfDePrueba,
  pngDePrueba,
  UN_MB,
} from '../../pruebas/asesor-estilo';
import {
  crearBarberoDePrueba,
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
const PROPIETARIO = IDS_PRUEBA.propietario; // Centro
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra;
const CLIENTE = IDS_PRUEBA.cliente; // sin membresias
// Luis: companero de Carlos en Centro (D-41: el barberoId de un companero → 404).
const USUARIO_LUIS = idPrueba(110);
const LUIS = idPrueba(310);
// Propietario de Centro con membresia INACTIVO y barbero de Centro con membresia INACTIVO (D-18).
const PROPIETARIO_INACTIVO = idPrueba(111);
const USUARIO_PEDRO = idPrueba(112);
const PEDRO = idPrueba(312);

const OPCIONES_LENTAS = 30_000; // archivos de 5 MB
const ESPERA = { timeout: 2_000, interval: 20 };
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CLAVE_PORTADA = (id: string) => new RegExp(`^barberias/${id}/portada-${UUID}\\.jpg$`);
const CLAVE_FOTO = (id: string) => new RegExp(`^barberos/${id}/foto-${UUID}\\.jpg$`);

let almacen: AlmacenArchivosDePrueba;

// ---------------------------------------------------------------------------------------------
// Peticiones

const rutaPortada = (id: string) => `${RUTA}/${id}/portada`;
const rutaFoto = (id: string, barberoId: string) => `${RUTA}/${id}/barberos/${barberoId}/foto`;

function subirA(
  ruta: string,
  usuarioId: string,
  imagen: Buffer = jpegDePrueba(64 * 1024),
  tipo = 'image/jpeg',
  nombre = 'imagen.jpg',
) {
  return request(app)
    .put(ruta)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .attach('imagen', imagen, { filename: nombre, contentType: tipo });
}
const subirPortada = (
  id: string = CENTRO,
  usuarioId: string = PROPIETARIO,
  imagen?: Buffer,
  tipo?: string,
  nombre?: string,
) => subirA(rutaPortada(id), usuarioId, imagen, tipo, nombre);
const subirFoto = (
  barberoId: string = CARLOS,
  usuarioId: string = PROPIETARIO,
  imagen?: Buffer,
  id: string = CENTRO,
  tipo?: string,
  nombre?: string,
) => subirA(rutaFoto(id, barberoId), usuarioId, imagen, tipo, nombre);

// Exige 200 primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function bien(respuesta: request.Response | Promise<request.Response>) {
  const resuelta = await respuesta;
  expect(resuelta.status, JSON.stringify(resuelta.body)).toBe(200);
  return resuelta.body.datos as Record<string, unknown>;
}

const quitarPortada = (id: string = CENTRO, usuarioId: string = PROPIETARIO) =>
  request(app)
    .delete(rutaPortada(id))
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
const quitarFoto = (
  barberoId: string = CARLOS,
  usuarioId: string = PROPIETARIO,
  id: string = CENTRO,
) =>
  request(app)
    .delete(rutaFoto(id, barberoId))
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error?.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}

// ---------------------------------------------------------------------------------------------
// Estado

const portadaDe = async (id: string = CENTRO) =>
  (await baseDatos.barberia.findUniqueOrThrow({ where: { id } })).archivoPortada;
const fotoDe = async (perfilId: string = CARLOS) =>
  (await baseDatos.perfilBarbero.findUniqueOrThrow({ where: { id: perfilId } })).archivoFoto;
const archivosPortada = (id: string = CENTRO) => almacen.listar(`barberias/${id}/`);
const archivosFoto = (perfilId: string = CARLOS) => almacen.listar(`barberos/${perfilId}/`);
const auditorias = () => baseDatos.registroAuditoria.findMany({ orderBy: { creadoEn: 'asc' } });

// Una imagen ya puesta, sin pasar por la API: archivo en el almacen y clave en la fila.
async function conPortada(id: string = CENTRO, sufijo = idPrueba(777)) {
  const clave = `barberias/${id}/portada-${sufijo}.jpg`;
  await almacen.sembrar(clave);
  await baseDatos.barberia.update({ where: { id }, data: { archivoPortada: clave } });
  return clave;
}
async function conFoto(perfilId: string = CARLOS, sufijo = idPrueba(778)) {
  const clave = `barberos/${perfilId}/foto-${sufijo}.jpg`;
  await almacen.sembrar(clave);
  await baseDatos.perfilBarbero.update({ where: { id: perfilId }, data: { archivoFoto: clave } });
  return clave;
}

// Tras un rechazo, la fila no cambio, el almacen tiene solo lo que habia y no se audito.
async function portadaSinCambios(clave: string | null = null, id: string = CENTRO) {
  expect(await portadaDe(id)).toBe(clave);
  await vi.waitFor(async () => {
    expect(await archivosPortada(id)).toEqual(clave === null ? [] : [clave]);
  }, ESPERA);
  expect(await auditorias()).toEqual([]);
}
async function fotoSinCambios(clave: string | null = null, perfilId: string = CARLOS) {
  expect(await fotoDe(perfilId)).toBe(clave);
  await vi.waitFor(async () => {
    expect(await archivosFoto(perfilId)).toEqual(clave === null ? [] : [clave]);
  }, ESPERA);
  expect(await auditorias()).toEqual([]);
}

// Controles para los casos 404, 403 y 422: el autorizado si puede, asi la prueba no pasa mientras la
// ruta no exista. Se corren al final (cambian el almacen y la auditoria).
async function controlPortada() {
  await bien(subirPortada());
}
async function controlFoto() {
  await bien(subirFoto(CARLOS, USUARIO_CARLOS));
}

// ---------------------------------------------------------------------------------------------

beforeEach(async () => {
  await limpiarBase();
  // Centro (propietario; Carlos) y Norte (propietaria otra; Andres), publicadas; mas el cliente.
  await escenarioBase();
  await crearUsuarioDePrueba({ id: USUARIO_LUIS, nombre: 'Luis', correo: 'luis@barberly.test' });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_LUIS,
    barberiaId: CENTRO,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE],
  });
  await crearUsuarioDePrueba({ id: USUARIO_PEDRO, nombre: 'Pedro', correo: 'pedro@barberly.test' });
  const pedro = await crearBarberoDePrueba({
    usuarioId: USUARIO_PEDRO,
    barberiaId: CENTRO,
    perfilId: PEDRO,
    nombreVisible: 'Pedro',
    servicioIds: [CORTE],
  });
  await baseDatos.membresia.update({
    where: { id: pedro.membresia.id },
    data: { estado: 'INACTIVO' },
  });
  await crearUsuarioDePrueba({
    id: PROPIETARIO_INACTIVO,
    nombre: 'Propietario inactivo',
    correo: 'propietario.inactivo@barberly.test',
  });
  await baseDatos.membresia.create({
    data: {
      id: idPrueba(611),
      usuarioId: PROPIETARIO_INACTIVO,
      barberiaId: CENTRO,
      rol: 'PROPIETARIO',
      estado: 'INACTIVO',
    },
  });
  almacen = instalarAlmacenDePrueba();
});

afterEach(() => {
  desinstalarAlmacenDePrueba();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

// =============================================================================================
// Portada

describe('ADM-01: PUT /api/v1/barberias/:id/portada', () => {
  it('ADM-01: un JPEG de 1 MB → 200 { datos: { urlPortada } } con la URL publica de la clave nueva', async () => {
    const respuesta = await subirPortada(CENTRO, PROPIETARIO, jpegDePrueba(UN_MB));

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    expect(Object.keys(respuesta.body.datos)).toEqual(['urlPortada']);

    const clave = await portadaDe();
    expect(clave).toMatch(CLAVE_PORTADA(CENTRO));
    expect(almacen.guardados).toHaveLength(1);
    expect(almacen.guardados[0]).toMatchObject({ clave, tipoMime: 'image/jpeg' });
    expect(await archivosPortada()).toEqual([clave]);
    expect(respuesta.body.datos.urlPortada).toBe(almacen.urlPublica(clave!));
    // Publica: nunca una URL temporal.
    expect(almacen.urlsTemporales).toEqual([]);
  });

  it('ADM-01: GET /barberias/:id muestra la portada nueva', async () => {
    const { urlPortada } = await bien(subirPortada());

    const detalle = await request(app)
      .get(`${RUTA}/${CENTRO}`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    expect(detalle.status).toBe(200);
    expect(detalle.body.datos.urlPortada).toBe(urlPortada);
  });

  it('§8.7: un PNG se guarda como JPEG con clave .jpg', async () => {
    await bien(subirPortada(CENTRO, PROPIETARIO, pngDePrueba(32 * 1024), 'image/png', 'p.png'));

    const [guardado] = almacen.guardados;
    expect(guardado?.clave).toMatch(CLAVE_PORTADA(CENTRO));
    expect(guardado?.tipoMime).toBe('image/jpeg');
    expect(guardado?.contenido.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  });

  it('§8.7: sharp reduce a 1024 px en el lado mayor y conserva la proporcion', async () => {
    await bien(
      subirPortada(CENTRO, PROPIETARIO, pngGrandeDePrueba(2400, 1200), 'image/png', 'h.png'),
    );
    const horizontal = almacen.contenidoDe((await portadaDe())!)!;

    await bien(
      subirPortada(CENTRO, PROPIETARIO, pngGrandeDePrueba(1000, 2000), 'image/png', 'v.png'),
    );
    const vertical = almacen.contenidoDe((await portadaDe())!)!;

    expect(dimensionesJpeg(horizontal)).toEqual({ ancho: 1024, alto: 512 });
    expect(dimensionesJpeg(vertical)).toEqual({ ancho: 512, alto: 1024 });
  });

  it('§8.7: el JPEG guardado tiene calidad 80', async () => {
    await bien(
      subirPortada(CENTRO, PROPIETARIO, pngGrandeDePrueba(1600, 1200), 'image/png', 'p.png'),
    );

    const guardado = almacen.contenidoDe((await portadaDe())!)!;
    expect(tablaLuminanciaJpeg(guardado)).toEqual(tablaLuminanciaEsperada(80));
  });

  it('§8.7: sin metadatos: el EXIF (GPS) de la foto no llega al almacen', async () => {
    const original = jpegConExifDePrueba(16 * 1024);
    expect(metadatosJpeg(original).length).toBeGreaterThan(0);

    await bien(subirPortada(CENTRO, PROPIETARIO, original));

    const guardado = almacen.contenidoDe((await portadaDe())!)!;
    expect(metadatosJpeg(guardado)).toEqual([]);
    expect(guardado.includes(MARCA_EXIF, 0, 'latin1')).toBe(false);
  });

  it(
    '§8.7: un archivo de 5 MB exactos se acepta (limite incluido)',
    async () => {
      await bien(subirPortada(CENTRO, PROPIETARIO, jpegDePrueba(CINCO_MB)));

      expect(await portadaDe()).toMatch(CLAVE_PORTADA(CENTRO));
    },
    OPCIONES_LENTAS,
  );

  it('ADM-01: una segunda portada reemplaza a la primera y el archivo anterior se elimina', async () => {
    await bien(subirPortada());
    const primera = (await portadaDe())!;

    const datos = await bien(
      subirPortada(CENTRO, PROPIETARIO, pngDePrueba(16 * 1024), 'image/png', 'b.png'),
    );

    const segunda = (await portadaDe())!;
    expect(segunda).toMatch(CLAVE_PORTADA(CENTRO));
    expect(segunda).not.toBe(primera);
    await vi.waitFor(async () => {
      expect(await archivosPortada()).toEqual([segunda]);
    }, ESPERA);
    expect(almacen.eliminados).toContain(primera);
    expect(datos.urlPortada).toBe(almacen.urlPublica(segunda));
  });

  it('ADM-01: reemplaza tambien una portada que ya estaba', async () => {
    const anterior = await conPortada();

    await bien(subirPortada());

    const nueva = (await portadaDe())!;
    expect(nueva).not.toBe(anterior);
    await vi.waitFor(async () => {
      expect(await archivosPortada()).toEqual([nueva]);
    }, ESPERA);
  });

  it('§8.7: si la subida al almacen falla, la portada anterior se conserva', async () => {
    const anterior = await conPortada();
    almacen.fallarAlGuardar();

    const respuesta = await subirPortada();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBeGreaterThanOrEqual(500);
    expect(respuesta.body.datos).toBeUndefined();
    await portadaSinCambios(anterior);
    almacen.fallarAlGuardar(false);
    await controlPortada();
  });

  it('D-07, RN-ADM-B: subir la portada no recalcula publicada', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });

    await bien(subirPortada());

    expect((await baseDatos.barberia.findUniqueOrThrow({ where: { id: CENTRO } })).publicada).toBe(
      false,
    );
  });

  it('Reglas aplicables: audita la subida con la barberia, el actor y la entidad', async () => {
    await bien(subirPortada());

    const registros = await auditorias();
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      barberiaId: CENTRO,
      actorId: PROPIETARIO,
      entidadId: CENTRO,
      accion: expect.any(String),
    });
  });

  describe('§8.7: archivo no valido → 422 DATOS_INVALIDOS sin guardar nada', () => {
    it('un GIF', async () => {
      esperarError(
        await subirPortada(CENTRO, PROPIETARIO, gifDePrueba(), 'image/gif', 'a.gif'),
        422,
        'DATOS_INVALIDOS',
      );
      await portadaSinCambios();
      await controlPortada();
    });

    it('un PDF con nombre .jpg y tipo image/jpeg (se verifica el contenido)', async () => {
      esperarError(await subirPortada(CENTRO, PROPIETARIO, pdfDePrueba()), 422, 'DATOS_INVALIDOS');
      await portadaSinCambios();
      await controlPortada();
    });

    it(
      'un archivo de 5 MB + 1 byte; la portada anterior se conserva',
      async () => {
        const anterior = await conPortada();

        esperarError(
          await subirPortada(CENTRO, PROPIETARIO, jpegDePrueba(CINCO_MB + 1)),
          422,
          'DATOS_INVALIDOS',
        );
        await portadaSinCambios(anterior);
        await controlPortada();
      },
      OPCIONES_LENTAS,
    );

    it('un campo de texto extra junto a la imagen', async () => {
      const respuesta = await request(app)
        .put(rutaPortada(CENTRO))
        .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
        .field('nombre', 'otra cosa')
        .attach('imagen', jpegDePrueba(8192), { filename: 'a.jpg', contentType: 'image/jpeg' });

      esperarError(respuesta, 422, 'DATOS_INVALIDOS');
      await portadaSinCambios();
      await controlPortada();
    });

    it('un segundo archivo o un archivo en otro campo', async () => {
      const imagen = jpegDePrueba(8192);
      const dos = await request(app)
        .put(rutaPortada(CENTRO))
        .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
        .attach('imagen', imagen, { filename: 'a.jpg', contentType: 'image/jpeg' })
        .attach('imagen', imagen, { filename: 'b.jpg', contentType: 'image/jpeg' });
      const otroCampo = await request(app)
        .put(rutaPortada(CENTRO))
        .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
        .attach('portada', imagen, { filename: 'a.jpg', contentType: 'image/jpeg' });

      esperarError(dos, 422, 'DATOS_INVALIDOS');
      esperarError(otroCampo, 422, 'DATOS_INVALIDOS');
      await portadaSinCambios();
      await controlPortada();
    });

    it('sin archivo (cuerpo JSON vacio)', async () => {
      const respuesta = await request(app)
        .put(rutaPortada(CENTRO))
        .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
        .send({});

      esperarError(respuesta, 422, 'DATOS_INVALIDOS');
      await portadaSinCambios();
      await controlPortada();
    });
  });

  describe('PO-06, PO-07, D-18: rol P', () => {
    it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
      const respuesta = await request(app)
        .put(rutaPortada(CENTRO))
        .attach('imagen', jpegDePrueba(8192), { filename: 'a.jpg', contentType: 'image/jpeg' });

      esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
      await portadaSinCambios();
    });

    it('§2.4: el barbero de la barberia → 403 ACCESO_DENEGADO', async () => {
      esperarError(await subirPortada(CENTRO, USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
      await portadaSinCambios();
      await controlPortada();
    });

    it('PO-07, D-18: un cliente sin membresia y un propietario INACTIVO → 404 NO_ENCONTRADO', async () => {
      esperarError(await subirPortada(CENTRO, CLIENTE), 404, 'NO_ENCONTRADO');
      esperarError(await subirPortada(CENTRO, PROPIETARIO_INACTIVO), 404, 'NO_ENCONTRADO');
      await portadaSinCambios();
      await controlPortada();
    });

    it('PO-06: otra barberia: la propietaria y el barbero de Norte reciben 404 NO_ENCONTRADO', async () => {
      const anterior = await conPortada();

      esperarError(await subirPortada(CENTRO, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
      esperarError(await subirPortada(CENTRO, USUARIO_ANDRES), 404, 'NO_ENCONTRADO');
      await portadaSinCambios(anterior);
      await controlPortada();
    });

    it('PO-06: el propietario de Centro no cambia la portada de Norte → 404', async () => {
      const deNorte = await conPortada(NORTE);

      esperarError(await subirPortada(NORTE, PROPIETARIO), 404, 'NO_ENCONTRADO');
      await portadaSinCambios(deNorte, NORTE);
      await controlPortada();
      // El reemplazo en Centro no toca los archivos de Norte.
      expect(await archivosPortada(NORTE)).toEqual([deNorte]);
    });

    it('barberia inexistente o id que no es UUID → 404 NO_ENCONTRADO', async () => {
      esperarError(await subirPortada(idPrueba(99_999)), 404, 'NO_ENCONTRADO');
      esperarError(await subirPortada('no-es-uuid'), 404, 'NO_ENCONTRADO');
      expect(almacen.guardados).toEqual([]);
      await controlPortada();
    });
  });
});

describe('ADM-01: DELETE /api/v1/barberias/:id/portada', () => {
  it('con portada: 204 sin cuerpo, la portada queda nula y el archivo se elimina tras el commit', async () => {
    const clave = await conPortada();

    const respuesta = await quitarPortada();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);
    expect(respuesta.text).toBe('');
    expect(await portadaDe()).toBeNull();
    await vi.waitFor(async () => {
      expect(await archivosPortada()).toEqual([]);
    }, ESPERA);
    expect(almacen.eliminados).toContain(clave);
    const detalle = await request(app)
      .get(`${RUTA}/${CENTRO}`)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));
    expect(detalle.body.datos.urlPortada).toBeNull();
  });

  it('sin portada: 204 igual', async () => {
    const respuesta = await quitarPortada();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);
    expect(await portadaDe()).toBeNull();
  });

  it('Reglas aplicables: audita la eliminacion de una portada', async () => {
    await conPortada();

    expect((await quitarPortada()).status).toBe(204);

    expect(await auditorias()).toEqual([
      expect.objectContaining({ barberiaId: CENTRO, actorId: PROPIETARIO, entidadId: CENTRO }),
    ]);
  });

  it('sin token → 401 AUTENTICACION_REQUERIDA; la portada sigue', async () => {
    const clave = await conPortada();

    esperarError(await request(app).delete(rutaPortada(CENTRO)), 401, 'AUTENTICACION_REQUERIDA');
    await portadaSinCambios(clave);
  });

  it('§2.4: el barbero → 403; cliente, propietario INACTIVO y otra barberia → 404; la portada sigue', async () => {
    const clave = await conPortada();

    esperarError(await quitarPortada(CENTRO, USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
    esperarError(await quitarPortada(CENTRO, CLIENTE), 404, 'NO_ENCONTRADO');
    esperarError(await quitarPortada(CENTRO, PROPIETARIO_INACTIVO), 404, 'NO_ENCONTRADO');
    esperarError(await quitarPortada(CENTRO, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
    esperarError(await quitarPortada(CENTRO, USUARIO_ANDRES), 404, 'NO_ENCONTRADO');
    esperarError(await quitarPortada('no-es-uuid'), 404, 'NO_ENCONTRADO');
    await portadaSinCambios(clave);
    // Control: el propietario si puede.
    expect((await quitarPortada()).status).toBe(204);
  });

  it('PO-06: el propietario de Centro no quita la portada de Norte → 404', async () => {
    const deNorte = await conPortada(NORTE);

    esperarError(await quitarPortada(NORTE, PROPIETARIO), 404, 'NO_ENCONTRADO');
    await portadaSinCambios(deNorte, NORTE);
    expect((await quitarPortada()).status).toBe(204);
  });
});

// =============================================================================================
// Foto del barbero

describe('ADM-01: PUT /api/v1/barberias/:id/barberos/:barberoId/foto', () => {
  it('el propietario sube la foto de Carlos → 200 { datos: { urlFoto } } con la URL publica', async () => {
    const respuesta = await subirFoto(CARLOS, PROPIETARIO, jpegDePrueba(UN_MB));

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    expect(Object.keys(respuesta.body.datos)).toEqual(['urlFoto']);
    const clave = await fotoDe();
    expect(clave).toMatch(CLAVE_FOTO(CARLOS));
    expect(almacen.guardados).toHaveLength(1);
    expect(almacen.guardados[0]).toMatchObject({ clave, tipoMime: 'image/jpeg' });
    expect(await archivosFoto()).toEqual([clave]);
    expect(respuesta.body.datos.urlFoto).toBe(almacen.urlPublica(clave!));
    expect(almacen.urlsTemporales).toEqual([]);
  });

  it('el barbero sube su propia foto → 200 y GET /barberias/:id/barberos la muestra', async () => {
    const { urlFoto } = await bien(subirFoto(CARLOS, USUARIO_CARLOS));

    expect(await fotoDe()).toMatch(CLAVE_FOTO(CARLOS));
    const barberos = await request(app)
      .get(`${RUTA}/${CENTRO}/barberos`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(barberos.status).toBe(200);
    const carlos = (barberos.body.datos as { id: string; urlFoto: string | null }[]).find(
      (barbero) => barbero.id === CARLOS,
    );
    expect(carlos?.urlFoto).toBe(urlFoto);
  });

  it('§8.7: PNG grande → JPEG de 1024 px en el lado mayor, calidad 80 y sin metadatos', async () => {
    await bien(
      subirFoto(
        CARLOS,
        USUARIO_CARLOS,
        pngGrandeDePrueba(1200, 2400),
        CENTRO,
        'image/png',
        'f.png',
      ),
    );
    const grande = almacen.contenidoDe((await fotoDe())!)!;
    expect(dimensionesJpeg(grande)).toEqual({ ancho: 512, alto: 1024 });
    expect(tablaLuminanciaJpeg(grande)).toEqual(tablaLuminanciaEsperada(80));

    await bien(subirFoto(CARLOS, USUARIO_CARLOS, jpegConExifDePrueba(16 * 1024)));
    const sinExif = almacen.contenidoDe((await fotoDe())!)!;
    expect(metadatosJpeg(sinExif)).toEqual([]);
    expect(sinExif.includes(MARCA_EXIF, 0, 'latin1')).toBe(false);
  });

  it('una segunda foto reemplaza a la primera y el archivo anterior se elimina', async () => {
    const anterior = await conFoto();

    const datos = await bien(subirFoto(CARLOS, USUARIO_CARLOS));

    const nueva = (await fotoDe())!;
    expect(nueva).toMatch(CLAVE_FOTO(CARLOS));
    expect(nueva).not.toBe(anterior);
    await vi.waitFor(async () => {
      expect(await archivosFoto()).toEqual([nueva]);
    }, ESPERA);
    expect(almacen.eliminados).toContain(anterior);
    expect(datos.urlFoto).toBe(almacen.urlPublica(nueva));
  });

  it('si la subida al almacen falla, la foto anterior se conserva', async () => {
    const anterior = await conFoto();
    almacen.fallarAlGuardar();

    const respuesta = await subirFoto(CARLOS, USUARIO_CARLOS);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBeGreaterThanOrEqual(500);
    await fotoSinCambios(anterior);
    almacen.fallarAlGuardar(false);
    await controlFoto();
  });

  it('D-07, RN-ADM-B: subir la foto no recalcula publicada', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });

    await bien(subirFoto());

    expect((await baseDatos.barberia.findUniqueOrThrow({ where: { id: CENTRO } })).publicada).toBe(
      false,
    );
  });

  it('Reglas aplicables: audita la subida con la barberia, el actor y el perfil', async () => {
    await bien(subirFoto(CARLOS, USUARIO_CARLOS));

    const registros = await auditorias();
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      barberiaId: CENTRO,
      actorId: USUARIO_CARLOS,
      entidadId: CARLOS,
      accion: expect.any(String),
    });
  });

  describe('§8.7: archivo no valido → 422 DATOS_INVALIDOS sin guardar nada', () => {
    it('un GIF y un PDF disfrazado de JPEG', async () => {
      esperarError(
        await subirFoto(CARLOS, USUARIO_CARLOS, gifDePrueba(), CENTRO, 'image/gif', 'a.gif'),
        422,
        'DATOS_INVALIDOS',
      );
      esperarError(await subirFoto(CARLOS, USUARIO_CARLOS, pdfDePrueba()), 422, 'DATOS_INVALIDOS');
      await fotoSinCambios();
      await controlFoto();
    });

    it(
      'un archivo de 5 MB + 1 byte',
      async () => {
        esperarError(
          await subirFoto(CARLOS, USUARIO_CARLOS, jpegDePrueba(CINCO_MB + 1)),
          422,
          'DATOS_INVALIDOS',
        );
        await fotoSinCambios();
        await controlFoto();
      },
      OPCIONES_LENTAS,
    );

    it('un campo extra, un segundo archivo o sin archivo', async () => {
      const imagen = jpegDePrueba(8192);
      const conCampo = await request(app)
        .put(rutaFoto(CENTRO, CARLOS))
        .set(cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS)))
        .field('nombreVisible', 'Otro')
        .attach('imagen', imagen, { filename: 'a.jpg', contentType: 'image/jpeg' });
      const dos = await request(app)
        .put(rutaFoto(CENTRO, CARLOS))
        .set(cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS)))
        .attach('imagen', imagen, { filename: 'a.jpg', contentType: 'image/jpeg' })
        .attach('imagen', imagen, { filename: 'b.jpg', contentType: 'image/jpeg' });
      const sinArchivo = await request(app)
        .put(rutaFoto(CENTRO, CARLOS))
        .set(cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS)))
        .send({});

      esperarError(conCampo, 422, 'DATOS_INVALIDOS');
      esperarError(dos, 422, 'DATOS_INVALIDOS');
      esperarError(sinArchivo, 422, 'DATOS_INVALIDOS');
      await fotoSinCambios();
      await controlFoto();
    });
  });

  describe('PO-06, PO-07, D-18, D-41: B (la propia) o P', () => {
    it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
      const respuesta = await request(app)
        .put(rutaFoto(CENTRO, CARLOS))
        .attach('imagen', jpegDePrueba(8192), { filename: 'a.jpg', contentType: 'image/jpeg' });

      esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
      await fotoSinCambios();
    });

    it('D-41: un companero de la misma barberia → 404 NO_ENCONTRADO; la foto de Carlos sigue', async () => {
      const clave = await conFoto();

      esperarError(await subirFoto(CARLOS, USUARIO_LUIS), 404, 'NO_ENCONTRADO');
      await fotoSinCambios(clave);
      await controlFoto();
    });

    it('PO-07, D-18: un cliente, un barbero INACTIVO (aun con su propio perfil) y un propietario INACTIVO → 404', async () => {
      esperarError(await subirFoto(CARLOS, CLIENTE), 404, 'NO_ENCONTRADO');
      esperarError(await subirFoto(PEDRO, USUARIO_PEDRO), 404, 'NO_ENCONTRADO');
      esperarError(await subirFoto(CARLOS, PROPIETARIO_INACTIVO), 404, 'NO_ENCONTRADO');
      await fotoSinCambios();
      await fotoSinCambios(null, PEDRO);
      await controlFoto();
    });

    it('PO-06: otra barberia: la propietaria y el barbero de Norte → 404 NO_ENCONTRADO', async () => {
      const clave = await conFoto();

      esperarError(await subirFoto(CARLOS, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
      esperarError(await subirFoto(CARLOS, USUARIO_ANDRES), 404, 'NO_ENCONTRADO');
      // Andres con su propio perfil bajo la ruta de Centro.
      esperarError(await subirFoto(ANDRES, USUARIO_ANDRES), 404, 'NO_ENCONTRADO');
      await fotoSinCambios(clave);
      await fotoSinCambios(null, ANDRES);
      await controlFoto();
    });

    it('PO-06: el propietario de Centro no toca el perfil de Norte, ni por Centro ni por Norte → 404', async () => {
      const deAndres = await conFoto(ANDRES);

      esperarError(await subirFoto(ANDRES, PROPIETARIO), 404, 'NO_ENCONTRADO');
      esperarError(await subirFoto(ANDRES, PROPIETARIO, undefined, NORTE), 404, 'NO_ENCONTRADO');
      await fotoSinCambios(deAndres, ANDRES);
      await controlFoto();
    });

    it('barbero inexistente o ids que no son UUID → 404 NO_ENCONTRADO', async () => {
      esperarError(await subirFoto(idPrueba(99_999)), 404, 'NO_ENCONTRADO');
      esperarError(await subirFoto('no-es-uuid'), 404, 'NO_ENCONTRADO');
      esperarError(
        await subirFoto(CARLOS, PROPIETARIO, undefined, 'no-es-uuid'),
        404,
        'NO_ENCONTRADO',
      );
      expect(almacen.guardados).toEqual([]);
      await controlFoto();
    });
  });
});

describe('ADM-01: DELETE /api/v1/barberias/:id/barberos/:barberoId/foto', () => {
  it('el propietario quita la foto de Carlos: 204 sin cuerpo, nula y archivo eliminado tras el commit', async () => {
    const clave = await conFoto();

    const respuesta = await quitarFoto();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);
    expect(respuesta.text).toBe('');
    expect(await fotoDe()).toBeNull();
    await vi.waitFor(async () => {
      expect(await archivosFoto()).toEqual([]);
    }, ESPERA);
    expect(almacen.eliminados).toContain(clave);
  });

  it('el barbero quita su propia foto → 204; sin foto → 204 igual', async () => {
    await conFoto();

    expect((await quitarFoto(CARLOS, USUARIO_CARLOS)).status).toBe(204);
    expect(await fotoDe()).toBeNull();
    expect((await quitarFoto(CARLOS, USUARIO_CARLOS)).status).toBe(204);
  });

  it('Reglas aplicables: audita la eliminacion de una foto', async () => {
    await conFoto();

    expect((await quitarFoto(CARLOS, USUARIO_CARLOS)).status).toBe(204);

    expect(await auditorias()).toEqual([
      expect.objectContaining({ barberiaId: CENTRO, actorId: USUARIO_CARLOS, entidadId: CARLOS }),
    ]);
  });

  it('sin token → 401 AUTENTICACION_REQUERIDA; la foto sigue', async () => {
    const clave = await conFoto();

    esperarError(
      await request(app).delete(rutaFoto(CENTRO, CARLOS)),
      401,
      'AUTENTICACION_REQUERIDA',
    );
    await fotoSinCambios(clave);
  });

  it('D-41, PO-06, D-18: companero, cliente, otra barberia e INACTIVO → 404; la foto sigue', async () => {
    const clave = await conFoto();

    esperarError(await quitarFoto(CARLOS, USUARIO_LUIS), 404, 'NO_ENCONTRADO');
    esperarError(await quitarFoto(CARLOS, CLIENTE), 404, 'NO_ENCONTRADO');
    esperarError(await quitarFoto(CARLOS, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
    esperarError(await quitarFoto(CARLOS, USUARIO_ANDRES), 404, 'NO_ENCONTRADO');
    esperarError(await quitarFoto(CARLOS, PROPIETARIO_INACTIVO), 404, 'NO_ENCONTRADO');
    esperarError(await quitarFoto('no-es-uuid'), 404, 'NO_ENCONTRADO');
    await fotoSinCambios(clave);
    // Control: el duenio de la foto si puede.
    expect((await quitarFoto(CARLOS, USUARIO_CARLOS)).status).toBe(204);
  });

  it('PO-06: el propietario de Centro no quita la foto de Andres (Norte) → 404', async () => {
    const deAndres = await conFoto(ANDRES);

    esperarError(await quitarFoto(ANDRES, PROPIETARIO), 404, 'NO_ENCONTRADO');
    esperarError(await quitarFoto(ANDRES, PROPIETARIO, NORTE), 404, 'NO_ENCONTRADO');
    await fotoSinCambios(deAndres, ANDRES);
    expect((await quitarFoto()).status).toBe(204);
  });
});
