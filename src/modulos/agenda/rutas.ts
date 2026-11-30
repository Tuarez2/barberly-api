import { Router } from 'express';

import { autenticar, contextoBarberia, exigirRol, validar } from '../../compartido/middleware';
import * as controlador from './controlador';
import { esquemaConsultaAgenda } from './esquemas';

// Se monta en /barberias junto a rutasBarberias y rutasDisponibilidad: /:id/agenda no las pisa.
export const rutasAgenda = Router();

// AGE-01 a AGE-03 (B, P): autenticar (401) → contextoBarberia: membresia ACTIVO en :id (404, D-18)
// → rol (403) → validar la consulta (422) → barbero consultado en el servicio (404, D-41).
rutasAgenda.get(
  '/:id/agenda',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  validar(esquemaConsultaAgenda, 'query'),
  controlador.agenda,
);
