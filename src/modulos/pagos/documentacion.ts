import { z } from 'zod';
import {
  esquemaAnticipoPrevisto,
  esquemaConsultaDevoluciones,
  esquemaCuentaPagos,
  esquemaInicioAnticipo,
  esquemaListaDevoluciones,
  esquemaMarcarDevolucion,
  esquemaResponderDevolucion,
  esquemaRespuestaDevolucion,
} from '../../compartido/contrato';
import {
  respuestaError,
  SEGURIDAD_BEARER,
  type RegistrarDocumentacion,
} from '../../compartido/documentacion';
import {
  esquemaAceptarAnticipo,
  esquemaConsultaAnticipoPrevisto,
  esquemaEntradaCuentaPagos,
  esquemaDecision,
  esquemaEvento,
  esquemaNotificacion,
  esquemaPagina,
  esquemaRetorno,
} from './esquemas';

export const registrarPagos: RegistrarDocumentacion = (registro) => {
  const tags = ['pagos'];
  const params = z.object({ id: z.uuid() });
  const json = (schema: z.ZodType) => ({ 'application/json': { schema } });
  const errores = {
    401: respuestaError('AUTENTICACION_REQUERIDA'),
    404: respuestaError('NO_ENCONTRADO'),
    409: respuestaError('ANTICIPO_NO_DISPONIBLE, ANTICIPO_VENCIDO o TRANSICION_INVALIDA'),
    422: respuestaError('DATOS_INVALIDOS'),
  };
  registro.registerPath({
    method: 'get',
    tags,
    path: '/barberias/{id}/anticipo-previsto',
    security: SEGURIDAD_BEARER,
    summary: 'Si se le pedirá anticipo a quien consulta, antes de reservar (D-146)',
    description:
      'Mismo cálculo que al crear la cita, sin escribir ni bloquear nada y sin decir el motivo. Al crear sigue decidiendo POST /citas. Límite de 30 por minuto y usuario.',
    request: { params, query: esquemaConsultaAnticipoPrevisto },
    responses: {
      200: {
        description: 'Importe, saldo, minutos para pagar y plazo de devolución, o que no se pide',
        content: json(z.object({ datos: esquemaAnticipoPrevisto })),
      },
      ...errores,
      409: respuestaError(
        'RECURSO_INACTIVO, BARBERIA_PAUSADA, ANTICIPO_NO_DISPONIBLE o ANTICIPO_VENCIDO',
      ),
      429: respuestaError('DEMASIADAS_SOLICITUDES'),
    },
  });
  for (const method of ['get', 'put'] as const) {
    registro.registerPath({
      method,
      tags,
      path: '/barberias/{id}/cuenta-pagos',
      security: SEGURIDAD_BEARER,
      summary:
        method === 'get'
          ? 'Consultar terminación de la cuenta propia'
          : 'Conectar una cuenta de prueba de la barbería',
      request: {
        params,
        ...(method === 'put'
          ? { body: { required: true, content: json(esquemaEntradaCuentaPagos) } }
          : {}),
      },
      responses: {
        200: {
          description: 'Cuenta sin secretos',
          content: json(z.object({ datos: esquemaCuentaPagos })),
        },
        ...errores,
        403: respuestaError('ACCESO_DENEGADO'),
      },
    });
  }
  registro.registerPath({
    method: 'post',
    tags,
    path: '/citas/{id}/anticipo',
    security: SEGURIDAD_BEARER,
    summary: 'Aceptar la política y abrir el cobro en el navegador',
    request: { params, body: { required: true, content: json(esquemaAceptarAnticipo) } },
    responses: {
      201: {
        description: 'URL temporal',
        content: json(z.object({ datos: esquemaInicioAnticipo })),
      },
      ...errores,
      503: respuestaError('Pasarela no disponible'),
    },
  });
  const respuestasDevolucion = {
    200: {
      description: 'Estado y evidencia de la devolución',
      content: json(esquemaRespuestaDevolucion),
    },
    ...errores,
    403: respuestaError('ACCESO_DENEGADO'),
  };
  registro.registerPath({
    method: 'get',
    tags,
    path: '/barberias/{id}/devoluciones',
    security: SEGURIDAD_BEARER,
    summary: 'Consultar devoluciones y pausa de anticipos como propietario',
    request: { params, query: esquemaConsultaDevoluciones },
    responses: {
      ...respuestasDevolucion,
      200: {
        description: 'Casos paginados y estado de la pausa',
        content: json(esquemaListaDevoluciones),
      },
    },
  });
  registro.registerPath({
    method: 'patch',
    tags,
    path: '/barberias/{id}/devoluciones/{pagoId}',
    security: SEGURIDAD_BEARER,
    summary: 'Registrar un comprobante como propietario de la barbería',
    request: {
      params: params.extend({ pagoId: z.uuid() }),
      body: { required: true, content: json(esquemaMarcarDevolucion) },
    },
    responses: respuestasDevolucion,
  });
  for (const method of ['get', 'patch'] as const) {
    registro.registerPath({
      method,
      tags,
      path: '/citas/{id}/devolucion',
      security: SEGURIDAD_BEARER,
      summary:
        method === 'get'
          ? 'Consultar el caso de una cita propia'
          : 'Confirmar o reclamar la devolución de una cita propia',
      request: {
        params,
        ...(method === 'patch'
          ? { body: { required: true, content: json(esquemaResponderDevolucion) } }
          : {}),
      },
      responses: respuestasDevolucion,
    });
  }
  registro.registerPath({
    method: 'post',
    tags,
    path: '/pagos/webhook',
    summary: 'Aviso firmado en simulada o notificación externa que dispara Confirm en Payphone',
    request: {
      headers: z.object({ 'X-Firma': z.string().optional() }),
      body: { required: true, content: json(z.union([esquemaEvento, esquemaNotificacion])) },
    },
    responses: {
      200: { description: 'Aviso procesado o duplicado' },
      401: respuestaError('FIRMA_INVALIDA'),
      404: errores[404],
      409: errores[409],
      422: errores[422],
      503: respuestaError('Pasarela no disponible'),
    },
  });
  for (const [path, summary, query] of [
    ['/pagos/prueba', 'Mostrar el formulario de prueba', esquemaPagina],
    ['/pagos/abrir', 'Continuar en Payphone desde el dominio registrado', esquemaPagina],
    ['/pagos/retorno', 'Solicitar confirmación a Payphone en el servidor', esquemaRetorno],
  ] as const) {
    registro.registerPath({
      method: 'get',
      tags,
      path,
      summary,
      request: { query },
      responses: {
        200: {
          description: 'Página para el navegador',
          content: {
            [path === '/pagos/retorno' ? 'text/plain' : 'text/html']: { schema: z.string() },
          },
        },
        404: errores[404],
        409: errores[409],
        422: errores[422],
        503: respuestaError('Pasarela no disponible'),
      },
    });
  }
  registro.registerPath({
    method: 'post',
    tags,
    path: '/pagos/prueba',
    summary: 'Simular decisión y emitir aviso HMAC',
    request: {
      query: esquemaPagina,
      body: {
        required: true,
        content: { 'application/x-www-form-urlencoded': { schema: esquemaDecision } },
      },
    },
    responses: { 200: { description: 'Volver a la app' }, 404: errores[404], 422: errores[422] },
  });
};
