// Trabajo periodico diario para la bandeja del panel del propietario (E4D.I, O3, D-84, T10.44):
// corre cada hora en punto UTC (`0 * * * *`) y, para cada barberia activa cuya hora local sea >= 9,
// genera como maximo un aviso al dia por propietario ACTIVO (sin push) cuando:
// 1. Hay citas CONFIRMADA cuyo terminaEn cayo ayer en la zonaHoraria de la barberia (CITAS_SIN_CERRAR).
// 2. La barberia sigue pausada tras pasar su fechaRegresoEn (BARBERIA_PAUSADA, D-83).
// Funcion pura probada directamente con `fijarAhora` sin arrancar pg-boss (D-22).
import { DateTime } from 'luxon';

import { SELECCION_VIGENCIA_RESERVAS } from '../compartido/publicacion';
import { baseDatos } from '../compartido/base-datos';
import type { AvisoPush } from '../compartido/envio-notificaciones';
import { registro } from '../compartido/registro';
import { ahora } from '../compartido/reloj';
import { Prisma } from '../generado/prisma/client';

const HORA_LOCAL_INICIO = 9;

export interface ResultadoAvisarOperacionPanel {
  citasSinCerrar: number;
  barberiasPausadas: number;
}

// Inserta como maximo 1 aviso por (barberiaId, tipo, diaLocal) para cada propietario ACTIVO.
// Bloquea la fila de la barberia (FOR UPDATE) para garantizar idempotencia ante ejecuciones en paralelo.
async function emitirAvisoDiarioPropietarios(
  barberiaId: string,
  propietarios: string[],
  inicioHoyLocal: Date,
  instante: Date,
  aviso: AvisoPush,
): Promise<number> {
  if (propietarios.length === 0) return 0;
  return baseDatos.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${barberiaId}::uuid FOR UPDATE`;
      const existentes = await tx.notificacion.findMany({
        where: {
          barberiaId,
          usuarioId: { in: propietarios },
          tipo: aviso.datos.tipo,
          creadoEn: { gte: inicioHoyLocal },
        },
        select: { usuarioId: true },
      });
      const yaAvisados = new Set(existentes.map((fila) => fila.usuarioId));
      const pendientes = propietarios.filter((usuarioId) => !yaAvisados.has(usuarioId));
      if (pendientes.length === 0) return 0;

      await tx.notificacion.createMany({
        data: pendientes.map((usuarioId) => ({
          usuarioId,
          barberiaId,
          tipo: aviso.datos.tipo,
          titulo: aviso.titulo.slice(0, 120),
          cuerpo: aviso.cuerpo.slice(0, 300),
          datos: aviso.datos as unknown as Prisma.InputJsonValue,
          creadoEn: instante,
        })),
      });
      return pendientes.length;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 10_000,
      timeout: 10_000,
    },
  );
}

export async function avisarOperacionPanel(): Promise<ResultadoAvisarOperacionPanel> {
  const instante = ahora();
  const barberias = await baseDatos.barberia.findMany({
    where: { activo: true },
    select: {
      id: true,
      zonaHoraria: true,
      publicada: true,
      suscripcion: { select: SELECCION_VIGENCIA_RESERVAS },
      visibleParaClientes: true,
      fechaRegresoEn: true,
    },
  });

  let citasSinCerrar = 0;
  let barberiasPausadas = 0;

  for (const barberia of barberias) {
    try {
      const local = DateTime.fromJSDate(instante, { zone: barberia.zonaHoraria });
      if (!local.isValid || local.hour < HORA_LOCAL_INICIO) continue;

      const inicioHoy = local.startOf('day');
      const inicioAyer = inicioHoy.minus({ days: 1 });
      const fechaAyer = inicioAyer.toISODate();
      if (!fechaAyer) continue;

      const inicioHoyDate = inicioHoy.toJSDate();
      const inicioAyerDate = inicioAyer.toJSDate();

      const [propietariosFilas, pendientesAyer] = await Promise.all([
        baseDatos.membresia.findMany({
          where: { barberiaId: barberia.id, rol: 'PROPIETARIO', estado: 'ACTIVO' },
          select: { usuarioId: true },
        }),
        baseDatos.cita.count({
          where: {
            barberiaId: barberia.id,
            estado: 'CONFIRMADA',
            terminaEn: { gte: inicioAyerDate, lt: inicioHoyDate },
          },
        }),
      ]);

      const propietarios = propietariosFilas.map((m) => m.usuarioId);
      if (propietarios.length === 0) continue;

      if (pendientesAyer > 0) {
        const aviso: AvisoPush = {
          titulo: 'Citas sin cerrar de ayer',
          cuerpo:
            pendientesAyer === 1
              ? 'Tienes 1 cita de ayer pendiente de cerrar.'
              : `Tienes ${pendientesAyer} citas de ayer pendientes de cerrar.`,
          datos: { tipo: 'CITAS_SIN_CERRAR', barberiaId: barberia.id, fecha: fechaAyer },
        };
        citasSinCerrar += await emitirAvisoDiarioPropietarios(
          barberia.id,
          propietarios,
          inicioHoyDate,
          instante,
          aviso,
        );
      }

      const suscripcion = barberia.suscripcion;
      const pausaVencida =
        suscripcion !== null &&
        suscripcion.estado !== 'SUSPENDIDA' &&
        instante < suscripcion.graciaVenceEn &&
        barberia.publicada &&
        !barberia.visibleParaClientes &&
        barberia.fechaRegresoEn !== null &&
        instante.getTime() >= barberia.fechaRegresoEn.getTime();

      if (pausaVencida) {
        const aviso: AvisoPush = {
          titulo: 'Tu barbería sigue pausada',
          cuerpo: 'Pasó la fecha de regreso prevista. Reactívala cuando vuelvas a atender.',
          datos: { tipo: 'BARBERIA_PAUSADA', barberiaId: barberia.id },
        };
        barberiasPausadas += await emitirAvisoDiarioPropietarios(
          barberia.id,
          propietarios,
          inicioHoyDate,
          instante,
          aviso,
        );
      }
    } catch (error) {
      registro.error(
        {
          tarea: 'avisar-operacion-panel',
          barberiaId: barberia.id,
          error: error instanceof Error ? error.message : 'desconocido',
        },
        'No se pudo evaluar los avisos diarios del panel para la barberia',
      );
    }
  }

  return { citasSinCerrar, barberiasPausadas };
}
