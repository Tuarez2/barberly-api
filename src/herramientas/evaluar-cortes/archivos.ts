// Fotos y carpeta de destino de la evaluacion (D-130). RN-27 protege las fotos de los clientes en la
// app; esta herramienta local solo se usa con fotos propias o con permiso, y se borran al terminar.
import { existsSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import sharp from 'sharp';

// Como la app antes de subir la foto (D-76, D-133): hasta 1024 px de ancho sin agrandar y JPEG sin
// metadatos. La herramienta no recorta: se le pasan fotos ya recortadas a cabeza y hombros.
const ANCHO_FOTO = 1024;
const CALIDAD_FOTO = 90;

export async function prepararFoto(ruta: string): Promise<Buffer> {
  return (
    sharp(await readFile(ruta))
      // Aplica la orientacion del EXIF antes de que se pierda con los demas metadatos.
      .rotate()
      .resize({ width: ANCHO_FOTO, withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: CALIDAD_FOTO })
      .toBuffer()
  );
}

// true si la carpeta, exista ya o no, queda dentro de un repositorio de git (siguiendo enlaces).
export async function dentroDeRepositorio(carpeta: string): Promise<boolean> {
  let existente = resolve(carpeta);
  const pendientes: string[] = [];
  while (!existsSync(existente) && dirname(existente) !== existente) {
    pendientes.unshift(basename(existente));
    existente = dirname(existente);
  }
  let actual = join(await realpath(existente), ...pendientes);
  for (;;) {
    if (existsSync(join(actual, '.git'))) return true;
    if (dirname(actual) === actual) return false;
    actual = dirname(actual);
  }
}
