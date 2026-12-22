import { Router } from 'express';

import { autenticar, validar } from '../../compartido/middleware';
import * as controladorAgenda from '../agenda/controlador';
import { esquemaCambiarEstadoCita } from '../agenda/esquemas';
import * as controlador from './controlador';
import {
  esquemaCambiarServicioCita,
  esquemaCancelarCita,
  esquemaConsultaDiasDisponibles,
  esquemaConsultaDisponibilidad,
  esquemaConsultaMisCitas,
  esquemaCrearCita,
  esquemaReprogramarCita,
} from './esquemas';

// Se monta en /barberias junto a rutasBarberias: sus rutas (/:id, /:id/servicios, /:id/barberos)
// no coinciden con estas.
export const rutasDisponibilidad = Router();

// RES-03, RES-04 (Pub): cualquier usuario autenticado; el cliente no necesita membresia (§2.3).
// autenticar (401) → validar la consulta (422) → barberia, servicio y barbero en el servicio (404,
// 409, 422). Sin contextoBarberia: el publico tambien entra y no se leen datos internos.
rutasDisponibilidad.get(
  '/:id/disponibilidad',
  autenticar,
  validar(esquemaConsultaDisponibilidad, 'query'),
  controlador.disponibilidad,
);
rutasDisponibilidad.get(
  '/:id/disponibilidad/dias',
  autenticar,
  validar(esquemaConsultaDiasDisponibles, 'query'),
  controlador.diasDisponibles,
);

// Se monta en /citas.
export const rutasCitas = Router();

// RES-06 (Pub, D-31): cualquier usuario autenticado reserva como cliente, sin membresia.
// autenticar (401) → validar el cuerpo (422) → servicio: idempotencia (200), barberia, servicio y
// teléfono del cliente (409 TELEFONO_REQUERIDO, D-116), barbero (404, 409, 422) y la transaccion con bloqueo (§8.5, skill reservas-concurrencia).
rutasCitas.post('/', autenticar, validar(esquemaCrearCita), controlador.crearCita);

// RES-07, RES-08 (C): cualquier usuario autenticado ve sus propias citas como cliente (SEG-05).
// autenticar (401) → validar la consulta (422) → servicio filtra por clienteId. Va antes de /:id
// para que "mias" no se tome como un id.
rutasCitas.get(
  '/mias',
  autenticar,
  validar(esquemaConsultaMisCitas, 'query'),
  controlador.misCitas,
);

// RES-09 (C), AGE-04 (B asignado y P, T4.2): autenticar (401) → membresia de la barberia de la
// cita o propiedad en el servicio (404, PO-06, D-41). El id que no es UUID responde NO_ENCONTRADO.
rutasCitas.get('/:id', autenticar, controlador.detalleCita);

// RES-10 (C), AGE-05 (B asignado y P, T4.3): autenticar (401) → validar el cuerpo (422) → servicio:
// propiedad (404, PO-06, D-41), motivo del personal (422, RN-17), estado (409 TRANSICION_INVALIDA,
// RN-16) y momento (C: 409 CANCELACION_TARDIA, RN-13; B y P: iniciada → TRANSICION_INVALIDA, RN-14).
// El id que no es UUID responde NO_ENCONTRADO.
rutasCitas.patch(
  '/:id/cancelar',
  autenticar,
  validar(esquemaCancelarCita),
  controlador.cancelarCita,
);

// RES-11 (E4D.C, D-71): solo el cliente duenio reprograma fecha, hora y/o barbero dentro del plazo
// de cancelacion. Personal de la cita → 403 ACCESO_DENEGADO; ajena o no UUID → 404 NO_ENCONTRADO.
rutasCitas.patch(
  '/:id/reprogramar',
  autenticar,
  validar(esquemaReprogramarCita),
  controlador.reprogramarCita,
);

// O6 (E4D.H, D-83): cambiar servicio de una cita CONFIRMADA (cliente dentro del plazo RN-13 o
// personal propietario/barbero asignado antes de cerrar). Otra barberia o no asignado → 404.
rutasCitas.patch(
  '/:id/servicio',
  autenticar,
  validar(esquemaCambiarServicioCita),
  controlador.cambiarServicioCita,
);

// AGE-05, AGE-13, PAG-01 (B asignado y P, T4.3; logica en el modulo agenda): autenticar (401) →
// validar el cuerpo (422) → servicio: propiedad (404), rol (403 del cliente duenio, PO-07), asignado
// (404, D-41), estado e inicio (409, RN-16, RN-19), monto (422, RN-32) y respaldo del pago (409).
rutasCitas.patch(
  '/:id/estado',
  autenticar,
  validar(esquemaCambiarEstadoCita),
  controladorAgenda.cambiarEstadoCita,
);

// RES-14, RN-31 (C propio, T4.11): autenticar (401) → multipart `imagen` (422, SEG-14) → servicio:
// propiedad (404; personal de la cita: 403), estado e inicio (409 TRANSICION_INVALIDA), sharp y
// AlmacenArchivos (skill almacen-archivos). El id que no es UUID responde NO_ENCONTRADO.
rutasCitas.put('/:id/foto-referencia', autenticar, controlador.ponerFotoReferencia);

// RN-31 (C propio, T4.11): autenticar (401) → propiedad (404; personal: 403) → 204.
rutasCitas.delete('/:id/foto-referencia', autenticar, controlador.quitarFotoReferencia);

// AGE-12, IA-06, D-38 (B asignado y P; logica en el modulo agenda): autenticar (401) → servicio:
// propiedad (404), rol (403 del cliente duenio, PO-07), asignado (404, D-41). Solo lee; sin datos
// del asesor (D-43). El id que no es UUID responde NO_ENCONTRADO.
rutasCitas.get('/:id/ficha-estilo', autenticar, controladorAgenda.fichaEstilo);
