// Rutas del asesor de estilo para OpenAPI (§10.7).
import type { RegistrarDocumentacion } from '../../compartido/documentacion';
import { respuestaError, SEGURIDAD_BEARER } from '../../compartido/documentacion';
import { z } from 'zod';

import {
  esquemaRespuestaConsultaEstilo,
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
    path: '/barberias/{id}/asesor-estilo',
    tags: ['asesor'],
    summary: 'Analizar una foto y recomendar servicios de la barbería (IA-03, IA-04, IA-07)',
    description:
      'Multipart con un solo campo de archivo `imagen` (JPEG o PNG verificado por contenido, hasta 5 MB) y sin otros campos. La foto se procesa en memoria, se envía solo al proveedor de IA y se descarta; se guardan los rasgos y las recomendaciones (RN-27). Orden: autenticación, barbería publicada y activa, consentimiento, límite diario (día de America/Guayaquil, sumando todas las barberías, D-34), una consulta en curso por usuario, archivo, foto útil y proveedor. Hasta 3 servicios activos de esa barbería, sin repetidos y con el motivo de hasta 200 caracteres (RN-30); sin coincidencias, `sinCoincidencias` true y lista vacía. Descuenta solo si el análisis termina. `pruebateloDisponible` es el valor de la bandera `pruebatelo` para ese usuario (D-36). Cualquier usuario autenticado (D-31).',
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
      403: respuestaError('CONSENTIMIENTO_IA_REQUERIDO: falta el consentimiento (RN-28)'),
      404: respuestaError('NO_ENCONTRADO: barbería inexistente, inactiva o no publicada'),
      422: respuestaError(
        'DATOS_INVALIDOS (archivo ausente, de más de 5 MB, que no es JPEG ni PNG, repetido o con campos extra) o IMAGEN_NO_VALIDA (la foto no muestra un solo rostro reconocible; no descuenta)',
      ),
      429: respuestaError(
        'LIMITE_IA_ALCANZADO (con detalles.renuevaEn, RN-29) o DEMASIADAS_SOLICITUDES (otra consulta del mismo usuario en curso, RN-IA-C)',
      ),
      503: respuestaError(
        'IA_NO_DISPONIBLE: el proveedor falló, devolvió una salida inválida o no respondió a tiempo; no descuenta',
      ),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/asesor-estilo/pruebatelo',
    tags: ['asesor'],
    summary: 'Pruébatelo: simular un servicio sobre la foto (IA-10, D-36)',
    description:
      'Detrás de la bandera `pruebatelo`: apagada para ese usuario, 404 como si la ruta no existiera. Multipart con el campo `servicioId` (servicio activo de esa barbería) y un solo archivo `imagen` (JPEG o PNG verificado por contenido, hasta 5 MB), sin otros campos. Orden: autenticación, bandera, barbería publicada y activa y servicio, consentimiento, límite propio de `IA_LIMITE_PRUEBATELO_DIARIO` (2) por usuario y día de America/Guayaquil, sumando todas las barberías (D-34) y aparte del de consultas, archivo y proveedor. Devuelve la imagen simulada en base64 (la app muestra el aviso "simulación"). Ni la foto ni la imagen generada se guardan ni se registran (RN-27, RN-IA-B); solo queda un UsoPruebatelo, y solo si la generación termina. Cualquier usuario autenticado (D-31).',
    security: SEGURIDAD_BEARER,
    request: {
      params: z.object({ id: z.uuid() }),
      body: {
        required: true,
        content: { 'multipart/form-data': { schema: esquemaEntradaPruebatelo } },
      },
    },
    responses: {
      200: {
        description: 'Imagen simulada y pruebas restantes del día',
        content: {
          'application/json': {
            schema: esquemaRespuestaPruebatelo.meta({ id: 'RespuestaPruebatelo' }),
          },
        },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: falta el token de acceso o no sirve',
      ),
      403: respuestaError('CONSENTIMIENTO_IA_REQUERIDO: falta el consentimiento (RN-28)'),
      404: respuestaError(
        'NO_ENCONTRADO: bandera pruebatelo apagada, barbería inexistente, inactiva o no publicada, o servicio que no es activo de esa barbería',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: servicioId ausente o que no es UUID, o archivo ausente, de más de 5 MB, que no es JPEG ni PNG, repetido o con campos extra',
      ),
      429: respuestaError(
        'LIMITE_IA_ALCANZADO: ya usó las pruebas del día (con detalles.renuevaEn, D-36)',
      ),
      503: respuestaError(
        'IA_NO_DISPONIBLE: el proveedor falló, devolvió una imagen inválida o no respondió a tiempo; no descuenta',
      ),
    },
  });
};
