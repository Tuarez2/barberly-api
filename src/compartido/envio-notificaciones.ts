// Envio de avisos push detras de una interfaz propia (D-21, D-30).
// Implementaciones: Expo Push Service (ENVIO_PUSH=expo; por defecto en produccion) y en memoria
// (ENVIO_PUSH=memoria; por defecto fuera de produccion). EXPO_ACCESS_TOKEN es opcional: si viene,
// va en la cabecera Authorization; si no, se envia sin ella. Las pruebas la reemplazan con
// fijarEnvioNotificaciones(). Ningun log incluye los tokens de los dispositivos.
import { z } from 'zod';

import { configuracion } from './configuracion';
import { registro } from './registro';

export type TipoAvisoPush =
  | 'CITA_CREADA'
  | 'CITA_CANCELADA'
  | 'CITA_SERVICIO_CAMBIADO'
  | 'RECORDATORIO_CITA'
  | 'HORARIO_LIBERADO'
  | 'RESENA_SOLICITADA'
  | 'TOCA_VOLVER'
  | TipoAvisoBloqueo
  | TipoAvisoPanel;

// D-80 (O1): avisos de bloqueos para el propietario (creado o por aprobar) y el barbero (rechazado).
export type TipoAvisoBloqueo = 'BLOQUEO_CREADO' | 'BLOQUEO_POR_APROBAR' | 'BLOQUEO_RECHAZADO';

// D-84 (O3): avisos exclusivos del panel del propietario (sin push, solo bandeja del panel).
export type TipoAvisoPanel =
  'NUEVA_RESENA' | 'RESENA_REPORTADA' | 'CITAS_SIN_CERRAR' | 'BARBERIA_PAUSADA';

// Solo identificadores minimos: nunca telefono, correo ni notas (NOT-01, NOT-02, NOT-04, D-52, D-57, D-70, D-83, D-84).
export type DatosAvisoPush =
  | {
      tipo: 'CITA_CREADA' | 'CITA_CANCELADA' | 'CITA_SERVICIO_CAMBIADO' | 'RECORDATORIO_CITA';
      citaId: string;
      // E4D.I, D-84: presente en los avisos dirigidos al propietario en el panel.
      barberiaId?: string;
      // E4B.L, D-80: solo en el CITA_CANCELADA tardio (< 2 h de la barberia).
      tardia?: true;
    }
  | {
      tipo: 'HORARIO_LIBERADO';
      barberiaId: string;
      servicioId: string;
      fecha: string;
      barberoId?: string;
    }
  | {
      tipo: 'RESENA_SOLICITADA';
      citaId: string;
      barberiaId: string;
    }
  | {
      tipo: 'TOCA_VOLVER';
      barberiaId: string;
      barberoId: string;
      servicioId: string;
    }
  | {
      tipo: TipoAvisoBloqueo;
      barberiaId: string;
      bloqueoId: string;
    }
  | {
      tipo: 'NUEVA_RESENA';
      barberiaId: string;
      resenaId: string;
    }
  | {
      tipo: 'RESENA_REPORTADA';
      barberiaId: string;
      resenaId: string;
      reporteId: string;
    }
  | {
      tipo: 'CITAS_SIN_CERRAR';
      barberiaId: string;
      fecha: string;
    }
  | {
      tipo: 'BARBERIA_PAUSADA';
      barberiaId: string;
    };

export interface AvisoPush {
  titulo: string;
  cuerpo: string;
  // E4B.L: el push suma notificacionId (su fila en la bandeja) para marcarla leida al tocarlo; la
  // fila guardada no lo repite.
  datos: DatosAvisoPush & { notificacionId?: string };
}

export interface ResultadoEnvioPush {
  // Los que Expo responde DeviceNotRegistered; el servicio los marca activo falso.
  tokensInvalidos: string[];
}

export interface EnvioNotificaciones {
  enviar(tokens: string[], aviso: AvisoPush): Promise<ResultadoEnvioPush>;
}

// ---------------------------------------------------------------------------------------------
// Expo Push Service: https://docs.expo.dev/push-notifications/sending-notifications/

const URL_EXPO = 'https://exp.host/--/api/v2/push/send';
const LOTE_EXPO = 100; // maximo de mensajes por solicitud
const ESPERA_EXPO_MS = 10_000;

// Un ticket por mensaje, en el mismo orden.
const esquemaRespuestaExpo = z.object({
  data: z.array(
    z.object({
      status: z.string(),
      details: z.object({ error: z.string().optional() }).optional(),
    }),
  ),
});

async function enviarLoteExpo(
  tokenAcceso: string | undefined,
  lote: string[],
  aviso: AvisoPush,
): Promise<string[]> {
  const cabeceras: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (tokenAcceso) cabeceras.Authorization = `Bearer ${tokenAcceso}`;
  const respuesta = await fetch(URL_EXPO, {
    method: 'POST',
    headers: cabeceras,
    body: JSON.stringify(
      lote.map((to) => ({
        to,
        title: aviso.titulo,
        body: aviso.cuerpo,
        data: aviso.datos,
        sound: 'default',
      })),
    ),
    signal: AbortSignal.timeout(ESPERA_EXPO_MS),
  });
  // Sin el cuerpo en el error: podria repetir los tokens.
  if (!respuesta.ok) throw new Error(`Expo Push respondió ${respuesta.status}`);
  const tickets = esquemaRespuestaExpo.safeParse(await respuesta.json());
  if (!tickets.success) throw new Error('Expo Push respondió en un formato inesperado');
  return tickets.data.data.flatMap((ticket, indice) => {
    const token = lote[indice];
    return ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered' && token
      ? [token]
      : [];
  });
}

function crearEnvioExpo(tokenAcceso: string | undefined): EnvioNotificaciones {
  return {
    async enviar(tokens, aviso) {
      const tokensInvalidos: string[] = [];
      for (let inicio = 0; inicio < tokens.length; inicio += LOTE_EXPO) {
        const lote = tokens.slice(inicio, inicio + LOTE_EXPO);
        // Un lote fallido no impide los demas.
        try {
          tokensInvalidos.push(...(await enviarLoteExpo(tokenAcceso, lote, aviso)));
        } catch (error) {
          registro.error(
            {
              mensajes: lote.length,
              tipo: aviso.datos.tipo,
              ...('citaId' in aviso.datos
                ? { citaId: aviso.datos.citaId }
                : 'fecha' in aviso.datos
                  ? { barberiaId: aviso.datos.barberiaId, fecha: aviso.datos.fecha }
                  : { barberiaId: aviso.datos.barberiaId }),
              error: error instanceof Error ? error.message : 'desconocido',
            },
            'No se pudo enviar un lote de avisos push a Expo',
          );
        }
      }
      return { tokensInvalidos };
    },
  };
}

// ---------------------------------------------------------------------------------------------
// En memoria: guarda los ultimos avisos (sin tokens) y los registra en el log.

const MAXIMO_EN_MEMORIA = 100;

export interface AvisoEnMemoria {
  destinos: number;
  aviso: AvisoPush;
}

const avisosEnMemoria: AvisoEnMemoria[] = [];

export function avisosGuardadosEnMemoria(): readonly AvisoEnMemoria[] {
  return avisosEnMemoria;
}

const envioEnMemoria: EnvioNotificaciones = {
  enviar(tokens, aviso) {
    avisosEnMemoria.push({ destinos: tokens.length, aviso: structuredClone(aviso) });
    if (avisosEnMemoria.length > MAXIMO_EN_MEMORIA) avisosEnMemoria.shift();
    registro.info({ destinos: tokens.length, aviso }, 'Aviso push en memoria (sin Expo)');
    return Promise.resolve({ tokensInvalidos: [] });
  },
};

// ---------------------------------------------------------------------------------------------

let envioExpo: { tokenAcceso: string | undefined; envio: EnvioNotificaciones } | null = null;

function envioPorDefecto(): EnvioNotificaciones {
  if (configuracion.ENVIO_PUSH !== 'expo') return envioEnMemoria;
  const tokenAcceso = configuracion.EXPO_ACCESS_TOKEN?.trim() || undefined;
  if (!envioExpo || envioExpo.tokenAcceso !== tokenAcceso) {
    envioExpo = { tokenAcceso, envio: crearEnvioExpo(tokenAcceso) };
  }
  return envioExpo.envio;
}

let envioFijado: EnvioNotificaciones | null = null;

export function envioNotificaciones(): EnvioNotificaciones {
  return envioFijado ?? envioPorDefecto();
}

export function fijarEnvioNotificaciones(envio: EnvioNotificaciones): void {
  envioFijado = envio;
}

export function restaurarEnvioNotificaciones(): void {
  envioFijado = null;
}
