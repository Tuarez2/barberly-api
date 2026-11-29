// Rutas del asesor de estilo para OpenAPI (§10.7).
import type { RegistrarDocumentacion } from '../../compartido/documentacion';
import { respuestaError, SEGURIDAD_BEARER } from '../../compartido/documentacion';
import { esquemaConsentimientoIa, esquemaRespuestaConsentimientoIa } from './esquemas';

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
};
