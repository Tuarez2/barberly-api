// Formulario de "Pruebatelo" (IA-10, D-36, D-50, SEG-13, SEG-14, RN-27): multipart con el archivo
// `imagen` y un solo campo de texto (`estilo`), hasta 5 MB, solo en memoria (memoryStorage: nada
// a disco ni a AlmacenArchivos). Lee el cuerpo completo (drenando hasta 10 MB si excede) antes de
// que el controlador evalue reglas de negocio. Ningun error lleva el contenido del archivo.
import type { Request, Response } from 'express';
import multer from 'multer';

import type { ErrorNegocio } from '../../compartido/errores';
import {
  imagenDelArchivo,
  type ImagenRecibida,
  recibirImagenConDrenaje,
  TAMANO_MAXIMO_IMAGEN,
} from '../../compartido/imagen-subida';

// IA-10 (D-50): ademas del archivo, un solo campo de texto corto (estilo de ESTILOS_CORTE).
const subirFormularioPruebatelo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANO_MAXIMO_IMAGEN, files: 1, fields: 1, parts: 2, fieldSize: 100 },
}).single('imagen');

export interface FormularioPruebatelo {
  // true si el cuerpo supero el tope de drenaje (10 MB) y se corto la conexion.
  conexionCortada: boolean;
  // Los campos de texto tal cual llegaron (se validan con Zod en el servicio).
  campos: Record<string, unknown>;
  // Error del multipart (tamano, campos o archivos de mas), si lo hubo.
  errorFormulario: ErrorNegocio | null;
  // El archivo se revisa al final (asesor.md, orden): lanza DATOS_INVALIDOS si no sirve.
  imagen: () => ImagenRecibida;
}

export async function leerFormularioPruebatelo(
  req: Request,
  res: Response,
): Promise<FormularioPruebatelo> {
  const { errorFormulario, conexionCortada } = await recibirImagenConDrenaje(
    subirFormularioPruebatelo,
    req,
    res,
  );
  const campos: Record<string, unknown> = { ...(req.body as Record<string, unknown> | undefined) };
  return {
    conexionCortada,
    campos,
    errorFormulario,
    imagen: () => {
      if (errorFormulario) throw errorFormulario;
      return imagenDelArchivo(req);
    },
  };
}
