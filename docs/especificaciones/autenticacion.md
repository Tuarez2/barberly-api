# Especificación: autenticacion

## Propósito
Identificar a los usuarios con Firebase Authentication y canjear su ID token por la sesión de la API (D-40), gestionar sesiones, perfil e invitaciones, y permitir registrar una barbería.

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| AUT-01, AUT-02 | Registrarse e iniciar sesión con Firebase (correo y contraseña o Google) y canjear el ID token por los tokens de la API; rol cliente por defecto (D-40) | Debe |
| AUT-03 | Cerrar sesión invalidando el token de renovación del dispositivo y borrando la sesión local | Debe |
| AUT-04 | Renovar el token de acceso con el de renovación, sin pedir la contraseña | Debe |
| AUT-05 | Ver y editar nombre y teléfono; cambiar el correo en cuentas de correo y contraseña (D-139) | Debería |
| AUT-06 | Retirado: la contraseña vive en Firebase (D-40) | — |
| AUT-07 | Recuperar la contraseña vía `POST /autenticacion/recuperar-clave` (genera enlace con `firebase-admin` y envía correo propio hacia `/accion-cuenta`, D-40, D-81) | Podría |
| AUT-08 | Consultar las membresías tras iniciar sesión y mostrar la interfaz del rol | Debe |
| AUT-09 | Elegir la barbería activa si el usuario pertenece a varias | Debería |
| AUT-10 | Registrar una barbería nueva y quedar como su propietario | Debe |
| AUT-11 | Modo invitado (D-115): explorar sin cuenta en la app (Explorar, Ver todas, Detalle de barbería, Perfil del barbero y sus trabajos) y pedir crear la cuenta al reservar, guardar favoritas, usar el asesor, ver citas o tener perfil | Debe |
| E4B.C-01 | Términos y Política de privacidad LOPDP obligatorios con versionado (`terminosAceptadosEn`, `versionTerminos`), mejoras de Registro / Completa tu perfil y pantalla inicial "¿Cómo usarás Barlis?" (D-53) | Debe |
| E4B.E-01 | Foto de perfil del cliente (`Usuario.archivoFoto`), Perfil 2.0 ampliado y accesibilidad transversal (D-56) | Debe |
| E4B.E-02 | Eliminación de cuenta exigida por Google Play con confirmación, reautenticación Firebase, bloqueos y anonimización (D-56) | Debe |

## Reglas aplicables
Validaciones de §11.4 (ver Modelo), más RN-CTA-A, RN-CTA-B y RN-CTA-C (D-53, D-56). Ver docs/reglas.md.

## Modelo
Referencia: DERCAS §9.2. Todas las tablas incluyen `creadoEn` y `actualizadoEn` (§9.1).
- Usuario: id, nombre, correo, telefono (opcional, D-40), firebaseUid (único y opcional, D-40), claveHash (opcional y sin uso desde D-40; nunca se expone), archivoFoto (varchar(255) nula, D-56), terminosAceptadosEn (`timestamptz(3)` nula, D-53), versionTerminos (`varchar(20)` nula, D-53), activo, consentimientoIaEn.
- TokenRenovacion: id, usuarioId, `sesionId` (UUID conservado al rotar, con índice, D-149), `cliente` (`APP` | `PANEL`, D-149), tokenHash, `iniciadaEn` (D-149), expiraEn (con índice), revocadoEn, dispositivo. Cada `sesionId` identifica una sesión: cada inicio o registro crea una, la rotación conserva `sesionId` e `iniciadaEn`, y cerrar sesión revoca toda esa `sesionId`. `dispositivo` es texto opcional (máximo 100) que envía el cliente, solo informativo (D-04). La tarea diaria `limpiarNotificaciones` elimina filas con `expiraEn` anterior a 1 día (D-149).
- CodigoRecuperacion (D-01): se retira con D-40 (T1.30).
- Membresia: usuarioId y barberiaId (par único), rol (PROPIETARIO, BARBERO), estado (INVITADO, ACTIVO, INACTIVO). El cliente no necesita membresía (§2.3). Al aceptar la invitación se crea PerfilBarbero (CU-20). Al rechazarla pasa a INACTIVO; solo se responde una membresía en INVITADO, y reinvitar devuelve esa misma fila a INVITADO (D-06).

Acceso con Firebase, POST /autenticacion/firebase (D-40):
- Cuerpo `{ idToken, dispositivo? }`; `idToken` texto no vacío de hasta 4096 caracteres; campo extra → DATOS_INVALIDOS. Responde 200 `{ datos: { tokenAcceso, tokenRenovacion, usuario: { id, nombre, correo, telefono, perfilCompleto } } }` y crea un TokenRenovacion como cualquier sesión.
- Verifica con firebase-admin `verifyIdToken` y solo el projectId (`FIREBASE_PROYECTO_ID`), sin cuenta de servicio. Token mal formado, de otro proyecto, vencido o revocado: AUTENTICACION_REQUERIDA 401 sin distinguir la causa (D-02). Sin `email` o con `email_verified` falso: CORREO_NO_VERIFICADO 403.
- Orden: buscar por `firebaseUid` (`sub`); si no, vincular por correo en minúsculas con un usuario sin `firebaseUid` (guarda el uid); si ese correo ya tiene otro `firebaseUid`, CORREO_REGISTRADO 409; si no existe, crear el usuario (nombre del token o parte local del correo, recortado a 80 y con mínimo 2 caracteres; teléfono nulo). Usuario inactivo: AUTENTICACION_REQUERIDA 401 (D-05). Dos canjes simultáneos del mismo usuario nuevo crean un solo usuario.
- Límite de canjes por IP (D-15) con DEMASIADAS_SOLICITUDES, contando todas las solicitudes; valor en la configuración Zod.
- Nunca se registra el ID token ni su contenido en logs ni auditoría.
- Cliente: la app y el panel inician sesión con Firebase (correo y contraseña, o Google), piden el ID token, lo canjean y cierran la sesión de Firebase; la sesión es solo la de la API. Con correo sin verificar, la app envía sendEmailVerification y muestra "Verifica tu correo". Con `perfilCompleto` falso, muestra "Completa tu perfil" (nombre y teléfono con PATCH /usuarios/yo) antes de entrar. Recuperar la clave usa sendPasswordResetEmail.

Página propia de acciones de cuenta, correos desde la API y autocomprobación (E4B.Q, D-81):
- El panel web publica la ruta pública `/accion-cuenta` (sin sesión requerida) con la marca Barlis para los enlaces de verificación de correo y recuperación de contraseña.
- Lee únicamente `mode` y `oobCode` de la URL y opera siempre con la configuración web fija del panel (`web/src/firebase/config.ts`), ignorando `apiKey` y `continueUrl` para evitar claves ajenas o redirecciones abiertas.
- `mode=verifyEmail`: llama a `applyActionCode` y, al completarse, muestra `"Tu correo quedó verificado. Vuelve a la app y toca 'Ya verifiqué'."` junto a un enlace a `/iniciar-sesion`.
- `mode=resetPassword`: llama a `verifyPasswordResetCode`, muestra el formulario de nueva contraseña y confirmación validado con `esquemaClave` (§11.4, misma regla que la app) y aplica el cambio con `confirmPasswordReset`.
- Modos no soportados (`recoverEmail`, `verifyAndChangeEmail`, etc.) o enlace incompleto sin `oobCode`: muestra `"Este enlace no se puede usar aquí"` con enlace a iniciar sesión, sin llamar a Firebase.
- Código vencido o usado (`auth/expired-action-code`, `auth/invalid-action-code`): mensaje claro explicando cómo pedir un nuevo enlace. Solo en desarrollo (`import.meta.env.DEV`) muestra debajo el código exacto de error de Firebase para diagnóstico; nunca expone ni registra el `oobCode` ni persiste datos en `localStorage`, `sessionStorage` o cookies, y limpia la query de la barra de direcciones inmediatamente al montar.
- Envío propio de correos desde la API (D-01, D-81): porque Firebase bloquea editar las plantillas del proyecto y sus enlaces exponen en `apiKey` la clave ligada a Gemini/cuenta de servicio, quedan prohibidas las llamadas a `sendEmailVerification` y `sendPasswordResetEmail` en `frontend/` y `web/` (resguardado por regla de ESLint). La API genera los enlaces con `firebase-admin` (`generateEmailVerificationLink` / `generatePasswordResetLink`, con cuenta de servicio vía `GOOGLE_APPLICATION_CREDENTIALS`, ADC en GCP o `FIREBASE_CUENTA_SERVICIO_JSON` en plataformas sin ADC como Railway; `verifyIdToken` sigue sin requerirla), extrae únicamente `oobCode`, construye `${URL_PANEL}/accion-cuenta?mode=…&oobCode=…` llevando solo `mode` y `oobCode` (nunca `apiKey`, usando solo `URL_PANEL` de configuración, nunca `Host` ni `Origin`) y envía el correo HTML + texto en español con la marca Barlis mediante la interfaz `EnvioCorreo` (SMTP con `nodemailer` o memoria en pruebas/desarrollo). El nombre del usuario se escapa en HTML (`& < > " '`) y se sanea en texto plano para impedir HTML o enlaces inyectados.
- `POST /autenticacion/correo-verificacion` (Pública): cuerpo estricto `{ idToken }` (sin campos extra → `DATOS_INVALIDOS` 422). Verifica el ID token aceptando tokens con correo **sin verificar** (sin aplicar `CORREO_NO_VERIFICADO`); token inválido o sin correo → `AUTENTICACION_REQUERIDA` 401. El destinatario y el nombre salen exclusivamente del token (nunca del cuerpo). Si `correoVerificado` ya es verdadero responde `204` sin enviar nada. Límite de envíos: 1 por minuto y 5 por hora por usuario (más límite por IP) → `DEMASIADAS_SOLICITUDES` 429. Responde `204` inmediatamente y ejecuta la generación y el envío en segundo plano con manejo de errores (sin registrar correo, enlace ni `oobCode` en logs).
- `POST /autenticacion/recuperar-clave` (Pública): cuerpo estricto `{ correo }` (`esquemaCorreo`, sin campos extra → `DATOS_INVALIDOS` 422). Límite de envíos: por IP y 1 por minuto / 5 por hora por correo normalizado → `DEMASIADAS_SOLICITUDES` 429 (aplicado antes de consultar Firebase). Responde `202` `{ datos: { enviado: true } }` inmediatamente —exista o no la cuenta, evitando revelar cuentas por respuesta o por tiempo— y realiza la generación y el envío en segundo plano (si Firebase devuelve `auth/user-not-found`, no envía nada; cualquier fallo se registra sin correo, enlace ni `oobCode`).
- Autocomprobación en «Verifica tu correo»: además del botón «Ya verifiqué», tanto la app móvil (`AppState` al pasar a `active`) como el panel web (`focus` / `visibilitychange` al volver a la pestaña) comprueban solas la verificación (`reload` + `getIdToken(true)` + canje, sin reenviar correo) con un intervalo mínimo de 5 segundos entre intentos y sin mostrar error si sigue sin verificar. La app y el panel usan los nuevos endpoints de la API en lugar de `sendEmailVerification` y `sendPasswordResetEmail`.

Sesiones (§11.4, D-149):
- El canje de Firebase devuelve los mismos tokens que antes el inicio de sesión (D-40).
- Token de acceso: JWT de 15 minutos con el identificador del usuario (`sub`) y el identificador de sesión (`sid`, UUID, D-149). Los tres middlewares (`autenticar`, `autenticarOpcional`, `autenticarSinExigirTerminos`) comprueban en la misma consulta del `Usuario` que esa sesión siga vigente (`revocadoEn` nulo y `expiraEn > ahora`); si no, responden `AUTENTICACION_REQUERIDA` 401. Los tokens heredados sin `sid` se aceptan hasta vencer.
- Token de renovación de la app (`APP`): 30 días, guardado como hash SHA-256 y revocable por sesión; se rota en cada renovación conservando `sesionId` e `iniciadaEn` (D-03, D-149).
- Token de renovación del panel (`PANEL`, D-149): viaja solo en cookie `HttpOnly`, `SameSite=Strict`, `Path=/api/v1/autenticacion/panel`, sin `Domain` (en producción `Secure` y nombre `__Secure-barlis_panel`; en desarrollo `barlis_panel`), nunca en el cuerpo ni en logs. Vence a las `TOKEN_PANEL_INACTIVIDAD_HORAS` (12 h por defecto) de la última renovación y a los `TOKEN_PANEL_MAXIMO_DIAS` (7 días por defecto) de `iniciadaEn`, lo que ocurra primero. Las tres rutas `/autenticacion/panel/*` exigen `Origin` exacto en `ORIGENES_CORS` (`403 ACCESO_DENEGADO`) y CORS con `credentials: true` solo para esos orígenes (sin comodín).
- Requisito de despliegue (D-149): panel y API deben operar bajo el mismo dominio principal con HTTPS (por ejemplo `panel.midominio` y `api.midominio`) para que viaje la cookie `SameSite=Strict; Secure`; en desarrollo local deben abrirse con el mismo nombre de host (`localhost` con `localhost`).
- Renovar con un token vencido, revocado o inexistente responde AUTENTICACION_REQUERIDA (401) sin distinguir la causa; TOKEN_VENCIDO es solo para el token de acceso (o para un token sin `sid` en `POST /usuarios/yo/sesiones/cerrar-otras`) (D-02, D-149).
- En el teléfono: expo-secure-store. En el panel web: `tokenAcceso` solo en memoria, renovación por cookie `HttpOnly` (`credentials: 'include'` solo en `/autenticacion/panel/*`), limpieza de `barberly.tokenRenovacion` heredado, indicio ligero en `barberly.metodoAcceso`, cierre automático a las 12 h sin clic/tecla/toque/desplazamiento (con `/tablero` activo hasta los 7 días del servidor), serialización de renovaciones entre pestañas (`navigator.locks`) y cierre propagado (`BroadcastChannel` + `storage`). Transporte: solo HTTPS fuera del entorno local de desarrollo.
- Los límites de inicio de sesión y de registro con clave propia (D-03, D-16) se retiran con D-40; queda el límite del canje y el límite por IP de `POST /autenticacion/cerrar-sesiones`.
- Las duraciones y límites van en la configuración validada con Zod (D-03, D-149).
- Los límites por IP usan la IP del cliente según PROXIES_CONFIABLES (D-15).
- Usuario con `activo` falso: AUTENTICACION_REQUERIDA al canjear, al renovar o al usar su token de acceso, sin revelar que la cuenta existe (D-05, D-40).

Validaciones de perfil (§11.4; con D-40 aplican a PATCH /usuarios/yo y a "Completa tu perfil"; las de correo y contraseña las aplica Firebase):
| Campo | Regla |
| --- | --- |
| Nombre | Obligatorio, 2 a 80 caracteres, sin caracteres de control |
| Correo | Obligatorio, formato válido, único, guardado en minúsculas |
| Teléfono | Obligatorio, 7 a 15 dígitos, formato ecuatoriano aceptado (09XXXXXXXX o +5939XXXXXXXX), normalizado al guardar |
| Contraseña | Mínimo 8 caracteres, al menos una letra y un número, máximo 72 |

Cuerpos (D-14):
- Registro e inicio de sesión con clave propia: retirados (D-40).
- Teléfono: se quitan espacios, guiones, puntos y paréntesis; un celular de Ecuador (`0991234567`, `991234567`, `593…`, `+593…`, `5930…`, `+5930…` o `00593…`) se guarda como `+593991234567`, y cualquier otro número de 7 a 15 dígitos (con + opcional) se guarda tal cual (D-139).
- En las pantallas, el celular de una persona se escribe y se ve como `0991234567`; lo pegado o autocompletado se limpia primero (`limpiarCelular`) y después se limita a 10 dígitos. Error: «Escribe tu celular: 10 dígitos, empezando por 09» (D-139).

Inicio de sesión con clave propia (D-16): retirado (D-40).

Renovar, cerrar sesión y detección de reutilización (D-17, D-149):
- Renovar (app): `POST /autenticacion/renovar` con `{ tokenRenovacion }` responde 200 `{ datos: { tokenAcceso, tokenRenovacion } }`. Bloquea por usuario (`FOR UPDATE`), revoca la fila anterior y crea otra con el mismo `sesionId`, `iniciadaEn` y `dispositivo` y 30 días nuevos.
- Renovar (panel): `POST /autenticacion/panel/renovar` sin cuerpo, con `Origin` en `ORIGENES_CORS` y la cookie `HttpOnly`. Responde 200 `{ datos: { tokenAcceso } }` y rota la cookie (en 401 la borra).
- Concurrencia y tolerancia de 30 s: si se reenvía un token rotado hace 30 s o menos y la sesión sigue vigente (tiene otra fila sin revocar ni vencer), el panel devuelve un `tokenAcceso` nuevo sin rotar ni tocar la cookie; la app devuelve `401` sin revocar la sesión. Tras cerrar sesión o revocar, siempre `401`.
- Detección de reutilización (reemplaza «sin detección de reutilización» de D-17): si se reutiliza un token rotado hace más de 30 s mientras la sesión sigue vigente (panel o app), se revoca toda la `sesionId`, se registra un aviso sin tokens y se responde `401 AUTENTICACION_REQUERIDA`.
- Cerrar sesión: en la app (`POST /autenticacion/cerrar-sesion`), con Bearer y `{ tokenRenovacion }`, revoca toda la `sesionId` si es del usuario y responde `204`; en el panel (`POST /autenticacion/panel/cerrar-sesion`), solo con `Origin` y la cookie, revoca la sesión si existe, responde `204` y borra siempre la cookie.
- Cierre tras cambiar o restablecer contraseña (D-149):
  - `POST /usuarios/yo/sesiones/cerrar-otras` (Pub, lista blanca de `TERMINOS_PENDIENTES`, `{ idToken }` reciente del mismo usuario): bloquea por usuario (`FOR UPDATE`), revoca todas las sesiones del usuario salvo el `sid` actual, borra sus `DispositivoPush` y audita `CERRAR_OTRAS_SESIONES` (`204`). Si el JWT no trae `sid`, responde `401 TOKEN_VENCIDO` para que el cliente renueve. Panel y app lo llaman tras `updatePassword` + `getIdToken(true)` (antes de cerrar Firebase) y muestran «Contraseña actualizada. Cerramos tu sesión en los demás dispositivos.»; la app vuelve a registrar su token push. Si falla el cierre, informan sin mentir y ofrecen «Reintentar» repitiendo solo el cierre con el `idToken` en memoria.
  - `POST /autenticacion/cerrar-sesiones` (Pública, límite por IP, `{ idToken }` reciente): revoca todas las sesiones del usuario, borra sus `DispositivoPush` y audita `CERRAR_TODAS_SESIONES`; responde `204` sin revelar si la cuenta existe. `/accion-cuenta` lo llama tras `confirmPasswordReset` iniciando sesión en Firebase solo para obtener el `idToken` y cerrando Firebase sin guardar la contraseña.
- Cliente (T1.10 y el panel): una sola renovación a la vez; las solicitudes que reciben TOKEN_VENCIDO mientras tanto esperan esa renovación. Solo AUTENTICACION_REQUERIDA o DATOS_INVALIDOS borran la sesión local; un error de red, un tiempo agotado, un 429 o un 500 no la borran.
- App (D-140): quien espera la renovación desiste a los 15 s y la petición sigue hasta 60 s; su respuesta solo se guarda si la sesión es la misma que la pidió (no si cerró sesión, cambió de cuenta o volvió a entrar) y no se lanza otra con el mismo token. Si al abrir la app la renovación falla sin un rechazo, se entra con el perfil guardado o se muestra «Reintentar».

Perfil y membresías (D-18):
- GET /usuarios/yo: `{ datos: { id, nombre, correo, telefono, perfilCompleto, consentimientoIaEn, membresias: [{ id, rol, barberoId, puedeEditarHorario, barberia: { id, nombre } }] } }`. Solo membresías ACTIVO de barberías activas, por nombre de barbería; `barberoId` y `puedeEditarHorario` se exponen tanto para `BARBERO` como para `PROPIETARIO` cuando tiene `PerfilBarbero` con `atiende = true`, y son `null` si no atiende (D-150); la app los usa en Mi disponibilidad (79:1206, 79:1274; bloquear día completo) y para habilitar el modo barbero del propietario que atiende. Se leen en cada petición, sin guardarlos en el token. Amplía D-18 y el contrato común.
- `contextoBarberia`: barbería del parámetro `:id`, con membresía ACTIVO en una barbería activa; si no, NO_ENCONTRADO 404 (también con un id que no es UUID).
- `autenticar`: un usuario inexistente o inactivo responde AUTENTICACION_REQUERIDA 401 aunque su token sea válido (D-05).

Registrar barbería, POST /barberias (AUT-10, D-13, D-07, D-150):
- Cuerpo `{ nombre, direccion, telefono, descripcion?, tambienAtiende? }`; campo extra → DATOS_INVALIDOS. `nombre` 3 a 80; `direccion` 3 a 200; `telefono` con la validación y normalización de Usuario; `descripcion` hasta 500 (vacía se guarda null); `tambienAtiende` booleano opcional (defecto `false`, rechazado en `PATCH /barberias/:id`); ninguno con caracteres de control. Reglas y zona horaria quedan en sus valores por defecto; se editan con PATCH /barberias/:id (ADM).
- En una sola transacción crea Barberia (`activo` verdadero, `publicada` falso: D-07), Membresia del usuario autenticado con rol PROPIETARIO y estado ACTIVO y, si `tambienAtiende` es `true`, su `PerfilBarbero` (`nombreVisible` = nombre del usuario, `puedeEditarHorario = true`, `atiende = true`, auditado con `PERSONAL_EDITADO`). Un usuario puede registrar varias barberías; sin límite ni unicidad de nombre.
- 201 `{ datos: { id, nombre, descripcion, direccion, telefono, publicada, activo, membresia: { id, rol, estado } } }`. La barbería no aparece en el listado público (GET /barberias) hasta cumplir D-07.
- Errores: DATOS_INVALIDOS, AUTENTICACION_REQUERIDA. El cliente vuelve a pedir GET /usuarios/yo para ver la membresía nueva.

Editar perfil, PATCH /usuarios/yo (AUT-05):
- Cuerpo `{ nombre?, telefono? }` con al menos uno; vacío o con un campo extra (también `correo`, que se cambia por su propio flujo, D-139) → DATOS_INVALIDOS. Mismas validaciones y normalización del registro. Responde 200 `{ datos: { id, nombre, correo, telefono } }`.

Cómo entra la cuenta y cambio de correo (AUT-05, D-139):
- `GET /usuarios/yo/metodos-acceso` (Pub, sin exigir Términos; no escribe): consulta Firebase por el uid de la cuenta y responde `200 { datos: { correo, google, correoPorConfirmar } }`. `correoPorConfirmar` es verdadero si Firebase tiene un correo verificado distinto del de la base. Sin respuesta de Firebase en 5 s → `ACCESO_NO_DISPONIBLE` 503. La app no reintenta sola y, mientras espera, muestra el encabezado con volver y ningún formulario.
- `POST /usuarios/yo/correo` (Pub), cuerpo estricto `{ idToken, correoNuevo }`: el ID token debe tener `auth_time` de 5 minutos como máximo y ser del mismo uid (`REAUTENTICACION_REQUERIDA` 401); la cuenta debe entrar con contraseña y sin Google (`CORREO_NO_CAMBIABLE` 409); el mismo correo → `DATOS_INVALIDOS` en `correoNuevo`. Límite 1/min y 5/h por cuenta (`429`). Responde siempre `202 { datos: { enviado: true } }`, esté o no ocupado el correo; el enlace (`verifyAndChangeEmail`, D-81) se genera y envía en segundo plano al correo nuevo y abre `/accion-cuenta`.
- El correo cambia en Firebase solo al abrir el enlace. Antes, todo sigue con el anterior.
- `POST /usuarios/yo/correo/confirmar` (Pub, sin exigir Términos) y el inicio de sesión ponen la base al día: leen en Firebase, por uid, el correo verificado (nunca el del token recibido). Resultado `CAMBIADO`, `SIN_CAMBIO` u `OCUPADO`, con el correo actual.
  - Al cambiar, se envía un solo aviso al correo anterior, con el nuevo oculto (`a•••@dominio`) y sin enlaces, aunque coincidan «Ya lo confirmé» y un inicio de sesión.
  - Si otra cuenta tomó el correo, se devuelve Firebase al anterior y la base no cambia. Si esa devolución falla, se registra solo el código y se reintenta en el siguiente inicio. Nunca impide iniciar sesión (`correoOcupado` en la respuesta del canje).
  - Si el correo vuelve al anterior (enlace «deshacer» de Firebase), se sincroniza igual y sin otro aviso; se reconoce por la huella `correoAnteriorHash`.
- Sesiones: las de la API no se cierran (pendiente antes de publicar en Play). Firebase envía además al correo anterior su propio aviso con enlace para deshacer (excepción aceptada a D-81).
- Ni correos, ni tokens, ni uid, ni códigos `oobCode` en logs o auditoría (RNF-17).

Invitaciones, GET /invitaciones/mias y PATCH /invitaciones/:id (ADM-04, CU-20, D-06, D-45; Pub):
- `<invitacion>`: `{ id, rol, estado, barberia: { id, nombre } }`; `id` es el de la Membresia.
- GET: 200 `{ datos: [<invitacion>] }` con las membresías del usuario autenticado en estado INVITADO de barberías activas, por nombre de barbería; sin invitaciones, `[]`. Sin paginación (pocas por usuario) ni parámetros.
- PATCH: cuerpo `{ respuesta }` con `respuesta` `"ACEPTAR"` o `"RECHAZAR"`; otro valor, ausente o un campo extra → DATOS_INVALIDOS. Un `:id` que no es UUID también.
- Solo el usuario invitado responde: una Membresia de otro usuario, inexistente, que no está en INVITADO (ya aceptada, rechazada, cancelada por el propietario o INACTIVO) o de una barbería inactiva da NO_ENCONTRADO 404, sin revelar cuál (D-06). Sin token, AUTENTICACION_REQUERIDA.
- ACEPTAR: en una transacción, la membresía pasa a ACTIVO; si el rol es `BARBERO`, se crea su PerfilBarbero (`nombreVisible` = nombre del usuario, `puedeEditarHorario` falso, sin servicios) o se reactiva el existente verificando cupo; si el rol es `PROPIETARIO` (reinvitación de un propietario inactivo), conserva su rol y su `atiende` previo sin crear ni activar perfil (y solo pide cupo si ya atendía, D-150). Recalcula `publicada` (administracion.md, D-07). RECHAZAR: pasa a INACTIVO; no crea nada ni recalcula. El propietario puede reinvitar (D-06). Dos respuestas simultáneas: solo una gana, la otra recibe NO_ENCONTRADO. Ambas se auditan.
- 200 `{ datos: { id, rol, estado, barberia: { id, nombre }, barberoId } }` con el estado nuevo; `barberoId` es el PerfilBarbero activo al aceptar (o `null` si es propietario que no atiende o al rechazar). El cliente vuelve a pedir GET /usuarios/yo para ver la membresía y su `puedeEditarHorario`.

Cambiar contraseña (AUT-06) y recuperar contraseña con código (AUT-07, D-01): retirados (D-40). La recuperación usa sendPasswordResetEmail de Firebase, sin endpoint de la API.

Barbería activa (AUT-09): no hay endpoint nuevo ni estado en la API. GET /usuarios/yo ya entrega las membresías ACTIVO (D-18) y `contextoBarberia` verifica la barbería por el `:id` de cada ruta, por lo que la API no guarda "barbería activa". La app (solo cliente y barbero) y el panel eligen y recuerdan localmente la membresía activa (id de membresía, en expo-secure-store; en el panel, localStorage): con una sola se selecciona sola; con varias se ofrece Cambiar de barbería o rol; si la guardada ya no aparece tras volver a pedir /usuarios/yo, se usa la primera por nombre o el rol cliente. Las rutas con `:id` usan el `barberiaId` de la elegida.

Términos, registro mejorado y pantalla inicial de uso (E4B.C, D-53):
- Constante `VERSION_TERMINOS_VIGENTE` (inicial `"2026-12"`) en `src/compartido/contrato.ts` y en la API. Borrador legal LOPDP en `docs/especificaciones/legal-lopdp.md`, publicado por el panel web en `/terminos` y `/privacidad` (rutas públicas sin sesión).
- `POST /autenticacion/firebase` acepta `aceptarTerminos?: boolean` opcional (si `true`, guarda `terminosAceptadosEn = ahora` y `versionTerminos = VERSION_TERMINOS_VIGENTE`).
- `POST /usuarios/yo/aceptar-terminos` (Pub): cuerpo `{ version }` (obligatorio, debe coincidir con `VERSION_TERMINOS_VIGENTE`; si no o hay campo extra → `DATOS_INVALIDOS`). Guarda `terminosAceptadosEn = ahora`, `versionTerminos = version`, audita `ACEPTAR_TERMINOS` y responde `200 { datos: { terminosAceptadosEn, versionTerminos, terminosVigentes: true } }`. En Completa tu perfil (acceso con Google), si `terminosVigentes` es `false`, la app y el panel llaman primero `POST /usuarios/yo/aceptar-terminos` y luego `PATCH /usuarios/yo`.
- `GET /usuarios/yo` y `POST /autenticacion/firebase` incluyen `urlFoto` (`string | null`), `terminosVigentes` (`boolean`, `versionTerminos === VERSION_TERMINOS_VIGENTE`), `versionTerminosVigente` (`string`) y `notificacionesNoLeidas` (`number`, D-54).
- Cumplimiento en backend (`autenticar`, RN-CTA-A): si el usuario autenticado no aceptó `VERSION_TERMINOS_VIGENTE`, `autenticar` rechaza **todas** las rutas con `TERMINOS_PENDIENTES` 403, salvo `GET /usuarios/yo`, `POST /usuarios/yo/aceptar-terminos`, `POST /autenticacion/cerrar-sesion`, `DELETE /usuarios/yo/token-push` y `DELETE /usuarios/yo`. La app y el panel además muestran la pantalla de aceptación antes de dejar entrar cuando `terminosVigentes` es falso.
- Mejoras en app (Registro `67:286`, Registro con errores `67:324` y Completa tu perfil): flecha atrás redonda arriba a la izquierda (nunca texto "Volver" centrado), iconos dentro de los campos, botón ojo en contraseña, teléfono con prefijo fijo `"+593"` + 9 dígitos que empiezan por `9` (si se escribe un `0` inicial, se quita automáticamente; la API mantiene la normalización de D-14), teclado adecuado, límite de caracteres y filtro por campo (nombre: solo letras, espacios, tildes y `ñ`), y casilla obligatoria de Términos y privacidad (también en el registro del panel).
- Pantalla `"¿Cómo usarás Barlis?"` (`(autenticacion)/como-usaras`): se muestra una sola vez en la app tras el primer registro (bandera local por `usuarioId`, **no** guarda ningún rol en el servidor). La elección empieza al enviar Completa tu perfil (bandera local de elección pendiente por `usuarioId`) y termina solo cuando el usuario elige una opción: si cierra la app antes, al reabrirla Inicio vuelve a esta pantalla en lugar de entrar como cliente (T8.24). Una cuenta con alguna membresía, o que ya existía sin registro a medias en ese teléfono, entra directo:
  - `"Quiero reservar"` → Explorar.
  - `"Soy barbero"` → pantalla Invitaciones (`GET /invitaciones/mias`); si no tiene ninguna, muestra `"Pide a tu barbería que te invite con este correo"` y su correo con botón para copiar.
  - `"Tengo una barbería"` → explica que la administración es en el panel web con su enlace y permite también reservar como cliente.
  - El ingreso de barberos con código queda fuera.

Foto de perfil del cliente y Perfil 2.0 (E4B.E, D-56):
- `Usuario.archivoFoto`: clave privada `usuarios/<usuarioId>/foto-<uuid>.jpg` en `AlmacenArchivos` (dato personal, servida solo mediante `urlTemporal` firmada de 10 min con `Cache-Control: private, no-store`, nunca pública; multipart campo `imagen`, multer en memoria, máximo 5 MB, JPEG o PNG verificado por contenido con `imagen-subida.ts`, recomprimida con `sharp` a JPEG 80 máx. 1024 px sin metadatos; la app comprime antes de subir). Visible solo para el propio usuario en `GET /usuarios/yo` y `PUT /usuarios/yo/foto`.
- `PUT /usuarios/yo/foto` (Pub) → `200 { datos: { urlFoto } }` (enlace temporal); reemplaza la anterior eliminando la clave vieja tras el commit. `DELETE /usuarios/yo/foto` (Pub) → `204` (idempotente también sin foto; borra la clave tras el commit).
- Perfil 2.0 y evolución Premium (Figma `75:745`, D-56, D-114):
  - **Perfil (cliente y barbero, D-138):** cabecera abierta sobre el fondo: una sola fila, sin campana (está en Explorar y en Hoy): avatar de 64 (foto privada o iniciales en `colorTinta` sobre `colorSuperficie` con borde `colorBorde`, nada de rojo; también en Editar perfil), nombre en `tituloDetalle` con la última palabra en cursiva y el botón redondo de 44 con lápiz (etiqueta «Editar perfil»). Igual en todos los anchos y con letra grande. Si la palabra más larga del nombre no cabe, baja el tamaño de todo el nombre lo justo, con mínimo 24 (una palabra que ni así quepa baja más: nunca se corta ni lleva puntos suspensivos). Sin correo ni teléfono (están en Editar perfil). Solo el cliente: «N visitas con Barlis» bajo el nombre (total de citas `COMPLETADA`; con 0 o sin dato, nada).
  - **«Tu última visita» (solo cliente):** con la última cita `COMPLETADA`: servicio, «con {barbero} · {barbería}», «hace …» en la zona de la barbería y la portada pequeña; «Reservar de nuevo» (mismo comportamiento que en el Historial, D-59) y, tocando el resto, el detalle de esa cita: son dos botones distintos para el lector de pantalla. Borde `colorAcentoTexto` con alfa 0,45, el único latón de la pantalla. Cita y total salen de una sola consulta: `GET /citas/mias?estado=COMPLETADA&pagina=1&limite=1`. Sin completadas, o si falla, no existe.
  - Si `ofreceCambio(perfil)`, tarjeta de rol («Trabajas como barbero en / {barbería}» en latón suave para el barbero; «Usas Barlis como / Cliente», neutra para el cliente; acción «Cambiar»). Cuadrícula adaptable de 2 columnas (1 columna si no cabe con fuente 1,3 o ancho 360; último a ancho completo si es impar). Cliente: `Favoritas` («N barberías» y hasta 3 portadas redondas; sin ninguna, «Guarda las que te gusten») y `Lista de espera` («N días» y «vie 26 y sáb 27», sin repetir días y con «y N más»; sin ninguna, «Sin días en espera»), las dos del mismo tamaño, con esqueleto al cargar y el texto de siempre si fallan; usan `GET /barberias?favoritas=true` y `GET /lista-espera/mias`. Barbero (sin cambios): `Mi disponibilidad`, `Mi enlace` solo con `activa.barberoId`, `Mis trabajos`, `Mis redes`.
  - Sección **Cuenta**: `Avisos` («Activados» o «Desactivados» según el permiso del teléfono, sin pedirlo; si no se sabe, sin valor), `Contraseña` (solo proveedor correo), `Invitaciones` (solo si hay pendientes, con «N pendientes» en `colorAviso`, sin globo) y `Apariencia` con el valor actual, que abre una `HojaInferior` con Claro, Oscuro y Sistema; al elegir se aplica y se cierra. Sección **Ayuda y privacidad**: `Ayuda`, `Términos`, `Política` y `Permiso del asesor` «Activado» (solo cliente con consentimiento vigente; misma hoja de retiro). Fila abierta del panel web (sin tarjeta): si no es propietario (cliente o barbero) muestra «¿Tienes una barbería?» / «Adminístrala desde el panel web.» con enlace cuando existe URL del panel y no se muestra si falta; si es propietario de una barbería muestra «Administra {barbería}» con enlace cuando hay URL o solo el nombre sin enlace ni icono externo si falta; si es propietario de varias muestra «Tus barberías» y sus nombres respetando el orden de la API (D-18), con enlace si hay URL o no presionable si falta. Bloque final: fila neutra «Cerrar sesión» (con su hoja de confirmación), «Eliminar mi cuenta» en rojo debajo y la versión.
  - **Al día:** al volver a enfocar Perfil se pide de nuevo el perfil (`GET /usuarios/yo`: nombre, rol, invitaciones pendientes). Además, al volver a enfocarlo o al volver a la app con Perfil abierto, la última visita, `Favoritas` y `Lista de espera` se piden de nuevo solo si sus datos tienen más de un minuto; mientras tanto se ve lo que había, sin esqueletos.
  - **Sin conexión:** se ve lo ya cargado; D-73 no guarda en disco las citas completadas, las favoritas ni la lista de espera, así que al abrir sin red no salen la tarjeta ni el conteo y los accesos muestran el texto de siempre.
  - **Editar perfil (`75:831`, D-114):** encabezado «Edita tu *perfil.*», avatar centrado de 112 (siempre con el nombre guardado, decorativo dentro del botón) con insignia de cámara de 40 («Solo tú ves tu foto de perfil.», reemplazada por el progreso sin mover campos), iconos en Nombre, Teléfono y Correo (correo bloqueado), nota diferenciada por grupo (`useSegments`: bajo Teléfono en cliente «Tu barbero ve tu nombre y teléfono en tus citas.»; bajo Nombre en barbero «El nombre que ven tus clientes lo cambia el propietario desde el panel.»), exclusión mutua entre operaciones de foto y guardado, freno de doble envío (también por teclado) y retorno al Perfil de su grupo con `useAvisoBreve` solo si la pantalla sigue montada.
  - **Cambiar contraseña (solo proveedor correo, D-114):** encabezado «Cambia tu *contraseña.*», enlace «¿Olvidaste tu contraseña?» bajo la contraseña actual con freno de doble toque, requisitos en vivo accesibles compartidos con la validación al enviar mediante `revisarClaveNueva` apoyada en `esquemaClave` (al menos 8 caracteres, una letra Unicode y un número, las dos coinciden y máximo 72 caracteres/bytes; anuncia solo cuando cambia un requisito), errores de contraseña actual (`auth/wrong-password`, `auth/invalid-credential`) en su campo y `auth/weak-password` en nueva contraseña, mutación con `gcTime: 0` y `reset()` para no retener claves en caché (nunca registrar claves en logs), y retorno al Perfil de su grupo con `useAvisoBreve` solo si la pantalla sigue montada.
  - **Invitaciones y Cambiar rol (D-114):** Invitaciones muestra la inicial, el rol y la explicación correspondiente. Una reinvitación conserva el rol de la membresía inactiva y puede llegar como PROPIETARIO. Al aceptar como BARBERO ofrece cambiar de rol; al aceptar como PROPIETARIO indica que se administra desde el panel web. Rechazar confirma en una hoja y muestra un aviso breve al cerrarla. En vacío el correo es seleccionable y «Copiado» solo confirma una copia efectiva. Cambiar rol («¿Cómo entras *ahora?*») usa `OpcionTarjeta` en «Trabajar como barbero» y «Reservar para ti». Tocar la opción activa en su grupo vuelve a Perfil sin guardar; desde el otro grupo abre la pantalla inicial de ese modo. Tras guardar, resuelve el destino con el perfil disponible en caché y navega de inmediato. Si una respuesta posterior retira la membresía, la sesión recalcula la barbería activa y aplica el respaldo de AUT-09. Dentro de Barbero sustituye la pila por unas pestañas nuevas en Hoy; entre modos usa el reemplazo de ruta hacia Hoy o Explorar.
  - **Ayuda (D-114):** encabezado «¿En qué te *ayudamos?*», lista abierta de preguntas frecuentes según el grupo de navegación, con la primera expandida al entrar y una respuesta abierta a la vez. «Escríbenos» solo aparece con algún canal válido: correo con formato válido y WhatsApp con número normalizado o enlace HTTPS de un dominio admitido. Con un canal usa el ancho completo; dos se apilan con letra 1,3 o si falta ancho. Al fallar la apertura muestra un aviso con el contacto seleccionable y lo retira al reintentar. El bloqueo común se libera al fallar, al volver a primer plano o un segundo después de una apertura exitosa.
  - **Eliminar mi cuenta (D-114):** encabezado «Eliminar mi *cuenta.*» con el patrón `EncabezadoPantalla` y regreso al Perfil de su propio grupo cuando no hay historial.
- Accesibilidad transversal (E4B.E): toda la app respeta el tamaño de letra del sistema (sin recortar textos ni botones), reducir movimiento (`useReducedMotion`), lector de pantalla (`accessibilityRole`, `accessibilityLabel`, `accessibilityHint`, `accessibilityState`), áreas táctiles mínimas de `48 dp` y contraste WCAG AA.

Eliminar mi cuenta (E4B.E, D-56, RNF-22):
- `DELETE /usuarios/yo` (Pub): cuerpo estricto `{ idToken, confirmacion }` con `confirmacion === "ELIMINAR"` e `idToken` de Firebase recién emitido (`auth_time` dentro de los últimos 5 minutos y `sub === usuario.firebaseUid`; si el token es inválido, antiguo o no coincide → `REAUTENTICACION_REQUERIDA` 401).
- Bloqueos previos (RN-CTA-B):
  1. Si el usuario tiene al menos una `Membresia` con `rol = "PROPIETARIO"` y `estado = "ACTIVO"` en una `Barberia` con `activo = true` → `PROPIETARIO_CON_BARBERIA_ACTIVA` 409 (con `detalles.barberias = [{ id, nombre }]`).
  2. Si el usuario tiene un `PerfilBarbero` con citas futuras activas (`PENDIENTE` o `CONFIRMADA` con `iniciaEn > ahora`) asignadas → `CUENTA_BARBERO_CON_CITAS` 409 (con `detalles.totalCitas`).
- Si supera ambos bloqueos (RN-CTA-C), en una transacción:
  1. Cancela todas sus citas futuras activas como cliente (`estado = "CANCELADA"`, `canceladaPorId = usuario.id`, `canceladaEn = ahora`, `motivoCancelacion = "Cuenta eliminada"`, `archivoFotoReferencia = null`).
  2. Revoca todos sus `TokenRenovacion` (`revocadoEn = ahora`).
  3. Elimina sus filas de `ListaEspera`, `DispositivoPush`, `Notificacion`, `Favorito` y `PreferenciaNotificacion`.
  4. Pasa a `INACTIVO` todas sus `Membresia`.
  5. Anonimiza `Usuario`: `nombre = "Usuario eliminado"`, `correo = "eliminado-<usuarioId>@barberly.invalid"`, `telefono = null`, `firebaseUid = null`, `claveHash = null`, `archivoFoto = null`, `consentimientoIaEn = null`, `activo = false`.
  6. Conserva `Cita`, `Pago`, `Resena` (mostrando autor `"Cliente de Barlis"`) y `RegistroAuditoria` por integridad referencial, y registra auditoría `ELIMINAR_CUENTA`.
- Tras el commit: elimina del almacén la foto de perfil y las fotos de referencia liberadas (RN-AGE-A) y envía aviso `CITA_CANCELADA` a cada barbero afectado por las citas canceladas (RN-NOT-A, RN-NOT-B). Responde `204`.
- Cuenta en Firebase: la API **no** necesita cuenta de servicio (mantiene D-40 con solo `FIREBASE_PROYECTO_ID`). Al recibir el `204` de `DELETE /usuarios/yo`, la app llama a `user.delete()` en Firebase (aprovechando la reautenticación recién hecha); si `user.delete()` falla, se registra el error y se cierra la sesión local igual.
- El panel web publica `/eliminar-cuenta` (sin sesión) con el contenido de `docs/especificaciones/legal-lopdp.md` §3 para Google Play.

## API
Prefijo /api/v1. Pública = sin sesión; Pub = cualquier usuario autenticado.
| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| POST | /autenticacion/firebase (D-40, D-53) | Pública | 200 |
| POST | /autenticacion/correo-verificacion (D-81) | Pública (ID token Firebase) | 204 |
| POST | /autenticacion/recuperar-clave (AUT-07, D-81) | Pública | 202 |
| POST | /autenticacion/renovar | Pública | 200 |
| POST | /autenticacion/cerrar-sesion | Pub | 204 |
| POST | /autenticacion/panel/firebase (D-149) | Pública (`Origin` en `ORIGENES_CORS`, cookie `HttpOnly`) | 200 |
| POST | /autenticacion/panel/renovar (D-149) | Pública (`Origin` + cookie `HttpOnly`) | 200 |
| POST | /autenticacion/panel/cerrar-sesion (D-149) | Pública (`Origin` + cookie `HttpOnly`) | 204 |
| POST | /autenticacion/cerrar-sesiones (D-149) | Pública (límite IP + `idToken` reciente) | 204 |
| GET | /usuarios/yo (D-18, D-35, D-53, D-54, D-56) | Pub | 200 |
| PATCH | /usuarios/yo (D-53) | Pub | 200 |
| POST | /usuarios/yo/aceptar-terminos (D-53) | Pub | 200 |
| POST | /usuarios/yo/sesiones/cerrar-otras (D-149) | Pub (lista blanca Términos + `idToken` reciente) | 204 |
| GET | /usuarios/yo/metodos-acceso (D-139) | Pub | 200 |
| POST | /usuarios/yo/correo (D-139) | Pub | 202 |
| POST | /usuarios/yo/correo/confirmar (D-139) | Pub | 200 |
| PUT, DELETE | /usuarios/yo/foto (D-56) | Pub | 200, 204 |
| DELETE | /usuarios/yo (D-56) | Pub | 204 |
| GET | /invitaciones/mias | Pub | 200 |
| PATCH | /invitaciones/:id | Pub | 200 |
| POST | /barberias (AUT-10; §10.2 Administración) | Pub | 201 |

## Modo invitado (D-115)
- El invitado vive solo en memoria (`ProveedorSesion.invitado`): reabrir la app, cerrar sesión o una sesión vencida llevan siempre a la Bienvenida. Entrar con cuenta lo limpia.
- La API lo atiende con `autenticarOpcional` en ocho GET públicos (los siete de D-115 y `/barberos/proximos-turnos`, D-123) (sin `Authorization` es invitado; con cabecera se valida igual que `autenticar`, así que un token malo nunca es invitado). Todo lo demás exige sesión. Respuestas con `Cache-Control: private, no-store`.
- La app solo abre Explorar, Ver todas, Detalle de barbería, Perfil del barbero y sus trabajos; cualquier otra ruta lleva a la Bienvenida. Las acciones que piden cuenta abren `HojaPedirCuenta` (Crear cuenta, Continuar con Google, «¿Ya tienes cuenta? Inicia sesión»; D-116). Crear cuenta e Inicia sesión rearman la pila a `(autenticacion)` = `[bienvenida, registro | iniciar-sesion]`; Google se hace dentro de la hoja. En Explorar, el atrás de Android del invitado lleva a la Bienvenida.
- Destino: al pedir cuenta desde una barbería o un perfil de barbero se guarda esa ruta; desde Explorar o Ver todas se limpia. Tras acceso, perfil, términos y «¿Cómo usarás Barlis?» se abre ese destino con Explorar debajo (un barbero con rol activo va a su inicio, salvo el perfil de barbero de D-109). La pila raíz no conserva pantallas del invitado ni de acceso.

## Registro sin fricción (D-116)
- El teléfono ya no se pide al crear la cuenta (correo ni Google): se pide al confirmar la primera cita (`TELEFONO_REQUERIDO`, ver reservas.md) y a quien tiene una membresía de barbero o propietario. La API crea el usuario con teléfono nulo como siempre y `perfilCompleto` sigue siendo «teléfono no nulo» (el panel lo usa).
- App: «Completa tu perfil» aparece solo si falta algo: a un cliente sin membresías solo si falta un nombre válido; a una cuenta con alguna membresía también si falta el teléfono. Un cliente que acepta una invitación de barbero sin teléfono lo escribe ahí y luego va a su inicio de barbero.
- «¿Cómo usarás Barlis?» se activa al entrar con una cuenta sin membresías, sin teléfono y sin `bienvenidaUsoVista`; se ve una sola vez (sobrevive a cerrar la app), decide antes de abrir el destino pendiente y las cuentas antiguas con teléfono no la ven.
- Registro sin Google: la pantalla solo ofrece correo (Nombre, Correo, Contraseña, términos); Google queda en Bienvenida, Iniciar sesión y la hoja del invitado.
- Flujos: Google → aceptar términos → ¿Cómo usarás Barlis? → destino guardado o Explorar; correo → registro → verificar correo → ¿Cómo usarás Barlis? → destino guardado o Explorar.

## Acceso consistente (D-117)
- Iniciar sesión, Recuperar contraseña, Verificar correo, Aceptar términos, Completa tu perfil y ¿Cómo usarás Barlis? comparten el encabezado premium del Registro (título con tramo en cursiva). Las tres últimas no tienen flecha; en las demás, la flecha y «atrás» vuelven a la pantalla anterior y el respaldo (`/bienvenida`) solo se usa si no la hay.
- Iniciar sesión, credenciales incorrectas (`auth/invalid-credential`, `auth/wrong-password`, `auth/user-not-found`): conserva el correo, vacía y enfoca solo la contraseña y deja el aviso hasta que la persona vuelva a escribir. Falta de conexión, espera u otro error: la contraseña se conserva.
- Google cancelado: sin aviso en la Bienvenida, en Iniciar sesión y en la hoja del invitado. Los errores reales se muestran.
- Si `GET /usuarios/yo` falla tras entrar con Google desde la hoja, la app va a `/` (error con «Reintentar»), conserva el destino y, al acertar, abre esa barbería con Explorar debajo.

## Errores
DATOS_INVALIDOS, AUTENTICACION_REQUERIDA, TOKEN_VENCIDO, REAUTENTICACION_REQUERIDA (D-56), TERMINOS_PENDIENTES (D-53), CORREO_REGISTRADO, CORREO_NO_VERIFICADO (D-40), CORREO_NO_CAMBIABLE (D-139), ACCESO_NO_DISPONIBLE (D-139), PROPIETARIO_CON_BARBERIA_ACTIVA (D-56), CUENTA_BARBERO_CON_CITAS (D-56), DEMASIADAS_SOLICITUDES, NO_ENCONTRADO. CREDENCIALES_INVALIDAS y CODIGO_INVALIDO quedan sin uso (D-40). Ver docs/errores.md.

## Pantallas
Tomadas de docs/pantallas.md. Las variantes son estados de la misma ruta. Toda pantalla nueva usa los estados globales (`80:1309`, `80:1331`, `80:1344`).

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Bienvenida (con "Continuar con Google", D-40; atrás de Registro e Iniciar sesión desde la hoja, D-116) | 54:18 | (autenticacion)/bienvenida |
| Inicio de sesión (credenciales inválidas 67:201, demasiados intentos 67:251) | 67:172 | (autenticacion)/iniciar-sesion |
| Registro (con errores 67:324; mejoras E4B.C) | 67:286 | (autenticacion)/registro |
| Recuperar clave, Verifica tu correo, Completa tu perfil, Aceptar términos y ¿Cómo usarás Barlis? | sin nodo (base 67:286 / App 2.0) | (autenticacion)/recuperar-clave, .../verificar-correo, .../completar-perfil, .../aceptar-terminos, .../como-usaras |
| Perfil del cliente (2.0 ampliado E4B.E) | 75:745 | (cliente)/(pestanas)/perfil |
| Perfil del barbero | 79:1454 | (barbero)/agenda/(pestanas)/perfil |
| Perfil del propietario (panel web, D-10) | 19:1482 | /perfil |
| Editar perfil (con foto de perfil E4B.E) | 75:831 | (cliente)/perfil/editar |
| Cambiar contraseña (solo proveedor correo) | sin nodo (App 2.0) | (cliente)/perfil/cambiar-clave |
| Cambiar correo (solo correo y contraseña, D-139) | sin nodo (App 2.0) | (cliente)/perfil/cambiar-correo |
| Invitaciones | 76:879 | (cliente)/perfil/invitaciones |
| Cambiar de barbería o rol | 76:905 | (cliente)/perfil/cambiar-rol |
| Ayuda y Eliminar mi cuenta | sin nodo (App 2.0) | (cliente)/perfil/ayuda, (cliente)/perfil/eliminar-cuenta |
| Registrar barbería (panel web, D-13) | 22:1922 | /registrar-barberia |
| Términos, Privacidad y Eliminar cuenta (panel web, públicas) | sin nodo | /terminos, /privacidad, /eliminar-cuenta |
| Acciones de cuenta Firebase (panel web, pública, D-81) | sin nodo | /accion-cuenta |

Editar perfil, Invitaciones y Cambiar de barbería o rol se reutilizan en (barbero) (§10.5). El propietario entra por el panel web, que tiene su propio inicio de sesión, registro, elección de barbería y perfil (D-10, D-12, D-13; rutas en docs/pantallas.md); en la app ve un aviso para ir al panel. Recuperar la contraseña, Verifica tu correo y Completa tu perfil no tienen nodo: se arman con los componentes App 2.0 existentes (D-40).

## Criterios de aceptación
- D-40: Dado un ID token válido con `email_verified` verdadero de un correo nuevo, cuando POST /autenticacion/firebase, entonces 200 con los tokens, un usuario nuevo con ese `firebaseUid`, teléfono nulo y `perfilCompleto` falso; repetirlo no crea otro usuario.
- D-40: Dado un usuario existente con ese correo y sin `firebaseUid`, cuando canjea un token verificado, entonces queda vinculado y conserva su id, citas y membresías; con el correo sin verificar, CORREO_NO_VERIFICADO 403 y no se vincula ni se crea nada.
- D-40: Dado un token mal formado, vencido o de otro proyecto (verifyIdToken simulado), entonces AUTENTICACION_REQUERIDA 401; un usuario inactivo recibe la misma respuesta; sin `idToken` o con un campo extra, DATOS_INVALIDOS.
- D-40: Dado un correo ya vinculado con otro `firebaseUid`, cuando canjea, entonces CORREO_REGISTRADO 409.
- D-40: Dado el límite de canjes por IP, cuando llega la solicitud siguiente, entonces DEMASIADAS_SOLICITUDES 429.
- HU-AUT-02: Dado un canje correcto, cuando entra, entonces llega a la pantalla de su rol, o a Completa tu perfil si falta algo: el nombre, o el teléfono solo en cuentas con membresía (D-116).
- HU-AUT-02: Dada una sesión vigente, cuando reabre la app, entonces sigue dentro.
- D-116: Dado un registro con correo o con Google, cuando termina, entonces no se pidió el teléfono, el cliente sin membresías no pasa por «Completa tu perfil» (si el nombre es válido) y ve una sola vez «¿Cómo usarás Barlis?» antes de abrir su destino.
- D-116: Dado un barbero o propietario sin teléfono, cuando entra, entonces «Completa tu perfil» le pide el teléfono; una cuenta antigua con teléfono entra directo a su inicio.
- D-116: Dado un cliente sin teléfono que acepta una invitación de barbero, cuando termina, entonces «Completa tu perfil» le pide el teléfono y luego lo lleva a su inicio de barbero sin repetir «¿Cómo usarás Barlis?».
- AUT-11 (D-115, D-116): Dado un invitado en una barbería que inicia sesión desde la hoja (Inicia sesión o Google), cuando termina el acceso, entonces se abre esa barbería una sola vez, «atrás» lleva a Explorar y la pila no conserva pantallas del invitado ni de acceso; desde Explorar queda un solo Explorar.
- AUT-11 (D-116): Dado un invitado en una barbería que toca «Reservar» y luego «Crear cuenta» o «Inicia sesión», cuando vuelve atrás (flecha o Android), entonces llega a la Bienvenida (la pila no tiene `(cliente)` debajo), el destino sigue guardado y «Explorar sin cuenta» abre esa barbería con Explorar debajo; cambiar entre Registro e Iniciar sesión no cambia ese atrás.
- AUT-11 (D-116): Dado un invitado en la hoja que toca «Continuar con Google», cuando cancela, entonces la hoja sigue abierta, sin aviso y sin destino guardado; si falla, ve el aviso dentro de la hoja; si acierta, sigue términos → ¿Cómo usarás Barlis? → esa barbería una sola vez.
- AUT-11 (D-116): Dado un invitado en Explorar, cuando usa el atrás de Android (sin hoja ni teclado abiertos), entonces llega a la Bienvenida y termina el modo invitado; con sesión no cambia.
- HU-AUT-02 (D-117): Dado un intento con credenciales incorrectas, cuando Firebase responde `auth/invalid-credential`, `auth/wrong-password` o `auth/user-not-found`, entonces el correo queda, la contraseña se vacía y se enfoca, y el aviso «Correo o contraseña incorrectos.» sigue visible hasta que la persona escriba de nuevo; con falta de conexión o espera la contraseña se conserva.
- HU-AUT-02 (D-117): Dada una persona que cancela Google en la Bienvenida o en Iniciar sesión, entonces no ve ningún aviso.
- AUT-11 (D-117): Dado un invitado que entró con Google desde la hoja y cuyo perfil falla, cuando llega a «/», entonces ve el error con «Reintentar» sin que la app se mueva sola; tras dos fallos seguidos y un éxito, abre la barbería que tenía guardada una sola vez, con Explorar debajo.
- AUT-11 (D-115): Dado un invitado que entra con una cuenta con rol de barbero activo, cuando termina el acceso, entonces va a su inicio de barbero y el destino guardado se borra (salvo el perfil de barbero, D-109).
- AUT-11 (D-115): Dada una sesión vencida, cuando la app lo detecta, entonces va a la Bienvenida y no al modo invitado.
- HU-AUT-02: Dado un token de renovación revocado, cuando se renueva la sesión, entonces se le pide iniciar sesión.
- HU-AUT-02: Dado un propietario, cuando inicia sesión en la app, entonces entra como cliente, o como barbero si tiene esa membresía, y ve el aviso para usar el panel web (D-10).
- HU-AUT-02: Dado un usuario sin membresía PROPIETARIO activa, cuando inicia sesión en el panel web, entonces ve Sin acceso y no llega a ninguna pantalla de administración (D-10).
- HU-AUT-03: Dado un usuario autenticado con nombre, dirección y teléfono, cuando registra la barbería, entonces queda como propietario.
- HU-AUT-03: Dada una barbería recién registrada, sin servicios, horarios ni barberos, cuando se consulta el listado público, entonces no aparece (D-07).
- HU-AUT-03: Dado un usuario autenticado y `{ nombre: "Corte Fino", direccion: "Av. Amazonas 123", telefono: "0991234567" }`, cuando hace POST /barberias, entonces 201 con `publicada` falso, telefono `+593991234567` y una Membresia PROPIETARIO ACTIVO; GET /usuarios/yo la incluye.
- HU-AUT-03: Dado `nombre` de 2 caracteres, `direccion` ausente o un campo extra, cuando hace POST /barberias, entonces DATOS_INVALIDOS y no se crea barbería ni membresía; sin token, AUTENTICACION_REQUERIDA.
- AUT-05: Dado `{ telefono: "099 123 4567" }`, cuando hace PATCH /usuarios/yo, entonces 200 con el teléfono normalizado y el nombre intacto; con `{ correo: "otro@x.com" }` o `{}`, DATOS_INVALIDOS.
- D-44: Dado un barbero ACTIVO con `puedeEditarHorario` verdadero y un propietario ACTIVO, cuando GET /usuarios/yo, entonces su membresía BARBERO trae `puedeEditarHorario: true` y la del propietario `null`; tras quitarle el permiso, `false`.
- ADM-04, CU-20: Dado un usuario con una Membresia INVITADO en una barbería activa y otra ACTIVO, cuando GET /invitaciones/mias, entonces `datos` trae solo la INVITADO con el nombre de la barbería; el propietario invitador o un tercero no ven la ajena.
- CU-20: Dada una invitación INVITADO, cuando el invitado hace PATCH `{ respuesta: "ACEPTAR" }`, entonces 200 con `estado` ACTIVO y `barberoId`, existe un PerfilBarbero con `nombreVisible` igual a su nombre y `puedeEditarHorario` falso, y GET /usuarios/yo la lista con `puedeEditarHorario: false`.
- CU-20, D-06: Dada una invitación INVITADO, cuando PATCH `{ respuesta: "RECHAZAR" }`, entonces 200 con `estado` INACTIVO y `barberoId` null, sin PerfilBarbero nuevo; si el propietario reinvita, la misma fila vuelve a INVITADO y la nueva invitación aparece.
- D-06: Dada una membresía ya ACTIVO o INACTIVO, cuando el usuario hace PATCH, o la responde un usuario distinto del invitado, o el `:id` no existe, entonces NO_ENCONTRADO 404 y nada cambia; `{ respuesta: "TAL VEZ" }` o un campo extra: DATOS_INVALIDOS; sin token, AUTENTICACION_REQUERIDA.
- D-07: Dado un barbero que acepta en una barbería con servicios y horario pero sin barbero ACTIVO, cuando ACEPTAR, entonces `publicada` se recalcula y sigue falso (sin servicios asignados); rechazar no lo recalcula.
- AUT-09: Dado un usuario con membresías ACTIVO en dos barberías, cuando consulta /usuarios/yo, entonces ve ambas por nombre y la app o el panel elige una; con una sola, se elige sola; ante una barbería ajena en la ruta, NO_ENCONTRADO.
- E4B.C (RN-CTA-A, D-53): Dado un usuario nuevo que canjea Firebase con `{ idToken, aceptarTerminos: true }`, entonces `terminosAceptadosEn` y `versionTerminos` quedan en la versión vigente y `terminosVigentes` es `true`; si canjea sin aceptarlos (p. ej. primer acceso con Google), `terminosVigentes` es `false` y cualquier ruta fuera de la lista blanca (`GET /usuarios/yo`, `POST /usuarios/yo/aceptar-terminos`, `POST /autenticacion/cerrar-sesion`, `DELETE /usuarios/yo/token-push`, `DELETE /usuarios/yo`) responde `TERMINOS_PENDIENTES` 403 hasta aceptar con `POST /usuarios/yo/aceptar-terminos`.
- E4B.C (cambio de versión): Dado un usuario con `versionTerminos` anterior a `VERSION_TERMINOS_VIGENTE`, cuando consulta `GET /usuarios/yo`, entonces recibe `terminosVigentes: false`; llamar a `GET /barberias` o `PATCH /usuarios/yo` responde `TERMINOS_PENDIENTES` 403; al enviar `POST /usuarios/yo/aceptar-terminos` con la versión vigente, recibe `200`, `terminosVigentes: true` y el resto de rutas vuelven a funcionar; con una versión distinta, `DATOS_INVALIDOS` 422.
- E4B.E (foto de perfil, D-56): Dado un usuario autenticado que sube un WebP o JPEG de 2 MB en `PUT /usuarios/yo/foto`, entonces `200` con `urlFoto` y `GET /usuarios/yo` la devuelve; subir una segunda foto elimina la clave anterior; un GIF o archivo de 5 MB + 1 byte responde `DATOS_INVALIDOS` 422; `DELETE /usuarios/yo/foto` responde `204` y `urlFoto` vuelve a `null`.
- E4B.E (RN-CTA-B, bloqueos al eliminar): Dado un propietario ACTIVO de una barbería activa, cuando llama `DELETE /usuarios/yo` con reautenticación válida, entonces `PROPIETARIO_CON_BARBERIA_ACTIVA` 409 y no modifica nada; dado un barbero con una cita `CONFIRMADA` futura asignada, entonces `CUENTA_BARBERO_CON_CITAS` 409; con `confirmacion` distinta de `"ELIMINAR"`, `DATOS_INVALIDOS` 422; con `idToken` emitido hace más de 5 minutos, `REAUTENTICACION_REQUERIDA` 401.
- E4B.E (RN-CTA-C, eliminación exitosa): Dado un cliente con 1 cita futura `CONFIRMADA`, 1 cita pasada `COMPLETADA` con `Pago`, 1 `ListaEspera`, 1 `Favorito`, 1 `Notificacion`, 1 `DispositivoPush` y foto de perfil, cuando hace `DELETE /usuarios/yo` con `confirmacion: "ELIMINAR"` e `idToken` reciente, entonces `204`, su cita futura pasa a `CANCELADA` avisando al barbero, se borran sus listas de espera/dispositivos/notificaciones/favoritas/preferencias/foto, sus sesiones quedan revocadas, `Usuario` queda anonimizado (`activo: false`, `firebaseUid: null`), la cita pasada y su pago se conservan y cualquier petición posterior con su token responde `AUTENTICACION_REQUERIDA` 401; tras el `204`, la app llama a `user.delete()` en Firebase y cierra sesión aunque falle.
- E4B.Q (D-81, acciones de cuenta): Dado `/accion-cuenta?mode=verifyEmail&oobCode=…`, el panel aplica `applyActionCode` con su configuración fija (ignorando `apiKey` y `continueUrl` de la URL), no guarda ni registra el `oobCode`, limpia la query y muestra `"Tu correo quedó verificado. Vuelve a la app y toca 'Ya verifiqué'."`; con `mode=resetPassword` valida con `verifyPasswordResetCode`, exige `esquemaClave` y ejecuta `confirmPasswordReset`; ante `auth/expired-action-code` o `auth/invalid-action-code` indica cómo pedir otro enlace (y solo en `DEV` muestra el código exacto de Firebase); con `mode=verifyAndChangeEmail` aplica `applyActionCode` y muestra `"Tu correo quedó cambiado. Vuelve a la app y toca «Ya lo confirmé»."` (D-139); con `recoverEmail` muestra `"Este enlace no se puede usar aquí"` sin llamar a Firebase.
- E4B.Q (D-81, autocomprobación): En «Verifica tu correo», al volver al primer plano en la app (`AppState` → `active`) o a la pestaña en el panel (`focus` / `visibilitychange`), comprueba automáticamente con `reload` + `getIdToken(true)` respetando un mínimo de 5 segundos entre intentos, entra si ya está verificado y permanece en silencio si todavía no lo está.
- E4B.Q (D-81, correos desde la API): Dado un ID token válido con `correoVerificado: false`, `POST /autenticacion/correo-verificacion` responde `204` inmediatamente y envía en segundo plano el correo HTML+texto en español hacia `URL_PANEL/accion-cuenta?mode=verifyEmail&oobCode=…` usando destinatario y nombre del token (escapados contra HTML/enlaces), sin registrar `oobCode`, enlace ni correo; con `correoVerificado: true` responde `204` sin enviar; con token inválido responde `401`; superando 1/min o 5/h responde `429`. Dado `{ correo }`, `POST /autenticacion/recuperar-clave` responde siempre `202` `{ datos: { enviado: true } }` exista o no la cuenta y genera/envía en segundo plano hacia `URL_PANEL/accion-cuenta?mode=resetPassword&oobCode=…`, aplicando 1/min y 5/h por correo (`429`).

## Pruebas
- Casos PO: §15.1 no asigna ninguno; se verifica con aceptación, RNF-04 y RNF-06.
- Por regla: una prueba por cada validación de §11.4, incluidos sus límites; RN-CTA-A (aceptar, cambio de versión y bloqueo 403 con lista blanca), RN-CTA-B (bloqueos propietario y barbero), RN-CTA-C (anonimización, borrado auxiliar, aviso a barberos y preservación de citas/pagos/auditoría).

## Fuera de alcance
- Invitar y gestionar personal (ADM-04), consentimiento del asesor (RN-28), publicación de barberías (ADM-13), cambio de correo e ingreso de barberos con código.

## Dudas
Ninguna abierta (todas resueltas en D-53 y D-56). Los datos del titular entre `[corchetes]` en `docs/especificaciones/legal-lopdp.md` los completará el usuario antes de publicar.

## Referencias
D-40, D-53, D-56, D-81, D-139; `docs/especificaciones/legal-lopdp.md`; DERCAS §2.3, §2.5, §3.1, §5.2, §5.3 (CU-20), §6, §9.1, §9.2, §10.1, §10.2, §11.1, §11.4, §11.6, §14.2, §15.1, Anexo B.

