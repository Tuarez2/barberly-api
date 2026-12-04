import { Router } from 'express';

import {
  esquemaActualizarPreferenciasNotificaciones,
  esquemaCrearListaEspera,
} from '../../compartido/contrato';
import { autenticar, autenticarSinExigirTerminos, validar } from '../../compartido/middleware';
import * as controlador from './controlador';
import {
  esquemaBorrarTokenPush,
  esquemaConsultaNotificaciones,
  esquemaRegistroTokenPush,
} from './esquemas';

// Montado en /usuarios junto a rutasUsuarios (no se pisan). NOT-03 (Pub): cualquier usuario
// autenticado. autenticar (401) → validar (422) → servicio, que solo toca sus propios dispositivos.
export const rutasTokenPush = Router();

rutasTokenPush.put(
  '/yo/token-push',
  autenticar,
  validar(esquemaRegistroTokenPush),
  controlador.registrarTokenPush,
);

// D-53, RN-CTA-A: lista blanca de TERMINOS_PENDIENTES para permitir limpiar el dispositivo al cerrar sesion.
rutasTokenPush.delete(
  '/yo/token-push',
  autenticarSinExigirTerminos,
  validar(esquemaBorrarTokenPush),
  controlador.borrarTokenPush,
);

// NOT-07, E4B.E (D-55, RN-NOT-D): preferencias de notificaciones opcionales del usuario autenticado.
rutasTokenPush.get(
  '/yo/preferencias-notificaciones',
  autenticar,
  controlador.consultarPreferenciasNotificaciones,
);

rutasTokenPush.patch(
  '/yo/preferencias-notificaciones',
  autenticar,
  validar(esquemaActualizarPreferenciasNotificaciones),
  controlador.actualizarPreferenciasNotificaciones,
);

// Montado en /barberias. NOT-04 (Pub): cualquier usuario autenticado.
export const rutasListaEsperaBarberia = Router();

rutasListaEsperaBarberia.post(
  '/:id/lista-espera',
  autenticar,
  validar(esquemaCrearListaEspera),
  controlador.crearListaEspera,
);

// Montado en /lista-espera. NOT-04 (Pub): solo inscripciones del usuario autenticado.
export const rutasListaEspera = Router();

rutasListaEspera.get('/mias', autenticar, controlador.misListasEspera);
rutasListaEspera.delete('/:id', autenticar, controlador.eliminarListaEspera);

// Montado en /notificaciones. E4B.D (D-54, Pub): bandeja persistente del usuario autenticado.
export const rutasNotificaciones = Router();

rutasNotificaciones.get(
  '/',
  autenticar,
  validar(esquemaConsultaNotificaciones, 'query'),
  controlador.listarNotificaciones,
);
rutasNotificaciones.patch('/leidas', autenticar, controlador.marcarTodasNotificacionesLeidas);
rutasNotificaciones.patch('/:id/leida', autenticar, controlador.marcarNotificacionLeida);
