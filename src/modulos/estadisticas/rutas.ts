// Estadisticas del propietario (E5.C, D-85). Montado en /barberias. Solo el propietario de esa
// barberia: barbero → 403, otra barberia → 404 (RN-38).
import { Router } from 'express';

import { esquemaConsultaEstadisticas } from '../../compartido/contrato';
import { autenticar, contextoBarberia, exigirRol, validar } from '../../compartido/middleware';
import * as controlador from './controlador';

export const rutasEstadisticas = Router();

rutasEstadisticas.get(
  '/:id/estadisticas',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaConsultaEstadisticas, 'query'),
  controlador.obtenerEstadisticas,
);
