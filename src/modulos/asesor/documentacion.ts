// Rutas del asesor de estilo para OpenAPI (§10.7).
import type { RegistrarDocumentacion } from '../../compartido/documentacion';
import { respuestaError, SEGURIDAD_BEARER } from '../../compartido/documentacion';
import { z } from 'zod';

import {
  esquemaConsultaBarberiasPorEstilo,
  esquemaRespuestaBarberiasPorEstilo,
  esquemaRespuestaCortesDisponibles,
  esquemaRespuestaConsultaEstilo,
  esquemaRespuestaConsultaEstiloApp,
  esquemaRespuestaPruebatelo,
} from '../../compartido/contrato';
import {
  esquemaConsentimientoIa,
  esquemaEntradaConsultaEstilo,
  esquemaEntradaPruebatelo,
  esquemaRespuestaConsentimientoIa,
} from './esquemas';

export const registrarAsesor: RegistrarDocumentacion = (registro) => {
  registro.registerPath({
    method: 'put',
    path: '/usuarios/yo/consentimiento-ia',
    tags: ['asesor'],
    summary: 'Dar o retirar el consentimiento del asesor de estilo (IA-01, RN-28)',
    description:
      'true guarda la fecha de ahora (si ya había, la conserva); false la pone en null. Cada cambio queda en la auditoría del usuario, sin barbería. Cualquier usuario autenticado (D-31).',
    security: SEGURIDAD_BEARER,
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaConsentimientoIa.meta({ id: 'EntradaConsentimientoIa' }),
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Consentimiento actualizado',
        content: { 'application/json': { schema: esquemaRespuestaConsentimientoIa } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: falta el token de acceso o no sirve',
      ),
      422: respuestaError('DATOS_INVALIDOS: los detalles dicen qué campo falla'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/asesor-estilo',
    tags: ['asesor'],
    summary: 'Analizar una foto y recomendar estilos de la lista fija (IA-03, IA-04, D-48, D-49)',
    description:
      'Asesor de la app sin barbería (D-76). Multipart con los archivos `frente` (obligatorio), `perfil` y `nuca` (opcionales), cada uno una vez, JPEG o PNG por contenido y de hasta 5 MB; cualquier otro campo o archivo es 422. Si el cuerpo excede, drena hasta 20 MB antes de responder 422 y corta la conexión más allá. Las fotos se envían juntas al proveedor y la consulta descuenta 1. Solo viven en memoria, se limpia con buffer.fill(0) en finally y nunca se guarda (RN-27). Recomienda hasta 3 estilos de ESTILOS_CORTE y guarda ConsultaEstilo con barberiaId nulo. Comparte con POST /barberias/:id/asesor-estilo el tope antiabuso diario de análisis (IA_LIMITE_ANALISIS_DIARIO, día de America/Guayaquil, D-102; el cliente no lo ve). Devuelve pruebasRestantes y renuevaEn (día 1 del mes siguiente) para decidir si la app pide sola la simulación.',
    security: SEGURIDAD_BEARER,
    request: {
      body: {
        required: true,
        content: { 'multipart/form-data': { schema: esquemaEntradaConsultaEstilo } },
      },
    },
    responses: {
      409: respuestaError(
        'SIN_CORTES_DISPONIBLES: ninguna barbería ofrece un corte recomendable; no llama a la IA ni descuenta (D-131)',
      ),
      200: {
        description: 'Rasgos y estilos recomendados',
        content: {
          'application/json': {
            schema: esquemaRespuestaConsultaEstiloApp.meta({ id: 'RespuestaConsultaEstiloApp' }),
          },
        },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: falta el token de acceso o no sirve',
      ),
      403: respuestaError('CONSENTIMIENTO_IA_REQUERIDO o TERMINOS_PENDIENTES'),
      422: respuestaError(
        'DATOS_INVALIDOS (archivo ausente, > 5 MB, tipo distinto a JPEG/PNG o campos extra) o IMAGEN_NO_VALIDA (no descuenta)',
      ),
      429: respuestaError(
        'LIMITE_IA_ALCANZADO (con detalles.renuevaEn, RN-29) o DEMASIADAS_SOLICITUDES: tope de intentos por hora o por día (con detalles.renuevaEn, D-129), u otra consulta o subida en curso (sin detalles, RN-IA-C)',
      ),
      503: respuestaError('IA_NO_DISPONIBLE: fallo, salida inválida o timeout; no descuenta'),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/asesor-estilo/barberias',
    tags: ['asesor'],
    summary: 'Dónde hacértelo: barberías publicadas que ofrecen un estilo (D-48, D-49)',
    description:
      'Lista paginada de barberías publicadas y activas que tienen al menos un servicio activo con el estilo pedido ofrecido por al menos un barbero activo (D-33). Devuelve una fila por barbería con su servicio elegible más económico (precioDesde y duracionMinutos) y hasta 3 fotos recientes del portafolio de ese estilo (D-74). Sin `lat` ni `lng`, ordenada por precioDesde ascendente y luego nombre de la barbería. Con `lat` y `lng` (juntos, en rango; solo se usan durante la consulta, RN-BUS-A), ordenada por cercanía, sin coordenadas al final y con los empates por precio, nombre e id; `barberia.distanciaKm` trae los km con 1 decimal (D-135).',
    security: SEGURIDAD_BEARER,
    request: {
      query: esquemaConsultaBarberiasPorEstilo,
    },
    responses: {
      200: {
        description: 'Barberías que ofrecen el estilo',
        content: {
          'application/json': {
            schema: esquemaRespuestaBarberiasPorEstilo.meta({ id: 'RespuestaBarberiasPorEstilo' }),
          },
        },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: falta el token de acceso o no sirve',
      ),
      403: respuestaError('TERMINOS_PENDIENTES'),
      422: respuestaError(
        'DATOS_INVALIDOS: estilo ausente o fuera de ESTILOS_CORTE, paginación inválida, o lat/lng sueltos o fuera de rango',
      ),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/asesor-estilo/cortes-disponibles',
    tags: ['asesor'],
    summary: 'Si hay algún corte que el asesor pueda recomendar (D-131)',
    description:
      '`hayCortes` es true si alguna barbería que acepta reservas tiene un servicio activo que marca un corte recomendable y un barbero que lo atiende. La app lo pide al entrar al asesor sin barbería, antes del consentimiento y de la cámara.',
    security: SEGURIDAD_BEARER,
    responses: {
      200: {
        description: 'Si hay cortes para recomendar',
        content: {
          'application/json': {
            schema: esquemaRespuestaCortesDisponibles.meta({ id: 'RespuestaCortesDisponibles' }),
          },
        },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: falta el token de acceso o no sirve',
      ),
      403: respuestaError('TERMINOS_PENDIENTES'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/asesor-estilo/pruebatelo',
    tags: ['asesor'],
    summary:
      'Pruébatelo: simular un corte recomendable de ESTILOS_CORTE sobre la foto (IA-10, D-36, D-50)',
    description:
      'Único endpoint de Pruébatelo (D-50), detrás de la bandera `pruebatelo`: apagada para ese usuario, 404 como si la ruta no existiera. Multipart con el campo `estilo` (código de ESTILOS_CORTE) y un solo archivo `imagen` (JPEG o PNG por contenido, hasta 5 MB; drena hasta 10 MB si excede y corta la conexión más allá). Devuelve la imagen simulada en base64 (la app muestra el aviso "simulación"). Límite propio de IA_LIMITE_PRUEBATELO_MENSUAL (6) al mes en America/Guayaquil (D-76, D-102), manual o automático. Ni la foto ni la imagen generada se guardan ni se registran (RN-27, RN-IA-B).',
    security: SEGURIDAD_BEARER,
    request: {
      body: {
        required: true,
        content: { 'multipart/form-data': { schema: esquemaEntradaPruebatelo } },
      },
    },
    responses: {
      200: {
        description: 'Imagen simulada y pruebas restantes del mes',
        content: {
          'application/json': {
            schema: esquemaRespuestaPruebatelo.meta({ id: 'RespuestaPruebatelo' }),
          },
        },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: falta el token de acceso o no sirve',
      ),
      403: respuestaError('CONSENTIMIENTO_IA_REQUERIDO o TERMINOS_PENDIENTES'),
      404: respuestaError('NO_ENCONTRADO: bandera pruebatelo apagada'),
      422: respuestaError(
        'DATOS_INVALIDOS: estilo ausente, fuera de ESTILOS_CORTE o de catálogo (D-131), o archivo inválido',
      ),
      429: respuestaError(
        'LIMITE_IA_ALCANZADO: ya usó las pruebas del mes (con detalles.renuevaEn, D-36, D-76)',
      ),
      503: respuestaError(
        'IA_NO_DISPONIBLE: el proveedor falló, devolvió una imagen inválida o no respondió a tiempo; no descuenta',
      ),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/asesor-estilo',
    tags: ['asesor'],
    summary: 'Analizar una foto y recomendar servicios de la barbería (IA-03, IA-04, IA-07)',
    description:
      'Flujo desde una barbería (D-48, D-76). Multipart con los archivos `frente` (obligatorio), `perfil` y `nuca` (opcionales), cada uno una vez, JPEG o PNG por contenido y de hasta 5 MB (drena hasta 20 MB si excede); una consulta descuenta 1. Las fotos solo viven en memoria, se limpia con buffer.fill(0) en finally y nunca se guarda (RN-27). Si la barbería marca cortes en sus servicios, la IA elige entre los que ofrece y cada recomendación trae `estilo` y el servicio más barato que lo lleva (D-131); si no, elige entre los servicios y `estilo` es null.',
    security: SEGURIDAD_BEARER,
    request: {
      params: z.object({ id: z.uuid() }),
      body: {
        required: true,
        content: { 'multipart/form-data': { schema: esquemaEntradaConsultaEstilo } },
      },
    },
    responses: {
      200: {
        description: 'Rasgos y recomendaciones',
        content: {
          'application/json': {
            schema: esquemaRespuestaConsultaEstilo.meta({ id: 'RespuestaConsultaEstilo' }),
          },
        },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: falta el token de acceso o no sirve',
      ),
      403: respuestaError('CONSENTIMIENTO_IA_REQUERIDO o TERMINOS_PENDIENTES'),
      404: respuestaError('NO_ENCONTRADO: barbería inexistente, inactiva o no publicada'),
      422: respuestaError(
        'DATOS_INVALIDOS (archivo ausente, > 5 MB, no JPEG/PNG o campos extra) o IMAGEN_NO_VALIDA (no descuenta)',
      ),
      429: respuestaError(
        'LIMITE_IA_ALCANZADO (con detalles.renuevaEn, RN-29) o DEMASIADAS_SOLICITUDES: tope de intentos por hora o por día (con detalles.renuevaEn, D-129), u otra consulta o subida en curso (sin detalles, RN-IA-C)',
      ),
      503: respuestaError(
        'IA_NO_DISPONIBLE: el proveedor falló, devolvió una salida inválida o no respondió a tiempo; no descuenta',
      ),
    },
  });
};
