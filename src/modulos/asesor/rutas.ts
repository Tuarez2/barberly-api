import { Router } from 'express';

import { autenticar, validar } from '../../compartido/middleware';
import * as controlador from './controlador';
import { esquemaConsentimientoIa } from './esquemas';

// Montado en /usuarios junto a rutasUsuarios y rutasTokenPush (no se pisan). IA-01 (Pub, D-31):
// cualquier usuario autenticado. autenticar (401) → validar (422) → servicio, que solo cambia al
// usuario del token.
export const rutasConsentimientoIa = Router();

rutasConsentimientoIa.put(
  '/yo/consentimiento-ia',
  autenticar,
  validar(esquemaConsentimientoIa),
  controlador.cambiarConsentimientoIa,
);
