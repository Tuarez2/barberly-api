import type { Request, Response } from 'express';

import { ErrorNegocio } from '../../compartido/errores';
import {
  LIMITE_DRENAJE_MULTIPART,
  limpiarImagenEnMemoria,
  ocuparLecturaMultipart,
} from '../../compartido/imagen-subida';
import type { ConsultaBarberiasPorEstilo, EntradaConsentimientoIa } from './esquemas';
import { LIMITE_DRENAJE_FOTOS_ASESOR, leerFormularioPruebatelo, leerFotosAsesor } from './imagen';
import * as servicio from './servicio';

export async function cambiarConsentimientoIa(req: Request, res: Response): Promise<void> {
  // autenticar va antes en la ruta; esto solo protege si alguien la quita.
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.cambiarConsentimientoIa(
    req.usuario.id,
    req.validado as EntradaConsentimientoIa,
  );
  res.status(200).json({ datos });
}

// T5.11, T8.32 (D-48, D-49, D-76, asesor.md): lee el multipart completo con 1 a 3 fotos (drenando
// hasta 20 MB si excede) antes
// de evaluar consentimiento, limite diario, consulta en curso, archivo y proveedor. En finally
// pone a ceros los buffers y suelta las referencias (RN-27).
export async function recomendarEstiloApp(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const usuarioId = req.usuario.id;
  let liberarLectura: (() => void) | null = null;
  try {
    liberarLectura = await ocuparLecturaMultipart(req, res, usuarioId, LIMITE_DRENAJE_FOTOS_ASESOR);
    if (!liberarLectura) return;
    const lectura = await leerFotosAsesor(req, res);
    if (lectura.conexionCortada) return;
    const contexto = await servicio.prepararConsultaEstiloApp(usuarioId);
    const liberar = servicio.reservarConsultaEnCurso(usuarioId);
    try {
      const vigente = await servicio.confirmarLimiteMensual(contexto);
      const fotos = lectura.fotos();
      const datos = await servicio.recomendarEstiloApp(vigente, fotos);
      res.status(200).json({ datos });
    } finally {
      liberar();
    }
  } finally {
    liberarLectura?.();
    limpiarImagenEnMemoria(req);
  }
}

// T5.11 (D-48, D-49): "Donde hacertelo" — barberias publicadas con al menos un servicio activo de
// ese estilo ofrecido por un barbero activo, ordenadas por precioDesde y nombre.
export async function listarBarberiasPorEstilo(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const resultado = await servicio.listarBarberiasPorEstilo(
    req.validado as ConsultaBarberiasPorEstilo,
    req.usuario.id,
  );
  res.status(200).json(resultado);
}

// T5.3 / T5.11 / T8.32 (asesor.md, flujo desde barberia, D-76): lee el multipart completo con 1 a 3
// fotos antes de evaluar
// barberia, consentimiento, limite diario, consulta en curso, archivo y proveedor. En finally
// pone a ceros los buffers y suelta las referencias (RN-27).
export async function recomendarEstilo(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const usuarioId = req.usuario.id;
  const barberiaId = typeof req.params.id === 'string' ? req.params.id : '';
  let liberarLectura: (() => void) | null = null;
  try {
    liberarLectura = await ocuparLecturaMultipart(req, res, usuarioId, LIMITE_DRENAJE_FOTOS_ASESOR);
    if (!liberarLectura) return;
    const lectura = await leerFotosAsesor(req, res);
    if (lectura.conexionCortada) return;
    const contexto = await servicio.prepararConsultaEstilo(usuarioId, barberiaId);
    const liberar = servicio.reservarConsultaEnCurso(usuarioId);
    try {
      const vigente = await servicio.confirmarLimiteMensual(contexto);
      const fotos = lectura.fotos();
      const datos = await servicio.recomendarEstilo(vigente, fotos);
      res.status(200).json({ datos });
    } finally {
      liberar();
    }
  } finally {
    liberarLectura?.();
    limpiarImagenEnMemoria(req);
  }
}

// T5.7 / T5.11 (IA-10, D-36, D-50; asesor.md): lee el multipart completo en memoria antes de
// evaluar bandera pruebatelo, estilo, consentimiento, limite propio, archivo y proveedor. En
// finally pone a ceros el buffer y suelta las referencias (RN-27, RN-IA-B).
export async function generarPruebatelo(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const usuarioId = req.usuario.id;
  let liberarLectura: (() => void) | null = null;
  try {
    liberarLectura = await ocuparLecturaMultipart(req, res, usuarioId, LIMITE_DRENAJE_MULTIPART);
    if (!liberarLectura) return;
    const formulario = await leerFormularioPruebatelo(req, res);
    if (formulario.conexionCortada) return;
    await servicio.exigirPruebatelo(usuarioId);
    const contexto = await servicio.prepararPruebatelo(usuarioId, formulario);
    const reserva = await servicio.reservarPruebatelo(usuarioId);
    try {
      const datos = await servicio.generarPruebatelo(contexto, reserva, formulario.imagen());
      res.status(200).json({ datos });
    } finally {
      reserva.liberar();
    }
  } finally {
    liberarLectura?.();
    limpiarImagenEnMemoria(req);
  }
}
