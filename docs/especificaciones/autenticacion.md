# Especificación: autenticacion

## Propósito
Identificar a los usuarios con Firebase Authentication y canjear su ID token por la sesión de la API (D-40), gestionar sesiones, perfil e invitaciones, y permitir registrar una barbería.

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| AUT-01, AUT-02 | Registrarse e iniciar sesión con Firebase (correo y contraseña o Google) y canjear el ID token por los tokens de la API; rol cliente por defecto (D-40) | Debe |
| AUT-03 | Cerrar sesión invalidando el token de renovación del dispositivo y borrando la sesión local | Debe |
| AUT-04 | Renovar el token de acceso con el de renovación, sin pedir la contraseña | Debe |
| AUT-05 | Ver y editar nombre y teléfono; el correo no se cambia en el MVP | Debería |
| AUT-06 | Retirado: la contraseña vive en Firebase (D-40) | — |
| AUT-07 | Recuperar la contraseña con sendPasswordResetEmail de Firebase, sin endpoint (D-40) | Podría |
| AUT-08 | Consultar las membresías tras iniciar sesión y mostrar la interfaz del rol | Debe |
| AUT-09 | Elegir la barbería activa si el usuario pertenece a varias | Debería |
| AUT-10 | Registrar una barbería nueva y quedar como su propietario | Debe |

## Reglas aplicables
Ninguna RN: §15.1 traza este módulo a las validaciones de §11.4 (ver Modelo). Ver docs/reglas.md.

## Modelo
Referencia: DERCAS §9.2. Todas las tablas incluyen `creadoEn` y `actualizadoEn` (§9.1).
- Usuario: id, nombre, correo, telefono (opcional, D-40), firebaseUid (único y opcional, D-40), claveHash (opcional y sin uso desde D-40; nunca se expone), activo, consentimientoIaEn.
- TokenRenovacion: id, usuarioId, tokenHash, expiraEn, revocadoEn, dispositivo. Cada fila es una sesión: cada inicio o registro crea una, y cerrar sesión recibe el token de renovación y revoca solo esa fila. `dispositivo` es texto opcional (máximo 100) que envía la app, solo informativo (D-04).
- CodigoRecuperacion (D-01): se retira con D-40 (T1.30).
- Membresia: usuarioId y barberiaId (par único), rol (PROPIETARIO, BARBERO), estado (INVITADO, ACTIVO, INACTIVO). El cliente no necesita membresía (§2.3). Al aceptar la invitación se crea PerfilBarbero (CU-20). Al rechazarla pasa a INACTIVO; solo se responde una membresía en INVITADO, y reinvitar devuelve esa misma fila a INVITADO (D-06).

Acceso con Firebase, POST /autenticacion/firebase (D-40):
- Cuerpo `{ idToken, dispositivo? }`; `idToken` texto no vacío de hasta 4096 caracteres; campo extra → DATOS_INVALIDOS. Responde 200 `{ datos: { tokenAcceso, tokenRenovacion, usuario: { id, nombre, correo, telefono, perfilCompleto } } }` y crea un TokenRenovacion como cualquier sesión.
- Verifica con firebase-admin `verifyIdToken` y solo el projectId (`FIREBASE_PROYECTO_ID`), sin cuenta de servicio. Token mal formado, de otro proyecto, vencido o revocado: AUTENTICACION_REQUERIDA 401 sin distinguir la causa (D-02). Sin `email` o con `email_verified` falso: CORREO_NO_VERIFICADO 403.
- Orden: buscar por `firebaseUid` (`sub`); si no, vincular por correo en minúsculas con un usuario sin `firebaseUid` (guarda el uid); si ese correo ya tiene otro `firebaseUid`, CORREO_REGISTRADO 409; si no existe, crear el usuario (nombre del token o parte local del correo, recortado a 80 y con mínimo 2 caracteres; teléfono nulo). Usuario inactivo: AUTENTICACION_REQUERIDA 401 (D-05). Dos canjes simultáneos del mismo usuario nuevo crean un solo usuario.
- Límite de canjes por IP (D-15) con DEMASIADAS_SOLICITUDES, contando todas las solicitudes; valor en la configuración Zod.
- Nunca se registra el ID token ni su contenido en logs ni auditoría.
- Cliente: la app y el panel inician sesión con Firebase (correo y contraseña, o Google), piden el ID token, lo canjean y cierran la sesión de Firebase; la sesión es solo la de la API. Con correo sin verificar, la app envía sendEmailVerification y muestra "Verifica tu correo". Con `perfilCompleto` falso, muestra "Completa tu perfil" (nombre y teléfono con PATCH /usuarios/yo) antes de entrar. Recuperar la clave usa sendPasswordResetEmail.

Sesiones (§11.4):
- El canje de Firebase devuelve los mismos tokens que antes el inicio de sesión (D-40).
- Token de acceso: JWT de 15 minutos con el identificador del usuario (D-03).
- Token de renovación: 30 días, guardado como hash y revocable por dispositivo; se rota en cada renovación y el anterior queda revocado (D-03).
- Renovar con un token vencido, revocado o inexistente responde AUTENTICACION_REQUERIDA (401) sin distinguir la causa; TOKEN_VENCIDO es solo para el token de acceso (D-02).
- En el teléfono: expo-secure-store. Transporte: solo HTTPS fuera del entorno local de desarrollo.
- Los límites de inicio de sesión y de registro con clave propia (D-03, D-16) se retiran con D-40; queda el límite del canje.
- Las duraciones y límites van en la configuración validada con Zod (D-03).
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
- Teléfono: se quitan espacios, guiones, puntos y paréntesis; 09XXXXXXXX se guarda como +5939XXXXXXXX, y cualquier otro número de 7 a 15 dígitos (con + opcional) se guarda tal cual.

Inicio de sesión con clave propia (D-16): retirado (D-40).

Renovar y cerrar sesión (D-17):
- Renovar: `{ tokenRenovacion }` responde 200 `{ datos: { tokenAcceso, tokenRenovacion } }`. Revoca la fila anterior solo si sigue vigente y crea otra con el mismo `dispositivo` y 30 días desde la renovación; de dos renovaciones simultáneas solo una gana.
- Cerrar sesión: con el token de acceso y `{ tokenRenovacion }`, revoca esa fila si es del usuario y responde 204; también 204, sin cambios, si ya estaba revocada, no existe o es de otro usuario.
- No hay detección de reutilización de un token revocado en el MVP.
- Cliente (T1.10 y el panel): una sola renovación a la vez; las solicitudes que reciben TOKEN_VENCIDO mientras tanto esperan esa renovación. Solo AUTENTICACION_REQUERIDA borra la sesión local; un error de red o un 500 no la borra.

Perfil y membresías (D-18):
- GET /usuarios/yo: `{ datos: { id, nombre, correo, telefono, perfilCompleto, consentimientoIaEn, membresias: [{ id, rol, barberoId, puedeEditarHorario, barberia: { id, nombre } }] } }`. Solo membresías ACTIVO de barberías activas, por nombre de barbería; `barberoId` es el PerfilBarbero o null. `puedeEditarHorario` es el booleano del PerfilBarbero (lo cambia el propietario, ADM-12) o null si el rol no es BARBERO; la app lo usa en Mi disponibilidad (79:1206, 79:1274; bloquear día completo) y el panel. Se lee en cada petición, sin guardarlo en el token. Amplía D-18 y el contrato común.
- `contextoBarberia`: barbería del parámetro `:id`, con membresía ACTIVO en una barbería activa; si no, NO_ENCONTRADO 404 (también con un id que no es UUID).
- `autenticar`: un usuario inexistente o inactivo responde AUTENTICACION_REQUERIDA 401 aunque su token sea válido (D-05).

Registrar barbería, POST /barberias (AUT-10, D-13, D-07):
- Cuerpo `{ nombre, direccion, telefono, descripcion? }`; campo extra → DATOS_INVALIDOS. `nombre` 3 a 80; `direccion` 3 a 200; `telefono` con la validación y normalización de Usuario; `descripcion` hasta 500 (vacía se guarda null); ninguno con caracteres de control. Reglas y zona horaria quedan en sus valores por defecto; se editan con PATCH /barberias/:id (ADM).
- En una sola transacción crea Barberia (`activo` verdadero, `publicada` falso: D-07) y Membresia del usuario autenticado con rol PROPIETARIO y estado ACTIVO. Un usuario puede registrar varias barberías; sin límite ni unicidad de nombre.
- 201 `{ datos: { id, nombre, descripcion, direccion, telefono, publicada, activo, membresia: { id, rol, estado } } }`. La barbería no aparece en el listado público (GET /barberias) hasta cumplir D-07.
- Errores: DATOS_INVALIDOS, AUTENTICACION_REQUERIDA. El cliente vuelve a pedir GET /usuarios/yo para ver la membresía nueva.

Editar perfil, PATCH /usuarios/yo (AUT-05):
- Cuerpo `{ nombre?, telefono? }` con al menos uno; vacío o con un campo extra (también `correo`, que no cambia en el MVP) → DATOS_INVALIDOS. Mismas validaciones y normalización del registro. Responde 200 `{ datos: { id, nombre, correo, telefono } }`.

Invitaciones, GET /invitaciones/mias y PATCH /invitaciones/:id (ADM-04, CU-20, D-06, D-45; Pub):
- `<invitacion>`: `{ id, rol, estado, barberia: { id, nombre } }`; `id` es el de la Membresia.
- GET: 200 `{ datos: [<invitacion>] }` con las membresías del usuario autenticado en estado INVITADO de barberías activas, por nombre de barbería; sin invitaciones, `[]`. Sin paginación (pocas por usuario) ni parámetros.
- PATCH: cuerpo `{ respuesta }` con `respuesta` `"ACEPTAR"` o `"RECHAZAR"`; otro valor, ausente o un campo extra → DATOS_INVALIDOS. Un `:id` que no es UUID también.
- Solo el usuario invitado responde: una Membresia de otro usuario, inexistente, que no está en INVITADO (ya aceptada, rechazada, cancelada por el propietario o INACTIVO) o de una barbería inactiva da NO_ENCONTRADO 404, sin revelar cuál (D-06). Sin token, AUTENTICACION_REQUERIDA.
- ACEPTAR: en una transacción, la membresía pasa a ACTIVO, se crea su PerfilBarbero (`nombreVisible` = nombre del usuario, `puedeEditarHorario` falso, sin servicios) o se reutiliza el existente si el usuario ya fue barbero ahí, y se recalcula `publicada` (administracion.md, D-07). RECHAZAR: pasa a INACTIVO; no crea nada ni recalcula. El propietario puede reinvitar (D-06). Dos respuestas simultáneas: solo una gana, la otra recibe NO_ENCONTRADO. Ambas se auditan.
- 200 `{ datos: { id, rol, estado, barberia: { id, nombre }, barberoId } }` con el estado nuevo; `barberoId` es el PerfilBarbero al aceptar y null al rechazar. El cliente vuelve a pedir GET /usuarios/yo para ver la membresía y su `puedeEditarHorario`.

Cambiar contraseña (AUT-06) y recuperar contraseña con código (AUT-07, D-01): retirados (D-40). La recuperación usa sendPasswordResetEmail de Firebase, sin endpoint de la API.

Barbería activa (AUT-09): no hay endpoint nuevo ni estado en la API. GET /usuarios/yo ya entrega las membresías ACTIVO (D-18) y `contextoBarberia` verifica la barbería por el `:id` de cada ruta, por lo que la API no guarda "barbería activa". La app (solo cliente y barbero) y el panel eligen y recuerdan localmente la membresía activa (id de membresía, en expo-secure-store; en el panel, localStorage): con una sola se selecciona sola; con varias se ofrece Cambiar de barbería o rol; si la guardada ya no aparece tras volver a pedir /usuarios/yo, se usa la primera por nombre o el rol cliente. Las rutas con `:id` usan el `barberiaId` de la elegida.

## API
Prefijo /api/v1. Pública = sin sesión; Pub = cualquier usuario autenticado.
| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| POST | /autenticacion/firebase (D-40) | Pública | 200 |
| POST | /autenticacion/renovar | Pública | 200 |
| POST | /autenticacion/cerrar-sesion | Pub | 204 |
| GET | /usuarios/yo | Pub | 200 |
| PATCH | /usuarios/yo | Pub | 200 |
| GET | /invitaciones/mias | Pub | 200 |
| PATCH | /invitaciones/:id | Pub | 200 |
| POST | /barberias (AUT-10; §10.2 Administración) | Pub | 201 |

## Errores
DATOS_INVALIDOS, AUTENTICACION_REQUERIDA, TOKEN_VENCIDO, CORREO_REGISTRADO, CORREO_NO_VERIFICADO (D-40), DEMASIADAS_SOLICITUDES, NO_ENCONTRADO. CREDENCIALES_INVALIDAS y CODIGO_INVALIDO quedan sin uso (D-40). Ver docs/errores.md.

## Pantallas
Tomadas de docs/pantallas.md. Las variantes son estados de la misma ruta.

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Bienvenida (con "Continuar con Google", D-40) | 54:18 | (autenticacion)/bienvenida |
| Inicio de sesión (credenciales inválidas 67:201, demasiados intentos 67:251) | 67:172 | (autenticacion)/iniciar-sesion |
| Registro (con errores 67:324) | 67:286 | (autenticacion)/registro |
| Recuperar clave, Verifica tu correo y Completa tu perfil (D-40) | hueco, sin nodo | (autenticacion)/recuperar-clave, (autenticacion)/verificar-correo, (autenticacion)/completar-perfil |
| Perfil del cliente | 11:579 | (cliente)/perfil |
| Perfil del barbero | 16:1052 | (barbero)/perfil |
| Perfil del propietario (panel web, D-10) | 19:1482 | /perfil |
| Editar perfil | 11:667 | (cliente)/perfil/editar |
| Invitaciones | 22:1871 | (cliente)/perfil/invitaciones |
| Cambiar de barbería o rol | 22:1886 | (cliente)/perfil/cambiar-rol |
| Registrar barbería (panel web, D-13) | 22:1922 | /registrar-barberia |

Editar perfil, Invitaciones y Cambiar de barbería o rol se reutilizan en (barbero) (§10.5). El propietario entra por el panel web, que tiene su propio inicio de sesión, registro, elección de barbería y perfil (D-10, D-12, D-13; rutas en docs/pantallas.md); en la app ve un aviso para ir al panel. Recuperar la contraseña, Verifica tu correo y Completa tu perfil no tienen nodo: se arman con los componentes App 2.0 existentes (D-40).

## Criterios de aceptación
- D-40: Dado un ID token válido con `email_verified` verdadero de un correo nuevo, cuando POST /autenticacion/firebase, entonces 200 con los tokens, un usuario nuevo con ese `firebaseUid`, teléfono nulo y `perfilCompleto` falso; repetirlo no crea otro usuario.
- D-40: Dado un usuario existente con ese correo y sin `firebaseUid`, cuando canjea un token verificado, entonces queda vinculado y conserva su id, citas y membresías; con el correo sin verificar, CORREO_NO_VERIFICADO 403 y no se vincula ni se crea nada.
- D-40: Dado un token mal formado, vencido o de otro proyecto (verifyIdToken simulado), entonces AUTENTICACION_REQUERIDA 401; un usuario inactivo recibe la misma respuesta; sin `idToken` o con un campo extra, DATOS_INVALIDOS.
- D-40: Dado un correo ya vinculado con otro `firebaseUid`, cuando canjea, entonces CORREO_REGISTRADO 409.
- D-40: Dado el límite de canjes por IP, cuando llega la solicitud siguiente, entonces DEMASIADAS_SOLICITUDES 429.
- HU-AUT-02: Dado un canje correcto, cuando entra, entonces llega a la pantalla de su rol, o a Completa tu perfil si falta el teléfono.
- HU-AUT-02: Dada una sesión vigente, cuando reabre la app, entonces sigue dentro.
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

## Pruebas
- Casos PO: §15.1 no asigna ninguno; se verifica con aceptación, RNF-04 y RNF-06.
- Por regla: sin RN; una prueba por cada validación de §11.4, incluidos sus límites.

## Fuera de alcance
- Invitar y gestionar personal (ADM-04), consentimiento del asesor (RN-28) y publicación de barberías (ADM-13). Regla de publicación, que aplica la Fase 2: barbería activa con al menos un servicio activo, un día con HorarioAtencion y un barbero ACTIVO que ofrezca un servicio activo; al registrarla nace sin publicar (D-07).

## Referencias
D-40; DERCAS §2.3, §2.5, §3.1, §5.2, §5.3 (CU-20), §6, §9.1, §9.2, §10.1, §10.2, §11.1, §11.4, §14.2, §15.1, Anexo B.

