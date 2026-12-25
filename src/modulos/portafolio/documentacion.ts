// Documentacion OpenAPI del modulo de portafolio por barbero (E4D.F, D-74).
import { z } from 'zod';

import {
  type RegistrarDocumentacion,
  respuestaError,
  SEGURIDAD_BEARER,
  SEGURIDAD_OPCIONAL,
} from '../../compartido/documentacion';
import {
  esquemaEditarFotoPortafolioDoc,
  esquemaEliminarFotosPortafolioDoc,
  esquemaRespuestaAnalisisFotoPortafolioDoc,
  esquemaRespuestaFotoPortafolioDoc,
  esquemaRespuestaPortafolioDoc,
} from './esquemas';

const parametrosPerfil = z.object({ id: z.uuid(), perfilId: z.uuid() });
const parametrosFoto = z.object({ id: z.uuid(), fotoId: z.uuid() });
const parametrosBarberia = z.object({ id: z.uuid() });

const esquemaAnalisisMultipartDoc = z
  .object({
    imagen: z
      .string()
      .meta({ format: 'binary', description: 'JPEG o PNG de hasta 5 MB (solo memoria)' }),
  })
  .meta({ id: 'AnalisisFotoPortafolioEntrada' });

const esquemaSubidaMultipartDoc = z
  .object({
    imagen: z.string().meta({ format: 'binary', description: 'JPEG o PNG de hasta 5 MB' }),
    estilo: z.string().meta({ example: 'fade', description: 'Código de ESTILOS_CORTE (D-49)' }),
    descripcion: z
      .string()
      .max(120)
      .optional()
      .meta({ description: 'Descripción opcional de hasta 120 caracteres' }),
    consentimiento: z.literal('true').meta({
      example: 'true',
      description: 'Confirmación obligatoria de permiso de la persona (texto exacto "true")',
    }),
  })
  .meta({ id: 'SubidaFotoPortafolio' });

export const registrarPortafolio: RegistrarDocumentacion = (registro) => {
  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/barberos/{perfilId}/portafolio/analizar',
    tags: ['portafolio'],
    summary:
      'Analizar en memoria una foto antes de subirla al portafolio (sugiere estilo/descripción y detecta rostro frontal)',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosPerfil,
      body: { content: { 'multipart/form-data': { schema: esquemaAnalisisMultipartDoc } } },
    },
    responses: {
      200: {
        description:
          'Sugerencia opcional de estilo y descripción (texto plano ≤ 120) e indicador rostroFrontal; la imagen nunca se guarda',
        content: {
          'application/json': { schema: esquemaRespuestaAnalisisFotoPortafolioDoc },
        },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      403: respuestaError('TERMINOS_PENDIENTES'),
      404: respuestaError('NO_ENCONTRADO (barbería inactiva/ajena o perfil de otro barbero)'),
      422: respuestaError('DATOS_INVALIDOS (imagen faltante, corrupta, > 5 MB o campos extra)'),
      429: respuestaError(
        'LIMITE_IA_ALCANZADO (cupo mensual de la barbería) o DEMASIADAS_SOLICITUDES',
      ),
      503: respuestaError('IA_NO_DISPONIBLE (fallo, salida inválida o demora > 8 s)'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/barberos/{perfilId}/portafolio',
    tags: ['portafolio'],
    summary:
      'Subir una foto al portafolio del barbero (barbero dueño o propietario que atiende, máx. 30)',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosPerfil,
      body: { content: { 'multipart/form-data': { schema: esquemaSubidaMultipartDoc } } },
    },
    responses: {
      201: {
        description: 'Foto recomprimida sin EXIF/XMP y registrada en el portafolio',
        content: { 'application/json': { schema: esquemaRespuestaFotoPortafolioDoc } },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      403: respuestaError('TERMINOS_PENDIENTES'),
      404: respuestaError(
        'NO_ENCONTRADO (barbería inactiva/ajena, perfil ajeno o sin perfil activo)',
      ),
      409: respuestaError('LIMITE_PORTAFOLIO (el perfil ya tiene 30 fotos)'),
      422: respuestaError(
        'DATOS_INVALIDOS (consentimiento distinto de "true", estilo, descripción o imagen inválida)',
      ),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/barberos/{perfilId}/portafolio',
    tags: ['portafolio'],
    summary: 'Listar portafolio de un barbero (paginado por cursor, más recientes primero)',
    security: SEGURIDAD_OPCIONAL,
    request: {
      params: parametrosPerfil,
      query: z.object({
        estilo: z.string().optional(),
        cursor: z.string().optional(),
        limite: z.string().optional(),
      }),
    },
    responses: {
      200: {
        description:
          'Fotos del portafolio (con respaldo de consentimiento para propietario y barbero dueño)',
        content: { 'application/json': { schema: esquemaRespuestaPortafolioDoc } },
      },
      401: respuestaError(
        'TOKEN_VENCIDO o AUTENTICACION_REQUERIDA solo si se envía `Authorization` con un token malo (D-115: sin cabecera se atiende como invitado)',
      ),
      403: respuestaError('TERMINOS_PENDIENTES'),
      404: respuestaError('NO_ENCONTRADO (barbería no publicada o membresía inactiva)'),
      422: respuestaError('DATOS_INVALIDOS (estilo, cursor o límite inválido)'),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/barberias/{id}/portafolio/{fotoId}',
    tags: ['portafolio'],
    summary: 'Editar el estilo o la descripción de una foto (solo barbero dueño activo)',
    description: 'Envía al menos un campo. Usa null para quitar la descripción.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosFoto,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaEditarFotoPortafolioDoc } },
      },
    },
    responses: {
      200: {
        description: 'Foto actualizada con su imagen y respaldo de consentimiento originales',
        content: { 'application/json': { schema: esquemaRespuestaFotoPortafolioDoc } },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      403: respuestaError('ACCESO_DENEGADO (rol propietario) o TERMINOS_PENDIENTES'),
      404: respuestaError('NO_ENCONTRADO (foto inexistente, de otra barbería o de otro barbero)'),
      422: respuestaError('DATOS_INVALIDOS (cuerpo vacío, campos extra, estilo o descripción)'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/portafolio/eliminar',
    tags: ['portafolio'],
    summary: 'Eliminar un lote de fotos en una transacción (barbero dueño o propietario activo)',
    description: 'Envía entre 1 y 30 UUID distintos, sin distinguir mayúsculas y minúsculas.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaEliminarFotosPortafolioDoc } },
      },
    },
    responses: {
      204: { description: 'Fotos eliminadas con auditoría y retirada de archivos tras el commit' },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      403: respuestaError('ACCESO_DENEGADO o TERMINOS_PENDIENTES'),
      404: respuestaError('NO_ENCONTRADO (alguna foto no existe o es ajena; se conserva el lote)'),
      422: respuestaError('DATOS_INVALIDOS (cantidad, UUID inválido o repetido, o campos extra)'),
    },
  });

  registro.registerPath({
    method: 'delete',
    path: '/barberias/{id}/portafolio/{fotoId}',
    tags: ['portafolio'],
    summary: 'Eliminar una foto del portafolio (barbero dueño o propietario)',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosFoto },
    responses: {
      204: { description: 'Foto eliminada con auditoría y borrado del archivo en almacén' },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      403: respuestaError('ACCESO_DENEGADO o TERMINOS_PENDIENTES'),
      404: respuestaError('NO_ENCONTRADO (foto inexistente, de otra barbería o de otro barbero)'),
    },
  });
};
