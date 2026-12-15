// Estadisticas del propietario (E5.C, D-85). Montado en /barberias. Solo el propietario de esa
// barberia: barbero → 403, otra barberia → 404 (RN-38).
import { Router } from 'express';

import { esquemaConsultaEstadisticas } from '../../compartido/contrato';
import { autenticar, contextoBarberia, exigirRol, validar } from '../../compartido/middleware';
import { exigirFuncionalidad } from '../../compartido/plan';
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

rutasEstadisticas.get(
  '/:id/estadisticas/demanda',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  exigirFuncionalidad('ESTADISTICAS_AVANZADAS'), // S2: plan Pro
  validar(esquemaConsultaEstadisticas, 'query'),
  controlador.obtenerDemanda,
);

rutasEstadisticas.get(
  '/:id/estadisticas/exportar',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  exigirFuncionalidad('REPORTES'), // S2: plan Pro
  validar(esquemaConsultaEstadisticas, 'query'),
  controlador.exportar,
);

rutasEstadisticas.get(
  '/:id/estadisticas/resumen-semanal',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  exigirFuncionalidad('RESUMEN_IA'), // S2: plan Pro
  controlador.obtenerResumenSemanal,
);
