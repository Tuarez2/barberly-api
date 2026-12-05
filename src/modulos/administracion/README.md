# Módulo administracion

Configuración de la barbería por el propietario (panel web, D-10). Especificación: `docs/especificaciones/administracion.md`. Entregas: T2.2 (ADM-01), T2.3 (ADM-02, ADM-14, D-49), T2.4 (ADM-05, ADM-06, D-44), T2.5 (ADM-04, ADM-12, RN-25, RN-ADM-D, D-06, D-08, D-15, D-45), T2.6 (ADM-03, RN-23) y T2.7 (ADM-13, D-07, RN-ADM-B).

## Endpoints

| Método | Ruta                                                  | Rol           | Éxito | Errores                                                                                                         | Tarea      |
| ------ | ----------------------------------------------------- | ------------- | ----- | --------------------------------------------------------------------------------------------------------------- | ---------- |
| PATCH  | /api/v1/barberias/:id                                 | P             | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, DATOS_INVALIDOS 422, 401                                                | T2.2       |
| PUT    | /api/v1/barberias/:id/portada                         | P             | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, DATOS_INVALIDOS 422, INTERNO 500, 401                                   | T2.2       |
| DELETE | /api/v1/barberias/:id/portada                         | P             | 204   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, 401                                                                     | T2.2       |
| PUT    | /api/v1/barberias/:id/barberos/:barberoId/foto        | B (propia), P | 200   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, INTERNO 500, 401                                                        | T2.2       |
| DELETE | /api/v1/barberias/:id/barberos/:barberoId/foto        | B (propia), P | 204   | NO_ENCONTRADO 404, 401                                                                                          | T2.2       |
| POST   | /api/v1/barberias/:id/servicios                       | P             | 201   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, DATOS_INVALIDOS 422, 401                                                | T2.3       |
| PATCH  | /api/v1/barberias/:id/servicios/:servicioId           | P             | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, DATOS_INVALIDOS 422, 401                                                | T2.3       |
| GET    | /api/v1/barberias/:id/servicios?incluirInactivos=true | P             | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, DATOS_INVALIDOS 422, 401                                                | T2.3       |
| PUT    | /api/v1/barberias/:id/horarios                        | P, B (D-44)   | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, DATOS_INVALIDOS 422, FUERA_DE_HORARIO 422, 401                          | T2.4       |
| GET    | /api/v1/barberias/:id/horarios                        | P, B          | 200   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, 401                                                                     | T2.4       |
| GET    | /api/v1/barberias/:id/citas                           | P, B (suyas)  | 200   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, 401                                                                     | T9.6       |
| GET    | /api/v1/barberias/:id/clientes?telefono               | P, B          | 200   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, DEMASIADAS_SOLICITUDES 429 (30 por minuto por usuario), 401              | T9.7       |
| POST   | /api/v1/barberias/:id/citas                           | P, B (suya)   | 201, 200 | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, HORARIO_PASADO 422, FUERA_DE_HORARIO 422, BARBERO_NO_DISPONIBLE 409, HORARIO_OCUPADO 409, CRUCE_DEL_CLIENTE 409, 401 | T9.7 |
| PATCH  | /api/v1/citas/:id/reasignar                           | P             | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, DATOS_INVALIDOS 422, TRANSICION_INVALIDA 409, RECURSO_INACTIVO 409, SERVICIO_NO_OFRECIDO 422, FUERA_DE_HORARIO 422, BARBERO_NO_DISPONIBLE 409, HORARIO_OCUPADO 409, 401 | T9.7 |
| GET    | /api/v1/barberias/:id/personal                        | P             | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, DATOS_INVALIDOS 422, 401                                                | T2.5       |
| POST   | /api/v1/barberias/:id/personal/invitaciones           | P             | 201   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, DATOS_INVALIDOS 422, DEMASIADAS_SOLICITUDES 429, 401                    | T2.5       |
| PATCH  | /api/v1/barberias/:id/personal/:membresiaId           | P             | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, DATOS_INVALIDOS 422, BARBERO_CON_CITAS 409, ULTIMO_PROPIETARIO 409, 401 | T2.5, T2.6 |
| GET    | /api/v1/barberias/:id/configuracion                   | P             | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, 401                                                                     | T9.3       |
| GET    | /api/v1/barberias/:id/resumen?fecha?                  | P             | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, DATOS_INVALIDOS 422, 401                                                | T9.3       |

`rutasAdministracion` se monta en `/barberias` junto a `rutasBarberias`, `rutasDisponibilidad`, `rutasAsesorEstilo` y `rutasAgenda` (no se pisan). Orden por solicitud: `autenticar` (401) → `contextoBarberia`: membresía ACTIVO en `:id` de una barbería activa (404, D-18, PO-06) → `exigirRol` (403, §2.4) → cuerpo (422) → propiedad del perfil (404, D-41) → negocio y auditoría.

### PATCH /barberias/:id

`esquemaEdicionBarberia` de `src/compartido/contrato.ts`: los campos de POST /barberias (`nombre` 3 a 80, `direccion` 3 a 200, `descripcion` hasta 500 y vacía = null, `telefono` normalizado como el de Usuario, D-14), todos opcionales pero al menos uno; estricto. Cambia solo los enviados. Responde la forma de POST /barberias (con la membresía del propietario) más `urlPortada`. No recalcula `publicada` (D-07, RN-ADM-B). Audita `BARBERIA_EDITADA` con los campos enviados en `antes` y `despues`.

### Portada y foto del barbero (§8.7, skill almacen-archivos)

- Multipart con un solo archivo `imagen` (multer en memoria, 5 MB, JPEG o PNG por contenido; `leerImagen` de `compartido/imagen-subida.ts`, la misma que usan el asesor y la foto de referencia). Campo extra, segundo archivo, otro campo o sin archivo: DATOS_INVALIDOS.
- sharp: 1024 px en el lado mayor, aplanado sobre blanco (un PNG con transparencia no sale con fondo negro), JPEG calidad 80, sin metadatos. Claves `barberias/<id>/portada-<uuid>.jpg` y `barberos/<perfilBarberoId>/foto-<uuid>.jpg`; URL pública (`urlPublica`).
- Se sube primero el archivo; luego, en transacción con la fila bloqueada (`FOR UPDATE`), se guarda la clave y se audita. Si la transacción falla, se borra el archivo nuevo; si el almacén falla, la imagen anterior queda y responde 500 INTERNO. La anterior se borra tras el commit; si eso falla, solo queda una advertencia en el log.
- DELETE: clave en nulo y archivo borrado tras el commit; 204 también sin imagen (entonces no audita).
- Foto: P cualquier perfil de su barbería; B solo el suyo (compañero, otra barbería o inexistente: 404, D-41). El perfil se verifica antes de leer el archivo.
- Auditoría: `PORTADA_CAMBIADA`, `PORTADA_ELIMINADA` (entidad Barberia), `FOTO_BARBERO_CAMBIADA`, `FOTO_BARBERO_ELIMINADA` (entidad PerfilBarbero).
- No recalculan `publicada` (RN-ADM-B). RN-27 no aplica: no son fotos del rostro del asesor.

### Servicios (T2.3: ADM-02, ADM-14, RN-21, RN-22, D-49)

- Entrada: `esquemaEntradaServicio` (POST) y `esquemaEdicionServicio` (PATCH: los mismos campos y `activo`, al menos uno) de `src/compartido/contrato.ts`. `nombre` 1 a 80, `descripcion` hasta 300 (vacía = null), `etiquetasEstilo` códigos de `ESTILOS_CORTE` sin repetir (POST: por defecto `[]`; PATCH: reemplaza el conjunto), `precio` texto > 0 con 2 decimales (hasta 999999.99, `Decimal(8,2)`), `duracionMinutos` múltiplo de 15 de 15 a 240.
- Nombre único en la barbería, también frente a los inactivos: lo garantiza el índice único `barberiaId + nombre`; su choque (P2002, `esDuplicado`) se responde como DATOS_INVALIDOS en `nombre`.
- `<servicio>`: `{ id, nombre, descripcion, etiquetasEstilo, precio, duracionMinutos, activo }`. Nunca se elimina (RN-21); las citas guardan `precioReserva` y `duracionReserva`, así que editar o desactivar no las toca.
- PATCH busca el servicio por id y barbería (`findFirst`); otra barbería, inexistente o id que no es UUID: 404.
- GET `?incluirInactivos=true` (Hueco 3): `rutasBarberias` cede la petición (`next('route')`) cuando trae el parámetro y la atiende `rutasAdministracion` con la cadena de P. Sin el parámetro, el listado público no cambia. Otro valor o un parámetro extra: 422.
- Auditoría: `SERVICIO_CREADO` (`despues` con el servicio) y `SERVICIO_EDITADO` (`antes` y `despues` de los campos enviados; precio como texto).
- Recalcula `publicada` en la misma transacción al crear un servicio y al cambiar `activo` en PATCH (`recalcularPublicada` en `src/compartido/publicacion.ts`, D-07, RN-ADM-B).
- Al proveedor de IA las etiquetas viajan como códigos unidos por coma (`asesor/servicio.ts`).

### Horarios (T2.4: ADM-05, ADM-06, RN-05, RN-10, RN-24, D-31, D-44)

- Entrada: `esquemaEntradaHorarios` y `esquemaConsultaHorarios` de `src/compartido/contrato.ts`. Horas locales `HH:mm` en bloques de 15 (RN-10, hasta 23:45), `diaSemana` 0 (domingo) a 6 sin repetir, cierre posterior a la apertura, pausa con las dos horas (o ninguna) y dentro del horario (bordes incluidos). `barberoId` que no es UUID: 422.
- PUT reemplaza todo el horario general (sin `barberoId`) o el del barbero: borra sus filas y crea las nuevas en una transacción con la barbería bloqueada (`FOR UPDATE`), así dos PUT no se cruzan. Un día sin fila queda cerrado (D-31).
- Acceso (D-44): sin `barberoId` solo P (B: 403). Con `barberoId`, P cualquier perfil de su barbería; B solo el suyo (compañero, otra barbería o inexistente: 404) y con `puedeEditarHorario` (si no, 403).
- RN-05: cada día del barbero debe quedar dentro del general de ese día; un día en que la barbería no abre también da FUERA_DE_HORARIO (422, `detalles` con `horarios.<i>`). Reducir el general no toca los horarios de los barberos: la disponibilidad usa la intersección.
- RN-24: `citasAfectadas` son las CONFIRMADA y PENDIENTE con anticipo vigente, con `iniciaEn` posterior a ahora, que ya no caben con los horarios guardados: mismo cálculo de jornada que la disponibilidad (general y propio del día local en `zonaHoraria`, intersección y sin tocar ninguna pausa). Con `barberoId`, solo las de ese barbero. No se cancela nada.
- GET: P todas las filas (general y de cada barbero); B el general y el suyo. Con `barberoId`, solo las de ese perfil (B solo el suyo, aunque no tenga `puedeEditarHorario`). `barberoId` nulo = general; orden: general primero y luego por barbero y `diaSemana`.
- Auditoría: `HORARIO_ACTUALIZADO` (entidad Barberia o PerfilBarbero) con `antes` y `despues` del horario y los ids de las citas afectadas.
- Recalcula `publicada` en la misma transacción solo cuando se reemplaza el horario general (`barberoId` ausente, D-07, RN-ADM-B).

### Personal y servicios del barbero (T2.5: ADM-04, ADM-12, RN-25, RN-ADM-D, D-06, D-08, D-15, D-45; T2.6: ADM-03, RN-23)

- Entrada: `esquemaConsultaPersonal`, `esquemaInvitacionPersonal` y `esquemaEdicionPersonal` de `src/compartido/contrato.ts`. Las respuestas del invitado (GET /invitaciones/mias y PATCH /invitaciones/:id) están en el módulo `autenticacion`.
- GET: todas las membresías por nombre del usuario, paginadas (`limite` máximo 50). `barbero` es null en INVITADO (aunque un ex barbero reinvitado conserve su PerfilBarbero) y para quien no tiene perfil; `servicios` son ids. `citasFuturas`: CONFIRMADA y PENDIENTE con anticipo vigente, con `iniciaEn` posterior a ahora (mismo criterio que BARBERO_CON_CITAS).
- POST invitaciones: siempre 201 `{ datos: { correo } }` (RN-ADM-D). Con cuenta activa y sin membresía crea INVITADO (BARBERO); INACTIVO vuelve a INVITADO en la misma fila (D-06); ACTIVO o INVITADO, nada. Sin cuenta, nada y sin aviso (D-45). Límite por barbería por hora `INVITACIONES_LIMITE_POR_HORA` (20 por defecto, D-15) con `express-rate-limit` en memoria (`limitarInvitacionesPorBarberia`, después de `validar`: solo cuentan las válidas). Audita `PERSONAL_INVITADO` solo si cambia una membresía.
- PATCH: al menos un campo. ACTIVO solo desde INACTIVO con PerfilBarbero; INACTIVO también cancela una invitación; `serviciosIds`, `puedeEditarHorario` y `nombreVisible` solo para barberos con PerfilBarbero (si no, 422). `serviciosIds` reemplaza el conjunto de `ServicioBarbero` (admite `[]`, sin UUIDs repetidos); todos los servicios deben pertenecer a la barbería, activos o inactivos (si alguno no existe o es de otra barbería, 404 NO_ENCONTRADO). BARBERO_CON_CITAS 409 con `detalles` `[{ id, iniciaEn }]` (RN-25, PO-10); ULTIMO_PROPIETARIO 409 (D-08). Si algo falla no se aplica ningún campo. Audita `PERSONAL_EDITADO` con `antes` y `despues` de los campos enviados.
- Concurrencia: en una transacción READ COMMITTED se bloquea la barbería (`FOR NO KEY UPDATE`, como PUT horarios), luego el PerfilBarbero y la Membresia (`FOR UPDATE`), y se revalida que quien actúa siga siendo propietario ACTIVO. POST /citas bloquea primero el PerfilBarbero: una reserva simultánea termina antes (y sale en BARBERO_CON_CITAS) o espera y ve al barbero INACTIVO o los servicios nuevos. Dos propietarios que se desactivan a la vez quedan en serie (D-08). Reintenta hasta 2 veces ante P2028, P2034 o 40P01.
- Registrar cita (T9.7, RES-16, D-66, D-67): POST /citas del personal reutiliza los pasos de `reservas` (bloqueo del barbero, vencidas, cruce del cliente solo con `clienteId`, respaldo `ex_citas_barbero_sin_cruce`) sin anticipo, anticipación mínima, máximo de días ni límite de citas activas (RN-PNL-C). Idempotencia por (`barberiaId`, `claveIdempotencia`): 200 con la misma cita, también ante P2002 de cualquiera de los dos índices. Privacidad: nombre y teléfono del cliente nunca van a logs ni a la auditoría (solo ids). Avisos `CITA_CREADA` tras el commit al barbero asignado y al cliente con cuenta, nunca a quien registra.
- Reasignar cita (T9.7, ADM-09, RN-PNL-B, D-64): PATCH /citas/:id/reasignar, solo P (B: 403; cita ajena: 404). En una transacción toma `FOR UPDATE` sobre los dos PerfilBarbero en orden de id, luego la cita, cancela las PENDIENTE vencidas del barbero nuevo y revalida con él (RECURSO_INACTIVO, SERVICIO_NO_OFRECIDO, FUERA_DE_HORARIO, BARBERO_NO_DISPONIBLE, HORARIO_OCUPADO; respaldo `ex_citas_barbero_sin_cruce`). Solo cambia `perfilBarberoId`. Audita `CITA_REASIGNADA` con ids y motivo, nunca nombre ni teléfono. Avisos tras el commit: CITA_CANCELADA al barbero anterior, CITA_CREADA al nuevo y al cliente con cuenta; nunca a quien actúa.
- Recalcula `publicada` en la misma transacción cuando PATCH personal cambia `estado` o `serviciosIds` (`recalcularPublicada` en `src/compartido/publicacion.ts`, D-07, RN-ADM-B).

### Estado de publicación (T2.7: ADM-13, D-07, D-33, RN-ADM-B)

- Una sola función `recalcularPublicada(tx, barberiaId)` en `src/compartido/publicacion.ts` toma `FOR NO KEY UPDATE` sobre la barbería y evalúa la regla completa D-07: barbería `activo`, al menos un día con `HorarioAtencion` general (`perfilBarberoId` nulo) y al menos un `PerfilBarbero` con membresía `BARBERO` `ACTIVO` y `Usuario.activo` (D-33) que ofrezca un servicio `activo`.
- Se llama dentro de la transacción de: crear servicio, PATCH servicio con `activo`, PUT horarios general, PATCH personal con `estado` o `serviciosIds`, PATCH `/invitaciones/:id` al `ACEPTAR` y cualquier futura desactivación de barbería. Las lecturas (`GET /barberias/:id`) y el resto de mutaciones no recalculan.

## Decisiones (para el PR)

- El procesado con sharp se repite aquí (igual al de la foto de referencia de `reservas`) para no tocar ese módulo; se puede unificar en `compartido` más adelante. La lectura del multipart (`leerImagen`) ya está en `compartido/imagen-subida.ts`.
- GET con `incluirInactivos=false` (o vacío) también se trata como pedido de Gestión: 422 para el propietario; no cae al listado público.
- Los textos de `ESTILOS_CORTE` son los de la especificación con la descripción empezando en mayúscula.
- DELETE sin imagen no crea registro de auditoría.
- Horarios: una cita que ya no cabía antes del cambio también sale en `citasAfectadas` (lista todas las que no caben con el horario nuevo). Las PENDIENTE con anticipo vencido no se listan (ya no ocupan, §4.7).
- Horarios: la pausa puede empezar en la apertura o terminar en el cierre (dentro, con bordes); la pausa del barbero no se compara con la del general.
- Personal: `citasFuturas` y BARBERO_CON_CITAS no cuentan las PENDIENTE con anticipo vencido (ya no ocupan, §4.7).
- Personal: `serviciosIds`, `puedeEditarHorario` o `nombreVisible` sobre un propietario, un INVITADO o un INACTIVO sin perfil da 422 (no hay PerfilBarbero que editar).
- Personal: en `serviciosIds`, los UUID repetidos dan 422 `DATOS_INVALIDOS`; un servicio inexistente o de otra barbería da 404 `NO_ENCONTRADO` (activos o inactivos de la barbería sí se aceptan).
- Personal: invitar a un correo de un usuario inactivo se trata como sin cuenta.

### Configuración y resumen (T9.3: PNL-02, PNL-03, ADM-13, D-07, RN-ADM-B, RN-20, RN-37, RN-38)

- `GET /configuracion`: siete pasos en orden (`DATOS`, `SERVICIOS`, `HORARIO`, `EQUIPO` requeridos; `HORARIO_BARBEROS`, `PORTADA`, `UBICACION` opcionales) y `progreso` solo con los requeridos. Los cuatro primeros salen de `evaluarPublicacion` (`src/compartido/publicacion.ts`), la misma función que usa `recalcularPublicada`, así que la causa de "no publicada" y `Barberia.publicada` no discrepan. `publicada` es lo que da esa regla. `HORARIO_BARBEROS`: con 0 barberos ACTIVOS está incompleto; si no, completo cuando todos tienen horario propio y `cantidad` son los que no (D-31).
- `GET /resumen?fecha?`: `fecha` AAAA-MM-DD local; por defecto hoy en `zonaHoraria` (RN-38, reloj de `compartido/reloj.ts`). `citas.total` cuenta todos los estados; `porAtender` = PENDIENTE y CONFIRMADA. `ingresos` (`sumarIngresos`, `src/compartido/ingresos.ts`, reutilizable por EST-01): pagos APROBADO FINAL más ANTICIPO de citas COMPLETADA, CANCELADA o AUSENTE (conservados); el REEMBOLSADO no suma (RN-37). `ocupacion`: minutos de citas PENDIENTE, CONFIRMADA y COMPLETADA de barberos ACTIVOS entre sus minutos laborables (horario propio menos pausa y bloqueos), entero redondeado y máximo 100; 0 sin minutos laborables. `proximas`: 5 citas PENDIENTE o CONFIRMADA desde ahora con la forma `<citaAgenda>` (`aCitaAgenda` de agenda). `avisos`: `CITAS_FUERA_DE_HORARIO` (mismo cálculo que RN-24), `CITAS_SIN_CERRAR` por barbero (RN-20: `pendienteDeCierre`), `INVITACION_PENDIENTE` por membresía y `BARBERO_SIN_HORARIO` por barbero.
- Solo propietario (barbero 403; sin membresía ACTIVO 404, D-18). Esquemas Zod en `src/compartido/contrato.ts` (copiar a `frontend/` y `web/`).
- `GET /configuracion`: `publicada` es el valor guardado `Barberia.publicada` (lo que ven los clientes); los pasos salen de `evaluarPublicacion`.
- `GET /resumen`: una cita PENDIENTE con `anticipoVenceEn` anterior a ahora no cuenta en `citas.porAtender`, `ocupacion` ni `proximas` (mismo criterio que `citasAfectadas` y la disponibilidad); `citas.total` la sigue contando.
