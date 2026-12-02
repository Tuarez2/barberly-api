// Formulario de "Pruebatelo" (IA-10, D-36, SEG-13, SEG-14, RN-27): multipart con el archivo
// `imagen` y un solo campo de texto (`servicioId`), hasta 5 MB, solo en memoria (memoryStorage: nada
// a disco ni a AlmacenArchivos). La lectura de la foto sola (POST asesor-estilo) es leerImagen de
// compartido/imagen-subida, con las mismas reglas. Ningun error lleva el contenido del archivo.
import type { Request, Response } from 'express';
import multer from 'multer';

import type { ErrorNegocio } from '../../compartido/errores';
import {
  imagenDelArchivo,
  type ImagenRecibida,
  recibirImagen,
  TAMANO_MAXIMO_IMAGEN,
} from '../../compartido/imagen-subida';

// IA-10 (D-36): ademas del archivo, un solo campo de texto corto (servicioId).
const subirFormularioPruebatelo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANO_MAXIMO_IMAGEN, files: 1, fields: 1, parts: 2, fieldSize: 100 },
}).single('imagen');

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
  const errorFormulario = await recibirImagen(subirFormularioPruebatelo, req, res);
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
