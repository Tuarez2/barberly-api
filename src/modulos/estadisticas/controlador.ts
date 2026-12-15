import type { Request, Response } from 'express';

import type { ConsultaEstadisticas } from '../../compartido/contrato';
import { errorPlanPro, funcionalidadDisponible } from '../../compartido/plan';
import { ErrorNegocio } from '../../compartido/errores';
import { exportarCsv } from './exportar';
import * as servicio from './servicio';

function barberiaDe(req: Request): string {
  // autenticar y contextoBarberia van antes en la ruta; esto solo protege si alguien los quita.
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  if (!req.contextoBarberia) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa barbería');
  }
  return req.contextoBarberia.barberiaId;
}

export async function obtenerEstadisticas(req: Request, res: Response): Promise<void> {
  const barberiaId = barberiaDe(req);
  const consulta = req.validado as ConsultaEstadisticas;
  if (!(await funcionalidadDisponible(barberiaId, 'ESTADISTICAS_AVANZADAS'))) {
    if (consulta.periodo !== 'mes' || consulta.barberoId) throw errorPlanPro();
    res.status(200).json({ datos: await servicio.obtenerEstadisticasBasicas(barberiaId) });
    return;
  }
  const datos = await servicio.obtenerEstadisticas(barberiaId, consulta);
  res.status(200).json({ datos });
}

export async function obtenerDemanda(req: Request, res: Response): Promise<void> {
  const datos = await servicio.obtenerDemanda(
    barberiaDe(req),
    req.validado as ConsultaEstadisticas,
  );
  res.status(200).json({ datos });
}

export async function exportar(req: Request, res: Response): Promise<void> {
  const reporte = await exportarCsv(barberiaDe(req), req.validado as ConsultaEstadisticas);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${reporte.nombreArchivo}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).send(reporte.contenido);
}

export async function obtenerResumenSemanal(req: Request, res: Response): Promise<void> {
  const datos = await servicio.obtenerResumenSemanal(barberiaDe(req));
  res.status(200).json({ datos });
}
