// Imágenes de la semilla de demostración (D-132). Portadas y retratos salen de los archivos que
// indica prisma/semilla-imagenes/asignacion-demo.json; el portafolio, de portafolio/<código>/. Todo se
// recomprime como las subidas reales (sin EXIF ni XMP) y nunca se agranda. Sin carpeta de imágenes,
// portadas y retratos se generan y el portafolio queda vacío. Nunca se usa la carpeta asesor/.
import { readdir, readFile, realpath } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';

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
}): Promise<Buffer> {
  const { titulo, subtitulo, tamano } = opciones;
  const indice = hashTexto(`${titulo}-${subtitulo}`);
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

export interface FotoDisponible {
  // Ruta relativa a la carpeta de imágenes.
  ruta: string;
  pixeles: number;
}

export interface ProveedorImagenesDemo {
  // Portada o retrato: el archivo asignado; si falta o no se puede leer, una imagen generada.
  obtener(opciones: { archivo?: string; titulo: string; subtitulo: string }): Promise<Buffer>;
  // Fotos de un corte, de mayor a menor resolución.
  fotosDe(codigo: string): Promise<FotoDisponible[]>;
  // null si el archivo no se puede leer (queda el aviso).
  leer(ruta: string): Promise<Buffer | null>;
  asignacion(): Promise<Map<string, { portada: string | null; barberos: string[] }>>;
  avisos: string[];
}

export function crearProveedorImagenesDemo(opciones: {
  carpetaBase?: string;
  tamanoImagen: number;
}): ProveedorImagenesDemo {
  const carpetaBase = resolve(opciones.carpetaBase ?? 'prisma/semilla-imagenes');
  const tamano = opciones.tamanoImagen;
  const porCodigo = new Map<string, FotoDisponible[]>();
  const generadas = new Map<string, Buffer>();
  const avisos: string[] = [];

  // Una ruta de la asignación no puede salir de la carpeta de imágenes ni usar asesor/.
  function rutaSegura(relativa: string): string | null {
    const absoluta = resolve(carpetaBase, relativa);
    if (!absoluta.startsWith(carpetaBase + sep)) return null;
    if (absoluta.slice(carpetaBase.length + 1).startsWith(`asesor${sep}`)) return null;
    return absoluta;
  }

  async function leer(ruta: string): Promise<Buffer | null> {
    const absoluta = rutaSegura(ruta);
    if (!absoluta) return null;
    try {
      // Un enlace simbólico tampoco puede sacar la lectura de la carpeta ni llevarla a asesor/.
      const destino = await realpath(absoluta);
      if (rutaSegura(relative(await realpath(carpetaBase), destino)) === null) return null;
      return await sharp(await readFile(destino), {
        failOn: 'none',
        limitInputPixels: PIXELES_MAXIMOS,
      })
        .rotate()
        .resize({ width: tamano, height: tamano, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 80 })
        .toBuffer();
    } catch (error) {
      // Un archivo que no existe no es un aviso: la carpeta es opcional.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        avisos.push(`No se pudo leer o procesar la imagen "${ruta}".`);
      }
      return null;
    }
  }

  return {
    avisos,
    leer,
    async obtener({ archivo, titulo, subtitulo }) {
      const foto = archivo ? await leer(archivo) : null;
      if (foto) return foto;
      const clave = `${titulo}|${subtitulo}`;
      const previa = generadas.get(clave);
      if (previa) return previa;
      const generada = await generarImagenDemo({ titulo, subtitulo, tamano });
      generadas.set(clave, generada);
      return generada;
    },
    async fotosDe(codigo) {
      const guardadas = porCodigo.get(codigo);
      if (guardadas) return guardadas;
      let nombres: string[] = [];
      try {
        const entradas = await readdir(join(carpetaBase, 'portafolio', codigo), {
          withFileTypes: true,
        });
        nombres = entradas
          .filter((e) => e.isFile() && EXTENSIONES_VALIDAS.has(extname(e.name).toLowerCase()))
          .map((e) => e.name)
          .sort();
      } catch {
        // Sin carpeta para ese corte.
      }
      const fotos: FotoDisponible[] = [];
      for (const nombre of nombres) {
        const ruta = `portafolio/${codigo}/${nombre}`;
        try {
          const { width = 0, height = 0 } = await sharp(join(carpetaBase, ruta)).metadata();
          fotos.push({ ruta, pixeles: width * height });
        } catch {
          avisos.push(`No se pudo leer o procesar la imagen "${ruta}".`);
        }
      }
      fotos.sort((a, b) => b.pixeles - a.pixeles || a.ruta.localeCompare(b.ruta));
      porCodigo.set(codigo, fotos);
      return fotos;
    },
    async asignacion() {
      const mapa = new Map<string, { portada: string | null; barberos: string[] }>();
      try {
        const datos = JSON.parse(
          await readFile(join(carpetaBase, 'asignacion-demo.json'), 'utf8'),
        ) as { barberias?: { alias?: unknown; portada?: unknown; barberos?: unknown }[] };
        for (const fila of datos.barberias ?? []) {
          if (typeof fila.alias !== 'string') continue;
          mapa.set(fila.alias, {
            portada: typeof fila.portada === 'string' ? fila.portada : null,
            barberos: Array.isArray(fila.barberos)
              ? fila.barberos.filter((r): r is string => typeof r === 'string')
              : [],
          });
        }
      } catch {
        // Sin asignación: todo se genera.
      }
      return mapa;
    },
  };
}
