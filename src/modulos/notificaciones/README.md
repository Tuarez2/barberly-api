# Módulo notificaciones

Token push del dispositivo, avisos push de citas y recordatorios automáticos (T2.14, T4.9, D-21, D-22, D-30, D-51). Especificación: `docs/especificaciones/notificaciones.md`.

## Endpoints

| Método | Ruta                           | Rol | Éxito | Errores                                                             | Tarea |
| ------ | ------------------------------ | --- | ----- | ------------------------------------------------------------------- | ----- |
| PUT    | /api/v1/usuarios/yo/token-push | Pub | 204   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401 | T2.14 |
| DELETE | /api/v1/usuarios/yo/token-push | Pub | 204   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401 | T2.14 |

Las rutas viven en `rutas.ts` de este módulo y se montan en `/usuarios` junto a las de `autenticacion` (no se pisan).

### PUT /usuarios/yo/token-push (NOT-03)

Cuerpo sin campos extra: `{ "token": "ExponentPushToken[abc]", "plataforma": "ANDROID" }`.

- `token`: `ExponentPushToken[...]` o `ExpoPushToken[...]`, hasta 200 caracteres. `plataforma`: `ANDROID` o `IOS`.
- Upsert por `token`: lo crea o lo reasigna al usuario que lo registra, con `activo` verdadero y `ultimoUsoEn` ahora. Repetirlo no crea otra fila.
- Máximo 10 dispositivos activos por usuario: al pasar de 10 se desactiva el de `ultimoUsoEn` más antiguo (nunca el recién registrado). De los inactivos se conservan los 10 de uso más reciente; el resto se borra.

### DELETE /usuarios/yo/token-push (NOT-03)

Cuerpo `{ "token": "ExponentPushToken[abc]" }`. Borra la fila si es del usuario; con un token ajeno o inexistente responde 204 sin cambios.

## Avisos (NOT-02)

`avisarCita(tipo, citaId)` de `servicio.ts`, llamado por `reservas` después del commit y sin esperar (RN-NOT-A):

- `CITA_CREADA` (POST /citas): al barbero (PerfilBarbero → Membresia → Usuario) y al cliente.
- `CITA_CANCELADA` (PATCH /citas/:id/cancelar y la PENDIENTE vencida que cancela POST /citas, RN-34): al cliente y al barbero, menos quien canceló (`canceladaPorId`, RN-NOT-B); el sistema no excluye a nadie.
- Un envío por usuario a todos sus dispositivos activos. Texto con la fecha en la zona horaria de la barbería: `Nueva cita: Corte clásico, mar 8 dic, 10:00`. `datos` = `{ tipo, citaId }`.
- Los tokens que Expo responde `DeviceNotRegistered` quedan `activo` falso. Un fallo solo va al log, sin tokens.

`EnvioNotificaciones` (`src/compartido/envio-notificaciones.ts`): controlado por `ENVIO_PUSH` (`memoria` o `expo`; por defecto `memoria` fuera de producción y `expo` en producción).

- `ENVIO_PUSH=expo`: envía siempre a Expo Push Service (lotes de 100), incluso en desarrollo para recibir avisos reales en el teléfono. `EXPO_ACCESS_TOKEN` es opcional: si viene definido, se envía en la cabecera `Authorization`; si no, se envía sin ella (Expo solo exige el token cuando se activa la seguridad reforzada de push en el panel de Expo).
- `ENVIO_PUSH=memoria`: guarda los últimos 100 avisos en memoria (sin tokens) y los registra en el log.

Las pruebas reemplazan `EnvioNotificaciones` con el doble de `src/pruebas/envio-notificaciones.ts`.

## Tareas programadas (T4.9, NOT-01, RN-34, D-22, D-51)

Viven en `src/tareas/` y se ejecutan cada minuto (cron `* * * * *`, UTC) mediante `pg-boss` sobre la misma base PostgreSQL (esquema `pgboss`). En `NODE_ENV=test` la cola no se arranca y las funciones puras se prueban directamente.

- `recordarCitas()` (`cola: recordar-citas`, `src/tareas/recordar-citas.ts`): busca citas `CONFIRMADA` con `clienteId` e `iniciaEn > ahora` y envía recordatorios push solo al cliente:
  - 24 h: `iniciaEn - ahora <= 24 h`, `iniciaEn - ahora > 1 h`, `iniciaEn - creadoEn >= 24 h` y `recordatorio24hEnviadoEn` nulo → título `"Recordatorio de cita"`.
  - 1 h: `iniciaEn - ahora <= 1 h`, `iniciaEn - creadoEn > 1 h` y `recordatorio1hEnviadoEn` nulo → título `"Tu cita es pronto"`.
  - Cuerpo (ambos): `"<servicio> en <barberia>, <fechaLocal>"` en la zona horaria de la barbería. `datos` = `{ tipo: "RECORDATORIO_CITA", citaId }`.
  - Marca atómicamente `recordatorio24hEnviadoEn` / `recordatorio1hEnviadoEn` antes de enviar (solo envía si `count === 1`). Si Expo falla, se registra sin reintentar y sin frenar las demás citas.
- `vencerAnticipos()` (`cola: vencer-anticipos`, `src/tareas/vencer-anticipos.ts`): reutiliza `cancelarVencidas` de `reservas` en una transacción para cancelar las `PENDIENTE` con `anticipoVenceEn < ahora` (`"Anticipo vencido"`, `canceladaPorId` nulo, auditoría `ANTICIPO_VENCIDO`), borra sus fotos de referencia (RN-AGE-A) y avisa `CITA_CANCELADA` al cliente y al barbero.
