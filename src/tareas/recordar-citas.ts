// Recordatorios push 24 h y 1 h antes de citas confirmadas (NOT-01, D-21, D-22, D-51, RN-NOT-A).
// Funcion pura: se prueba sin arrancar pg-boss. Marca atomicamente antes de enviar (sin FOR UPDATE
// durante el envio); si Expo falla, registra en el log y no reintenta (mejor uno de menos que uno
// repetido). Un fallo en una cita no impide procesar las demas.
import { DateTime } from 'luxon';

import { baseDatos } from '../compartido/base-datos';
import type { AvisoPush } from '../compartido/envio-notificaciones';
import { registro } from '../compartido/registro';
import { ahora } from '../compartido/reloj';
import { diaLocalTexto, enviarAvisoAUsuario, fechaLocal } from '../modulos/notificaciones/servicio';

const MS_HORA = 60 * 60 * 1000;
const MS_24H = 24 * MS_HORA;
// D-126: el recordatorio de 1 h solo tiene sentido si la cita se reservó con tiempo; 3 h exactas cuentan.
const MS_ANTICIPACION_MINIMA_1H = 3 * MS_HORA;

type VentanaRecordatorio = '24H' | '1H';

// D-126: «hoy» y «mañana» se calculan al enviar con el día local de la barbería, de modo que sigan
// siendo ciertos si el envío se atrasa o cruza la medianoche. Si no es ninguno de los dos, nombra el día.
export function tituloRecordatorio(iniciaEn: Date, zonaHoraria: string, instante: Date): string {
  const cita = DateTime.fromJSDate(iniciaEn, { zone: zonaHoraria });
  const hoy = DateTime.fromJSDate(instante, { zone: zonaHoraria }).startOf('day');
  const dias = Math.round(cita.startOf('day').diff(hoy, 'days').days);
  if (dias === 0) return `Tu cita es hoy a las ${cita.toFormat('HH:mm')}`;
  if (dias === 1) return 'Tu cita es mañana';
  return `Tu cita es el ${diaLocalTexto(cita.toISODate() ?? '', zonaHoraria)}`;
}

export interface ResultadoRecordatorios {
  enviados24h: number;
  enviados1h: number;
}

function ventanaAplicable(
  cita: {
    iniciaEn: Date;
    creadoEn: Date;
    recordatorio24hEnviadoEn: Date | null;
    recordatorio1hEnviadoEn: Date | null;
  },
  instante: Date,
): VentanaRecordatorio | null {
  const restanteMs = cita.iniciaEn.getTime() - instante.getTime();
  const anticipacionMs = cita.iniciaEn.getTime() - cita.creadoEn.getTime();

  // 24 h: iniciaEn - ahora <= 24 h, iniciaEn - ahora > 1 h, iniciaEn - creadoEn >= 24 h.
  if (
    restanteMs <= MS_24H &&
    restanteMs > MS_HORA &&
    anticipacionMs >= MS_24H &&
    cita.recordatorio24hEnviadoEn === null
  ) {
    return '24H';
  }
  // 1 h: iniciaEn > ahora, iniciaEn - ahora <= 1 h, iniciaEn - creadoEn >= 3 h (D-126).
  if (
    restanteMs > 0 &&
    restanteMs <= MS_HORA &&
    anticipacionMs >= MS_ANTICIPACION_MINIMA_1H &&
    cita.recordatorio1hEnviadoEn === null
  ) {
    return '1H';
  }
  return null;
}

// Marca atomicamente antes de enviar: devuelve true solo si esta ejecucion reclamo el envio.
async function marcarRecordatorio(
  citaId: string,
  ventana: VentanaRecordatorio,
  instante: Date,
): Promise<boolean> {
  const { count } =
    ventana === '24H'
      ? await baseDatos.cita.updateMany({
          where: { id: citaId, estado: 'CONFIRMADA', recordatorio24hEnviadoEn: null },
          data: { recordatorio24hEnviadoEn: instante },
        })
      : await baseDatos.cita.updateMany({
          where: { id: citaId, estado: 'CONFIRMADA', recordatorio1hEnviadoEn: null },
          data: { recordatorio1hEnviadoEn: instante },
        });
  return count === 1;
}

export async function recordarCitas(): Promise<ResultadoRecordatorios> {
  const instante = ahora();
  const limite24h = new Date(instante.getTime() + MS_24H);
  const limite1h = new Date(instante.getTime() + MS_HORA);

  // Aprovecha el indice citas(estado, iniciaEn).
  const candidatas = await baseDatos.cita.findMany({
    where: {
      estado: 'CONFIRMADA',
      clienteId: { not: null },
      iniciaEn: { gt: instante, lte: limite24h },
      OR: [
        { iniciaEn: { gt: limite1h }, recordatorio24hEnviadoEn: null },
        { iniciaEn: { lte: limite1h }, recordatorio1hEnviadoEn: null },
      ],
    },
    select: {
      id: true,
      clienteId: true,
      iniciaEn: true,
      creadoEn: true,
      recordatorio24hEnviadoEn: true,
      recordatorio1hEnviadoEn: true,
      servicio: { select: { nombre: true } },
      barberia: { select: { nombre: true, zonaHoraria: true } },
    },
  });

  let enviados24h = 0;
  let enviados1h = 0;

  for (const cita of candidatas) {
    if (cita.clienteId === null) continue;
    const ventana = ventanaAplicable(cita, instante);
    if (ventana === null) continue;

    try {
      const reclamado = await marcarRecordatorio(cita.id, ventana, instante);
      if (!reclamado) continue;

      const aviso: AvisoPush = {
        titulo: tituloRecordatorio(cita.iniciaEn, cita.barberia.zonaHoraria, ahora()),
        cuerpo: `${cita.servicio.nombre} en ${cita.barberia.nombre} · ${fechaLocal(cita.iniciaEn, cita.barberia.zonaHoraria)}`,
        datos: { tipo: 'RECORDATORIO_CITA', citaId: cita.id },
      };
      // D-126: con el bloqueo tomado se relee la cita; si se canceló o cambió de hora en el
      // intervalo, el recordatorio ni se guarda ni se envía.
      await enviarAvisoAUsuario(cita.clienteId, aviso, { iniciaEn: cita.iniciaEn });
      if (ventana === '24H') enviados24h += 1;
      else enviados1h += 1;
    } catch (error) {
      // RN-NOT-A: un fallo en una cita solo se registra y no impide procesar las demas.
      registro.error(
        {
          tipo: 'RECORDATORIO_CITA',
          ventana,
          citaId: cita.id,
          error: error instanceof Error ? error.message : 'desconocido',
        },
        'No se pudo enviar el recordatorio push de la cita',
      );
    }
  }

  return { enviados24h, enviados1h };
}
