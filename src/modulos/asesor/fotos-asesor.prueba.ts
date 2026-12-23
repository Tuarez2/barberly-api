// T8.32 (D-76, RN-27, RN-IA-A, RN-IA-B, SEG-14): el analisis recibe de 1 a 3 fotos (frente, perfil
// y nuca) en una sola consulta, en POST /asesor-estilo y POST /barberias/:id/asesor-estilo. Solo
// se aceptan esos tres campos de archivo, cada uno una vez; una consulta descuenta 1 aunque traiga
// 3 fotos, y ninguna foto se guarda ni se registra: al terminar, todos los buffers quedan a ceros.
import { PassThrough } from 'node:stream';

import type { Request, Response } from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import {
  almacenamientoMemoriaSeguro,
  LECTURAS_EN_TOTAL,
  LECTURAS_POR_USUARIO,
  limpiarImagenEnMemoria,
  reservarLecturaMultipart,
} from '../../compartido/imagen-subida';
import {
  type EntradaAsesorEstilo,
  type EntradaAsesorEstilos,
  fijarProveedorAsesorEstilo,
  type FotoAsesorEstilo,
} from '../../compartido/proveedores-ia/proveedor';
import { ProveedorSimulado } from '../../compartido/proveedores-ia/proveedor-simulado';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarAlmacenDePrueba,
  instalarAlmacenDePrueba,
} from '../../pruebas/almacen-archivos';
import { leerFotosAsesor, PLAZO_LECTURA_ASESOR_MS } from './imagen';
import {
  desinstalarProveedorAsesorDePrueba,
  CINCO_MB,
  gifDePrueba,
  instalarProveedorAsesorDePrueba,
  jpegDePrueba,
  MARCA_ROSTRO,
  pngDePrueba,
  proveedorAsesorDePrueba as proveedor,
  crearBarberiaQueOfreceDePrueba,
} from '../../pruebas/asesor-estilo';
import { escenarioBase, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import {
  archivosConMarcas,
  capturarRegistro,
  esperarSinHuellas,
  fotografiarDisco,
} from '../../pruebas/rastros';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA_APP = '/api/v1/asesor-estilo';
const RUTA_BARBERIA = `/api/v1/barberias/${IDS_PRUEBA.barberia}/asesor-estilo`;
const CLIENTE = IDS_PRUEBA.cliente;
const AHORA = new Date('2026-12-01T15:00:00.000Z');

const MARCA_PERFIL = 'PERFIL-PRIVADO-b4rb3rly-91c0de';
const MARCA_NUCA = 'NUCA-PRIVADA-b4rb3rly-3d77aa';
const FRENTE = jpegDePrueba(32 * 1024);
const PERFIL = pngDePrueba(16 * 1024, MARCA_PERFIL);
const NUCA = pngDePrueba(16 * 1024, MARCA_NUCA);

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let numeroPrueba = 0;
let ip = '10.31.0.1';

type Adjunto = [campo: string, imagen: Buffer, nombre: string, tipo: string];

const ADJ_FRENTE: Adjunto = ['frente', FRENTE, 'frente.jpg', 'image/jpeg'];
const ADJ_PERFIL: Adjunto = ['perfil', PERFIL, 'perfil.png', 'image/png'];
const ADJ_NUCA: Adjunto = ['nuca', NUCA, 'nuca.png', 'image/png'];

function consultar(ruta: string, adjuntos: Adjunto[], campos: [string, string][] = []) {
  let req = request(app)
    .post(ruta)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
  for (const [campo, valor] of campos) req = req.field(campo, valor);
  for (const [campo, imagen, nombre, tipo] of adjuntos) {
    req = req.attach(campo, imagen, { filename: nombre, contentType: tipo });
  }
  return req;
}

// D-102: lo que le queda al usuario del tope diario de analisis (no se muestra al cliente).
async function consultasRestantes() {
  return configuracion.IA_LIMITE_ANALISIS_DIARIO - (await baseDatos.consultaEstilo.count());
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.31.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  await escenarioBase();
  // D-131: sin cortes marcados el asesor recomienda servicios, que es lo que prueba este archivo; el
  // flujo por cortes se prueba en barberia-cortes.prueba.ts.
  await baseDatos.servicio.updateMany({ data: { etiquetasEstilo: [] } });
  // El asesor sin barberia si necesita cortes ofrecidos.
  await crearBarberiaQueOfreceDePrueba();
  await baseDatos.usuario.update({
    where: { id: CLIENTE },
    data: { consentimientoIaEn: new Date('2026-11-01T15:00:00.000Z') },
  });
  instalarProveedorAsesorDePrueba();
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
  desinstalarProveedorAsesorDePrueba();
  desinstalarAlmacenDePrueba();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('D-76: una consulta con frente, perfil y nuca', () => {
  it('POST /asesor-estilo envia las 3 fotos juntas al proveedor, con su rol y en orden, y descuenta 1', async () => {
    const antes = await consultasRestantes();

    const respuesta = await consultar(RUTA_APP, [ADJ_NUCA, ADJ_PERFIL, ADJ_FRENTE]);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(proveedor.llamadasEstilos).toHaveLength(1);
    const fotos = proveedor.llamadasEstilos[0]?.fotos ?? [];
    expect(fotos.map((foto) => [foto.rol, foto.tipoMime])).toEqual([
      ['frente', 'image/jpeg'],
      ['perfil', 'image/png'],
      ['nuca', 'image/png'],
    ]);
    expect(fotos[0]?.imagen.equals(FRENTE)).toBe(true);
    expect(fotos[1]?.imagen.equals(PERFIL)).toBe(true);
    expect(fotos[2]?.imagen.equals(NUCA)).toBe(true);
    expect(respuesta.body.datos).not.toHaveProperty('consultasRestantes');
    expect(await consultasRestantes()).toBe(antes - 1);
    expect(await baseDatos.consultaEstilo.count()).toBe(1);
  });

  it('POST /barberias/:id/asesor-estilo acepta frente y perfil, los envia juntos y descuenta 1', async () => {
    const antes = await consultasRestantes();

    const respuesta = await consultar(RUTA_BARBERIA, [ADJ_FRENTE, ADJ_PERFIL]);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(proveedor.llamadas).toHaveLength(1);
    expect(proveedor.llamadas[0]?.fotos.map((foto) => foto.rol)).toEqual(['frente', 'perfil']);
    expect(respuesta.body.datos).not.toHaveProperty('consultasRestantes');
    expect(await consultasRestantes()).toBe(antes - 1);
    expect(await baseDatos.consultaEstilo.count()).toBe(1);
  });

  it('solo con la foto de frente sigue funcionando como antes', async () => {
    const respuesta = await consultar(RUTA_APP, [ADJ_FRENTE]);

    expect(respuesta.status).toBe(200);
    expect(proveedor.llamadasEstilos[0]?.fotos.map((foto) => foto.rol)).toEqual(['frente']);
  });
});

describe('D-76, SEG-14: solo se aceptan los archivos frente, perfil y nuca', () => {
  const rechazos: [string, Adjunto[], [string, string][]][] = [
    ['el campo anterior imagen', [['imagen', FRENTE, 'rostro.jpg', 'image/jpeg']], []],
    ['un archivo en un campo desconocido', [ADJ_FRENTE, ['oreja', NUCA, 'o.png', 'image/png']], []],
    ['un campo de texto extra', [ADJ_FRENTE], [['nota', 'hola']]],
    ['dos fotos de frente', [ADJ_FRENTE, ['frente', FRENTE, 'otra.jpg', 'image/jpeg']], []],
    ['sin la foto de frente', [ADJ_PERFIL, ADJ_NUCA], []],
    [
      'un perfil que no es JPEG ni PNG',
      [ADJ_FRENTE, ['perfil', gifDePrueba(), 'p.gif', 'image/gif']],
      [],
    ],
  ];

  for (const ruta of [RUTA_APP, RUTA_BARBERIA]) {
    it.each(rechazos)(
      `${ruta}: con %s responde 422 DATOS_INVALIDOS sin llamar al proveedor ni descontar`,
      async (_caso, adjuntos, campos) => {
        const antes = await consultasRestantes();

        const respuesta = await consultar(ruta, adjuntos, campos);

        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(422);
        expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
        expect(proveedor.llamadas).toHaveLength(0);
        expect(proveedor.llamadasEstilos).toHaveLength(0);
        expect(await baseDatos.consultaEstilo.count()).toBe(0);
        expect(await consultasRestantes()).toBe(antes);
      },
    );
  }
});

describe('RN-27, RN-IA-B, PO-14: ninguna de las 3 fotos se guarda', () => {
  it('tras la consulta, los buffers recibidos quedan a ceros y ninguna foto esta en almacen, disco, base ni logs', async () => {
    // Un proveedor que guarda las referencias reales (no copias) de las fotos que recibe.
    const recibidas: FotoAsesorEstilo[] = [];
    const simulado = new ProveedorSimulado();
    fijarProveedorAsesorEstilo({
      analizar: (entrada: EntradaAsesorEstilo) => {
        recibidas.push(...entrada.fotos);
        return simulado.analizar(entrada);
      },
      analizarEstilos: (entrada: EntradaAsesorEstilos) => {
        recibidas.push(...entrada.fotos);
        return simulado.analizarEstilos(entrada);
      },
      generarPruebatelo: () => simulado.generarPruebatelo(),
    });
    const almacen = instalarAlmacenDePrueba();
    const discoAntes = fotografiarDisco();
    const captura = capturarRegistro();

    try {
      const respuesta = await consultar(RUTA_APP, [ADJ_FRENTE, ADJ_PERFIL, ADJ_NUCA]);
      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);

      expect(recibidas.map((foto) => foto.rol)).toEqual(['frente', 'perfil', 'nuca']);
      for (const foto of recibidas) {
        expect(foto.imagen.length).toBeGreaterThan(0);
        expect(
          foto.imagen.every((byte) => byte === 0),
          `${foto.rol} no quedo a ceros`,
        ).toBe(true);
      }
      expect(almacen.guardados).toEqual([]);
      expect(archivosConMarcas(discoAntes, [MARCA_ROSTRO, MARCA_PERFIL, MARCA_NUCA])).toEqual([]);
      const logs = captura.lineas.join('\n');
      const base = JSON.stringify([
        await baseDatos.consultaEstilo.findMany(),
        await baseDatos.registroAuditoria.findMany(),
      ]);
      const cuerpo = JSON.stringify(respuesta.body);
      for (const [imagen, marca] of [
        [FRENTE, MARCA_ROSTRO],
        [PERFIL, MARCA_PERFIL],
        [NUCA, MARCA_NUCA],
      ] as const) {
        esperarSinHuellas(logs, 'Los logs', imagen, marca);
        esperarSinHuellas(base, 'La base', imagen, marca);
        esperarSinHuellas(cuerpo, 'La respuesta', imagen, marca);
      }
    } finally {
      captura.restaurar();
    }
  });

  it('si el proveedor falla con las fotos en el mensaje, ninguna queda en logs ni en la respuesta', async () => {
    proveedor.fallar(
      'rechazo',
      `Fallo con ${FRENTE.toString('base64')} ${PERFIL.toString('base64')} ${NUCA.toString('base64')}`,
    );
    const captura = capturarRegistro();

    try {
      const respuesta = await consultar(RUTA_APP, [ADJ_FRENTE, ADJ_PERFIL, ADJ_NUCA]);

      expect(respuesta.status).toBe(503);
      expect(respuesta.body.error.codigo).toBe('IA_NO_DISPONIBLE');
      expect(await baseDatos.consultaEstilo.count()).toBe(0);
      const logs = captura.lineas.join('\n');
      for (const [imagen, marca] of [
        [FRENTE, MARCA_ROSTRO],
        [PERFIL, MARCA_PERFIL],
        [NUCA, MARCA_NUCA],
      ] as const) {
        esperarSinHuellas(logs, 'Los logs', imagen, marca);
        esperarSinHuellas(JSON.stringify(respuesta.body), 'La respuesta', imagen, marca);
      }
    } finally {
      captura.restaurar();
    }
  });
});

describe('RN-27: las fotos ya recibidas se ponen a ceros aunque la subida falle a mitad', () => {
  it('con frente valida y un perfil de 5 MB + 1, responde 422 y el buffer de frente queda a ceros', async () => {
    // Los buffers que arma el almacenamiento al unir los trozos de cada archivo.
    const concatOriginal = Buffer.concat.bind(Buffer);
    const armados: Buffer[] = [];
    const espia = vi.spyOn(Buffer, 'concat').mockImplementation((lista, largo) => {
      const resultado = concatOriginal(lista, largo);
      if (resultado.length === FRENTE.length && resultado.equals(FRENTE)) armados.push(resultado);
      return resultado;
    });

    try {
      const respuesta = await consultar(RUTA_APP, [
        ADJ_FRENTE,
        ['perfil', pngDePrueba(CINCO_MB + 1, MARCA_PERFIL), 'perfil.png', 'image/png'],
      ]);

      expect(respuesta.status).toBe(422);
      expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
      expect(proveedor.llamadasEstilos).toHaveLength(0);
      expect(armados.length).toBeGreaterThan(0);
      for (const buffer of armados) expect(buffer.every((byte) => byte === 0)).toBe(true);
    } finally {
      espia.mockRestore();
    }
  }, 30_000);

  it('almacenamientoMemoriaSeguro pone a ceros el buffer que multer descarta y los trozos de un archivo que no termino', async () => {
    const almacenamiento = almacenamientoMemoriaSeguro();
    const req = {} as Request;

    // Archivo completo que luego multer descarta al abortar.
    const completo = new PassThrough();
    const recibido = new Promise<Buffer>((resolver, rechazar) => {
      almacenamiento._handleFile(
        req,
        { stream: completo } as unknown as Express.Multer.File,
        (error, info) => (error ? rechazar(error) : resolver(info?.buffer as Buffer)),
      );
    });
    const trozoCompleto = Buffer.from(MARCA_ROSTRO);
    completo.end(trozoCompleto);
    const buffer = await recibido;
    expect(buffer.toString('latin1')).toBe(MARCA_ROSTRO);
    expect(trozoCompleto.every((byte) => byte === 0)).toBe(true);
    const archivo = { buffer } as Express.Multer.File;
    await new Promise<void>((resolver) =>
      almacenamiento._removeFile(req, archivo, () => resolver()),
    );
    expect(buffer.every((byte) => byte === 0)).toBe(true);
    expect(archivo.buffer).toBeUndefined();

    // Archivo que se corta a mitad: sus trozos quedan a ceros al limpiar la peticion.
    const cortado = new PassThrough();
    almacenamiento._handleFile(
      req,
      { stream: cortado } as unknown as Express.Multer.File,
      () => undefined,
    );
    const trozoCortado = Buffer.from(MARCA_PERFIL);
    cortado.write(trozoCortado);
    await new Promise((resolver) => setImmediate(resolver));
    limpiarImagenEnMemoria(req);
    expect(trozoCortado.every((byte) => byte === 0)).toBe(true);
  });
});

describe('D-76: plazo para recibir las fotos', () => {
  afterEach(() => vi.useRealTimers());

  it(`una subida lenta se corta a los ${PLAZO_LECTURA_ASESOR_MS / 1000} s y libera la lectura sin guardar nada`, async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const LIMITE = 'limite-plazo';
    const req = Object.assign(new PassThrough(), {
      headers: {
        'content-type': `multipart/form-data; boundary=${LIMITE}`,
        'transfer-encoding': 'chunked',
      },
      method: 'POST',
      path: '/asesor-estilo',
    }) as unknown as Request;
    const res = { destroyed: false, destroy: vi.fn() } as unknown as Response;

    let terminado = false;
    const lectura = leerFotosAsesor(req, res).then((resultado) => {
      terminado = true;
      return resultado;
    });
    // Llega el comienzo de la foto de frente y el cliente deja de enviar.
    (req as unknown as PassThrough).write(
      `--${LIMITE}\r\nContent-Disposition: form-data; name="frente"; filename="f.jpg"\r\n` +
        `Content-Type: image/jpeg\r\n\r\n${MARCA_ROSTRO}`,
    );

    await vi.advanceTimersByTimeAsync(PLAZO_LECTURA_ASESOR_MS - 1);
    expect(terminado).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    const resultado = await lectura;
    expect(resultado.conexionCortada).toBe(true);
    expect(res.destroy).toHaveBeenCalled();
    expect(req.files).toBeUndefined();
  });
});

describe('D-76: lecturas de fotos simultaneas limitadas por usuario y en total', () => {
  it(`con ${LECTURAS_POR_USUARIO} lecturas en curso del mismo usuario, la siguiente drena el cuerpo y responde 429 sin llamar al proveedor`, async () => {
    const cupos = Array.from({ length: LECTURAS_POR_USUARIO }, () =>
      reservarLecturaMultipart(CLIENTE),
    );
    try {
      const respuesta = await consultar(RUTA_APP, [ADJ_FRENTE, ADJ_PERFIL, ADJ_NUCA]);

      expect(respuesta.status).toBe(429);
      expect(respuesta.body.error.codigo).toBe('DEMASIADAS_SOLICITUDES');
      expect(proveedor.llamadasEstilos).toHaveLength(0);
      expect(await baseDatos.consultaEstilo.count()).toBe(0);
    } finally {
      for (const liberar of cupos) liberar?.();
    }

    const despues = await consultar(RUTA_APP, [ADJ_FRENTE]);
    expect(despues.status).toBe(200);
  });

  it(`con ${LECTURAS_EN_TOTAL} lecturas en curso de otros usuarios, tambien responde 429`, async () => {
    const cupos = Array.from({ length: LECTURAS_EN_TOTAL }, (_, indice) =>
      reservarLecturaMultipart(`otro-usuario-${indice}`),
    );
    try {
      const respuesta = await consultar(RUTA_BARBERIA, [ADJ_FRENTE]);

      expect(respuesta.status).toBe(429);
      expect(respuesta.body.error.codigo).toBe('DEMASIADAS_SOLICITUDES');
      expect(proveedor.llamadas).toHaveLength(0);
    } finally {
      for (const liberar of cupos) liberar?.();
    }
  });
});
