// Lectura de una imagen subida (SEG-13, SEG-14): multipart con un solo campo de archivo `imagen`,
// hasta 5 MB, solo en memoria (memoryStorage: nada a disco). La usan las imagenes publicas
// (portada, foto del barbero), la foto de referencia y el asesor (RN-27: la foto del rostro no pasa
// de memoria; quien la recibe decide que hace con ella). El tipo sale de los bytes del archivo, no
// de la extension ni del tipo declarado. Ningun error lleva el contenido del archivo.
import type { Request, Response } from 'express';
import multer from 'multer';

import { ErrorNegocio } from './errores';

export const TAMANO_MAXIMO_IMAGEN = 5 * 1024 * 1024;

export type TipoImagen = 'image/jpeg' | 'image/png';

export interface ImagenRecibida {
  imagen: Buffer;
  tipoMime: TipoImagen;
}

// Manejador de multer con `.single('imagen')`.
export type SubirImagen = ReturnType<ReturnType<typeof multer>['single']>;

const subirImagen: SubirImagen = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANO_MAXIMO_IMAGEN, files: 1, fields: 0, parts: 1 },
}).single('imagen');

const FIRMA_JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Bytes magicos: JPEG (FF D8 FF) o PNG (firma de 8 bytes). Cualquier otro contenido: null.
export function tipoPorContenido(imagen: Buffer): TipoImagen | null {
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

// Corre el multipart; el error de multer se convierte con mensajes fijos.
export function recibirImagen(
  subir: SubirImagen,
  req: Request,
  res: Response,
): Promise<ErrorNegocio | null> {
  return new Promise((resolver) => {
    subir(req, res, (error?: unknown) => {
      resolver(error ? imagenInvalida(mensajeDeMulter(error)) : null);
    });
  });
}

// El archivo ya recibido en req.file: presente, no vacio y JPEG o PNG por contenido.
export function imagenDelArchivo(req: Request): ImagenRecibida {
  const archivo = req.file;
  if (!archivo?.buffer || archivo.buffer.length === 0) {
    throw imagenInvalida('Envía la foto en el campo imagen');
  }
  const tipoMime = tipoPorContenido(archivo.buffer);
  if (!tipoMime) throw imagenInvalida('La foto debe ser JPEG o PNG');
  return { imagen: archivo.buffer, tipoMime };
}

// Multipart con solo el archivo `imagen` (sin otros campos): 5 MB, JPEG o PNG; si no, 422.
export async function leerImagen(req: Request, res: Response): Promise<ImagenRecibida> {
  const error = await recibirImagen(subirImagen, req, res);
  if (error) throw error;
  return imagenDelArchivo(req);
}
