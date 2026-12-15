// Vencimiento periodico de anticipos (RN-34, RN-AGE-A, NOT-02, PAG-06, D-22).
// Funcion pura: se prueba sin arrancar pg-boss. Reutiliza cancelarVencidas de reservas para
// garantizar la misma transaccion, auditoria, limpieza de fotos y avisos que POST /citas.
import { revisarDevoluciones } from '../modulos/pagos/devoluciones';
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
  await revisarDevoluciones(instante);
  return vencidas.ids.length;
}
