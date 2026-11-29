// Rutas de notificaciones para OpenAPI (§10.7).
import type { RegistrarDocumentacion } from '../../compartido/documentacion';
import { respuestaError, SEGURIDAD_BEARER } from '../../compartido/documentacion';
import { esquemaBorrarTokenPush, esquemaRegistroTokenPush } from './esquemas';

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
};
