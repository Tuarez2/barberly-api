// D-95: único punto de consulta para funciones de plan y límites de personal.
import type { RequestHandler } from 'express';

import type { Prisma } from '../generado/prisma/client';
import { baseDatos } from './base-datos';
import { type FuncionalidadPlan } from './contrato';
import { ErrorNegocio } from './errores';
import { ahora } from './reloj';
import {
  estadoSuscripcion,
  limiteBarberos,
  planEfectivo,
  SELECCION_ESTADO_SUSCRIPCION,
} from './suscripcion';

export { FUNCIONALIDADES_PLAN, type FuncionalidadPlan } from './contrato';

type ReglaPlan = (barberiaId: string, funcionalidad: FuncionalidadPlan) => boolean;
let reglaFijada: ReglaPlan | undefined;

type LecturaPlan = Pick<Prisma.TransactionClient, 'suscripcion'>;

export async function funcionalidadDisponible(
  barberiaId: string,
  funcionalidad: FuncionalidadPlan,
  cliente: LecturaPlan = baseDatos,
  instante = ahora(),
): Promise<boolean> {
  if (reglaFijada) return reglaFijada(barberiaId, funcionalidad);
  const fila = await cliente.suscripcion.findUnique({
    where: { barberiaId },
    select: SELECCION_ESTADO_SUSCRIPCION,
  });
  return (
    fila !== null &&
    estadoSuscripcion(fila, instante) !== 'SUSPENDIDA' &&
    planEfectivo(fila) === 'PRO'
  );
}

export function fijarReglaPlan(regla: ReglaPlan): void {
  reglaFijada = regla;
}

export function restaurarReglaPlan(): void {
  reglaFijada = undefined;
}

export function errorPlanPro() {
  return new ErrorNegocio('PLAN_PRO_REQUERIDO', 403, 'Disponible en Pro');
}

export function exigirFuncionalidad(funcionalidad: FuncionalidadPlan): RequestHandler {
  return async (req, _res, next) => {
    const barberiaId = req.contextoBarberia?.barberiaId;
    if (!barberiaId) throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa barbería');
    if (!(await funcionalidadDisponible(barberiaId, funcionalidad))) throw errorPlanPro();
    next();
  };
}

export function perfilesQueAtienden(barberiaId: string): Prisma.PerfilBarberoWhereInput {
  return {
    barberiaId,
    atiende: true,
    membresia: { barberiaId, estado: 'ACTIVO', usuario: { activo: true } },
  };
}

// La mutación que activa una membresía toma primero el bloqueo de la barbería.
export async function verificarCupoBarbero(tx: Prisma.TransactionClient, barberiaId: string) {
  const suscripcion = await tx.suscripcion.findUniqueOrThrow({
    where: { barberiaId },
    select: SELECCION_ESTADO_SUSCRIPCION,
  });
  const limite = limiteBarberos(planEfectivo(suscripcion));
  if (
    estadoSuscripcion(suscripcion, ahora()) === 'SUSPENDIDA' ||
    (await tx.perfilBarbero.count({ where: perfilesQueAtienden(barberiaId) })) >= limite
  )
    throw new ErrorNegocio('LIMITE_BARBEROS', 409, 'El plan no permite activar otro barbero', {
      limite,
    });
}
