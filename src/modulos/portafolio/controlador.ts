import type { Request, Response } from 'express';
import multer from 'multer';

import type { RespuestaExito } from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import {
  imagenDelArchivo,
  limpiarImagenEnMemoria,
  recibirImagenConDrenaje,
  TAMANO_MAXIMO_IMAGEN,
  type SubirImagen,
} from '../../compartido/imagen-subida';
import {
  esquemaSubidaPortafolio,
  type ConsultaPortafolio,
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

// DELETE /barberias/:id/portafolio/:fotoId (D-74, barbero dueno o propietario).
export async function eliminarFoto(req: Request, res: Response): Promise<void> {
  await servicio.eliminarFoto(contextoDe(req), parametroRuta(req, 'fotoId'));
  res.status(204).end();
}
