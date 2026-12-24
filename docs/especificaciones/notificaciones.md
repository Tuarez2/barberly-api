# Especificación: notificaciones

## Propósito
Registrar el token push del dispositivo, avisar por push al cliente y al barbero cuando una cita se crea o se cancela, enviar recordatorios automáticos 24 h y 1 h antes junto con el vencimiento de anticipos, y gestionar la lista de espera de horarios liberados (D-21, D-22, D-51, D-52).

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| NOT-01 | Enviar recordatorios push 24 horas y 1 hora antes de cada cita confirmada (D-22, D-51) | Debe |
| NOT-02 | Avisar por push al cliente y al barbero cuando una cita se confirma o se cancela (D-126: una PENDIENTE por anticipo no avisa hasta que se paga) | Debe |
| NOT-03 | Registrar y renovar el token de notificaciones del dispositivo al iniciar sesión, y borrarlo al cerrarla | Debe |
| NOT-04 | Permitir unirse a una lista de espera de un barbero (o cualquiera) y día lleno; al liberarse un horario, avisar por push para que reserve el primero que llegue (D-21, D-22, D-52) | Debería |
| E4B.D-01 | Guardar todo aviso generado en la bandeja `Notificacion` (aunque no haya dispositivos), listarlo, marcarlo leído, contar no leídas en `/usuarios/yo` y purgarlo a los 60 días (D-54) | Debe |
| NOT-07 | Permitir al usuario configurar qué categorías opcionales de notificaciones recibe (`recordatorios`, `listaEspera`, `resenas`); los avisos de cita creada o cancelada siempre llegan (D-55) | Debería |

## Reglas aplicables
RN-NOT-A, RN-NOT-B (D-30), RN-NOT-C (D-54), RN-NOT-D (D-55), RN-11, RN-34 y RN-AGE-A, D-22, D-51, D-52, D-54 y D-55. Ver docs/reglas.md.

## Modelo
Referencia: DERCAS §9.2 (no tiene DispositivoPush, ListaEspera, Notificacion ni PreferenciaNotificacion: se agregan por D-30, D-52, D-54 y D-55). Todas las tablas incluyen `creadoEn` y `actualizadoEn` (§9.1).
- DispositivoPush (D-30): id, usuarioId, token (único, hasta 200), plataforma (ANDROID, IOS), activo, ultimoUsoEn. Un token pertenece a un solo usuario: si otro usuario lo registra en el mismo teléfono, la fila pasa a él.
- Cita (ampliación D-51): agrega `recordatorio24hEnviadoEn` y `recordatorio1hEnviadoEn` (`timestamptz(3)` nulas), más índices `(estado, iniciaEn)` y `(estado, anticipoVenceEn)` para los trabajos periódicos.
- ListaEspera (D-52): id, barberiaId, clienteId, servicioId (FK compuesta con barberiaId), perfilBarberoId (opcional; nulo = "Cualquiera disponible", FK compuesta con barberiaId), fecha (`AAAA-MM-DD` local de la barbería). Unicidad `(clienteId, barberiaId, servicioId, perfilBarberoId, fecha)` con `UNIQUE NULLS NOT DISTINCT` en PostgreSQL; índices `(barberiaId, fecha)` y `(clienteId, fecha)`. Sin `ultimoAvisoEn` ni purga física por ahora.
- Notificacion (D-54): id (UUID), usuarioId (UUID, FK a `Usuario`), tipo (`VarChar(40)`: `"CITA_CREADA"`, `"CITA_CANCELADA"`, `"RECORDATORIO_CITA"`, `"HORARIO_LIBERADO"`, `"RESENA_SOLICITADA"` y futuros), titulo (`VarChar(120)`), cuerpo (`VarChar(300)`), datos (`jsonb`, mismo payload que el push), leidaEn (`Timestamptz(3)` nula), creadoEn (`Timestamptz(3)`). Índices `(usuarioId, creadoEn DESC, id DESC)` y parcial `(usuarioId) WHERE "leidaEn" IS NULL`.
- PreferenciaNotificacion (D-55): usuarioId (UUID, PK y FK a `Usuario`), recordatorios (`Boolean`, default `true`), listaEspera (`Boolean`, default `true`), resenas (`Boolean`, default `true`). Creación perezosa al editar; si no existe fila para el usuario, las tres valen `true`. Sin categoría `novedades` hasta que exista algo que las envíe.

Registro (NOT-03):
- PUT /usuarios/yo/token-push, cuerpo `{ token, plataforma }`; campo extra → DATOS_INVALIDOS. `token` con formato `ExponentPushToken[...]` o `ExpoPushToken[...]`, 1 a 200 caracteres; `plataforma` ANDROID o IOS. Responde 204. Es un upsert por `token`: lo crea o lo reasigna al usuario, con `activo` verdadero y `ultimoUsoEn` ahora. La app lo llama tras iniciar sesión o registrarse y en cada apertura con sesión vigente (el token puede cambiar).
- DELETE /usuarios/yo/token-push, cuerpo `{ token }`. Responde 204; también 204 sin cambios si no existe o es de otro usuario. La app lo llama antes de POST /autenticacion/cerrar-sesion; si falla por red, cierra la sesión igual.
- Máximo 10 dispositivos activos por usuario; al registrar el 11.º se desactiva el de `ultimoUsoEn` más antiguo (D-30) y se borran los inactivos del usuario que superen ese límite.
- Decidido (menor): el upsert reasigna el token a quien lo registra, porque el token de Expo solo vive en el dispositivo; riesgo aceptado.
- Sin permiso de notificaciones en el teléfono, la app no registra nada y sigue funcionando.

Interfaz EnvioNotificaciones (D-21), igual que EnvioCorreo (autenticación):
- Interfaz propia: `enviar(tokens, aviso)`, con `aviso` = `{ titulo, cuerpo, datos }`. Devuelve `{ tokensInvalidos }` (los que Expo responde `DeviceNotRegistered`); el servicio los marca `activo` falso.
- Implementaciones: Expo (Expo Push Service) y en memoria (guarda los avisos para las pruebas y registra en el log). En desarrollo y pruebas se usa la de memoria; sin credenciales de Expo, también.
- Lotes de hasta 100 mensajes por llamada a Expo.
- Los logs nunca incluyen el token; el envío sin esperar atrapa el rechazo de la promesa (`.catch`) y solo registra el error.

Avisos (NOT-02):
- Cita creada (POST /citas y POST /barberias/:id/citas) **sin anticipo** (nace CONFIRMADA, D-126): aviso al barbero de la cita («Nueva cita») y, si tiene `clienteId`, al cliente («Cita confirmada»). Una cita PENDIENTE por anticipo no avisa a nadie al crearse, reprogramarse, reasignarse ni cambiar de servicio; al aprobarse el anticipo y pasar a CONFIRMADA avisa una sola vez, tras el commit, aunque la confirmación llegue por dos vías a la vez.
- Cita cancelada (PATCH /citas/:id/cancelar y cancelación del sistema): si la cita estuvo CONFIRMADA, aviso al cliente y al barbero, excepto a quien canceló (`canceladaPorId`); el sistema no excluye a nadie. Si era PENDIENTE (nunca estuvo confirmada: sin política de anticipo no es posible, o sin auditoría `CITA_CONFIRMADA`), no se avisa al barbero ni a la bandeja del panel y al cliente solo: anticipo vencido «Tu reserva venció» («No recibimos el anticipo a tiempo»), pago rechazado «No se completó tu pago» («Tu cita no quedó reservada»), cancelada por la barbería el aviso de cancelación de siempre, y nada si canceló él mismo. Con un cobro que se devuelve se conserva la frase sobre la devolución. Un pago que llega con la cita ya cancelada, o que la cancela por llegar vencido, avisa solo al cliente «Tu pago llegó tarde» («La reserva ya no estaba activa. Vamos a devolverte $3.00.», con el monto real; sin plazo ni decir que ya se devolvió).
- Destinos: todos los DispositivoPush activos del usuario. El barbero se alcanza por PerfilBarbero → Membresia → Usuario.
- Se envía después de confirmar la transacción de la cita. Un fallo del envío se registra en el log y nunca revierte ni retrasa la respuesta (se llama sin esperar el resultado).
- `datos` = `{ tipo: "CITA_CREADA" | "CITA_CANCELADA" | "RECORDATORIO_CITA", citaId }`; no lleva teléfono, correo ni notas. Texto en español, fecha y hora en la zona horaria de la barbería con el día completo (D-126): al cliente «Cita confirmada» con «Corte clásico en Barbería Centro · martes 3 dic, 10:00» (todo aviso al cliente sobre una cita nombra la barbería) y al barbero «Nueva cita» con «Corte clásico · martes 3 dic, 10:00».
- Al tocar el aviso, el cliente abre el detalle de la cita con `citaId`; si ya no es accesible, NO_ENCONTRADO. El barbero abre su agenda.

Recordatorios (NOT-01, D-22, D-51):
- Un solo trabajo periódico `recordar-citas` en `pg-boss` cada minuto (cron `* * * * *` en UTC) llama a la función pura `recordarCitas()`, sin programar ni cancelar trabajos por cita. Si la API estuvo apagada, se pone al día sola en la siguiente ejecución.
- Citas elegibles: estado `CONFIRMADA`, `clienteId` no nulo e `iniciaEn > ahora` (según `reloj.ahora()`):
  - 24 h: `iniciaEn - ahora <= 24 h`, `iniciaEn - ahora > 1 h`, `iniciaEn - creadoEn >= 24 h` y `recordatorio24hEnviadoEn` nulo.
  - 1 h: `iniciaEn - ahora <= 1 h`, `iniciaEn - creadoEn >= 3 h` (3 h exactas cuentan, D-126) y `recordatorio1hEnviadoEn` nulo.
- Estados distintos de `CONFIRMADA`, citas ya iniciadas o manuales (`clienteId` nulo) no reciben recordatorios. Si una cita se cancela o cambia de estado antes del aviso, deja de cumplir el filtro. Una cita creada con menos de 24 h de anticipación no recibe el de 24 h; una creada con menos de 3 h no recibe el de 1 h.
- Sin duplicados (también ante reinicios o ejecuciones simultáneas): antes de enviar, marca atómicamente el campo con `updateMany` condicionado a `{ id, estado: "CONFIRMADA", recordatorioXEnviadoEn: null }` (sin `FOR UPDATE` durante el envío) y envía solo si `count === 1`. Un fallo en una cita se registra en el log y no impide procesar las demás.
- Destinatario: solo el cliente, en todos sus `DispositivoPush` activos (nunca al barbero ni al propietario).
- Zona horaria, texto y `datos`: los umbrales se calculan con instantes UTC (`reloj.ahora()`); la fecha y hora visibles se formatean en `Barberia.zonaHoraria` (por defecto `America/Guayaquil`).
  - `titulo` (D-126): `"Tu cita es mañana"` (24 h) y `"Tu cita es hoy a las 18:00"` (1 h). «Hoy» y «mañana» se calculan al enviar con el día local de la barbería: si el envío se atrasa o cruza la medianoche y no es ninguno de los dos, `"Tu cita es el martes 22 dic"`.
  - `cuerpo` (ambos): `"<servicio> en <barberia> · <fechaLocal>"` (ej. `"Corte clásico en Barbería Centro · jueves 4 dic, 10:00"`).
  - `datos`: `{ tipo: "RECORDATORIO_CITA", citaId }`; solo `tipo` y `citaId`.
- Fallo de envío (RN-NOT-A): usa `EnvioNotificaciones`. Un fallo se registra en el log (sin tokens) y ese recordatorio no se reintenta (mejor uno de menos que uno repetido); nunca altera el estado ni los demás datos de la cita. Los tokens `DeviceNotRegistered` quedan `activo` falso.

Trabajo `vencerAnticipos` (RN-34, RN-AGE-A, PAG-06, D-22):
- Trabajo periódico `vencer-anticipos` en `pg-boss` cada minuto (cron `* * * * *` en UTC) que llama a la función pura `vencerAnticipos()`.
- Reutiliza `cancelarVencidas` de `reservas` (sin filtro de barberos) en una transacción `READ COMMITTED`: pasa a `CANCELADA` todas las `PENDIENTE` con `anticipoVenceEn < ahora` (ocupa hasta `anticipoVenceEn` inclusive), con `canceladaPorId` nulo, `canceladaEn = ahora`, `motivoCancelacion = "Anticipo vencido"`, `archivoFotoReferencia = null` y `RegistroAuditoria` (`accion: "ANTICIPO_VENCIDO"`, `actorId: null`).
- Tras el commit: elimina del almacén las fotos de referencia liberadas (`eliminarFotosReferencia`, RN-AGE-A) y llama a `avisarCita("CITA_CANCELADA", id)` (D-126: avisa solo al cliente, «Tu reserva venció»; el barbero y el panel no se enteran de una reserva que nunca se confirmó). Si `POST /citas` u otra ejecución la canceló antes, la actualización condicionada evita duplicar auditoría o avisos.
- Cola (`pg-boss`): crea sus tablas en el esquema `pgboss` de la misma base PostgreSQL; no arranca en pruebas (`NODE_ENV=test`). Si no puede arrancar en desarrollo, registra el error y la API sigue funcionando; ante `SIGINT`/`SIGTERM` detiene con `boss.stop({ graceful: true })`. Si un worker lanza error (ej. deadlock `40P01`), lo registra y termina limpio para reintentar al minuto siguiente. Los tres workers periódicos sondean cada 30 s (`pollingIntervalSeconds: 30`).

Lista de espera (NOT-04, D-21, D-22, D-52):
- Inscripción (`POST /barberias/:id/lista-espera`, Pub): cuerpo estricto `{ servicioId, barberoId?, fecha }` (`fecha` `AAAA-MM-DD` local de la barbería). Orden de validación:
  1. Barbería activa y publicada (`NO_ENCONTRADO` 404), servicio y barbero de esa barbería con usuario activo y no `INVITADO` (`NO_ENCONTRADO` 404), servicio/barbero activos (`RECURSO_INACTIVO` 409), barbero ofrece el servicio (`SERVICIO_NO_OFRECIDO` 422), `fecha` entre `hoyLocal` y `hoyLocal + diasMaxAnticipacion` (`HORARIO_PASADO` / `FECHA_DEMASIADO_LEJANA` 422), y horario de atención ese día de la semana para la barbería y el barbero si se indicó (`FUERA_DE_HORARIO` 422).
  2. Si ya existe una inscripción idéntica del mismo cliente `(clienteId, barberiaId, servicioId, perfilBarberoId, fecha)`, responde `200 { datos: <inscripcion> }` sin duplicar (idempotente, incluso si ya tiene 5 inscripciones).
  3. Límite por cliente: máximo 5 inscripciones vigentes (`fecha >= hoyLocal` de su barbería), serializado con `FOR UPDATE` sobre `usuarios`; si ya tiene 5, responde `LIMITE_LISTA_ESPERA` (409).
  4. Solo días llenos: comprueba la disponibilidad real de `(barberiaId, servicioId, barberoId, fecha)` reutilizando `reservas`. Si hay al menos un horario disponible, responde `HAY_HORARIOS_DISPONIBLES` (409).
  5. Inserta y responde `201 { datos: <inscripcion> }`, con `<inscripcion>` = `{ id, fecha, barberia: { id, nombre }, servicio: { id, nombre }, barbero: { id, nombreVisible } | null, creadoEn }`.
- Consulta y baja:
  - `GET /lista-espera/mias` (Pub): `200 { datos: [<inscripcion>] }` con las inscripciones vigentes (`fecha >= hoyLocal` de su barbería) del usuario autenticado, ordenadas por `fecha` ascendente y `creadoEn` ascendente.
  - `DELETE /lista-espera/:id` (Pub): `204` si pertenece al usuario autenticado; inexistente, ajena o no UUID → `NO_ENCONTRADO` 404.
- Caducidad: las filas con `fecha < hoyLocal` de su barbería caducan automáticamente (se excluyen de `GET /lista-espera/mias`, del límite de 5 y del trabajo periódico). Sin purga física por ahora.
- Trabajo periódico `ofrecerHorariosLiberados` (`cola: ofrecer-horarios-liberados` en `pg-boss`, cron `* * * * *` en UTC, `pollingIntervalSeconds: 30`):
  - Función pura `ofrecerHorariosLiberados()`, probada sin arrancar la cola. No engancha `cancelarCita`, `vencerAnticipos`, `eliminarBloqueo` ni `POST /citas`.
  - Toma las inscripciones vigentes (`fecha >= hoyLocal` de su barbería) e ignora las de clientes que ya tienen una cita activa (`CONFIRMADA`, o `PENDIENTE` con anticipo no vencido) cuyo `iniciaEn` cae en esa fecha local en esa barbería.
  - Agrupa por `(barberiaId, servicioId, perfilBarberoId ?? null, fecha)` y calcula la disponibilidad real reutilizando `reservas`:
    - Si la disponibilidad lanza un error de negocio por recurso no vigente (`NO_ENCONTRADO`, `RECURSO_INACTIVO` o `SERVICIO_NO_OFRECIDO`: barbería no publicada/inactiva, servicio o barbero desactivado, barbero que dejó de ofrecer el servicio), borra las inscripciones de ese grupo sin avisar y sin registrar error.
    - Si lanza otro error inesperado, lo registra en el log y continúa con los demás grupos.
    - Si hay al menos un horario libre, avisa a **todos** los inscritos elegibles del grupo: antes de enviar cada aviso, borra la inscripción de forma atómica (`deleteMany({ where: { id } })`) y envía solo si `count === 1` (el aviso no reserva: el primero que reserva con `POST /citas` se lo queda, RN-11). Un fallo de Expo solo se registra en el log sin reintentar (RN-NOT-A).
  - Push `HORARIO_LIBERADO`: `titulo` = `"Se liberó un horario"`, `cuerpo` = `"Hay espacio para <servicio> en <barberia>, <diaLocal>"` (ej. `"Hay espacio para Corte clásico en Barbería Centro, jueves 4 dic"`), `datos` = `{ tipo: "HORARIO_LIBERADO", barberiaId, servicioId, fecha, barberoId? }` (sin teléfono, correo ni notas).

Bandeja de notificaciones (E4B.D, D-54, RN-NOT-C):
- Punto único de envío: toda emisión de aviso (`avisarCita`, `recordarCitas`, `ofrecerHorariosLiberados`, `solicitarResenas` y futuros) inserta su fila en `Notificacion` para cada usuario destinatario **antes** de enviar por `EnvioNotificaciones`, incluso si el usuario no tiene ningún `DispositivoPush` activo o si Expo falla (RN-NOT-A). Un fallo al guardar la notificación se registra en el log sin revertir la operación principal de la cita.
- `GET /notificaciones` (`?limite&antesDe`, Pub): paginación por cursor (`antesDe` = `<creadoEn ISO>|<id UUID>` de la última recibida), orden `creadoEn DESC, id DESC`; `limite` por defecto 20, máximo 50 (`> 50`, cursor malformado o parámetro desconocido → `DATOS_INVALIDOS`). Responde `200 { datos: [{ id, tipo, titulo, cuerpo, datos, leidaEn, creadoEn }], meta: { limite, siguienteCursor, noLeidas? } }` (`noLeidas` solo en la primera página, sin `antesDe`).
- `PATCH /notificaciones/:id/leida` (Pub): `:id` UUID (`DATOS_INVALIDOS`); inexistente o de otro usuario → `NO_ENCONTRADO` 404. Si `leidaEn` es nulo, lo fija en `ahora`; si ya estaba leída, conserva `leidaEn` (idempotente). Responde `200 { datos: <notificacion> }`.
- `PATCH /notificaciones/leidas` (Pub): marca `leidaEn = ahora` en todas las notificaciones del usuario autenticado donde `leidaEn` es nulo. Responde `204`.
- `GET /usuarios/yo` agrega `notificacionesNoLeidas` (entero `>= 0` con el conteo de filas propias con `leidaEn` nulo).
- Trabajo periódico `limpiarNotificaciones` (`cola: limpiar-notificaciones` en `pg-boss`, cron diario `0 8 * * *` UTC — 03:00 `America/Guayaquil`, función pura `limpiarNotificaciones()` probada sin cola): borra físicamente las filas de `Notificacion` con `creadoEn < ahora - 60 días`.
- En la app (D-54, D-114): la campana en Explorar (`56:20`) y Hoy del barbero (`60:151`) muestra el punto rojo cuando `notificacionesNoLeidas > 0` y abre `(cliente)/notificaciones` o `(barbero)/agenda/notificaciones` (pantalla compartida). La bandeja usa el encabezado «Tus *notificaciones.*» con botón `ajustes` a la derecha hacia Avisos de su grupo; muestra «N sin leer» en latón y «Marcar todas como leídas» usando `meta.noLeidas` solo si hay pendientes; agrupa por **Hoy**, **Esta semana** y **Anteriores** (en hora local del dispositivo) con las no leídas en tarjeta (punto rojo y título fuerte) y las leídas en fila abierta con separador; aplica color de icono por tipo (`colorError` en canceladas y `BLOQUEO_RECHAZADO` con candado; `colorAcentoTexto` en `HORARIO_LIBERADO`, `RESENA_SOLICITADA` y `TOCA_VOLVER`); incluye el texto de acción dentro de la misma fila solo en modo cliente y con datos válidos (`Ver horarios` solo si la fecha es hoy o futura, `Calificar visita` sin leer / `Abrir reseña` leída, `Reservar de nuevo` mostrando su error bajo la fila tocada y bloqueando las demás mientras busca la ruta); y muestra estado vacío «Estás al día.» diferenciado por rol. Al tocar una notificación la marca leída y navega usando `destinoDeAviso(notificacion.datos, esBarbero)`. Además del listener de push en primer plano, el contador se recarga al volver la app a primer plano (`AppState` → `active`) y al regresar a Explorar/Hoy/Perfil. Perfil no tiene campana (D-138). «Atrás» en la bandeja vuelve a donde se abrió; si se abrió sin historial, a Explorar (cliente) o a Hoy (barbero).

Preferencias de notificaciones / Avisos (NOT-07, E4B.E, D-55, D-114, RN-NOT-D):
- `GET /usuarios/yo/preferencias-notificaciones` (Pub): `200 { datos: { recordatorios, listaEspera, resenas } }` (si no tiene fila, devuelve los 3 en `true`).
- `PATCH /usuarios/yo/preferencias-notificaciones` (Pub): cuerpo estricto `{ recordatorios?, listaEspera?, resenas? }` (al menos un campo booleano; vacío o campo extra → `DATOS_INVALIDOS`). Upsert de `PreferenciaNotificacion`; responde `200 { datos: { recordatorios, listaEspera, resenas } }`.
- En la app (D-114): la pantalla se titula «Elige tus *avisos.*» con subtítulo «Llegan a tu teléfono y a tu bandeja.», eligiendo el modo por grupo (`useSegments`). En cliente muestra «Tú decides» (4 filas que son cada una un interruptor, D-141: cambian al tocar, se guardan de una en una y en orden sin apagar a las demás, y la que falla vuelve atrás con su error) y debajo «Siempre te llegan» (lista sin interruptores con icono `check` en `colorExito`); en barbero muestra primero «Siempre te llegan» (citas nuevas en tu agenda, citas canceladas, bloqueos que no se aprueban) y debajo «Cuando reservas como cliente» con nota aclaratoria y los mismos 4 interruptores. Si el permiso del sistema está apagado en dispositivo físico, muestra primero la tarjeta «Tu teléfono tiene los avisos apagados» (visible incluso si falla la carga de preferencias) sin pedir el permiso al entrar: en Android 13+ (`Platform.Version >= 33`) o iOS con `canAskAgain` ofrece «Activar avisos» (creando antes el canal `default` en Android mediante la función compartida con `obtenerTokenPush`); en Android 12 o anterior o sin `canAskAgain` ofrece «Abrir ajustes del teléfono» (`Linking.openSettings()`). En web, emulador o sin respuesta inicial no se muestra; reconsulta al enfocar y con `AppState` → `active` descartando respuestas atrasadas, conserva el último estado conocido ante reconsultas fallidas, llama a `registrarDispositivo()` una sola vez por cada transición a concedido y muestra aviso si falla activar o abrir los ajustes. En Lista de espera (D-114), la pantalla usa `EncabezadoPantalla` («Tu lista de *espera.*», subtítulo «Te avisamos si se libera un horario. El aviso no reserva por ti.» y respaldo al Perfil del cliente); cada inscripción muestra bloque de fecha (`minWidth: 56`, derivado de `partesFecha` y mostrando el año si difiere del actual en zona local), separador vertical punteado decorativo, detalle de barbería/servicio/barbero («con {barbero}» o «con cualquiera disponible») en un bloque `accessible` separado de las dos acciones del pie («Salir de la lista» con confirmación en hoja y `useAvisoBreve` tras cerrarla, y «Ver horarios» con `router.push(rutaFechaHora(...))` y freno de doble toque), compartiendo `rutaFechaHora` con `destinoDeAviso` para `HORARIO_LIBERADO` y `TOCA_VOLVER` (omitiendo `barberoId` cuando es cualquiera disponible); el estado vacío incluye «Explorar barberías» sin duplicar `(pestanas)`.
- Aplicación al enviar:
  - `CITA_CREADA` y `CITA_CANCELADA`: **siempre** se guardan en `Notificacion` y se envían por push (no dependen de preferencias).
  - `RECORDATORIO_CITA` consulta `recordatorios`; `HORARIO_LIBERADO` consulta `listaEspera`; `RESENA_SOLICITADA` consulta `resenas`. Si la categoría está en `false`, **no** se envía push **ni** se guarda registro en la bandeja `Notificacion` para ese usuario (en `recordarCitas` y `solicitarResenas` se marca igualmente la columna de control para no reevaluar la cita cada minuto).

## API
Prefijo /api/v1. Pub = cualquier usuario autenticado.
| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| PUT | /usuarios/yo/token-push (NOT-03, D-30) | Pub | 204 |
| DELETE | /usuarios/yo/token-push (NOT-03, D-30) | Pub | 204 |
| POST | /barberias/:id/lista-espera (NOT-04, D-52) | Pub | 201 / 200 |
| GET | /lista-espera/mias (NOT-04, D-52) | Pub | 200 |
| DELETE | /lista-espera/:id (NOT-04, D-52) | Pub | 204 |
| GET | /notificaciones (E4B.D, D-54; solo app: `barberiaId` nulo, D-84) | Pub | 200 |
| PATCH | /notificaciones/:id/leida (E4B.D, D-54; solo app: `barberiaId` nulo, D-84) | Pub | 200 |
| PATCH | /notificaciones/leidas (E4B.D, D-54; solo app: `barberiaId` nulo, D-84) | Pub | 204 |
| GET | /barberias/:id/notificaciones (E4D.I, O3, D-84) | P | 200 |
| PATCH | /barberias/:id/notificaciones/:notificacionId/leida (E4D.I, O3, D-84) | P | 200 |
| PATCH | /barberias/:id/notificaciones/leidas (E4D.I, O3, D-84) | P | 204 |
| GET, PATCH | /usuarios/yo/preferencias-notificaciones (NOT-07, D-55) | Pub | 200 |

## Errores
DATOS_INVALIDOS, AUTENTICACION_REQUERIDA, NO_ENCONTRADO, RECURSO_INACTIVO, SERVICIO_NO_OFRECIDO, HORARIO_PASADO, FECHA_DEMASIADO_LEJANA, FUERA_DE_HORARIO, HAY_HORARIOS_DISPONIBLES (409, D-52), LIMITE_LISTA_ESPERA (409, D-52). Los avisos no devuelven error al cliente. Ver docs/errores.md.

## Pantallas
Tomadas de docs/pantallas.md. Sin nodos Figma para NOT-04, Bandeja ni Preferencias (componentes App 2.0 y estados globales `80:1309`, `80:1331`, `80:1344`).

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Explorar (campana con punto rojo si hay no leídas) | 56:20 | (cliente)/(pestanas)/explorar |
| Bandeja de notificaciones (Hoy, Esta semana, Anteriores) | sin nodo (App 2.0) | (cliente)/notificaciones, (barbero)/agenda/notificaciones |
| Preferencias de notificaciones (NOT-07) | sin nodo (App 2.0) | (cliente)/perfil/notificaciones |
| Detalle de cita (cliente) | 72:590 | (cliente)/citas/[id] |
| Detalle de cita iniciada o futura (barbero) | 77:1228, 77:1283 | (barbero)/agenda/citas/[id] |
| Reserva 3 Fecha y hora (botón "Avísame si se libera un horario" cuando el día elegido no tiene horarios; destino de `HORARIO_LIBERADO`) | 57:109 | (cliente)/barberias/[id]/reserva/fecha-hora |
| Mi lista de espera (T4.13, accesible desde Perfil) | sin nodo (App 2.0) | (cliente)/perfil/lista-espera |
| Perfil (cierra sesión, borra el token y enlaza a Notificaciones y Mi lista de espera) | 75:745, 79:1454 | (cliente)/(pestanas)/perfil, (barbero)/agenda/(pestanas)/perfil |

El permiso de notificaciones no tiene diseño: se usa el diálogo del sistema (Huecos de docs/pantallas.md). El propietario recibe avisos solo si tiene un dispositivo en la app; el panel web no recibe push.

## Criterios de aceptación
- NOT-03: Dado un usuario autenticado, cuando hace PUT /usuarios/yo/token-push con `{ token: "ExponentPushToken[abc]", plataforma: "ANDROID" }`, entonces 204 y existe un DispositivoPush activo; repetirlo no crea otra fila.
- NOT-03: Dado el mismo token registrado por el usuario A, cuando el usuario B lo registra, entonces la fila pasa a B y A ya no recibe avisos en ese dispositivo.
- NOT-03: Dado `{ token: "abc", plataforma: "WEB" }` o un campo extra, cuando se registra, entonces DATOS_INVALIDOS; sin sesión, AUTENTICACION_REQUERIDA.
- NOT-03: Dado un usuario con 10 dispositivos activos, cuando registra un 11.º, entonces el de `ultimoUsoEn` más antiguo queda inactivo.
- NOT-03: Dado un token registrado, cuando hace DELETE con ese token, entonces 204 y no recibe más avisos; con un token ajeno o inexistente, 204 sin cambios.
- NOT-02: Dada una cita nueva de un cliente con cuenta, cuando se crea con POST /citas, entonces EnvioNotificaciones recibe un aviso `CITA_CREADA` para los dispositivos del barbero y otro para los del cliente, con `citaId`.
- NOT-02: Dada una cita manual de un cliente sin cuenta (RES-16), cuando se crea, entonces solo se avisa al barbero.
- NOT-02: Dada una cita cancelada por el cliente, cuando se cancela, entonces el aviso `CITA_CANCELADA` llega al barbero y no al cliente; si cancela el barbero o el propietario, llega al cliente y, si cancela el propietario, también al barbero asignado.
- NOT-02 (D-126): Dada una cita PENDIENTE cuyo anticipo vence (RN-34), cuando el proceso la cancela, entonces solo se avisa al cliente («Tu reserva venció»); ni el barbero ni la bandeja del panel reciben nada.
- NOT-02: Dado un usuario sin dispositivos o con EnvioNotificaciones lanzando un error, cuando se crea o cancela una cita, entonces la respuesta es la misma (201 o 200) y la cita queda guardada.
- NOT-02: Dado un token que Expo marca `DeviceNotRegistered`, cuando se envía un aviso, entonces ese DispositivoPush queda `activo` falso.
- NOT-02: Dado un aviso, cuando se inspecta su `datos`, entonces solo tiene `tipo` y `citaId`.
- NOT-01: Dada una cita CONFIRMADA con clienteId creada 30 h antes de su inicio (jue 4 dic 10:00 `America/Guayaquil`, 15:00 UTC), cuando faltan 24 h exactas y se ejecuta `recordarCitas()`, entonces el cliente recibe un aviso con `titulo: "Tu cita es mañana"`, `cuerpo: "Corte clásico en Barbería Centro · jueves 4 dic, 10:00"`, `datos: { tipo: "RECORDATORIO_CITA", citaId }` (solo esas dos claves, sin teléfono, correo ni notas), `recordatorio24hEnviadoEn` queda en `ahora`, y el barbero no recibe aviso.
- NOT-01: Dada una cita CONFIRMADA creada 3 h o más antes de su inicio, cuando falta 1 h (o menos, con `iniciaEn > ahora`) y se ejecuta `recordarCitas()`, entonces el cliente recibe `titulo: "Tu cita es hoy a las 10:00"`, `cuerpo: "<servicio> en <barberia> · <fechaLocal>"`, `datos: { tipo: "RECORDATORIO_CITA", citaId }`, y `recordatorio1hEnviadoEn` queda en `ahora`.
- NOT-01: Dada una cita CONFIRMADA creada 30 h antes con ambos campos nulos cuando ya falta 1 h exactas (API apagada), al ejecutar `recordarCitas()` solo se envía el de 1 h (`"Tu cita es hoy a las 10:00"`) y `recordatorio24hEnviadoEn` sigue nulo.
- NOT-01, D-126: Dada una cita creada 23 h antes de su inicio, cuando faltan 20 h no se envía el de 24 h y cuando falta 1 h sí se envía el de 1 h; creada 2 h 59 min antes no recibe el de 1 h y creada 3 h exactas sí.
- NOT-01: Dadas citas PENDIENTE, CANCELADA, COMPLETADA o AUSENTE, una CONFIRMADA ya iniciada (`iniciaEn <= ahora`) o manual (`clienteId` nulo), cuando se ejecuta `recordarCitas()`, entonces no se envía ningún aviso.
- NOT-01: Dada una cita elegible para 24 h (o 1 h), cuando `recordarCitas()` se ejecuta dos veces seguidas o en paralelo, entonces `EnvioNotificaciones` recibe un solo aviso.
- NOT-01, RN-NOT-A: Dado `EnvioNotificaciones` fallando o devolviendo `DeviceNotRegistered`, cuando se ejecuta `recordarCitas()`, entonces no lanza error, registra el fallo, la cita sigue CONFIRMADA con `recordatorioXEnviadoEn` marcado (no se reintenta), las demás citas se procesan igual y el token inválido queda `activo` falso.
- RN-34: Dada una PENDIENTE con `anticipoVenceEn < ahora` (con foto de referencia) y otra con `anticipoVenceEn >= ahora`, cuando se ejecuta `vencerAnticipos()`, entonces la vencida pasa a CANCELADA (`"Anticipo vencido"`, `canceladaPorId` nulo, `archivoFotoReferencia` nulo), se audita (`ANTICIPO_VENCIDO`), se borra su foto y se avisa `CITA_CANCELADA` al cliente y al barbero; la vigente y las CONFIRMADA no cambian; repetir `vencerAnticipos()` no duplica nada.
- NOT-04 (inscripción e idempotencia): Dado un cliente autenticado y un día lleno para un servicio y barbero (o sin `barberoId`), cuando hace `POST /barberias/:id/lista-espera`, entonces `201` y aparece en `GET /lista-espera/mias`; repetir exactamente la misma solicitud (incluso en paralelo o teniendo ya 5 inscripciones vigentes) responde `200` con la misma inscripción y deja una sola fila (respaldado por `UNIQUE NULLS NOT DISTINCT` en BD).
- NOT-04 (`HAY_HORARIOS_DISPONIBLES` y `LIMITE_LISTA_ESPERA`): Dado un día que sí tiene horarios disponibles, `POST /barberias/:id/lista-espera` responde `HAY_HORARIOS_DISPONIBLES` (409); dado un cliente con 5 inscripciones vigentes que intenta crear una 6.ª nueva, responde `LIMITE_LISTA_ESPERA` (409) antes de comprobar disponibilidad; las inscripciones caducadas (`fecha < hoyLocal`) no aparecen en `GET /lista-espera/mias` ni cuentan para el límite.
- NOT-04 (validaciones y aislamiento): Barbería inactiva/no publicada o `servicioId`/`barberoId` ajeno (o barbero inactivo en usuario o `INVITADO`) → `NO_ENCONTRADO` 404; servicio o barbero inactivo → `RECURSO_INACTIVO` 409; barbero sin ese servicio → `SERVICIO_NO_OFRECIDO` 422; fecha pasada → `HORARIO_PASADO` 422; fecha > `diasMaxAnticipacion` → `FECHA_DEMASIADO_LEJANA` 422; día sin horario de atención → `FUERA_DE_HORARIO` 422; `DELETE /lista-espera/:id` ajeno o inexistente → `NO_ENCONTRADO` 404; propio → `204`.
- NOT-04 (`ofrecerHorariosLiberados`): Dados dos clientes inscritos en el mismo `(barberiaId, servicioId, barberoId, fecha)` (o cualquiera), cuando sigue lleno no envía nada; cuando se libera un hueco real donde cabe el servicio, ambos reciben `HORARIO_LIBERADO` (`titulo: "Se liberó un horario"`, `cuerpo: "Hay espacio para <servicio> en <barberia>, <diaLocal>"`, `datos` con `tipo`, `barberiaId`, `servicioId`, `fecha` y `barberoId` solo si aplica) y sus inscripciones se borran atómicamente antes de enviar (en paralelo solo se avisa una vez). Un cliente con cita activa ese día en esa barbería es ignorado.
- NOT-04 (recurso no vigente y fallos): Si al calcular disponibilidad de un grupo salta `NO_ENCONTRADO`, `RECURSO_INACTIVO` o `SERVICIO_NO_OFRECIDO`, `ofrecerHorariosLiberados()` borra las inscripciones del grupo sin avisar ni registrar error; ante un error inesperado o fallo de Expo en un cliente/grupo, registra el error y sigue con los demás.
- E4B.D (RN-NOT-C, bandeja): Dado un usuario sin `DispositivoPush`, cuando se crea una cita para él, entonces se guarda una fila en `Notificacion` con `leidaEn: null`, `GET /usuarios/yo` devuelve `notificacionesNoLeidas: 1` y `GET /notificaciones` la lista primera; si tiene dispositivo, además recibe el push.
- E4B.D (lectura y aislamiento): Dadas 3 notificaciones no leídas del usuario A y 1 del usuario B, cuando A hace `PATCH /notificaciones/:id/leida` en una suya, entonces `200` con `leidaEn` no nulo y `notificacionesNoLeidas` baja a 2; repetirlo conserva la misma fecha; intentarlo con la de B da `NO_ENCONTRADO` 404; `PATCH /notificaciones/leidas` deja las restantes de A leídas (`204`) sin tocar la de B.
- E4B.D (purga 60 días): Dadas una notificación de hace 61 días y otra de hace 59 días, cuando corre `limpiarNotificaciones()`, entonces se borra solo la de 61 días y la de 59 permanece.
- NOT-07 (RN-NOT-D, preferencias): Dado un usuario nuevo, `GET /usuarios/yo/preferencias-notificaciones` devuelve los 3 campos (`recordatorios`, `listaEspera`, `resenas`) en `true`; tras `PATCH` `{ recordatorios: false }`, `recordarCitas()` no le envía push ni inserta fila en `Notificacion`, pero `CITA_CREADA` y `CITA_CANCELADA` le siguen llegando y guardándose siempre; enviar `{}` o un campo extra (`novedades`) responde `DATOS_INVALIDOS` 422.

## Pruebas
- Casos PO: §15.1 no asigna ninguno; se verifica con los criterios de aceptación.
- Por regla: aislamiento (un usuario no borra ni lee tokens, inscripciones ni notificaciones ajenas); avisos con la implementación en memoria; envío posterior al commit; funciones puras `recordarCitas`, `vencerAnticipos`, `ofrecerHorariosLiberados` y `limpiarNotificaciones` sin arrancar `pg-boss` (D-22), con `creadoEn` explícito, `fijarAhora` y prueba directa de `P2002` con `perfilBarberoId` nulo.

## Fuera de alcance
- "Ya toca tu corte" (NOT-05), WhatsApp (NOT-06) y categoría `novedades` (hasta que exista algo que las envíe). Avisos de otros cambios de estado (confirmada, completada, ausente) y push al panel web.

## Dudas
Ninguna abierta. Decididas (D-30, D-51, D-52, D-54 y D-55):
1. Entidad DispositivoPush y endpoints PUT y DELETE /usuarios/yo/token-push: D-30.
2. RN-NOT-A y RN-NOT-B quedan en docs/reglas.md (D-30); RN-NOT-C y RN-NOT-D por D-54 y D-55.
3. Máximo 10 dispositivos por usuario (D-30); formato de fecha "mar 3 dic": decidido, lo más simple.
4. Cancelación por el propietario: se avisa al cliente y al barbero asignado (D-30).
5. Cita PENDIENTE por anticipo: no avisa a nadie hasta que el pago la confirma (D-126, que ajusta D-30).
6. Recordatorios periódicos (`recordar-citas`), solo al cliente en CONFIRMADA, columnas de envío y textos neutros: D-51.
7. Lista de espera (`ListaEspera`, `ofrecerHorariosLiberados`, `HAY_HORARIOS_DISPONIBLES`, `LIMITE_LISTA_ESPERA`): D-52.
8. Bandeja `Notificacion`, contador en `/usuarios/yo` y purga a 60 días: D-54. Preferencias `NOT-07`: D-55.

## E4D.AR: avisos que no se repiten y dicen lo importante (D-126)
- Sin pago no hay aviso: ver Avisos (NOT-02). `procesarAviso` avisa al confirmar (cliente «Cita confirmada», barbero asignado en ese momento «Nueva cita»), una sola vez; con el pago ya llegado fuera de plazo (cita cancelada o cancelada por esa llegada) avisa solo al cliente «Tu pago llegó tarde». `crearCita` decide con el estado devuelto por la transacción de creación, no releyendo.
- Bandeja de la app (`barberiaId` nulo): al guardar `CITA_CREADA`, `CITA_CANCELADA`, `CITA_SERVICIO_CAMBIADO`, `RECORDATORIO_CITA` o `RESENA_SOLICITADA` con `citaId`, una transacción con bloqueo (por usuario y cita) crea la fila nueva y borra las anteriores de esa cita y ese usuario. Si el guardado falla o la preferencia está apagada, el anterior se conserva; el push se envía igual (salvo lo siguiente). Con el bloqueo tomado se relee la cita: un `CITA_CREADA` o `RECORDATORIO_CITA` que ya no corresponde a su estado, fecha o destinatario no se guarda ni se envía.
- Quien cambia o cancela su propia cita no recibe aviso (RN-NOT-B) y se borran sus avisos anteriores de esa cita (`retirarAvisosDeCita`, con el mismo bloqueo). El conteo sin leer sale de las filas guardadas. No se tocan la bandeja del panel ni los avisos sin cita.
- Tocar un push cuyo aviso ya fue reemplazado abre la cita sin error (la app ignora el 404 al marcarlo leído).
- Criterios:
  - Dada una reserva con anticipo, cuando se crea, se reprograma o se reasigna siendo PENDIENTE, entonces no hay aviso para nadie.
  - Dado un anticipo aprobado, cuando llega por webhook y por retorno a la vez, entonces cliente y barbero reciben un solo aviso cada uno.
  - Dado un pago que llega con la cita ya CANCELADA (o PENDIENTE vencida), entonces solo el cliente recibe «Tu pago llegó tarde», una vez, y reemplaza al anterior de esa cita.
  - Dada una cita creada y pagada enseguida, entonces el cliente y el barbero reciben un solo aviso cada uno.
  - Dada una cita que se cancela o reprograma justo después de crearse, entonces no queda un «Cita confirmada» viejo ni se envía su push.
  - Dado un recordatorio en curso de una cita que se cancela, entonces no se guarda ni se envía.
  - Dado un aviso nuevo de la misma cita, cuando el usuario ya tenía otro, entonces queda solo el nuevo; con la preferencia apagada o el guardado fallido, el anterior se conserva; dos citas o dos usuarios no se pisan.

## E4B.L: avisos que abren su destino y bloqueos (D-80)
- Tipos nuevos: `BLOQUEO_CREADO`, `BLOQUEO_POR_APROBAR` (a los propietarios ACTIVO) y `BLOQUEO_RECHAZADO` (al barbero), con `datos` `{ tipo, barberiaId, bloqueoId }`. No dependen de NOT-07.
- El push suma `notificacionId` (el id de la fila de la bandeja) a sus `data`; la fila guardada no lo repite. Si la fila no se pudo guardar, el push sale sin él.
- App: tocar un aviso (push o bandeja) lo marca leído (`PATCH /notificaciones/:id/leida`) y abre su destino: cliente, la cita, la barbería con la fecha liberada, la reseña o reservar de nuevo; barbero, el detalle de la cita en su agenda (`/agenda/citas/[id]`); avisos de bloqueo al propietario (`BLOQUEO_CREADO`, `BLOQUEO_POR_APROBAR`), el panel en `/horarios/cierres` con `EXPO_PUBLIC_URL_PANEL` (si falta, muestra el aviso de que la gestión vive en el panel web). Desde D-84 su fila es de la bandeja del panel: el push no lleva `notificacionId` y se marca leída en el panel, no en la app; `BLOQUEO_RECHAZADO`, la agenda del barbero (el panel no es para él, D-10). Si el destino responde NO_ENCONTRADO, la app no navega y muestra un aviso corto.
- `CITA_CANCELADA` tardía (ver reservas.md, E4B.L): al cliente con título "La barbería canceló tu cita" y `datos` `{ tipo, citaId, tardia: true }`.

## E4D.H: barbería pausada y cambio de servicio (D-83)
- **Lista de espera en barbería pausada (O4):** `POST /barberias/:id/lista-espera` responde `BARBERIA_PAUSADA` (409, `detalles: { fechaRegresoEn }`) si la barbería está publicada pero `visibleParaClientes: false`. En `ofrecerHorariosLiberados()`, cuando `disponibilidad` lanza `BARBERIA_PAUSADA`, se omite el grupo **sin avisar y sin borrar** las inscripciones (para conservarlas si vuelve a abrir antes de la fecha; `NO_ENCONTRADO`, `RECURSO_INACTIVO` y `SERVICIO_NO_OFRECIDO` siguen descartando el grupo como antes). `recordarVolver()` también excluye barberías pausadas usando `filtroBarberiaAceptaReservas`.
- **Aviso `CITA_SERVICIO_CAMBIADO` (O6):** categoría obligatoria (no desactivable en NOT-07, RN-NOT-D), con `titulo: "Servicio de cita cambiado"`, `cuerpo: "<servicioAnterior> → <servicioNuevo>, <fechaLocal>"` y `datos: { tipo: "CITA_SERVICIO_CAMBIADO", citaId }`. Se envía tras el commit al barbero (si actúa cliente o propietario) y al cliente (si actúa barbero o propietario y `clienteId` no nulo; nunca al actor). Al tocarlo en la app abre el detalle de la cita (cliente o barbero).
- **Disparo al liberar tiempo (O6):** cuando `PATCH /citas/:id/servicio` reduce la duración (`nuevoTerminaEn < anteriorTerminaEn`), tras el commit solicita la ejecución inmediata de `ofrecer-horarios-liberados` en `pg-boss` (en pruebas se invoca `ofrecerHorariosLiberados()` directamente).

## E4D.I: bandeja de notificaciones del panel del propietario (O3, D-84)
- **Modelo (`Notificacion`, reutilización sin segundo sistema):** agrega `barberiaId` (`Uuid?`, FK a `Barberia` `onDelete: Restrict`), índice compuesto `(usuarioId, barberiaId, creadoEn DESC, id DESC)` e índice parcial `(usuarioId, barberiaId) WHERE "leidaEn" IS NULL`. La migración rellena `barberiaId` en las filas existentes de `BLOQUEO_CREADO` y `BLOQUEO_POR_APROBAR` desde `datos->>'barberiaId'`. La purga a 60 días (`limpiarNotificaciones`) aplica igual a toda la tabla.
- **Frontera app / panel (D-10, RN-NOT-E):**
  - Las notificaciones con `barberiaId != null` son exclusivas de la bandeja del propietario en el panel de esa barbería: **no** aparecen en `GET /notificaciones`, **no** cuentan en `notificacionesNoLeidas` de `GET /usuarios/yo` y **no** se marcan con `PATCH /notificaciones/:id/leida` ni `PATCH /notificaciones/leidas` (estos endpoints filtran `barberiaId: null`).
  - Un propietario que también es barbero recibe sus avisos de barbero en la app (`barberiaId: null`) y sus avisos de propietario solo en el panel (`barberiaId = <id>`), sin duplicados dentro de ninguna bandeja.
- **Endpoints del panel** (cadena `autenticar → contextoBarberia → exigirRol('PROPIETARIO')`; barbero → `ACCESO_DENEGADO` 403; otra barbería o inexistente → `NO_ENCONTRADO` 404):
  - `GET /barberias/:id/notificaciones?limite=&antesDe=`: mismo esquema de paginación por cursor que `GET /notificaciones`, filtrado por `usuarioId` y `barberiaId = :id` (`meta.noLeidas` solo en primera página).
  - `PATCH /barberias/:id/notificaciones/:notificacionId/leida`: `:notificacionId` no UUID → `DATOS_INVALIDOS` 422; inexistente, de otro usuario o de **otra barbería** → `NO_ENCONTRADO` 404; idempotente (`200 { datos: <notificacion> }`).
  - `PATCH /barberias/:id/notificaciones/leidas`: marca `leidaEn = ahora` en todas las no leídas de `(usuarioId, barberiaId = :id)` sin afectar otras barberías ni avisos de la app (`204`).
- **Push (D-10, D-84):** no se agrega push nuevo para avisos del propietario (Web Push del navegador queda fuera de alcance y anotado en `hoja-de-ruta.md`; sin correo). Se mantiene únicamente el push existente de `BLOQUEO_POR_APROBAR` (requiere acción rápida); al tocarlo en la app abre el panel en `/horarios/cierres` si existe `EXPO_PUBLIC_URL_PANEL`, o muestra el aviso existente de que la gestión se realiza en el panel web (nunca una pantalla rota). `BLOQUEO_CREADO` y todos los nuevos avisos del propietario se guardan solo en la bandeja del panel (`enviarPush: false`).
- **Catálogo de avisos del propietario (todos categoría obligatoria en RN-NOT-D, sin teléfono ni correo y con nombre corto D-57 cuando aplique):**
  - `BLOQUEO_POR_APROBAR` (ya existía, D-80; push + bandeja panel con `barberiaId`): `{ tipo, barberiaId, bloqueoId }` → `/horarios/cierres`.
  - `BLOQUEO_CREADO` (ya existía, D-80; ahora solo bandeja panel con `barberiaId`, sin push): `{ tipo, barberiaId, bloqueoId }` → `/horarios/cierres`.
  - `CITA_CANCELADA` (ampliación al propietario, solo bandeja panel): se envía a los propietarios `ACTIVO` (excluyendo al actor, RN-NOT-B) únicamente cuando el **cliente** cancela una cita que iniciaba dentro de las próximas **24 h** (`iniciaEn - canceladaEn <= 24 h`; las cancelaciones de días lejanos no avisan, y RN-13 sigue rechazando cancelaciones fuera de plazo) o cuando un **barbero** cancela con menos de **2 h** (`esCancelacionTardia`, D-80). `datos: { tipo: "CITA_CANCELADA", barberiaId, citaId, tardia?: true }` → `/agenda/citas/:citaId`.
  - `CITA_SERVICIO_CAMBIADO` (ampliación D-83, solo bandeja panel): se envía a los propietarios `ACTIVO` (excluyendo al actor) cuando el **cliente** cambia el servicio de su cita. `datos: { tipo: "CITA_SERVICIO_CAMBIADO", barberiaId, citaId }` → `/agenda/citas/:citaId`.
  - `NUEVA_RESENA` (nuevo, solo bandeja panel): tras `POST /citas/:id/resena`, avisa a los propietarios `ACTIVO` con calificación, nombre corto del cliente (D-57) y barbero, sin comentario completo ni teléfono. `datos: { tipo: "NUEVA_RESENA", barberiaId, resenaId }` → `/resenas`.
  - `RESENA_REPORTADA` (nuevo, solo bandeja panel): tras `POST /barberias/:id/resenas/:resenaId/reportar`, avisa solo a los demás propietarios `ACTIVO` de la barbería (excluyendo al actor, RN-NOT-B). `datos: { tipo: "RESENA_REPORTADA", barberiaId, resenaId, reporteId }` → `/resenas`.
  - `CITAS_SIN_CERRAR` (nuevo en bandeja, solo panel): trabajo periódico `avisar-operacion-panel` en `pg-boss` cada hora en punto UTC (`0 * * * *`, función pura `avisarOperacionPanel()` probada sin cola). Desde las 09:00 locales de cada barbería activa, si hay citas `CONFIRMADA` cuyo `terminaEn` cayó en el día local de **ayer**, envía a lo sumo 1 aviso por día local a cada propietario `ACTIVO` (deduplicado bajo transacción en `notificaciones` para evitar duplicados en ejecuciones paralelas). `datos: { tipo: "CITAS_SIN_CERRAR", barberiaId, fecha: "<ayer AAAA-MM-DD>" }` → `/agenda?vista=lista&fecha=<ayer>&estado=CONFIRMADA`.
  - `BARBERIA_PAUSADA` (nuevo en bandeja, solo panel): en el mismo trabajo `avisar-operacion-panel` (desde 09:00 locales, máx. 1 vez por día local y propietario), si la barbería cumple `activo && publicada && !visibleParaClientes && fechaRegresoEn !== null && ahora >= fechaRegresoEn` (D-83). `datos: { tipo: "BARBERIA_PAUSADA", barberiaId }` → `/barberia`.
  - `RESUMEN_SEMANAL` (E5.C, D-85; solo panel, sin push): el trabajo `resumir-semana` lo emite el lunes desde las 07:00 locales cuando el resumen de la semana anterior queda `LISTO` (IA o plantilla), 1 por propietario `ACTIVO` y semana. `datos: { tipo: "RESUMEN_SEMANAL", barberiaId, semanaInicio }` → `/estadisticas`. Ver `docs/especificaciones/estadisticas.md`.
- **Criterios de aceptación (E4D.I):**
  - Aislamiento entre barberías (AUT-09): un propietario de Barbería A y Barbería B solo ve los avisos de la barbería solicitada; `PATCH /barberias/:idA/notificaciones/:idDeB/leida` responde `NO_ENCONTRADO` 404; `PATCH /barberias/:idA/notificaciones/leidas` no toca las de B ni las de la app (`barberiaId: null`); un barbero recibe `ACCESO_DENEGADO` 403.
  - Frontera app/panel (D-10): las notificaciones con `barberiaId` no aparecen en `GET /notificaciones`, no suman en `GET /usuarios/yo.notificacionesNoLeidas` ni se marcan en `PATCH /notificaciones/:id/leida`; un propietario-barbero recibe su aviso de barbero en la app y su aviso de propietario solo en el panel, sin duplicados.
  - Privacidad y reglas: ningún aviso del panel contiene teléfono ni correo; `CITA_CANCELADA` del cliente a > 24 h no avisa al propietario, y a ≤ 24 h sí; `BLOQUEO_POR_APROBAR` sigue enviando push, mientras `BLOQUEO_CREADO` y los nuevos no envían push; `avisarOperacionPanel()` no duplica avisos el mismo día local.

## Referencias
DERCAS §3.10, §8.7, §9.2, §10.2, §14.4, D-10, D-21, D-22, D-29, D-30, D-51, D-52, D-54, D-55, D-57, D-80, D-83, D-84. Interfaz como EnvioCorreo en docs/especificaciones/autenticacion.md.

Los emisores de avisos de cita colocan el evento en el título y el servicio, la hora o el contexto adicional en el cuerpo.
