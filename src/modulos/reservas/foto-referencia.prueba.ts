// Foto de referencia de la cita (T4.11, RES-14, RN-27, RN-31, SEG-14, D-38, CU-07 A6, HU-IA-03).
// Especificacion: docs/especificaciones/agenda.md (Modelo, Contrato PUT/DELETE
// /citas/:id/foto-referencia y GET /citas/:id; Criterios RES-14, RN-31) y skill almacen-archivos.
// PUT: multipart `imagen` (5 MB, JPEG o PNG por contenido; sharp 1024 px, JPEG 80, sin metadatos),
// solo el cliente duenio, PENDIENTE o CONFIRMADA antes del inicio; reemplaza (un solo archivo en
// citas/<id>/) y, en la carrera con la cancelacion, borra el archivo recien subido.
// DELETE: 204 siempre (tambien sin foto). urlFotoReferencia: urlTemporal de 10 min, nula sin foto o en
// estado final. Al llegar a estado final el archivo se elimina del almacen tras el commit.
// El almacen es el AlmacenMemoria de produccion envuelto por el doble de src/pruebas/almacen-archivos.
// Fuera de esta tarea: el trabajo limpiarArchivos y GET /api/v1/almacen/* (solo ALMACEN_TIPO=local).
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { AlmacenMemoria, almacenArchivos } from '../../compartido/almacen-archivos';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import type { EstadoCita } from '../../generado/prisma/client';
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
  MARCA_ROSTRO,
  pdfDePrueba,
  pngDePrueba,
  UN_MB,
} from '../../pruebas/asesor-estilo';
import {
  crearCitaDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { capturarRegistro } from '../../pruebas/rastros';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/citas';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro
const ANDRES = IDS_PRUEBA.perfilBarberoOtra; // Norte
const CORTE = IDS_PRUEBA.servicioCorte; // Centro, 30 min, 8.00
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const PROPIETARIO = IDS_PRUEBA.propietario; // Centro
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra;
// Otra clienta: no puede tocar la foto de las citas del cliente (SEG-05, PO-06).
const SOFIA = idPrueba(108);

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const GUAYAQUIL = '-05:00';
const MINUTO = 60_000;
function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00${GUAYAQUIL}`);
}
const AHORA = local('2026-12-01', '10:00');
const MANANA = local('2026-12-02', '10:00');
const enMinutos = (minutos: number) => new Date(AHORA.getTime() + minutos * MINUTO);

const DIEZ_MINUTOS_S = 600;
const OPCIONES_LENTAS = 30_000; // archivos de 5 MB
const ESPERA = { timeout: 2_000, interval: 20 };
const CLAVE = (id: string) =>
  new RegExp(
    `^citas/${id}/referencia-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.jpg$`,
  );

let numeroPrueba = 0;
let ip = '10.11.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let almacen: AlmacenArchivosDePrueba;

interface OpcionesCita {
  barberiaId?: string;
  perfilBarberoId?: string;
  servicioId?: string;
  clienteId?: string;
  estado?: EstadoCita;
  anticipoVenceEn?: Date;
}

// Por defecto: cita del cliente en Centro con Carlos, Corte clasico, CONFIRMADA, manana 10:00.
async function cita(iniciaEn: Date = MANANA, opciones: OpcionesCita = {}) {
  const creada = await crearCitaDePrueba({
    barberiaId: opciones.barberiaId ?? CENTRO,
    perfilBarberoId: opciones.perfilBarberoId ?? CARLOS,
    servicioId: opciones.servicioId ?? CORTE,
    clienteId: opciones.clienteId ?? CLIENTE,
    iniciaEn,
    estado: opciones.estado,
    anticipoVenceEn: opciones.anticipoVenceEn,
  });
  return creada.id;
}
const citaNorte = (iniciaEn: Date = MANANA) =>
  cita(iniciaEn, { barberiaId: NORTE, perfilBarberoId: ANDRES, servicioId: CORTE_NORTE });

// Una foto ya puesta, sin pasar por la API: archivo en el almacen y clave en la cita.
async function conFoto(id: string, sufijo = idPrueba(777)) {
  const clave = `citas/${id}/referencia-${sufijo}.jpg`;
  await almacen.sembrar(clave);
  await baseDatos.cita.update({ where: { id }, data: { archivoFotoReferencia: clave } });
  return clave;
}

const leerCita = (id: string) => baseDatos.cita.findUniqueOrThrow({ where: { id } });
const archivosDe = (id: string) => almacen.listar(`citas/${id}/`);

function subir(
  id: string,
  imagen: Buffer = jpegDePrueba(64 * 1024),
  usuarioId: string = CLIENTE,
  tipo = 'image/jpeg',
  nombre = 'referencia.jpg',
) {
  return request(app)
    .put(`${RUTA}/${id}/foto-referencia`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .attach('imagen', imagen, { filename: nombre, contentType: tipo });
}
// Exige 200 primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function subirBien(id: string, imagen?: Buffer, tipo?: string, nombre?: string) {
  const respuesta = await subir(id, imagen, CLIENTE, tipo, nombre);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Record<string, unknown>;
}

function quitar(id: string, usuarioId: string = CLIENTE) {
  return request(app)
    .delete(`${RUTA}/${id}/foto-referencia`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}

function pedirCita(id: string, usuarioId: string = CLIENTE) {
  return request(app)
    .get(`${RUTA}/${id}`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
}
async function detalle(id: string, usuarioId: string = CLIENTE) {
  const respuesta = await pedirCita(id, usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Record<string, unknown>;
}

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error?.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}

// La URL que el almacen entrego para esa clave, pedida a 10 minutos.
function urlEntregada(clave: string): string {
  const pedida = almacen.urlsTemporales.filter((url) => url.clave === clave).at(-1);
  expect(pedida, `no se pidio urlTemporal para ${clave}`).toBeDefined();
  expect(pedida!.segundos).toBe(DIEZ_MINUTOS_S);
  return pedida!.url;
}

// Control para los casos 404 y 403: el cliente sube una foto a otra cita suya, asi la prueba no
// pasa mientras la ruta no exista.
async function control() {
  await subirBien(await cita(local('2026-12-04', '10:00')));
}

// Tras un rechazo, la cita no cambio y no quedo ningun archivo suyo en el almacen.
async function esperarSinCambios(id: string, clave: string | null = null) {
  expect((await leerCita(id)).archivoFotoReferencia).toBe(clave);
  await vi.waitFor(async () => {
    expect(await archivosDe(id)).toEqual(clave === null ? [] : [clave]);
  }, ESPERA);
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.11.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  // Centro (propietario; Carlos) y Norte (propietaria otra; Andres), publicadas; mas el cliente.
  await escenarioBase();
  await crearUsuarioDePrueba({ id: SOFIA, nombre: 'Sofia', correo: 'sofia@barberly.test' });
  almacen = instalarAlmacenDePrueba();
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
  desinstalarAlmacenDePrueba();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('§8.7: AlmacenArchivos en pruebas', () => {
  it('con ALMACEN_TIPO=memoria, almacenArchivos() es un AlmacenMemoria (nunca S3 ni disco)', () => {
    desinstalarAlmacenDePrueba();

    expect(configuracion.ALMACEN_TIPO).toBe('memoria');
    expect(almacenArchivos()).toBeInstanceOf(AlmacenMemoria);
  });
});

describe('RES-14, RN-31: PUT /api/v1/citas/:id/foto-referencia', () => {
  it('RES-14: el cliente sube un JPEG de 1 MB a su CONFIRMADA futura: 200 { datos: <cita> } con urlFotoReferencia temporal de 10 min', async () => {
    const id = await cita();

    const respuesta = await subir(id, jpegDePrueba(UN_MB));

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    const datos = respuesta.body.datos as Record<string, unknown>;
    expect(datos).toMatchObject({ id, estado: 'CONFIRMADA' });
    expect(datos).not.toHaveProperty('archivoFotoReferencia');

    const clave = (await leerCita(id)).archivoFotoReferencia;
    expect(clave).toMatch(CLAVE(id));
    expect(almacen.guardados).toHaveLength(1);
    expect(almacen.guardados[0]).toMatchObject({ clave, tipoMime: 'image/jpeg' });
    expect(await archivosDe(id)).toEqual([clave]);
    expect(datos.urlFotoReferencia).toBe(urlEntregada(clave!));
  });

  it('RES-14: tambien en una PENDIENTE futura (con anticipo vigente)', async () => {
    const id = await cita(MANANA, { estado: 'PENDIENTE', anticipoVenceEn: enMinutos(10) });

    const datos = await subirBien(id);

    expect(datos).toMatchObject({ id, estado: 'PENDIENTE' });
    expect((await leerCita(id)).archivoFotoReferencia).toMatch(CLAVE(id));
  });

  it('§8.7: un PNG se guarda como JPEG con clave .jpg', async () => {
    const id = await cita();

    await subirBien(id, pngDePrueba(32 * 1024), 'image/png', 'referencia.png');

    const [guardado] = almacen.guardados;
    expect(guardado?.clave).toMatch(CLAVE(id));
    expect(guardado?.tipoMime).toBe('image/jpeg');
    expect(guardado?.contenido.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  });

  it('§8.7: sharp reduce a 1024 px en el lado mayor y conserva la proporcion (horizontal y vertical)', async () => {
    const horizontal = await cita();
    const vertical = await cita(local('2026-12-03', '10:00'));

    await subirBien(horizontal, pngGrandeDePrueba(2400, 1200), 'image/png', 'h.png');
    await subirBien(vertical, pngGrandeDePrueba(1000, 2000), 'image/png', 'v.png');

    const claveH = (await leerCita(horizontal)).archivoFotoReferencia!;
    const claveV = (await leerCita(vertical)).archivoFotoReferencia!;
    expect(dimensionesJpeg(almacen.contenidoDe(claveH)!)).toEqual({ ancho: 1024, alto: 512 });
    expect(dimensionesJpeg(almacen.contenidoDe(claveV)!)).toEqual({ ancho: 512, alto: 1024 });
  });

  it('§8.7: el JPEG guardado tiene calidad 80 (tabla de cuantizacion estandar escalada a 80)', async () => {
    const id = await cita();

    await subirBien(id, pngGrandeDePrueba(1600, 1200), 'image/png', 'referencia.png');

    const clave = (await leerCita(id)).archivoFotoReferencia!;
    expect(tablaLuminanciaJpeg(almacen.contenidoDe(clave)!)).toEqual(tablaLuminanciaEsperada(80));
  });

  it('§8.7, SEG-14: sin metadatos: el EXIF (GPS) y los comentarios de la foto no llegan al almacen', async () => {
    const id = await cita();
    const original = jpegConExifDePrueba(16 * 1024);
    expect(metadatosJpeg(original).length).toBeGreaterThan(0); // la entrada si los trae

    await subirBien(id, original);

    const clave = (await leerCita(id)).archivoFotoReferencia!;
    const guardado = almacen.contenidoDe(clave)!;
    expect(metadatosJpeg(guardado)).toEqual([]);
    expect(guardado.includes(MARCA_EXIF, 0, 'latin1')).toBe(false);
    expect(guardado.includes(MARCA_ROSTRO, 0, 'latin1')).toBe(false);
  });

  it(
    'SEG-14: un archivo de 5 MB exactos se acepta (limite incluido)',
    async () => {
      const id = await cita();

      await subirBien(id, jpegDePrueba(CINCO_MB));

      expect((await leerCita(id)).archivoFotoReferencia).toMatch(CLAVE(id));
    },
    OPCIONES_LENTAS,
  );

  it('RN-31: una segunda foto reemplaza a la primera: queda un solo archivo en citas/<id>/ y el anterior se elimina', async () => {
    const id = await cita();
    await subirBien(id);
    const primera = (await leerCita(id)).archivoFotoReferencia!;

    const datos = await subirBien(id, pngDePrueba(16 * 1024), 'image/png', 'otra.png');

    const segunda = (await leerCita(id)).archivoFotoReferencia!;
    expect(segunda).toMatch(CLAVE(id));
    expect(segunda).not.toBe(primera);
    await vi.waitFor(async () => {
      expect(await archivosDe(id)).toEqual([segunda]);
    }, ESPERA);
    expect(almacen.eliminados).toContain(primera);
    expect(datos.urlFotoReferencia).toBe(urlEntregada(segunda));
  });

  it('RN-31: reemplaza tambien una foto anterior que ya estaba en la cita', async () => {
    const id = await cita();
    const anterior = await conFoto(id);

    await subirBien(id);

    const nueva = (await leerCita(id)).archivoFotoReferencia!;
    expect(nueva).not.toBe(anterior);
    await vi.waitFor(async () => {
      expect(await archivosDe(id)).toEqual([nueva]);
    }, ESPERA);
  });

  it('RN-31 (carrera): si la cita se cancela mientras sube la foto, responde TRANSICION_INVALIDA, la foto sigue nula y el archivo recien subido se elimina', async () => {
    const id = await cita();
    almacen.alGuardar(async () => {
      await baseDatos.cita.update({
        where: { id },
        data: {
          estado: 'CANCELADA',
          canceladaPorId: CLIENTE,
          canceladaEn: AHORA,
          archivoFotoReferencia: null,
        },
      });
    });

    const respuesta = await subir(id);

    esperarError(respuesta, 409, 'TRANSICION_INVALIDA');
    const fila = await leerCita(id);
    expect(fila.estado).toBe('CANCELADA');
    expect(fila.archivoFotoReferencia).toBeNull();
    // La subida si llego al almacen y despues se borro.
    expect(almacen.guardados).toHaveLength(1);
    const subida = almacen.guardados[0]!.clave;
    expect(subida).toMatch(CLAVE(id));
    await vi.waitFor(async () => {
      expect(await archivosDe(id)).toEqual([]);
    }, ESPERA);
    expect(almacen.eliminados).toContain(subida);
  });

  it('CU-07 A6: si la subida al almacen falla, la cita sigue valida y sin foto', async () => {
    const id = await cita();
    almacen.fallarAlGuardar();

    const respuesta = await subir(id);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBeGreaterThanOrEqual(500);
    expect(respuesta.body.datos).toBeUndefined();
    const fila = await leerCita(id);
    expect(fila.estado).toBe('CONFIRMADA');
    expect(fila.archivoFotoReferencia).toBeNull();
    expect(await archivosDe(id)).toEqual([]);
    // Control: con el almacen sano la misma subida funciona.
    almacen.fallarAlGuardar(false);
    await subirBien(id);
  });

  it('CU-07 A6: si falla la subida de un reemplazo, la foto anterior se conserva', async () => {
    const id = await cita();
    await subirBien(id);
    const anterior = (await leerCita(id)).archivoFotoReferencia!;
    almacen.fallarAlGuardar();

    const respuesta = await subir(id);

    expect(respuesta.status).toBeGreaterThanOrEqual(500);
    await esperarSinCambios(id, anterior);
  });

  describe('SEG-14: archivo no valido → 422 DATOS_INVALIDOS sin guardar nada', () => {
    it('un GIF', async () => {
      const id = await cita();

      esperarError(
        await subir(id, gifDePrueba(), CLIENTE, 'image/gif', 'a.gif'),
        422,
        'DATOS_INVALIDOS',
      );
      await esperarSinCambios(id);
      await control();
    });

    it('un PDF con nombre .jpg y tipo image/jpeg (se verifica el contenido)', async () => {
      const id = await cita();

      esperarError(await subir(id, pdfDePrueba()), 422, 'DATOS_INVALIDOS');
      await esperarSinCambios(id);
      await control();
    });

    it(
      'un archivo de 5 MB + 1 byte',
      async () => {
        const id = await cita();

        esperarError(await subir(id, jpegDePrueba(CINCO_MB + 1)), 422, 'DATOS_INVALIDOS');
        await esperarSinCambios(id);
        await control();
      },
      OPCIONES_LENTAS,
    );

    it('un campo de texto extra junto a la imagen', async () => {
      const id = await cita();

      const respuesta = await request(app)
        .put(`${RUTA}/${id}/foto-referencia`)
        .set('X-Forwarded-For', ip)
        .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
        .field('nota', 'corte bajo')
        .attach('imagen', jpegDePrueba(8192), { filename: 'a.jpg', contentType: 'image/jpeg' });

      esperarError(respuesta, 422, 'DATOS_INVALIDOS');
      await esperarSinCambios(id);
      await control();
    });

    it('un segundo archivo o un archivo en otro campo', async () => {
      const id = await cita();
      const imagen = jpegDePrueba(8192);

      const dos = await request(app)
        .put(`${RUTA}/${id}/foto-referencia`)
        .set('X-Forwarded-For', ip)
        .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
        .attach('imagen', imagen, { filename: 'a.jpg', contentType: 'image/jpeg' })
        .attach('imagen', imagen, { filename: 'b.jpg', contentType: 'image/jpeg' });
      const otroCampo = await request(app)
        .put(`${RUTA}/${id}/foto-referencia`)
        .set('X-Forwarded-For', ip)
        .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
        .attach('foto', imagen, { filename: 'a.jpg', contentType: 'image/jpeg' });

      esperarError(dos, 422, 'DATOS_INVALIDOS');
      esperarError(otroCampo, 422, 'DATOS_INVALIDOS');
      await esperarSinCambios(id);
      await control();
    });

    it('sin archivo (cuerpo JSON vacio)', async () => {
      const id = await cita();

      const respuesta = await request(app)
        .put(`${RUTA}/${id}/foto-referencia`)
        .set('X-Forwarded-For', ip)
        .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
        .send({});

      esperarError(respuesta, 422, 'DATOS_INVALIDOS');
      await esperarSinCambios(id);
      await control();
    });
  });

  describe('RES-14, RN-16, RN-19: solo PENDIENTE o CONFIRMADA antes del inicio; si no, 409 TRANSICION_INVALIDA', () => {
    it('limite: 1 minuto antes del inicio se permite', async () => {
      const id = await cita(enMinutos(1));

      await subirBien(id);

      expect((await leerCita(id)).archivoFotoReferencia).toMatch(CLAVE(id));
    });

    it('limite: exactamente en el inicio ya no se permite', async () => {
      const id = await cita(AHORA);

      esperarError(await subir(id), 409, 'TRANSICION_INVALIDA');
      await esperarSinCambios(id);
      await control();
    });

    it('una cita CONFIRMADA ya iniciada', async () => {
      const id = await cita(enMinutos(-10));

      esperarError(await subir(id), 409, 'TRANSICION_INVALIDA');
      await esperarSinCambios(id);
      await control();
    });

    for (const estado of ['CANCELADA', 'COMPLETADA', 'AUSENTE'] as const) {
      it(`una cita ${estado} (estado final)`, async () => {
        const id = await cita(estado === 'CANCELADA' ? MANANA : enMinutos(-60), { estado });

        esperarError(await subir(id), 409, 'TRANSICION_INVALIDA');
        await esperarSinCambios(id);
        await control();
      });
    }
  });

  describe('RN-18, PO-06: solo el cliente duenio', () => {
    it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
      const id = await cita();

      const respuesta = await request(app)
        .put(`${RUTA}/${id}/foto-referencia`)
        .set('X-Forwarded-For', ip)
        .attach('imagen', jpegDePrueba(8192), { filename: 'a.jpg', contentType: 'image/jpeg' });

      esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
      await esperarSinCambios(id);
    });

    it('el barbero asignado → 403 ACCESO_DENEGADO', async () => {
      const id = await cita();

      esperarError(await subir(id, undefined, USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
      await esperarSinCambios(id);
      await control();
    });

    it('el propietario de la barberia → 403 ACCESO_DENEGADO', async () => {
      const id = await cita();

      esperarError(await subir(id, undefined, PROPIETARIO), 403, 'ACCESO_DENEGADO');
      await esperarSinCambios(id);
      await control();
    });

    it('otra barberia: la propietaria y el barbero de Norte reciben 404 NO_ENCONTRADO', async () => {
      const id = await cita();

      esperarError(await subir(id, undefined, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
      esperarError(await subir(id, undefined, USUARIO_ANDRES), 404, 'NO_ENCONTRADO');
      await esperarSinCambios(id);
      await control();
    });

    it('otra barberia: el propietario de Centro no ve la cita de Norte → 404', async () => {
      const id = await citaNorte();

      esperarError(await subir(id, undefined, PROPIETARIO), 404, 'NO_ENCONTRADO');
      await esperarSinCambios(id);
      await control();
    });

    it('la cita de otro cliente → 404 NO_ENCONTRADO', async () => {
      const id = await cita();

      esperarError(await subir(id, undefined, SOFIA), 404, 'NO_ENCONTRADO');
      await esperarSinCambios(id);
      await control();
    });

    it('cita inexistente o id que no es UUID → 404 NO_ENCONTRADO', async () => {
      esperarError(await subir(idPrueba(99_999)), 404, 'NO_ENCONTRADO');
      esperarError(await subir('no-es-uuid'), 404, 'NO_ENCONTRADO');
      expect(almacen.guardados).toEqual([]);
      await control();
    });
  });
});

describe('RN-31: DELETE /api/v1/citas/:id/foto-referencia', () => {
  it('con foto: 204 sin cuerpo, la foto queda nula y el archivo se elimina del almacen tras el commit', async () => {
    const id = await cita();
    const clave = await conFoto(id);

    const respuesta = await quitar(id);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);
    expect(respuesta.text).toBe('');
    expect((await leerCita(id)).archivoFotoReferencia).toBeNull();
    await vi.waitFor(async () => {
      expect(await archivosDe(id)).toEqual([]);
    }, ESPERA);
    expect(almacen.eliminados).toContain(clave);
    expect((await detalle(id)).urlFotoReferencia).toBeNull();
  });

  it('sin foto: 204 igual', async () => {
    const id = await cita();

    const respuesta = await quitar(id);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);
    expect((await leerCita(id)).archivoFotoReferencia).toBeNull();
  });

  it('en una cita en estado final sin foto: 204', async () => {
    const id = await cita(MANANA, { estado: 'CANCELADA' });

    expect((await quitar(id)).status).toBe(204);
  });

  it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
    const id = await cita();
    const clave = await conFoto(id);

    const respuesta = await request(app)
      .delete(`${RUTA}/${id}/foto-referencia`)
      .set('X-Forwarded-For', ip);

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
    await esperarSinCambios(id, clave);
  });

  it('el barbero asignado y el propietario → 403 ACCESO_DENEGADO; la foto sigue', async () => {
    const id = await cita();
    const clave = await conFoto(id);

    esperarError(await quitar(id, USUARIO_CARLOS), 403, 'ACCESO_DENEGADO');
    esperarError(await quitar(id, PROPIETARIO), 403, 'ACCESO_DENEGADO');
    await esperarSinCambios(id, clave);
  });

  it('otra barberia u otro cliente → 404 NO_ENCONTRADO; la foto sigue', async () => {
    const id = await cita();
    const clave = await conFoto(id);

    esperarError(await quitar(id, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
    esperarError(await quitar(id, USUARIO_ANDRES), 404, 'NO_ENCONTRADO');
    esperarError(await quitar(id, SOFIA), 404, 'NO_ENCONTRADO');
    esperarError(await quitar('no-es-uuid'), 404, 'NO_ENCONTRADO');
    await esperarSinCambios(id, clave);
    // Control: el duenio si puede.
    expect((await quitar(id)).status).toBe(204);
  });
});

describe('RN-27, D-38: urlFotoReferencia en GET /api/v1/citas/:id', () => {
  it('el cliente duenio recibe la urlTemporal de 10 minutos de su foto', async () => {
    const id = await cita();
    const clave = await conFoto(id);

    const datos = await detalle(id, CLIENTE);

    expect(datos.urlFotoReferencia).toBe(urlEntregada(clave));
    expect(datos).not.toHaveProperty('archivoFotoReferencia');
  });

  it('el barbero asignado y el propietario tambien la reciben', async () => {
    const id = await cita();
    const clave = await conFoto(id);

    const barbero = await detalle(id, USUARIO_CARLOS);
    const propietario = await detalle(id, PROPIETARIO);

    expect(barbero.urlFotoReferencia).toEqual(expect.any(String));
    expect(propietario.urlFotoReferencia).toEqual(expect.any(String));
    expect(almacen.urlsTemporales.map((url) => [url.clave, url.segundos])).toEqual([
      [clave, DIEZ_MINUTOS_S],
      [clave, DIEZ_MINUTOS_S],
    ]);
  });

  it('sin foto: urlFotoReferencia nula y no se pide ninguna URL', async () => {
    const id = await cita();

    const datos = await detalle(id);

    expect(datos).toHaveProperty('urlFotoReferencia', null);
    expect(almacen.urlsTemporales).toEqual([]);
  });

  for (const estado of ['CANCELADA', 'COMPLETADA', 'AUSENTE'] as const) {
    it(`en estado final (${estado}) urlFotoReferencia es nula aunque quede una clave`, async () => {
      const id = await cita(enMinutos(-60), { estado });
      await conFoto(id);

      expect(await detalle(id)).toHaveProperty('urlFotoReferencia', null);
      expect(await detalle(id, USUARIO_CARLOS)).toHaveProperty('urlFotoReferencia', null);
      expect(almacen.urlsTemporales).toEqual([]);
    });
  }

  it('otra barberia: la propietaria de Norte recibe 404 y no se pide ninguna URL', async () => {
    const id = await cita();
    await conFoto(id);

    esperarError(await pedirCita(id, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
    expect(almacen.urlsTemporales).toEqual([]);
    // Control: el duenio si la recibe.
    expect((await detalle(id)).urlFotoReferencia).toEqual(expect.any(String));
  });
});

describe('RN-31, HU-IA-03: al llegar a estado final el archivo se elimina tras el commit', () => {
  async function esperarBorrada(id: string, clave: string) {
    expect((await leerCita(id)).archivoFotoReferencia).toBeNull();
    await vi.waitFor(async () => {
      expect(await archivosDe(id)).toEqual([]);
    }, ESPERA);
    expect(almacen.eliminados).toContain(clave);
  }

  it('el cliente cancela (PATCH cancelar)', async () => {
    const id = await cita();
    const clave = await conFoto(id);

    const respuesta = await request(app)
      .patch(`${RUTA}/${id}/cancelar`)
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .send({});

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    await esperarBorrada(id, clave);
  });

  it('el barbero asignado cancela con motivo', async () => {
    const id = await cita();
    const clave = await conFoto(id);

    const respuesta = await request(app)
      .patch(`${RUTA}/${id}/cancelar`)
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS)))
      .send({ motivo: 'Cierre por emergencia' });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    await esperarBorrada(id, clave);
  });

  it('el barbero marca AUSENTE (PATCH estado)', async () => {
    const id = await cita(enMinutos(-10));
    const clave = await conFoto(id);

    const respuesta = await request(app)
      .patch(`${RUTA}/${id}/estado`)
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS)))
      .send({ estado: 'AUSENTE' });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    await esperarBorrada(id, clave);
  });

  it('el propietario marca COMPLETADA en efectivo (PATCH estado)', async () => {
    const id = await cita(enMinutos(-10));
    const clave = await conFoto(id);

    const respuesta = await request(app)
      .patch(`${RUTA}/${id}/estado`)
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ estado: 'COMPLETADA', metodo: 'EFECTIVO', monto: '8.00' });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    await esperarBorrada(id, clave);
  });

  it('RN-34: una PENDIENTE con anticipo vencido se cancela al reservar su horario y su foto se elimina', async () => {
    // D-31: el barbero necesita su horario propio para aceptar reservas.
    await crearHorarioDePrueba({ barberiaId: CENTRO, perfilBarberoId: CARLOS });
    const id = await cita(MANANA, { estado: 'PENDIENTE', anticipoVenceEn: enMinutos(-1) });
    const clave = await conFoto(id);

    const respuesta = await request(app)
      .post(RUTA)
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(SOFIA)))
      .send({
        barberiaId: CENTRO,
        servicioId: CORTE,
        barberoId: CARLOS,
        iniciaEn: MANANA.toISOString(),
        claveIdempotencia: idPrueba(5_001),
      });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect((await leerCita(id)).estado).toBe('CANCELADA');
    await esperarBorrada(id, clave);
  });

  it('si falla la eliminacion del archivo, la cancelacion responde 200, la foto queda nula y el fallo se registra', async () => {
    const id = await cita();
    await conFoto(id);
    almacen.fallarAlEliminar();
    const captura = capturarRegistro();

    try {
      const respuesta = await request(app)
        .patch(`${RUTA}/${id}/cancelar`)
        .set('X-Forwarded-For', ip)
        .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
        .send({});

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
      const fila = await leerCita(id);
      expect(fila.estado).toBe('CANCELADA');
      expect(fila.archivoFotoReferencia).toBeNull();
      // Un aviso o error en el log (nivel 40 o mas) por el archivo que no se pudo borrar.
      await vi.waitFor(() => {
        const avisos = captura.lineas.filter((linea) => /"level":\s*(4|5|6)0/.test(linea));
        expect(avisos.length).toBeGreaterThan(0);
      }, ESPERA);
    } finally {
      captura.restaurar();
    }
  });
});

describe('§10.7: documentacion de la foto de referencia', () => {
  it('GET /api/v1/documentacion incluye PUT y DELETE /citas/{id}/foto-referencia con token', async () => {
    const { body } = await request(app).get('/api/v1/documentacion');

    const ruta = body.paths['/citas/{id}/foto-referencia'];
    expect(ruta?.put).toBeDefined();
    expect(Object.keys(ruta.put.responses)).toEqual(
      expect.arrayContaining(['200', '401', '403', '404', '409', '422']),
    );
    expect(ruta.put.security).toEqual([{ bearer: [] }]);
    expect(ruta?.delete).toBeDefined();
    expect(Object.keys(ruta.delete.responses)).toEqual(
      expect.arrayContaining(['204', '401', '403', '404']),
    );
    expect(ruta.delete.security).toEqual([{ bearer: [] }]);
  });
});
