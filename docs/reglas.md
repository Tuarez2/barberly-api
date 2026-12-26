# Reglas de negocio

Fuente: DERCAS §4. El backend las aplica siempre. "propuesta" = valor configurable. Error "—" = el DERCAS no asocia un código.

## Reserva (§4.1)

| Código | Regla | Error |
| --- | --- | --- |
| RN-01 | Una cita tiene exactamente un cliente, una barbería, un barbero, un servicio, una fecha y una hora de inicio. | — |
| RN-02 | La hora de fin es inicio + duración del servicio al reservar, y se guarda en la cita. | — |
| RN-03 | El precio del servicio se copia a la cita al reservar (precio congelado). | — |
| RN-04 | Barbero sin citas activas solapadas: hay solape si inicio_A < fin_B e inicio_B < fin_A; terminar y empezar a las 10:00 no solapa. | HORARIO_OCUPADO |
| RN-05 | La cita cae completamente dentro del horario de atención de la barbería y del horario laboral del barbero ese día. | FUERA_DE_HORARIO |
| RN-06 | No se reserva en el pasado; se exige anticipación mínima (propuesta: 30 minutos), configurable por barbería. | HORARIO_PASADO, ANTICIPACION_INSUFICIENTE |
| RN-07 | La anticipación máxima de reserva está limitada (propuesta: 30 días). | FECHA_DEMASIADO_LEJANA |
| RN-08 | Un cliente no tiene dos citas activas solapadas, aunque sean en barberías distintas. | CRUCE_DEL_CLIENTE |
| RN-09 | Un cliente tiene como máximo `Barberia.maxCitasActivas` citas futuras activas por barbería (1 a 10, por defecto 3) (D-09). | LIMITE_DE_CITAS |
| RN-10 | Los horarios se ofrecen en bloques de 15 minutos y la duración de un servicio es múltiplo de 15. Un inicio fuera del bloque se rechaza. | DATOS_INVALIDOS |
| RN-11 | Si dos clientes reservan el mismo horario a la vez, solo uno tiene éxito; el otro recibe error. | HORARIO_OCUPADO |

## Confirmación y cancelación (§4.2)

| Código | Regla | Error |
| --- | --- | --- |
| RN-12 | Reserva válida se confirma automáticamente; si la barbería exige anticipo, nace pendiente y se confirma al aprobarse el pago (RN-34). | — |
| RN-13 | El cliente cancela hasta un límite antes del inicio (propuesta: 2 horas, `minutosMinCancelacion` = 120), configurable; pasado el límite debe contactar a la barbería. | CANCELACION_TARDIA |
| RN-14 | El barbero y el propietario cancelan en cualquier momento antes del inicio, indicando un motivo; con la cita ya iniciada: TRANSICION_INVALIDA (D-41). | TRANSICION_INVALIDA |
| RN-15 | Una cita cancelada libera el horario de inmediato. | — |
| RN-16 | Una cita cancelada, completada o ausente no cambia más de estado. | TRANSICION_INVALIDA |
| RN-17 | Toda cancelación guarda quién, cuándo y el motivo (opcional para el cliente, obligatorio para el personal). | DATOS_INVALIDOS |

## Estados operativos (§4.3)

| Código | Regla | Error |
| --- | --- | --- |
| RN-18 | Solo el barbero asignado o el propietario marcan una cita como completada o ausencia; el cliente: ACCESO_DENEGADO; un barbero no asignado de la misma barbería: NO_ENCONTRADO (D-41). | ACCESO_DENEGADO, NO_ENCONTRADO |
| RN-19 | Completada o ausencia solo desde la hora de inicio en adelante; antes: TRANSICION_INVALIDA (D-41). | TRANSICION_INVALIDA |
| RN-20 | Cita confirmada sin marcar 24 horas después de su fin se muestra al barbero como pendiente de cierre; no cambia sola de estado. | — |

## Servicios, horarios y personal (§4.4)

| Código | Regla | Error |
| --- | --- | --- |
| RN-21 | Un servicio con citas futuras no se elimina: se desactiva; las citas conservan precio y duración. | — |
| RN-22 | El precio es positivo con dos decimales; la duración es múltiplo de 15 entre 15 y 240 minutos. | DATOS_INVALIDOS |
| RN-23 | Un barbero solo ofrece los servicios que el propietario le asignó. | SERVICIO_NO_OFRECIDO |
| RN-24 | Cambiar el horario de atención no cancela citas; si una queda fuera, el sistema avisa al propietario con la lista. | — |
| RN-25 | No se quita a un barbero (ni un propietario deja de atender con `atiende: false`, D-150) con citas futuras sin reasignarlas o cancelarlas antes. | BARBERO_CON_CITAS |
| RN-26 | Un día libre o bloqueo impide nuevas reservas pero no elimina las existentes. BARBERO_NO_DISPONIBLE cubre también el cierre de toda la barbería. | BARBERO_NO_DISPONIBLE |

## Asesor de estilo (§4.5)

| Código | Regla | Error |
| --- | --- | --- |
| RN-27 | Las fotos del rostro (frente, perfil y nuca, D-76) se procesan en memoria y se descartan; solo se guarda la recomendación. | — |
| RN-28 | Antes de la primera consulta hay consentimiento explícito; se guarda su fecha (`consentimientoIaEn`) y puede retirarse. Solo vale si es posterior a `IA_CONSENTIMIENTO_VIGENTE_DESDE` (por defecto `2026-12-17T00:00:00-05:00`): quien aceptó antes vuelve a aceptar el texto que dice que también se genera una imagen simulada (D-102). | CONSENTIMIENTO_IA_REQUERIDO |
| RN-29 | El análisis no tiene límite visible para el cliente: solo un tope antiabuso de 5 por día y por usuario (`IA_LIMITE_ANALISIS_DIARIO`), día calendario de America/Guayaquil que suma todas las barberías; una consulta con 1 a 3 fotos descuenta 1 y `renuevaEn` es la próxima medianoche local. "Pruébatelo", manual o automático, tiene su propio límite de 6 al mes (`IA_LIMITE_PRUEBATELO_MENSUAL`, mes calendario de America/Guayaquil) (D-34, D-36, D-76, D-102). | LIMITE_IA_ALCANZADO |
| RN-30 | Sin barbería recomienda hasta 3 estilos de la lista fija `ESTILOS_CORTE` (D-48, D-49); desde una barbería, solo servicios activos de esa barbería (máximo 3). Si ninguno encaja, lo indica y sugiere consultar al barbero. | — |
| RN-31 | Una cita admite como máximo una foto de referencia; una segunda reemplaza a la anterior, que se elimina, y la foto se elimina al llegar a un estado final. Si la cita nunca se cierra (sigue PENDIENTE o CONFIRMADA, RN-20), `limpiarArchivos` borra la foto 7 días después de `terminaEn` sin cambiar el estado (D-60). | — |

## Pagos y estadísticas (§4.6)

| Código | Regla | Error |
| --- | --- | --- |
| RN-32 | Solo una cita completada tiene pago registrado, a lo sumo uno (`FINAL`); monto sugerido = precio congelado − anticipo; si se cambia, exige motivo (`motivoAjuste`). | TRANSICION_INVALIDA, PAGO_YA_REGISTRADO, DATOS_INVALIDOS |
| RN-33 | Métodos registrables: efectivo, transferencia y DeUna; el anticipo en línea se cobra con tarjeta en la pasarela. | DATOS_INVALIDOS |
| RN-34 | Con anticipo nace pendiente y ocupa el horario; solo el pago aprobado confirma; sin pago en el plazo de la barbería (`minutosPagoAnticipo`: 15, 30 o 60 min, por defecto 15; `anticipoVenceEn` = el menor entre creación + plazo e inicio, vence en la igualdad, D-89) se cancela sola y libera el horario. | ANTICIPO_VENCIDO |
| RN-35 | Anticipo: se devuelve si el cliente cancela en plazo (RN-13) o cancela la barbería; si cancela tarde o no llega, lo conserva la barbería. Reasignar la cita a otro barbero no lo devuelve ni lo cambia (D-64). | — |
| RN-36 | El anticipo pagado se descuenta del pago final. | — |
| RN-37 | Los ingresos de las estadísticas se calculan con pagos registrados y anticipos conservados, no con el precio de las citas. | — |
| RN-38 | Las estadísticas solo incluyen datos de la barbería del propietario y se calculan en su zona horaria. | NO_ENCONTRADO |

## Precisiones (§4.7)

| Código | Regla | Error |
| --- | --- | --- |
| RN-13 | Exactamente en el límite se permite: inicio − ahora ≥ tiempo mínimo de cancelación; con menos tiempo, error. | CANCELACION_TARDIA |
| RN-04 | Cita que termina justo cuando empieza otra no se solapa: intervalo semiabierto [inicio, fin). | — |
| RN-34 | La pendiente vencida la libera un proceso programado; disponibilidad también ignora pendientes con anticipoVenceEn vencido, sin esperarlo. | — |

## Transiciones de estado (§4.8)

Estados: PENDIENTE, CONFIRMADA, COMPLETADA, CANCELADA, AUSENTE. Los tres últimos son finales (RN-16).

| Desde | Hacia | Quién | Condición | Regla |
| --- | --- | --- | --- | --- |
| (creación) | CONFIRMADA | Sistema | Reserva válida sin anticipo | RN-12 |
| (creación) | PENDIENTE | Sistema | Reserva válida con anticipo activo | RN-12, RN-34 |
| PENDIENTE | CONFIRMADA | Sistema | Webhook con pago aprobado | RN-34 |
| PENDIENTE | CANCELADA | Sistema | Se rechaza el pago o vence el plazo | RN-34 |
| PENDIENTE o CONFIRMADA | CANCELADA | Cliente | Dentro del plazo de cancelación | RN-13 |
| PENDIENTE o CONFIRMADA | CANCELADA | Barbero o propietario | Antes del inicio, con motivo | RN-14, RN-17 |
| CONFIRMADA | COMPLETADA | Barbero asignado o propietario | Desde la hora de inicio | RN-18, RN-19 |
| CONFIRMADA | AUSENTE | Barbero asignado o propietario | Desde la hora de inicio | RN-18, RN-19 |
| COMPLETADA, CANCELADA o AUSENTE | cualquiera | Nadie | Estado final: TRANSICION_INVALIDA | RN-16 |

## Notificaciones (D-21, D-30, D-54, D-55, D-84)

Sin RN en el DERCAS (§15.1); reglas añadidas por D-30, D-54, D-55 y D-84.

| Código | Regla | Error |
| --- | --- | --- |
| RN-NOT-A | Los avisos de cita se envían tras confirmar la transacción y su fallo no afecta la cita. | — |
| RN-NOT-B | Quien cancela una cita o reporta una reseña no recibe su propio aviso. Quien cambia o cancela su propia cita tampoco, pero se borran sus avisos anteriores de esa cita para que no quede una fecha falsa en su bandeja (D-126). | — |
| RN-NOT-C | Todo aviso generado para un usuario (con su categoría activa, RN-NOT-D) se guarda en `Notificacion` aunque no tenga dispositivos push activos, y se purga automáticamente pasados 60 días (D-54). En la bandeja de la app (`barberiaId` nulo) queda solo el último aviso de cada cita por usuario, y una cita PENDIENTE por anticipo no avisa a nadie hasta que el pago la confirma (D-126). | — |
| RN-NOT-D | Los avisos `CITA_CREADA`, `CITA_CANCELADA`, `CITA_SERVICIO_CAMBIADO` y todos los avisos operativos del propietario en el panel (`BLOQUEO_*`, `NUEVA_RESENA`, `RESENA_REPORTADA`, `CITAS_SIN_CERRAR`, `BARBERIA_PAUSADA`) siempre llegan y no pueden desactivarse; `recordatorios`, `listaEspera`, `resenas` y `volver` respetan las preferencias del usuario: si una está apagada, no hay push ni registro en la bandeja (NOT-07, D-55, D-68, D-83, D-84). | — |
| RN-NOT-E | Frontera app/panel y aislamiento por barbería (D-10, AUT-09, D-84): las notificaciones del propietario guardan `barberiaId` y solo son visibles y marcables mediante `/barberias/:id/notificaciones` (rol `PROPIETARIO` de esa barbería; otra barbería → `NO_ENCONTRADO` 404). La bandeja de la app (`GET`/`PATCH /notificaciones` y `notificacionesNoLeidas` de `/usuarios/yo`) opera exclusivamente sobre filas con `barberiaId` nulo. | NO_ENCONTRADO, ACCESO_DENEGADO |

## Asesor de estilo (D-23, T5.1)

Reglas añadidas al especificar el asesor (docs/especificaciones/asesor.md).

| Código | Regla | Error |
| --- | --- | --- |
| RN-IA-A | Solo cuenta para el tope diario (RN-29) una consulta que termina y se guarda, también sin coincidencias; IMAGEN_NO_VALIDA e IA_NO_DISPONIBLE no la descuentan. Una simulación solo descuenta si la imagen se generó. | — |
| RN-IA-B | Ni la foto ni la imagen de "Pruébatelo" se escriben en disco, almacén, base de datos, logs ni auditoría (RN-27); se descartan al terminar, también ante error. El único log de costos permitido (`ia_uso`, D-102) lleva operación, modelo y conteos de tokens, sin foto, sin texto de la respuesta y sin datos personales. | — |
| RN-IA-C | Un usuario tiene una sola consulta al asesor en curso; otra simultánea se rechaza. | DEMASIADAS_SOLICITUDES |

## Agenda y foto de referencia (D-38)

Reglas añadidas al especificar la agenda (docs/especificaciones/agenda.md).

| Código | Regla | Error |
| --- | --- | --- |
| RN-AGE-A | Al llegar una cita a un estado final (cancelar, completar, ausencia o anticipo vencido), `archivoFotoReferencia` pasa a nulo en la misma transacción y el archivo se elimina tras el commit (RN-31). | — |
| RN-AGE-B | Un bloqueo no se crea sobre citas activas del rango; el barbero las cancela con motivo antes (AGE-08, HU-AGE-03). | HORARIO_OCUPADO (D-42) |
| RN-AGE-C | Al crear un bloqueo, se rechaza si la unión de bloqueos existentes (`APROBADO` y `PENDIENTE`) ya cubre por completo su rango; el solape parcial se permite. Un bloqueo personal considera los suyos y los de toda la barbería; un cierre de toda la barbería, solo otros cierres de toda la barbería (AGE-08, D-113). | BLOQUEO_REPETIDO (409) |

## Administración (D-07, D-40)

Reglas añadidas al especificar la administración (docs/especificaciones/administracion.md).

| Código | Regla | Error |
| --- | --- | --- |
| RN-ADM-A | El horario de un barbero queda dentro del horario de la barbería ese día (RN-05, ADM-06). | FUERA_DE_HORARIO |
| RN-ADM-B | Las mutaciones que afectan la publicación recalculan `publicada` con bloqueo de la barbería (D-07, D-152). Para publicar se requieren datos, pin y horario propio del mismo barbero que ofrece un servicio activo, además de la regla histórica. Una publicada con pin lo puede mover. | UBICACION_REQUERIDA |
| RN-ADM-C | Un servicio nunca se elimina, solo se desactiva; precio y duración nuevos no cambian las citas existentes (RN-21, RN-02, RN-03). | — |
| RN-ADM-D | Invitar responde igual exista o no la cuenta y no crea membresía si no existe (CU-20 A1); la invitación liga al `usuarioId`, no al correo (D-40); se limita a 20 invitaciones por hora por barbería (D-15) para frenar la enumeración de correos. | DEMASIADAS_SOLICITUDES |

## Panel del propietario 2.0 (E4C; D-65 a D-67)

Reglas añadidas al especificar el panel 2.0 (`docs/especificaciones/panel-2.md`).

| Código | Regla | Error |
| --- | --- | --- |
| RN-PNL-A | `anticipoActivo` no puede pasar a verdadero sin cuenta conectada de la pasarela activa (D-87). | ANTICIPO_NO_DISPONIBLE |
| RN-PNL-B | Reasignar (solo P) cambia únicamente el barbero de una cita PENDIENTE o CONFIRMADA futura; conserva hora, servicio, precio, notas, foto y anticipo, y valida al barbero nuevo como una reserva (RN-04, RN-05, RN-11, RN-26) con el mismo bloqueo de concurrencia (ADM-09, D-64). | TRANSICION_INVALIDA, SERVICIO_NO_OFRECIDO, FUERA_DE_HORARIO, BARBERO_NO_DISPONIBLE, HORARIO_OCUPADO |
| RN-PNL-C | La cita que registra el personal nace CONFIRMADA, nunca exige anticipo y no aplica `minutosMinAnticipacion`, `diasMaxAnticipacion` ni `maxCitasActivas`; sí aplica RN-04, RN-05, RN-06 (no en el pasado), RN-10, RN-11 y RN-26. El cliente se identifica por `clienteId` (solo si ya tiene citas en esa barbería) o por nombre y teléfono; sin cuenta no recibe avisos ni pide reseña, pero cuenta en estadísticas (RES-16, D-66, D-67). | HORARIO_PASADO y los de RN-PNL-B |

## Pagos (D-24)

Reglas añadidas al especificar los pagos (docs/especificaciones/pagos.md).

| Código | Regla | Error |
| --- | --- | --- |
| RN-PAG-A | El dinero es `Decimal` en la base y texto decimal con dos decimales en JSON, mayor que 0; nunca `float` ni `Number`. | DATOS_INVALIDOS |
| RN-PAG-B | Completar una cita crea su Pago FINAL en la misma transacción; si algo falla, la cita sigue CONFIRMADA. | TRANSICION_INVALIDA, PAGO_YA_REGISTRADO |
| RN-PAG-C | Corregir un pago exige motivo, solo lo hace el propietario y siempre se audita con antes y después (PAG-03). | DATOS_INVALIDOS |
| RN-PAG-D | Monto del anticipo: `FIJO` = `montoAnticipo` limitado a la mitad del precio, `PORCENTAJE` (10 a 50 %) = `precioReserva` × `porcentajeAnticipo` / 100 redondeado a centavos (mitad hacia arriba), mínimo 1.00 y nunca mayor que `precioReserva`. Se calcula al reservar y no cambia si luego se edita la configuración (D-88). | — |
| RN-PAG-E | Con `anticipoActivo`, se exige salvo en servicios con `sinAnticipo` (D-62) y, con `alcanceAnticipo` `CON_AUSENCIAS`, solo al cliente con al menos una cita AUSENTE en esa barbería en los últimos 180 días (D-65). Las citas que registra el personal nunca lo exigen (D-67). | — |
| RN-PAG-F | `anticipoActivo` no puede activarse sin cuenta de la barbería en la pasarela activa (D-87, RN-PNL-A). | ANTICIPO_NO_DISPONIBLE |

## Cuenta y privacidad (E4B.C, E4B.E; D-53, D-56)

Reglas añadidas al especificar términos LOPDP y eliminación de cuenta (`docs/especificaciones/autenticacion.md`, `docs/especificaciones/legal-lopdp.md`).

| Código | Regla | Error |
| --- | --- | --- |
| RN-CTA-A | Todo usuario debe aceptar la versión vigente de Términos y Política de privacidad (`terminosAceptadosEn`, `versionTerminos`) en el registro, en Completa tu perfil y cuando la versión cambie; `autenticar` rechaza el resto de rutas con `TERMINOS_PENDIENTES` hasta aceptar (D-53). | DATOS_INVALIDOS, TERMINOS_PENDIENTES |
| RN-CTA-B | No se puede eliminar una cuenta si es propietario activo de una barbería activa o barbero con citas futuras asignadas (D-56). | PROPIETARIO_CON_BARBERIA_ACTIVA, CUENTA_BARBERO_CON_CITAS |
| RN-CTA-C | Eliminar una cuenta exige reautenticación reciente con Firebase, cancela sus citas futuras como cliente (avisando al barbero), borra datos auxiliares (lista de espera, dispositivos, notificaciones, favoritas, preferencias y foto), desactiva membresías, anonimiza `Usuario`, conserva citas, pagos, reseñas y auditoría, y la app ejecuta `user.delete()` en Firebase tras el `204` (D-56). | REAUTENTICACION_REQUERIDA |
| RN-CTA-D | El teléfono no se pide al crear la cuenta: se exige al confirmar la primera cita (`POST /citas` responde `TELEFONO_REQUERIDO` 409 si falta; las citas del personal, reprogramar, cancelar y cambiar el servicio no lo exigen) y a quien tiene una membresía de barbero o propietario. «Completa tu perfil» pide solo el nombre a un cliente sin membresías (D-116) y en el panel no pide teléfono a quien aún no es propietario (D-151: solo nombre válido y/o términos; el propietario sin teléfono sigue igual, y `POST /barberias` acepta `telefonoPropietario` opcional que solo se guarda si `Usuario.telefono` es nulo). | `TELEFONO_REQUERIDO` |
| RN-CTA-E | Sesiones seguras (D-149): el token de renovación del panel web viaja solo en cookie `HttpOnly` (`SameSite=Strict`, `Path=/api/v1/autenticacion/panel`, `Secure` y `__Secure-barlis_panel` en producción), exige `Origin` de `ORIGENES_CORS` y vence a las 12 h sin renovar o a los 7 días de iniciada; los tres middlewares de autenticación rechazan de inmediato un JWT cuyo `sid` fue revocado; reutilizar un token rotado hace > 30 s revoca toda la sesión; al cambiar o restablecer contraseña se revocan las demás o todas las sesiones y se borran los dispositivos push del usuario. | `AUTENTICACION_REQUERIDA`, `TOKEN_VENCIDO`, `REAUTENTICACION_REQUERIDA`, `ACCESO_DENEGADO` |

## Reseñas (E4B.F; D-57)

Reglas añadidas al especificar reseñas (`docs/especificaciones/resenas.md`).

| Código | Regla | Error |
| --- | --- | --- |
| RN-RES-A | Solo el cliente dueño de una cita `COMPLETADA` puede crear una única reseña (1 a 5 estrellas, comentario opcional de hasta 500 caracteres sin enlaces) dentro de los 30 días siguientes a `completadaEn` (D-57). | ACCESO_DENEGADO, TRANSICION_INVALIDA, RESENA_YA_EXISTE, PLAZO_RESENA_VENCIDO, DATOS_INVALIDOS |
| RN-RES-B | El autor puede editar su reseña durante 7 días desde su creación y borrarla en cualquier momento (pudiendo volver a reseñar dentro de los 30 días desde `completadaEn`); crear, editar o borrar recalcula promedio y conteo en `Barberia` dentro de la misma transacción (D-57). | PLAZO_EDICION_RESENA_VENCIDO |
| RN-RES-C | La reseña pública solo muestra el nombre de pila y la inicial del apellido del autor (o `"Cliente de Barlis"` si la cuenta fue eliminada); reportar una reseña guarda el reporte sin ocultarla automáticamente hasta revisión manual (D-57). | RESENA_YA_REPORTADA |

## Búsqueda y ubicación (E4B.G; D-58)

Reglas añadidas al especificar Explorar 2.0 (`docs/especificaciones/busqueda.md`).

| Código | Regla | Error |
| --- | --- | --- |
| RN-BUS-A | Las coordenadas del cliente (`lat`, `lng`) se usan solo durante la consulta (parámetros de SQL) para ordenar, filtrar por radio y calcular distancia; nunca se almacenan en base de datos, caché, registro ni auditoría (LOPDP, D-58). Van siempre juntas y en rango. El permiso de ubicación de la app solo se pide al tocar «Cerca», una distancia o «Más cercanas»; si ya está concedido, Explorar usa la posición en segundo plano (3 decimales, solo en memoria) para ordenar las recomendadas y mostrar la distancia, sin pedirlo (D-118, D-144). | DATOS_INVALIDOS |
| RN-BUS-B | El orden "Mejor valoradas" no oculta barberías: primero las de 3 reseñas o más, por promedio; las demás van al final, por nombre. El mínimo de 3 reseñas solo filtra en `calificacionMinima`. El orden por cercanía coloca al final las barberías sin coordenadas (D-58, D-144). | — |

## Visibilidad temporal y cambio de servicio (E4D.H; D-83)

Reglas añadidas para O4 («Visible para clientes») y O6 («Cambiar el servicio de una cita»).

| Código | Regla | Error |
| --- | --- | --- |
| RN-PAU-A | Una barbería pausada (`visibleParaClientes: false`) no aparece en Explorar, búsqueda, asesor ni `recordar-volver`, y nadie puede crear citas nuevas ni inscribirse en su lista de espera; las citas existentes siguen operables (ver, cancelar, completar, ausente, cambiar servicio por personal). Se evalúa mediante un cálculo único de "¿acepta reservas?" reutilizable en S4 (D-83). | BARBERIA_PAUSADA |
| RN-PAU-B | `fechaRegresoEn` (`timestamptz(3)`, solo cuando `visibleParaClientes` es falso y `> ahora`) es informativa y nunca reactiva la barbería automáticamente; si pasa la fecha y sigue pausada, el Resumen del panel avisa al propietario con botón para reactivar. En Favoritas y detalle directo (`/barberias/:id`), la barbería pausada publicada se muestra como «Cerrada temporalmente» sin acciones de reserva (D-83). | DATOS_INVALIDOS |
| RN-CS-A | Solo una cita en estado `CONFIRMADA` admite cambio de servicio (`PATCH /citas/:id/servicio`); en `PENDIENTE` (anticipo en cobro, RN-34) o en estados finales se rechaza. El cliente dueño solo cambia dentro del plazo RN-13; el propietario o el barbero asignado mientras `ahora < terminaEn`; desde `terminaEn` el personal ya no lo cambia y registra el servicio realizado al completarla (D-83, D-105). | TRANSICION_INVALIDA, CANCELACION_TARDIA |
| RN-CS-B | El cambio de servicio valida que el servicio destino sea activo de la barbería, ofrecido por el barbero asignado (RN-23) y que el anticipo `APROBADO` no supere el precio nuevo (RN-36, sin cobrar otro anticipo). Si aumenta la duración, valida horario, bloqueos y cruces con concurrencia `FOR UPDATE` + `ex_citas_barbero_sin_cruce`; congela precio, duración y `terminaEn` (RN-02, RN-03), conserva notas y foto, audita el cambio, avisa y, si libera tiempo, dispara la lista de espera (D-83). | SERVICIO_NO_OFRECIDO, RECURSO_INACTIVO, ANTICIPO_SUPERA_PRECIO, FUERA_DE_HORARIO, BARBERO_NO_DISPONIBLE, HORARIO_OCUPADO, CRUCE_DEL_CLIENTE |
| RN-CS-C | Al completar una cita, `servicioId` opcional registra el servicio realizado: activo, de la barbería, ofrecido por el barbero asignado (RN-23), distinto del actual y con el anticipo `APROBADO` no mayor que su precio (RN-36). La cita queda con ese servicio y su precio vigente; el horario (`iniciaEn`, `terminaEn`, `duracionReserva`) no cambia, no se revisa disponibilidad ni se avisa al cliente. El monto sugerido y el ajuste con motivo usan el precio nuevo. `CITA_COMPLETADA` guarda el servicio reservado en `antes` y el realizado en `despues`; las estadísticas por servicio cuentan el realizado (D-105). | NO_ENCONTRADO, RECURSO_INACTIVO, SERVICIO_NO_OFRECIDO, DATOS_INVALIDOS, ANTICIPO_SUPERA_PRECIO |

## Estadísticas y resumen semanal (E5.C; D-85)

Fórmulas completas en D-85; se suman a RN-37 y RN-38.

| Código | Regla | Error |
| --- | --- | --- |
| RN-EST-A | El periodo (`hoy`, `semana` desde el lunes, `mes` desde el día 1 o `rango` de máximo 366 días) se compara con el anterior: ayer, los mismos días de la semana o del mes anterior, o el mismo número de días antes de `desde`; sin base, la variación es `null`. `barberoId` debe ser un barbero de esa barbería (D-85). | DATOS_INVALIDOS, NO_ENCONTRADO |
| RN-EST-B | Ocupación = minutos reservados (`CONFIRMADA`, `COMPLETADA`, `AUSENTE` y `PENDIENTE` no vencida) / minutos disponibles (horario menos pausas, bloqueos `APROBADO` o `PENDIENTE` y cierres), con tope 100; cada barbero cuenta solo mientras su membresía estuvo `ACTIVO`, según su auditoría (D-85). | — |
| RN-EST-C | Clientes del periodo: nuevos (primera `COMPLETADA` en el periodo), frecuentes (5 o más `COMPLETADA`, D-82) y recurrentes (el resto); "sin visitas en 45 días" es un umbral fijo distinto de "Por recuperar" (D-69) y no se presentan como lo mismo (D-85). | — |
| RN-EST-D | El reporte exportado tiene los mismos valores que el panel, solo agregados (sin nombres de clientes ni teléfonos), BOM UTF-8 y un apóstrofo delante de toda celda de texto que empiece con `=`, `+`, `-`, `@`, tabulación o retorno de carro (D-85). | — |
| RN-EST-E | El resumen semanal se genera el lunes desde las 07:00 locales, solo para los propietarios y con datos agregados; hay como máximo 1 llamada a la IA por barbería y semana, no consume el límite mensual de sugerencias, y si la IA falla o la semana no tuvo citas se guarda un resumen de plantilla sin bloquear nada (I1, I4, D-85). | — |

## Dudas

1. RN-10: §8.5 no valida un inicio fuera del bloque de 15 minutos; se usa DATOS_INVALIDOS (anotado en RN-10; verificado: el DERCAS no asocia código a RN-10, y RN-26 incluye los cierres de toda la barbería por ADM-07).

Resueltas: RN-14, RN-18 y RN-19 quedaron resueltas por D-41 (antes Dudas 2, 3 y 4); el plazo de la foto de referencia de una cita sin cerrar (RN-31 y RN-20), por D-60.
