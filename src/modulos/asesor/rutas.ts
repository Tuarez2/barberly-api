import { Router } from 'express';

import { autenticar, validar } from '../../compartido/middleware';
import * as controlador from './controlador';
import { esquemaConsentimientoIa, esquemaConsultaBarberiasPorEstilo } from './esquemas';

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

// Montado en /asesor-estilo (T5.11, D-48, D-49, D-50): asesor sin barberia, "Donde hacertelo" y
// unico endpoint de "Pruebatelo" por estilo. Cualquier usuario autenticado (Pub, D-31).
export const rutasAsesorEstiloApp = Router();

rutasAsesorEstiloApp.post('/', autenticar, controlador.recomendarEstiloApp);

rutasAsesorEstiloApp.get('/cortes-disponibles', autenticar, controlador.cortesDisponibles);

rutasAsesorEstiloApp.get(
  '/barberias',
  autenticar,
  validar(esquemaConsultaBarberiasPorEstilo, 'query'),
  controlador.listarBarberiasPorEstilo,
);

rutasAsesorEstiloApp.post('/pruebatelo', autenticar, controlador.generarPruebatelo);

// Montado en /barberias junto a rutasBarberias y rutasDisponibilidad (no se pisan). Flujo desde
// una barberia (T5.3, D-48): recomienda servicios activos de esa barberia.
export const rutasAsesorEstilo = Router();

rutasAsesorEstilo.post('/:id/asesor-estilo', autenticar, controlador.recomendarEstilo);
