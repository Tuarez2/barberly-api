import { Router } from 'express';

import {
  limitarCanjeFirebasePorIp,
  limitarCerrarSesionesPorIp,
  limitarCorreoCuentaPorIp,
  limitarCuentaPorUsuario,
} from '../../compartido/limites';
import {
  autenticar,
  autenticarSinExigirTerminos,
  sinCache,
  validar,
} from '../../compartido/middleware';
import { exigirOrigenPanel } from '../../compartido/middleware/exigir-origen-panel';
import * as controlador from './controlador';
import {
  esquemaAceptarTerminos,
  esquemaCambioCorreo,
  esquemaCanjeFirebase,
  esquemaCerrarSesiones,
  esquemaCorreoVerificacion,
  esquemaEdicionPerfil,
  esquemaEliminarCuenta,
  esquemaParametroInvitacion,
  esquemaRecuperarClave,
  esquemaRespuestaInvitacion,
  esquemaTokenSesion,
} from './esquemas';

export const rutasAutenticacion = Router();

// D-40, D-15: limite por IP (429, cuenta todas) → validar (422) → servicio (verifyIdToken).
rutasAutenticacion.post(
  '/firebase',
  sinCache,
  limitarCanjeFirebasePorIp,
  validar(esquemaCanjeFirebase),
  controlador.canjearFirebase,
);

// D-81: envio propio de verificacion (204) y recuperacion de clave (202 neutro) hacia /accion-cuenta.
rutasAutenticacion.post(
  '/correo-verificacion',
  limitarCorreoCuentaPorIp,
  validar(esquemaCorreoVerificacion),
  controlador.solicitarCorreoVerificacion,
);

rutasAutenticacion.post(
  '/recuperar-clave',
  limitarCorreoCuentaPorIp,
  validar(esquemaRecuperarClave),
  controlador.solicitarRecuperacionClave,
);

// D-17: el token de renovacion tiene 256 bits; basta el limite general de app.ts.
rutasAutenticacion.post('/renovar', sinCache, validar(esquemaTokenSesion), controlador.renovar);

// AUT-03, D-53: lista blanca de TERMINOS_PENDIENTES; autenticar (401) → validar (422) → servicio.
rutasAutenticacion.post(
  '/cerrar-sesion',
  autenticarSinExigirTerminos,
  validar(esquemaTokenSesion),
  controlador.cerrarSesion,
);

// D-149 (T10.332): rutas del panel web con cookie HttpOnly y verificacion estricta de Origin.
rutasAutenticacion.post(
  '/panel/firebase',
  sinCache,
  exigirOrigenPanel,
  limitarCanjeFirebasePorIp,
  validar(esquemaCanjeFirebase),
  controlador.canjearFirebasePanel,
);
rutasAutenticacion.post('/panel/renovar', sinCache, exigirOrigenPanel, controlador.renovarPanel);
rutasAutenticacion.post(
  '/panel/cerrar-sesion',
  sinCache,
  exigirOrigenPanel,
  controlador.cerrarSesionPanel,
);

// D-149 (T10.334): cierre de todas las sesiones tras restablecer contraseña (publico, limite por IP).
rutasAutenticacion.post(
  '/cerrar-sesiones',
  limitarCerrarSesionesPorIp,
  validar(esquemaCerrarSesiones),
  controlador.cerrarTodasSesiones,
);

// Montado en /usuarios (D-18).
export const rutasUsuarios = Router();

// D-53, RN-CTA-A: lista blanca de TERMINOS_PENDIENTES para consultar estado y aceptar terminos.
rutasUsuarios.get('/yo', autenticarSinExigirTerminos, controlador.consultarPerfil);

rutasUsuarios.post(
  '/yo/aceptar-terminos',
  autenticarSinExigirTerminos,
  validar(esquemaAceptarTerminos),
  controlador.aceptarTerminos,
);

// AUT-05: autenticar (401/403 TERMINOS_PENDIENTES) → validar (422) → servicio.
rutasUsuarios.patch('/yo', autenticar, validar(esquemaEdicionPerfil), controlador.editarPerfil);

// D-139: como entra la cuenta y cambio de correo. Metodos y confirmar van en la lista blanca de
// TERMINOS_PENDIENTES porque Eliminar cuenta los necesita.
rutasUsuarios.get(
  '/yo/metodos-acceso',
  autenticarSinExigirTerminos,
  limitarCuentaPorUsuario,
  controlador.consultarMetodosAcceso,
);
rutasUsuarios.post(
  '/yo/correo',
  autenticar,
  limitarCuentaPorUsuario,
  validar(esquemaCambioCorreo),
  controlador.solicitarCambioCorreo,
);
rutasUsuarios.post(
  '/yo/correo/confirmar',
  autenticarSinExigirTerminos,
  limitarCuentaPorUsuario,
  controlador.confirmarCorreo,
);

// D-149 (T10.334): tras cambiar contraseña, revoca todas las demas sesiones del usuario.
// Lista blanca de TERMINOS_PENDIENTES (accion de seguridad, como cerrar-sesion y eliminar cuenta).
rutasUsuarios.post(
  '/yo/sesiones/cerrar-otras',
  autenticarSinExigirTerminos,
  limitarCuentaPorUsuario,
  validar(esquemaCerrarSesiones),
  controlador.cerrarOtrasSesiones,
);

// E4B.E (D-56): foto de perfil privada del usuario autenticado (URL temporal firmada).
rutasUsuarios.put('/yo/foto', autenticar, controlador.actualizarFotoPerfil);
rutasUsuarios.delete('/yo/foto', autenticar, controlador.eliminarFotoPerfil);

// E4B.E (D-53, D-56, RN-CTA-A/B/C): lista blanca de TERMINOS_PENDIENTES; exige confirmacion y
// reautenticacion reciente con Firebase.
rutasUsuarios.delete(
  '/yo',
  autenticarSinExigirTerminos,
  validar(esquemaEliminarCuenta),
  controlador.eliminarCuenta,
);

// Montado en /invitaciones (ADM-04, CU-20, D-06): cualquier usuario autenticado, solo las suyas.
export const rutasInvitaciones = Router();

rutasInvitaciones.get('/mias', autenticar, controlador.listarInvitaciones);

// autenticar (401) → :id UUID (422) → validar el cuerpo (422) → servicio (404 si no es suya o ya no
// esta INVITADO). El cuerpo se valida despues: su resultado queda en req.validado.
rutasInvitaciones.patch(
  '/:id',
  autenticar,
  validar(esquemaParametroInvitacion, 'params'),
  validar(esquemaRespuestaInvitacion),
  controlador.responderInvitacion,
);
