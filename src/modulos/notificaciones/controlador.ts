import type { Request, Response } from 'express';

import type {
  EntradaActualizarPreferenciasNotificaciones,
  EntradaCrearListaEspera,
} from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import type {
  EntradaBorrarTokenPush,
  EntradaConsultaNotificaciones,
  EntradaRegistroTokenPush,
} from './esquemas';
import * as servicio from './servicio';

export async function registrarTokenPush(req: Request, res: Response): Promise<void> {
  // autenticar va antes en la ruta; esto solo protege si alguien la quita.
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  await servicio.registrarTokenPush(req.usuario.id, req.validado as EntradaRegistroTokenPush);
  res.status(204).end();
}

export async function borrarTokenPush(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  await servicio.borrarTokenPush(req.usuario.id, req.validado as EntradaBorrarTokenPush);
  res.status(204).end();
}

export async function crearListaEspera(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const { inscripcion, creada } = await servicio.crearListaEspera(
    req.usuario.id,
    String(req.params.id ?? ''),
    req.validado as EntradaCrearListaEspera,
  );
  res.status(creada ? 201 : 200).json({ datos: inscripcion });
}

export async function misListasEspera(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.misListasEspera(req.usuario.id);
  res.status(200).json({ datos });
}

export async function eliminarListaEspera(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  await servicio.eliminarListaEspera(req.usuario.id, String(req.params.id ?? ''));
  res.status(204).end();
}

export async function listarNotificaciones(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const respuesta = await servicio.listarNotificaciones(
    req.usuario.id,
    req.validado as EntradaConsultaNotificaciones,
  );
  res.status(200).json(respuesta);
}

export async function marcarNotificacionLeida(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.marcarNotificacionLeida(req.usuario.id, String(req.params.id ?? ''));
  res.status(200).json({ datos });
}

export async function marcarTodasNotificacionesLeidas(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  await servicio.marcarTodasNotificacionesLeidas(req.usuario.id);
  res.status(204).end();
}

export async function listarNotificacionesBarberia(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  if (!req.contextoBarberia) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa barbería');
  }
  const respuesta = await servicio.listarNotificaciones(
    req.usuario.id,
    req.validado as EntradaConsultaNotificaciones,
    req.contextoBarberia.barberiaId,
  );
  res.status(200).json(respuesta);
}

export async function marcarNotificacionBarberiaLeida(req: Request, res: Response): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  if (!req.contextoBarberia) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa barbería');
  }
  const datos = await servicio.marcarNotificacionLeida(
    req.usuario.id,
    String(req.params.notificacionId ?? ''),
    req.contextoBarberia.barberiaId,
  );
  res.status(200).json({ datos });
}

export async function marcarTodasNotificacionesBarberiaLeidas(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  if (!req.contextoBarberia) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa barbería');
  }
  await servicio.marcarTodasNotificacionesLeidas(req.usuario.id, req.contextoBarberia.barberiaId);
  res.status(204).end();
}

export async function consultarPreferenciasNotificaciones(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.consultarPreferenciasNotificaciones(req.usuario.id);
  res.status(200).json({ datos });
}

export async function actualizarPreferenciasNotificaciones(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const datos = await servicio.actualizarPreferenciasNotificaciones(
    req.usuario.id,
    req.validado as EntradaActualizarPreferenciasNotificaciones,
  );
  res.status(200).json({ datos });
}
