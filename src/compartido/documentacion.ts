// Documentacion OpenAPI generada desde los esquemas Zod (DERCAS §10.7, skill arquitectura-api).
// Cada modulo exporta en su documentacion.ts una funcion (registro) => void y se agrega a MODULOS.
// Los nombres de los esquemas salen de .meta({ id }), sin extender Zod globalmente.
import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { registrarAdministracion } from '../modulos/administracion/documentacion';
import { registrarAgenda } from '../modulos/agenda/documentacion';
import { registrarAsesor } from '../modulos/asesor/documentacion';
import { registrarAutenticacion } from '../modulos/autenticacion/documentacion';
import { registrarBarberias } from '../modulos/barberias/documentacion';
import { registrarEstadisticas } from '../modulos/estadisticas/documentacion';
import { registrarNotificaciones } from '../modulos/notificaciones/documentacion';
import { registrarSuscripcion } from '../modulos/suscripcion/documentacion';
import { registrarPagos } from '../modulos/pagos/documentacion';
import { registrarPortafolio } from '../modulos/portafolio/documentacion';
import { registrarResenas } from '../modulos/resenas/documentacion';
import { registrarReservas } from '../modulos/reservas/documentacion';

export type RegistrarDocumentacion = (registro: OpenAPIRegistry) => void;

export const SEGURIDAD_BEARER = [{ bearer: [] }];
// D-115: lectura publica; el token es opcional, pero si llega debe ser valido.
export const SEGURIDAD_OPCIONAL: Record<string, string[]>[] = [{}, { bearer: [] }];

// §10.1: forma unica de los errores; los codigos estan en docs/errores.md.
export const esquemaRespuestaError = z
  .object({
    error: z.object({
      codigo: z.string().meta({ example: 'DATOS_INVALIDOS' }),
      mensaje: z.string(),
      detalles: z.unknown().optional(),
    }),
  })
  .meta({ id: 'RespuestaError' });

export function respuestaError(descripcion: string) {
  return {
    description: descripcion,
    content: { 'application/json': { schema: esquemaRespuestaError } },
  };
}

const esquemaSalud = z
  .object({ datos: z.object({ estado: z.literal('ok') }) })
  .meta({ id: 'RespuestaSalud' });

function registrarBase(registro: OpenAPIRegistry): void {
  registro.registerComponent('securitySchemes', 'bearer', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description: 'Token de acceso de 15 minutos (D-03)',
  });

  registro.registerPath({
    method: 'get',
    path: '/salud',
    tags: ['sistema'],
    summary: 'Estado de la API',
    responses: {
      200: {
        description: 'La API responde',
        content: { 'application/json': { schema: esquemaSalud } },
      },
    },
  });
  registro.registerPath({
    method: 'get',
    path: '/documentacion',
    tags: ['sistema'],
    summary: 'Este documento OpenAPI (solo fuera de produccion)',
    responses: {
      200: {
        description: 'Documento OpenAPI 3.1',
        content: { 'application/json': { schema: z.object({}) } },
      },
      404: respuestaError('En produccion no se sirve'),
    },
  });
}

// Los modulos se agregan aqui a medida que existen.
const MODULOS: RegistrarDocumentacion[] = [
  registrarAutenticacion,
  registrarBarberias,
  registrarReservas,
  registrarNotificaciones,
  registrarResenas,
  registrarAsesor,
  registrarAgenda,
  registrarAdministracion,
  registrarPagos,
  registrarSuscripcion,
  registrarPortafolio,
  registrarEstadisticas,
];

export function generarDocumentacion() {
  const registro = new OpenAPIRegistry();
  registrarBase(registro);
  for (const registrar of MODULOS) {
    registrar(registro);
  }
  return new OpenApiGeneratorV31(registro.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'API de Barlis',
      version: '1.0.0',
      description:
        'Citas para barberias con asesor de estilo. Respuestas { datos, meta? } o { error } (§10.1).',
    },
    servers: [{ url: '/api/v1' }],
  });
}
