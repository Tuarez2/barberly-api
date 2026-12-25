// Rutas de reservas para OpenAPI (§10.7). T3.2: disponibilidad (RES-03, RES-04). T3.3: POST /citas.
// T3.4: GET /citas/mias y GET /citas/{id} (RES-07 a RES-09; T4.2 lo amplía al personal, AGE-04).
// T3.5: PATCH /citas/{id}/cancelar (RES-10). T4.3: el personal cancela con motivo (AGE-05, RN-14) y
// el detalle del personal suma montoSugerido y pago (D-46). T4.11: PUT y DELETE
// /citas/{id}/foto-referencia (RES-14, RN-31) y urlFotoReferencia en el detalle (D-38).
import { z } from 'zod';

import type { RegistrarDocumentacion } from '../../compartido/documentacion';
import { respuestaError, SEGURIDAD_BEARER } from '../../compartido/documentacion';
import {
  esquemaConsultaDiasDisponibles,
  esquemaConsultaDisponibilidad,
  esquemaCambiarServicioCitaDoc,
  esquemaCancelarCitaDoc,
  esquemaConsultaMisCitas,
  esquemaCrearCitaDoc,
  esquemaEntradaFotoReferencia,
  esquemaReprogramarCitaDoc,
  esquemaRespuestaCitaConFotoDoc,
  esquemaRespuestaCitaDoc,
  esquemaRespuestaDetalleCitaDoc,
  esquemaRespuestaDiasDisponiblesDoc,
  esquemaRespuestaDisponibilidadDoc,
  esquemaRespuestaMisCitasDoc,
} from './esquemas';

const parametrosBarberia = z.object({
  id: z.string().meta({ description: 'Id de la barbería (UUID); otro texto responde 404' }),
});

const parametrosCita = z.object({
  id: z.string().meta({ description: 'Id de la cita (UUID); otro texto responde 404' }),
});

const ALGORITMO =
  'Horario propio del barbero recortado al general de la barbería (RN-05; sin horario propio ese día no trabaja, D-31), menos las pausas, los bloqueos suyos y de toda la barbería (RN-26) y sus citas PENDIENTE y CONFIRMADA en intervalo semiabierto (RN-04); una PENDIENTE con `anticipoVenceEn` vencido no ocupa y no se modifica (RN-34). Inicios cada 15 minutos en horas de reloj locales donde cabe el servicio completo (RN-10), desde ahora + `minutosMinAnticipacion` (RN-06) y hasta hoy local + `diasMaxAnticipacion` (RN-07). Fechas locales en la `zonaHoraria` de la barbería. Sin `barberoId` (Cualquiera disponible): unión sin repetir de los barberos con membresía ACTIVO, cuenta activa y el servicio asignado (RN-23, D-33); no se asigna barbero.';

export const registrarReservas: RegistrarDocumentacion = (registro) => {
  // Dentro de la funcion: compartido/documentacion importa este modulo (ciclo de importacion).
  const ERROR_SESION = respuestaError(
    'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)',
  );
  const ERROR_NO_ENCONTRADO = respuestaError(
    'NO_ENCONTRADO: barbería inexistente, inactiva o no publicada (también para sus miembros, D7); servicio o barbero inexistente o de otra barbería, o barbero con la cuenta desactivada (SEG-02, D-33) o con membresía INVITADO',
  );
  const ERROR_INACTIVO = respuestaError(
    'RECURSO_INACTIVO: servicio inactivo, o barbero con membresía INACTIVO',
  );

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/disponibilidad',
    tags: ['reservas'],
    summary: 'Horarios libres de una fecha (RES-04, D-112)',
    description: `Para cualquier usuario autenticado. ${ALGORITMO} \`horarios\` ascendentes en ISO 8601 UTC. Con \`considerarMisCitas=true\` (D-112), cada horario incluye \`cruzaConTuCita\` evaluado con RN-08 contra las citas activas del usuario autenticado en cualquier barbería (respetando \`excluirCitaId\` propio) sin eliminar horarios del arreglo; sin él, el campo se omite y no se consultan citas del cliente. Fecha pasada o fuera de \`diasMaxAnticipacion\`: lista vacía. Solo lee.`,
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBarberia, query: esquemaConsultaDisponibilidad },
    responses: {
      200: {
        description: 'Inicios libres de la fecha',
        content: { 'application/json': { schema: esquemaRespuestaDisponibilidadDoc } },
      },
      401: ERROR_SESION,
      404: ERROR_NO_ENCONTRADO,
      409: ERROR_INACTIVO,
      422: respuestaError(
        'DATOS_INVALIDOS: falta `servicioId` o `fecha`, ids que no son UUID, fecha que no es AAAA-MM-DD o no existe, o parámetro desconocido. SERVICIO_NO_OFRECIDO: el barbero de la barbería no ofrece el servicio (RN-23)',
      ),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/disponibilidad/dias',
    tags: ['reservas'],
    summary: 'Días del calendario con horario libre (RES-03, D-110, D-112)',
    description: `Para cualquier usuario autenticado. Un elemento por día de \`desde\` a \`hasta\` (inclusive, máximo 31), en orden; \`disponible\` es verdadero si el día conserva al menos un inicio con el mismo cálculo de GET /disponibilidad (CU-07). D-110 agrega \`libres\` (cantidad de inicios libres del día, entero >= 0), \`cerrado\` (verdadero si ningún candidato tiene jornada restante utilizable por horario, feriado/cierre, bloqueo que impide el servicio, fuera de ventana u hoy con horas ya pasadas; un día con jornada pendiente sin huecos por citas es \`cerrado: false, libres: 0\`) y \`primerInicio\` (primer inicio libre en ISO UTC o \`null\`). Con \`considerarMisCitas=true\` (D-112), \`libres\`, \`disponible\` y \`primerInicio\` excluyen los inicios que cruzan con otra cita activa del usuario autenticado en cualquier barbería (una sola consulta por rango, respetando \`excluirCitaId\` propio) y agrega \`soloCruzaConTusCitas\` (verdadero cuando el barbero tiene horas libres ese día pero todas cruzan con citas del cliente); sin él, responde igual que D-110 y omite el campo. ${ALGORITMO} Solo lee.`,
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBarberia, query: esquemaConsultaDiasDisponibles },
    responses: {
      200: {
        description: 'Días del rango con su disponibilidad',
        content: { 'application/json': { schema: esquemaRespuestaDiasDisponiblesDoc } },
      },
      401: ERROR_SESION,
      404: ERROR_NO_ENCONTRADO,
      409: ERROR_INACTIVO,
      422: respuestaError(
        'DATOS_INVALIDOS: falta `servicioId`, `desde` o `hasta`, fechas mal formadas o inexistentes, `desde` posterior a `hasta`, más de 31 días o parámetro desconocido. SERVICIO_NO_OFRECIDO: el barbero de la barbería no ofrece el servicio (RN-23)',
      ),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/citas',
    tags: ['reservas'],
    summary: 'Crear una cita (RES-06)',
    description:
      'Para cualquier usuario autenticado, que queda como cliente (D-31). Sin `barberoId` = Cualquiera disponible: se asigna el barbero libre con menos citas activas ese día local, empate por menor id (CU-07 A3), y la respuesta trae su `barbero`. `iniciaEn` en ISO 8601 con cualquier desfase (se guarda en UTC) y en un bloque de 15 minutos (RN-10, D6). Transacción con bloqueo del barbero y del cliente, cancelación de sus PENDIENTE con anticipo vencido (RN-34) y restricción `ex_citas_barbero_sin_cruce` de respaldo (D-19). Copia precio y duración del servicio (RN-02, RN-03). Nace CONFIRMADA, o PENDIENTE con `anticipoVenceEn` = el menor entre inicio y creación más plazo si corresponde anticipo (RN-12). Idempotencia (D2): la misma `claveIdempotencia` del mismo cliente responde 200 con la cita ya creada, sin revalidar. Si el usuario no tiene teléfono responde 409 TELEFONO_REQUERIDO antes de validar la cita (D-116; el teléfono se guarda con PATCH /usuarios/yo). Orden de validación de §8.5. `consultaEstiloId` opcional (IA-05, RES-13, D-37): ConsultaEstilo del mismo usuario y de la misma barbería, si no NO_ENCONTRADO y no se crea la cita; en la misma transacción guarda su `citaId` solo si estaba nulo.',
    security: SEGURIDAD_BEARER,
    request: {
      body: { content: { 'application/json': { schema: esquemaCrearCitaDoc } } },
    },
    responses: {
      200: {
        description: 'La claveIdempotencia ya se usó: la cita creada entonces (D2)',
        content: { 'application/json': { schema: esquemaRespuestaCitaDoc } },
      },
      201: {
        description: 'Cita creada',
        content: { 'application/json': { schema: esquemaRespuestaCitaDoc } },
      },
      401: ERROR_SESION,
      404: respuestaError(
        'NO_ENCONTRADO: barbería, servicio o barbero inexistente o ajeno, o `consultaEstiloId` que no es una consulta del usuario en esa barbería (D-37)',
      ),
      409: respuestaError(
        'RECURSO_INACTIVO: servicio inactivo o barbero con membresía INACTIVO. BARBERO_NO_DISPONIBLE: bloqueo del barbero o cierre de la barbería en el intervalo (RN-26). HORARIO_OCUPADO: cruce con otra cita activa del barbero, o ningún candidato libre (RN-04, RN-11). CRUCE_DEL_CLIENTE: el cliente ya tiene una cita que se solapa (RN-08). LIMITE_DE_CITAS: alcanzó `maxCitasActivas` citas futuras activas en la barbería (RN-09). TELEFONO_REQUERIDO: el cliente aún no tiene teléfono; se pide al confirmar la primera cita (D-116) y se valida después de la `claveIdempotencia`, así que una cita ya creada se devuelve igual',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: campo extra o faltante, ids que no son UUID (también `consultaEstiloId`), `iniciaEn` sin hora o zona o fuera del bloque de 15 minutos (RN-10), notas de más de 200 caracteres. SERVICIO_NO_OFRECIDO (RN-23). HORARIO_PASADO, ANTICIPACION_INSUFICIENTE (RN-06), FECHA_DEMASIADO_LEJANA (RN-07). FUERA_DE_HORARIO: no cabe en el horario de la barbería y del barbero o toca una pausa (RN-05)',
      ),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/citas/mias',
    tags: ['reservas'],
    summary: 'Mis citas: próximas e historial (RES-07, RES-08)',
    description:
      'Solo las citas del usuario autenticado como cliente, de cualquier barbería (SEG-05); el personal no ve aquí las de sus clientes. `estado`: uno o varios separados por coma. `desde` y `hasta` filtran `iniciaEn` (ISO 8601 con zona, inclusive). Orden `iniciaEn` ascendente si todos los estados pedidos son PENDIENTE o CONFIRMADA; si no, o sin `estado`, descendente (D3); empate por id. Próximas = `estado=PENDIENTE,CONFIRMADA&desde=<ahora>`; historial = `estado=COMPLETADA,CANCELADA,AUSENTE`. `<cita resumida>`: sin `notas`, sin `direccion` de la barbería y sin datos de cancelación; trae `puedeCancelar` (D4).',
    security: SEGURIDAD_BEARER,
    request: { query: esquemaConsultaMisCitas },
    responses: {
      200: {
        description: 'Página de citas del cliente con `meta.total`',
        content: { 'application/json': { schema: esquemaRespuestaMisCitasDoc } },
      },
      401: ERROR_SESION,
      422: respuestaError(
        'DATOS_INVALIDOS: `estado` vacío, en minúsculas o con un estado inexistente, `desde` o `hasta` que no son ISO 8601 con zona, `pagina` < 1, `limite` fuera de 1 a 50 o parámetro desconocido',
      ),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/citas/{id}',
    tags: ['reservas'],
    summary: 'Detalle de una cita (RES-09, AGE-04)',
    description:
      'Cliente dueño: `<cita>` completa con `notas`, `canceladaEn`, `motivoCancelacion` y `puedeCancelar`: PENDIENTE o CONFIRMADA y faltan al menos `minutosMinCancelacion` de su barbería para el inicio, con el límite exacto incluido (D4, RN-13). Barbero asignado y propietario con membresía ACTIVO en la barbería de la cita (T4.2, AGE-04, AGE-07): `<cita>` más `cliente: { nombre, telefono }` (cita manual: `nombreCliente` y `telefonoCliente`; `telefono` nulo si no lo dio) y `pendienteDeCierre` (CONFIRMADA y `terminaEn` + 24 h ≤ ahora; el estado no cambia, RN-20); su `puedeCancelar` es activa e `iniciaEn` > ahora, sin plazo mínimo (RN-14, D-41). Para el personal también `montoSugerido` (texto decimal: `precioReserva` menos los ANTICIPO APROBADO, mínimo "0.00"; solo en CONFIRMADA, si no nulo; RN-32, RN-36) y `pago` (el FINAL APROBADO: `{ id, tipo, metodo, monto, motivoAjuste, registradoEn }`, o nulo; D-46); el cliente no recibe ninguno de los dos. Si el usuario es personal con acceso y a la vez el cliente, recibe la vista del personal; un barbero no asignado que reservó como cliente recibe la del cliente (D-31).',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosCita },
    responses: {
      200: {
        description: 'La cita (vista del cliente o del personal)',
        content: { 'application/json': { schema: esquemaRespuestaDetalleCitaDoc } },
      },
      401: ERROR_SESION,
      404: respuestaError(
        'NO_ENCONTRADO: cita inexistente, de otro usuario, de otra barbería, de un compañero no asignado (D-41), personal con membresía INACTIVO (D-18) o id que no es UUID; mismo cuerpo en todos los casos (PO-06)',
      ),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/citas/{id}/cancelar',
    tags: ['reservas'],
    summary: 'Cancelar una cita (RES-10, AGE-05)',
    description:
      'Cliente dueño: cuerpo opcional `{ motivo? }` (se recorta, máximo 200 caracteres, sin caracteres de control; vacío = `null`) y plazo `iniciaEn − ahora ≥ minutosMinCancelacion` de la barbería, límite exacto incluido (RN-13). Barbero asignado y propietario con membresía ACTIVO en la barbería de la cita (T4.3, RN-14, D-41): `motivo` obligatorio (1 a 200, RN-17) y sin plazo mínimo, pero solo antes del inicio (`iniciaEn` > ahora); un barbero no asignado recibe NO_ENCONTRADO. Orden: propiedad (404), motivo del personal (422), estado PENDIENTE o CONFIRMADA (RN-16) y momento. Bloquea la fila y hace una sola actualización condicionada en transacción, con un solo registro de auditoría aunque lleguen varias solicitudes a la vez (RN-17). Guarda `canceladaPorId`, `canceladaEn` y `motivoCancelacion`, pone `archivoFotoReferencia` en nulo (RN-AGE-A) y el horario queda libre al instante (RN-15). Tras el commit avisa CITA_CANCELADA al cliente y al barbero, sin avisar a quien canceló (D-30, RN-NOT-B). Responde la `<cita>` ya CANCELADA.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosCita,
      body: {
        required: false,
        content: { 'application/json': { schema: esquemaCancelarCitaDoc } },
      },
    },
    responses: {
      200: {
        description: 'La cita cancelada',
        content: { 'application/json': { schema: esquemaRespuestaCitaDoc } },
      },
      401: ERROR_SESION,
      404: respuestaError(
        'NO_ENCONTRADO: cita inexistente, de otro usuario, de otra barbería, de un compañero no asignado (D-41), personal con membresía INACTIVO (D-18) o id que no es UUID; mismo cuerpo en todos los casos (PO-06)',
      ),
      409: respuestaError(
        'TRANSICION_INVALIDA: la cita ya está CANCELADA, COMPLETADA o AUSENTE (RN-16, PO-09), o el personal la cancela ya iniciada (RN-14, D-41). CANCELACION_TARDIA (solo el cliente): faltan menos de `minutosMinCancelacion` para el inicio o ya empezó; `detalles.telefono` trae el teléfono de la barbería (RN-13, PO-08)',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: `motivo` que no es texto, de más de 200 caracteres o con caracteres de control o de formato, campo extra, o el personal sin `motivo` (vacío o de solo espacios, RN-17)',
      ),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/citas/{id}/reprogramar',
    tags: ['reservas'],
    summary: 'Reprogramar una cita (RES-11, E4D.C)',
    description:
      'Solo el cliente dueño, con la cita PENDIENTE (no vencida) o CONFIRMADA y dentro del plazo de cancelación (`iniciaEn − ahora ≥ minutosMinCancelacion`, D-71). Permite cambiar fecha, hora (`iniciaEn` en bloque de 15 min) y opcionalmente `barberoId` con el mismo servicio y la misma barbería, sin límite de reprogramaciones dentro del plazo. En una sola transacción bloquea los barberos implicados en orden de id, el cliente y la cita; valida horario, bloqueos, anticipación, ventana y cruce del cliente excluyendo la propia cita y sin contar `maxCitasActivas`; actualiza `iniciaEn`, `terminaEn` y `perfilBarberoId`, reinicia las marcas de recordatorio y conserva `precioReserva`, `duracionReserva`, notas, foto de referencia y el pago de anticipo. Permite mover a una hora cuyo nuevo plazo ya esté vencido (`puedeCancelar` pasa a `false`). Audita `CITA_REPROGRAMADA`, libera el horario anterior para lista de espera (D-52) y avisa al/los barberos sin avisar al cliente. Con `servicioId` distinto del actual (D-146) cambia además el servicio, todo o nada y solo en citas CONFIRMADAS: el barbero destino debe ofrecerlo (RN-23), el anticipo aprobado no puede superar su precio (RN-36), se congelan su precio y duración, y el barbero recibe un solo aviso. Puede cambiar solo el servicio; entonces no se vuelven a pedir anticipación ni ventana.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosCita,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaReprogramarCitaDoc } },
      },
    },
    responses: {
      200: {
        description: 'La cita reprogramada',
        content: { 'application/json': { schema: esquemaRespuestaCitaDoc } },
      },
      401: ERROR_SESION,
      403: respuestaError(
        'ACCESO_DENEGADO: el barbero asignado o el propietario; solo el cliente dueño puede reprogramar la cita',
      ),
      404: respuestaError(
        'NO_ENCONTRADO: cita inexistente, ajena o id que no es UUID, barbería inactiva/no publicada, o barbero destino inexistente/ajeno',
      ),
      409: respuestaError(
        'TRANSICION_INVALIDA: cita en estado final, PENDIENTE vencida o PENDIENTE con servicio nuevo. ANTICIPO_SUPERA_PRECIO. BARBERIA_PAUSADA. CANCELACION_TARDIA: pasó el plazo límite de la cita actual (`detalles.telefono` trae el teléfono de la barbería). RECURSO_INACTIVO: barbero destino o servicio nuevo inactivo. BARBERO_NO_DISPONIBLE, HORARIO_OCUPADO o CRUCE_DEL_CLIENTE en el horario nuevo',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: formato inválido, campo extra, fuera de bloque de 15 min o nada que cambiar. SERVICIO_NO_OFRECIDO: el barbero destino no ofrece el servicio. HORARIO_PASADO, ANTICIPACION_INSUFICIENTE, FECHA_DEMASIADO_LEJANA o FUERA_DE_HORARIO',
      ),
    },
  });
  const ERROR_PROPIEDAD_FOTO = respuestaError(
    'NO_ENCONTRADO: cita inexistente, de otro cliente, de otra barbería o id que no es UUID; mismo cuerpo en todos los casos (PO-06)',
  );
  const ERROR_PERSONAL_FOTO = respuestaError(
    'ACCESO_DENEGADO: el barbero asignado o el propietario; solo el cliente dueño cambia la foto',
  );

  registro.registerPath({
    method: 'put',
    path: '/citas/{id}/foto-referencia',
    tags: ['reservas'],
    summary: 'Subir o reemplazar la foto de referencia (RES-14, RN-31)',
    description:
      'Solo el cliente dueño, con la cita PENDIENTE o CONFIRMADA y antes del inicio. Multipart con un solo archivo `imagen` (en memoria, hasta 5 MB, JPEG o PNG verificado por contenido), sin otros campos. Se guarda como JPEG de 1024 px en el lado mayor, calidad 80 y sin metadatos (SEG-14), con clave `citas/<id>/referencia-<uuid>.jpg`. Reemplaza la anterior, que se elimina tras el commit (RN-31). Si la cita llega a un estado final mientras se sube, el archivo nuevo se borra y responde TRANSICION_INVALIDA. Si el almacén falla, la cita queda igual (CU-07 A6) y responde 500 INTERNO. Responde la `<cita>` con `urlFotoReferencia` temporal de 10 minutos.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosCita,
      body: {
        required: true,
        content: { 'multipart/form-data': { schema: esquemaEntradaFotoReferencia } },
      },
    },
    responses: {
      200: {
        description: 'La cita con su nueva foto de referencia',
        content: { 'application/json': { schema: esquemaRespuestaCitaConFotoDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_PERSONAL_FOTO,
      404: ERROR_PROPIEDAD_FOTO,
      409: respuestaError(
        'TRANSICION_INVALIDA: la cita está CANCELADA, COMPLETADA o AUSENTE, o ya empezó (RN-16, RN-19)',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: sin archivo, más de 5 MB, que no es JPEG ni PNG por contenido, más de un archivo, otro campo o un campo de texto extra (SEG-14)',
      ),
    },
  });

  registro.registerPath({
    method: 'delete',
    path: '/citas/{id}/foto-referencia',
    tags: ['reservas'],
    summary: 'Quitar la foto de referencia (RN-31)',
    description:
      'Solo el cliente dueño. Pone la foto en nulo y elimina el archivo tras el commit. Responde 204 también si no había foto o la cita está en estado final.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosCita },
    responses: {
      204: { description: 'Foto quitada (o no había)' },
      401: ERROR_SESION,
      403: ERROR_PERSONAL_FOTO,
      404: ERROR_PROPIEDAD_FOTO,
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/citas/{id}/servicio',
    tags: ['reservas'],
    summary: 'Cambiar el servicio de una cita confirmada (O6, D-83)',
    description:
      'Solo citas en estado CONFIRMADA (en PENDIENTE o estados finales responde TRANSICION_INVALIDA). El cliente dueño solo puede cambiar dentro del plazo RN-13; el propietario o el barbero asignado pueden hacerlo mientras ahora < terminaEn (desde terminaEn responde TRANSICION_INVALIDA: el servicio realizado se registra al completar la cita, D-105). Valida que el barbero ofrezca el servicio nuevo, que el anticipo aprobado no supere el nuevo precio (ANTICIPO_SUPERA_PRECIO) y, si aumenta la duración, que quepa sin choque usando FOR UPDATE + ex_citas_barbero_sin_cruce. Congela precio y duración (RN-02, RN-03), conserva notas y foto, audita CITA_SERVICIO_CAMBIADO, dispara lista de espera si libera tiempo y avisa por push.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosCita,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaCambiarServicioCitaDoc } },
      },
    },
    responses: {
      200: {
        description: 'La cita con el servicio, precio, duración y terminaEn actualizados',
        content: { 'application/json': { schema: esquemaRespuestaCitaDoc } },
      },
      401: ERROR_SESION,
      404: respuestaError(
        'NO_ENCONTRADO: cita inexistente, ajena, de otro barbero o de otra barbería, o servicio inexistente/de otra barbería',
      ),
      409: respuestaError(
        'TRANSICION_INVALIDA (no está CONFIRMADA, o el personal intenta cambiarlo desde terminaEn), CANCELACION_TARDIA (cliente fuera de plazo RN-13), RECURSO_INACTIVO (servicio inactivo), ANTICIPO_SUPERA_PRECIO (anticipo aprobado > nuevo precio), BARBERO_NO_DISPONIBLE, HORARIO_OCUPADO o CRUCE_DEL_CLIENTE',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS (mismo servicio o cuerpo inválido), SERVICIO_NO_OFRECIDO (RN-23) o FUERA_DE_HORARIO',
      ),
    },
  });
};
