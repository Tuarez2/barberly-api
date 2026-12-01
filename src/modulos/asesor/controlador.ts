import type { Request, Response } from 'express';

import { ErrorNegocio } from '../../compartido/errores';
import { leerImagen } from '../../compartido/imagen-subida';
import type { EntradaConsentimientoIa } from './esquemas';
import { leerFormularioPruebatelo } from './imagen';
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

// T5.3 (asesor.md, orden): barberia, consentimiento y limite antes de leer la imagen; luego una
// consulta en curso por usuario, el limite contado de nuevo con ella reservada (RN-29), el archivo y
// el proveedor. La imagen solo vive en memoria durante
// la peticion y se suelta al terminar, tambien ante error (RN-27).
export async function recomendarEstilo(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const barberiaId = typeof req.params.id === 'string' ? req.params.id : '';
  const contexto = await servicio.prepararConsultaEstilo(req.usuario.id, barberiaId);
  const liberar = servicio.reservarConsultaEnCurso(req.usuario.id);
  try {
    const vigente = await servicio.confirmarLimiteDiario(contexto);
    const imagen = await leerImagen(req, res);
    const datos = await servicio.recomendarEstilo(vigente, imagen);
    res.status(200).json({ datos });
  } finally {
    req.file = undefined;
    liberar();
  }
}

// T5.7 (IA-10, D-36; asesor.md, orden): bandera, barberia, servicio y consentimiento, limite propio,
// archivo y proveedor. servicioId viaja en el multipart, asi que se lee (solo en memoria) antes del
// servicio. La foto y la imagen generada se sueltan al terminar, tambien ante error (RN-IA-B).
export async function generarPruebatelo(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const usuarioId = req.usuario.id;
  await servicio.exigirPruebatelo(usuarioId);
  const barberiaId = await servicio.barberiaPublicaId(
    typeof req.params.id === 'string' ? req.params.id : '',
  );
  try {
    const formulario = await leerFormularioPruebatelo(req, res);
    const contexto = await servicio.prepararPruebatelo(usuarioId, barberiaId, formulario);
    const reserva = await servicio.reservarPruebatelo(usuarioId);
    try {
      const datos = await servicio.generarPruebatelo(contexto, reserva, formulario.imagen());
      res.status(200).json({ datos });
    } finally {
      reserva.liberar();
    }
  } finally {
    req.file = undefined;
    req.body = undefined;
  }
}
