// Rutas de administracion para OpenAPI (§10.7). T2.2: PATCH /barberias/{id}, PUT y DELETE
// /barberias/{id}/portada y /barberias/{id}/barberos/{barberoId}/foto (ADM-01). T2.3: POST y PATCH
// /barberias/{id}/servicios (ADM-02, ADM-14); el GET con incluirInactivos esta en barberias. T2.4:
// PUT y GET /barberias/{id}/horarios (ADM-05, ADM-06, D-44). T2.5: GET, POST invitaciones y PATCH
// /barberias/{id}/personal (ADM-04, ADM-12, RN-25, RN-ADM-D, D-08, D-15).
import { z } from 'zod';

import type { RegistrarDocumentacion } from '../../compartido/documentacion';
import { esquemaMisRedes, esquemaRespuestaMisRedes } from '../../compartido/contrato';
import { respuestaError, SEGURIDAD_BEARER } from '../../compartido/documentacion';
import { esquemaRespuestaCitaDoc } from '../reservas/esquemas';
import {
  esquemaConsultaPersonal,
  esquemaConsultaCitasBarberia,
  esquemaConsultaClientes,
  esquemaConsultaClientesInactivos,
  esquemaRegistrarCitaDoc,
  esquemaReasignarCitaDoc,
  esquemaRespuestaCitasBarberiaDoc,
  esquemaRespuestaClientesDoc,
  esquemaRespuestaClientesInactivosDoc,
  esquemaRespuestaFichaClienteDoc,
  esquemaEdicionBarberiaDoc,
  esquemaEntradaVisibilidadBarberiaDoc,
  esquemaRespuestaVisibilidadBarberiaDoc,
  esquemaEdicionPersonalDoc,
  esquemaInvitacionPersonalDoc,
  esquemaRespuestaElementoPersonalDoc,
  esquemaRespuestaInvitacionEnviadaDoc,
  esquemaRespuestaPersonalDoc,
  esquemaEdicionServicioDoc,
  esquemaEdicionReglasDoc,
  esquemaRespuestaReglasDoc,
  esquemaConsultaHorarios,
  esquemaConsultaSimularHorarios,
  esquemaConsultaResumen,
  esquemaRespuestaConfiguracionDoc,
  esquemaRespuestaResumenDoc,
  esquemaEntradaHorariosDoc,
  esquemaEntradaImagenDoc,
  esquemaEntradaServicioDoc,
  esquemaEntradaSugerirDescripcionBarberiaDoc,
  esquemaEntradaSugerirDescripcionServicioDoc,
  esquemaRespuestaBarberiaEditadaDoc,
  esquemaRespuestaFotoBarberoDoc,
  esquemaRespuestaHorariosActualizadosDoc,
  esquemaRespuestaSugerenciaDescripcionDoc,
  esquemaRespuestaHorariosDoc,
  esquemaRespuestaPortadaDoc,
  esquemaRespuestaServicioGestionDoc,
} from './esquemas';

const parametrosBarberia = z.object({
  id: z.string().meta({ description: 'Id de la barbería (UUID); otro texto responde 404' }),
});

const parametrosFoto = parametrosBarberia.extend({
  barberoId: z
    .string()
    .meta({ description: 'Id del PerfilBarbero (UUID); otro texto responde 404' }),
});

const parametrosServicio = parametrosBarberia.extend({
  servicioId: z.string().meta({ description: 'Id del servicio (UUID); otro texto responde 404' }),
});

const parametrosPersonal = parametrosBarberia.extend({
  membresiaId: z
    .string()
    .meta({ description: 'Id de la membresía (UUID); otro texto responde 404' }),
});

const REGLAS_SERVICIO =
  '`nombre` 1 a 80 y único en la barbería (también frente a los inactivos), `descripcion` hasta 300 (vacía: null), `etiquetasEstilo` códigos de ESTILOS_CORTE sin repetir (D-49), `precio` texto > 0 con 2 decimales y `duracionMinutos` múltiplo de 15 de 15 a 240 (RN-22).';

const IMAGEN =
  'Multipart con un solo archivo `imagen` (en memoria, hasta 5 MB, JPEG o PNG verificado por contenido), sin otros campos. Se guarda como JPEG de 1024 px en el lado mayor, calidad 80 y sin metadatos (§8.7); un PNG con transparencia se aplana sobre blanco. Reemplaza la anterior, que se elimina tras el commit. Si el almacén falla, la imagen anterior queda y responde 500 INTERNO. No recalcula `publicada` (RN-ADM-B). Audita.';

export const registrarAdministracion: RegistrarDocumentacion = (registro) => {
  // Dentro de la funcion: compartido/documentacion importa este modulo (ciclo de importacion).
  const ERROR_SESION = respuestaError(
    'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)',
  );
  const ERROR_NO_ENCONTRADO = respuestaError(
    'NO_ENCONTRADO: sin membresía ACTIVO en la barbería (cliente, otra barbería o INACTIVO), barbería inexistente o inactiva, o id que no es UUID (D-18, PO-06)',
  );
  const ERROR_ROL = respuestaError('ACCESO_DENEGADO: un barbero de la barbería (§2.4)');
  const ERROR_IMAGEN = respuestaError(
    'DATOS_INVALIDOS: sin archivo, más de 5 MB, que no es JPEG ni PNG por contenido, más de un archivo, otro campo o un campo de texto extra',
  );
  const ERROR_NO_ENCONTRADO_FOTO = respuestaError(
    'NO_ENCONTRADO: como en la barbería, y además barbero inexistente, de otra barbería o, para un barbero, el perfil de un compañero (D-41)',
  );

  registro.registerPath({
    method: 'patch',
    path: '/barberias/{id}',
    tags: ['administracion'],
    summary: 'Editar los datos de la barbería (ADM-01)',
    description:
      'Solo el propietario. Actualiza los datos enviados. `redesSociales` reemplaza los enlaces del local y un objeto vacío los elimina. Recalcula la publicación si cambia el pin y devuelve el estado final. Audita BARBERIA_EDITADA (D-152).',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaEdicionBarberiaDoc } },
      },
    },
    responses: {
      200: {
        description: 'La barbería editada',
        content: { 'application/json': { schema: esquemaRespuestaBarberiaEditadaDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
      409: respuestaError('UBICACION_REQUERIDA: una barbería publicada con pin puede moverlo'),
      422: respuestaError(
        'DATOS_INVALIDOS: cuerpo vacío, campo extra o un campo que no cumple las reglas de POST /barberias',
      ),
    },
  });

  for (const method of ['get', 'put'] as const) {
    registro.registerPath({
      method,
      path: '/barberias/{id}/mis-redes',
      tags: ['administracion'],
      summary:
        method === 'get' ? 'Consultar mis redes profesionales' : 'Guardar mis redes profesionales',
      description:
        'Solo la membresía activa del usuario autenticado. Con `?perfil=barbero` (D-150), un propietario que atiende lee y guarda las redes de su perfil de barbero sin pisar las de propietario; sin parámetro usa el rol de la membresía. Un barbero que pida `perfil=propietario` recibe 403.',
      security: SEGURIDAD_BEARER,
      request: {
        params: parametrosBarberia,
        query: z.object({
          perfil: z
            .enum(['propietario', 'barbero'])
            .optional()
            .meta({ description: 'Objetivo de redes (por defecto según el rol, D-150)' }),
        }),
        ...(method === 'put'
          ? {
              body: {
                required: true,
                content: { 'application/json': { schema: esquemaMisRedes } },
              },
            }
          : {}),
      },
      responses: {
        200: {
          description: 'Redes profesionales propias',
          content: { 'application/json': { schema: esquemaRespuestaMisRedes } },
        },
        401: ERROR_SESION,
        403: respuestaError('ACCESO_DENEGADO: se requiere una membresía de propietario o barbero'),
        404: ERROR_NO_ENCONTRADO,
        ...(method === 'put'
          ? { 422: respuestaError('DATOS_INVALIDOS: enlace o cuerpo inválido') }
          : {}),
      },
    });
  }

  registro.registerPath({
    method: 'patch',
    path: '/barberias/{id}/visibilidad',
    tags: ['administracion'],
    summary: 'Pausar o reactivar la visibilidad para clientes (O4, D-83)',
    description:
      'Solo el propietario. Cambia `visibleParaClientes` sin tocar `publicada` (D-07) ni cancelar citas existentes. Con `visibleParaClientes: false` acepta `fechaRegresoEn` opcional (ISO UTC futura, informativa); con `true` limpia `fechaRegresoEn` a null. Audita BARBERIA_VISIBILIDAD_CAMBIADA.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaEntradaVisibilidadBarberiaDoc } },
      },
    },
    responses: {
      200: {
        description: 'Estado de visibilidad actualizado',
        content: { 'application/json': { schema: esquemaRespuestaVisibilidadBarberiaDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
      422: respuestaError(
        'DATOS_INVALIDOS: fechaRegresoEn pasada o enviada al reactivar, o campo extra',
      ),
    },
  });

  registro.registerPath({
    method: 'put',
    path: '/barberias/{id}/portada',
    tags: ['administracion'],
    summary: 'Subir o reemplazar la portada (ADM-01)',
    description: `Solo el propietario. ${IMAGEN} Clave \`barberias/<id>/portada-<uuid>.jpg\`; responde \`urlPortada\` pública.`,
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      body: {
        required: true,
        content: { 'multipart/form-data': { schema: esquemaEntradaImagenDoc } },
      },
    },
    responses: {
      200: {
        description: 'La URL pública de la portada nueva',
        content: { 'application/json': { schema: esquemaRespuestaPortadaDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
      422: ERROR_IMAGEN,
    },
  });

  registro.registerPath({
    method: 'delete',
    path: '/barberias/{id}/portada',
    tags: ['administracion'],
    summary: 'Quitar la portada (ADM-01)',
    description:
      'Solo el propietario. Pone la portada en nulo y elimina el archivo tras el commit. 204 también sin portada.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBarberia },
    responses: {
      204: { description: 'Portada quitada (o no había)' },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
    },
  });

  registro.registerPath({
    method: 'put',
    path: '/barberias/{id}/barberos/{barberoId}/foto',
    tags: ['administracion'],
    summary: 'Subir o reemplazar la foto de un barbero (ADM-01)',
    description: `El propietario, de cualquier barbero de su barbería; el barbero, solo la suya (D-41). ${IMAGEN} Clave \`barberos/<barberoId>/foto-<uuid>.jpg\`; responde \`urlFoto\` pública.`,
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosFoto,
      body: {
        required: true,
        content: { 'multipart/form-data': { schema: esquemaEntradaImagenDoc } },
      },
    },
    responses: {
      200: {
        description: 'La URL pública de la foto nueva',
        content: { 'application/json': { schema: esquemaRespuestaFotoBarberoDoc } },
      },
      401: ERROR_SESION,
      404: ERROR_NO_ENCONTRADO_FOTO,
      422: ERROR_IMAGEN,
    },
  });

  registro.registerPath({
    method: 'delete',
    path: '/barberias/{id}/barberos/{barberoId}/foto',
    tags: ['administracion'],
    summary: 'Quitar la foto de un barbero (ADM-01)',
    description:
      'El propietario o el barbero dueño del perfil (D-41). Pone la foto en nulo y elimina el archivo tras el commit. 204 también sin foto.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosFoto },
    responses: {
      204: { description: 'Foto quitada (o no había)' },
      401: ERROR_SESION,
      404: ERROR_NO_ENCONTRADO_FOTO,
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/servicios',
    tags: ['administracion'],
    summary: 'Crear un servicio (ADM-02, HU-ADM-01)',
    description: `Solo el propietario. ${REGLAS_SERVICIO} Nace activo; \`etiquetasEstilo\` omitido es []. Recalcula \`publicada\` (D-07, RN-ADM-B). Audita SERVICIO_CREADO.`,
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaEntradaServicioDoc } },
      },
    },
    responses: {
      201: {
        description: 'El servicio creado',
        content: { 'application/json': { schema: esquemaRespuestaServicioGestionDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
      422: respuestaError(
        'DATOS_INVALIDOS: campo faltante o extra, un campo fuera de sus reglas o un nombre repetido en la barbería',
      ),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/barberias/{id}/servicios/{servicioId}',
    tags: ['administracion'],
    summary: 'Editar, desactivar o reactivar un servicio (ADM-02, ADM-14, RN-21)',
    description: `Solo el propietario. Al menos uno de los campos de POST y \`activo\`; cambia solo los enviados y \`etiquetasEstilo\` reemplaza el conjunto ([] lo vacía). ${REGLAS_SERVICIO} Nunca se elimina (RN-21): desactivar con citas futuras es válido y las citas conservan su precio y duración (RN-02, RN-03). Si cambia \`activo\`, recalcula \`publicada\` (D-07, RN-ADM-B). Audita SERVICIO_EDITADO con antes y después de los campos enviados.`,
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosServicio,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaEdicionServicioDoc } },
      },
    },
    responses: {
      200: {
        description: 'El servicio editado',
        content: { 'application/json': { schema: esquemaRespuestaServicioGestionDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: respuestaError(
        'NO_ENCONTRADO: como en la barbería, y además servicio inexistente, de otra barbería o id que no es UUID (PO-06)',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: cuerpo vacío, campo extra, un campo fuera de sus reglas o el nombre de otro servicio de la barbería',
      ),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/barberias/{id}/reglas',
    tags: ['administracion'],
    summary: 'Cambiar las reglas y el anticipo de la barbería (ADM-10, ADM-15, D-61 a D-65)',
    description:
      'Solo el propietario. Al menos un campo; cambia solo los enviados. `modoBloqueos` (D-80): AVISAR o APROBAR; pasar de APROBAR a AVISAR aprueba los bloqueos PENDIENTE en la misma transacción (auditoría BLOQUEO_APROBADO por cada uno). `serviciosSinAnticipo` reemplaza el conjunto de servicios sin anticipo dentro de la misma transacción (si algún id no es de la barbería: NO_ENCONTRADO y no cambia nada). Valida sobre el estado resultante: con el anticipo activo, FIJO exige `montoAnticipo` y PORCENTAJE exige `porcentajeAnticipo`. `anticipoActivo: true` da ANTICIPO_NO_DISPONIBLE sin cuenta de la pasarela activa (RN-PNL-A) y no cambia nada; los demás campos del anticipo se guardan con el interruptor apagado. No toca ninguna cita (RN-13, RN-09). Audita REGLAS_ACTUALIZADAS con antes y después.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaEdicionReglasDoc } },
      },
    },
    responses: {
      200: {
        description: 'El <reglas> completo, con `anticipoDisponible`',
        content: { 'application/json': { schema: esquemaRespuestaReglasDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: respuestaError(
        'NO_ENCONTRADO: como en la barbería, y además algún id de `serviciosSinAnticipo` inexistente o de otra barbería (PO-06)',
      ),
      409: respuestaError(
        'ANTICIPO_NO_DISPONIBLE: se intenta activar el anticipo sin pasarela de pagos (RN-PNL-A, D-65)',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: cuerpo vacío, campo extra, valor fuera de rango o anticipo activo sin monto o porcentaje',
      ),
    },
  });

  registro.registerPath({
    method: 'put',
    path: '/barberias/{id}/horarios',
    tags: ['administracion'],
    summary: 'Reemplazar el horario general o el de un barbero (ADM-05, ADM-06, HU-ADM-02)',
    description:
      'Sin `barberoId`, el horario general (solo el propietario); con él, el de ese barbero (el propietario, o el barbero el suyo con `puedeEditarHorario`, D-44). Reemplaza todo: un día sin fila queda cerrado (D-31). Horas locales HH:mm en bloques de 15 minutos (RN-10). El horario de un barbero debe quedar dentro del general de cada día (RN-05); reducir el general no toca los de los barberos. Responde las citas PENDIENTE (con anticipo vigente) o CONFIRMADA futuras que ya no caben (RN-24): se guarda igual y no se cancela nada. Recalcula `publicada` tanto con el horario general como con el de un barbero (D-152, RN-ADM-B). Audita HORARIO_ACTUALIZADO. Con `?simular=true` (T9.15, solo `true` o `false`; otro valor da DATOS_INVALIDOS) se ejecuta la misma validación, permisos y cálculo, y se responde la misma forma (`horarios` es lo que quedaría), pero no se guarda nada: ni horario, ni auditoría, ni `publicada`.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      query: esquemaConsultaSimularHorarios,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaEntradaHorariosDoc } },
      },
    },
    responses: {
      200: {
        description: 'El horario guardado y las citas afectadas',
        content: { 'application/json': { schema: esquemaRespuestaHorariosActualizadosDoc } },
      },
      401: ERROR_SESION,
      403: respuestaError(
        'ACCESO_DENEGADO: un barbero sin `barberoId` (horario general) o con el suyo sin `puedeEditarHorario` (D-44)',
      ),
      404: respuestaError(
        'NO_ENCONTRADO: como en la barbería, y además `barberoId` inexistente, de otra barbería o, para un barbero, el de un compañero (D-44, PO-06)',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: campo faltante o extra, hora fuera de HH:mm en bloques de 15, diaSemana fuera de 0 a 6 o repetido, cierre no posterior a la apertura, o pausa incompleta o fuera del horario. FUERA_DE_HORARIO: el horario del barbero sale del general (RN-05)',
      ),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/horarios',
    tags: ['administracion'],
    summary: 'Consultar horarios de la barbería y de los barberos (D-44)',
    description:
      'El propietario ve todos; el barbero, el general y el suyo (aunque no tenga `puedeEditarHorario`). Con `barberoId`, solo el de ese barbero. `barberoId` nulo en la respuesta = horario general. Sin filas un día, ese día no atiende (D-31).',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBarberia, query: esquemaConsultaHorarios },
    responses: {
      200: {
        description: 'Filas de horario',
        content: { 'application/json': { schema: esquemaRespuestaHorariosDoc } },
      },
      401: ERROR_SESION,
      404: respuestaError(
        'NO_ENCONTRADO: como en la barbería, y además `barberoId` inexistente, de otra barbería o, para un barbero, el de un compañero (D-44, PO-06)',
      ),
      422: respuestaError('DATOS_INVALIDOS: parámetro extra o `barberoId` que no es UUID'),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/configuracion',
    tags: ['administracion'],
    summary: 'Pasos para configurar la barbería y publicar (PNL-03, ADM-13)',
    description:
      'Solo el propietario. D-152: Ubicación y Horario del barbero son requeridos para publicar. Cuando faltan en una barbería publicada se recomiendan y no cuentan en el progreso. Equipo y Horario pueden devolver membresiaId. Horario está completo cuando el mismo barbero activo tiene servicio activo y horario propio; cantidad cuenta los barberos activos sin horario.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBarberia },
    responses: {
      200: {
        description: 'Pasos y progreso',
        content: { 'application/json': { schema: esquemaRespuestaConfiguracionDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/resumen',
    tags: ['administracion'],
    summary: 'Resumen del día de la barbería (PNL-02)',
    description:
      'Solo el propietario. `fecha` AAAA-MM-DD local; sin ella, hoy en la `zonaHoraria` de la barbería (RN-38). `ingresos` suma los pagos APROBADO (FINAL y anticipos conservados; el REEMBOLSADO no, RN-37). `ingresosEsperados` suma `ingresos` más `precioReserva` de citas PENDIENTE vigentes y CONFIRMADA del día. `ocupacion` es el porcentaje entero de minutos de citas activas y completadas sobre los minutos laborables de los barberos ACTIVOS (horario propio menos pausa y bloqueos); 0 sin minutos laborables. `serieSemanal` entrega los 7 días locales terminando en `fecha` y `comparacionSemanaAnterior` compara esos 7 días frente a los 7 inmediatamente anteriores. `proximas`: hasta 5 citas PENDIENTE o CONFIRMADA desde ahora. `avisos`: CITAS_FUERA_DE_HORARIO (RN-05), CITAS_SIN_CERRAR por barbero (RN-20), INVITACION_PENDIENTE por membresía y BARBERO_SIN_HORARIO por barbero (D-31).',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBarberia, query: esquemaConsultaResumen },
    responses: {
      200: {
        description: 'Resumen del día',
        content: { 'application/json': { schema: esquemaRespuestaResumenDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
      422: respuestaError(
        'DATOS_INVALIDOS: `fecha` con otro formato o inexistente, o parámetro extra',
      ),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/citas',
    tags: ['administracion'],
    summary: 'Listar las citas de la barbería con filtros (ADM-08)',
    description:
      'Propietario: todas; barbero: solo las suyas (un `barberoId` ajeno da NO_ENCONTRADO, D-41). `desde` y `hasta` son fechas locales AAAA-MM-DD de la barbería (inclusivas). `estado` admite varios valores separados por coma. `q` (2 a 40 caracteres) busca por nombre o teléfono del cliente sin distinguir tildes (RN-38). Orden por `iniciaEn` descendente.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBarberia, query: esquemaConsultaCitasBarberia },
    responses: {
      200: {
        description: 'Citas paginadas',
        content: { 'application/json': { schema: esquemaRespuestaCitasBarberiaDoc } },
      },
      401: ERROR_SESION,
      404: ERROR_NO_ENCONTRADO,
      422: respuestaError('DATOS_INVALIDOS: fechas, `estado`, `q`, paginación o parámetro extra'),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/clientes',
    tags: ['administracion'],
    summary: 'Buscar un cliente con cuenta por teléfono (RES-16, D-66)',
    description:
      'Propietario o barbero. `telefono` se normaliza a +593 (09... también vale). Devuelve 0 o 1 `{ id, nombre }`: solo un usuario activo con ese teléfono y al menos una cita en esta barbería; si no, `[]`, sin revelar si el teléfono tiene cuenta (SEG-04). Límite de 30 solicitudes por minuto por usuario. El teléfono no se registra en logs.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBarberia, query: esquemaConsultaClientes },
    responses: {
      200: {
        description: 'Cero o un cliente',
        content: { 'application/json': { schema: esquemaRespuestaClientesDoc } },
      },
      401: ERROR_SESION,
      404: ERROR_NO_ENCONTRADO,
      422: respuestaError('DATOS_INVALIDOS: `telefono` ausente, que no es +593 o parámetro extra'),
      429: respuestaError('DEMASIADAS_SOLICITUDES: más de 30 consultas en un minuto'),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/citas/{id}/reasignar',
    tags: ['administracion'],
    summary: 'Reasignar una cita a otro barbero (ADM-09, RN-PNL-B, D-64)',
    description:
      'Solo el propietario; un barbero recibe ACCESO_DENEGADO y una cita ajena, NO_ENCONTRADO. Cita PENDIENTE o CONFIRMADA que aún no empieza. En una transacción bloquea (FOR UPDATE) a los dos barberos en orden de id y valida con el nuevo: RECURSO_INACTIVO, SERVICIO_NO_OFRECIDO, FUERA_DE_HORARIO, BARBERO_NO_DISPONIBLE y HORARIO_OCUPADO (respaldo `ex_citas_barbero_sin_cruce`). Cambia solo `perfilBarberoId`: precio, duración, notas, foto, anticipo y recordatorios enviados se conservan. Audita CITA_REASIGNADA solo con ids y motivo. Tras el commit avisa CITA_CANCELADA al barbero anterior y CITA_CREADA al nuevo y al cliente con cuenta, nunca a quien actúa ni a un cliente sin cuenta.',
    security: SEGURIDAD_BEARER,
    request: {
      params: z.object({ id: z.uuid().meta({ description: 'Id de la cita' }) }),
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaReasignarCitaDoc } },
      },
    },
    responses: {
      200: {
        description: 'La cita con el barbero nuevo',
        content: { 'application/json': { schema: esquemaRespuestaCitaDoc } },
      },
      401: ERROR_SESION,
      403: respuestaError('ACCESO_DENEGADO: quien llama no es propietario'),
      404: respuestaError('NO_ENCONTRADO: cita ajena o inexistente, o barbero de otra barbería'),
      409: respuestaError(
        'TRANSICION_INVALIDA (no activa o ya iniciada), RECURSO_INACTIVO, BARBERO_NO_DISPONIBLE, HORARIO_OCUPADO',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS (cuerpo o mismo barbero), SERVICIO_NO_OFRECIDO, FUERA_DE_HORARIO',
      ),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/citas',
    tags: ['administracion'],
    summary: 'Registrar una cita desde el panel o la agenda del barbero (RES-16, D-66, D-67)',
    description:
      'Propietario, o barbero solo en su agenda. Va `clienteId` (de GET clientes) o `nombreCliente` más `telefonoCliente` (+593), nunca ambos. `claveIdempotencia` (UUID) es obligatoria: un reintento con la misma clave de la barbería responde 200 con la misma cita sin revalidar. La cita nace CONFIRMADA, sin anticipo y sin aplicar `minutosMinAnticipacion`, `diasMaxAnticipacion` ni `maxCitasActivas` (RN-PNL-C); con `clienteId` valida CRUCE_DEL_CLIENTE (RN-08). Mismo patrón transaccional que POST /citas (HORARIO_OCUPADO por la restricción de respaldo). Audita CITA_REGISTRADA_POR_PERSONAL solo con ids. Avisa CITA_CREADA al barbero asignado y al cliente con cuenta, nunca a quien la registra.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaRegistrarCitaDoc } },
      },
    },
    responses: {
      200: {
        description: 'La cita ya registrada con esa clave de idempotencia',
        content: { 'application/json': { schema: esquemaRespuestaCitaDoc } },
      },
      201: {
        description: 'Cita creada CONFIRMADA',
        content: { 'application/json': { schema: esquemaRespuestaCitaDoc } },
      },
      401: ERROR_SESION,
      404: respuestaError(
        'NO_ENCONTRADO: como en la barbería, y además servicio o barbero de otra barbería, `barberoId` ajeno para un barbero (D-41) o `clienteId` sin cita previa aquí',
      ),
      409: respuestaError(
        'HORARIO_OCUPADO, BARBERO_NO_DISPONIBLE, CRUCE_DEL_CLIENTE, RECURSO_INACTIVO',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS (cuerpo, clave que no es UUID, clienteId junto a nombre o ninguno), HORARIO_PASADO, FUERA_DE_HORARIO, SERVICIO_NO_OFRECIDO',
      ),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/personal',
    tags: ['administracion'],
    summary: 'Listar el personal de la barbería (ADM-04)',
    description:
      'Solo el propietario. Todas las membresías (INVITADO, ACTIVO e INACTIVO) por nombre del usuario, paginadas (`limite` máximo 50). `barbero` es null en INVITADO o sin PerfilBarbero; `servicios` son ids de servicio. `citasFuturas` cuenta CONFIRMADA y PENDIENTE (con anticipo vigente) con `iniciaEn` posterior a ahora.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBarberia, query: esquemaConsultaPersonal },
    responses: {
      200: {
        description: 'Personal paginado',
        content: { 'application/json': { schema: esquemaRespuestaPersonalDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
      422: respuestaError('DATOS_INVALIDOS: `pagina` o `limite` fuera de rango, o parámetro extra'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/personal/invitaciones',
    tags: ['administracion'],
    summary: 'Invitar a un barbero por correo (HU-ADM-03, CU-20, RN-ADM-D)',
    description:
      'Solo el propietario. Responde lo mismo exista o no la cuenta y sea o no miembro (RN-ADM-D). Con cuenta y sin membresía crea una INVITADO con rol BARBERO; una INACTIVO vuelve a INVITADO (D-06); ACTIVO o INVITADO, sin cambios. Sin cuenta no se crea nada ni se envía aviso (D-45). El invitado la ve en GET /invitaciones/mias. Límite por barbería por hora: INVITACIONES_LIMITE_POR_HORA, 20 por defecto (D-15). Audita PERSONAL_INVITADO cuando cambia una membresía.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaInvitacionPersonalDoc } },
      },
    },
    responses: {
      201: {
        description: 'Invitación registrada (o nada que hacer)',
        content: { 'application/json': { schema: esquemaRespuestaInvitacionEnviadaDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
      422: respuestaError('DATOS_INVALIDOS: sin correo, correo mal formado o campo extra'),
      429: respuestaError(
        'DEMASIADAS_SOLICITUDES: la barbería superó INVITACIONES_LIMITE_POR_HORA (D-15)',
      ),
    },
  });

  registro.registerPath({
    method: 'patch',
    path: '/barberias/{id}/personal/{membresiaId}',
    tags: ['administracion'],
    summary: 'Activar, desactivar o editar a una persona del personal (ADM-03, ADM-04, ADM-12)',
    description:
      'Solo el propietario. Al menos uno de `estado`, `atiende`, `serviciosIds`, `puedeEditarHorario` y `nombreVisible`. `atiende` aplica solo sobre la propia membresía PROPIETARIO (D-150): `true` crea o reactiva su PerfilBarbero (verificando cupo del plan, con `puedeEditarHorario: true`), `false` lo apaga sin borrarlo si no tiene citas futuras (`BARBERO_CON_CITAS`). `estado` ACTIVO solo desde INACTIVO con PerfilBarbero (en un propietario conserva `atiende`); INACTIVO también cancela una invitación. `serviciosIds` y `nombreVisible` aplican a barberos con PerfilBarbero y a propietarios que atienden; `puedeEditarHorario` solo a barberos. Desactivar con citas futuras: BARBERO_CON_CITAS (RN-25); último propietario ACTIVO: ULTIMO_PROPIETARIO (D-08). Si cambia `estado`, `atiende` o `serviciosIds`, recalcula `publicada` (D-07, RN-ADM-B). Audita PERSONAL_EDITADO.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosPersonal,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaEdicionPersonalDoc } },
      },
    },
    responses: {
      200: {
        description: 'El elemento de personal actualizado',
        content: { 'application/json': { schema: esquemaRespuestaElementoPersonalDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: respuestaError(
        'NO_ENCONTRADO: como en la barbería, y además membresía inexistente, de otra barbería o id que no es UUID (PO-06), o algún servicio de `serviciosIds` inexistente o de otra barbería (ADM-03)',
      ),
      409: respuestaError(
        'BARBERO_CON_CITAS: el barbero tiene citas futuras (RN-25). ULTIMO_PROPIETARIO: es el último propietario ACTIVO (D-08)',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: cuerpo vacío, campo extra o fuera de sus reglas, UUID inválido o repetido en `serviciosIds`, ACTIVO sin venir de INACTIVO con PerfilBarbero, o `serviciosIds`/`puedeEditarHorario`/`nombreVisible` para un propietario o alguien sin PerfilBarbero',
      ),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/clientes/inactivos',
    tags: ['administracion'],
    summary: 'Listar clientes que no vuelven (ADM-11, PNL-02, D-69)',
    description:
      'Solo el propietario. Devuelve paginados los clientes (con cuenta activa o sin cuenta agrupados por teléfono) de esta barbería sin cita COMPLETADA desde hace al menos max(30, round(1.5 × intervalo)) días y sin cita futura activa. `orden=recientes` (defecto) muestra primero los recién vencidos (menor exceso sobre su umbral); `orden=mas_dias` ordena por más días sin venir. Nunca mezcla datos de otras barberías ni registra teléfonos en logs o auditoría.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      query: esquemaConsultaClientesInactivos,
    },
    responses: {
      200: {
        description: 'Clientes inactivos paginados',
        content: { 'application/json': { schema: esquemaRespuestaClientesInactivosDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
      422: respuestaError('DATOS_INVALIDOS: página, límite, orden o parámetro extra inválido'),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/clientes/{clave}',
    tags: ['administracion'],
    summary: 'Ficha del cliente en la barbería (ADM-11, PNL-02, D-82)',
    description:
      'Solo el propietario. Devuelve el resumen del cliente en esta barbería (visitas completadas, cancelaciones, ausencias, gasto total y promedio de pagos APROBADO, última visita, intervalo habitual D-69, próxima cita, último servicio y marcaCliente). `clave` es `u:<uuid>` o `t:<hmac-sha256>`. Nunca expone correo; cliente sin historial en esta barbería responde 404.',
    security: SEGURIDAD_BEARER,
    request: {
      params: z.object({
        id: z.uuid().meta({ description: 'Identificador de la barbería' }),
        clave: z
          .string()
          .meta({ description: 'Clave opaca del cliente (`u:<uuid>` o `t:<hmac-sha256>`)' }),
      }),
    },
    responses: {
      200: {
        description: 'Ficha del cliente',
        content: { 'application/json': { schema: esquemaRespuestaFichaClienteDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/servicios/sugerir-descripcion',
    tags: ['administracion'],
    summary: 'Sugerir descripción de un servicio con IA (D-77, I1, S2)',
    description:
      'Solo el propietario. Genera una propuesta en texto plano (máx. 300 caracteres, sin HTML ni enlaces) usando el modelo ligero; nunca guarda cambios en el servicio. Sujeta al límite mensual por barbería.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      body: {
        content: {
          'application/json': { schema: esquemaEntradaSugerirDescripcionServicioDoc },
        },
      },
    },
    responses: {
      200: {
        description: 'Descripción sugerida para que el propietario la edite antes de guardar',
        content: {
          'application/json': { schema: esquemaRespuestaSugerenciaDescripcionDoc },
        },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
      422: respuestaError('DATOS_INVALIDOS: nombre faltante/inválido o campo extra'),
      429: respuestaError('LIMITE_IA_ALCANZADO: cupo mensual de la barbería agotado'),
      503: respuestaError('IA_NO_DISPONIBLE: fallo, salida inválida o demora > 8 s'),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias/{id}/sugerir-descripcion',
    tags: ['administracion'],
    summary: 'Sugerir descripción de la barbería con IA (D-77, I1, S2)',
    description:
      'Solo el propietario. Genera una propuesta en texto plano (máx. 500 caracteres, sin HTML ni enlaces) usando el modelo ligero; nunca guarda cambios en la barbería. Sujeta al límite mensual por barbería.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      body: {
        content: {
          'application/json': { schema: esquemaEntradaSugerirDescripcionBarberiaDoc },
        },
      },
    },
    responses: {
      200: {
        description: 'Descripción sugerida para que el propietario la edite antes de guardar',
        content: {
          'application/json': { schema: esquemaRespuestaSugerenciaDescripcionDoc },
        },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
      422: respuestaError('DATOS_INVALIDOS: campo inválido o no permitido'),
      429: respuestaError('LIMITE_IA_ALCANZADO: cupo mensual de la barbería agotado'),
      503: respuestaError('IA_NO_DISPONIBLE: fallo, salida inválida o demora > 8 s'),
    },
  });
};
