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
  esquemaConsultaPortafolio,
  esquemaEditarFotoPortafolio,
  esquemaEliminarFotosPortafolio,
} from './esquemas';

// Montado en /barberias junto a rutasBarberias y rutasAdministracion (sin solapar rutas).
// Aplica el limitador global de app.ts (mismo que portada, foto de barbero y foto de referencia).
export const rutasPortafolio = Router();

// D-77: analiza una foto en memoria antes de subirla (sugiere estilo/descripcion y detecta
// rostro frontal). Solo barbero dueno ACTIVO o propietario ACTIVO (cualquier otro -> 404).
rutasPortafolio.post(
  '/:id/barberos/:perfilId/portafolio/analizar',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  controlador.analizarFoto,
);

// D-74: solo el barbero dueno ACTIVO sube fotos a su portafolio (propietario → 403; ajeno → 404).
rutasPortafolio.post(
  '/:id/barberos/:perfilId/portafolio',
  autenticar,
  contextoBarberia,
  exigirRol('BARBERO'),
  controlador.subirFoto,
);

// D-74, D-115: listado paginado por cursor (publico, tambien sin sesion, si barberia publicada +
// membresia ACTIVO; propietario ACTIVO y barbero dueno ACTIVO ven su barberia aunque no este publicada).
rutasPortafolio.get(
  '/:id/barberos/:perfilId/portafolio',
  autenticarOpcional,
  limitarLecturaPublicaPorIp,
  validar(esquemaConsultaPortafolio, 'query'),
  controlador.listarPortafolio,
);

rutasPortafolio.patch(
  '/:id/portafolio/:fotoId',
  autenticar,
  contextoBarberia,
  exigirRol('BARBERO'),
  validar(esquemaEditarFotoPortafolio),
  controlador.editarFoto,
);

rutasPortafolio.post(
  '/:id/portafolio/eliminar',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  validar(esquemaEliminarFotosPortafolio),
  controlador.eliminarFotos,
);

// D-74: barbero dueno o propietario ACTIVO elimina una foto de su barberia (foto de otra → 404).
rutasPortafolio.delete(
  '/:id/portafolio/:fotoId',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  controlador.eliminarFoto,
);
