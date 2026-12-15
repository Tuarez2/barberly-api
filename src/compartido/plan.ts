// Punto unico de la suscripcion (S2, D-85): que funcionalidades trae el plan de una barberia.
// Hoy todo esta disponible; cuando exista la suscripcion solo cambia esta funcion, sin tocar cada
// endpoint. El codigo de error para cuando devuelva false se decide al activarla.
// - Basico: estadisticas basicas (GET /barberias/:id/estadisticas: citas e ingresos).
// - Pro: ESTADISTICAS_AVANZADAS (demanda), REPORTES (exportar), RESUMEN_IA y SUGERENCIAS_IA (D-77).

import type { RequestHandler } from 'express';

import { ErrorNegocio } from './errores';

export const FUNCIONALIDADES_PLAN = [
  'ESTADISTICAS_AVANZADAS',
  'REPORTES',
  'RESUMEN_IA',
  'SUGERENCIAS_IA',
  'RIESGO_AUSENCIA',
] as const;

export type FuncionalidadPlan = (typeof FUNCIONALIDADES_PLAN)[number];

type ReglaPlan = (barberiaId: string, funcionalidad: FuncionalidadPlan) => boolean;

const reglaPorDefecto: ReglaPlan = () => true;
let reglaFijada: ReglaPlan | undefined;

export function funcionalidadDisponible(
  barberiaId: string,
  funcionalidad: FuncionalidadPlan,
): boolean {
  return (reglaFijada ?? reglaPorDefecto)(barberiaId, funcionalidad);
}

// Solo para pruebas.
export function fijarReglaPlan(regla: ReglaPlan): void {
  reglaFijada = regla;
}

export function restaurarReglaPlan(): void {
  reglaFijada = undefined;
}

// Middleware para las rutas de una funcionalidad de pago, despues de contextoBarberia. Mientras no
// exista la suscripcion nunca rechaza; si la regla devolviera false responde ACCESO_DENEGADO 403
// (provisional: el codigo definitivo se decide al activar la suscripcion, D-85).
export function exigirFuncionalidad(funcionalidad: FuncionalidadPlan): RequestHandler {
  return (req, _res, next) => {
    const barberiaId = req.contextoBarberia?.barberiaId;
    if (barberiaId === undefined || !funcionalidadDisponible(barberiaId, funcionalidad)) {
      next(new ErrorNegocio('ACCESO_DENEGADO', 403, 'Tu plan no incluye esta funcionalidad'));
      return;
    }
    next();
  };
}
