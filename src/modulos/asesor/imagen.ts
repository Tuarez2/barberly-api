// Formulario de "Pruebatelo" (IA-10, D-36, D-50, SEG-13, SEG-14, RN-27): multipart con el archivo
// `imagen` y un solo campo de texto (`estilo`), hasta 5 MB, solo en memoria (almacenamientoMemoriaSeguro: nada
// a disco ni a AlmacenArchivos). Lee el cuerpo completo (drenando hasta 10 MB si excede) antes de
// que el controlador evalue reglas de negocio. Ningun error lleva el contenido del archivo.
import type { Request, Response } from 'express';
import multer from 'multer';

import type { ErrorNegocio } from '../../compartido/errores';
import {
  almacenamientoMemoriaSeguro,
  type FormatoFormulario,
  imagenDelArchivo,
  imagenInvalida,
  type ImagenRecibida,
  recibirImagenConDrenaje,
  TAMANO_MAXIMO_IMAGEN,
  tipoPorContenido,
} from '../../compartido/imagen-subida';
import type { FotoAsesorEstilo, RolFotoAsesor } from '../../compartido/proveedores-ia/proveedor';

// IA-10 (D-50): ademas del archivo, un solo campo de texto corto (estilo de ESTILOS_CORTE).
const subirFormularioPruebatelo = multer({
  storage: almacenamientoMemoriaSeguro(),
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
    { plazoMs: PLAZO_LECTURA_ASESOR_MS },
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

// ---------------------------------------------------------------------------------------------
// Fotos del analisis (D-76, RN-27, SEG-14): multipart con los archivos `frente` (obligatorio),
// `perfil` y `nuca` (opcionales), cada uno a lo sumo una vez y de hasta 5 MB, sin campos de texto.
// Cualquier otro campo o archivo, o uno repetido, es DATOS_INVALIDOS. Solo en memoria; el cuerpo
// se drena hasta 20 MB (3 fotos de 5 MB y margen) antes de responder.

export const ROLES_FOTO_ASESOR = [
  'frente',
  'perfil',
  'nuca',
] as const satisfies readonly RolFotoAsesor[];
export const LIMITE_DRENAJE_FOTOS_ASESOR = 20 * 1024 * 1024;
// D-76: plazo para recibir el multipart del asesor (análisis y Pruébatelo). 15 MB a 2 Mbit/s tardan
// ~60 s; las fotos de la app (~200 KB cada una) llegan en uno o dos segundos.
export const PLAZO_LECTURA_ASESOR_MS = 60_000;

const FORMATO_FOTOS: FormatoFormulario = {
  campo: 'fotos',
  soloCampos: 'Solo se aceptan los archivos frente, perfil y nuca, sin otros campos',
  archivos: 'Envía como máximo una foto en cada campo: frente, perfil y nuca',
};

const subirFotosAsesor = multer({
  storage: almacenamientoMemoriaSeguro(),
  limits: {
    fileSize: TAMANO_MAXIMO_IMAGEN,
    files: ROLES_FOTO_ASESOR.length,
    fields: 0,
    parts: ROLES_FOTO_ASESOR.length,
  },
}).fields(ROLES_FOTO_ASESOR.map((rol) => ({ name: rol, maxCount: 1 })));

export interface LecturaFotosAsesor {
  // true si el cuerpo supero el tope de drenaje (20 MB) y se corto la conexion.
  conexionCortada: boolean;
  // Las fotos se revisan al final (asesor.md, orden): lanza DATOS_INVALIDOS si alguna no sirve.
  fotos: () => FotoAsesorEstilo[];
}

export async function leerFotosAsesor(req: Request, res: Response): Promise<LecturaFotosAsesor> {
  const { errorFormulario, conexionCortada } = await recibirImagenConDrenaje(
    subirFotosAsesor,
    req,
    res,
    { tope: LIMITE_DRENAJE_FOTOS_ASESOR, formato: FORMATO_FOTOS, plazoMs: PLAZO_LECTURA_ASESOR_MS },
  );
  return {
    conexionCortada,
    fotos: () => {
      if (errorFormulario) throw errorFormulario;
      const archivos = (req.files ?? {}) as Record<string, Express.Multer.File[] | undefined>;
      const fotos: FotoAsesorEstilo[] = [];
      for (const rol of ROLES_FOTO_ASESOR) {
        const archivo = archivos[rol]?.[0];
        if (!archivo?.buffer || archivo.buffer.length === 0) {
          if (rol === 'frente') throw imagenInvalida('Envía la foto de frente', 'frente');
          if (archivo) throw imagenInvalida('La foto está vacía', rol);
          continue;
        }
        const tipoMime = tipoPorContenido(archivo.buffer);
        if (!tipoMime) throw imagenInvalida('La foto debe ser JPEG o PNG', rol);
        fotos.push({ rol, imagen: archivo.buffer, tipoMime });
      }
      return fotos;
    },
  };
}
