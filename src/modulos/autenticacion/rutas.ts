import { Router } from 'express';

import {
  limitarCambioClave,
  limitarCanjeFirebasePorIp,
  limitarInicioPorCuenta,
  limitarInicioPorIp,
  limitarRecuperacionPorCorreo,
  limitarRecuperacionPorIp,
  limitarRegistro,
  limitarRestablecimientoPorIp,
} from '../../compartido/limites';
import { autenticar, validar } from '../../compartido/middleware';
import * as controlador from './controlador';
import {
  esquemaCambioClave,
  esquemaCanjeFirebase,
  esquemaEdicionPerfil,
  esquemaInicioSesion,
  esquemaRecuperarClave,
  esquemaRegistro,
  esquemaRestablecerClave,
  esquemaTokenSesion,
} from './esquemas';

export const rutasAutenticacion = Router();

// Cadena: limite de tasa → validar (422) → servicio.
rutasAutenticacion.post(
  '/registro',
  limitarRegistro,
  validar(esquemaRegistro),
  controlador.registrar,
);

// D-16: limite por IP → validar (422) → limite por cuenta, con el correo ya validado.
rutasAutenticacion.post(
  '/iniciar-sesion',
  limitarInicioPorIp,
  validar(esquemaInicioSesion),
  limitarInicioPorCuenta,
  controlador.iniciarSesion,
);

// D-40, D-15: limite por IP (429, cuenta todas) → validar (422) → servicio (verifyIdToken).
rutasAutenticacion.post(
  '/firebase',
  limitarCanjeFirebasePorIp,
  validar(esquemaCanjeFirebase),
  controlador.canjearFirebase,
);

// D-17: el token de renovacion tiene 256 bits; basta el limite general de app.ts.
rutasAutenticacion.post('/renovar', validar(esquemaTokenSesion), controlador.renovar);

// AUT-03: autenticar (401) → validar (422) → servicio.
rutasAutenticacion.post(
  '/cerrar-sesion',
  autenticar,
  validar(esquemaTokenSesion),
  controlador.cerrarSesion,
);

// AUT-07: limite por IP → validar (422) → limite por correo normalizado (429) → servicio.
rutasAutenticacion.post(
  '/recuperar-clave',
  limitarRecuperacionPorIp,
  validar(esquemaRecuperarClave),
  limitarRecuperacionPorCorreo,
  controlador.recuperarClave,
);

// AUT-07: limite por IP (429) → validar (422) → servicio. Ademas, 5 intentos por codigo (D-01).
rutasAutenticacion.post(
  '/restablecer-clave',
  limitarRestablecimientoPorIp,
  validar(esquemaRestablecerClave),
  controlador.restablecerClave,
);

// Montado en /usuarios (D-18).
export const rutasUsuarios = Router();

rutasUsuarios.get('/yo', autenticar, controlador.consultarPerfil);

// AUT-05: autenticar (401) → validar (422) → servicio.
rutasUsuarios.patch('/yo', autenticar, validar(esquemaEdicionPerfil), controlador.editarPerfil);

// AUT-06 y D-16: autenticar (401) → validar (422) → limite por usuario (429) → servicio.
rutasUsuarios.patch(
  '/yo/clave',
  autenticar,
  validar(esquemaCambioClave),
  limitarCambioClave,
  controlador.cambiarClave,
);
