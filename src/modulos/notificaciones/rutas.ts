import { Router } from 'express';

import { autenticar, validar } from '../../compartido/middleware';
import * as controlador from './controlador';
import { esquemaBorrarTokenPush, esquemaRegistroTokenPush } from './esquemas';

// Montado en /usuarios junto a rutasUsuarios (no se pisan). NOT-03 (Pub): cualquier usuario
// autenticado. autenticar (401) → validar (422) → servicio, que solo toca sus propios dispositivos.
export const rutasTokenPush = Router();

rutasTokenPush.put(
  '/yo/token-push',
  autenticar,
  validar(esquemaRegistroTokenPush),
  controlador.registrarTokenPush,
);

rutasTokenPush.delete(
  '/yo/token-push',
  autenticar,
  validar(esquemaBorrarTokenPush),
  controlador.borrarTokenPush,
);
