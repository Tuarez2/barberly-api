// Doble de AlmacenArchivos para la foto de referencia (T4.11, §8.7, skill almacen-archivos, RN-31).
// Envuelve el AlmacenMemoria de produccion (nunca S3 ni disco en pruebas), registra lo que se guarda,
// se elimina y las URL temporales pedidas, y permite simular fallos y la carrera con la cancelacion.
// Se instala con el mismo patron de EnvioNotificaciones (fijar/restaurar).
//
// Contrato esperado en src/compartido/almacen-archivos.ts (lo crea la implementacion de T4.11):
//   interface AlmacenArchivos {
//     guardar(clave: string, contenido: Buffer, tipoMime: string): Promise<void>;
//     urlPublica(clave: string): string;
//     urlTemporal(clave: string, segundos: number): Promise<string>;
//     eliminar(clave: string): Promise<void>;        // sin error si la clave no existe
//     listar(prefijo: string): Promise<string[]>;
//   }
//   class AlmacenMemoria implements AlmacenArchivos   // constructor sin argumentos
//   almacenArchivos(): AlmacenArchivos                 // segun ALMACEN_TIPO (memoria en pruebas)
//   fijarAlmacenArchivos(almacen), restaurarAlmacenArchivos()
//
// Ademas, imagenes de prueba generadas en memoria y lectores minimos de JPEG (dimensiones, tabla de
// cuantizacion y segmentos APP1) para comprobar el resultado de sharp sin depender de sharp.
import { crc32, deflateSync } from 'node:zlib';

import {
  type AlmacenArchivos,
  AlmacenMemoria,
  fijarAlmacenArchivos,
  restaurarAlmacenArchivos,
} from '../compartido/almacen-archivos';
import { jpegDePrueba } from './asesor-estilo';

export interface ArchivoGuardado {
  clave: string;
  contenido: Buffer;
  tipoMime: string;
}

type Gancho = (clave: string) => Promise<void> | void;

export class AlmacenArchivosDePrueba implements AlmacenArchivos {
  readonly interno = new AlmacenMemoria();
  readonly guardados: ArchivoGuardado[] = [];
  readonly eliminados: string[] = [];
  readonly urlsTemporales: { clave: string; segundos: number; url: string }[] = [];
  private antesDeGuardar: Gancho | null = null;
  private falloGuardar = false;
  private falloEliminar = false;

  // Corre antes de que guardar termine (simula una subida lenta: la carrera de RN-31).
  alGuardar(gancho: Gancho | null) {
    this.antesDeGuardar = gancho;
  }

  fallarAlGuardar(fallar = true) {
    this.falloGuardar = fallar;
  }

  fallarAlEliminar(fallar = true) {
    this.falloEliminar = fallar;
  }

  async guardar(clave: string, contenido: Buffer, tipoMime: string): Promise<void> {
    if (this.antesDeGuardar) await this.antesDeGuardar(clave);
    if (this.falloGuardar) throw new Error('Almacen de prueba: la subida fallo');
    await this.interno.guardar(clave, contenido, tipoMime);
    this.guardados.push({ clave, contenido: Buffer.from(contenido), tipoMime });
  }

  urlPublica(clave: string): string {
    return this.interno.urlPublica(clave);
  }

  async urlTemporal(clave: string, segundos: number): Promise<string> {
    const url = await this.interno.urlTemporal(clave, segundos);
    this.urlsTemporales.push({ clave, segundos, url });
    return url;
  }

  async eliminar(clave: string): Promise<void> {
    if (this.falloEliminar) throw new Error('Almacen de prueba: la eliminacion fallo');
    await this.interno.eliminar(clave);
    this.eliminados.push(clave);
  }

  listar(prefijo: string): Promise<string[]> {
    return this.interno.listar(prefijo);
  }

  // Siembra un archivo directo en el almacen interno, sin pasar por los ganchos ni el registro.
  sembrar(clave: string, contenido: Buffer = jpegDePrueba(4096)): Promise<void> {
    return this.interno.guardar(clave, contenido, 'image/jpeg');
  }

  // Ultimo contenido guardado con esa clave.
  contenidoDe(clave: string): Buffer | undefined {
    return [...this.guardados].reverse().find((archivo) => archivo.clave === clave)?.contenido;
  }
}

export function instalarAlmacenDePrueba(): AlmacenArchivosDePrueba {
  const almacen = new AlmacenArchivosDePrueba();
  fijarAlmacenArchivos(almacen);
  return almacen;
}

export function desinstalarAlmacenDePrueba(): void {
  restaurarAlmacenArchivos();
}

// ---------------------------------------------------------------------------------------------
// Imagenes

function trozoPng(tipo: string, datos: Buffer): Buffer {
  const longitud = Buffer.alloc(4);
  longitud.writeUInt32BE(datos.length);
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'latin1'), datos]);
  const control = Buffer.alloc(4);
  control.writeUInt32BE(crc32(cuerpo) >>> 0);
  return Buffer.concat([longitud, cuerpo, control]);
}

// PNG RGB valido de ancho x alto (gris uniforme: comprime a pocos KB aunque sea grande).
export function pngGrandeDePrueba(ancho: number, alto: number): Buffer {
  const firma = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(ancho, 0);
  cabecera.writeUInt32BE(alto, 4);
  cabecera.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB, sin entrelazado
  const fila = Buffer.alloc(1 + ancho * 3, 0x80);
  fila[0] = 0; // filtro None
  const crudo = Buffer.alloc(fila.length * alto);
  for (let y = 0; y < alto; y += 1) fila.copy(crudo, y * fila.length);
  return Buffer.concat([
    firma,
    trozoPng('IHDR', cabecera),
    trozoPng('IDAT', deflateSync(crudo)),
    trozoPng('IEND', Buffer.alloc(0)),
  ]);
}

// Marca dentro del EXIF (como si fuera la ubicacion GPS de la foto): no debe sobrevivir a sharp.
export const MARCA_EXIF = 'GPS-UBICACION-b4rb3rly-91c4e7';

// JPEG valido (jpegDePrueba) con un segmento APP1 Exif tras el SOI: IFD0 con ImageDescription.
export function jpegConExifDePrueba(bytes = 8192): Buffer {
  const texto = Buffer.from(`${MARCA_EXIF}\0`, 'latin1');
  const tiff = Buffer.alloc(26 + texto.length);
  tiff.write('II', 0, 'latin1');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4); // IFD0 en el byte 8
  tiff.writeUInt16LE(1, 8); // una entrada
  tiff.writeUInt16LE(0x010e, 10); // ImageDescription
  tiff.writeUInt16LE(2, 12); // ASCII
  tiff.writeUInt32LE(texto.length, 14);
  tiff.writeUInt32LE(26, 18); // el texto va tras el IFD
  tiff.writeUInt32LE(0, 22); // sin IFD siguiente
  texto.copy(tiff, 26);
  const cuerpo = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const cabecera = Buffer.from([0xff, 0xe1, 0, 0]);
  cabecera.writeUInt16BE(cuerpo.length + 2, 2);
  const base = jpegDePrueba(bytes - cabecera.length - cuerpo.length);
  return Buffer.concat([base.subarray(0, 2), cabecera, cuerpo, base.subarray(2)]);
}

// ---------------------------------------------------------------------------------------------
// Lectura de JPEG

interface Segmento {
  marcador: number;
  datos: Buffer;
}

// Segmentos de la cabecera hasta SOS (sin los datos comprimidos).
export function segmentosJpeg(jpeg: Buffer): Segmento[] {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('No es un JPEG (falta SOI)');
  const segmentos: Segmento[] = [];
  let posicion = 2;
  while (posicion + 4 <= jpeg.length) {
    if (jpeg[posicion] !== 0xff) throw new Error(`JPEG mal formado en el byte ${posicion}`);
    const marcador = jpeg[posicion + 1]!;
    if (marcador === 0xff) {
      posicion += 1; // relleno
      continue;
    }
    const longitud = jpeg.readUInt16BE(posicion + 2);
    segmentos.push({ marcador, datos: jpeg.subarray(posicion + 4, posicion + 2 + longitud) });
    if (marcador === 0xda) break; // SOS
    posicion += 2 + longitud;
  }
  return segmentos;
}

export function dimensionesJpeg(jpeg: Buffer): { ancho: number; alto: number } {
  const sof = segmentosJpeg(jpeg).find(
    ({ marcador }) =>
      marcador >= 0xc0 && marcador <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marcador),
  );
  if (!sof) throw new Error('JPEG sin SOF');
  return { alto: sof.datos.readUInt16BE(1), ancho: sof.datos.readUInt16BE(3) };
}

// Tabla de cuantizacion 0 (luminancia), 64 valores en el orden del archivo (zigzag).
export function tablaLuminanciaJpeg(jpeg: Buffer): number[] {
  for (const { marcador, datos } of segmentosJpeg(jpeg)) {
    if (marcador !== 0xdb) continue;
    let posicion = 0;
    while (posicion < datos.length) {
      const precision = datos[posicion]! >> 4;
      const destino = datos[posicion]! & 0x0f;
      const tamano = precision === 0 ? 1 : 2;
      const valores = Array.from({ length: 64 }, (_, i) =>
        tamano === 1 ? datos[posicion + 1 + i]! : datos.readUInt16BE(posicion + 1 + i * 2),
      );
      if (destino === 0) return valores;
      posicion += 1 + 64 * tamano;
    }
  }
  throw new Error('JPEG sin tabla de luminancia');
}

// Tabla estandar de luminancia (JPEG Anexo K) en zigzag, escalada como libjpeg (jpeg_set_quality).
const LUMINANCIA_ZIGZAG = [
  16, 11, 12, 14, 12, 10, 16, 14, 13, 14, 18, 17, 16, 19, 24, 40, 26, 24, 22, 22, 24, 49, 35, 37,
  29, 40, 58, 51, 61, 60, 57, 51, 56, 55, 64, 72, 92, 78, 64, 68, 87, 69, 55, 56, 80, 109, 81, 87,
  95, 98, 103, 104, 103, 62, 77, 113, 121, 112, 100, 120, 92, 101, 103, 99,
];

export function tablaLuminanciaEsperada(calidad: number): number[] {
  const escala = calidad < 50 ? Math.floor(5000 / calidad) : 200 - calidad * 2;
  return LUMINANCIA_ZIGZAG.map((base) =>
    Math.min(255, Math.max(1, Math.floor((base * escala + 50) / 100))),
  );
}

// Segmentos APP1 (Exif o XMP) y COM: metadatos que sharp debe quitar.
export function metadatosJpeg(jpeg: Buffer): Segmento[] {
  return segmentosJpeg(jpeg).filter(({ marcador }) => marcador === 0xe1 || marcador === 0xfe);
}
