// Rutas de agenda para OpenAPI (§10.7). T4.2: GET /barberias/{id}/agenda (AGE-01 a AGE-03, AGE-11).
// T4.4: POST, GET y DELETE /barberias/{id}/bloqueos (AGE-08, AGE-09, RN-26, D-41, D-42).
// E4B.L (D-80, O1): POST /barberias/{id}/bloqueos/{bloqueoId}/aprobar y /rechazar, y PATCH
// /barberias/{id}/bloqueos/{bloqueoId}.
// T4.3: PATCH /citas/{id}/estado (AGE-05, AGE-13, PAG-01, D-46).
// GET /citas/{id}/ficha-estilo (AGE-12, IA-06, D-38, D-43).
import { z } from 'zod';

import type { RegistrarDocumentacion } from '../../compartido/documentacion';
import { respuestaError, SEGURIDAD_BEARER } from '../../compartido/documentacion';
import {
  esquemaCambiarEstadoCitaDoc,
  esquemaConsultaAgenda,
  esquemaConsultaBloqueos,
  esquemaCrearBloqueo,
  esquemaEditarBloqueo,
  esquemaRespuestaAgendaDoc,
  esquemaRespuestaBloqueoDoc,
  esquemaRespuestaBloqueosDoc,
  esquemaRespuestaCitaPersonalDoc,
  esquemaRespuestaFichaEstiloDoc,
} from './esquemas';

const parametrosBarberia = z.object({
  id: z.string().meta({ description: 'Id de la barbería (UUID); otro texto responde 404' }),
});

const parametrosBloqueo = parametrosBarberia.extend({
  bloqueoId: z.string().meta({ description: 'Id del bloqueo (UUID); otro texto responde 404' }),
});

const parametrosCita = z.object({
  id: z.string().meta({ description: 'Id de la cita (UUID); otro texto responde 404' }),
});

const ERROR_401 =
  'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)';
const ERROR_404_BARBERIA =
  'NO_ENCONTRADO: barbería inexistente, id que no es UUID o sin membresía ACTIVO del usuario (D-18)';

export const registrarAgenda: RegistrarDocumentacion = (registro) => {
  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/agenda',
    tags: ['agenda'],
    summary: 'Agenda diaria o de un rango (AGE-01 a AGE-03, AGE-11)',
    description:
      'Barbero y propietario con membresía ACTIVO en la barbería (D-18). `fecha`, o `desde` y `hasta` (fechas locales AAAA-MM-DD de la `zonaHoraria` de la barbería, inclusivas, máximo 31 días). Propietario: cualquier barbero de su barbería con `barberoId`, sin él todos. Barbero: solo su propia agenda; sin `barberoId` se toma la suya (con huecos, jornada, completadas e ingresos) y otro `barberoId` responde NO_ENCONTRADO (D-41). Un día por fecha: `citas` en todos los estados por `iniciaEn` ascendente (`totalCitas` no cuenta CANCELADA), `bloqueos` que tocan el día (también los de toda la barbería, `barberoId` nulo), `huecos`, `jornada` (`{ inicio, fin }` en `HH:mm` locales de la barbería; nula si no trabaja, hay cierre o bloqueo de día completo, o sin barbero consultado), `completadas` e `ingresos` (RN-37, pagos aprobados y anticipos conservados agrupados por el día local de la barbería; en la raíz el total del rango; nulos sin barbero consultado). `<citaAgenda>`: `{ id, estado, iniciaEn, terminaEn, pendienteDeCierre, cliente: { nombre, telefono }, servicio, barbero }`; `pendienteDeCierre` = CONFIRMADA y `terminaEn` + 24 h ≤ ahora (RN-20; el estado no cambia). Solo lee.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBarberia, query: esquemaConsultaAgenda },
    responses: {
      200: {
        description: 'Un día por fecha del rango',
        content: { 'application/json': { schema: esquemaRespuestaAgendaDoc } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)',
      ),
      404: respuestaError(
        'NO_ENCONTRADO: barbería inexistente, id que no es UUID o sin membresía ACTIVO del usuario (también un cliente con citas en ella, D-18); `barberoId` de otra barbería o inexistente; para el barbero, `barberoId` de un compañero (D-41)',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: ni `fecha` ni rango, `fecha` junto con `desde` o `hasta`, solo uno de `desde` y `hasta`, `hasta` anterior a `desde`, más de 31 días, fechas que no son AAAA-MM-DD o no existen, `barberoId` que no es UUID o parámetro desconocido',
      ),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/bloqueos',
    tags: ['agenda'],
    summary: 'Bloquear un rango, días completos o toda la barbería (AGE-08, AGE-09, ADM-07)',
    description:
      'Barbero: `barberoId` omitido o el suyo. Propietario: un barbero de su barbería, u omitido = cierre de toda la barbería (`barberoId` nulo). Extremos ISO 8601 con zona en bloques de 15 min (RN-10), `terminaEn` posterior a `iniciaEn`, `motivo` de hasta 200. Día libre (D-42) = ambos extremos en medianoche local de la barbería; el barbero necesita `puedeEditarHorario` tanto para días completos como para cualquier bloqueo que toque más de una fecha local (comparando `iniciaEn` con `terminaEn - 1 ms` en la zona de la barbería; terminar en la medianoche siguiente cuenta como la misma fecha, D-113). Una sola transacción: `FOR UPDATE` sobre el PerfilBarbero (cierre: todos los de la barbería por `id`), luego `HORARIO_PASADO`, citas activas (`HORARIO_OCUPADO`), cobertura completa por bloqueos existentes (`BLOQUEO_REPETIDO`, RN-AGE-C: solape parcial sí se permite) e inserción; POST /citas revalida RN-26 tras su propio `FOR UPDATE`, así que una cita y un bloqueo simultáneos nunca coexisten. Audita BLOQUEO_CREADO. D-80: si la barbería tiene `modoBloqueos` APROBAR, el bloqueo del barbero nace `estado` PENDIENTE (ocupa el horario igual) y los propietarios ACTIVO reciben BLOQUEO_POR_APROBAR; con AVISAR nace APROBADO y reciben BLOQUEO_CREADO. El del propietario nace APROBADO y no avisa.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      body: { content: { 'application/json': { schema: esquemaCrearBloqueo } } },
    },
    responses: {
      201: {
        description: 'Bloqueo creado',
        content: { 'application/json': { schema: esquemaRespuestaBloqueoDoc } },
      },
      401: respuestaError(ERROR_401),
      403: respuestaError(
        'ACCESO_DENEGADO: barbero sin `puedeEditarHorario` que bloquea un día completo o un rango que toca más de una fecha local (CU-14 A2, D-113)',
      ),
      404: respuestaError(
        `${ERROR_404_BARBERIA}; \`barberoId\` de otra barbería o inexistente; para el barbero, el de un compañero (D-41)`,
      ),
      409: respuestaError(
        'HORARIO_OCUPADO: citas activas en el rango; `detalles` = `[{ id, iniciaEn, terminaEn }]` (D-42, RN-04). BLOQUEO_REPETIDO: bloqueos existentes (APROBADO o PENDIENTE) ya cubren por completo el rango solicitado (RN-AGE-C, D-113)',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS (campo extra, fechas inválidas o fuera de bloque de 15, fin no posterior, motivo largo) o HORARIO_PASADO (empieza antes de ahora)',
      ),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/bloqueos',
    tags: ['agenda'],
    summary: 'Listar bloqueos (AGE-08)',
    description:
      '`desde` y `hasta` opcionales (fechas locales AAAA-MM-DD inclusivas): bloqueos que tocan ese rango. Por `iniciaEn` ascendente, paginados (`limite` máximo 50). Barbero: los suyos y los de toda la barbería. Propietario: todos, o con `barberoId` los de ese barbero más los de toda la barbería. `estado` (APROBADO o PENDIENTE, D-80) filtra; el panel cuenta los pendientes con `meta.total`.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBarberia, query: esquemaConsultaBloqueos },
    responses: {
      200: {
        description: 'Lista paginada',
        content: { 'application/json': { schema: esquemaRespuestaBloqueosDoc } },
      },
      401: respuestaError(ERROR_401),
      404: respuestaError(
        `${ERROR_404_BARBERIA}; \`barberoId\` de otra barbería o inexistente; para el barbero, el de un compañero (D-41)`,
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: fechas que no son AAAA-MM-DD, `hasta` anterior a `desde`, paginación fuera de rango, `barberoId` que no es UUID o parámetro desconocido',
      ),
    },
  });

  registro.registerPath({
    method: 'delete',
    path: '/barberias/{id}/bloqueos/{bloqueoId}',
    tags: ['agenda'],
    summary: 'Quitar un bloqueo (AGE-08)',
    description:
      'Borra la fila y audita BLOQUEO_ELIMINADO. Barbero: solo el suyo. Propietario: cualquiera de su barbería, también un cierre de toda la barbería.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBloqueo },
    responses: {
      204: { description: 'Bloqueo quitado, sin cuerpo' },
      401: respuestaError(ERROR_401),
      404: respuestaError(
        `${ERROR_404_BARBERIA}; bloqueo inexistente o de otra barbería; para el barbero, el de un compañero o un cierre de toda la barbería (D-41)`,
      ),
    },
  });

  const erroresDecisionBloqueo = {
    401: respuestaError(ERROR_401),
    403: respuestaError('ACCESO_DENEGADO: solo el propietario decide'),
    404: respuestaError(`${ERROR_404_BARBERIA}; bloqueo inexistente o de otra barbería (D-41)`),
    409: respuestaError('TRANSICION_INVALIDA: el bloqueo ya no está PENDIENTE'),
  };

  registro.registerPath({
    method: 'patch',
    path: '/barberias/{id}/bloqueos/{bloqueoId}',
    tags: ['agenda'],
    summary: 'Editar un bloqueo (D-80)',
    description:
      'Solo propietario, cualquier bloqueo de su barbería. Al menos uno de `iniciaEn`, `terminaEn` y `motivo` (null o vacío lo borra); el extremo que falta se toma del guardado. Mismas validaciones que crear: bloques de 15 min (RN-10), fin posterior al inicio, HORARIO_PASADO si cambia el inicio y ya pasó o si el fin nuevo ya pasó, y con `FOR UPDATE` de la fila y de los perfiles, citas activas en el rango nuevo: HORARIO_OCUPADO con `detalles` (RN-AGE-B, D-42); no cuentan las que el rango anterior ya tapaba. Conserva barbero y `estado`. Audita BLOQUEO_EDITADO con antes y después.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBloqueo,
      body: { content: { 'application/json': { schema: esquemaEditarBloqueo } } },
    },
    responses: {
      200: {
        description: 'Bloqueo editado',
        content: { 'application/json': { schema: esquemaRespuestaBloqueoDoc } },
      },
      401: respuestaError(ERROR_401),
      403: respuestaError('ACCESO_DENEGADO: solo el propietario edita'),
      404: respuestaError(`${ERROR_404_BARBERIA}; bloqueo inexistente o de otra barbería (D-41)`),
      409: respuestaError(
        'HORARIO_OCUPADO: hay citas activas en el rango nuevo; `detalles` las lista',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: cuerpo vacío, campo extra, fuera de bloques de 15 min o fin no posterior al inicio; HORARIO_PASADO: el inicio nuevo ya pasó',
      ),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/bloqueos/{bloqueoId}/aprobar',
    tags: ['agenda'],
    summary: 'Aprobar un bloqueo pendiente (D-80)',
    description:
      'Solo propietario. Pasa un bloqueo PENDIENTE a APROBADO (condicionado al estado, así dos decisiones simultáneas no pasan las dos) y audita BLOQUEO_APROBADO. No avisa al barbero. Sin cuerpo.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBloqueo },
    responses: {
      200: {
        description: 'Bloqueo aprobado',
        content: { 'application/json': { schema: esquemaRespuestaBloqueoDoc } },
      },
      ...erroresDecisionBloqueo,
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/bloqueos/{bloqueoId}/rechazar',
    tags: ['agenda'],
    summary: 'Rechazar un bloqueo pendiente (D-80)',
    description:
      'Solo propietario. Borra un bloqueo PENDIENTE (el horario vuelve a estar disponible), audita BLOQUEO_RECHAZADO con la fila en `antes` y, tras el commit, avisa BLOQUEO_RECHAZADO al barbero. Sin cuerpo.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBloqueo },
    responses: {
      204: { description: 'Bloqueo rechazado y borrado, sin cuerpo' },
      ...erroresDecisionBloqueo,
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/citas/{id}/estado',
    tags: ['agenda'],
    summary: 'Completar con el pago o marcar ausencia (AGE-05, AGE-13, PAG-01)',
    description:
      'Barbero asignado o propietario con membresía ACTIVO en la barbería de la cita (RN-18). Cuerpo `{ estado: "AUSENTE" }` o `{ estado: "COMPLETADA", metodo, monto, motivoAjuste?, servicioId? }`: `servicioId` es el servicio realizado (RN-CS-C, D-105; activo, de la barbería, ofrecido por el barbero y distinto del actual; el anticipo aprobado no puede superar su precio; la cita queda con ese servicio y su precio vigente sin cambiar el horario, y el sugerido y el ajuste usan ese precio; la auditoría guarda el reservado en `antes` y el realizado en `despues`); `metodo` EFECTIVO, TRANSFERENCIA o DEUNA (RN-33), `monto` texto decimal mayor que 0 con hasta 2 decimales (RN-PAG-A). Orden: propiedad (404), rol (el cliente dueño: 403, PO-07), barbero no asignado (404, D-41), estado CONFIRMADA e `iniciaEn` ≤ ahora (409, RN-16, RN-19) y después el monto: monto sugerido = `precioReserva` menos los ANTICIPO APROBADO (RN-32, RN-36); si difiere falta `motivoAjuste` (1 a 200, sin control) o si coincide sobra: DATOS_INVALIDOS. Si el anticipo cubrió el precio (sugerido 0), se completa sin `metodo` ni `monto` y sin Pago FINAL (D-46). Una transacción: bloquea la cita, la actualiza condicionada a CONFIRMADA, pone `archivoFotoReferencia` en nulo (RN-AGE-A), crea el Pago FINAL APROBADO con la fecha del reloj de la API y audita CITA_COMPLETADA o CITA_AUSENTE con el pago en `despues`; si algo falla, nada cambia (RN-PAG-B). Responde la vista del personal con `pago` (nulo en AUSENTE o sin FINAL).',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosCita,
      body: { content: { 'application/json': { schema: esquemaCambiarEstadoCitaDoc } } },
    },
    responses: {
      200: {
        description: 'La cita cerrada, con su pago',
        content: { 'application/json': { schema: esquemaRespuestaCitaPersonalDoc } },
      },
      401: respuestaError(ERROR_401),
      403: respuestaError('ACCESO_DENEGADO: el cliente dueño de la cita (RN-18, PO-07)'),
      404: respuestaError(
        'NO_ENCONTRADO: cita inexistente, de otra barbería, de otro usuario, de un compañero no asignado (D-41), personal con membresía INACTIVO (D-18), id que no es UUID o `servicioId` inexistente o de otra barbería',
      ),
      409: respuestaError(
        'TRANSICION_INVALIDA: la cita no está CONFIRMADA (ya cerrada o cancelada, o PENDIENTE; RN-16, PO-09, PO-13) o aún no empieza (RN-19). PAGO_YA_REGISTRADO: el índice único de la base detectó un FINAL previo (RN-PAG-B). RECURSO_INACTIVO: `servicioId` inactivo. ANTICIPO_SUPERA_PRECIO: el anticipo aprobado supera el precio del servicio realizado (RN-36)',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: estado distinto de COMPLETADA o AUSENTE, campo extra, AUSENTE con `metodo`, `monto` o `motivoAjuste`, `metodo` fuera de los tres (TARJETA es solo del anticipo), `monto` no decimal, 0 o con más de 2 decimales, solo uno de `metodo` y `monto`, `motivoAjuste` que falta o sobra según el monto sugerido (RN-32), o `metodo` y `monto` cuando el anticipo cubrió el precio (D-46); `servicioId` igual al actual o que no es UUID, o con AUSENTE. SERVICIO_NO_OFRECIDO: el barbero asignado no ofrece el `servicioId` (RN-23)',
      ),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/citas/{id}/ficha-estilo',
    tags: ['agenda'],
    summary: 'Ficha de estilo de una cita (AGE-12, IA-06, HU-IA-03, D-38)',
    description:
      'Barbero asignado o propietario con membresía ACTIVO en la barbería de la cita. `notas` de la cita; `urlFotoReferencia`: URL temporal de 10 minutos, nula sin foto o en estado final (RN-31); `ultimoServicio`: la COMPLETADA más reciente del mismo cliente en esta barbería con `iniciaEn` anterior, `{ iniciaEn, servicio: { id, nombre }, barbero: { id, nombreVisible } }`, nulo si no hay o si la cita es manual. Nunca incluye rasgos, recomendaciones ni ids de la ConsultaEstilo (D-43, RN-27). Orden: propiedad (404), rol (el cliente dueño: 403, PO-07), barbero no asignado (404, D-41). Solo lee.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosCita },
    responses: {
      200: {
        description: 'La ficha de estilo',
        content: { 'application/json': { schema: esquemaRespuestaFichaEstiloDoc } },
      },
      401: respuestaError(ERROR_401),
      403: respuestaError('ACCESO_DENEGADO: el cliente dueño de la cita (RN-18, PO-07)'),
      404: respuestaError(
        'NO_ENCONTRADO: cita inexistente, de otra barbería, de otro usuario, de un compañero no asignado (D-41), personal con membresía INACTIVO (D-18) o id que no es UUID',
      ),
    },
  });
};
