// Portafolio por barbero (E4D.F, T10.23, D-74, SEG-04, SEG-13, SEG-14, BUS-07, IA-04).
// Pruebas: permisos, consentimiento exacto "true", compresion sin EXIF/XMP, limite de 30 con
// concurrencia real, visibilidad (no publicada / membresia inactiva / reactivacion), borrado
// fisico del archivo (y resiliencia ante fallo del almacen), auditoria, "Donde hacertelo" y
// orden estable en GET /barberias/:id/barberos con y sin ?estilo=.
import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { MAXIMO_FOTOS_PORTAFOLIO } from '../../compartido/contrato';
import { registro } from '../../compartido/registro';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  type AlmacenArchivosDePrueba,
  desinstalarAlmacenDePrueba,
  dimensionesJpeg,
  instalarAlmacenDePrueba,
  jpegConExifDePrueba,
  MARCA_EXIF,
  metadatosJpeg,
  pngGrandeDePrueba,
} from '../../pruebas/almacen-archivos';
import {
  CINCO_MB,
  gifDePrueba,
  jpegDePrueba,
  pdfDePrueba,
  pngDePrueba,
} from '../../pruebas/asesor-estilo';
import {
  crearBarberoDePrueba,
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
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra;
const CLIENTE = IDS_PRUEBA.cliente;

const USUARIO_LUIS = idPrueba(110);
const LUIS = idPrueba(310);

const UUID_RE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CLAVE_PORTAFOLIO = (perfilId: string) =>
  new RegExp(`^barberos/${perfilId}/portafolio-${UUID_RE}\\.jpg$`);

const AHORA = new Date('2026-12-07T15:00:00.000Z');
const OPCIONES_LENTAS = 30_000;

let almacen: AlmacenArchivosDePrueba;

const rutaPortafolio = (barberiaId: string, perfilId: string) =>
  `${RUTA}/${barberiaId}/barberos/${perfilId}/portafolio`;
const rutaBorrarFoto = (barberiaId: string, fotoId: string) =>
  `${RUTA}/${barberiaId}/portafolio/${fotoId}`;
const rutaBorrarFotos = `${RUTA}/${CENTRO}/portafolio/eliminar`;

async function crearFotoDirecta(datos: {
  id?: string;
  perfilBarberoId?: string;
  barberiaId?: string;
  estilo?: string;
  descripcion?: string | null;
  consentimientoPor?: string;
  creadaEn?: Date;
  guardarEnAlmacen?: boolean;
}) {
  const perfilBarberoId = datos.perfilBarberoId ?? CARLOS;
  const barberiaId = datos.barberiaId ?? CENTRO;
  const creadaEn = datos.creadaEn ?? AHORA;
  const clave = `barberos/${perfilBarberoId}/portafolio-${randomUUID()}.jpg`;
  if (datos.guardarEnAlmacen ?? true) {
    await almacen.guardar(clave, jpegDePrueba(2048), 'image/jpeg');
  }
  return baseDatos.fotoPortafolio.create({
    data: {
      id: datos.id ?? randomUUID(),
      perfilBarberoId,
      barberiaId,
      clave,
      estilo: datos.estilo ?? 'fade',
      descripcion: datos.descripcion ?? null,
      consentimientoPor: datos.consentimientoPor ?? USUARIO_CARLOS,
      consentimientoEn: creadaEn,
      creadaEn,
    },
  });
}

function peticionSubir(
  barberiaId: string,
  perfilId: string,
  usuarioId: string,
  opciones: {
    imagen?: Buffer | null;
    tipo?: string;
    nombre?: string;
    estilo?: string;
    descripcion?: string;
    consentimiento?: string;
    campoExtra?: [string, string];
  } = {},
) {
  const peticion = request(app)
    .post(rutaPortafolio(barberiaId, perfilId))
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));

  if (opciones.estilo !== undefined) peticion.field('estilo', opciones.estilo);
  if (opciones.descripcion !== undefined) peticion.field('descripcion', opciones.descripcion);
  if (opciones.consentimiento !== undefined) {
    peticion.field('consentimiento', opciones.consentimiento);
  }
  if (opciones.campoExtra !== undefined) {
    peticion.field(opciones.campoExtra[0], opciones.campoExtra[1]);
  }
  if (opciones.imagen !== null) {
    const buffer = opciones.imagen ?? jpegDePrueba(16 * 1024);
    peticion.attach('imagen', buffer, {
      filename: opciones.nombre ?? 'trabajo.jpg',
      contentType: opciones.tipo ?? 'image/jpeg',
    });
  }
  return peticion;
}

beforeEach(async () => {
  await limpiarBase();
  fijarAhora(AHORA);
  almacen = instalarAlmacenDePrueba();
  await escenarioBase();
  await crearHorarioDePrueba({ barberiaId: CENTRO });
  await crearHorarioDePrueba({ barberiaId: NORTE });
  await crearUsuarioDePrueba({
    id: USUARIO_LUIS,
    nombre: 'Luis Compañero',
    correo: 'luis.portafolio@barberly.test',
  });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_LUIS,
    barberiaId: CENTRO,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  restaurarAhora();
  desinstalarAlmacenDePrueba();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

// ---------------------------------------------------------------------------------------------
// POST /barberias/:id/barberos/:perfilId/portafolio

describe('D-74: subida de fotos al portafolio (POST)', () => {
  it('barbero dueno sube JPEG con EXIF: 201, clave publica, recomprimida sin EXIF/XMP y auditada', async () => {
    const conExif = await jpegConExifDePrueba();
    expect(conExif.toString('latin1')).toContain(MARCA_EXIF);

    const respuesta = await peticionSubir(CENTRO, CARLOS, USUARIO_CARLOS, {
      imagen: conExif,
      estilo: 'fade',
      descripcion: '  Degradado limpio en laterales  ',
      consentimiento: 'true',
    });

    expect(respuesta.status).toBe(201);
    expect(respuesta.body.datos).toEqual({
      id: expect.any(String),
      perfilBarberoId: CARLOS,
      barberiaId: CENTRO,
      url: expect.any(String),
      estilo: 'fade',
      descripcion: 'Degradado limpio en laterales',
      creadaEn: AHORA.toISOString(),
      consentimiento: {
        confirmadoPorNombre: 'Barbero',
        confirmadoEn: AHORA.toISOString(),
      },
    });

    const fila = await baseDatos.fotoPortafolio.findUniqueOrThrow({
      where: { id: respuesta.body.datos.id },
    });
    expect(fila.clave).toMatch(CLAVE_PORTAFOLIO(CARLOS));
    expect(fila.consentimientoPor).toBe(USUARIO_CARLOS);
    expect(fila.consentimientoEn.toISOString()).toBe(AHORA.toISOString());

    const guardado = almacen.guardados.find((archivo) => archivo.clave === fila.clave);
    expect(guardado?.tipoMime).toBe('image/jpeg');
    expect(guardado?.contenido.toString('latin1')).not.toContain(MARCA_EXIF);
    const meta = await metadatosJpeg(guardado!.contenido);
    expect(meta).toEqual([]);

    const auditoria = await baseDatos.registroAuditoria.findFirst({
      where: {
        barberiaId: CENTRO,
        actorId: USUARIO_CARLOS,
        accion: 'PORTAFOLIO_FOTO_SUBIDA',
        entidadId: fila.id,
      },
    });
    expect(auditoria).not.toBeNull();
  });

  it('PNG grande se redimensiona a <= 1024 px en el lado mayor y se guarda como JPEG', async () => {
    const pngGrande = await pngGrandeDePrueba(1800, 1200);
    const respuesta = await peticionSubir(CENTRO, CARLOS, USUARIO_CARLOS, {
      imagen: pngGrande,
      tipo: 'image/png',
      nombre: 'corte.png',
      estilo: 'undercut',
      descripcion: '   ',
      consentimiento: 'true',
    });

    expect(respuesta.status).toBe(201);
    expect(respuesta.body.datos.descripcion).toBeNull();

    const fila = await baseDatos.fotoPortafolio.findUniqueOrThrow({
      where: { id: respuesta.body.datos.id },
    });
    const contenido = almacen.contenidoDe(fila.clave)!;
    const { ancho, alto } = await dimensionesJpeg(contenido);
    expect(Math.max(ancho, alto)).toBe(1024);
  });

  it.each([
    ['ausente', undefined],
    ['false', 'false'],
    ['True (mayuscula)', 'True'],
    ['1', '1'],
    ['con espacios', ' true '],
    ['vacio', ''],
  ])(
    'consentimiento obligatorio: rechaza con 422 cuando es %s y no guarda archivo',
    async (_caso, valor) => {
      const respuesta = await peticionSubir(CENTRO, CARLOS, USUARIO_CARLOS, {
        estilo: 'fade',
        consentimiento: valor,
      });

      expect(respuesta.status).toBe(422);
      expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
      expect(await almacen.listar('')).toHaveLength(0);
      expect(await baseDatos.fotoPortafolio.count()).toBe(0);
    },
  );

  it(
    'rechaza estilo invalido, descripcion > 120, campo extra, archivo no imagen y archivo > 5 MB con 422',
    async () => {
      const estiloMal = await peticionSubir(CENTRO, CARLOS, USUARIO_CARLOS, {
        estilo: 'inventado',
        consentimiento: 'true',
      });
      expect(estiloMal.status).toBe(422);

      const descLarga = await peticionSubir(CENTRO, CARLOS, USUARIO_CARLOS, {
        estilo: 'fade',
        descripcion: 'a'.repeat(121),
        consentimiento: 'true',
      });
      expect(descLarga.status).toBe(422);

      const campoExtra = await peticionSubir(CENTRO, CARLOS, USUARIO_CARLOS, {
        estilo: 'fade',
        consentimiento: 'true',
        campoExtra: ['extra', '1'],
      });
      expect(campoExtra.status).toBe(422);

      const pdf = await peticionSubir(CENTRO, CARLOS, USUARIO_CARLOS, {
        imagen: pdfDePrueba(),
        estilo: 'fade',
        consentimiento: 'true',
      });
      expect(pdf.status).toBe(422);

      const gif = await peticionSubir(CENTRO, CARLOS, USUARIO_CARLOS, {
        imagen: gifDePrueba(),
        estilo: 'fade',
        consentimiento: 'true',
      });
      expect(gif.status).toBe(422);

      const grande = await peticionSubir(CENTRO, CARLOS, USUARIO_CARLOS, {
        imagen: jpegDePrueba(CINCO_MB + 1024),
        estilo: 'fade',
        consentimiento: 'true',
      });
      expect(grande.status).toBe(422);

      expect(await almacen.listar('')).toHaveLength(0);
    },
    OPCIONES_LENTAS,
  );

  it('permisos: solo el barbero dueno o propietario en su propio perfil activo sube (ajeno/sin perfil/cliente/otra barberia 404, sin sesion 401)', async () => {
    const sinSesion = await request(app)
      .post(rutaPortafolio(CENTRO, CARLOS))
      .field('estilo', 'fade')
      .field('consentimiento', 'true')
      .attach('imagen', pngDePrueba(), { filename: 'f.png', contentType: 'image/png' });
    expect(sinSesion.status).toBe(401);

    const propietario = await peticionSubir(CENTRO, CARLOS, PROPIETARIO, {
      estilo: 'fade',
      consentimiento: 'true',
    });
    expect(propietario.status).toBe(404);
    expect(propietario.body.error.codigo).toBe('NO_ENCONTRADO');

    const companero = await peticionSubir(CENTRO, CARLOS, USUARIO_LUIS, {
      estilo: 'fade',
      consentimiento: 'true',
    });
    expect(companero.status).toBe(404);

    const otraBarberia = await peticionSubir(CENTRO, CARLOS, USUARIO_ANDRES, {
      estilo: 'fade',
      consentimiento: 'true',
    });
    expect(otraBarberia.status).toBe(404);

    const cliente = await peticionSubir(CENTRO, CARLOS, CLIENTE, {
      estilo: 'fade',
      consentimiento: 'true',
    });
    expect(cliente.status).toBe(404);

    expect(await almacen.listar('')).toHaveLength(0);
  });

  it('limite de 30 con concurrencia real: con 29 fotos y 4 subidas simultaneas, solo 1 pasa y no quedan archivos huerfanos', async () => {
    for (let i = 0; i < MAXIMO_FOTOS_PORTAFOLIO - 1; i += 1) {
      await crearFotoDirecta({
        creadaEn: new Date(AHORA.getTime() - (i + 1) * 1000),
      });
    }
    expect(await baseDatos.fotoPortafolio.count({ where: { perfilBarberoId: CARLOS } })).toBe(29);
    expect(await almacen.listar('')).toHaveLength(29);

    const imagen = await jpegConExifDePrueba();
    const respuestas = await Promise.all([
      peticionSubir(CENTRO, CARLOS, USUARIO_CARLOS, {
        imagen,
        estilo: 'fade',
        consentimiento: 'true',
      }),
      peticionSubir(CENTRO, CARLOS, USUARIO_CARLOS, {
        imagen,
        estilo: 'fade',
        consentimiento: 'true',
      }),
      peticionSubir(CENTRO, CARLOS, USUARIO_CARLOS, {
        imagen,
        estilo: 'fade',
        consentimiento: 'true',
      }),
      peticionSubir(CENTRO, CARLOS, USUARIO_CARLOS, {
        imagen,
        estilo: 'fade',
        consentimiento: 'true',
      }),
    ]);

    const creadas = respuestas.filter((r) => r.status === 201);
    const rechazadas = respuestas.filter((r) => r.status === 409);

    expect(creadas).toHaveLength(1);
    expect(rechazadas).toHaveLength(3);
    for (const r of rechazadas) {
      expect(r.body.error.codigo).toBe('LIMITE_PORTAFOLIO');
    }
    expect(await baseDatos.fotoPortafolio.count({ where: { perfilBarberoId: CARLOS } })).toBe(30);
    expect(await almacen.listar('')).toHaveLength(30);
  });
});

// ---------------------------------------------------------------------------------------------
// GET /barberias/:id/barberos/:perfilId/portafolio

describe('D-74: listado paginado, filtro por estilo y visibilidad (GET)', () => {
  it('pagina por cursor mas recientes primero, filtra por estilo y oculta consentimiento a clientes', async () => {
    const f1 = await crearFotoDirecta({
      estilo: 'fade',
      descripcion: 'Primera',
      creadaEn: new Date('2026-12-07T10:00:00.000Z'),
    });
    const f2 = await crearFotoDirecta({
      estilo: 'taper',
      descripcion: 'Segunda',
      creadaEn: new Date('2026-12-07T11:00:00.000Z'),
    });
    const f3 = await crearFotoDirecta({
      estilo: 'fade',
      descripcion: 'Tercera',
      creadaEn: new Date('2026-12-07T12:00:00.000Z'),
    });

    const p1 = await request(app)
      .get(`${rutaPortafolio(CENTRO, CARLOS)}?limite=2`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    expect(p1.status).toBe(200);
    expect(p1.body.meta.total).toBe(3);
    expect(p1.body.meta.siguienteCursor).toEqual(expect.any(String));
    expect(p1.body.datos.map((f: { id: string }) => f.id)).toEqual([f3.id, f2.id]);
    expect(p1.body.datos[0].consentimiento).toBeUndefined();

    const p2 = await request(app)
      .get(
        `${rutaPortafolio(CENTRO, CARLOS)}?limite=2&cursor=${encodeURIComponent(p1.body.meta.siguienteCursor)}`,
      )
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    expect(p2.status).toBe(200);
    expect(p2.body.datos.map((f: { id: string }) => f.id)).toEqual([f1.id]);
    expect(p2.body.meta.siguienteCursor).toBeNull();

    const soloFade = await request(app)
      .get(`${rutaPortafolio(CENTRO, CARLOS)}?estilo=fade`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    expect(soloFade.status).toBe(200);
    expect(soloFade.body.meta.total).toBe(2);
    expect(soloFade.body.datos.map((f: { id: string }) => f.id)).toEqual([f3.id, f1.id]);

    const cursorMal = await request(app)
      .get(`${rutaPortafolio(CENTRO, CARLOS)}?cursor=invalido`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(cursorMal.status).toBe(422);
  });

  it('D-131: meta.estilosConFotos trae solo los estilos con fotos, en el orden de la lista y sin el filtro', async () => {
    const leer = (consulta = '') =>
      request(app)
        .get(`${rutaPortafolio(CENTRO, CARLOS)}${consulta}`)
        .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    expect((await leer()).body.meta.estilosConFotos).toEqual([]);

    await crearFotoDirecta({ estilo: 'taper' });
    await crearFotoDirecta({ estilo: 'fade' });
    await crearFotoDirecta({ estilo: 'fade' });

    const filtrado = await leer('?estilo=taper&limite=1');

    expect(filtrado.body.meta.total).toBe(1);
    expect(filtrado.body.meta.estilosConFotos).toEqual(['fade', 'taper']);
  });

  it('D-131: meta.estilosConFotos no incluye fotos de otro barbero ni de otra barberia', async () => {
    await crearFotoDirecta({ estilo: 'fade' });
    await crearFotoDirecta({ estilo: 'mullet', perfilBarberoId: LUIS });
    await crearFotoDirecta({
      estilo: 'taper',
      perfilBarberoId: ANDRES,
      barberiaId: NORTE,
    });

    const respuesta = await request(app)
      .get(rutaPortafolio(CENTRO, CARLOS))
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.meta.estilosConFotos).toEqual(['fade']);
  });

  it('visibilidad: barberia no publicada oculta al cliente (404), visible para dueno y propietario con consentimiento', async () => {
    const foto = await crearFotoDirecta({ estilo: 'fade' });
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });

    const resCliente = await request(app)
      .get(rutaPortafolio(CENTRO, CARLOS))
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(resCliente.status).toBe(404);

    const resDueno = await request(app)
      .get(rutaPortafolio(CENTRO, CARLOS))
      .set(cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS)));
    expect(resDueno.status).toBe(200);
    expect(resDueno.body.datos).toHaveLength(1);
    expect(resDueno.body.datos[0].id).toBe(foto.id);
    expect(resDueno.body.datos[0].consentimiento).toEqual({
      confirmadoPorNombre: 'Barbero',
      confirmadoEn: AHORA.toISOString(),
    });

    const resProp = await request(app)
      .get(rutaPortafolio(CENTRO, CARLOS))
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));
    expect(resProp.status).toBe(200);
    expect(resProp.body.datos[0].consentimiento).toEqual({
      confirmadoPorNombre: 'Barbero',
      confirmadoEn: AHORA.toISOString(),
    });
  });

  it('membresia inactiva oculta las fotos al cliente pero las conserva y vuelven a verse al reactivarla', async () => {
    const foto = await crearFotoDirecta({ estilo: 'fade' });
    await baseDatos.membresia.updateMany({
      where: { usuarioId: USUARIO_CARLOS, barberiaId: CENTRO },
      data: { estado: 'INACTIVO' },
    });

    const resClienteInactivo = await request(app)
      .get(rutaPortafolio(CENTRO, CARLOS))
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(resClienteInactivo.status).toBe(404);

    // Propietario sigue viendolas para moderar y las filas/archivos siguen intactos.
    const resProp = await request(app)
      .get(rutaPortafolio(CENTRO, CARLOS))
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));
    expect(resProp.status).toBe(200);
    expect(resProp.body.datos).toHaveLength(1);
    expect(await almacen.listar('')).toContain(foto.clave);

    // Al reactivar la membresia vuelven a verse al publico.
    await baseDatos.membresia.updateMany({
      where: { usuarioId: USUARIO_CARLOS, barberiaId: CENTRO },
      data: { estado: 'ACTIVO' },
    });

    const resClienteReactivado = await request(app)
      .get(rutaPortafolio(CENTRO, CARLOS))
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(resClienteReactivado.status).toBe(200);
    expect(resClienteReactivado.body.datos.map((f: { id: string }) => f.id)).toEqual([foto.id]);
  });
});

// ---------------------------------------------------------------------------------------------
describe('D-99: miniaturas del catálogo con la visibilidad de la galería', () => {
  async function miniatura(usuarioId = CLIENTE) {
    const respuesta = await request(app)
      .get(`${RUTA}/${CENTRO}/servicios`)
      .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
      .expect(200);
    return respuesta.body.datos.find((servicio: { id: string }) => servicio.id === CORTE)
      .urlMiniatura;
  }

  beforeEach(async () => {
    await baseDatos.servicio.update({
      where: { id: CORTE },
      data: { etiquetasEstilo: ['fade', 'taper'] },
    });
  });

  it('selecciona por fecha y desempata por id entre todas las etiquetas de esa barbería', async () => {
    await crearFotoDirecta({ id: idPrueba(401), estilo: 'fade' });
    const esperada = await crearFotoDirecta({ id: idPrueba(403), estilo: 'taper' });
    const posterior = new Date(AHORA.getTime() + 1000);
    await crearFotoDirecta({ estilo: 'mullet', creadaEn: posterior });
    await crearFotoDirecta({
      estilo: 'fade',
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      consentimientoPor: USUARIO_ANDRES,
      creadaEn: posterior,
    });

    expect(await miniatura()).toBe(almacen.urlPublica(esperada.clave));
  });

  it('omite la foto retirada por el propietario y las del barbero inactivo', async () => {
    const moderada = await crearFotoDirecta({ estilo: 'taper' });
    const anterior = await crearFotoDirecta({
      estilo: 'fade',
      creadaEn: new Date(AHORA.getTime() - 1000),
    });
    expect(await miniatura()).toBe(almacen.urlPublica(moderada.clave));
    await request(app)
      .delete(rutaBorrarFoto(CENTRO, moderada.id))
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .expect(204);
    expect(await miniatura()).toBe(almacen.urlPublica(anterior.clave));

    await baseDatos.membresia.updateMany({
      where: { usuarioId: USUARIO_CARLOS, barberiaId: CENTRO },
      data: { estado: 'INACTIVO' },
    });
    expect(await miniatura()).toBeUndefined();
    expect(await miniatura(PROPIETARIO)).toBeUndefined();
  });

  it('D-106: reclasificar y borrar un lote actualiza las miniaturas públicas', async () => {
    const anterior = await crearFotoDirecta({
      estilo: 'fade',
      creadaEn: new Date(AHORA.getTime() - 1000),
    });
    const reciente = await crearFotoDirecta({ estilo: 'taper' });
    const cabecera = cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS));
    expect(await miniatura()).toBe(almacen.urlPublica(reciente.clave));

    await request(app)
      .patch(rutaBorrarFoto(CENTRO, reciente.id))
      .set(cabecera)
      .send({ estilo: 'mullet' })
      .expect(200);
    expect(await miniatura()).toBe(almacen.urlPublica(anterior.clave));

    await request(app)
      .post(rutaBorrarFotos)
      .set(cabecera)
      .send({ ids: [anterior.id, reciente.id] })
      .expect(204);
    expect(await miniatura()).toBeUndefined();
  });
});

// DELETE /barberias/:id/portafolio/:fotoId

describe('D-74: borrado de fotos (DELETE), auditoria y resiliencia del almacen', () => {
  it('barbero dueno y propietario pueden borrar; elimina archivo del almacen y audita', async () => {
    const fotoPropia = await crearFotoDirecta({ estilo: 'fade' });
    const fotoModerada = await crearFotoDirecta({ estilo: 'taper' });

    const resBarbero = await request(app)
      .delete(rutaBorrarFoto(CENTRO, fotoPropia.id))
      .set(cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS)));
    expect(resBarbero.status).toBe(204);
    expect(await almacen.listar('')).not.toContain(fotoPropia.clave);
    expect(await baseDatos.fotoPortafolio.findUnique({ where: { id: fotoPropia.id } })).toBeNull();

    const resProp = await request(app)
      .delete(rutaBorrarFoto(CENTRO, fotoModerada.id))
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));
    expect(resProp.status).toBe(204);
    expect(await almacen.listar('')).not.toContain(fotoModerada.clave);
    expect(
      await baseDatos.fotoPortafolio.findUnique({ where: { id: fotoModerada.id } }),
    ).toBeNull();

    const auditorias = await baseDatos.registroAuditoria.findMany({
      where: { barberiaId: CENTRO, accion: 'PORTAFOLIO_FOTO_ELIMINADA' },
    });
    expect(auditorias).toHaveLength(2);
  });

  it('verifica foto.barberiaId === :id (otra barberia -> 404) y rechaza companero/cliente (404)', async () => {
    const fotoNorte = await crearFotoDirecta({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      consentimientoPor: USUARIO_ANDRES,
      estilo: 'fade',
    });
    const fotoCentro = await crearFotoDirecta({ estilo: 'fade' });

    // Propietario de Centro usando :id=CENTRO sobre foto de Norte -> 404.
    const propOtra = await request(app)
      .delete(rutaBorrarFoto(CENTRO, fotoNorte.id))
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));
    expect(propOtra.status).toBe(404);

    // Propietaria de Norte usando :id=NORTE sobre foto de Centro -> 404.
    const propNorteSobreCentro = await request(app)
      .delete(rutaBorrarFoto(NORTE, fotoCentro.id))
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIA_NORTE)));
    expect(propNorteSobreCentro.status).toBe(404);

    // Companero en misma barberia intentando borrar foto de Carlos -> 404.
    const companero = await request(app)
      .delete(rutaBorrarFoto(CENTRO, fotoCentro.id))
      .set(cabeceraDePrueba(tokenDePrueba(USUARIO_LUIS)));
    expect(companero.status).toBe(404);

    // Cliente sin membresia -> 404.
    const cliente = await request(app)
      .delete(rutaBorrarFoto(CENTRO, fotoCentro.id))
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(cliente.status).toBe(404);

    expect(await baseDatos.fotoPortafolio.count()).toBe(2);
    const claves = await almacen.listar('');
    expect(claves).toContain(fotoNorte.clave);
    expect(claves).toContain(fotoCentro.clave);
  });

  it('si falla el borrado en AlmacenArchivos tras el commit, registra aviso con la clave y responde 204', async () => {
    const foto = await crearFotoDirecta({ estilo: 'fade' });
    vi.spyOn(almacen, 'eliminar').mockRejectedValueOnce(new Error('S3 temporalmente caido'));
    const warnSpy = vi.spyOn(registro, 'warn');

    const respuesta = await request(app)
      .delete(rutaBorrarFoto(CENTRO, foto.id))
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)));

    expect(respuesta.status).toBe(204);
    expect(await baseDatos.fotoPortafolio.findUnique({ where: { id: foto.id } })).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.objectContaining({ modulo: 'portafolio', clave: foto.clave }),
      expect.any(String),
    );
  });
});

describe('D-106: edición de una foto (PATCH)', () => {
  it('edita campos parciales, quita la descripción y conserva la imagen y el consentimiento', async () => {
    const foto = await crearFotoDirecta({ descripcion: 'Original' });
    const ruta = rutaBorrarFoto(CENTRO, foto.id);
    const cabecera = cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS));
    const respuesta = await request(app).patch(ruta).set(cabecera).send({ estilo: 'taper' });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos).toMatchObject({
      id: foto.id,
      url: almacen.urlPublica(foto.clave),
      creadaEn: foto.creadaEn.toISOString(),
      estilo: 'taper',
      descripcion: 'Original',
      consentimiento: { confirmadoEn: foto.consentimientoEn.toISOString() },
    });

    const larga = 'a'.repeat(120);
    await request(app).patch(ruta).set(cabecera).send({ descripcion: larga }).expect(200);
    const borrada = await request(app).patch(ruta).set(cabecera).send({ descripcion: null });
    expect(borrada.status).toBe(200);
    expect(borrada.body.datos).toMatchObject({ estilo: 'taper', descripcion: null });
    expect(borrada.body.datos.consentimiento).toEqual(respuesta.body.datos.consentimiento);
    expect(await baseDatos.fotoPortafolio.findUnique({ where: { id: foto.id } })).toEqual({
      ...foto,
      estilo: 'taper',
      descripcion: null,
    });
    expect(await almacen.listar('')).toEqual([foto.clave]);
    expect(
      await baseDatos.registroAuditoria.findMany({
        where: { entidadId: foto.id, accion: 'PORTAFOLIO_FOTO_EDITADA' },
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          antes: { estilo: 'fade', descripcion: 'Original' },
          despues: { estilo: 'taper', descripcion: 'Original' },
        }),
        expect.objectContaining({
          antes: { estilo: 'taper', descripcion: larga },
          despues: { estilo: 'taper', descripcion: null },
        }),
      ]),
    );
  });

  it('rechaza un cuerpo vacío, campos extra, estilo inválido, control y descripción larga', async () => {
    const foto = await crearFotoDirecta({});
    const cabecera = cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS));
    for (const cuerpo of [
      {},
      { estilo: null },
      { estilo: 'inexistente' },
      { descripcion: 'a'.repeat(121) },
      { descripcion: 'una\notra' },
      { descripcion: null, consentimiento: true },
    ]) {
      const respuesta = await request(app)
        .patch(rutaBorrarFoto(CENTRO, foto.id))
        .set(cabecera)
        .send(cuerpo)
        .expect(422);
      expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
    }
    expect(await baseDatos.fotoPortafolio.findUnique({ where: { id: foto.id } })).toEqual(foto);
  });

  it('rechaza falta de sesión, propietario, fotos ajenas y barbero inactivo', async () => {
    const propia = await crearFotoDirecta({});
    const ajena = await crearFotoDirecta({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      consentimientoPor: USUARIO_ANDRES,
    });
    await request(app)
      .patch(rutaBorrarFoto(CENTRO, propia.id))
      .send({ estilo: 'taper' })
      .expect(401);

    for (const [usuario, fotoId, estado] of [
      [PROPIETARIO, propia.id, 404],
      [USUARIO_LUIS, propia.id, 404],
      [USUARIO_CARLOS, ajena.id, 404],
      [USUARIO_CARLOS, randomUUID(), 404],
    ] as const) {
      await request(app)
        .patch(rutaBorrarFoto(CENTRO, fotoId))
        .set(cabeceraDePrueba(tokenDePrueba(usuario)))
        .send({ estilo: 'taper' })
        .expect(estado);
    }

    await baseDatos.membresia.updateMany({
      where: { usuarioId: USUARIO_CARLOS, barberiaId: CENTRO },
      data: { estado: 'INACTIVO' },
    });
    await request(app)
      .patch(rutaBorrarFoto(CENTRO, propia.id))
      .set(cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS)))
      .send({ estilo: 'taper' })
      .expect(404);
  });
});

describe('D-106: borrado múltiple (POST)', () => {
  it.each([USUARIO_CARLOS, PROPIETARIO])(
    'audita cada foto y elimina sus archivos tras el commit (%s)',
    async (usuario) => {
      const fotos = [
        await crearFotoDirecta({}),
        await crearFotoDirecta(
          usuario === PROPIETARIO
            ? { perfilBarberoId: LUIS, consentimientoPor: USUARIO_LUIS }
            : { estilo: 'taper' },
        ),
      ];
      const ids = fotos.map(({ id }) => id);
      const eliminar = almacen.eliminar.bind(almacen);
      vi.spyOn(almacen, 'eliminar').mockImplementation(async (clave) => {
        expect(await baseDatos.fotoPortafolio.count({ where: { id: { in: ids } } })).toBe(0);
        expect(
          await baseDatos.registroAuditoria.count({
            where: {
              entidadId: { in: ids },
              accion: 'PORTAFOLIO_FOTO_ELIMINADA',
              actorId: usuario,
            },
          }),
        ).toBe(ids.length);
        await eliminar(clave);
      });
      await request(app)
        .post(rutaBorrarFotos)
        .set(cabeceraDePrueba(tokenDePrueba(usuario)))
        .send({ ids })
        .expect(204);
      expect(await almacen.listar('')).toEqual([]);
    },
  );

  it('valida UUID, cantidad y duplicados antes de borrar', async () => {
    const foto = await crearFotoDirecta({});
    const cabecera = cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS));
    for (const cuerpo of [
      {},
      { ids: [] },
      { ids: ['incorrecto'] },
      { ids: [foto.id, foto.id] },
      { ids: [foto.id, foto.id.toUpperCase()] },
      { ids: Array.from({ length: 31 }, () => randomUUID()) },
      { ids: [foto.id], extra: true },
    ]) {
      const respuesta = await request(app)
        .post(rutaBorrarFotos)
        .set(cabecera)
        .send(cuerpo)
        .expect(422);
      expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
    }
    expect(await baseDatos.fotoPortafolio.count()).toBe(1);
    expect(await almacen.listar('')).toEqual([foto.clave]);
  });

  it('un lote con una foto inexistente, ajena o de otra barbería conserva todas las fotos', async () => {
    const propia = await crearFotoDirecta({});
    const ajena = await crearFotoDirecta({
      perfilBarberoId: LUIS,
      consentimientoPor: USUARIO_LUIS,
    });
    const otra = await crearFotoDirecta({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      consentimientoPor: USUARIO_ANDRES,
    });
    const eliminar = vi.spyOn(almacen, 'eliminar');
    await request(app)
      .post(rutaBorrarFotos)
      .send({ ids: [propia.id] })
      .expect(401);
    for (const [usuario, invalido] of [
      [USUARIO_CARLOS, randomUUID()],
      [USUARIO_CARLOS, ajena.id],
      [PROPIETARIO, otra.id],
      [CLIENTE, propia.id],
    ] as const) {
      const ids = [...new Set([propia.id, invalido])];
      await request(app)
        .post(rutaBorrarFotos)
        .set(cabeceraDePrueba(tokenDePrueba(usuario)))
        .send({ ids })
        .expect(404);
    }
    expect(await baseDatos.fotoPortafolio.count()).toBe(3);
    expect(
      await baseDatos.registroAuditoria.count({
        where: { accion: 'PORTAFOLIO_FOTO_ELIMINADA' },
      }),
    ).toBe(0);
    expect(eliminar).not.toHaveBeenCalled();
  });

  it('dos lotes concurrentes con una foto común solo borran el lote que gana', async () => {
    const compartida = await crearFotoDirecta({});
    const primeras = [await crearFotoDirecta({}), await crearFotoDirecta({})];
    const cabecera = cabeceraDePrueba(tokenDePrueba(USUARIO_CARLOS));
    const respuestas = await Promise.all(
      primeras.map(({ id }) =>
        request(app)
          .post(rutaBorrarFotos)
          .set(cabecera)
          .send({ ids: [id, compartida.id] }),
      ),
    );
    expect(respuestas.map(({ status }) => status).sort()).toEqual([204, 404]);
    const conservada = primeras[respuestas.findIndex(({ status }) => status === 404)];
    expect(await baseDatos.fotoPortafolio.findMany()).toEqual([conservada]);
    expect(await almacen.listar('')).toEqual([conservada!.clave]);
  });

  it('avisa ante un fallo del almacén e intenta retirar el resto de archivos', async () => {
    const fotos = [await crearFotoDirecta({}), await crearFotoDirecta({})];
    const eliminar = vi
      .spyOn(almacen, 'eliminar')
      .mockRejectedValueOnce(new Error('Almacén caído'));
    const aviso = vi.spyOn(registro, 'warn');
    await request(app)
      .post(rutaBorrarFotos)
      .set(cabeceraDePrueba(tokenDePrueba(PROPIETARIO)))
      .send({ ids: fotos.map(({ id }) => id) })
      .expect(204);

    const claveFallida = eliminar.mock.calls[0]?.[0];
    expect(aviso).toHaveBeenCalledWith(
      expect.objectContaining({ modulo: 'portafolio', clave: claveFallida }),
      expect.any(String),
    );
    expect(await baseDatos.fotoPortafolio.count()).toBe(0);
    expect(await almacen.listar('')).toEqual([claveFallida]);
  });
});

// ---------------------------------------------------------------------------------------------
// Integracion: "Donde hacertelo" y GET /barberias/:id/barberos con/sin ?estilo=

describe('D-74: Donde hacertelo y orden de barberos con/sin ?estilo=', () => {
  it('GET /asesor-estilo/barberias devuelve hasta 3 fotos recientes del estilo de barberos activos', async () => {
    await baseDatos.servicio.update({
      where: { id: CORTE },
      data: { etiquetasEstilo: ['fade'] },
    });
    // 4 fotos de 'fade' para Carlos (solo deben salir las 3 mas recientes) + 1 de otro estilo.
    await crearFotoDirecta({
      estilo: 'fade',
      creadaEn: new Date('2026-12-07T08:00:00.000Z'),
    });
    const f2 = await crearFotoDirecta({
      estilo: 'fade',
      creadaEn: new Date('2026-12-07T09:00:00.000Z'),
    });
    const f3 = await crearFotoDirecta({
      estilo: 'fade',
      creadaEn: new Date('2026-12-07T10:00:00.000Z'),
    });
    const f4 = await crearFotoDirecta({
      estilo: 'fade',
      creadaEn: new Date('2026-12-07T11:00:00.000Z'),
    });
    await crearFotoDirecta({
      estilo: 'mullet',
      creadaEn: new Date('2026-12-07T12:00:00.000Z'),
    });

    // Foto de Luis, luego lo desactivamos -> no debe salir aunque sea mas reciente.
    await crearFotoDirecta({
      perfilBarberoId: LUIS,
      consentimientoPor: USUARIO_LUIS,
      estilo: 'fade',
      creadaEn: new Date('2026-12-07T13:00:00.000Z'),
    });
    await baseDatos.membresia.updateMany({
      where: { usuarioId: USUARIO_LUIS, barberiaId: CENTRO },
      data: { estado: 'INACTIVO' },
    });

    const respuesta = await request(app)
      .get('/api/v1/asesor-estilo/barberias?estilo=fade')
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos).toHaveLength(1);
    expect(respuesta.body.datos[0].fotosPortafolio.map((f: { id: string }) => f.id)).toEqual([
      f4.id,
      f3.id,
      f2.id,
    ]);
  });

  it('GET /barberias/:id/barberos: sin ?estilo= mantiene orden original; con ?estilo= ordena por cantidadTrabajosEstilo DESC estable', async () => {
    // Agregamos 2 barberos mas: Alberto (A) y Zoe (Z), junto a Carlos (C) y Luis (L).
    // Orden original por nombreVisible ASC: Alberto, Carlos, Luis, Zoe.
    const usuarioAlberto = idPrueba(120);
    const perfilAlberto = idPrueba(320);
    const usuarioZoe = idPrueba(121);
    const perfilZoe = idPrueba(321);

    await crearUsuarioDePrueba({
      id: usuarioAlberto,
      nombre: 'Alberto',
      correo: 'alberto.portafolio@barberly.test',
    });
    await crearBarberoDePrueba({
      usuarioId: usuarioAlberto,
      barberiaId: CENTRO,
      perfilId: perfilAlberto,
      nombreVisible: 'Alberto',
      servicioIds: [CORTE],
    });
    await crearUsuarioDePrueba({
      id: usuarioZoe,
      nombre: 'Zoe',
      correo: 'zoe.portafolio@barberly.test',
    });
    await crearBarberoDePrueba({
      usuarioId: usuarioZoe,
      barberiaId: CENTRO,
      perfilId: perfilZoe,
      nombreVisible: 'Zoe',
      servicioIds: [CORTE],
    });

    // Trabajos de 'fade':
    // - Zoe: 4 fotos de 'fade' (debe devolver 3 miniaturas y cantidadTrabajosEstilo=4)
    // - Luis: 2 fotos de 'fade'
    // - Carlos: 2 fotos de 'fade' + 1 de 'taper' (empate con Luis -> Carlos antes que Luis por orden estable!)
    // - Alberto: 0 fotos de 'fade', 1 de 'taper'
    for (let i = 0; i < 4; i += 1) {
      await crearFotoDirecta({
        perfilBarberoId: perfilZoe,
        consentimientoPor: usuarioZoe,
        estilo: 'fade',
        creadaEn: new Date(AHORA.getTime() - i * 1000),
      });
    }
    for (let i = 0; i < 2; i += 1) {
      await crearFotoDirecta({
        perfilBarberoId: LUIS,
        consentimientoPor: USUARIO_LUIS,
        estilo: 'fade',
        creadaEn: new Date(AHORA.getTime() - i * 1000),
      });
      await crearFotoDirecta({
        perfilBarberoId: CARLOS,
        consentimientoPor: USUARIO_CARLOS,
        estilo: 'fade',
        creadaEn: new Date(AHORA.getTime() - i * 1000),
      });
    }
    await crearFotoDirecta({
      perfilBarberoId: CARLOS,
      consentimientoPor: USUARIO_CARLOS,
      estilo: 'taper',
      creadaEn: new Date(AHORA.getTime() + 1000),
    });
    await crearFotoDirecta({
      perfilBarberoId: perfilAlberto,
      consentimientoPor: usuarioAlberto,
      estilo: 'taper',
      creadaEn: AHORA,
    });

    // Sin ?estilo=: orden original exacto y sin cantidadTrabajosEstilo.
    const sinEstilo = await request(app)
      .get(`${RUTA}/${CENTRO}/barberos`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    expect(sinEstilo.status).toBe(200);
    expect(sinEstilo.body.datos.map((b: { nombreVisible: string }) => b.nombreVisible)).toEqual([
      'Alberto',
      'Carlos',
      'Luis',
      'Zoe',
    ]);
    for (const barbero of sinEstilo.body.datos) {
      expect(barbero.cantidadTrabajosEstilo).toBeUndefined();
    }
    expect(sinEstilo.body.datos[1].totalTrabajos).toBe(3); // Carlos
    expect(sinEstilo.body.datos[3].miniaturasPortafolio).toHaveLength(3); // Zoe tope 3

    // Con ?estilo=fade: Zoe (4), Carlos (2), Luis (2) [Carlos antes que Luis!], Alberto (0).
    const conEstilo = await request(app)
      .get(`${RUTA}/${CENTRO}/barberos?estilo=fade`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    expect(conEstilo.status).toBe(200);
    expect(
      conEstilo.body.datos.map((b: { nombreVisible: string; cantidadTrabajosEstilo: number }) => ({
        nombre: b.nombreVisible,
        cantidad: b.cantidadTrabajosEstilo,
      })),
    ).toEqual([
      { nombre: 'Zoe', cantidad: 4 },
      { nombre: 'Carlos', cantidad: 2 },
      { nombre: 'Luis', cantidad: 2 },
      { nombre: 'Alberto', cantidad: 0 },
    ]);
    expect(conEstilo.body.datos[0].miniaturasPortafolio).toHaveLength(3);
    expect(conEstilo.body.datos[1].totalTrabajos).toBe(3);
    expect(conEstilo.body.datos[1].miniaturasPortafolio).toHaveLength(2);
    expect(conEstilo.body.datos[3].miniaturasPortafolio).toEqual([]);

    // Con ?estilo=invalido -> 422.
    const estiloInvalido = await request(app)
      .get(`${RUTA}/${CENTRO}/barberos?estilo=no-existe`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(estiloInvalido.status).toBe(422);
  });
});

describe('BUS-07: miniaturas del portafolio por servicio', () => {
  const rutaBarberos = `${RUTA}/${CENTRO}/barberos`;

  it.each([
    { cantidad: 4, etiquetas: ['fade', 'taper'], coincidencias: 3 },
    { cantidad: 2, etiquetas: ['fade', 'taper'], coincidencias: 2 },
    { cantidad: 1, etiquetas: ['fade', 'taper'], coincidencias: 1 },
    { cantidad: 0, etiquetas: ['fade', 'taper'], coincidencias: 0 },
    { cantidad: 3, etiquetas: [], coincidencias: 0 },
  ])(
    'devuelve $coincidencias coincidencias con $cantidad trabajos clasificados y etiquetas $etiquetas',
    async ({ cantidad, etiquetas, coincidencias }) => {
      await baseDatos.servicio.update({
        where: { id: CORTE },
        data: { etiquetasEstilo: etiquetas },
      });

      const recientes = await Promise.all(
        [3, 2, 1].map((dias) =>
          crearFotoDirecta({
            id: idPrueba(800 + dias),
            estilo: 'undercut',
            creadaEn: new Date(`2026-12-0${dias + 3}T12:00:00.000Z`),
          }),
        ),
      );
      const coincidentes = await Promise.all(
        [4, 3, 2, 1].slice(0, cantidad).map((indice) =>
          crearFotoDirecta({
            id: idPrueba(810 + indice),
            estilo: indice % 2 === 0 ? 'fade' : 'taper',
            // Las dos primeras empatan por fecha y deben ordenarse por id descendente.
            creadaEn: new Date(`2026-12-0${Math.min(3, indice)}T12:00:00.000Z`),
          }),
        ),
      );

      const respuesta = await request(app)
        .get(rutaBarberos)
        .query({ servicioId: CORTE })
        .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.datos).toEqual([
        expect.objectContaining({
          id: CARLOS,
          totalTrabajos: 3 + cantidad,
          miniaturasPortafolio: [
            ...coincidentes.slice(0, coincidencias),
            ...recientes.slice(0, 3 - coincidencias),
          ].map(({ id, estilo }) => expect.objectContaining({ id, estilo })),
        }),
        expect.objectContaining({ id: LUIS, miniaturasPortafolio: [] }),
      ]);
    },
  );

  it('con estilo del asesor devuelve solo ese estilo aunque el servicio tenga otras etiquetas', async () => {
    await baseDatos.servicio.update({ where: { id: CORTE }, data: { etiquetasEstilo: ['fade'] } });
    await crearFotoDirecta({ estilo: 'fade' });
    await crearFotoDirecta({ estilo: 'taper', creadaEn: new Date('2026-12-03T10:00:00.000Z') });
    const taper = await crearFotoDirecta({
      estilo: 'taper',
      creadaEn: new Date('2026-12-04T10:00:00.000Z'),
    });

    const respuesta = await request(app)
      .get(rutaBarberos)
      .query({ servicioId: CORTE, estilo: 'taper' })
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos).toEqual([
      expect.objectContaining({
        id: CARLOS,
        cantidadTrabajosEstilo: 2,
        miniaturasPortafolio: [
          expect.objectContaining({ id: taper.id, estilo: 'taper' }),
          expect.objectContaining({ estilo: 'taper' }),
        ],
      }),
      expect.objectContaining({ id: LUIS, cantidadTrabajosEstilo: 0, miniaturasPortafolio: [] }),
    ]);
  });

  it.each([
    { servicioId: 'no-es-un-uuid', estado: 422, codigo: 'DATOS_INVALIDOS' },
    { servicioId: idPrueba(899), estado: 404, codigo: 'NO_ENCONTRADO' },
    { servicioId: IDS_PRUEBA.servicioOtra, estado: 404, codigo: 'NO_ENCONTRADO' },
  ])(
    'rechaza servicios inválidos, inexistentes o ajenos incluso con estilo',
    async ({ servicioId, estado, codigo }) => {
      const respuesta = await request(app)
        .get(rutaBarberos)
        .query({ servicioId, estilo: 'fade' })
        .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

      expect(respuesta.status).toBe(estado);
      expect(respuesta.body.error.codigo).toBe(codigo);
    },
  );
});
