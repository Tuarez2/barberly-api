import { z } from 'zod';

import { esquemaPagoSuscripcion, esquemaSuscripcion } from '../../compartido/contrato';
import {
  respuestaError,
  SEGURIDAD_BEARER,
  type RegistrarDocumentacion,
} from '../../compartido/documentacion';
import { esquemaEnlaceSuscripcion } from './rutas';

export const registrarSuscripcion: RegistrarDocumentacion = (registro) => {
  const params = z.object({ id: z.uuid() });
  const tags = ['suscripcion'];
  const json = (schema: z.ZodType) => ({ 'application/json': { schema } });
  const errores = {
    401: respuestaError('AUTENTICACION_REQUERIDA'),
    403: respuestaError('ACCESO_DENEGADO'),
    404: respuestaError('NO_ENCONTRADO'),
  };
  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/suscripcion',
    tags,
    security: SEGURIDAD_BEARER,
    summary: 'Suscripción de la barbería del propietario',
    request: { params },
    responses: {
      200: {
        description: 'Plan, estado, precios y perfiles activos',
        content: json(z.object({ datos: esquemaSuscripcion })),
      },
      ...errores,
    },
  });
  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/suscripcion/pago',
    tags,
    security: SEGURIDAD_BEARER,
    summary: 'Preparar una orden de suscripción simulada',
    request: { params, body: { required: true, content: json(esquemaPagoSuscripcion) } },
    responses: {
      201: {
        description: 'Enlace firmado',
        content: json(z.object({ datos: z.object({ url: z.url() }) })),
      },
      ...errores,
      409: respuestaError('Modo simulado desactivado'),
      422: respuestaError('DATOS_INVALIDOS'),
    },
  });
  for (const method of ['get', 'post'] as const) {
    registro.registerPath({
      method,
      path: '/suscripcion/prueba',
      tags,
      request: { query: esquemaEnlaceSuscripcion },
      summary:
        method === 'get' ? 'Abrir la página de prueba' : 'Confirmar la orden simulada una sola vez',
      responses: {
        200: {
          description: method === 'get' ? 'Formulario de pago de prueba' : 'Confirmación simulada',
          content: { [method === 'get' ? 'text/html' : 'text/plain']: { schema: z.string() } },
        },
        404: errores[404],
      },
    });
  }
};
