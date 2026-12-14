import type { Request, Response } from 'express';

import { ErrorNegocio } from '../../compartido/errores';
import { leerImagen } from '../../compartido/imagen-subida';
import type {
  ConsultaDiasDisponibles,
  ConsultaDisponibilidad,
  ConsultaMisCitas,
  EntradaCambiarServicioCita,
  EntradaCancelarCita,
  EntradaCrearCita,
  EntradaReprogramarCita,
  RespuestaCita,
  RespuestaCitaConFoto,
  RespuestaDetalleCita,
  RespuestaDiasDisponibles,
  RespuestaDisponibilidad,
  RespuestaMisCitas,
} from './esquemas';
import * as servicio from './servicio';

// Express tipa :id como string; si faltara, el servicio responde NO_ENCONTRADO.
function idRuta(req: Request): string {
  return typeof req.params.id === 'string' ? req.params.id : '';
}

export async function disponibilidad(
  req: Request,
  res: Response<RespuestaDisponibilidad>,
): Promise<void> {
  // autenticar va antes en la ruta; esto solo protege si alguien la quita.
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.disponibilidad(
    idRuta(req),
    req.validado as ConsultaDisponibilidad,
    req.usuario.id,
  );
  res.status(200).json({ datos });
}

export async function diasDisponibles(
  req: Request,
  res: Response<RespuestaDiasDisponibles>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.diasDisponibles(
    idRuta(req),
    req.validado as ConsultaDiasDisponibles,
    req.usuario.id,
  );
  res.status(200).json({ datos });
}

// RES-06: 201 si se creo; 200 si la claveIdempotencia ya existia para este cliente (D2).
export async function crearCita(req: Request, res: Response<RespuestaCita>): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const { cita, creada } = await servicio.crearCita(
    req.usuario.id,
    req.validado as EntradaCrearCita,
  );
  res.status(creada ? 201 : 200).json({ datos: cita });
}

// RES-07, RES-08: citas del usuario autenticado como cliente, con meta de paginacion.
export async function misCitas(req: Request, res: Response<RespuestaMisCitas>): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const { datos, meta } = await servicio.misCitas(req.usuario.id, req.validado as ConsultaMisCitas);
  res.status(200).json({ datos, meta });
}

// RES-09, AGE-04: detalle para el cliente duenio, el barbero asignado o el propietario; ajena o
// inexistente → NO_ENCONTRADO (PO-06, D-41).
export async function detalleCita(
  req: Request,
  res: Response<RespuestaDetalleCita>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.detalleCita(req.usuario.id, idRuta(req));
  res.status(200).json({ datos });
}

// RES-10: el cliente cancela su cita; responde la cita ya CANCELADA.
export async function cancelarCita(req: Request, res: Response<RespuestaCita>): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.cancelarCita(
    req.usuario.id,
    idRuta(req),
    req.validado as EntradaCancelarCita,
  );
  res.status(200).json({ datos });
}

// RES-11 (E4D.C, D-71): el cliente reprograma fecha, hora y opcionalmente barbero de su cita.
export async function reprogramarCita(req: Request, res: Response<RespuestaCita>): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.reprogramarCita(
    req.usuario.id,
    idRuta(req),
    req.validado as EntradaReprogramarCita,
  );
  res.status(200).json({ datos });
}

// O6 (E4D.H, D-83): cambiar el servicio de una cita CONFIRMADA (cliente en plazo RN-13 o personal).
export async function cambiarServicioCita(
  req: Request,
  res: Response<RespuestaCita>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.cambiarServicioCita(
    req.usuario.id,
    idRuta(req),
    req.validado as EntradaCambiarServicioCita,
  );
  res.status(200).json({ datos });
}

// RES-14, RN-31: multipart con un solo archivo `imagen` (en memoria, 5 MB, JPEG o PNG por contenido;
// si no, DATOS_INVALIDOS). Responde la <cita> con la nueva urlFotoReferencia.
export async function ponerFotoReferencia(
  req: Request,
  res: Response<RespuestaCitaConFoto>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const { imagen } = await leerImagen(req, res);
  const datos = await servicio.ponerFotoReferencia(req.usuario.id, idRuta(req), imagen);
  res.status(200).json({ datos });
}

// RN-31: 204 sin cuerpo, tambien si no habia foto.
export async function quitarFotoReferencia(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  await servicio.quitarFotoReferencia(req.usuario.id, idRuta(req));
  res.status(204).end();
}
