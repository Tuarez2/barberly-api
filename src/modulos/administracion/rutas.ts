import { Router } from 'express';

import { autenticar, contextoBarberia, exigirRol, validar } from '../../compartido/middleware';
import * as controlador from './controlador';
import { esquemaEdicionBarberia } from './esquemas';

// Se monta en /barberias junto a rutasBarberias (que solo tiene GET y POST): PATCH /:id y las
// subrutas /:id/portada y /:id/barberos/:barberoId/foto no se pisan con ellas.
export const rutasAdministracion = Router();

// ADM-01 (P): autenticar (401) → contextoBarberia: membresia ACTIVO en :id de una barberia activa
// (404, D-18, PO-06) → rol (403, §2.4) → validar el cuerpo (422) → servicio y auditoria.
rutasAdministracion.patch(
  '/:id',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaEdicionBarberia),
  controlador.editarBarberia,
);

// ADM-01 (P): misma cadena → multipart `imagen` (422, §8.7) → sharp y AlmacenArchivos.
rutasAdministracion.put(
  '/:id/portada',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  controlador.ponerPortada,
);
rutasAdministracion.delete(
  '/:id/portada',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  controlador.quitarPortada,
);

// ADM-01 (B propia o P): misma cadena → perfil de la barberia; B solo el suyo (404, D-41) →
// multipart `imagen` (422) → sharp y AlmacenArchivos.
rutasAdministracion.put(
  '/:id/barberos/:barberoId/foto',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  controlador.ponerFotoBarbero,
);
rutasAdministracion.delete(
  '/:id/barberos/:barberoId/foto',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  controlador.quitarFotoBarbero,
);
