// Punto unico de la suscripcion (S2, D-85): que funcionalidades trae el plan de una barberia.
// Hoy todo esta disponible; cuando exista la suscripcion solo cambia esta funcion, sin tocar cada
// endpoint. El codigo de error para cuando devuelva false se decide al activarla.
// - Basico: estadisticas basicas (GET /barberias/:id/estadisticas: citas e ingresos).
// - Pro: ESTADISTICAS_AVANZADAS (demanda), REPORTES (exportar), RESUMEN_IA y SUGERENCIAS_IA (D-77).

export const FUNCIONALIDADES_PLAN = [
  'ESTADISTICAS_AVANZADAS',
  'REPORTES',
  'RESUMEN_IA',
  'SUGERENCIAS_IA',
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
