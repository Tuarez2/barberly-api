// Trabajo periodico: solicitar resenas post-visita (E4B.F, T8.15, D-57, RN-RES-A, RN-NOT-D).
// Corre cada minuto UTC via pg-boss; funcion pura probada con fijarAhora() sin arrancar pg-boss.
// Citas elegibles: COMPLETADA, clienteId no nulo, cliente.activo = true (evita notificar cuentas
// eliminadas dentro de las 48 h), sin resena asociada, resenaSolicitadaEn = null y completadaEn
// entre 2 horas y 48 horas atras.
import { baseDatos } from '../compartido/base-datos';
import { registro } from '../compartido/registro';
import { ahora } from '../compartido/reloj';
import { enviarAvisoAUsuario } from '../modulos/notificaciones/servicio';

const MS_HORA = 60 * 60 * 1000;
const HORAS_MINIMO_TRAS_COMPLETAR = 2;
const HORAS_MAXIMO_TRAS_COMPLETAR = 48;

export interface ResultadoSolicitarResenas {
  enviadas: number;
}

export async function solicitarResenas(): Promise<ResultadoSolicitarResenas> {
  const instante = ahora();
  const hasta = new Date(instante.getTime() - HORAS_MINIMO_TRAS_COMPLETAR * MS_HORA);
  const desde = new Date(instante.getTime() - HORAS_MAXIMO_TRAS_COMPLETAR * MS_HORA);

  const candidatas = await baseDatos.cita.findMany({
    where: {
      estado: 'COMPLETADA',
      clienteId: { not: null },
      cliente: { activo: true },
      resena: null,
      resenaSolicitadaEn: null,
      completadaEn: { gte: desde, lte: hasta },
    },
    select: {
      id: true,
      barberiaId: true,
      clienteId: true,
      barberia: { select: { nombre: true } },
    },
    orderBy: [{ completadaEn: 'asc' }, { id: 'asc' }],
  });

  let enviadas = 0;
  for (const cita of candidatas) {
    if (!cita.clienteId) continue;

    // Reclamo atomico: evita duplicados si dos ejecuciones coinciden en paralelo.
    const { count } = await baseDatos.cita.updateMany({
      where: {
        id: cita.id,
        estado: 'COMPLETADA',
        resenaSolicitadaEn: null,
      },
      data: { resenaSolicitadaEn: instante },
    });
    if (count !== 1) continue;

    // enviarAvisoAUsuario respeta PreferenciaNotificacion.resenas (si es false, no inserta en
    // Notificacion ni envia push, RN-NOT-D).
    try {
      await enviarAvisoAUsuario(cita.clienteId, {
        titulo: '¿Cómo te fue?',
        cuerpo: `Cuéntanos qué tal estuvo tu visita en ${cita.barberia.nombre}`,
        datos: {
          tipo: 'RESENA_SOLICITADA',
          citaId: cita.id,
          barberiaId: cita.barberiaId,
        },
      });
      enviadas += 1;
    } catch (error) {
      registro.error(
        {
          tarea: 'solicitar-resenas',
          citaId: cita.id,
          error: error instanceof Error ? error.message : 'desconocido',
        },
        'No se pudo enviar la solicitud de resena',
      );
    }
  }

  return { enviadas };
}
