// Cola de tareas programadas sobre PostgreSQL con pg-boss (D-22, D-51, NOT-01, RN-34).
// Crea sus tablas automaticamente en el esquema `pgboss` de DATABASE_URL. En pruebas (NODE_ENV=test)
// nunca se arranca: las funciones puras (recordarCitas, vencerAnticipos, limpiarArchivos, etc.) se prueban directamente.
import { PgBoss } from 'pg-boss';

import { revisarSuscripciones } from '../modulos/suscripcion/servicio';
import { configuracion } from '../compartido/configuracion';
import { registro } from '../compartido/registro';
import { avisarOperacionPanel } from './avisar-operacion-panel';
import { limpiarArchivos } from './limpiar-archivos';
import { limpiarNotificaciones } from './limpiar-notificaciones';
import { ofrecerHorariosLiberados } from './ofrecer-horarios-liberados';
import { recordarCitas } from './recordar-citas';
import { recordarVolver } from './recordar-volver';
import { resumirSemana } from './resumir-semana';
import { solicitarResenas } from './solicitar-resenas';
import { vencerAnticipos } from './vencer-anticipos';

export const COLA_REVISAR_SUSCRIPCIONES = 'revisar-suscripciones';
export const COLA_RECORDAR_CITAS = 'recordar-citas';
export const COLA_VENCER_ANTICIPOS = 'vencer-anticipos';
export const COLA_OFRECER_HORARIOS_LIBERADOS = 'ofrecer-horarios-liberados';
export const COLA_LIMPIAR_NOTIFICACIONES = 'limpiar-notificaciones';
export const COLA_SOLICITAR_RESENAS = 'solicitar-resenas';
export const COLA_LIMPIAR_ARCHIVOS = 'limpiar-archivos';
export const COLA_RECORDAR_VOLVER = 'recordar-volver';
export const COLA_AVISAR_OPERACION_PANEL = 'avisar-operacion-panel';
export const COLA_RESUMIR_SEMANA = 'resumir-semana';
const CRON_CADA_MINUTO = '* * * * *';
// 08:00 UTC = 03:00 America/Guayaquil (D-54).
const CRON_LIMPIAR_NOTIFICACIONES = '0 8 * * *';
// Cada hora en punto UTC (T8.25, D-60; E4D.B, D-70).
const CRON_CADA_HORA = '0 * * * *';
const SONDEO_COLA_SEGUNDOS = 30;
const ESPERA_CIERRE_MS = 10_000;

let cola: PgBoss | null = null;

// Si un trabajo falla (p. ej. deadlock 40P01 con POST /citas), se registra y se reintenta al minuto.
export async function ejecutarTrabajo(
  nombre: string,
  trabajo: () => Promise<unknown>,
): Promise<void> {
  try {
    await trabajo();
  } catch (error) {
    registro.error(
      { tarea: nombre, error: error instanceof Error ? error.message : 'desconocido' },
      'Error al ejecutar tarea programada; se reintentara en el siguiente minuto',
    );
  }
}

export async function iniciarTareas(): Promise<void> {
  if (configuracion.NODE_ENV === 'test' || cola !== null) return;

  const boss = new PgBoss({ connectionString: configuracion.DATABASE_URL });
  boss.on('error', (error: Error) => {
    registro.error({ error: error.message }, 'Error en la cola de tareas pg-boss');
  });

  try {
    await boss.start();
    await boss.createQueue(COLA_REVISAR_SUSCRIPCIONES);
    await boss.work(
      COLA_REVISAR_SUSCRIPCIONES,
      { pollingIntervalSeconds: SONDEO_COLA_SEGUNDOS },
      () => ejecutarTrabajo(COLA_REVISAR_SUSCRIPCIONES, revisarSuscripciones),
    );
    await boss.schedule(COLA_REVISAR_SUSCRIPCIONES, CRON_CADA_MINUTO, {}, { tz: 'UTC' });
    await boss.createQueue(COLA_VENCER_ANTICIPOS);
    await boss.createQueue(COLA_RECORDAR_CITAS);
    await boss.createQueue(COLA_OFRECER_HORARIOS_LIBERADOS);
    await boss.createQueue(COLA_LIMPIAR_NOTIFICACIONES);
    await boss.createQueue(COLA_SOLICITAR_RESENAS);
    await boss.createQueue(COLA_LIMPIAR_ARCHIVOS);
    await boss.createQueue(COLA_RECORDAR_VOLVER);
    await boss.createQueue(COLA_AVISAR_OPERACION_PANEL);
    await boss.createQueue(COLA_RESUMIR_SEMANA);
    await boss.work(COLA_VENCER_ANTICIPOS, { pollingIntervalSeconds: SONDEO_COLA_SEGUNDOS }, () =>
      ejecutarTrabajo(COLA_VENCER_ANTICIPOS, vencerAnticipos),
    );
    await boss.work(COLA_RECORDAR_CITAS, { pollingIntervalSeconds: SONDEO_COLA_SEGUNDOS }, () =>
      ejecutarTrabajo(COLA_RECORDAR_CITAS, recordarCitas),
    );
    await boss.work(
      COLA_OFRECER_HORARIOS_LIBERADOS,
      { pollingIntervalSeconds: SONDEO_COLA_SEGUNDOS },
      () => ejecutarTrabajo(COLA_OFRECER_HORARIOS_LIBERADOS, ofrecerHorariosLiberados),
    );
    await boss.work(
      COLA_LIMPIAR_NOTIFICACIONES,
      { pollingIntervalSeconds: SONDEO_COLA_SEGUNDOS },
      () => ejecutarTrabajo(COLA_LIMPIAR_NOTIFICACIONES, limpiarNotificaciones),
    );
    await boss.work(COLA_SOLICITAR_RESENAS, { pollingIntervalSeconds: SONDEO_COLA_SEGUNDOS }, () =>
      ejecutarTrabajo(COLA_SOLICITAR_RESENAS, solicitarResenas),
    );
    await boss.work(COLA_LIMPIAR_ARCHIVOS, { pollingIntervalSeconds: SONDEO_COLA_SEGUNDOS }, () =>
      ejecutarTrabajo(COLA_LIMPIAR_ARCHIVOS, limpiarArchivos),
    );
    await boss.work(COLA_RECORDAR_VOLVER, { pollingIntervalSeconds: SONDEO_COLA_SEGUNDOS }, () =>
      ejecutarTrabajo(COLA_RECORDAR_VOLVER, recordarVolver),
    );
    await boss.work(
      COLA_AVISAR_OPERACION_PANEL,
      { pollingIntervalSeconds: SONDEO_COLA_SEGUNDOS },
      () => ejecutarTrabajo(COLA_AVISAR_OPERACION_PANEL, avisarOperacionPanel),
    );
    // D-85: resumen semanal del propietario (el lunes desde las 07:00 locales).
    await boss.work(COLA_RESUMIR_SEMANA, { pollingIntervalSeconds: SONDEO_COLA_SEGUNDOS }, () =>
      ejecutarTrabajo(COLA_RESUMIR_SEMANA, resumirSemana),
    );
    await boss.schedule(COLA_VENCER_ANTICIPOS, CRON_CADA_MINUTO, {}, { tz: 'UTC' });
    await boss.schedule(COLA_RECORDAR_CITAS, CRON_CADA_MINUTO, {}, { tz: 'UTC' });
    await boss.schedule(COLA_OFRECER_HORARIOS_LIBERADOS, CRON_CADA_MINUTO, {}, { tz: 'UTC' });
    await boss.schedule(
      COLA_LIMPIAR_NOTIFICACIONES,
      CRON_LIMPIAR_NOTIFICACIONES,
      {},
      { tz: 'UTC' },
    );
    await boss.schedule(COLA_SOLICITAR_RESENAS, CRON_CADA_MINUTO, {}, { tz: 'UTC' });
    await boss.schedule(COLA_LIMPIAR_ARCHIVOS, CRON_CADA_HORA, {}, { tz: 'UTC' });
    await boss.schedule(COLA_RECORDAR_VOLVER, CRON_CADA_HORA, {}, { tz: 'UTC' });
    await boss.schedule(COLA_AVISAR_OPERACION_PANEL, CRON_CADA_HORA, {}, { tz: 'UTC' });
    await boss.schedule(COLA_RESUMIR_SEMANA, CRON_CADA_HORA, {}, { tz: 'UTC' });
    cola = boss;
    registro.info('Cola de tareas pg-boss iniciada');
  } catch (error) {
    await boss.stop({ graceful: false }).catch(() => undefined);
    registro.error(
      { error: error instanceof Error ? error.message : 'desconocido' },
      'No se pudo iniciar la cola de tareas pg-boss',
    );
    // En desarrollo la API sigue funcionando aunque la cola no arranque (D-51).
    if (configuracion.NODE_ENV === 'production') throw error;
  }
}

export async function detenerTareas(): Promise<void> {
  if (cola === null) return;
  const instancia = cola;
  cola = null;
  await instancia.stop({ graceful: true, timeout: ESPERA_CIERRE_MS });
  registro.info('Cola de tareas pg-boss detenida');
}

// Dispara de inmediato la evaluacion de lista de espera cuando se libera tiempo (p. ej. O6 al
// reducir la duracion de una cita, D-83). En pruebas (cola === null) no encola promesas sueltas.
export function solicitarOfrecerHorariosLiberados(): void {
  if (cola === null) return;
  void cola.send(COLA_OFRECER_HORARIOS_LIBERADOS, {}).catch((error: unknown) => {
    registro.error(
      {
        tarea: COLA_OFRECER_HORARIOS_LIBERADOS,
        error: error instanceof Error ? error.message : 'desconocido',
      },
      'No se pudo encolar ofrecer-horarios-liberados',
    );
  });
}

export {
  avisarOperacionPanel,
  limpiarArchivos,
  limpiarNotificaciones,
  ofrecerHorariosLiberados,
  recordarCitas,
  recordarVolver,
  resumirSemana,
  solicitarResenas,
  vencerAnticipos,
};
