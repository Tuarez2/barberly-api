import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  esquemaConsultaMisRedes,
  esquemaMisRedes,
  type ConsultaMisRedes,
} from '../../compartido/contrato';

import {
  limitarClientesPorUsuario,
  limitarInvitacionesPorBarberia,
} from '../../compartido/limites';
import { autenticar, contextoBarberia, exigirRol, validar } from '../../compartido/middleware';
import * as controlador from './controlador';
import {
  esquemaConsultaCitasBarberia,
  esquemaConsultaClientes,
  esquemaConsultaClientesInactivos,
  esquemaRegistrarCita,
  esquemaReasignarCita,
  esquemaConsultaHorarios,
  esquemaConsultaSimularHorarios,
  esquemaConsultaResumen,
  esquemaConsultaPersonal,
  esquemaConsultaServiciosGestion,
  esquemaEdicionBarberia,
  esquemaEntradaVisibilidadBarberia,
  esquemaEdicionPersonal,
  esquemaEdicionReglas,
  esquemaEdicionServicio,
  esquemaEntradaHorarios,
  esquemaEntradaServicio,
  esquemaEntradaSugerirDescripcionBarberia,
  esquemaEntradaSugerirDescripcionServicio,
  esquemaInvitacionPersonal,
  type ConsultaSimularHorarios,
} from './esquemas';

// Se monta en /barberias despues de rutasBarberias (GET, POST, PUT y DELETE /:id/favorito): PATCH /:id y las
// subrutas /:id/portada, /:id/barberos/:barberoId/foto, /:id/servicios y /:id/horarios no se pisan
// con ellas.
// GET /:id/servicios llega aqui solo con incluirInactivos: rutasBarberias le cede la peticion.
export const rutasAdministracion = Router();

function guardarConsultaPerfilRedes(req: Request, res: Response, next: NextFunction): void {
  res.locals.perfilRedes = (req.validado as ConsultaMisRedes).perfil;
  next();
}

rutasAdministracion.get(
  '/:id/mis-redes',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  validar(esquemaConsultaMisRedes, 'query'),
  controlador.consultarMisRedes,
);

rutasAdministracion.put(
  '/:id/mis-redes',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  validar(esquemaConsultaMisRedes, 'query'),
  guardarConsultaPerfilRedes,
  validar(esquemaMisRedes),
  controlador.guardarMisRedes,
);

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

// O4 (D-83, RN-PAU-A, RN-PAU-B): pausar o reactivar la barberia (solo P).
rutasAdministracion.patch(
  '/:id/visibilidad',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaEntradaVisibilidadBarberia),
  controlador.actualizarVisibilidad,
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

// ADM-01 (P): misma cadena → sugerencia opcional con IA (D-77, I1, S2). Nunca guarda cambios.
rutasAdministracion.post(
  '/:id/sugerir-descripcion',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaEntradaSugerirDescripcionBarberia),
  controlador.sugerirDescripcionBarberia,
);

// ADM-02 (P): misma cadena → sugerencia opcional con IA (D-77, I1, S2). Nunca guarda cambios.
rutasAdministracion.post(
  '/:id/servicios/sugerir-descripcion',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaEntradaSugerirDescripcionServicio),
  controlador.sugerirDescripcionServicio,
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

// ADM-10, ADM-15 (P): misma cadena → validar (422, al menos un campo) → reglas y anticipo en una
// transaccion (409 ANTICIPO_NO_DISPONIBLE, 422 cruzada, 404 servicio ajeno) → auditoria.
rutasAdministracion.patch(
  '/:id/reglas',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaEdicionReglas),
  controlador.actualizarReglas,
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

// validar deja el resultado en req.validado y la validacion del cuerpo lo reemplaza: la consulta
// `?simular=` se guarda aparte (T9.15).
function guardarConsultaSimular(req: Request, res: Response, next: NextFunction): void {
  res.locals.simular = (req.validado as ConsultaSimularHorarios).simular === true;
  next();
}

// ADM-05, ADM-06, D-44 (P, o B con su barberoId): misma cadena → validar el cuerpo (422) → sin
// barberoId solo P (403) → barbero de la barberia; B solo el suyo (404) → B con
// puedeEditarHorario (403) → FUERA_DE_HORARIO (422, RN-05) → reemplazo y auditoria.
rutasAdministracion.put(
  '/:id/horarios',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  validar(esquemaConsultaSimularHorarios, 'query'),
  guardarConsultaSimular,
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

// ADM-04 (P): misma cadena → validar la consulta (422) → listado paginado.
rutasAdministracion.get(
  '/:id/personal',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaConsultaPersonal, 'query'),
  controlador.listarPersonal,
);

// HU-ADM-03, RN-ADM-D (P): misma cadena → validar el cuerpo (422) → limite por barberia (429,
// D-15; solo cuenta las validas) → servicio y auditoria.
rutasAdministracion.post(
  '/:id/personal/invitaciones',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaInvitacionPersonal),
  limitarInvitacionesPorBarberia,
  controlador.invitarPersonal,
);

// ADM-04, ADM-12 (P): misma cadena → validar el cuerpo (422) → membresia de la barberia (404) →
// reglas (422, BARBERO_CON_CITAS y ULTIMO_PROPIETARIO 409) → auditoria.
rutasAdministracion.patch(
  '/:id/personal/:membresiaId',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaEdicionPersonal),
  controlador.editarPersonal,
);

// PNL-03, ADM-13 (P): misma cadena (un barbero: 403) → lectura de la regla D-07.
rutasAdministracion.get(
  '/:id/configuracion',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  controlador.obtenerConfiguracion,
);

// PNL-02 (P): misma cadena → validar la consulta (422) → resumen del dia local.
rutasAdministracion.get(
  '/:id/resumen',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaConsultaResumen, 'query'),
  controlador.obtenerResumen,
);

// ADM-08, D-41 (P, o B con las suyas): misma cadena → validar la consulta (422) → barberoId ajeno
// (404) → listado paginado con q (RN-38).
rutasAdministracion.get(
  '/:id/citas',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  validar(esquemaConsultaCitasBarberia, 'query'),
  controlador.listarCitas,
);

// RES-16, D-66 (P o B): misma cadena → limite por usuario (429, SEG-04) → validar la consulta (422)
// → cliente con cuenta activa y alguna cita en la barberia, o [].
rutasAdministracion.get(
  '/:id/clientes',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  limitarClientesPorUsuario,
  validar(esquemaConsultaClientes, 'query'),
  controlador.buscarClientes,
);

// ADM-11, PNL-02, D-69 (solo P): clientes con y sin cuenta sin cita completada desde hace
// max(30, 1.5x intervalo) dias y sin cita futura activa.
rutasAdministracion.get(
  '/:id/clientes/inactivos',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  validar(esquemaConsultaClientesInactivos, 'query'),
  controlador.listarClientesInactivos,
);

// ADM-11, PNL-02, D-82 (solo P): ficha del cliente en esta barberia (u:<uuid> o t:<hmac>).
// Va despues de /:id/clientes/inactivos para no capturar la ruta literal.
rutasAdministracion.get(
  '/:id/clientes/:clave',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO'),
  controlador.obtenerFichaCliente,
);

// RES-16, D-66, D-67, RN-PNL-C (P, o B en su agenda): misma cadena → validar el cuerpo (422) →
// barberoId ajeno de B (404) → idempotencia (200) → transaccion de reservas-concurrencia (409/422)
// → auditoria; avisos tras el commit.
rutasAdministracion.post(
  '/:id/citas',
  autenticar,
  contextoBarberia,
  exigirRol('PROPIETARIO', 'BARBERO'),
  validar(esquemaRegistrarCita),
  controlador.registrarCita,
);

// Se monta en /citas (src/rutas.ts), despues de rutasCitas.
export const rutasCitasAdministracion = Router();

// ADM-09, RN-PNL-B, D-64 (solo P): autenticar (401) → validar el cuerpo (422) → servicio: cita y
// membresia (404), rol (403), estado e inicio (409), barbero nuevo (404, 409, 422) y transaccion
// con FOR UPDATE sobre los dos barberos (409). El id que no es UUID responde NO_ENCONTRADO.
rutasCitasAdministracion.patch(
  '/:id/reasignar',
  autenticar,
  validar(esquemaReasignarCita),
  controlador.reasignarCita,
);
