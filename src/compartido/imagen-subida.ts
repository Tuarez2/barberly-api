// Lectura de una imagen subida (SEG-13, SEG-14): multipart con un solo campo de archivo `imagen`,
// hasta 5 MB, solo en memoria (memoryStorage: nada a disco). La usan las imagenes publicas
// (portada, foto del barbero), la foto de referencia y el asesor (RN-27: la foto del rostro no pasa
// de memoria; quien la recibe decide que hace con ella). El tipo sale de los bytes del archivo, no
// de la extension ni del tipo declarado. Ningun error lleva el contenido del archivo.
import type { Request, Response } from 'express';
import multer from 'multer';

import { ErrorNegocio } from './errores';
import { registro } from './registro';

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

// RN-27: trozos de archivos a medio recibir, por peticion, para ponerlos a ceros al limpiar.
const TROZOS_EN_CURSO = Symbol('trozosEnCurso');
type PeticionConTrozos = Request & { [TROZOS_EN_CURSO]?: Buffer[][] };

function ponerTrozosACeros(trozos: Buffer[]): void {
  for (const trozo of trozos) trozo.fill(0);
  trozos.length = 0;
}

// Almacenamiento en memoria para fotos del rostro (RN-27, RN-IA-B). Igual que memoryStorage, pero
// pone a ceros: los trozos al unirlos, los de un archivo que no termino (error, corte o tope) y el
// buffer que multer descarta al abortar (memoryStorage solo hace `delete file.buffer`).
export function almacenamientoMemoriaSeguro(): multer.StorageEngine {
  return {
    _handleFile(req, archivo, cb) {
      const trozos: Buffer[] = [];
      const peticion = req as PeticionConTrozos;
      (peticion[TROZOS_EN_CURSO] ??= []).push(trozos);
      let terminado = false;
      // Como memoryStorage, ante un error del flujo no se llama a cb: multer ya maneja ese error
      // (y la peticion pudo limpiarse antes). Solo se ponen a ceros los trozos recibidos.
      const descartar = () => {
        if (terminado) return;
        terminado = true;
        ponerTrozosACeros(trozos);
      };
      archivo.stream.on('data', (trozo: Buffer) => {
        if (!terminado) trozos.push(trozo);
      });
      archivo.stream.once('error', descartar);
      archivo.stream.once('close', descartar);
      archivo.stream.once('end', () => {
        if (terminado) return;
        terminado = true;
        const buffer = Buffer.concat(trozos);
        ponerTrozosACeros(trozos);
        cb(null, { buffer, size: buffer.length });
      });
    },
    _removeFile(_req, archivo, cb) {
      archivo.buffer?.fill(0);
      delete (archivo as { buffer?: Buffer }).buffer;
      cb(null);
    },
  };
}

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

export function imagenInvalida(mensaje: string, campo = 'imagen'): ErrorNegocio {
  return new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa la foto enviada', [{ campo, mensaje }]);
}

// Como se describe el formulario en los mensajes de error (D-76: el asesor recibe varias fotos).
export interface FormatoFormulario {
  campo: string;
  soloCampos: string;
  archivos: string;
}

const FORMATO_IMAGEN: FormatoFormulario = {
  campo: 'imagen',
  soloCampos: 'Solo se acepta el archivo imagen, sin otros campos',
  archivos: 'Envía un solo archivo en el campo imagen',
};

// Mensajes fijos por codigo de multer: nunca se copia el error original.
function mensajeDeMulter(error: unknown, formato: FormatoFormulario): string {
  if (!(error instanceof multer.MulterError)) return 'No pudimos leer el archivo';
  switch (error.code) {
    case 'LIMIT_FILE_SIZE':
      return 'La foto no puede pasar de 5 MB';
    case 'LIMIT_FIELD_COUNT':
    case 'LIMIT_FIELD_KEY':
    case 'LIMIT_FIELD_VALUE':
      return formato.soloCampos;
    default:
      return formato.archivos;
  }
}

// RN-27: pone a ceros los buffers recibidos (req.file y req.files) sin soltar las referencias.
function ponerArchivosACeros(req: Request): void {
  const peticion = req as PeticionConTrozos;
  for (const trozos of peticion[TROZOS_EN_CURSO] ?? []) ponerTrozosACeros(trozos);
  peticion[TROZOS_EN_CURSO] = undefined;
  if (req.file?.buffer) req.file.buffer.fill(0);
  const archivos = req.files;
  const lista = Array.isArray(archivos) ? archivos : Object.values(archivos ?? {}).flat();
  for (const archivo of lista) archivo.buffer?.fill(0);
}

// RN-27: limpia los buffers en memoria y suelta referencias (siempre en finally).
export function limpiarImagenEnMemoria(req: Request): void {
  ponerArchivosACeros(req);
  req.file = undefined;
  req.files = undefined;
  req.body = undefined;
}

type MotivoCorteMultipart =
  'content_length_excedido' | 'cuerpo_excede_limite_drenaje' | 'plazo_lectura_vencido';

function cortarConexion(
  req: Request,
  res: Response,
  motivo: MotivoCorteMultipart,
  bytesCuerpo: number,
  limiteDrenaje: number,
): void {
  // RN-27: registra solo metadatos de tamano y motivo, nunca la imagen ni el nombre del archivo.
  registro.warn(
    {
      modulo: 'imagen-subida',
      ruta: req.path,
      motivo,
      bytesCuerpo,
      limiteDrenaje,
    },
    'Conexion multipart cortada',
  );
  limpiarImagenEnMemoria(req);
  req.socket?.destroy();
  if (!res.destroyed) res.destroy();
  if (!req.destroyed) req.destroy();
}

function drenarHastaTope(
  req: Request,
  bytesIniciales: number,
  tope: number,
): Promise<{ excedioTope: boolean; bytesTotales: number }> {
  if (bytesIniciales > tope) {
    return Promise.resolve({ excedioTope: true, bytesTotales: bytesIniciales });
  }
  if (req.readableEnded || req.complete || req.destroyed) {
    return Promise.resolve({ excedioTope: false, bytesTotales: bytesIniciales });
  }
  return new Promise((resolver) => {
    let total = bytesIniciales;
    let resuelto = false;
    const terminar = (excedioTope: boolean) => {
      if (resuelto) return;
      resuelto = true;
      req.off('data', alRecibir);
      req.off('end', alTerminar);
      req.off('close', alCerrar);
      req.off('error', alError);
      resolver({ excedioTope, bytesTotales: total });
    };
    const alRecibir = (trozo: Buffer | string) => {
      total += typeof trozo === 'string' ? Buffer.byteLength(trozo) : trozo.length;
      if (total > tope) terminar(true);
    };
    const alTerminar = () => terminar(total > tope);
    // Solo se corta si los bytes reales del cuerpo superan el tope, nunca por un 'close' normal.
    const alCerrar = () => terminar(total > tope);
    const alError = () => terminar(total > tope);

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
      resolver(error ? imagenInvalida(mensajeDeMulter(error, FORMATO_IMAGEN)) : null);
    });
  });
}

export interface ResultadoRecepcionMultipart {
  errorFormulario: ErrorNegocio | null;
  conexionCortada: boolean;
}

// Lee el multipart completo en memoria antes de que el controlador evalue reglas de negocio
// (evita que Android corte la subida y muestre "Sin conexion"). Cuenta los bytes reales del cuerpo
// de esta solicitud (nunca socket.bytesRead, que se comparte en keep-alive): una subida valida
// <= 5 MB nunca corta la conexion; solo se corta si el cuerpo real supera 10 MB.
export async function recibirImagenConDrenaje(
  subir: SubirImagen,
  req: Request,
  res: Response,
  {
    tope = LIMITE_DRENAJE_MULTIPART,
    formato = FORMATO_IMAGEN,
    plazoMs,
  }: { tope?: number; formato?: FormatoFormulario; plazoMs?: number } = {},
): Promise<ResultadoRecepcionMultipart> {
  const largoDeclarado = Number(req.headers['content-length']);
  if (Number.isFinite(largoDeclarado) && largoDeclarado > tope) {
    cortarConexion(req, res, 'content_length_excedido', largoDeclarado, tope);
    return { errorFormulario: null, conexionCortada: true };
  }

  let bytesCuerpo = 0;
  let conexionCortada = false;
  let resuelto = false;
  let finalizarMulter:
    ((resultado: { error: ErrorNegocio | null; cortada: boolean }) => void) | null = null;

  // D-76: plazo para recibir todo el cuerpo. Un cliente lento no retiene su cupo de lectura (ni la
  // memoria ya recibida) hasta el requestTimeout de Node: al vencer se corta y el cupo se libera.
  const temporizador = plazoMs
    ? setTimeout(() => {
        if (conexionCortada) return;
        conexionCortada = true;
        cortarConexion(req, res, 'plazo_lectura_vencido', bytesCuerpo, tope);
        finalizarMulter?.({ error: null, cortada: true });
      }, plazoMs)
    : null;
  try {
    return await recibirDentroDelPlazo();
  } finally {
    if (temporizador) clearTimeout(temporizador);
  }

  async function recibirDentroDelPlazo(): Promise<ResultadoRecepcionMultipart> {
    const resultadoMulter = await new Promise<{ error: ErrorNegocio | null; cortada: boolean }>(
      (resolver) => {
        const finalizar = (resultado: { error: ErrorNegocio | null; cortada: boolean }) => {
          if (resuelto) return;
          resuelto = true;
          req.off('data', contarBytes);
          resolver(resultado);
        };
        finalizarMulter = finalizar;

        const contarBytes = (trozo: Buffer | string) => {
          bytesCuerpo += typeof trozo === 'string' ? Buffer.byteLength(trozo) : trozo.length;
          if (bytesCuerpo > tope && !conexionCortada) {
            conexionCortada = true;
            cortarConexion(req, res, 'cuerpo_excede_limite_drenaje', bytesCuerpo, tope);
            finalizar({ error: null, cortada: true });
          }
        };

        subir(req, res, (error?: unknown) => {
          if (conexionCortada) return;
          finalizar({
            error: error ? imagenInvalida(mensajeDeMulter(error, formato), formato.campo) : null,
            cortada: false,
          });
        });

        // pipe(busboy) dentro de multer difiere la lectura a nextTick: adjuntar aqui recibe todos
        // los trozos del cuerpo de esta solicitud sin perder los ya presentes en el buffer de req.
        if (!resuelto) req.on('data', contarBytes);
      },
    );

    if (resultadoMulter.cortada) {
      return { errorFormulario: null, conexionCortada: true };
    }

    if (resultadoMulter.error) {
      ponerArchivosACeros(req);
      req.file = undefined;
      req.files = undefined;
    }

    // Si quedo algun tramo final (p. ej. cierre chunked 0\r\n\r\n), se drena hasta el tope.
    const drenaje = await drenarHastaTope(req, bytesCuerpo, tope);
    if (conexionCortada) return { errorFormulario: null, conexionCortada: true };
    if (drenaje.excedioTope) {
      cortarConexion(req, res, 'cuerpo_excede_limite_drenaje', drenaje.bytesTotales, tope);
      return { errorFormulario: null, conexionCortada: true };
    }
    return { errorFormulario: resultadoMulter.error, conexionCortada: false };
  }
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

// ---------------------------------------------------------------------------------------------
// Lecturas multipart simultaneas (D-76): cada lectura del asesor puede guardar hasta 15 MB en
// memoria antes de revisar consentimiento, limite o consulta en curso. Se limitan por usuario y en
// total; la que sobra se drena sin guardar nada y responde DEMASIADAS_SOLICITUDES 429 (asi Android
// recibe el error real y no un corte de conexion). En memoria: vale para una instancia, como
// RN-IA-C y los limites de tasa. Cada lectura puede ocupar ~45 MB en el peor caso (15 MB de fotos,
// su copia en base64 y la solicitud a Gemini) hasta que termina la consulta: 10 en total acotan el
// pico a ~450 MB. La app envía fotos de hasta 1024 px (D-133, menos de 1 MB cada una), así que el uso
// normal queda muy lejos.
export const LECTURAS_POR_USUARIO = 2;
export const LECTURAS_EN_TOTAL = 10;

const lecturasPorUsuario = new Map<string, number>();
let lecturasEnTotal = 0;

// Devuelve la funcion que libera el cupo, o null si no hay cupo para ese usuario o en total.
export function reservarLecturaMultipart(usuarioId: string): (() => void) | null {
  const delUsuario = lecturasPorUsuario.get(usuarioId) ?? 0;
  if (delUsuario >= LECTURAS_POR_USUARIO || lecturasEnTotal >= LECTURAS_EN_TOTAL) return null;
  lecturasPorUsuario.set(usuarioId, delUsuario + 1);
  lecturasEnTotal += 1;
  let liberada = false;
  return () => {
    if (liberada) return;
    liberada = true;
    lecturasEnTotal -= 1;
    const restantes = (lecturasPorUsuario.get(usuarioId) ?? 1) - 1;
    if (restantes > 0) lecturasPorUsuario.set(usuarioId, restantes);
    else lecturasPorUsuario.delete(usuarioId);
  };
}

// Toma un cupo de lectura. Sin cupo: drena el cuerpo sin guardarlo (hasta `tope`) y lanza 429; si
// el cuerpo pasa del tope, corta la conexion y devuelve null.
export async function ocuparLecturaMultipart(
  req: Request,
  res: Response,
  usuarioId: string,
  tope: number,
): Promise<(() => void) | null> {
  const liberar = reservarLecturaMultipart(usuarioId);
  if (liberar) return liberar;
  const largoDeclarado = Number(req.headers['content-length']);
  if (Number.isFinite(largoDeclarado) && largoDeclarado > tope) {
    cortarConexion(req, res, 'content_length_excedido', largoDeclarado, tope);
    return null;
  }
  const drenaje = await drenarHastaTope(req, 0, tope);
  if (drenaje.excedioTope) {
    cortarConexion(req, res, 'cuerpo_excede_limite_drenaje', drenaje.bytesTotales, tope);
    return null;
  }
  throw new ErrorNegocio(
    'DEMASIADAS_SOLICITUDES',
    429,
    'Ya tienes fotos subiéndose al asesor. Espera a que termine.',
  );
}
