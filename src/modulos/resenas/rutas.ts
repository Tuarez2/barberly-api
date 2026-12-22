// Rutas de resenas (E4B.F, T8.15, D-57).
// Se montan en src/rutas.ts bajo /citas, /resenas y /barberias.
import { Router } from 'express';

import { limitarLecturaPublicaPorIp } from '../../compartido/limites';
import {
  autenticar,
  autenticarOpcional,
  contextoBarberia,
  exigirRol,
  validar,
} from '../../compartido/middleware';
import * as controlador from './controlador';
import {
  esquemaConsultaResenas,
  esquemaCrearResena,
  esquemaEditarResena,
  esquemaReportarResena,
} from './esquemas';

// Montado bajo /citas
export const rutasResenasCita = Router();
rutasResenasCita.post('/:id/resena', autenticar, validar(esquemaCrearResena), controlador.crear);

// Montado bajo /resenas
export const rutasResenas = Router();
rutasResenas.patch('/:id', autenticar, validar(esquemaEditarResena), controlador.editar);
rutasResenas.delete('/:id', autenticar, controlador.eliminar);

// Montado bajo /barberias
export const rutasResenasBarberia = Router();
// D-115: lectura publica, tambien sin sesion.
rutasResenasBarberia.get(
  '/:id/resenas',
  autenticarOpcional,
  limitarLecturaPublicaPorIp,
  validar(esquemaConsultaResenas, 'query'),
  controlador.listar,
);
rutasResenasBarberia.post(
  '/:id/resenas/:resenaId/reportar',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaReportarResena),
  controlador.reportar,
);
