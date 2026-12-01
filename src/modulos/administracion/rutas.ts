import { Router } from 'express';

import { autenticar, contextoBarberia, exigirRol, validar } from '../../compartido/middleware';
import * as controlador from './controlador';
import {
  esquemaConsultaHorarios,
  esquemaConsultaServiciosGestion,
  esquemaEdicionBarberia,
  esquemaEdicionServicio,
  esquemaEntradaHorarios,
  esquemaEntradaServicio,
} from './esquemas';

// Se monta en /barberias despues de rutasBarberias (que solo tiene GET y POST): PATCH /:id y las
// subrutas /:id/portada, /:id/barberos/:barberoId/foto, /:id/servicios y /:id/horarios no se pisan
// con ellas.
// GET /:id/servicios llega aqui solo con incluirInactivos: rutasBarberias le cede la peticion.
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

// ADM-02 (P): misma cadena → validar el cuerpo (422) → servicio (nombre repetido 422) y auditoria.
rutasAdministracion.post(
  '/:id/servicios',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaEntradaServicio),
  controlador.crearServicio,
);

// ADM-02, ADM-14 (P): misma cadena → validar (422) → servicio de la barberia (404) → auditoria.
rutasAdministracion.patch(
  '/:id/servicios/:servicioId',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaEdicionServicio),
  controlador.editarServicio,
);

// Hueco 3 (P): GET ?incluirInactivos=true. Misma cadena (un barbero: 403) → validar la consulta
// (422) → servicio.
rutasAdministracion.get(
  '/:id/servicios',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaConsultaServiciosGestion, 'query'),
  controlador.listarServicios,
);

// ADM-05, ADM-06, D-44 (P, o B con su barberoId): misma cadena → validar el cuerpo (422) → sin
// barberoId solo P (403) → barbero de la barberia; B solo el suyo (404) → B con
// puedeEditarHorario (403) → FUERA_DE_HORARIO (422, RN-05) → reemplazo y auditoria.
rutasAdministracion.put(
  '/:id/horarios',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  validar(esquemaEntradaHorarios),
  controlador.ponerHorarios,
);

// D-44 (P o B): misma cadena → validar la consulta (422) → barberoId ajeno (404) → lectura.
rutasAdministracion.get(
  '/:id/horarios',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  validar(esquemaConsultaHorarios, 'query'),
  controlador.listarHorarios,
);
