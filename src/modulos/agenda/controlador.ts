import type { Request, Response } from 'express';

import { ErrorNegocio } from '../../compartido/errores';
import type {
  ConsultaAgenda,
  ConsultaBloqueos,
  CrearBloqueo,
  EditarBloqueo,
  EntradaCambiarEstadoCita,
  RespuestaAgenda,
  RespuestaBloqueo,
  RespuestaBloqueos,
  RespuestaCitaPersonal,
  RespuestaFichaEstilo,
} from './esquemas';
import * as servicio from './servicio';

// AGE-01 a AGE-03: agenda diaria o de un rango para el personal de la barberia.
export async function agenda(req: Request, res: Response<RespuestaAgenda>): Promise<void> {
  // autenticar y contextoBarberia van antes en la ruta; esto solo protege si alguien los quita.
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  if (!req.contextoBarberia) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso');
  }
  const datos = await servicio.agenda(
    { usuarioId: req.usuario.id, ...req.contextoBarberia },
    req.validado as ConsultaAgenda,
  );
  res.status(200).json({ datos });
}

function contextoDe(req: Request): servicio.ContextoAgenda {
  // autenticar y contextoBarberia van antes en la ruta; esto solo protege si alguien los quita.
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  if (!req.contextoBarberia) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso');
  }
  return { usuarioId: req.usuario.id, ...req.contextoBarberia };
}

// AGE-08, AGE-09: bloquear un rango, uno o varios dias completos o toda la barberia (P).
export async function crearBloqueo(req: Request, res: Response<RespuestaBloqueo>): Promise<void> {
  const datos = await servicio.crearBloqueo(contextoDe(req), req.validado as CrearBloqueo);
  res.status(201).json({ datos });
}

// AGE-08: bloqueos de la barberia, paginados.
export async function listarBloqueos(
  req: Request,
  res: Response<RespuestaBloqueos>,
): Promise<void> {
  const { datos, meta } = await servicio.listarBloqueos(
    contextoDe(req),
    req.validado as ConsultaBloqueos,
  );
  res.status(200).json({ datos, meta });
}

// AGE-08: quitar un bloqueo; 204 sin cuerpo.
export async function eliminarBloqueo(req: Request, res: Response): Promise<void> {
  const bloqueoId = typeof req.params.bloqueoId === 'string' ? req.params.bloqueoId : '';
  await servicio.eliminarBloqueo(contextoDe(req), bloqueoId);
  res.status(204).end();
}

// D-80 (O1): el propietario aprueba (200 con el bloqueo) o rechaza (204) un bloqueo PENDIENTE.
export async function aprobarBloqueo(req: Request, res: Response<RespuestaBloqueo>): Promise<void> {
  const bloqueoId = typeof req.params.bloqueoId === 'string' ? req.params.bloqueoId : '';
  const datos = await servicio.aprobarBloqueo(contextoDe(req), bloqueoId);
  res.status(200).json({ datos });
}

// D-80: el propietario edita rango y motivo de cualquier bloqueo de su barberia.
export async function editarBloqueo(req: Request, res: Response<RespuestaBloqueo>): Promise<void> {
  const bloqueoId = typeof req.params.bloqueoId === 'string' ? req.params.bloqueoId : '';
  const datos = await servicio.editarBloqueo(
    contextoDe(req),
    bloqueoId,
    req.validado as EditarBloqueo,
  );
  res.status(200).json({ datos });
}

export async function rechazarBloqueo(req: Request, res: Response): Promise<void> {
  const bloqueoId = typeof req.params.bloqueoId === 'string' ? req.params.bloqueoId : '';
  await servicio.rechazarBloqueo(contextoDe(req), bloqueoId);
  res.status(204).end();
}

// AGE-05, AGE-13, PAG-01: completar (con el Pago FINAL) o marcar ausencia. Se monta en /citas desde
// reservas/rutas.ts; la barberia sale de la cita, no de la ruta.
export async function cambiarEstadoCita(
  req: Request,
  res: Response<RespuestaCitaPersonal>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const id = typeof req.params.id === 'string' ? req.params.id : '';
  const datos = await servicio.cambiarEstadoCita(
    req.usuario.id,
    id,
    req.validado as EntradaCambiarEstadoCita,
  );
  res.status(200).json({ datos });
}

// AGE-12, IA-06, D-38: ficha de estilo para el barbero asignado o el propietario. Se monta en /citas
// desde reservas/rutas.ts; la barberia sale de la cita.
export async function fichaEstilo(
  req: Request,
  res: Response<RespuestaFichaEstilo>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const id = typeof req.params.id === 'string' ? req.params.id : '';
  const datos = await servicio.fichaEstilo(req.usuario.id, id);
  res.status(200).json({ datos });
}
