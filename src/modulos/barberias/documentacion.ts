// Rutas de barberias para OpenAPI (§10.7).
import { z } from 'zod';

import type { RegistrarDocumentacion } from '../../compartido/documentacion';
import {
  respuestaError,
  SEGURIDAD_BEARER,
  SEGURIDAD_OPCIONAL,
} from '../../compartido/documentacion';
import {
  esquemaConsultaBarberias,
  esquemaConsultaBarberosBarberia,
  esquemaConsultaProximosTurnos,
  esquemaParametrosPerfilBarbero,
  esquemaRegistroBarberia,
  esquemaRespuestaBarberiaRegistrada,
  esquemaRespuestaBarberosBarberiaDoc,
  esquemaRespuestaProximosTurnosDoc,
  esquemaRespuestaDetalleBarberiaDoc,
  esquemaRespuestaListadoBarberiasDoc,
  esquemaRespuestaPerfilBarberoReservaDoc,
  esquemaConsultaServiciosDoc,
  esquemaRespuestaServiciosBarberiaDoc,
  esquemaRespuestaServiciosGestionDoc,
} from './esquemas';

const parametrosBarberia = z.object({
  id: z.string().meta({ description: 'Id de la barbería (UUID); otro texto responde 404' }),
});

const VISIBILIDAD =
  'Para cualquier usuario autenticado. Visible si está activa y publicada (D-07); un miembro ACTIVO de esa barbería también la ve inactiva o sin publicar (D-32). Si no, NO_ENCONTRADO.';

export const registrarBarberias: RegistrarDocumentacion = (registro) => {
  // Dentro de la funcion: compartido/documentacion importa este modulo (ciclo de importacion).
  const ERROR_SESION = respuestaError(
    'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)',
  );
  // D-115: lectura publica; sin cabecera Authorization se atiende como invitado.
  const ERROR_SESION_OPCIONAL = respuestaError(
    'TOKEN_VENCIDO, AUTENTICACION_REQUERIDA o TERMINOS_PENDIENTES: solo si se envía `Authorization` y el token está vencido, es inválido, la cuenta está inactiva o faltan los términos; un token malo nunca se trata como invitado (D-115)',
  );
  const ERROR_CONSULTA = respuestaError(
    'DATOS_INVALIDOS: la ruta no recibe parámetros de consulta',
  );
  const ERROR_NO_ENCONTRADA = respuestaError(
    'NO_ENCONTRADO: id inexistente o que no es UUID, o barbería inactiva o no publicada para quien no es su miembro ACTIVO (D-07, D-32)',
  );

  registro.registerPath({
    method: 'get',
    path: '/barberias',
    tags: ['barberias'],
    summary: 'Listar y buscar barberías publicadas (BUS-01 a BUS-04, BUS-09)',
    description:
      'Solo barberías activas y publicadas (D-07), con o sin sesión (D-115: sin cabecera `Authorization` se atiende como invitado, con `esFavorita` siempre `false`, y `favoritas=true` exige sesión). `q` busca palabra por palabra: cada una debe aparecer en el nombre, la dirección o el nombre de un servicio activo (D-140; solo cuentan las 6 primeras). `servicio` (nombre de un servicio activo) filtra por el texto completo. Ambos buscan sin tildes ni mayúsculas, en cualquier parte del texto y con `%` y `_` literales. `abierta=true` deja solo las abiertas ahora según el horario general y los bloqueos de la barbería en su zona horaria (D-31). `favoritas=true` deja las marcadas por el usuario (aún publicadas y activas). `libreHoy=true` y `libreManana=true` (no juntos) dejan las que tienen un horario libre hoy o mañana: prefiltro SQL y disponibilidad de solo las 100 primeras candidatas en el orden pedido (`total` cuenta las que pasaron). `radioKm` (exige `lat` y `lng`) deja las de esa distancia o menos; `calificacionMinima`, las de ese promedio (redondeado a un decimal) con 3 reseñas o más. `orden`: `nombre` (defecto), `recomendado` (hasta 25 km, abiertas primero y por distancia; más lejos, por distancia; sin coordenadas al final), `cercania` (exige `lat` y `lng`; sin coordenadas al final) o `valoracion` (las de menos de 3 reseñas al final, por nombre). `lat` y `lng` van juntos, en rango, y solo se usan durante la consulta (RN-BUS-A): devuelven `distanciaKm` (1 decimal). Cada fila trae `esFavorita`, `distanciaKm`, `proximoHorarioHoy` (ISO UTC del primer hueco de hoy en la zona de la barbería, solo página devuelta), `proximoHorarioManana` (el de mañana, solo con `libreManana=true`), `abreEn` (D-118: ISO UTC de la próxima apertura de una barbería cerrada y visible, calculada por lote solo para la página devuelta con el horario general y los bloqueos de toda la barbería; `null` si está abierta, pausada o no abre en 7 días) y `precioDesde`. Orden por defecto: abiertas primero, luego cerradas y al final pausadas, cada grupo por nombre y luego id; `pagina` y `limite` por defecto 1 y 10, máximo 50. Sin coincidencias: `datos` vacío y `total` 0.',
    security: SEGURIDAD_OPCIONAL,
    request: { query: esquemaConsultaBarberias },
    responses: {
      200: {
        description: 'Página de barberías',
        content: { 'application/json': { schema: esquemaRespuestaListadoBarberiasDoc } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA con `favoritas=true` sin sesión; TOKEN_VENCIDO o AUTENTICACION_REQUERIDA si se envía `Authorization` con un token vencido, inválido o de cuenta inactiva (nunca se trata como invitado, D-115)',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: parámetro desconocido, `limite` fuera de 1 a 50, `pagina` menor de 1, `q` o `servicio` vacíos o de más de 80, `orden` desconocido, `lat` sin `lng` o fuera de rango, `orden=cercania` sin `lat` y `lng`, o una bandera distinta de true y false',
      ),
    },
  });

  registro.registerPath({
    method: 'post',
    path: '/barberias',
    tags: ['barberias'],
    summary: 'Registrar una barbería y quedar como propietario (AUT-10)',
    description:
      'Crea la barbería sin publicar (D-07) y la membresía PROPIETARIO ACTIVO del usuario en una transacción (D-13). Acepta opcionalmente tambienAtiende (D-150), latitud y longitud juntas, y telefonoPropietario (se guarda solo si el usuario no tenía teléfono, D-151). Reglas y zona horaria quedan por defecto. Vuelve a pedir GET /usuarios/yo para ver la membresía nueva.',
    security: SEGURIDAD_BEARER,
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: esquemaRegistroBarberia.meta({ id: 'EntradaRegistroBarberia' }),
          },
        },
      },
    },
    responses: {
      201: {
        description: 'Barbería registrada',
        content: { 'application/json': { schema: esquemaRespuestaBarberiaRegistrada } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)',
      ),
      422: respuestaError('DATOS_INVALIDOS: los detalles dicen qué campo falla'),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}',
    tags: ['barberias'],
    summary: 'Detalle de una barbería con horario y cierres (BUS-05, BUS-08)',
    description: `${VISIBILIDAD} \`horarios\`: horario general por día (0 = domingo), horas locales HH:mm; los días sin fila no atienden. \`cierres\`: bloqueos de toda la barbería que no terminaron y empiezan dentro de \`diasMaxAnticipacion\` (días locales, inclusive), por \`iniciaEn\`, sin motivo. \`abierta\` como en el listado (D-31); \`cierraA\` es la hora local HH:mm en que termina el tramo actual (inicio de la pausa o cierre), null si está cerrada; \`precioDesde\` el servicio activo más económico; \`latitud\` y \`longitud\` (número o null, D-58); \`esFavorita\` del usuario autenticado. \`zonaHoraria\` (IANA) es la zona de la barbería, en la que la app muestra las horas de la disponibilidad (T3.2). Solo los miembros ACTIVO reciben además \`publicada\` y \`activo\`. No incluye servicios ni barberos.`,
    security: SEGURIDAD_OPCIONAL,
    request: { params: parametrosBarberia },
    responses: {
      200: {
        description: 'Detalle de la barbería',
        content: { 'application/json': { schema: esquemaRespuestaDetalleBarberiaDoc } },
      },
      401: ERROR_SESION_OPCIONAL,
      404: ERROR_NO_ENCONTRADA,
      422: ERROR_CONSULTA,
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/servicios',
    tags: ['barberias'],
    summary: 'Servicios de una barbería (BUS-06, HU-BUS-02; Gestión: Hueco 3)',
    description: `${VISIBILIDAD} Solo servicios activos (RN-21), por nombre y sin paginar; \`precio\` como texto con 2 decimales y \`descripcion\` null si no hay. Incluye \`urlMiniatura\` para la foto pública coincidente más reciente (D-74, D-99). Con \`incluirInactivos=true\` (Hueco 3, ADM-02) es la lista de Gestión: solo el propietario con membresía ACTIVO en una barbería activa (barbero: 403 ACCESO_DENEGADO; sin membresía ACTIVO: 404), activos e inactivos por nombre, cada uno con \`etiquetasEstilo\` (códigos de ESTILOS_CORTE, D-49) y \`activo\`.`,
    security: SEGURIDAD_OPCIONAL,
    request: { params: parametrosBarberia, query: esquemaConsultaServiciosDoc },
    responses: {
      200: {
        description:
          'Servicios activos; con incluirInactivos=true, todos con etiquetasEstilo y activo',
        content: {
          'application/json': {
            schema: z.union([
              esquemaRespuestaServiciosBarberiaDoc,
              esquemaRespuestaServiciosGestionDoc,
            ]),
          },
        },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA con `incluirInactivos` sin sesión (es de Gestión); TOKEN_VENCIDO o AUTENTICACION_REQUERIDA solo si se envía `Authorization` con un token malo (D-115)',
      ),
      403: respuestaError('ACCESO_DENEGADO: con incluirInactivos, un barbero de la barbería'),
      404: ERROR_NO_ENCONTRADA,
      422: respuestaError(
        'DATOS_INVALIDOS: sin incluirInactivos la ruta no recibe parámetros; con él, solo acepta incluirInactivos=true',
      ),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/barberos',
    tags: ['barberias'],
    summary: 'Barberos de una barbería con sus servicios y muestras de portafolio (BUS-07, D-74)',
    description: `${VISIBILIDAD} \`id\` es el PerfilBarbero. Solo membresía ACTIVO con al menos un servicio activo; \`servicios\` trae solo ids de servicios activos, por nombre del servicio. \`calificacionPromedio\` y \`totalResenas\` reflejan las reseñas visibles (\`oculta = false\`). \`estilosFrecuentes\` trae hasta 2 códigos de estilo, los más repetidos en su portafolio público (vacío con menos de 3 trabajos, D-123). El portafolio incluye \`totalTrabajos\` y hasta 3 \`miniaturasPortafolio\` por fecha e id descendentes. Con \`?servicioId=\` van primero las fotos cuyo estilo coincide con las etiquetas de ese servicio y se completa con trabajos recientes del mismo barbero. Con \`?estilo=\` prevalece el filtro exacto, sin completar con otros estilos, incluye \`cantidadTrabajosEstilo\` y ordena por ese conteo descendente, conservando \`nombreVisible\` en empates. Sin \`?estilo=\`, los barberos van por \`nombreVisible\`. Sin paginar, sin correo ni teléfono.`,
    security: SEGURIDAD_OPCIONAL,
    request: { params: parametrosBarberia, query: esquemaConsultaBarberosBarberia },
    responses: {
      200: {
        description: 'Barberos con sus servicios y muestras de portafolio',
        content: { 'application/json': { schema: esquemaRespuestaBarberosBarberiaDoc } },
      },
      401: ERROR_SESION_OPCIONAL,
      404: respuestaError(
        'NO_ENCONTRADO: barbería no visible o servicio inexistente o de otra barbería',
      ),
      422: ERROR_CONSULTA,
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/barberos/proximos-turnos',
    tags: ['barberias'],
    summary: 'Primer turno libre de cada barbero de la barbería (BUS-07, D-123)',
    description: `${VISIBILIDAD} Un elemento por cada barbero del listado público de \`/barberos\`, en su mismo orden, con solo \`barberoId\` y \`proximoTurno\` (ISO 8601 UTC o null). Mira hoy y los 6 días siguientes en la zona horaria de la barbería, sin pasar de \`diasMaxAnticipacion\`, con el mismo cálculo de \`/disponibilidad\` (horarios, descansos, bloqueos, citas activas y anticipación mínima). Con \`?servicioId=\` usa la duración de ese servicio y los barberos que no lo ofrecen quedan en null; sin él, la de su servicio activo más corto. Barbería pausada o sin publicar: todos null. No considera las citas del propio cliente (D-112).`,
    security: SEGURIDAD_OPCIONAL,
    request: { params: parametrosBarberia, query: esquemaConsultaProximosTurnos },
    responses: {
      200: {
        description: 'Próximo turno por barbero',
        content: { 'application/json': { schema: esquemaRespuestaProximosTurnosDoc } },
      },
      401: ERROR_SESION_OPCIONAL,
      404: respuestaError(
        'NO_ENCONTRADO: barbería no visible o servicio inexistente, inactivo o de otra barbería',
      ),
      422: ERROR_CONSULTA,
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/barberos/{perfilId}',
    tags: ['barberias'],
    summary: 'Perfil de un barbero para reservar (D-109)',
    description:
      'Requiere una barbería activa y no pausada. Si no está publicada, solo pueden consultar el perfil su propietario activo y el propio barbero activo, con aceptaReservas=false. El objeto barberia contiene solo id y nombre. Los servicios activos asignados se devuelven por nombre y pueden estar vacíos. El catálogo de barberos mantiene su propio filtro.',
    security: SEGURIDAD_OPCIONAL,
    request: { params: esquemaParametrosPerfilBarbero },
    responses: {
      200: {
        description: 'Datos públicos del perfil y sus servicios activos',
        content: { 'application/json': { schema: esquemaRespuestaPerfilBarberoReservaDoc } },
      },
      401: ERROR_SESION_OPCIONAL,
      404: respuestaError('NO_ENCONTRADO: perfil inexistente, ajeno, inactivo o no visible'),
      422: respuestaError('DATOS_INVALIDOS: ambos parámetros de ruta deben ser UUID, sin consulta'),
    },
  });

  for (const metodo of ['put', 'delete'] as const) {
    registro.registerPath({
      method: metodo,
      path: '/barberias/{id}/favorito',
      tags: ['barberias'],
      summary:
        metodo === 'put'
          ? 'Marcar una barbería como favorita (BUS-09, D-58)'
          : 'Quitar una barbería de favoritas (BUS-09, D-58)',
      description:
        metodo === 'put'
          ? 'Idempotente (upsert). Solo barberías activas y publicadas: una no visible es NO_ENCONTRADO, también para su propietario.'
          : 'Idempotente: borra solo la fila del usuario autenticado y responde 204 aunque no existiera.',
      security: SEGURIDAD_BEARER,
      request: { params: parametrosBarberia },
      responses: {
        204: { description: 'Hecho, sin cuerpo' },
        401: ERROR_SESION,
        ...(metodo === 'put' && { 404: ERROR_NO_ENCONTRADA }),
        422: respuestaError('DATOS_INVALIDOS: el id no es un UUID o la ruta recibió parámetros'),
      },
    });
  }
};
