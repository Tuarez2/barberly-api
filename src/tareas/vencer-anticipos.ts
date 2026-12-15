// Vencimiento periodico de anticipos (RN-34, RN-AGE-A, NOT-02, PAG-06, D-22).
// Funcion pura: se prueba sin arrancar pg-boss. Reutiliza cancelarVencidas de reservas para
// garantizar la misma transaccion, auditoria, limpieza de fotos y avisos que POST /citas.
import { DateTime } from 'luxon';
import { intentarReverso } from '../modulos/pagos/servicio';
import { configuracion } from '../compartido/configuracion';
import { baseDatos } from '../compartido/base-datos';
import { ahora } from '../compartido/reloj';
import { Prisma } from '../generado/prisma/client';
import { avisarCita } from '../modulos/notificaciones/servicio';
import { cancelarVencidas, eliminarFotosReferencia } from '../modulos/reservas/servicio';

export async function vencerAnticipos(): Promise<number> {
  const instante = ahora();
  const vencidas = await baseDatos.$transaction((tx) => cancelarVencidas(tx, instante), {
    isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    maxWait: 10_000,
    timeout: 10_000,
  });

  // Tras el commit: borra fotos de referencia (RN-AGE-A) y avisa CITA_CANCELADA (NOT-02, RN-NOT-A).
  eliminarFotosReferencia(vencidas.fotos);
  for (const citaId of vencidas.ids) avisarCita('CITA_CANCELADA', citaId);
  // A3. Recuperar reversos interrumpidos tras el commit por un corte de red o de proceso.
  // Ventana corta de reintento y nunca cruzar medianoche en Ecuador (D-91).
  const medianoche = DateTime.fromJSDate(instante, { zone: 'America/Guayaquil' })
    .startOf('day')
    .toMillis();
  const pendientes = await baseDatos.pago.findMany({
    where: {
      tipo: 'ANTICIPO',
      estado: 'PENDIENTE',
      cuentaPagos: { proveedor: configuracion.PASARELA_PAGOS },
      reembolsoPendienteEn: {
        gte: new Date(Math.max(medianoche, instante.getTime() - 5 * 60000)),
        lte: new Date(instante.getTime() - 30000),
      },
    },
    orderBy: { reembolsoPendienteEn: 'asc' },
    take: 10,
    select: { id: true },
  });
  for (const pago of pendientes) await intentarReverso(pago.id);
  return vencidas.ids.length;
}
