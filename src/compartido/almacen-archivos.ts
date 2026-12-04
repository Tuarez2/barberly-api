// AlmacenArchivos (§8.7, skill almacen-archivos): imagenes subidas (foto de referencia de la cita,
// portada de la barberia, foto del barbero). Nunca la foto del rostro del asesor (RN-27).
// - AlmacenMemoria: pruebas (ALMACEN_TIPO=memoria). Nada a disco ni a S3.
// - AlmacenLocal: desarrollo (ALMACEN_TIPO=local), carpeta almacen/ (ignorada en git), servida por
//   GET /api/v1/almacen/* (rutas-almacen.ts). urlTemporal lleva vencimiento y firma HMAC.
// - S3 (produccion): aun no implementado; ALMACEN_TIPO=s3 falla al usar el almacen.
// La firma usa una clave derivada de JWT_SECRETO: no hace falta otra variable de entorno.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { configuracion } from './configuracion';
import { ahora } from './reloj';

export interface AlmacenArchivos {
  guardar(clave: string, contenido: Buffer, tipoMime: string): Promise<void>;
  urlPublica(clave: string): string;
  urlTemporal(clave: string, segundos: number): Promise<string>;
  // Sin error si la clave no existe.
  eliminar(clave: string): Promise<void>;
  listar(prefijo: string): Promise<string[]>;
}

export const RUTA_ALMACEN = '/api/v1/almacen';

// Prefijos privados: solo se sirven con urlTemporal (firma y vencimiento vigentes).
// citas/: fotos de referencia (RN-31). usuarios/: fotos de perfil (dato personal, D-56).
const PREFIJOS_PRIVADOS = ['citas/', 'usuarios/'];

export function esClavePrivada(clave: string): boolean {
  return PREFIJOS_PRIVADOS.some((prefijo) => clave.startsWith(prefijo));
}

// Segmentos de letras, numeros, punto, guion y guion bajo; sin "." ni ".." ni segmentos vacios.
const SEGMENTO = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

export function esClaveValida(clave: string): boolean {
  const segmentos = clave.split('/');
  return segmentos.every((segmento) => SEGMENTO.test(segmento) && !/^\.+$/.test(segmento));
}

function exigirClave(clave: string): void {
  if (!esClaveValida(clave)) throw new Error('Clave de archivo no valida');
}

function rutaUrl(clave: string): string {
  return `${RUTA_ALMACEN}/${clave.split('/').map(encodeURIComponent).join('/')}`;
}

// ---------------------------------------------------------------------------------------------
// Firma de las URL temporales

const claveFirma = createHmac('sha256', configuracion.JWT_SECRETO)
  .update('barberly:almacen-archivos:url-temporal')
  .digest();

function firmar(clave: string, vence: number): string {
  return createHmac('sha256', claveFirma).update(`${clave}\n${vence}`).digest('base64url');
}

function urlFirmada(clave: string, segundos: number): string {
  const vence = Math.floor(ahora().getTime() / 1000) + Math.max(1, Math.floor(segundos));
  return `${rutaUrl(clave)}?vence=${vence}&firma=${firmar(clave, vence)}`;
}

// true si la firma corresponde a la clave y el vencimiento (segundos UNIX) no ha pasado.
export function firmaVigente(clave: string, vence: unknown, firma: unknown): boolean {
  if (typeof vence !== 'string' || typeof firma !== 'string' || !/^\d{1,12}$/.test(vence)) {
    return false;
  }
  const segundos = Number(vence);
  if (segundos * 1000 <= ahora().getTime()) return false;
  const esperada = Buffer.from(firmar(clave, segundos));
  const recibida = Buffer.from(firma);
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida);
}

// ---------------------------------------------------------------------------------------------
// Memoria (pruebas)

export class AlmacenMemoria implements AlmacenArchivos {
  private readonly archivos = new Map<string, { contenido: Buffer; tipoMime: string }>();

  guardar(clave: string, contenido: Buffer, tipoMime: string): Promise<void> {
    exigirClave(clave);
    this.archivos.set(clave, { contenido: Buffer.from(contenido), tipoMime });
    return Promise.resolve();
  }

  urlPublica(clave: string): string {
    return rutaUrl(clave);
  }

  urlTemporal(clave: string, segundos: number): Promise<string> {
    return Promise.resolve(urlFirmada(clave, segundos));
  }

  eliminar(clave: string): Promise<void> {
    this.archivos.delete(clave);
    return Promise.resolve();
  }

  listar(prefijo: string): Promise<string[]> {
    return Promise.resolve(
      [...this.archivos.keys()].filter((clave) => clave.startsWith(prefijo)).sort(),
    );
  }
}

// ---------------------------------------------------------------------------------------------
// Local (desarrollo): carpeta almacen/ en el directorio de trabajo

export class AlmacenLocal implements AlmacenArchivos {
  readonly carpeta: string;

  constructor(carpeta = resolve(process.cwd(), 'almacen')) {
    this.carpeta = carpeta;
  }

  // Ruta en disco de una clave valida, siempre dentro de la carpeta; null si no es valida.
  rutaDe(clave: string): string | null {
    if (!esClaveValida(clave)) return null;
    const ruta = resolve(this.carpeta, ...clave.split('/'));
    return ruta.startsWith(this.carpeta + sep) ? ruta : null;
  }

  private exigirRuta(clave: string): string {
    const ruta = this.rutaDe(clave);
    if (ruta === null) throw new Error('Clave de archivo no valida');
    return ruta;
  }

  async guardar(clave: string, contenido: Buffer): Promise<void> {
    const ruta = this.exigirRuta(clave);
    await mkdir(dirname(ruta), { recursive: true });
    await writeFile(ruta, contenido);
  }

  urlPublica(clave: string): string {
    return rutaUrl(clave);
  }

  urlTemporal(clave: string, segundos: number): Promise<string> {
    return Promise.resolve(urlFirmada(clave, segundos));
  }

  async eliminar(clave: string): Promise<void> {
    await rm(this.exigirRuta(clave), { force: true });
  }

  async listar(prefijo: string): Promise<string[]> {
    let entradas: string[];
    try {
      entradas = await readdir(this.carpeta, { recursive: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    const claves: string[] = [];
    for (const entrada of entradas) {
      const clave = relative(this.carpeta, join(this.carpeta, entrada)).split(sep).join('/');
      if (clave.startsWith(prefijo) && esClaveValida(clave) && /\.[a-z]+$/.test(clave)) {
        claves.push(clave);
      }
    }
    return claves.sort();
  }

  // Contenido de la clave o null si no existe (lo usa GET /api/v1/almacen/*).
  async leer(clave: string): Promise<Buffer | null> {
    const ruta = this.rutaDe(clave);
    if (ruta === null) return null;
    try {
      return await readFile(ruta);
    } catch (error) {
      const codigo = (error as NodeJS.ErrnoException).code;
      if (codigo === 'ENOENT' || codigo === 'EISDIR' || codigo === 'ENOTDIR') return null;
      throw error;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Eleccion segun ALMACEN_TIPO (se revisa en cada llamada; las pruebas fijan un doble)

let memoria: AlmacenMemoria | null = null;
let local: AlmacenLocal | null = null;

function almacenPorDefecto(): AlmacenArchivos {
  switch (configuracion.ALMACEN_TIPO) {
    case 'memoria':
      memoria ??= new AlmacenMemoria();
      return memoria;
    case 'local':
      local ??= new AlmacenLocal();
      return local;
    case 's3':
      throw new Error('ALMACEN_TIPO=s3 aun no esta implementado');
  }
}

let almacenFijado: AlmacenArchivos | null = null;

export function almacenArchivos(): AlmacenArchivos {
  return almacenFijado ?? almacenPorDefecto();
}

export function fijarAlmacenArchivos(almacen: AlmacenArchivos): void {
  almacenFijado = almacen;
}

export function restaurarAlmacenArchivos(): void {
  almacenFijado = null;
}
