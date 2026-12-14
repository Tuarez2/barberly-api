// Rutas de notificaciones y lista de espera para OpenAPI (§10.7).
import { z } from 'zod';

import {
  esquemaActualizarPreferenciasNotificaciones,
  esquemaCrearListaEspera,
  esquemaRespuestaInscripcionEspera,
  esquemaRespuestaListaEspera,
  esquemaRespuestaNotificacion,
  esquemaRespuestaNotificaciones,
  esquemaRespuestaPreferenciasNotificaciones,
} from '../../compartido/contrato';
import type { RegistrarDocumentacion } from '../../compartido/documentacion';
import { respuestaError, SEGURIDAD_BEARER } from '../../compartido/documentacion';
import {
  esquemaBorrarTokenPush,
  esquemaConsultaNotificaciones,
  esquemaRegistroTokenPush,
} from './esquemas';

const parametroId = z.object({ id: z.uuid() });
const parametroBarberiaNotificacion = z.object({ id: z.uuid(), notificacionId: z.uuid() });

export const registrarNotificaciones: RegistrarDocumentacion = (registro) => {
  registro.registerPath({
    method: 'put',
    path: '/usuarios/yo/token-push',
    tags: ['notificaciones'],
    summary: 'Registrar o renovar el token push del dispositivo (NOT-03)',
    description:
      'Upsert por token (D-30): lo crea o lo reasigna al usuario, activo y con ultimoUsoEn ahora. Máximo 10 dispositivos activos por usuario: al pasar de 10 se desactiva el de ultimoUsoEn más antiguo. La app lo llama tras iniciar sesión o registrarse y en cada apertura con sesión vigente.',
    security: SEGURIDAD_BEARER,
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaRegistroTokenPush.meta({ id: 'EntradaRegistroTokenPush' }),
          },
        },
      },
    },
    responses: {
      204: { description: 'Dispositivo registrado' },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: falta el token de acceso o no sirve',
      ),
      422: respuestaError('DATOS_INVALIDOS: los detalles dicen qué campo falla'),
    },
  });

  registro.registerPath({
    method: 'delete',
    path: '/usuarios/yo/token-push',
    tags: ['notificaciones'],
    summary: 'Borrar el token push del dispositivo (NOT-03)',
    description:
      'La app lo llama antes de cerrar sesión. También responde 204 sin cambios si el token no existe o es de otro usuario.',
    security: SEGURIDAD_BEARER,
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaBorrarTokenPush.meta({ id: 'EntradaBorrarTokenPush' }),
          },
        },
      },
    },
    responses: {
      204: { description: 'El dispositivo ya no recibe avisos' },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: falta el token de acceso o no sirve',
      ),
      422: respuestaError('DATOS_INVALIDOS: los detalles dicen qué campo falla'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/lista-espera',
    tags: ['notificaciones'],
    summary: 'Unirse a la lista de espera de un día lleno (NOT-04)',
    description:
      'Inscribe al usuario autenticado para un servicio, barbero opcional (omitido = cualquiera) y fecha local (AAAA-MM-DD) sin horarios libres. Repetir una inscripción idéntica devuelve 200 con la existente. Máximo 5 inscripciones vigentes por cliente (D-52).',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametroId,
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaCrearListaEspera.meta({ id: 'EntradaCrearListaEspera' }),
          },
        },
      },
    },
    responses: {
      200: {
        description: 'La inscripción idéntica ya existía (idempotente)',
        content: {
          'application/json': {
            schema: esquemaRespuestaInscripcionEspera.meta({ id: 'RespuestaInscripcionEspera' }),
          },
        },
      },
      201: {
        description: 'Inscripción creada',
        content: {
          'application/json': {
            schema: esquemaRespuestaInscripcionEspera,
          },
        },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      404: respuestaError('NO_ENCONTRADO: barbería, servicio o barbero inexistente o ajeno'),
      409: respuestaError(
        'RECURSO_INACTIVO, LIMITE_LISTA_ESPERA (máx. 5) o HAY_HORARIOS_DISPONIBLES',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS, SERVICIO_NO_OFRECIDO, HORARIO_PASADO, FECHA_DEMASIADO_LEJANA o FUERA_DE_HORARIO',
      ),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/lista-espera/mias',
    tags: ['notificaciones'],
    summary: 'Listar mis inscripciones vigentes en lista de espera (NOT-04)',
    description:
      'Devuelve solo las inscripciones vigentes (fecha >= hoy local de su barbería) del usuario autenticado, ordenadas por fecha y creación ascendente (D-52).',
    security: SEGURIDAD_BEARER,
    responses: {
      200: {
        description: 'Inscripciones vigentes del usuario',
        content: {
          'application/json': {
            schema: esquemaRespuestaListaEspera.meta({ id: 'RespuestaListaEspera' }),
          },
        },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
    },
  });

  registro.registerPath({
    method: 'delete',
    path: '/lista-espera/{id}',
    tags: ['notificaciones'],
    summary: 'Salir de una lista de espera (NOT-04)',
    description: 'Elimina una inscripción propia. Si no existe o es de otro usuario responde 404.',
    security: SEGURIDAD_BEARER,
    request: { params: parametroId },
    responses: {
      204: { description: 'Inscripción eliminada' },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      404: respuestaError('NO_ENCONTRADO: inscripción inexistente o ajena'),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/notificaciones',
    tags: ['notificaciones'],
    summary: 'Listar mi bandeja de notificaciones con cursor (E4B.D, D-54)',
    description:
      'Devuelve las notificaciones del usuario autenticado ordenadas por creadoEn DESC, id DESC con paginación por cursor (`antesDe` = `<creadoEn ISO>|<id UUID>`). `meta.noLeidas` se incluye solo en la primera página (sin `antesDe`).',
    security: SEGURIDAD_BEARER,
    request: { query: esquemaConsultaNotificaciones },
    responses: {
      200: {
        description: 'Página de notificaciones del usuario',
        content: {
          'application/json': {
            schema: esquemaRespuestaNotificaciones.meta({ id: 'RespuestaNotificaciones' }),
          },
        },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      422: respuestaError(
        'DATOS_INVALIDOS: límite fuera de rango, cursor inválido o parámetro extra',
      ),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/notificaciones/leidas',
    tags: ['notificaciones'],
    summary: 'Marcar todas mis notificaciones como leídas (E4B.D, D-54)',
    description: 'Fija leidaEn en todas las notificaciones propias con leidaEn nulo.',
    security: SEGURIDAD_BEARER,
    responses: {
      204: { description: 'Todas las notificaciones propias quedaron leídas' },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/notificaciones/{id}/leida',
    tags: ['notificaciones'],
    summary: 'Marcar una notificación como leída (E4B.D, D-54)',
    description:
      'Idempotente: si leidaEn es nulo lo fija en ahora; si ya estaba leída conserva su fecha. Solo aplica a avisos de la app (barberiaId nulo, D-84). Ajena o inexistente responde 404.',
    security: SEGURIDAD_BEARER,
    request: { params: parametroId },
    responses: {
      200: {
        description: 'Notificación actualizada',
        content: {
          'application/json': {
            schema: esquemaRespuestaNotificacion.meta({ id: 'RespuestaNotificacion' }),
          },
        },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      404: respuestaError('NO_ENCONTRADO: notificación inexistente o ajena'),
      422: respuestaError('DATOS_INVALIDOS: id no es UUID'),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/notificaciones',
    tags: ['notificaciones'],
    summary: 'Listar bandeja de notificaciones del propietario por barbería (E4D.I, O3, D-84)',
    description:
      'Solo PROPIETARIO ACTIVO de la barbería (barbero → 403, otra barbería → 404). Devuelve únicamente avisos del propietario de esa barbería (barberiaId = :id) con paginación por cursor (`antesDe` = `<creadoEn ISO>|<id UUID>`). `meta.noLeidas` se incluye solo en la primera página.',
    security: SEGURIDAD_BEARER,
    request: { params: parametroId, query: esquemaConsultaNotificaciones },
    responses: {
      200: {
        description: 'Página de notificaciones del propietario para esta barbería',
        content: {
          'application/json': {
            schema: esquemaRespuestaNotificaciones,
          },
        },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      403: respuestaError('ACCESO_DENEGADO: solo el propietario puede consultar esta bandeja'),
      404: respuestaError('NO_ENCONTRADO: barbería inexistente o ajena'),
      422: respuestaError(
        'DATOS_INVALIDOS: límite fuera de rango, cursor inválido o parámetro extra',
      ),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/barberias/{id}/notificaciones/leidas',
    tags: ['notificaciones'],
    summary:
      'Marcar todas las notificaciones del propietario en la barbería como leídas (E4D.I, D-84)',
    description:
      'Solo PROPIETARIO ACTIVO de la barbería. Marca leidaEn únicamente en las notificaciones propias de esta barbería sin tocar otras barberías ni la bandeja de la app.',
    security: SEGURIDAD_BEARER,
    request: { params: parametroId },
    responses: {
      204: { description: 'Todas las notificaciones de la barbería quedaron leídas' },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      403: respuestaError('ACCESO_DENEGADO: solo el propietario puede marcar esta bandeja'),
      404: respuestaError('NO_ENCONTRADO: barbería inexistente o ajena'),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/barberias/{id}/notificaciones/{notificacionId}/leida',
    tags: ['notificaciones'],
    summary: 'Marcar una notificación del propietario en la barbería como leída (E4D.I, D-84)',
    description:
      'Solo PROPIETARIO ACTIVO de la barbería. Idempotente: conserva leidaEn si ya estaba leída. Si pertenece a otra barbería, a otro usuario o a la bandeja de la app responde 404.',
    security: SEGURIDAD_BEARER,
    request: { params: parametroBarberiaNotificacion },
    responses: {
      200: {
        description: 'Notificación actualizada',
        content: {
          'application/json': {
            schema: esquemaRespuestaNotificacion,
          },
        },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      403: respuestaError('ACCESO_DENEGADO: solo el propietario puede marcar esta bandeja'),
      404: respuestaError('NO_ENCONTRADO: barbería o notificación inexistente o de otra barbería'),
      422: respuestaError('DATOS_INVALIDOS: notificacionId no es UUID'),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/usuarios/yo/preferencias-notificaciones',
    tags: ['notificaciones'],
    summary: 'Consultar mis preferencias de notificaciones (NOT-07, D-55, D-68)',
    description:
      'Devuelve las categorías opcionales del usuario autenticado (`recordatorios`, `listaEspera`, `resenas` en `true` por defecto; `volver` en `null` hasta consentimiento explícito LOPDP) junto con el seguimiento de ocasiones preguntadas (`volverPreguntadoVeces`, `volverPreguntadoCitaId`). `CITA_CREADA` y `CITA_CANCELADA` siempre llegan (RN-NOT-D).',
    security: SEGURIDAD_BEARER,
    responses: {
      200: {
        description: 'Preferencias vigentes del usuario',
        content: {
          'application/json': {
            schema: esquemaRespuestaPreferenciasNotificaciones.meta({
              id: 'RespuestaPreferenciasNotificaciones',
            }),
          },
        },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/usuarios/yo/preferencias-notificaciones',
    tags: ['notificaciones'],
    summary: 'Actualizar mis preferencias de notificaciones (NOT-07, D-55, D-68)',
    description:
      'Actualiza al menos una categoría opcional (`recordatorios`, `listaEspera`, `resenas`, `volver`) o registra el cierre sin respuesta de la hoja de consentimiento con `omitirVolverCitaId` (D-68: 1.ª omisión mantiene `volver = null`, 2.ª omisión con otra cita guarda `false`). Si una categoría está apagada (o `volver` es `null`/`false`), no se envía push ni se guarda en la bandeja `Notificacion` (RN-NOT-D).',
    security: SEGURIDAD_BEARER,
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaActualizarPreferenciasNotificaciones.meta({
              id: 'EntradaActualizarPreferenciasNotificaciones',
            }),
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Preferencias actualizadas',
        content: {
          'application/json': {
            schema: esquemaRespuestaPreferenciasNotificaciones,
          },
        },
      },
      401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
      422: respuestaError('DATOS_INVALIDOS: cuerpo vacío, tipo no booleano o campo extra'),
    },
  });
};
