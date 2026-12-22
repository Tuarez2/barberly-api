import { type NextFunction, type Request, Router } from 'express';

import { lecturaPublica } from '../../compartido/lectura-publica';
import { limitarLibreHoyPorUsuario } from '../../compartido/limites';
import { autenticar, validar } from '../../compartido/middleware';
import * as controlador from './controlador';
import {
  esquemaConsultaBarberias,
  esquemaConsultaBarberosBarberia,
  esquemaConsultaProximosTurnos,
  esquemaParametroBarberia,
  esquemaParametrosPerfilBarbero,
  esquemaConsultaSinParametros,
  esquemaRegistroBarberia,
} from './esquemas';

export const rutasBarberias = Router();

// D-115: lectura publica sin sesion. La cadena compartida `lecturaPublica` (sinCache, autenticarOpcional y
// limite por IP de invitados) se define en src/compartido/lectura-publica.ts y cubre las ocho lecturas.

// BUS-01 a BUS-04: listado publico, con o sin sesion (Pub, D-115).
// autenticarOpcional (401 si el token es malo) → validar la consulta (422) → servicio (favoritas=true
// exige sesion, 401). Sin contextoBarberia: no lee datos internos.
rutasBarberias.get(
  '/',
  ...lecturaPublica,
  limitarLibreHoyPorUsuario,
  validar(esquemaConsultaBarberias, 'query'),
  controlador.listar,
);

// AUT-10: cualquier usuario autenticado. autenticar (401) → validar (422) → servicio.
// Sin contextoBarberia: la barberia todavia no existe.
rutasBarberias.post('/', autenticar, validar(esquemaRegistroBarberia), controlador.registrar);

// BUS-05 a BUS-08, D-32, D-115: detalle, servicios y barberos para cualquiera, con o sin sesion (Pub).
// autenticarOpcional (401) → validar la consulta, sin parametros (422) → visibilidad en el servicio (404).
// Sin contextoBarberia: el publico tambien entra, y el miembro ACTIVO la ve aunque este inactiva;
// el invitado solo ve barberias activas y publicadas.
const sinParametros = validar(esquemaConsultaSinParametros, 'query');
rutasBarberias.get('/:id', ...lecturaPublica, sinParametros, controlador.detalle);
// Hueco 3: con incluirInactivos la peticion es de Gestion (solo P): se cede a rutasAdministracion.
// Sin el parametro, el listado publico no cambia.
function cederGestion(req: Request, _res: unknown, next: NextFunction): void {
  if (Object.hasOwn(req.query, 'incluirInactivos')) next('route');
  else next();
}
rutasBarberias.get(
  '/:id/servicios',
  cederGestion,
  ...lecturaPublica,
  sinParametros,
  controlador.listarServicios,
);
rutasBarberias.get(
  '/:id/barberos',
  ...lecturaPublica,
  validar(esquemaConsultaBarberosBarberia, 'query'),
  controlador.listarBarberos,
);
// D-123: antes de '/:id/barberos/:perfilId' para que 'proximos-turnos' no se lea como perfilId.
rutasBarberias.get(
  '/:id/barberos/proximos-turnos',
  ...lecturaPublica,
  validar(esquemaConsultaProximosTurnos, 'query'),
  controlador.proximosTurnos,
);
rutasBarberias.get(
  '/:id/barberos/:perfilId',
  ...lecturaPublica,
  sinParametros,
  validar(esquemaParametrosPerfilBarbero, 'params'),
  controlador.perfilBarbero,
);

// BUS-09, D-58: favoritas del usuario autenticado. autenticar (401) → :id UUID (422) y sin consulta →
// visibilidad en el servicio (404). Sin contextoBarberia: es un dato del usuario, no de la barberia.
const idUuid = validar(esquemaParametroBarberia, 'params');
rutasBarberias.put('/:id/favorito', autenticar, idUuid, sinParametros, controlador.marcarFavorita);
rutasBarberias.delete(
  '/:id/favorito',
  autenticar,
  idUuid,
  sinParametros,
  controlador.quitarFavorita,
);
