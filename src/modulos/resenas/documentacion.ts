// Documentacion OpenAPI del modulo de resenas (E4B.F, T8.15, D-57).
import { z } from 'zod';

import {
  type RegistrarDocumentacion,
  respuestaError,
  SEGURIDAD_BEARER,
  SEGURIDAD_OPCIONAL,
} from '../../compartido/documentacion';
import {
  esquemaCrearResenaDoc,
  esquemaEditarResenaDoc,
  esquemaReportarResenaDoc,
  esquemaRespuestaReporteResenaDoc,
  esquemaRespuestaResenaDoc,
  esquemaRespuestaResenasDoc,
} from './esquemas';

const parametroId = z.object({ id: z.uuid() });
const parametrosReporte = z.object({ id: z.uuid(), resenaId: z.uuid() });

export const registrarResenas: RegistrarDocumentacion = (registro) => {
  registro.registerPath({
    method: 'post',
    path: '/citas/{id}/resena',
    tags: ['resenas'],
    summary: 'Crear reseña de una cita completada (solo cliente dueño, hasta 30 días)',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametroId,
      body: { content: { 'application/json': { schema: esquemaCrearResenaDoc } } },
    },
    responses: {
      201: {
        description: 'Reseña creada y promedio de la barbería recalculado',
        content: { 'application/json': { schema: esquemaRespuestaResenaDoc } },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      403: respuestaError('TERMINOS_PENDIENTES'),
      404: respuestaError('NO_ENCONTRADO (cita inexistente o de otro cliente)'),
      409: respuestaError('TRANSICION_INVALIDA, RESENA_YA_EXISTE o PLAZO_RESENA_VENCIDO'),
      422: respuestaError('DATOS_INVALIDOS (calificación, comentario, enlaces o id inválido)'),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/resenas/{id}',
    tags: ['resenas'],
    summary: 'Editar reseña propia (hasta 7 días desde su creación)',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametroId,
      body: { content: { 'application/json': { schema: esquemaEditarResenaDoc } } },
    },
    responses: {
      200: {
        description: 'Reseña actualizada y promedio de la barbería recalculado',
        content: { 'application/json': { schema: esquemaRespuestaResenaDoc } },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      403: respuestaError('TERMINOS_PENDIENTES'),
      404: respuestaError('NO_ENCONTRADO (inexistente, oculta o de otro autor)'),
      409: respuestaError('PLAZO_EDICION_RESENA_VENCIDO'),
      422: respuestaError('DATOS_INVALIDOS'),
    },
  });

  registro.registerPath({
    method: 'delete',
    path: '/resenas/{id}',
    tags: ['resenas'],
    summary: 'Eliminar reseña propia (sin límite de días)',
    security: SEGURIDAD_BEARER,
    request: { params: parametroId },
    responses: {
      204: { description: 'Reseña eliminada y promedio de la barbería recalculado' },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      403: respuestaError('TERMINOS_PENDIENTES'),
      404: respuestaError('NO_ENCONTRADO (inexistente o de otro autor)'),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/resenas',
    tags: ['resenas'],
    summary: 'Listar reseñas visibles de una barbería (más recientes primero)',
    security: SEGURIDAD_OPCIONAL,
    request: {
      params: parametroId,
      query: z.object({
        pagina: z.string().optional(),
        limite: z.string().optional(),
        barberoId: z.uuid().optional(),
        calificacion: z.string().optional(),
      }),
    },
    responses: {
      200: {
        description:
          'Listado paginado y filtrable con promedio global, distribución 1–5 y promedio por barbero',
        content: { 'application/json': { schema: esquemaRespuestaResenasDoc } },
      },
      401: respuestaError(
        'TOKEN_VENCIDO o AUTENTICACION_REQUERIDA solo si se envía `Authorization` con un token malo (D-115: sin cabecera se atiende como invitado)',
      ),
      403: respuestaError('TERMINOS_PENDIENTES'),
      404: respuestaError('NO_ENCONTRADO (barbería inexistente o no visible)'),
      422: respuestaError('DATOS_INVALIDOS'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/resenas/{resenaId}/reportar',
    tags: ['resenas'],
    summary: 'Reportar una reseña de la barbería para revisión manual (solo propietario)',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosReporte,
      body: { content: { 'application/json': { schema: esquemaReportarResenaDoc } } },
    },
    responses: {
      201: {
        description: 'Reporte creado en estado PENDIENTE sin ocultar la reseña',
        content: { 'application/json': { schema: esquemaRespuestaReporteResenaDoc } },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      403: respuestaError('ACCESO_DENEGADO o TERMINOS_PENDIENTES'),
      404: respuestaError('NO_ENCONTRADO (barbería sin membresía o reseña de otra barbería)'),
      409: respuestaError('RESENA_YA_REPORTADA'),
      422: respuestaError('DATOS_INVALIDOS'),
    },
  });
};
