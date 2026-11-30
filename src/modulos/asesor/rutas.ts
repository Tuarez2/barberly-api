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

// Se monta en /barberias junto a rutasBarberias y rutasDisponibilidad (no se pisan). T5.3 (Pub,
// D-31): cualquier usuario autenticado. autenticar (401) → controlador: barberia (404),
// consentimiento (403), limite diario (429), consulta en curso (429), archivo multipart (422) y
// proveedor (422, 503). Sin validar(): el cuerpo es multipart y lo revisa leerImagen.
export const rutasAsesorEstilo = Router();

rutasAsesorEstilo.post('/:id/asesor-estilo', autenticar, controlador.recomendarEstilo);

// T5.7 (IA-10, D-36): autenticar (401) → controlador: bandera pruebatelo (404, como si la ruta no
// existiera), barberia (404), multipart en memoria, servicioId (422) y servicio (404),
// consentimiento (403), limite propio (429), archivo (422) y proveedor (503).
rutasAsesorEstilo.post('/:id/asesor-estilo/pruebatelo', autenticar, controlador.generarPruebatelo);
