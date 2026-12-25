# Módulo autenticacion

Acceso con Firebase (D-40), sesiones, perfil e invitaciones. El registro, el inicio de sesión, el cambio y la recuperación de la contraseña propia se retiraron con D-40 (T1.30): sus rutas responden `NO_ENCONTRADO` 404 y la app y el panel usan Firebase (la recuperación, `sendPasswordResetEmail`). Especificación: `docs/especificaciones/autenticacion.md`.

## Endpoints

| Método | Ruta                                      | Rol     | Éxito | Errores                                                                                                                                            | Tarea   |
| ------ | ----------------------------------------- | ------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| POST   | /api/v1/autenticacion/firebase            | Pública | 200   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, CORREO_NO_VERIFICADO 403, CORREO_REGISTRADO 409, DEMASIADAS_SOLICITUDES 429                      | T1.27   |
| POST   | /api/v1/autenticacion/correo-verificacion | Pública | 204   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, DEMASIADAS_SOLICITUDES 429                                                                       | T8.71   |
| POST   | /api/v1/autenticacion/recuperar-clave     | Pública | 202   | DATOS_INVALIDOS 422, DEMASIADAS_SOLICITUDES 429                                                                                                    | T8.71   |
| POST   | /api/v1/autenticacion/renovar             | Pública | 200   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401                                                                                                   | T1.7    |
| POST   | /api/v1/autenticacion/cerrar-sesion       | Pub     | 204   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                | T1.7    |
| POST   | /api/v1/autenticacion/panel/firebase      | Pública | 200   | ACCESO_DENEGADO 403, DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, CORREO_NO_VERIFICADO 403, CORREO_REGISTRADO 409, DEMASIADAS_SOLICITUDES 429 | T10.332 |
| POST   | /api/v1/autenticacion/panel/renovar       | Pública | 200   | ACCESO_DENEGADO 403, AUTENTICACION_REQUERIDA 401                                                                                                   | T10.332 |
| POST   | /api/v1/autenticacion/panel/cerrar-sesion | Pública | 204   | ACCESO_DENEGADO 403                                                                                                                                | T10.332 |
| POST   | /api/v1/autenticacion/cerrar-sesiones     | Pública | 204   | DATOS_INVALIDOS 422, REAUTENTICACION_REQUERIDA 401, DEMASIADAS_SOLICITUDES 429                                                                     | T10.334 |
| POST   | /api/v1/usuarios/yo/sesiones/cerrar-otras | Pub     | 204   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401, REAUTENTICACION_REQUERIDA 401                                                 | T10.334 |
| GET    | /api/v1/usuarios/yo                       | Pub     | 200   | AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                     | T1.8    |
| PATCH  | /api/v1/usuarios/yo                       | Pub     | 200   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                | T1.13   |
| PUT    | /api/v1/usuarios/yo/foto                  | Pub     | 200   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                | T8.11   |
| DELETE | /api/v1/usuarios/yo/foto                  | Pub     | 204   | AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                     | T8.11   |
| DELETE | /api/v1/usuarios/yo                       | Pub     | 204   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, REAUTENTICACION_REQUERIDA 401, PROPIETARIO_CON_BARBERIA_ACTIVA 409, CUENTA_BARBERO_CON_CITAS 409 | T8.12   |
| GET    | /api/v1/usuarios/yo/metodos-acceso        | Pub     | 200   | AUTENTICACION_REQUERIDA 401, ACCESO_NO_DISPONIBLE 503                                                                                              | T10.276 |
| POST   | /api/v1/usuarios/yo/correo                | Pub     | 202   | REAUTENTICACION_REQUERIDA 401, CORREO_NO_CAMBIABLE 409, DATOS_INVALIDOS 422, DEMASIADAS_SOLICITUDES 429, ACCESO_NO_DISPONIBLE 503                  | T10.276 |
| POST   | /api/v1/usuarios/yo/correo/confirmar      | Pub     | 200   | AUTENTICACION_REQUERIDA 401, ACCESO_NO_DISPONIBLE 503                                                                                              | T10.276 |
| GET    | /api/v1/invitaciones/mias                 | Pub     | 200   | AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                     | T2.5    |
| PATCH  | /api/v1/invitaciones/:id                  | Pub     | 200   | DATOS_INVALIDOS 422, NO_ENCONTRADO 404, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                             | T2.5    |

### POST /autenticacion/firebase (AUT-01, AUT-02, D-40)

Pública. Cuerpo `{ "idToken": "…", "dispositivo": "Pixel 7" }`, sin campos extra; `idToken` no vacío de hasta 4096 caracteres (`esquemaCanjeFirebase` del contrato). Responde 200:

```json
{
  "datos": {
    "usuario": {
      "id": "…",
      "nombre": "Ana Pérez",
      "correo": "ana@correo.ec",
      "telefono": null,
      "perfilCompleto": false
    },
    "tokenAcceso": "…",
    "tokenRenovacion": "…"
  }
}
```

- `VerificadorFirebase` (`src/compartido/verificador-firebase.ts`): interfaz con `verificarIdToken(idToken)`. La real usa firebase-admin `verifyIdToken` con `initializeApp({ projectId: FIREBASE_PROYECTO_ID })`, sin cuenta de servicio: las claves públicas de Google bastan para la firma. Por eso no se consulta la revocación (`checkRevoked` exige credenciales). Las pruebas la reemplazan con `fijarVerificadorFirebase` y `restaurarVerificadorFirebase`.
- Token rechazado por cualquier causa: `AUTENTICACION_REQUERIDA` 401, sin distinguir (D-02). Sin correo o con `email_verified` falso: `CORREO_NO_VERIFICADO` 403, sin crear ni vincular nada.
- Si falla la verificación misma (red, claves públicas de Google), también responde `AUTENTICACION_REQUERIDA` 401 y el log registra solo el código de firebase-admin (`codigoFirebase`), nunca el token, el uid ni el mensaje (`FalloVerificadorFirebase`).
- Correo del token de más de 120 caracteres: `DATOS_INVALIDOS` 422 (detalle en `idToken`), sin tocar la base (§11.4).
- Orden: busca por `firebaseUid`; si no, por el correo en minúsculas: un usuario sin `firebaseUid` queda vinculado (conserva id, citas y membresías); con otro `firebaseUid`, `CORREO_REGISTRADO` 409. Si no existe, lo crea limpiando el nombre del token o la parte local del correo según D-75 (solo letras, espacios, apóstrofo y guion; espacios reducidos a uno; palabras hasta 20 y total hasta 50; si no queda válido, `"Cliente"`), teléfono y `claveHash` nulos. Los nombres ya guardados no se revalidan hasta que el usuario los edita.
- Usuario inactivo, hallado por uid o por correo: `AUTENTICACION_REQUERIDA` 401 y no se vincula (D-05).
- Dos canjes simultáneos del mismo usuario: la vinculación solo se aplica si sigue sin `firebaseUid` y la creación la decide el índice único (P2002); el perdedor vuelve a buscar una vez, así que los dos responden 200 con el mismo id y abren su propia sesión.
- `perfilCompleto` es verdadero cuando el teléfono no es nulo; si es falso, la app muestra "Completa tu perfil" (PATCH /usuarios/yo).
- El `idToken` y el uid nunca van a logs ni a auditoría (RNF-17); `firebaseUid` nunca sale en una respuesta.
- Límite (D-15): `FIREBASE_CANJE_LIMITE_POR_IP` (20) canjes por IP por hora, antes de validar y contando todos, también los rechazados. Está en `src/compartido/limites.ts`, en memoria.
- El token de acceso es un JWT HS256 de `TOKEN_ACCESO_MINUTOS` (15) con el id del usuario en `sub`. El de renovación es opaco, de `TOKEN_RENOVACION_DIAS` (30); en `TokenRenovacion` solo queda su SHA-256. Cada canje abre una sesión con el `dispositivo` recibido (D-04).
- La IP del cliente sale de `PROXIES_CONFIABLES` (D-15): en producción va en 1, o todos los clientes comparten la IP del proxy.

### POST /autenticacion/renovar (AUT-04, HU-AUT-02)

Cuerpo (D-17): `{ "tokenRenovacion": "…" }`. Responde 200 con `{ "datos": { "tokenAcceso": "…", "tokenRenovacion": "…" } }`, sin el usuario.

- Rota la sesión en una transacción (D-03): revoca la fila enviada solo si sigue vigente y crea otra con el mismo `dispositivo` y `TOKEN_RENOVACION_DIAS` (30) desde la renovación.
- De dos renovaciones simultáneas con el mismo token solo una gana: la segunda espera el bloqueo de la fila y ya no la encuentra vigente.
- Vencido, revocado, inexistente o de un usuario inactivo: `AUTENTICACION_REQUERIDA` 401, sin distinguir (D-02, D-05). La app borra la sesión local y pide iniciar sesión; por eso debe hacer una sola renovación a la vez y no borrar la sesión ante un error de red o un 500 (ver la especificación).
- No hay detección de reutilización de un token revocado en el MVP (D-17).

### POST /autenticacion/cerrar-sesion (AUT-03)

Exige `Authorization: Bearer <token de acceso>` y el cuerpo `{ "tokenRenovacion": "…" }`. Responde 204.

- Revoca solo esa sesión y solo si es del usuario autenticado (D-04, D-17).
- Si ya estaba revocada, no existe o es de otro usuario, también responde 204 sin cambiar nada: repetir el cierre no falla y no revela de quién es un token.
- El token de acceso sigue valiendo hasta que vence (15 minutos); la app lo borra al cerrar sesión.

### GET /usuarios/yo (AUT-08, D-18)

Exige el token de acceso. Responde:

```json
{
  "datos": {
    "id": "…",
    "nombre": "Ana Pérez",
    "correo": "ana@correo.ec",
    "telefono": "+593991234567",
    "perfilCompleto": true,
    "consentimientoIaEn": null,
    "membresias": [
      {
        "id": "…",
        "rol": "BARBERO",
        "barberoId": "…",
        "puedeEditarHorario": false,
        "barberia": { "id": "…", "nombre": "Barberia Centro" }
      }
    ],
    "pruebasIaRestantes": 3,
    "renuevaEn": "2026-12-01T05:00:00.000Z"
  }
}
```

- Solo membresías ACTIVO de barberías activas, ordenadas por el nombre de la barbería. Las INVITADO van por `/invitaciones/mias`; un cliente recibe la lista vacía.
- `perfilCompleto` es verdadero si `telefono` no es nulo (D-40); un usuario creado por Firebase empieza con `telefono` null.
- `barberoId` es el PerfilBarbero (§10.1), solo con rol BARBERO; si no, `null`. `puedeEditarHorario` (D-44, ADM-12, T2.5) es el del PerfilBarbero con rol BARBERO y `null` si no; se lee en cada petición, así que un cambio del propietario se ve sin renovar el token. `consentimientoIaEn` es la fecha del consentimiento del asesor (RN-28) o `null` si falta o es anterior a `IA_CONSENTIMIENTO_VIGENTE_DESDE` (D-102).
- `pruebasIaRestantes` y `renuevaEn` (IA-07, D-76, D-102, T5.8, T8.33), para cualquier rol: `IA_LIMITE_PRUEBATELO_MENSUAL` (6, leído en cada consulta, RN-29) menos los UsoPruebatelo del usuario en el mes, sin bajar de 0; el mes y `renuevaEn` (día 1 del mes siguiente a las 00:00 de America/Guayaquil, en UTC) son los del asesor, con el mismo conteo de `asesor/servicio.ts`. Ya no hay `consultasIaRestantes`: el análisis no tiene contador visible (D-102).
- La app elige la interfaz del rol con esta lista y el panel muestra Sin acceso si no hay ninguna PROPIETARIO (D-10).

### Invitaciones (T2.5: ADM-04, CU-20, D-06, D-40, D-45)

- GET /invitaciones/mias: `{ datos: [{ id, rol, estado, barberia: { id, nombre } }] }` con las membresías INVITADO del usuario en barberías activas, por nombre de barbería; `id` es el de la membresía. Sin paginación ni parámetros.
- PATCH /invitaciones/:id `{ "respuesta": "ACEPTAR" | "RECHAZAR" }` (`esquemaRespuestaInvitacion`, estricto; `:id` que no es UUID: 422). Solo el invitado: de otro usuario, inexistente, que ya no está INVITADO o de una barbería inactiva, NO_ENCONTRADO sin distinguir (D-06).
- ACEPTAR: ACTIVO y PerfilBarbero nuevo (`nombreVisible` = nombre del usuario, `puedeEditarHorario` falso, sin servicios) o el que ya tenía (D-06). RECHAZAR: INACTIVO; el propietario puede reinvitar. Responde `{ id, rol, estado, barberia, barberoId }` (`barberoId` null al rechazar). Audita `INVITACION_ACEPTADA` o `INVITACION_RECHAZADA`.
- Concurrencia: con `ACEPTAR` bloquea primero `barberias` (`FOR NO KEY UPDATE`) y luego la membresía (`FOR UPDATE`, mismo orden que `editarPersonal`), y recalcula `publicada` en la misma transacción (`recalcularPublicada`, D-07). Con `RECHAZAR` solo bloquea la membresía y no recalcula. De dos respuestas simultáneas gana una y la otra recibe NO_ENCONTRADO.

### PATCH /usuarios/yo (AUT-05)

Exige el token de acceso. Cuerpo `{ "nombre"?, "telefono"? }` con al menos uno; responde 200 con `{ "datos": { "id", "nombre", "correo", "telefono" } }`, la misma forma que `usuario` en la sesión.

- Validación en `esquemaEdicionPerfil` de `src/compartido/contrato.ts`, con `esquemaNombre` y `esquemaTelefono` (§11.4): el teléfono `09XXXXXXXX` se guarda como `+5939XXXXXXXX` (D-14).
- `{}`, sin cuerpo o con un campo extra responde DATOS_INVALIDOS y no aplica nada. El correo se cambia aparte (D-139): enviarlo aquí es un campo extra.
- Solo edita al usuario del token.

### Tu cuenta (D-139)

- GET /usuarios/yo/metodos-acceso: `{ correo, google, correoPorConfirmar }`, consultado en Firebase por uid. No escribe nada. Sin respuesta: ACCESO_NO_DISPONIBLE 503.
- POST /usuarios/yo/correo `{ idToken, correoNuevo }`: 202 `{ enviado: true }` siempre que la cuenta pueda cambiarlo, esté o no en uso el correo nuevo. El enlace va al correo nuevo y el correo cambia solo al abrirlo. Errores: REAUTENTICACION_REQUERIDA, CORREO_NO_CAMBIABLE (la cuenta usa Google), DATOS_INVALIDOS (igual al actual), DEMASIADAS_SOLICITUDES.
- POST /usuarios/yo/correo/confirmar: `{ correo, resultado: CAMBIADO | SIN_CAMBIO | OCUPADO }`. Lo mismo hace el canje, que nunca falla por esto y agrega `correoOcupado` cuando otra cuenta tomó el correo.
- La base solo recibe el correo verificado que Firebase tiene para ese uid. Se avisa una vez al correo anterior; al deshacer (vuelve el anterior, reconocido por `correoAnteriorHash`) no se avisa.
- Las sesiones de la API siguen abiertas (D-40).

## Middlewares compartidos (D-18)

- `autenticar`: además del JWT, consulta el usuario; si no existe o está inactivo responde `AUTENTICACION_REQUERIDA` 401 (D-05). Desactivar una cuenta corta el acceso de inmediato.
- `contextoBarberia`: toma la barbería del parámetro `:id` de la ruta y exige una membresía ACTIVO del usuario en una barbería activa. Cualquier otro caso (id que no es UUID, barbería inexistente o inactiva, otra barbería, INVITADO o INACTIVO) responde `NO_ENCONTRADO` 404. Llena `req.contextoBarberia` con `{ barberiaId, rol }` para `exigirRol`, con el id de la base aunque la URL lo traiga en mayúsculas. Solo sirve en rutas `/barberias/:id/...` (con `mergeParams` si el router se monta ahí) y sin otro `:id` hijo; un recurso con la barbería en su fila, como `PATCH /citas/:id`, necesita su propia verificación.
- Orden en una ruta interna: `autenticar` → `contextoBarberia` → `exigirRol` → `validar` → servicio.

## Pruebas

`firebase.prueba.ts`: el canje de Firebase con el verificador simulado (`src/pruebas/verificador-firebase.ts`): creación, vinculación, errores, límite por IP, concurrencia, `perfilCompleto` y que el idToken no se registra (D-40). `autenticacion.prueba.ts`: la rotación, la carrera entre renovaciones y el cierre de sesión (D-17), el perfil con sus membresías (D-18), la IP detrás de un proxy (D-15) y el 404 de las rutas de clave propia retiradas (AUT-06, AUT-07, D-40); las sesiones se abren con `crearSesionDePrueba`. `perfil.prueba.ts`: editar el perfil y cada validación de §11.4 (AUT-05). Los middlewares se prueban en `src/compartido/middleware/middleware.prueba.ts`, también con la otra barbería. Bruno: `bruno/autenticacion/` y `bruno/usuarios/`.
