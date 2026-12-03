# Especificación: notificaciones

## Propósito
Registrar el token push del dispositivo, avisar por push al cliente y al barbero cuando una cita se crea o se cancela, y enviar recordatorios automáticos 24 h y 1 h antes junto con el vencimiento de anticipos (D-21, D-22, D-51).

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| NOT-01 | Enviar recordatorios push 24 horas y 1 hora antes de cada cita confirmada (D-22, D-51) | Debe |
| NOT-02 | Avisar por push al cliente y al barbero cuando una cita se crea o se cancela (esta etapa; otros cambios de estado, después) | Debe |
| NOT-03 | Registrar y renovar el token de notificaciones del dispositivo al iniciar sesión, y borrarlo al cerrarla | Debe |

## Reglas aplicables
RN-NOT-A y RN-NOT-B (D-30), RN-34 y RN-AGE-A (vencimiento de anticipos y foto de referencia), D-22 y D-51. Ver docs/reglas.md.

## Modelo
Referencia: DERCAS §9.2 (no tiene DispositivoPush: se agrega por D-30). Todas las tablas incluyen `creadoEn` y `actualizadoEn` (§9.1).
- DispositivoPush (D-30): id, usuarioId, token (único, hasta 200), plataforma (ANDROID, IOS), activo, ultimoUsoEn. Un token pertenece a un solo usuario: si otro usuario lo registra en el mismo teléfono, la fila pasa a él.
- Cita (ampliación D-51): agrega `recordatorio24hEnviadoEn` y `recordatorio1hEnviadoEn` (`timestamptz(3)` nulas), más índices `(estado, iniciaEn)` y `(estado, anticipoVenceEn)` para los dos trabajos periódicos.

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
- Cita creada (POST /citas y POST /barberias/:id/citas, cualquier estado inicial): aviso al barbero de la cita y, si tiene `clienteId`, al cliente.
- Cita cancelada (PATCH /citas/:id/cancelar y cancelación del sistema por anticipo vencido, RN-34): aviso al cliente y al barbero, excepto a quien canceló (`canceladaPorId`); el sistema no excluye a nadie.
- Destinos: todos los DispositivoPush activos del usuario. El barbero se alcanza por PerfilBarbero → Membresia → Usuario.
- Se envía después de confirmar la transacción de la cita. Un fallo del envío se registra en el log y nunca revierte ni retrasa la respuesta (se llama sin esperar el resultado).
- `datos` = `{ tipo: "CITA_CREADA" | "CITA_CANCELADA" | "RECORDATORIO_CITA", citaId }`; no lleva teléfono, correo ni notas. Texto en español, fecha y hora en la zona horaria de la barbería: "Nueva cita: Corte clásico, mar 3 dic, 10:00" y "Cita cancelada: Corte clásico, mar 3 dic, 10:00".
- Al tocar el aviso, el cliente abre el detalle de la cita con `citaId`; si ya no es accesible, NO_ENCONTRADO. El barbero abre su agenda.

Recordatorios (NOT-01, D-22, D-51):
- Un solo trabajo periódico `recordar-citas` en `pg-boss` cada minuto (cron `* * * * *` en UTC) llama a la función pura `recordarCitas()`, sin programar ni cancelar trabajos por cita. Si la API estuvo apagada, se pone al día sola en la siguiente ejecución.
- Citas elegibles: estado `CONFIRMADA`, `clienteId` no nulo e `iniciaEn > ahora` (según `reloj.ahora()`):
  - 24 h: `iniciaEn - ahora <= 24 h`, `iniciaEn - ahora > 1 h`, `iniciaEn - creadoEn >= 24 h` y `recordatorio24hEnviadoEn` nulo.
  - 1 h: `iniciaEn - ahora <= 1 h`, `iniciaEn - creadoEn > 1 h` y `recordatorio1hEnviadoEn` nulo.
- Estados distintos de `CONFIRMADA`, citas ya iniciadas o manuales (`clienteId` nulo) no reciben recordatorios. Si una cita se cancela o cambia de estado antes del aviso, deja de cumplir el filtro. Una cita creada con menos de 24 h de anticipación no recibe el de 24 h; una creada con 1 h o menos no recibe ninguno.
- Sin duplicados (también ante reinicios o ejecuciones simultáneas): antes de enviar, marca atómicamente el campo con `updateMany` condicionado a `{ id, estado: "CONFIRMADA", recordatorioXEnviadoEn: null }` (sin `FOR UPDATE` durante el envío) y envía solo si `count === 1`. Un fallo en una cita se registra en el log y no impide procesar las demás.
- Destinatario: solo el cliente, en todos sus `DispositivoPush` activos (nunca al barbero ni al propietario).
- Zona horaria, texto y `datos`: los umbrales se calculan con instantes UTC (`reloj.ahora()`); la fecha y hora visibles se formatean en `Barberia.zonaHoraria` (por defecto `America/Guayaquil`).
  - `titulo`: `"Recordatorio de cita"` (24 h) y `"Tu cita es pronto"` (1 h).
  - `cuerpo` (ambos): `"<servicio> en <barberia>, <fechaLocal>"` (ej. `"Corte clásico en Barbería Centro, jue 4 dic, 10:00"`).
  - `datos`: `{ tipo: "RECORDATORIO_CITA", citaId }`; solo `tipo` y `citaId`.
- Fallo de envío (RN-NOT-A): usa `EnvioNotificaciones`. Un fallo se registra en el log (sin tokens) y ese recordatorio no se reintenta (mejor uno de menos que uno repetido); nunca altera el estado ni los demás datos de la cita. Los tokens `DeviceNotRegistered` quedan `activo` falso.

Trabajo `vencerAnticipos` (RN-34, RN-AGE-A, PAG-06, D-22):
- Trabajo periódico `vencer-anticipos` en `pg-boss` cada minuto (cron `* * * * *` en UTC) que llama a la función pura `vencerAnticipos()`.
- Reutiliza `cancelarVencidas` de `reservas` (sin filtro de barberos) en una transacción `READ COMMITTED`: pasa a `CANCELADA` todas las `PENDIENTE` con `anticipoVenceEn < ahora` (ocupa hasta `anticipoVenceEn` inclusive), con `canceladaPorId` nulo, `canceladaEn = ahora`, `motivoCancelacion = "Anticipo vencido"`, `archivoFotoReferencia = null` y `RegistroAuditoria` (`accion: "ANTICIPO_VENCIDO"`, `actorId: null`).
- Tras el commit: elimina del almacén las fotos de referencia liberadas (`eliminarFotosReferencia`, RN-AGE-A) y llama a `avisarCita("CITA_CANCELADA", id)` (avisa al cliente y al barbero asignado; el sistema no excluye a nadie, RN-NOT-B). Si `POST /citas` u otra ejecución la canceló antes, la actualización condicionada evita duplicar auditoría o avisos.
- Cola (`pg-boss`): crea sus tablas en el esquema `pgboss` de la misma base PostgreSQL; no arranca en pruebas (`NODE_ENV=test`). Si no puede arrancar en desarrollo, registra el error y la API sigue funcionando; ante `SIGINT`/`SIGTERM` detiene con `boss.stop({ graceful: true })`. Si un worker lanza error (ej. deadlock `40P01`), lo registra y termina limpio para reintentar al minuto siguiente.

## API
Prefijo /api/v1. Pub = cualquier usuario autenticado.
| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| PUT | /usuarios/yo/token-push (NOT-03, D-30) | Pub | 204 |
| DELETE | /usuarios/yo/token-push (NOT-03, D-30) | Pub | 204 |

## Errores
DATOS_INVALIDOS, AUTENTICACION_REQUERIDA. Sin errores nuevos: los avisos no devuelven error al cliente. Ver docs/errores.md.

## Pantallas
Tomadas de docs/pantallas.md. No hay pantalla nueva: el permiso y el registro ocurren al iniciar sesión, y el aviso abre una existente.

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Detalle de cita (cliente) | 11:387 | (cliente)/citas/[id] |
| Detalle de cita iniciada o futura (barbero) | 15:903, 15:948 | (barbero)/citas/[id] |
| Perfil (cierra sesión y borra el token) | 11:579, 16:1052 | (cliente)/perfil, (barbero)/perfil |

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
- NOT-02: Dada una cita PENDIENTE cuyo anticipo vence (RN-34), cuando el proceso la cancela, entonces se avisa al cliente y al barbero.
- NOT-02: Dado un usuario sin dispositivos o con EnvioNotificaciones lanzando un error, cuando se crea o cancela una cita, entonces la respuesta es la misma (201 o 200) y la cita queda guardada.
- NOT-02: Dado un token que Expo marca `DeviceNotRegistered`, cuando se envía un aviso, entonces ese DispositivoPush queda `activo` falso.
- NOT-02: Dado un aviso, cuando se inspecta su `datos`, entonces solo tiene `tipo` y `citaId`.
- NOT-01: Dada una cita CONFIRMADA con clienteId creada 30 h antes de su inicio (jue 4 dic 10:00 `America/Guayaquil`, 15:00 UTC), cuando faltan 24 h exactas y se ejecuta `recordarCitas()`, entonces el cliente recibe un aviso con `titulo: "Recordatorio de cita"`, `cuerpo: "Corte clásico en Barbería Centro, jue 4 dic, 10:00"`, `datos: { tipo: "RECORDATORIO_CITA", citaId }` (solo esas dos claves, sin teléfono, correo ni notas), `recordatorio24hEnviadoEn` queda en `ahora`, y el barbero no recibe aviso.
- NOT-01: Dada una cita CONFIRMADA creada más de 1 h antes de su inicio, cuando falta 1 h (o menos, con `iniciaEn > ahora`) y se ejecuta `recordarCitas()`, entonces el cliente recibe `titulo: "Tu cita es pronto"`, `cuerpo: "<servicio> en <barberia>, <fechaLocal>"`, `datos: { tipo: "RECORDATORIO_CITA", citaId }`, y `recordatorio1hEnviadoEn` queda en `ahora`.
- NOT-01: Dada una cita CONFIRMADA creada 30 h antes con ambos campos nulos cuando ya falta 1 h exactas (API apagada), al ejecutar `recordarCitas()` solo se envía el de 1 h (`"Tu cita es pronto"`) y `recordatorio24hEnviadoEn` sigue nulo.
- NOT-01: Dada una cita creada 23 h antes de su inicio, cuando faltan 20 h no se envía el de 24 h y cuando falta 1 h sí se envía el de 1 h; creada 1 h exactas o 45 min antes, no se envía ninguno.
- NOT-01: Dadas citas PENDIENTE, CANCELADA, COMPLETADA o AUSENTE, una CONFIRMADA ya iniciada (`iniciaEn <= ahora`) o manual (`clienteId` nulo), cuando se ejecuta `recordarCitas()`, entonces no se envía ningún aviso.
- NOT-01: Dada una cita elegible para 24 h (o 1 h), cuando `recordarCitas()` se ejecuta dos veces seguidas o en paralelo, entonces `EnvioNotificaciones` recibe un solo aviso.
- NOT-01, RN-NOT-A: Dado `EnvioNotificaciones` fallando o devolviendo `DeviceNotRegistered`, cuando se ejecuta `recordarCitas()`, entonces no lanza error, registra el fallo, la cita sigue CONFIRMADA con `recordatorioXEnviadoEn` marcado (no se reintenta), las demás citas se procesan igual y el token inválido queda `activo` falso.
- RN-34: Dada una PENDIENTE con `anticipoVenceEn < ahora` (con foto de referencia) y otra con `anticipoVenceEn >= ahora`, cuando se ejecuta `vencerAnticipos()`, entonces la vencida pasa a CANCELADA (`"Anticipo vencido"`, `canceladaPorId` nulo, `archivoFotoReferencia` nulo), se audita (`ANTICIPO_VENCIDO`), se borra su foto y se avisa `CITA_CANCELADA` al cliente y al barbero; la vigente y las CONFIRMADA no cambian; repetir `vencerAnticipos()` no duplica nada.

## Pruebas
- Casos PO: §15.1 no asigna ninguno; se verifica con los criterios de aceptación.
- Por regla: aislamiento (un usuario no borra ni lee tokens ajenos); avisos con la implementación en memoria; envío posterior al commit; funciones puras `recordarCitas` y `vencerAnticipos` sin arrancar `pg-boss` (D-22), con `creadoEn` explícito y `fijarAhora`.

## Fuera de alcance
- Lista de espera (NOT-04), "ya toca tu corte" (NOT-05), WhatsApp (NOT-06) y preferencias (NOT-07). Avisos de otros cambios de estado (confirmada, completada, ausente) y push al panel web.

## Dudas
Ninguna abierta. Decidido (D-30 y D-51):
1. Entidad DispositivoPush y endpoints PUT y DELETE /usuarios/yo/token-push: D-30.
2. RN-NOT-A y RN-NOT-B quedan en docs/reglas.md (D-30). Errores nuevos: ninguno.
3. Máximo 10 dispositivos por usuario (D-30); formato de fecha "mar 3 dic": decidido, lo más simple.
4. Cancelación por el propietario: se avisa al cliente y al barbero asignado (D-30).
5. Cita PENDIENTE por anticipo: avisa al crearse como las demás; se revisa en la etapa 5 (D-30).
6. Recordatorios periódicos (`recordar-citas`), solo al cliente en CONFIRMADA, columnas de envío y textos neutros: D-51.

## Referencias
DERCAS §3.10, §8.7, §9.2, §10.2, §14.4, D-21, D-22, D-29, D-30, D-51. Interfaz como EnvioCorreo en docs/especificaciones/autenticacion.md.
