// Generación y carga opcional de imágenes para la semilla de demostración (chore/semilla-demo).
// Por defecto genera imágenes JPEG con sharp sin internet (1024 px en uso real, parametrizable
// para pruebas). Si existen fotos .jpg/.jpeg/.png en prisma/semilla-imagenes/{portadas,barberos,
// portafolio/<estilo>}/, las rota y recomprime igual que las subidas reales (sin EXIF/XMP).
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

import sharp from 'sharp';

const EXTENSIONES_VALIDAS = new Set(['.jpg', '.jpeg', '.png']);
const PIXELES_MAXIMOS = 40_000_000;

const PALETA_FONDOS = [
  '#1C1917',
  '#292524',
  '#1E293B',
  '#3B2618',
  '#1F3A3D',
  '#2E1F3B',
  '#3A1F28',
  '#233528',
  '#3F2E1D',
  '#1B2A41',
];

const PALETA_ACENTOS = ['#C9973E', '#D4A359', '#E0B06A', '#B88635', '#C58F4B'];

function escaparXml(texto: string): string {
  return texto
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function hashTexto(texto: string): number {
  let hash = 0;
  for (let i = 0; i < texto.length; i += 1) {
    hash = (hash * 31 + texto.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export async function generarImagenDemo(opciones: {
  titulo: string;
  subtitulo: string;
  tamano: number;
  semillaColor?: string;
}): Promise<Buffer> {
  const { titulo, subtitulo, tamano } = opciones;
  const indice = hashTexto(opciones.semillaColor ?? `${titulo}-${subtitulo}`);
  const fondo = PALETA_FONDOS[indice % PALETA_FONDOS.length] ?? '#1C1917';
  const acento = PALETA_ACENTOS[indice % PALETA_ACENTOS.length] ?? '#C9973E';

  const fuenteTitulo = Math.max(10, Math.round(tamano * 0.068));
  const fuenteSub = Math.max(8, Math.round(tamano * 0.036));
  const borde = Math.max(2, Math.round(tamano * 0.035));
  const anchoLinea = Math.max(12, Math.round(tamano * 0.16));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tamano}" height="${tamano}" viewBox="0 0 ${tamano} ${tamano}">
  <rect width="100%" height="100%" fill="${fondo}" />
  <rect x="${borde}" y="${borde}" width="${tamano - borde * 2}" height="${tamano - borde * 2}" rx="${Math.round(tamano * 0.03)}" fill="none" stroke="${acento}" stroke-width="${Math.max(1, Math.round(tamano * 0.004))}" opacity="0.55" />
  <text x="50%" y="44%" text-anchor="middle" dominant-baseline="middle" fill="#FAF8F5" font-family="sans-serif" font-weight="700" font-size="${fuenteTitulo}">${escaparXml(titulo)}</text>
  <rect x="${Math.round((tamano - anchoLinea) / 2)}" y="${Math.round(tamano * 0.51)}" width="${anchoLinea}" height="${Math.max(1, Math.round(tamano * 0.004))}" fill="${acento}" />
  <text x="50%" y="59%" text-anchor="middle" dominant-baseline="middle" fill="${acento}" font-family="sans-serif" font-weight="500" font-size="${fuenteSub}">${escaparXml(subtitulo)}</text>
</svg>`;

  return sharp(Buffer.from(svg))
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 80 })
    .toBuffer();
}

async function recomprimirImagen(contenido: Buffer, tamano: number): Promise<Buffer> {
  return sharp(contenido, { failOn: 'none', limitInputPixels: PIXELES_MAXIMOS })
    .rotate()
    .resize({ width: tamano, height: tamano, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 80 })
    .toBuffer();
}

async function listarImagenesEnCarpeta(rutaCarpeta: string): Promise<string[]> {
  try {
    const entradas = await readdir(rutaCarpeta, { withFileTypes: true });
    return entradas
      .filter((entrada) => {
        if (!entrada.isFile()) return false;
        const ext = extname(entrada.name).toLowerCase();
        return EXTENSIONES_VALIDAS.has(ext);
      })
      .map((entrada) => join(rutaCarpeta, entrada.name))
      .sort();
  } catch {
    return [];
  }
}

export interface ProveedorImagenesDemo {
  obtener(opciones: {
    subcarpeta: string;
    titulo: string;
    subtitulo: string;
    semillaColor?: string;
  }): Promise<Buffer>;
  obtenerFoto(subcarpeta: string): Promise<Buffer | null>;
  avisos: string[];
}

export function crearProveedorImagenesDemo(opciones: {
  carpetaBase?: string;
  tamanoImagen: number;
}): ProveedorImagenesDemo {
  const carpetaBase = opciones.carpetaBase ?? resolve(process.cwd(), 'prisma/semilla-imagenes');
  const tamano = opciones.tamanoImagen;
  const cacheCarpetas = new Map<string, string[]>();
  const indicesRotacion = new Map<string, number>();
  const cacheGeneradas = new Map<string, Buffer>();
  const avisos: string[] = [];

  async function archivosDe(subcarpeta: string): Promise<string[]> {
    const existente = cacheCarpetas.get(subcarpeta);
    if (existente) return existente;
    const encontrados = await listarImagenesEnCarpeta(join(carpetaBase, subcarpeta));
    cacheCarpetas.set(subcarpeta, encontrados);
    return encontrados;
  }

  async function obtenerFoto(subcarpeta: string): Promise<Buffer | null> {
    const archivos = await archivosDe(subcarpeta);
    if (archivos.length === 0) return null;
    const inicio = indicesRotacion.get(subcarpeta) ?? 0;
    indicesRotacion.set(subcarpeta, inicio + 1);
    const ruta = archivos[inicio % archivos.length]!;
    try {
      return await recomprimirImagen(await readFile(ruta), tamano);
    } catch {
      avisos.push(
        `No se pudo leer o procesar la imagen "${subcarpeta}/${ruta.split('/').pop() ?? ''}".`,
      );
      return null;
    }
  }

  return {
    avisos,
    obtenerFoto,
    async obtener({ subcarpeta, titulo, subtitulo, semillaColor }) {
      const foto = await obtenerFoto(subcarpeta);
      if (foto) return foto;

      const claveCache = `${tamano}|${titulo}|${subtitulo}|${semillaColor ?? ''}`;
      const generadaPrevia = cacheGeneradas.get(claveCache);
      if (generadaPrevia) return generadaPrevia;

      const generada = await generarImagenDemo({
        titulo,
        subtitulo,
        tamano,
        semillaColor,
      });
      cacheGeneradas.set(claveCache, generada);
      return generada;
    },
  };
}
