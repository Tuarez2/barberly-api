// Envio de correos detras de una interfaz propia (D-01, D-81).
// Implementaciones: SMTP via nodemailer (ENVIO_CORREO=smtp) y memoria para pruebas y desarrollo
// sin SMTP (ENVIO_CORREO=memoria). Ningun log registra destinatario, cuerpo, enlace ni oobCode.
import nodemailer, { type Transporter } from 'nodemailer';

import { configuracion } from './configuracion';
import { registro } from './registro';

export interface AdjuntoCorreo {
  nombreArchivo: string;
  contenido: Buffer;
  tipoContenido: string;
  cid: string;
}

export interface MensajeCorreo {
  para: string;
  asunto: string;
  html: string;
  texto: string;
  adjuntos?: readonly AdjuntoCorreo[];
}

export interface EnvioCorreo {
  enviar(mensaje: MensajeCorreo): Promise<void>;
}

export interface EnvioCorreoMemoria extends EnvioCorreo {
  enviados(): readonly MensajeCorreo[];
  limpiar(): void;
}

export function crearEnvioCorreoMemoria(): EnvioCorreoMemoria {
  const cola: MensajeCorreo[] = [];
  return {
    async enviar(mensaje) {
      cola.push(mensaje);
      // Nunca se registra el destinatario, el cuerpo, el enlace ni el oobCode (RNF-17, D-81).
      if (configuracion.NODE_ENV === 'development') {
        registro.info(
          { tipo: 'correo_memoria', asunto: mensaje.asunto },
          'Correo guardado en memoria',
        );
      }
    },
    enviados() {
      return cola;
    },
    limpiar() {
      cola.length = 0;
    },
  };
}

const TIMEOUT_CONEXION_MS = 10_000;
const TIMEOUT_SALUDO_MS = 10_000;
const TIMEOUT_SOCKET_MS = 15_000;

export function crearEnvioCorreoSmtp(): EnvioCorreo {
  let transporte: Transporter | null = null;

  function obtenerTransporte(): Transporter {
    if (!transporte) {
      transporte = nodemailer.createTransport({
        host: configuracion.CORREO_SMTP_HOST,
        port: configuracion.CORREO_SMTP_PUERTO,
        secure: configuracion.CORREO_SMTP_PUERTO === 465,
        requireTLS:
          configuracion.NODE_ENV === 'production' && configuracion.CORREO_SMTP_PUERTO !== 465,
        auth: {
          user: configuracion.CORREO_SMTP_USUARIO,
          pass: configuracion.CORREO_SMTP_CLAVE,
        },
        connectionTimeout: TIMEOUT_CONEXION_MS,
        greetingTimeout: TIMEOUT_SALUDO_MS,
        socketTimeout: TIMEOUT_SOCKET_MS,
      });
    }
    return transporte;
  }

  return {
    async enviar(mensaje) {
      await obtenerTransporte().sendMail({
        from: configuracion.CORREO_REMITENTE,
        to: mensaje.para,
        subject: mensaje.asunto,
        text: mensaje.texto,
        html: mensaje.html,
        ...(mensaje.adjuntos?.length
          ? {
              attachments: mensaje.adjuntos.map((adjunto) => ({
                filename: adjunto.nombreArchivo,
                content: adjunto.contenido,
                contentType: adjunto.tipoContenido,
                cid: adjunto.cid,
                contentDisposition: 'inline' as const,
              })),
            }
          : {}),
      });
    },
  };
}

let envioPorDefecto: EnvioCorreo | null = null;
let envioFijado: EnvioCorreo | null = null;

export function envioCorreo(): EnvioCorreo {
  if (envioFijado) return envioFijado;
  if (!envioPorDefecto) {
    envioPorDefecto =
      configuracion.ENVIO_CORREO === 'smtp' ? crearEnvioCorreoSmtp() : crearEnvioCorreoMemoria();
  }
  return envioPorDefecto;
}

export function fijarEnvioCorreo(envio: EnvioCorreo): void {
  envioFijado = envio;
}

export function restaurarEnvioCorreo(): void {
  envioFijado = null;
}
