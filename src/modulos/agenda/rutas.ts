import { Router } from 'express';

import { autenticar, contextoBarberia, exigirRol, validar } from '../../compartido/middleware';
import * as controlador from './controlador';
import {
  esquemaConsultaAgenda,
  esquemaConsultaBloqueos,
  esquemaCrearBloqueo,
  esquemaEditarBloqueo,
} from './esquemas';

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

// AGE-08, AGE-09 (B, P): misma cadena; barbero destino (404, D-41), permiso de dia completo (403) y
// negocio (409/422) en el servicio.
rutasAgenda.post(
  '/:id/bloqueos',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  validar(esquemaCrearBloqueo),
  controlador.crearBloqueo,
);

rutasAgenda.get(
  '/:id/bloqueos',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  validar(esquemaConsultaBloqueos, 'query'),
  controlador.listarBloqueos,
);

// B solo el suyo; P cualquiera de su barberia. Ajeno o inexistente: 404 (D-41).
rutasAgenda.delete(
  '/:id/bloqueos/:bloqueoId',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  controlador.eliminarBloqueo,
);

// D-80 (O1), solo P: autenticar (401) → contextoBarberia (404, D-18) → rol (403) → bloqueo de la
// barberia (404, D-41) y estado PENDIENTE (409) en el servicio. Sin cuerpo.
rutasAgenda.post(
  '/:id/bloqueos/:bloqueoId/aprobar',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  controlador.aprobarBloqueo,
);

rutasAgenda.post(
  '/:id/bloqueos/:bloqueoId/rechazar',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  controlador.rechazarBloqueo,
);

// D-80, solo P: mismas validaciones que crear (cuerpo estricto, RN-10, HORARIO_PASADO, RN-AGE-B).
rutasAgenda.patch(
  '/:id/bloqueos/:bloqueoId',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaEditarBloqueo),
  controlador.editarBloqueo,
);
