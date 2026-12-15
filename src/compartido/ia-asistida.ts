// IA asistida en portafolio y panel (D-77, I1, S2, RN-27, RN-IA-A):
// - Acceso al plan Pro (`puedeUsarSugerenciasIa`) a traves de `funcionalidadDisponible` (plan.ts,
//   D-85): hoy siempre permite. El aviso de rostro va en todos los planes.
// - Limite mensual por barberia (mes calendario de America/Guayaquil) en `UsoIaAsistida`, sin
//   datos personales (sin usuarioId, sin fotos ni textos generados). Solo cuenta llamadas exitosas.
// - Plazo maximo de 8 s por defecto (`IA_SUGERENCIA_TIEMPO_MAXIMO_MS`): si el proveedor falla o
//   tarda, responde IA_NO_DISPONIBLE 503 sin descontar el limite ni registrar datos del usuario.
import { DateTime } from 'luxon';

import { TipoUsoIaAsistida } from '../generado/prisma/client';
import { baseDatos } from './base-datos';
import { configuracion } from './configuracion';
import { ErrorNegocio } from './errores';
import { funcionalidadDisponible } from './plan';
import { registro } from './registro';

const ZONA_LIMITE = 'America/Guayaquil';

type ReglaAccesoSugerenciasIa = (barberiaId: string) => boolean;

// D-77, S2, D-85: las sugerencias de estilo y descripcion son del plan Pro; el plan se consulta en
// el punto unico funcionalidadDisponible (compartido/plan.ts), que ahora verifica la suscripción.
let reglaAccesoFijada: ReglaAccesoSugerenciasIa | undefined;

export async function puedeUsarSugerenciasIa(barberiaId: string): Promise<boolean> {
  if (reglaAccesoFijada) return reglaAccesoFijada(barberiaId);
  return funcionalidadDisponible(barberiaId, 'SUGERENCIAS_IA');
}

export function fijarAccesoSugerenciasIa(regla: ReglaAccesoSugerenciasIa): void {
  reglaAccesoFijada = regla;
}

export function restaurarAccesoSugerenciasIa(): void {
  reglaAccesoFijada = undefined;
}

export function mesLimiteIaAsistida(instante: Date): { inicio: Date; renuevaEn: Date } {
  const inicio = DateTime.fromJSDate(instante, { zone: ZONA_LIMITE }).startOf('month');
  return { inicio: inicio.toJSDate(), renuevaEn: inicio.plus({ months: 1 }).toJSDate() };
}

export function errorLimiteIaAsistida(renuevaEn: Date): ErrorNegocio {
  return new ErrorNegocio(
    'LIMITE_IA_ALCANZADO',
    429,
    'Esta barbería alcanzó el límite mensual de sugerencias con IA',
    { renuevaEn: renuevaEn.toISOString() },
  );
}

export function errorIaAsistidaNoDisponible(): ErrorNegocio {
  return new ErrorNegocio(
    'IA_NO_DISPONIBLE',
    503,
    'Las sugerencias con IA no están disponibles en este momento.',
  );
}

export function contarUsosIaAsistidaMes(
  barberiaId: string,
  inicio: Date,
  renuevaEn: Date,
): Promise<number> {
  return baseDatos.usoIaAsistida.count({
    where: { barberiaId, creadoEn: { gte: inicio, lt: renuevaEn } },
  });
}

// Comprueba el cupo mensual antes de llamar a Gemini para evitar consumo innecesario.
export async function verificarLimiteMensualBarberia(
  barberiaId: string,
  instante: Date,
): Promise<{ inicio: Date; renuevaEn: Date }> {
  const periodo = mesLimiteIaAsistida(instante);
  const usadas = await contarUsosIaAsistidaMes(barberiaId, periodo.inicio, periodo.renuevaEn);
  if (usadas >= configuracion.IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL) {
    throw errorLimiteIaAsistida(periodo.renuevaEn);
  }
  return periodo;
}

// Registra 1 uso tras una respuesta valida de la IA, serializando por barberia (FOR UPDATE) para
// que llamadas concurrentes nunca superen IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL. Sin datos personales.
export async function registrarUsoIaAsistida(
  barberiaId: string,
  tipo: TipoUsoIaAsistida,
  instante: Date,
): Promise<void> {
  const { inicio, renuevaEn } = mesLimiteIaAsistida(instante);
  await baseDatos.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${barberiaId}::uuid FOR UPDATE`;
    const usadas = await tx.usoIaAsistida.count({
      where: { barberiaId, creadoEn: { gte: inicio, lt: renuevaEn } },
    });
    if (usadas >= configuracion.IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL) {
      throw errorLimiteIaAsistida(renuevaEn);
    }
    await tx.usoIaAsistida.create({
      data: {
        barberiaId,
        tipo,
        creadoEn: instante,
      },
    });
  });
}

// D-77, RN-27: registra solo el motivo tecnico, nunca la imagen ni el texto del usuario.
export function fallaIaAsistida(
  motivo: 'error' | 'tiempo' | 'salida',
  operacion: string,
): ErrorNegocio {
  registro.warn({ modulo: 'ia-asistida', operacion, motivo }, 'IA asistida no disponible');
  return errorIaAsistidaNoDisponible();
}

// Ejecuta la llamada al proveedor con un plazo maximo de 8 s por defecto (D-77). Una respuesta
// tardia se descarta y no descuenta el limite mensual.
export async function llamarProveedorIaAsistida(
  operacion: string,
  tarea: () => Promise<unknown>,
): Promise<unknown> {
  let temporizador: NodeJS.Timeout | undefined;
  const vencida = Symbol('vencida');
  const plazo = new Promise<typeof vencida>((resolver) => {
    temporizador = setTimeout(
      () => resolver(vencida),
      configuracion.IA_SUGERENCIA_TIEMPO_MAXIMO_MS,
    );
  });
  const llamada = Promise.resolve().then(tarea);
  llamada.catch(() => undefined);
  let salida: unknown;
  try {
    salida = await Promise.race([llamada, plazo]);
  } catch {
    throw fallaIaAsistida('error', operacion);
  } finally {
    clearTimeout(temporizador);
  }
  if (salida === vencida) throw fallaIaAsistida('tiempo', operacion);
  return salida;
}
