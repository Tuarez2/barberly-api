import type { Request, Response } from 'express';
import multer from 'multer';

import type { RespuestaExito } from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import {
  almacenamientoMemoriaSeguro,
  imagenDelArchivo,
  LIMITE_DRENAJE_MULTIPART,
  limpiarImagenEnMemoria,
  ocuparLecturaMultipart,
  recibirImagenConDrenaje,
  TAMANO_MAXIMO_IMAGEN,
  type SubirImagen,
} from '../../compartido/imagen-subida';
import { PLAZO_LECTURA_ASESOR_MS } from '../asesor/imagen';
import {
  esquemaSubidaPortafolio,
  type AnalisisFotoPortafolio,
  type ConsultaPortafolio,
  type EntradaEditarFotoPortafolio,
  type EntradaEliminarFotosPortafolio,
  type FotoPortafolio,
  type RespuestaPortafolio,
} from './esquemas';
import * as servicio from './servicio';

// Multipart para portafolio: 1 archivo `imagen` (<= 5 MB) y hasta 3 campos de texto
// (`estilo`, `descripcion`, `consentimiento`). Drena hasta 10 MB como las demas subidas.
const subirMultipartPortafolio: SubirImagen = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: TAMANO_MAXIMO_IMAGEN,
    files: 1,
    fields: 3,
    parts: 4,
    fieldSize: 2048,
  },
}).single('imagen');

// D-77, RN-27: mismo manejo de memoria de E4B.K para analizar la foto sin guardarla: solo archivo
// `imagen` (<= 5 MB), almacenamientoMemoriaSeguro() que pone trozos y buffers a ceros al terminar.
const subirImagenAnalisisPortafolio: SubirImagen = multer({
  storage: almacenamientoMemoriaSeguro(),
  limits: {
    fileSize: TAMANO_MAXIMO_IMAGEN,
    files: 1,
    fields: 0,
    parts: 1,
  },
}).single('imagen');

function contextoDe(req: Request): servicio.ContextoPortafolio {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  if (!req.contextoBarberia) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso');
  }
  return { usuarioId: req.usuario.id, ...req.contextoBarberia };
}

function usuarioDe(req: Request): string {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  return req.usuario.id;
}

function parametroRuta(req: Request, nombre: string): string {
  const valor = req.params[nombre];
  return typeof valor === 'string' ? valor : '';
}

function validarCamposSubida(cuerpo: unknown) {
  const resultado = esquemaSubidaPortafolio.safeParse(cuerpo ?? {});
  if (!resultado.success) {
    const detalles = resultado.error.issues.map((problema) => ({
      campo: problema.path.join('.') || 'cuerpo',
      mensaje: problema.message,
    }));
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', detalles);
  }
  return resultado.data;
}

// POST /barberias/:id/barberos/:perfilId/portafolio/analizar (D-77, RN-27).
// Solo memoria (almacenamientoMemoriaSeguro), tope de lecturas simultaneas, plazo de 60 s y
// buffers puestos a ceros en finally. Nunca guarda la imagen ni la registra en logs.
export async function analizarFoto(
  req: Request,
  res: Response<RespuestaExito<AnalisisFotoPortafolio>>,
): Promise<void> {
  const contexto = contextoDe(req);
  let liberarLectura: (() => void) | null = null;
  try {
    liberarLectura = await ocuparLecturaMultipart(
      req,
      res,
      contexto.usuarioId,
      LIMITE_DRENAJE_MULTIPART,
    );
    if (!liberarLectura) return;

    const { errorFormulario, conexionCortada } = await recibirImagenConDrenaje(
      subirImagenAnalisisPortafolio,
      req,
      res,
      { plazoMs: PLAZO_LECTURA_ASESOR_MS },
    );
    if (conexionCortada) return;

    await servicio.perfilAutorizadoParaAnalisis(contexto, parametroRuta(req, 'perfilId'));
    if (errorFormulario) throw errorFormulario;

    const { imagen, tipoMime } = imagenDelArchivo(req);
    const datos = await servicio.analizarFotoPortafolio(contexto, imagen, tipoMime);
    res.status(200).json({ datos });
  } finally {
    liberarLectura?.();
    limpiarImagenEnMemoria(req);
  }
}

// POST /barberias/:id/barberos/:perfilId/portafolio (D-74, solo barbero dueno).
// Lee el multipart completo con drenaje antes de responder errores para evitar resets en Android.
export async function subirFoto(
  req: Request,
  res: Response<RespuestaExito<FotoPortafolio>>,
): Promise<void> {
  const contexto = contextoDe(req);
  try {
    const { errorFormulario, conexionCortada } = await recibirImagenConDrenaje(
      subirMultipartPortafolio,
      req,
      res,
    );
    if (conexionCortada) return;

    const perfilId = await servicio.perfilPropioDeBarbero(contexto, parametroRuta(req, 'perfilId'));
    if (errorFormulario) throw errorFormulario;

    const entrada = validarCamposSubida(req.body);
    const { imagen } = imagenDelArchivo(req);
    const datos = await servicio.subirFoto(contexto, perfilId, entrada, imagen);
    res.status(201).json({ datos });
  } finally {
    limpiarImagenEnMemoria(req);
  }
}

// GET /barberias/:id/barberos/:perfilId/portafolio (D-74).
export async function listarPortafolio(
  req: Request,
  res: Response<RespuestaPortafolio>,
): Promise<void> {
  const respuesta = await servicio.listarPortafolio(
    parametroRuta(req, 'id'),
    parametroRuta(req, 'perfilId'),
    usuarioDe(req),
    req.validado as ConsultaPortafolio,
  );
  res.status(200).json(respuesta);
}

export async function editarFoto(
  req: Request,
  res: Response<RespuestaExito<FotoPortafolio>>,
): Promise<void> {
  const datos = await servicio.editarFoto(
    contextoDe(req),
    parametroRuta(req, 'fotoId'),
    req.validado as EntradaEditarFotoPortafolio,
  );
  res.status(200).json({ datos });
}

export async function eliminarFotos(req: Request, res: Response): Promise<void> {
  const { ids } = req.validado as EntradaEliminarFotosPortafolio;
  await servicio.eliminarFotos(contextoDe(req), ids);
  res.status(204).end();
}

// DELETE /barberias/:id/portafolio/:fotoId (D-74, barbero dueno o propietario).
export async function eliminarFoto(req: Request, res: Response): Promise<void> {
  await servicio.eliminarFoto(contextoDe(req), parametroRuta(req, 'fotoId'));
  res.status(204).end();
}
