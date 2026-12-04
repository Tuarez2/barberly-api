// Lectura de una imagen subida (SEG-13, SEG-14): multipart con un solo campo de archivo `imagen`,
// hasta 5 MB, solo en memoria (memoryStorage: nada a disco). La usan las imagenes publicas
// (portada, foto del barbero), la foto de referencia y el asesor (RN-27: la foto del rostro no pasa
// de memoria; quien la recibe decide que hace con ella). El tipo sale de los bytes del archivo, no
// de la extension ni del tipo declarado. Ningun error lleva el contenido del archivo.
import type { Request, Response } from 'express';
import multer from 'multer';

import { ErrorNegocio } from './errores';

export const TAMANO_MAXIMO_IMAGEN = 5 * 1024 * 1024;
// Tope maximo de bytes drenados al rechazar un multipart excedido (> 5 MB): si supera 10 MB se
// corta la conexion para evitar abuso sin acumular memoria (asesor.md, T5.11).
export const LIMITE_DRENAJE_MULTIPART = 10 * 1024 * 1024;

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

// RN-27: limpia el buffer en memoria y suelta referencias (siempre en finally).
export function limpiarImagenEnMemoria(req: Request): void {
  if (req.file?.buffer) req.file.buffer.fill(0);
  req.file = undefined;
  req.body = undefined;
}

function cortarConexion(req: Request, res: Response): void {
  limpiarImagenEnMemoria(req);
  req.socket?.destroy();
  if (!res.destroyed) res.destroy();
  if (!req.destroyed) req.destroy();
}

function drenarHastaTope(req: Request, bytesIniciales: number, tope: number): Promise<boolean> {
  if (req.readableEnded || req.complete) return Promise.resolve(bytesIniciales <= tope);
  if (bytesIniciales > tope) return Promise.resolve(false);
  return new Promise((resolver) => {
    let total = bytesIniciales;
    let resuelto = false;
    const terminar = (ok: boolean) => {
      if (resuelto) return;
      resuelto = true;
      req.off('data', alRecibir);
      req.off('end', alTerminar);
      req.off('close', alCerrar);
      req.off('error', alError);
      resolver(ok);
    };
    const alRecibir = (trozo: Buffer | string) => {
      total += typeof trozo === 'string' ? Buffer.byteLength(trozo) : trozo.length;
      if (total > tope) terminar(false);
    };
    const alTerminar = () => terminar(true);
    const alCerrar = () => terminar(req.readableEnded && total <= tope);
    const alError = () => terminar(false);

    req.on('data', alRecibir);
    req.once('end', alTerminar);
    req.once('close', alCerrar);
    req.once('error', alError);
    req.resume();
  });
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

export interface ResultadoRecepcionMultipart {
  errorFormulario: ErrorNegocio | null;
  conexionCortada: boolean;
}

// Lee el multipart completo en memoria antes de que el controlador evalue reglas de negocio
// (evita que Android corte la subida y muestre "Sin conexion"). Si excede 5 MB, drena sin acumular
// RAM hasta LIMITE_DRENAJE_MULTIPART (10 MB); si sigue pasando, corta la conexion.
export async function recibirImagenConDrenaje(
  subir: SubirImagen,
  req: Request,
  res: Response,
): Promise<ResultadoRecepcionMultipart> {
  const largoDeclarado = Number(req.headers['content-length']);
  if (Number.isFinite(largoDeclarado) && largoDeclarado > LIMITE_DRENAJE_MULTIPART) {
    cortarConexion(req, res);
    return { errorFormulario: null, conexionCortada: true };
  }

  const bytesSocketAntes = req.socket?.bytesRead ?? 0;
  const bytesEnBufferAntes = req.readableLength;
  const resultadoMulter = await new Promise<{ error: ErrorNegocio | null; excedioTamano: boolean }>(
    (resolver) => {
      subir(req, res, (error?: unknown) => {
        if (!error) {
          resolver({ error: null, excedioTamano: false });
          return;
        }
        const excedioTamano =
          error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE';
        resolver({ error: imagenInvalida(mensajeDeMulter(error)), excedioTamano });
      });
    },
  );

  if (resultadoMulter.error && req.file?.buffer) {
    req.file.buffer.fill(0);
    req.file = undefined;
  }

  const deltaSocket = Math.max(0, (req.socket?.bytesRead ?? bytesSocketAntes) - bytesSocketAntes);
  const bytesConsumidos = Math.max(
    bytesEnBufferAntes + deltaSocket,
    resultadoMulter.excedioTamano ? TAMANO_MAXIMO_IMAGEN : 0,
  );
  const drenado = await drenarHastaTope(req, bytesConsumidos, LIMITE_DRENAJE_MULTIPART);
  if (!drenado) {
    cortarConexion(req, res);
    return { errorFormulario: null, conexionCortada: true };
  }
  return { errorFormulario: resultadoMulter.error, conexionCortada: false };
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

export interface LecturaImagenCompleta {
  conexionCortada: boolean;
  errorFormulario: ErrorNegocio | null;
  imagen: () => ImagenRecibida;
}

// Lee el multipart completo (solo campo `imagen`, hasta 5 MB, drenando hasta 10 MB si excede) y
// difiere la validacion del archivo hasta que el controlador llame a `imagen()`.
export async function leerImagenCompleta(
  req: Request,
  res: Response,
): Promise<LecturaImagenCompleta> {
  const { errorFormulario, conexionCortada } = await recibirImagenConDrenaje(subirImagen, req, res);
  return {
    conexionCortada,
    errorFormulario,
    imagen: () => {
      if (errorFormulario) throw errorFormulario;
      return imagenDelArchivo(req);
    },
  };
}

// Multipart con solo el archivo `imagen` (sin otros campos): 5 MB, JPEG o PNG; si no, 422.
export async function leerImagen(req: Request, res: Response): Promise<ImagenRecibida> {
  const error = await recibirImagen(subirImagen, req, res);
  if (error) throw error;
  return imagenDelArchivo(req);
}
