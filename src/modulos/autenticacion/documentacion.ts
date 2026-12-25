// Rutas de autenticacion para OpenAPI (§10.7). Las de clave propia se retiraron (D-40). T2.5:
// GET /invitaciones/mias y PATCH /invitaciones/{id} (ADM-04, CU-20).
import { z } from 'zod';

import type { RegistrarDocumentacion } from '../../compartido/documentacion';
import { respuestaError, SEGURIDAD_BEARER } from '../../compartido/documentacion';
import {
  esquemaAceptarTerminos,
  esquemaCambioCorreo,
  esquemaCanjeFirebase,
  esquemaCerrarSesiones,
  esquemaCorreoVerificacion,
  esquemaEdicionPerfil,
  esquemaEliminarCuenta,
  esquemaRecuperarClave,
  esquemaRespuestaAceptarTerminos,
  esquemaRespuestaCambioCorreo,
  esquemaRespuestaCorreoConfirmado,
  esquemaRespuestaMetodosAcceso,
  esquemaRespuestaEdicionPerfil,
  esquemaRespuestaFotoPerfilDoc,
  esquemaRespuestaInvitacion,
  esquemaRespuestaInvitacionesDoc,
  esquemaRespuestaInvitacionRespondidaDoc,
  esquemaRespuestaPerfil,
  esquemaRespuestaRecuperacionDoc,
  esquemaRespuestaRenovacion,
  esquemaRespuestaRenovacionPanel,
  esquemaRespuestaSesionFirebase,
  esquemaRespuestaSesionPanel,
  esquemaTokenSesion,
} from './esquemas';

export const registrarAutenticacion: RegistrarDocumentacion = (registro) => {
  registro.registerPath({
    method: 'post',
    path: '/autenticacion/firebase',
    tags: ['autenticacion'],
    summary: 'Canjear el ID token de Firebase por la sesión de la API (AUT-01, AUT-02, D-40)',
    description:
      'Verifica el token con firebase-admin verifyIdToken y solo el projectId (FIREBASE_PROYECTO_ID). Busca por el uid; si no, vincula por correo con un usuario sin cuenta de Firebase; si no existe, lo crea con teléfono nulo (perfilCompleto falso). Abre una sesión nueva por dispositivo (D-04). Límite por IP por hora: FIREBASE_CANJE_LIMITE_POR_IP, 20 por defecto, contando también las rechazadas (D-15).',
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaCanjeFirebase.meta({ id: 'EntradaCanjeFirebase' }),
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Sesión abierta (usuario encontrado, vinculado o creado)',
        content: { 'application/json': { schema: esquemaRespuestaSesionFirebase } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA: token mal formado, vencido, de otro proyecto, o usuario inactivo, sin distinguir (D-02, D-05)',
      ),
      403: respuestaError('CORREO_NO_VERIFICADO: el token no trae el correo verificado'),
      409: respuestaError(
        'CORREO_REGISTRADO: ese correo ya está vinculado con otra cuenta de Firebase',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: los detalles dicen qué campo falla; también si el correo del token supera 120 caracteres',
      ),
      429: respuestaError('DEMASIADAS_SOLICITUDES: límite de canjes por IP'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/autenticacion/correo-verificacion',
    tags: ['autenticacion'],
    summary: 'Enviar correo de verificación propio con enlace a /accion-cuenta (AUT-01, D-81)',
    description:
      'Verifica el ID token de Firebase aceptando tokens con correo sin verificar. Toma destinatario y nombre exclusivamente del token (nunca del cuerpo). Si ya está verificado responde 204 sin enviar. Si no, valida el límite (1/min y 5/h por usuario, más límite por IP), responde 204 inmediatamente y en segundo plano genera el enlace con firebase-admin, extrae solo oobCode y envía un correo HTML en español hacia URL_PANEL/accion-cuenta?mode=verifyEmail&oobCode=… sin registrar correo, enlace ni oobCode.',
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaCorreoVerificacion.meta({ id: 'EntradaCorreoVerificacion' }),
          },
        },
      },
    },
    responses: {
      204: { description: 'Envío programado (o correo ya verificado)' },
      401: respuestaError('AUTENTICACION_REQUERIDA: ID token inválido, vencido o sin correo'),
      422: respuestaError('DATOS_INVALIDOS: falta idToken o viene un campo extra'),
      429: respuestaError('DEMASIADAS_SOLICITUDES: límite por usuario (1/min, 5/h) o por IP'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/autenticacion/recuperar-clave',
    tags: ['autenticacion'],
    summary: 'Solicitar correo de restablecimiento de contraseña (AUT-07, D-81)',
    description:
      'Aplica límite por IP y por correo normalizado (1/min y 5/h) y responde siempre 202 neutro antes de consultar Firebase o enviar SMTP, para no revelar cuentas por respuesta ni por tiempo. En segundo plano genera el enlace con firebase-admin, extrae solo oobCode y envía un correo HTML en español hacia URL_PANEL/accion-cuenta?mode=resetPassword&oobCode=… si la cuenta existe.',
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaRecuperarClave.meta({ id: 'EntradaRecuperarClave' }),
          },
        },
      },
    },
    responses: {
      202: {
        description: 'Solicitud recibida (respuesta neutra exista o no la cuenta)',
        content: { 'application/json': { schema: esquemaRespuestaRecuperacionDoc } },
      },
      422: respuestaError('DATOS_INVALIDOS: correo inválido o campo extra'),
      429: respuestaError('DEMASIADAS_SOLICITUDES: límite por correo (1/min, 5/h) o por IP'),
    },
  });

  const cuerpoToken = {
    body: {
      required: true,
      content: {
        'application/json': { schema: esquemaTokenSesion.meta({ id: 'EntradaTokenSesion' }) },
      },
    },
  };

  registro.registerPath({
    method: 'post',
    path: '/autenticacion/renovar',
    tags: ['autenticacion'],
    summary: 'Renovar el token de acceso sin pedir la contraseña (AUT-04)',
    description:
      'Rota la sesión: el token enviado queda revocado y se devuelve otro con 30 días nuevos (D-03, D-17).',
    request: cuerpoToken,
    responses: {
      200: {
        description: 'Tokens nuevos',
        content: { 'application/json': { schema: esquemaRespuestaRenovacion } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA: token vencido, revocado, inexistente o usuario inactivo (D-02, D-05)',
      ),
      422: respuestaError('DATOS_INVALIDOS: los detalles dicen qué campo falla'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/autenticacion/cerrar-sesion',
    tags: ['autenticacion'],
    summary: 'Cerrar la sesión de este dispositivo (AUT-03)',
    description:
      'Revoca solo esa sesión si pertenece al usuario. Responde 204 también si ya estaba revocada, no existe o es de otro usuario (D-17, D-149).',
    security: SEGURIDAD_BEARER,
    request: cuerpoToken,
    responses: {
      204: { description: 'Sesión cerrada' },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: falta el token de acceso o no sirve',
      ),
      422: respuestaError('DATOS_INVALIDOS: los detalles dicen qué campo falla'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/autenticacion/panel/firebase',
    tags: ['autenticacion'],
    summary: 'Canjear el ID token de Firebase para el panel web con cookie HttpOnly (D-149)',
    description:
      'Exige cabecera Origin presente en ORIGENES_CORS. Verifica el ID token igual que /autenticacion/firebase y entrega el token de renovación exclusivamente en una cookie HttpOnly, SameSite=Strict, Path=/api/v1/autenticacion/panel (en producción Secure y nombre __Secure-barlis_panel). Vence a las 12 h de la última renovación y a los 7 días de iniciada, lo que ocurra primero.',
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaCanjeFirebase.meta({ id: 'EntradaCanjeFirebasePanel' }),
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Sesión del panel abierta (cookie de renovación en Set-Cookie)',
        content: { 'application/json': { schema: esquemaRespuestaSesionPanel } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA: token mal formado, vencido, de otro proyecto, o usuario inactivo',
      ),
      403: respuestaError(
        'CORREO_NO_VERIFICADO o ACCESO_DENEGADO (Origin ausente o fuera de ORIGENES_CORS)',
      ),
      409: respuestaError(
        'CORREO_REGISTRADO: ese correo ya está vinculado con otra cuenta de Firebase',
      ),
      422: respuestaError('DATOS_INVALIDOS: los detalles dicen qué campo falla'),
      429: respuestaError('DEMASIADAS_SOLICITUDES: límite de canjes por IP'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/autenticacion/panel/renovar',
    tags: ['autenticacion'],
    summary: 'Renovar el token de acceso del panel usando la cookie HttpOnly (D-149)',
    description:
      'Exige Origin en ORIGENES_CORS y la cookie de sesión del panel. Rota la cookie conservando sesionId e iniciadaEn (máx. 12 h de inactividad y 7 días absolutos). Si el token fue rotado hace <= 30 s y la sesión sigue vigente, responde con un tokenAcceso nuevo sin rotar ni tocar la cookie; si fue rotado hace > 30 s, revoca toda la sesión.',
    responses: {
      200: {
        description: 'Token de acceso renovado',
        content: { 'application/json': { schema: esquemaRespuestaRenovacionPanel } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA: cookie ausente, vencida, revocada o usuario inactivo (limpia la cookie)',
      ),
      403: respuestaError('ACCESO_DENEGADO: Origin ausente o fuera de ORIGENES_CORS'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/autenticacion/panel/cerrar-sesion',
    tags: ['autenticacion'],
    summary: 'Cerrar la sesión del panel web con la cookie HttpOnly (D-149)',
    description:
      'Exige Origin en ORIGENES_CORS. Funciona solo con la cookie, revoca la sesión si existe, responde 204 y borra siempre la cookie.',
    responses: {
      204: { description: 'Sesión del panel cerrada y cookie eliminada' },
      403: respuestaError('ACCESO_DENEGADO: Origin ausente o fuera de ORIGENES_CORS'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/autenticacion/cerrar-sesiones',
    tags: ['autenticacion'],
    summary: 'Revocar todas las sesiones tras restablecer contraseña (D-149)',
    description:
      'Ruta pública con límite por IP. Exige un idToken de Firebase reciente (auth_time <= 5 min). Revoca todas las sesiones del usuario y borra sus dispositivos push. Responde 204 sin revelar si la cuenta existe.',
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaCerrarSesiones.meta({ id: 'EntradaCerrarTodasSesiones' }),
          },
        },
      },
    },
    responses: {
      204: { description: 'Sesiones cerradas (respuesta neutra si la cuenta no existe)' },
      401: respuestaError('REAUTENTICACION_REQUERIDA: idToken inválido o > 5 min'),
      422: respuestaError('DATOS_INVALIDOS: falta idToken o campo extra'),
      429: respuestaError('DEMASIADAS_SOLICITUDES: límite por IP'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/usuarios/yo/sesiones/cerrar-otras',
    tags: ['autenticacion'],
    summary: 'Cerrar todas las sesiones salvo la actual (D-149)',
    description:
      'Autenticado y con idToken reciente del mismo usuario (auth_time <= 5 min). Revoca todas las sesiones del usuario salvo el sid actual y borra sus dispositivos push. Si el token de acceso no lleva sid responde TOKEN_VENCIDO para que el cliente renueve. Lista blanca de TERMINOS_PENDIENTES.',
    security: SEGURIDAD_BEARER,
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaCerrarSesiones.meta({ id: 'EntradaCerrarOtrasSesiones' }),
          },
        },
      },
    },
    responses: {
      204: { description: 'Demás sesiones revocadas y dispositivos push eliminados' },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA, TOKEN_VENCIDO (token vencido o sin sid) o REAUTENTICACION_REQUERIDA',
      ),
      422: respuestaError('DATOS_INVALIDOS: falta idToken o campo extra'),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/usuarios/yo',
    tags: ['autenticacion'],
    summary: 'Ver mi perfil y mis membresías (AUT-08)',
    description:
      'La app y el panel eligen la interfaz con las membresías: un cliente recibe la lista vacía (D-10, D-18). Incluye el contador del asesor de estilo para cualquier rol: `consultasIaRestantes` y `renuevaEn` (D-35, D-34), y el contador `notificacionesNoLeidas` de la bandeja (D-54).',
    security: SEGURIDAD_BEARER,
    responses: {
      200: {
        description: 'Perfil del usuario autenticado',
        content: { 'application/json': { schema: esquemaRespuestaPerfil } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)',
      ),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/usuarios/yo/aceptar-terminos',
    tags: ['autenticacion'],
    summary: 'Aceptar la versión vigente de Términos y Política de privacidad (D-53, RN-CTA-A)',
    description:
      'Registra la fecha y la versión vigente de Términos y Política de privacidad LOPDP, audita ACEPTAR_TERMINOS y desbloquea las rutas protegidas por TERMINOS_PENDIENTES. Lista blanca de TERMINOS_PENDIENTES.',
    security: SEGURIDAD_BEARER,
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaAceptarTerminos.meta({ id: 'EntradaAceptarTerminos' }),
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Términos vigentes aceptados',
        content: { 'application/json': { schema: esquemaRespuestaAceptarTerminos } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: versión ausente, distinta de VERSION_TERMINOS_VIGENTE o campo extra',
      ),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/usuarios/yo',
    tags: ['autenticacion'],
    summary: 'Editar mi nombre o mi teléfono (AUT-05)',
    description:
      'Al menos uno de los dos, con las reglas y la normalización de §11.4. El correo no cambia en el MVP: enviarlo responde DATOS_INVALIDOS.',
    security: SEGURIDAD_BEARER,
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaEdicionPerfil.meta({ id: 'EntradaEdicionPerfil' }),
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Perfil editado',
        content: { 'application/json': { schema: esquemaRespuestaEdicionPerfil } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)',
      ),
      422: respuestaError('DATOS_INVALIDOS: los detalles dicen qué campo falla'),
    },
  });

  registro.registerPath({
    method: 'put',
    path: '/usuarios/yo/foto',
    tags: ['autenticacion'],
    summary: 'Subir o reemplazar mi foto de perfil (E4B.E, D-56)',
    description:
      'Multipart con un único campo `imagen` (JPEG o PNG por contenido, máx. 5 MB). Se recomprime a JPEG calidad 80 máx. 1024 px sin metadatos y se guarda como archivo privado bajo `usuarios/<usuarioId>/`. Devuelve una URL temporal firmada (10 min).',
    security: SEGURIDAD_BEARER,
    request: {
      body: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: z.object({ imagen: z.string().meta({ format: 'binary' }) }),
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Foto guardada',
        content: { 'application/json': { schema: esquemaRespuestaFotoPerfilDoc } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)',
      ),
      422: respuestaError('DATOS_INVALIDOS: formato distinto de JPEG/PNG, archivo vacío o > 5 MB'),
    },
  });

  registro.registerPath({
    method: 'delete',
    path: '/usuarios/yo/foto',
    tags: ['autenticacion'],
    summary: 'Eliminar mi foto de perfil (E4B.E, D-56)',
    description: 'Quita la foto de perfil del usuario autenticado (204 también si no tenía foto).',
    security: SEGURIDAD_BEARER,
    responses: {
      204: { description: 'Foto eliminada' },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)',
      ),
    },
  });

  registro.registerPath({
    method: 'delete',
    path: '/usuarios/yo',
    tags: ['autenticacion'],
    summary: 'Eliminar y anonimizar mi cuenta (E4B.E, D-56, RNF-22)',
    description:
      'Lista blanca de TERMINOS_PENDIENTES (D-53). Exige `confirmacion: "ELIMINAR"` y un `idToken` de Firebase recién emitido (`auth_time` <= 5 min) de la misma cuenta; bloquea si es propietario activo de barbería activa o barbero con citas futuras asignadas (RN-CTA-B). En una transacción cancela citas futuras como cliente, borra lista de espera/dispositivos/notificaciones/preferencias/tokens, desactiva membresías, anonimiza `Usuario` y audita `ELIMINAR_CUENTA`; tras el commit avisa a barberos y borra archivos (RN-CTA-C).',
    security: SEGURIDAD_BEARER,
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaEliminarCuenta.meta({ id: 'EntradaEliminarCuenta' }),
          },
        },
      },
    },
    responses: {
      204: { description: 'Cuenta eliminada y anonimizada' },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA, TOKEN_VENCIDO o REAUTENTICACION_REQUERIDA (idToken inválido, ajeno o > 5 min)',
      ),
      409: respuestaError('PROPIETARIO_CON_BARBERIA_ACTIVA o CUENTA_BARBERO_CON_CITAS (RN-CTA-B)'),
      422: respuestaError('DATOS_INVALIDOS: confirmacion distinta de ELIMINAR o campo extra'),
    },
  });

  const ERROR_SESION = respuestaError(
    'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)',
  );
  const ERROR_ACCESO = respuestaError(
    'ACCESO_NO_DISPONIBLE: no se pudo consultar la cuenta en Firebase',
  );

  registro.registerPath({
    method: 'get',
    path: '/usuarios/yo/metodos-acceso',
    tags: ['autenticacion'],
    summary: 'Saber cómo entra mi cuenta (D-139)',
    description:
      'Consulta Firebase por uid y no escribe nada. `correoPorConfirmar` es verdadero si Firebase ya tiene otro correo verificado. Lista blanca de TERMINOS_PENDIENTES (D-53).',
    security: SEGURIDAD_BEARER,
    responses: {
      200: {
        description: 'Formas de entrar',
        content: { 'application/json': { schema: esquemaRespuestaMetodosAcceso } },
      },
      401: ERROR_SESION,
      429: respuestaError('DEMASIADAS_SOLICITUDES: 30 por minuto y usuario'),
      503: ERROR_ACCESO,
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/usuarios/yo/correo',
    tags: ['autenticacion'],
    summary: 'Pedir el cambio de correo (AUT-05, D-139)',
    description:
      'Solo cuentas de correo y contraseña. `idToken` del mismo usuario con `auth_time` <= 5 min. Responde 202 igual aunque el correo ya esté en uso y envía en segundo plano el enlace al correo nuevo (URL_PANEL/accion-cuenta?mode=verifyAndChangeEmail). El correo cambia solo al abrirlo. 1 envío por minuto y 5 por hora.',
    security: SEGURIDAD_BEARER,
    request: {
      body: {
        required: true,
        content: {
          'application/json': { schema: esquemaCambioCorreo.meta({ id: 'EntradaCambioCorreo' }) },
        },
      },
    },
    responses: {
      202: {
        description: 'Recibido',
        content: { 'application/json': { schema: esquemaRespuestaCambioCorreo } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA, TOKEN_VENCIDO o REAUTENTICACION_REQUERIDA (idToken inválido, ajeno o > 5 min)',
      ),
      409: respuestaError('CORREO_NO_CAMBIABLE: la cuenta usa Google'),
      422: respuestaError('DATOS_INVALIDOS: correo mal escrito, igual al actual o campo extra'),
      429: respuestaError('DEMASIADAS_SOLICITUDES'),
      503: ERROR_ACCESO,
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/usuarios/yo/correo/confirmar',
    tags: ['autenticacion'],
    summary: 'Poner en la base el correo ya confirmado (D-139)',
    description:
      'Sin cuerpo. Copia el correo verificado que Firebase tiene para ese uid; también lo hace el canje al iniciar sesión. Avisa una vez al correo anterior (salvo al deshacer). OCUPADO: otra cuenta ya lo usa y Firebase vuelve al anterior. Lista blanca de TERMINOS_PENDIENTES.',
    security: SEGURIDAD_BEARER,
    responses: {
      200: {
        description: 'Correo que queda en la cuenta',
        content: { 'application/json': { schema: esquemaRespuestaCorreoConfirmado } },
      },
      401: ERROR_SESION,
      429: respuestaError('DEMASIADAS_SOLICITUDES: 30 por minuto y usuario'),
      503: ERROR_ACCESO,
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/invitaciones/mias',
    tags: ['autenticacion'],
    summary: 'Ver mis invitaciones pendientes (ADM-04, CU-20)',
    description:
      'Las membresías INVITADO del usuario autenticado en barberías activas, por nombre de barbería; `id` es el de la membresía. Sin paginación ni parámetros.',
    security: SEGURIDAD_BEARER,
    responses: {
      200: {
        description: 'Invitaciones pendientes (puede ser [])',
        content: { 'application/json': { schema: esquemaRespuestaInvitacionesDoc } },
      },
      401: ERROR_SESION,
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/invitaciones/{id}',
    tags: ['autenticacion'],
    summary: 'Aceptar o rechazar una invitación (CU-20, D-06)',
    description:
      'Solo el invitado. ACEPTAR: la membresía pasa a ACTIVO y se crea su PerfilBarbero (`nombreVisible` = su nombre, `puedeEditarHorario` falso, sin servicios) o se reutiliza el que tenía (D-06). RECHAZAR: pasa a INACTIVO; el propietario puede reinvitar. De dos respuestas simultáneas gana una; la otra recibe NO_ENCONTRADO. Audita INVITACION_ACEPTADA o INVITACION_RECHAZADA. Después, GET /usuarios/yo muestra la membresía.',
    security: SEGURIDAD_BEARER,
    request: {
      params: z.object({ id: z.string().meta({ description: 'Id de la membresía (UUID)' }) }),
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaRespuestaInvitacion.meta({ id: 'EntradaRespuestaInvitacion' }),
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Invitación respondida; `barberoId` es null al rechazar',
        content: { 'application/json': { schema: esquemaRespuestaInvitacionRespondidaDoc } },
      },
      401: ERROR_SESION,
      404: respuestaError(
        'NO_ENCONTRADO: de otro usuario, inexistente, que ya no está INVITADO o de una barbería inactiva, sin distinguir (D-06)',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: `respuesta` ausente o distinta de ACEPTAR/RECHAZAR, campo extra o id que no es UUID',
      ),
    },
  });
};
