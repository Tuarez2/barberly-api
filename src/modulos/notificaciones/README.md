# Módulo notificaciones

Token push del dispositivo, avisos push de citas, recordatorios automáticos y lista de espera (T2.14, T4.9, T4.10, D-21, D-22, D-30, D-51, D-52). Especificación: `docs/especificaciones/notificaciones.md`.

## Endpoints

| Método | Ruta                                                       | Rol | Éxito     | Errores                                                                                                                                                                                                             | Tarea  |
| ------ | ---------------------------------------------------------- | --- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| PUT    | /api/v1/usuarios/yo/token-push                             | Pub | 204       | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                                                                 | T2.14  |
| DELETE | /api/v1/usuarios/yo/token-push                             | Pub | 204       | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                                                                 | T2.14  |
| POST   | /api/v1/barberias/:id/lista-espera                         | Pub | 201 / 200 | DATOS_INVALIDOS 422, NO_ENCONTRADO 404, RECURSO_INACTIVO 409, SERVICIO_NO_OFRECIDO 422, HORARIO_PASADO 422, FECHA_DEMASIADO_LEJANA 422, FUERA_DE_HORARIO 422, LIMITE_LISTA_ESPERA 409, HAY_HORARIOS_DISPONIBLES 409 | T4.10  |
| GET    | /api/v1/lista-espera/mias                                  | Pub | 200       | AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                                                                                      | T4.10  |
| DELETE | /api/v1/lista-espera/:id                                   | Pub | 204       | AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401, NO_ENCONTRADO 404                                                                                                                                                   | T4.10  |
| GET    | /api/v1/notificaciones                                     | Pub | 200       | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                                                                 | T8.9   |
| PATCH  | /api/v1/notificaciones/leidas                              | Pub | 204       | AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                                                                                      | T8.9   |
| PATCH  | /api/v1/notificaciones/:id/leida                           | Pub | 200       | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401, NO_ENCONTRADO 404                                                                                                                              | T8.9   |
| GET    | /api/v1/barberias/:id/notificaciones                       | P   | 200       | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401, ACCESO_DENEGADO 403, NO_ENCONTRADO 404                                                                                                         | T10.43 |
| PATCH  | /api/v1/barberias/:id/notificaciones/leidas                | P   | 204       | AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401, ACCESO_DENEGADO 403, NO_ENCONTRADO 404                                                                                                                              | T10.43 |
| PATCH  | /api/v1/barberias/:id/notificaciones/:notificacionId/leida | P   | 200       | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401, ACCESO_DENEGADO 403, NO_ENCONTRADO 404                                                                                                         | T10.43 |
| GET    | /api/v1/usuarios/yo/preferencias-notificaciones            | Pub | 200       | AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                                                                                      | T8.11  |
| PATCH  | /api/v1/usuarios/yo/preferencias-notificaciones            | Pub | 200       | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                                                                 | T8.11  |

Las rutas viven en `rutas.ts` de este módulo y se montan en `/usuarios` junto a las de `autenticacion` (no se pisan).

### PUT /usuarios/yo/token-push (NOT-03)

Cuerpo sin campos extra: `{ "token": "ExponentPushToken[abc]", "plataforma": "ANDROID" }`.

- `token`: `ExponentPushToken[...]` o `ExpoPushToken[...]`, hasta 200 caracteres. `plataforma`: `ANDROID` o `IOS`.
- Upsert por `token`: lo crea o lo reasigna al usuario que lo registra, con `activo` verdadero y `ultimoUsoEn` ahora. Repetirlo no crea otra fila.
- Máximo 10 dispositivos activos por usuario: al pasar de 10 se desactiva el de `ultimoUsoEn` más antiguo (nunca el recién registrado). De los inactivos se conservan los 10 de uso más reciente; el resto se borra.

### DELETE /usuarios/yo/token-push (NOT-03)

Cuerpo `{ "token": "ExponentPushToken[abc]" }`. Borra la fila si es del usuario; con un token ajeno o inexistente responde 204 sin cambios.

## Avisos (NOT-02)

Los nuevos avisos de cita llevan el evento en el título y los datos de la reserva en el cuerpo. Las notificaciones guardadas conservan el texto que recibieron y siguen la retención de 60 días.

`avisarCita(tipo, citaId)` de `servicio.ts`, llamado por `reservas` después del commit y sin esperar (RN-NOT-A):

- `CITA_CREADA` (POST /citas): al barbero (PerfilBarbero → Membresia → Usuario) y al cliente.
- `CITA_CANCELADA` (PATCH /citas/:id/cancelar y la PENDIENTE vencida que cancela POST /citas, RN-34): al cliente y al barbero, menos quien canceló (`canceladaPorId`, RN-NOT-B); el sistema no excluye a nadie.
- Un envío por usuario a todos sus dispositivos activos. Texto con la fecha en la zona horaria de la barbería: `Nueva cita: Corte clásico, mar 8 dic, 10:00`. `datos` = `{ tipo, citaId }`.
- E4B.L: el push (no la fila guardada) suma `notificacionId`, el id de la fila de la bandeja del destinatario, para que la app la marque leída al tocarlo; si la fila no se pudo guardar, sale sin él. Las filas del panel (`barberiaId`, D-84) no lo suman: la app no puede marcarlas. `avisosA()` del doble de pruebas lo quita; los envíos capturados lo conservan.
- Los tokens que Expo responde `DeviceNotRegistered` quedan `activo` falso. Un fallo solo va al log, sin tokens.

`EnvioNotificaciones` (`src/compartido/envio-notificaciones.ts`): controlado por `ENVIO_PUSH` (`memoria` o `expo`; por defecto `memoria` fuera de producción y `expo` en producción).

- `ENVIO_PUSH=expo`: envía siempre a Expo Push Service (lotes de 100), incluso en desarrollo para recibir avisos reales en el teléfono. `EXPO_ACCESS_TOKEN` es opcional: si viene definido, se envía en la cabecera `Authorization`; si no, se envía sin ella (Expo solo exige el token cuando se activa la seguridad reforzada de push en el panel de Expo).
- `ENVIO_PUSH=memoria`: guarda los últimos 100 avisos en memoria (sin tokens) y los registra en el log.

Las pruebas reemplazan `EnvioNotificaciones` con el doble de `src/pruebas/envio-notificaciones.ts`.

## Tareas programadas (T4.9, NOT-01, RN-34, D-22, D-51)

Viven en `src/tareas/` y se ejecutan cada minuto (cron `* * * * *`, UTC) mediante `pg-boss` sobre la misma base PostgreSQL (esquema `pgboss`). En `NODE_ENV=test` la cola no se arranca y las funciones puras se prueban directamente.

- `recordarCitas()` (`cola: recordar-citas`, `src/tareas/recordar-citas.ts`): busca citas `CONFIRMADA` con `clienteId` e `iniciaEn > ahora` y envía recordatorios push solo al cliente:
  - 24 h: `iniciaEn - ahora <= 24 h`, `iniciaEn - ahora > 1 h`, `iniciaEn - creadoEn >= 24 h` y `recordatorio24hEnviadoEn` nulo → título `"Tu cita es mañana"` (D-126).
  - 1 h: `iniciaEn - ahora <= 1 h`, `iniciaEn - creadoEn >= 3 h` (3 h exactas cuentan) y `recordatorio1hEnviadoEn` nulo → título `"Tu cita es hoy a las 18:00"` (D-126). «Hoy» y «mañana» salen del día local de la barbería al enviar (`tituloRecordatorio`).
  - Cuerpo (ambos): `"<servicio> en <barberia>, <fechaLocal>"` en la zona horaria de la barbería. `datos` = `{ tipo: "RECORDATORIO_CITA", citaId }`.
  - Marca atómicamente `recordatorio24hEnviadoEn` / `recordatorio1hEnviadoEn` antes de enviar (solo envía si `count === 1`). Si Expo falla, se registra sin reintentar y sin frenar las demás citas.
- `vencerAnticipos()` (`cola: vencer-anticipos`, `src/tareas/vencer-anticipos.ts`): reutiliza `cancelarVencidas` de `reservas` en una transacción para cancelar las `PENDIENTE` con `anticipoVenceEn ≤ ahora` (`"Anticipo vencido"`, `canceladaPorId` nulo, auditoría `ANTICIPO_VENCIDO`), borra sus fotos de referencia (RN-AGE-A) y avisa solo al cliente «Tu reserva venció» (D-126): ni el barbero ni el panel se enteran de una reserva que nunca se confirmó.
- `ofrecerHorariosLiberados()` (`cola: ofrecer-horarios-liberados`, `src/tareas/ofrecer-horarios-liberados.ts`): toma inscripciones vigentes (`fecha >= hoyLocal`), ignora clientes con cita activa ese día en esa barbería, agrupa por `(barberiaId, servicioId, perfilBarberoId, fecha)` y comprueba disponibilidad real. Si el recurso dejó de estar vigente (`NO_ENCONTRADO`, `RECURSO_INACTIVO`, `SERVICIO_NO_OFRECIDO`), descarta el grupo sin avisar ni registrar error; si hay hueco, borra atómicamente cada inscripción antes de enviar `HORARIO_LIBERADO` (`"Se liberó un horario"`, `"Hay espacio para <servicio> en <barberia>, <diaLocal>"`).
- `limpiarNotificaciones()` (`cola: limpiar-notificaciones`, `src/tareas/limpiar-notificaciones.ts`, cron diario `0 8 * * *` UTC — 03:00 `America/Guayaquil`, D-54): borra físicamente las filas de `Notificacion` con `creadoEn < ahora - 60 días`. Los workers sondean cada 30 s (`pollingIntervalSeconds: 30`).
- `avisarOperacionPanel()` (`cola: avisar-operacion-panel`, `src/tareas/avisar-operacion-panel.ts`, cron horario `0 * * * *` UTC, D-84): desde las 09:00 locales de cada barbería activa, inserta a lo sumo un aviso diario por propietario ACTIVO (sin push, con `barberiaId`) para `CITAS_SIN_CERRAR` de ayer y `BARBERIA_PAUSADA` vencida.

## Bandeja de notificaciones (T8.9, E4B.D, D-54, RN-NOT-C)

- Todo envío a usuario pasa por `enviarAvisoAUsuario`, que guarda la fila en `Notificacion` **antes** de verificar dispositivos push (se guarda incluso sin `DispositivoPush` o si Expo falla; un fallo al guardar solo va al log sin revertir la cita, RN-NOT-A).
- `GET /notificaciones?limite=&antesDe=` pagina por cursor (`<creadoEn ISO>|<id UUID>`, orden `creadoEn DESC, id DESC`, defecto 20, máximo 50) y devuelve `meta.noLeidas` solo en la primera página.
- `PATCH /notificaciones/:id/leida` (200 idempotente; ajena/inexistente → 404) y `PATCH /notificaciones/leidas` (204).
- `GET /usuarios/yo` incluye `notificacionesNoLeidas` respaldado por el índice parcial `(usuarioId) WHERE "leidaEn" IS NULL` y filtrado a `barberiaId = null` (D-84, RN-NOT-E).
- **Bandeja del panel del propietario (T10.43, E4D.I, O3, D-84):** reutiliza la misma tabla `Notificacion` con `barberiaId` no nulo; las rutas `/barberias/:id/notificaciones` (solo `PROPIETARIO`) aíslan estrictamente por `(usuarioId, barberiaId)` y no se mezclan con la bandeja de la app (`barberiaId: null`).

## E4D.AR: avisos que no se repiten y dicen lo importante (D-126)

- Una cita `PENDIENTE` por anticipo no avisa a nadie. Al aprobarse el pago (`pagos.procesarAviso`): «Cita confirmada» al cliente y «Nueva cita» al barbero, una sola vez. Vencida, rechazada o con pago tardío (`avisarPagoTardio`): solo al cliente. Una cita «llegó a estar confirmada» si no tiene política de anticipo o tiene la auditoría `CITA_CONFIRMADA`.
- Bandeja de la app: `enviarAvisoAUsuario` reemplaza, en una transacción con `pg_advisory_xact_lock` por usuario y cita, los avisos anteriores de `CITA_CREADA`, `CITA_CANCELADA`, `CITA_SERVICIO_CAMBIADO`, `RECORDATORIO_CITA` y `RESENA_SOLICITADA`. `retirarAvisosDeCita` borra los del usuario que cambia o cancela su propia cita (RN-NOT-B). `CITA_CREADA` y `RECORDATORIO_CITA` se relee la cita bajo el bloqueo y se descartan si ya no corresponden.
- Fechas con día completo (`fechaLocal`, `diaLocalTexto`, `rangoLocal`): «martes 22 dic, 09:30».
