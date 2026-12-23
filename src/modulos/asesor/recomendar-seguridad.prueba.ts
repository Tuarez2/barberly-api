// Asesor de estilo: la foto del rostro nunca sale de la memoria (T5.3, RN-27, RN-IA-B, SEG-13,
// SEG-14, PO-14, HU-IA-04). Ni la respuesta, ni la base (ConsultaEstilo, RegistroAuditoria), ni los
// logs, ni el disco contienen la imagen, sus bytes, su base64 ni su hex; tampoco ante un error.
// Los logs se capturan del flujo real de pino (ya censurado), con el nivel subido a trace.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import pino from 'pino';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { registro } from '../../compartido/registro';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  CINCO_MB,
  desinstalarProveedorAsesorDePrueba,
  instalarProveedorAsesorDePrueba,
  jpegDePrueba,
  MARCA_ROSTRO,
  pngDePrueba,
  proveedorAsesorDePrueba as proveedor,
  RASGOS_PRUEBA,
  salidaDePrueba,
  crearBarberiaQueOfreceDePrueba,
} from '../../pruebas/asesor-estilo';
import { escenarioBase, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const CENTRO = IDS_PRUEBA.barberia;
const CORTE = IDS_PRUEBA.servicioCorte;
const CLIENTE = IDS_PRUEBA.cliente;
const AHORA = new Date('2026-12-01T15:00:00.000Z');
const OPCIONES_LENTAS = 30_000; // ms por caso: archivos de 5 MB y esperas del tiempo maximo

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let tiempoOriginal: number;
let numeroPrueba = 0;
let ip = '10.8.0.1';

// ---------------------------------------------------------------------------------------------
// Huellas de la imagen: lo que no debe aparecer en ningun texto observable.

const IMAGEN = jpegDePrueba(64 * 1024);

function huellas(imagen: Buffer): string[] {
  const base64 = imagen.toString('base64');
  const marca = Buffer.from(MARCA_ROSTRO, 'latin1');
  const mitad = Math.floor(base64.length / 2);
  return [
    MARCA_ROSTRO,
    base64.slice(mitad, mitad + 48), // un trozo del base64 de la imagen completa
    base64.slice(0, 48), // su comienzo (data URL o base64 crudo)
    marca.toString('hex'),
    Array.from(marca).join(','), // Buffer serializado como { type: 'Buffer', data: [...] }
    '"type":"Buffer"',
  ];
}

function esperarSinHuellas(texto: string, donde: string, imagen: Buffer = IMAGEN) {
  for (const huella of huellas(imagen)) {
    expect(texto.includes(huella), `${donde} contiene la huella ${huella.slice(0, 24)}…`).toBe(
      false,
    );
  }
}

// ---------------------------------------------------------------------------------------------
// Logs: el flujo de destino de pino (compartido por los registros hijos) y la consola.

interface Captura {
  lineas: string[];
  restaurar: () => void;
}

type FlujoPino = { write: (linea: string) => boolean };

function capturarRegistro(): Captura {
  const lineas: string[] = [];
  const nivelAnterior = registro.level;
  const flujo = (registro as unknown as Record<symbol, FlujoPino>)[pino.symbols.streamSym];
  if (!flujo) throw new Error('No se encontro el flujo de pino');
  const espiaFlujo = vi.spyOn(flujo, 'write').mockImplementation((linea: string) => {
    lineas.push(String(linea));
    return true;
  });
  registro.level = 'trace';
  const espiasConsola = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map(
    (metodo) =>
      vi.spyOn(console, metodo).mockImplementation((...argumentos: unknown[]) => {
        lineas.push(
          argumentos
            .map((argumento) =>
              typeof argumento === 'string' ? argumento : JSON.stringify(argumento),
            )
            .join(' '),
        );
      }),
  );
  return {
    lineas,
    restaurar() {
      registro.level = nivelAnterior;
      espiaFlujo.mockRestore();
      for (const espia of espiasConsola) espia.mockRestore();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Disco: archivos nuevos o modificados en la carpeta temporal y en las carpetas de la API.

const CARPETAS_VIGILADAS: [string, number][] = [
  [tmpdir(), 2],
  [join(process.cwd(), 'almacen'), 6],
  [join(process.cwd(), 'uploads'), 6],
  [join(process.cwd(), 'tmp'), 6],
];

function listar(carpeta: string, profundidad: number, salida: Map<string, number>) {
  let entradas;
  try {
    entradas = readdirSync(carpeta, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entrada of entradas) {
    const ruta = join(carpeta, entrada.name);
    if (entrada.isDirectory() && profundidad > 1) listar(ruta, profundidad - 1, salida);
    if (!entrada.isFile()) continue;
    try {
      salida.set(ruta, statSync(ruta).mtimeMs);
    } catch {
      // Borrado entre medio o sin permiso.
    }
  }
}

function fotografiarDisco(): Map<string, number> {
  const archivos = new Map<string, number>();
  for (const [carpeta, profundidad] of CARPETAS_VIGILADAS) listar(carpeta, profundidad, archivos);
  return archivos;
}

// Archivos nuevos o cambiados desde la foto que contienen la marca de la imagen.
function archivosConLaImagen(antes: Map<string, number>): string[] {
  const despues = fotografiarDisco();
  const sospechosos: string[] = [];
  for (const [ruta, modificado] of despues) {
    if (antes.get(ruta) === modificado) continue;
    try {
      if (statSync(ruta).size > 64 * 1024 * 1024) continue;
      if (readFileSync(ruta).includes(MARCA_ROSTRO, 0, 'latin1')) sospechosos.push(ruta);
    } catch {
      // Sin permiso o ya borrado.
    }
  }
  return sospechosos;
}

// ---------------------------------------------------------------------------------------------

function consultar(imagen: Buffer = IMAGEN, tipo = 'image/jpeg', nombre = 'rostro.jpg') {
  return request(app)
    .post(`/api/v1/barberias/${CENTRO}/asesor-estilo`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
    .attach('frente', imagen, { filename: nombre, contentType: tipo });
}

let captura: Captura;
let discoAntes: Map<string, number>;

// Revisa todo lo observable despues de una consulta.
async function inspeccionar(respuesta: request.Response, imagen: Buffer = IMAGEN) {
  // El log de peticiones de app.ts siempre escribe algo: si no hay lineas, la captura no sirve.
  expect(captura.lineas.length).toBeGreaterThan(0);
  esperarSinHuellas(JSON.stringify(respuesta.body), 'La respuesta', imagen);
  esperarSinHuellas(JSON.stringify(respuesta.headers), 'Las cabeceras', imagen);
  esperarSinHuellas(captura.lineas.join('\n'), 'Los logs', imagen);
  esperarSinHuellas(
    JSON.stringify(await baseDatos.consultaEstilo.findMany()),
    'ConsultaEstilo',
    imagen,
  );
  esperarSinHuellas(
    JSON.stringify(await baseDatos.registroAuditoria.findMany()),
    'RegistroAuditoria',
    imagen,
  );
  expect(archivosConLaImagen(discoAntes)).toEqual([]);
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
  tiempoOriginal = configuracion.IA_TIEMPO_MAXIMO_MS;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.8.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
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
  discoAntes = fotografiarDisco();
  captura = capturarRegistro();
});

afterEach(() => {
  captura.restaurar();
  restaurarAhora();
  desinstalarProveedorAsesorDePrueba();
  configuracion.IA_TIEMPO_MAXIMO_MS = tiempoOriginal;
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('PO-14, HU-IA-04, RN-27, SEG-13: la foto se procesa en memoria y se descarta', () => {
  it('PO-14: tras una consulta con exito, nada observable contiene la imagen y ConsultaEstilo solo guarda rasgos y recomendaciones', async () => {
    proveedor.responder(salidaDePrueba([CORTE]));

    const respuesta = await consultar();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    // El proveedor si recibio la imagen (en memoria).
    expect(proveedor.llamadas[0]?.imagen.equals(IMAGEN)).toBe(true);
    await inspeccionar(respuesta);
    const [fila] = await baseDatos.consultaEstilo.findMany();
    expect(fila?.rasgos).toEqual({ ...RASGOS_PRUEBA });
    expect(fila?.recomendaciones).toEqual([
      { servicioId: CORTE, motivo: expect.any(String), indicacionBarbero: null },
    ]);
  });

  it(
    'RN-27: con un PNG de 5 MB exactos tampoco queda rastro',
    async () => {
      const imagen = pngDePrueba(CINCO_MB);

      const respuesta = await consultar(imagen, 'image/png', 'rostro.png');

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
      await inspeccionar(respuesta, imagen);
    },
    OPCIONES_LENTAS,
  );

  it('RN-27: si el proveedor lanza un error que repite la imagen en base64, ni la respuesta ni los logs la incluyen', async () => {
    proveedor.fallar('rechazo', `Gemini rechazo la solicitud: ${IMAGEN.toString('base64')}`);

    const respuesta = await consultar();

    expect(respuesta.status).toBe(503);
    expect(respuesta.body.error.codigo).toBe('IA_NO_DISPONIBLE');
    expect(await baseDatos.consultaEstilo.count()).toBe(0);
    await inspeccionar(respuesta);
  });

  it('RN-27: si el proveedor lanza en sincronia con la imagen en el mensaje, tampoco queda rastro', async () => {
    proveedor.fallar('excepcion', `data:image/jpeg;base64,${IMAGEN.toString('base64')}`);

    const respuesta = await consultar();

    expect(respuesta.status).toBe(503);
    expect(respuesta.body.error.codigo).toBe('IA_NO_DISPONIBLE');
    await inspeccionar(respuesta);
  });

  it('RN-27: una salida malformada que contiene la imagen no llega a la respuesta, los logs ni la base', async () => {
    proveedor.responder({
      ...salidaDePrueba([CORTE]),
      rasgos: { ...RASGOS_PRUEBA, formaRostro: 7, notas: IMAGEN.toString('base64') },
      imagen: IMAGEN.toString('base64'),
    });

    const respuesta = await consultar();

    expect(respuesta.status).toBe(503);
    expect(respuesta.body.error.codigo).toBe('IA_NO_DISPONIBLE');
    await inspeccionar(respuesta);
  });

  it('RN-27: con IMAGEN_NO_VALIDA no queda rastro ni ConsultaEstilo', async () => {
    proveedor.responder(salidaDePrueba([CORTE], { imagenUtil: false }));

    const respuesta = await consultar();

    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.codigo).toBe('IMAGEN_NO_VALIDA');
    expect(await baseDatos.consultaEstilo.count()).toBe(0);
    await inspeccionar(respuesta);
  });

  it(
    'RN-27: si el proveedor no responde a tiempo, no queda rastro',
    async () => {
      configuracion.IA_TIEMPO_MAXIMO_MS = 200;
      proveedor.colgar();

      const respuesta = await consultar();

      expect(respuesta.status).toBe(503);
      expect(respuesta.body.error.codigo).toBe('IA_NO_DISPONIBLE');
      await inspeccionar(respuesta);
    },
    OPCIONES_LENTAS,
  );

  it(
    'SEG-13, SEG-14: un archivo de 5 MB + 1 byte se rechaza con DATOS_INVALIDOS sin dejar rastro',
    async () => {
      const imagen = pngDePrueba(CINCO_MB + 1);

      const respuesta = await consultar(imagen, 'image/png', 'rostro.png');

      expect(respuesta.status).toBe(422);
      expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
      expect(proveedor.llamadas).toHaveLength(0);
      await inspeccionar(respuesta, imagen);
    },
    OPCIONES_LENTAS,
  );

  it('SEG-13: sin consentimiento (403) la imagen tampoco queda en ningun lado', async () => {
    await baseDatos.usuario.update({ where: { id: CLIENTE }, data: { consentimientoIaEn: null } });

    const respuesta = await consultar();

    expect(respuesta.status).toBe(403);
    expect(respuesta.body.error.codigo).toBe('CONSENTIMIENTO_IA_REQUERIDO');
    await inspeccionar(respuesta);
  });
});
