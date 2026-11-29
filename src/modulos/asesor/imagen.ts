// Lectura de la foto del rostro (SEG-13, SEG-14, RN-27): multipart con un solo campo de archivo
// `imagen`, sin otros campos, hasta 5 MB, solo en memoria (memoryStorage: nada a disco ni a
// AlmacenArchivos). El tipo sale de los bytes del archivo, no de la extension ni del tipo declarado.
// Ningun error lleva el contenido del archivo.
import type { Request, Response } from 'express';
import multer from 'multer';

import { ErrorNegocio } from '../../compartido/errores';
import type { TipoImagenAsesor } from '../../compartido/proveedores-ia/proveedor';

export const TAMANO_MAXIMO_IMAGEN = 5 * 1024 * 1024;

const subirImagen = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANO_MAXIMO_IMAGEN, files: 1, fields: 0, parts: 1 },
}).single('imagen');

export interface ImagenRecibida {
  imagen: Buffer;
  tipoMime: TipoImagenAsesor;
}

const FIRMA_JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Bytes magicos: JPEG (FF D8 FF) o PNG (firma de 8 bytes). Cualquier otro contenido: null.
export function tipoPorContenido(imagen: Buffer): TipoImagenAsesor | null {
  if (imagen.subarray(0, FIRMA_JPEG.length).equals(FIRMA_JPEG)) return 'image/jpeg';
  if (imagen.subarray(0, FIRMA_PNG.length).equals(FIRMA_PNG)) return 'image/png';
  return null;
}

function imagenInvalida(mensaje: string): ErrorNegocio {
  return new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa la foto enviada', [
    { campo: 'imagen', mensaje },
  ]);
}

// Mensajes fijos por codigo de multer: nunca se copia el error original.
function mensajeDeMulter(error: unknown): string {
  if (!(error instanceof multer.MulterError)) return 'No pudimos leer el archivo';
  switch (error.code) {
    case 'LIMIT_FILE_SIZE':
      return 'La foto no puede pasar de 5 MB';
    case 'LIMIT_FIELD_COUNT':
    case 'LIMIT_FIELD_KEY':
    case 'LIMIT_FIELD_VALUE':
      return 'Solo se acepta el archivo imagen, sin otros campos';
    default:
      return 'Envía un solo archivo en el campo imagen';
  }
}

export function leerImagen(req: Request, res: Response): Promise<ImagenRecibida> {
  return new Promise((resolver, rechazar) => {
    subirImagen(req, res, (error?: unknown) => {
      if (error) {
        rechazar(imagenInvalida(mensajeDeMulter(error)));
        return;
      }
      const archivo = req.file;
      if (!archivo?.buffer || archivo.buffer.length === 0) {
        rechazar(imagenInvalida('Envía la foto en el campo imagen'));
        return;
      }
      const tipoMime = tipoPorContenido(archivo.buffer);
      if (!tipoMime) {
        rechazar(imagenInvalida('La foto debe ser JPEG o PNG'));
        return;
      }
      resolver({ imagen: archivo.buffer, tipoMime });
    });
  });
}
