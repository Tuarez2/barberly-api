// Lectura de la foto del rostro (SEG-13, SEG-14, RN-27): multipart con un solo campo de archivo
// `imagen`, sin otros campos (en "Pruebatelo", solo `servicioId`), hasta 5 MB, solo en memoria (memoryStorage: nada a disco ni a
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

// IA-10 (D-36): ademas del archivo, un solo campo de texto corto (servicioId).
const subirFormularioPruebatelo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANO_MAXIMO_IMAGEN, files: 1, fields: 1, parts: 2, fieldSize: 100 },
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

// El error de multer se convierte con mensajes fijos; nunca se copia el original.
function recibir(
  subir: typeof subirImagen,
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
function imagenDelArchivo(req: Request): ImagenRecibida {
  const archivo = req.file;
  if (!archivo?.buffer || archivo.buffer.length === 0) {
    throw imagenInvalida('Envía la foto en el campo imagen');
  }
  const tipoMime = tipoPorContenido(archivo.buffer);
  if (!tipoMime) throw imagenInvalida('La foto debe ser JPEG o PNG');
  return { imagen: archivo.buffer, tipoMime };
}

export async function leerImagen(req: Request, res: Response): Promise<ImagenRecibida> {
  const error = await recibir(subirImagen, req, res);
  if (error) throw error;
  return imagenDelArchivo(req);
}

export interface FormularioPruebatelo {
  // Los campos de texto tal cual llegaron (se validan con Zod en el servicio).
  campos: Record<string, unknown>;
  // Error del multipart (tamano, campos o archivos de mas), si lo hubo.
  errorFormulario: ErrorNegocio | null;
  // El archivo se revisa al final (asesor.md, orden): lanza DATOS_INVALIDOS si no sirve.
  imagen: () => ImagenRecibida;
}

// IA-10: servicioId viaja en el cuerpo, asi que el multipart se lee (en memoria) antes de revisar
// el servicio, el consentimiento y el limite; el archivo se valida despues de ellos.
export async function leerFormularioPruebatelo(
  req: Request,
  res: Response,
): Promise<FormularioPruebatelo> {
  const errorFormulario = await recibir(subirFormularioPruebatelo, req, res);
  const campos: Record<string, unknown> = { ...(req.body as Record<string, unknown> | undefined) };
  return {
    campos,
    errorFormulario,
    imagen: () => {
      if (errorFormulario) throw errorFormulario;
      return imagenDelArchivo(req);
    },
  };
}
