// Controlador de resenas y reportes (E4B.F, T8.15, D-57).
import type { Request, Response } from 'express';

import type {
  ConsultaResenas,
  EntradaCrearResena,
  EntradaEditarResena,
  EntradaReportarResena,
} from './esquemas';
import * as servicio from './servicio';

export async function crear(req: Request, res: Response): Promise<void> {
  const resena = await servicio.crearResena(
    req.usuario!.id,
    String(req.params.id ?? ''),
    req.validado as EntradaCrearResena,
  );
  res.status(201).json({ datos: resena });
}

export async function editar(req: Request, res: Response): Promise<void> {
  const resena = await servicio.editarResena(
    req.usuario!.id,
    String(req.params.id ?? ''),
    req.validado as EntradaEditarResena,
  );
  res.status(200).json({ datos: resena });
}

export async function eliminar(req: Request, res: Response): Promise<void> {
  await servicio.eliminarResena(req.usuario!.id, String(req.params.id ?? ''));
  res.status(204).end();
}

export async function listar(req: Request, res: Response): Promise<void> {
  const respuesta = await servicio.listarResenasBarberia(
    req.usuario?.id ?? null, // D-115: sin sesion es un invitado
    String(req.params.id ?? ''),
    req.validado as ConsultaResenas,
  );
  res.status(200).json(respuesta);
}

export async function reportar(req: Request, res: Response): Promise<void> {
  const reporte = await servicio.reportarResena(
    req.usuario!.id,
    req.contextoBarberia!.barberiaId,
    String(req.params.resenaId ?? ''),
    req.validado as EntradaReportarResena,
  );
  res.status(201).json({ datos: reporte });
}
