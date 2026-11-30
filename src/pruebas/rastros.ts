// Rastros de una imagen (RN-27, RN-IA-B, SEG-13): huellas que no deben aparecer en ningun texto
// observable, captura de logs (flujo real de pino, ya censurado, y consola) y archivos nuevos en
// disco. Mismo criterio que recomendar-seguridad.prueba.ts, reutilizable por Pruebatelo (T5.7).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import pino from 'pino';
import { expect, vi } from 'vitest';

import { registro } from '../compartido/registro';

export function huellas(imagen: Buffer, marca: string): string[] {
  const base64 = imagen.toString('base64');
  const bytesMarca = Buffer.from(marca, 'latin1');
  const mitad = Math.floor(base64.length / 2);
  return [
    marca,
    base64.slice(mitad, mitad + 48), // un trozo del base64 de la imagen completa
    base64.slice(0, 48), // su comienzo (data URL o base64 crudo)
    bytesMarca.toString('hex'),
    Array.from(bytesMarca).join(','), // Buffer serializado como { type: 'Buffer', data: [...] }
    '"type":"Buffer"',
  ];
}

export function esperarSinHuellas(texto: string, donde: string, imagen: Buffer, marca: string) {
  for (const huella of huellas(imagen, marca)) {
    expect(texto.includes(huella), `${donde} contiene la huella ${huella.slice(0, 24)}…`).toBe(
      false,
    );
  }
}

export interface Captura {
  lineas: string[];
  restaurar: () => void;
}

type FlujoPino = { write: (linea: string) => boolean };

export function capturarRegistro(): Captura {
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

// Carpeta temporal y carpetas de la API donde un almacen local o multer en disco dejarian archivos.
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

export function fotografiarDisco(): Map<string, number> {
  const archivos = new Map<string, number>();
  for (const [carpeta, profundidad] of CARPETAS_VIGILADAS) listar(carpeta, profundidad, archivos);
  return archivos;
}

// Archivos nuevos o cambiados desde la foto que contienen alguna de las marcas.
export function archivosConMarcas(antes: Map<string, number>, marcas: string[]): string[] {
  const sospechosos: string[] = [];
  for (const [ruta, modificado] of fotografiarDisco()) {
    if (antes.get(ruta) === modificado) continue;
    try {
      if (statSync(ruta).size > 64 * 1024 * 1024) continue;
      const contenido = readFileSync(ruta);
      if (marcas.some((marca) => contenido.includes(marca, 0, 'latin1'))) sospechosos.push(ruta);
    } catch {
      // Sin permiso o ya borrado.
    }
  }
  return sospechosos;
}
