import type { Request, Response } from 'express';

import { ErrorNegocio } from '../../compartido/errores';
import type { EntradaConsentimientoIa } from './esquemas';
import { leerImagen } from './imagen';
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
