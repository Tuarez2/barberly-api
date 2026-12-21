# Módulo reservas

Disponibilidad, creación de citas, Mis citas y cancelación por el cliente (rebanada T3.2 a T3.5). Especificación: `docs/especificaciones/reservas.md`; algoritmo en la skill `disponibilidad-horarios`.

## Endpoints

| Método | Ruta                                      | Rol     | Éxito                        | Errores                                                                                                                                                                                                                                                                                                                                 | Tarea      |
| ------ | ----------------------------------------- | ------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| GET    | /api/v1/barberias/:id/disponibilidad      | Pub     | 200                          | NO_ENCONTRADO 404, RECURSO_INACTIVO 409, SERVICIO_NO_OFRECIDO 422, DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                                                                                                                  | T3.2       |
| GET    | /api/v1/barberias/:id/disponibilidad/dias | Pub     | 200                          | NO_ENCONTRADO 404, RECURSO_INACTIVO 409, SERVICIO_NO_OFRECIDO 422, DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                                                                                                                  | T3.2       |
| POST   | /api/v1/citas                             | Pub     | 201 (200 con clave repetida) | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401, NO_ENCONTRADO 404, RECURSO_INACTIVO 409, SERVICIO_NO_OFRECIDO 422, HORARIO_PASADO 422, ANTICIPACION_INSUFICIENTE 422, FECHA_DEMASIADO_LEJANA 422, FUERA_DE_HORARIO 422, BARBERO_NO_DISPONIBLE 409, HORARIO_OCUPADO 409, CRUCE_DEL_CLIENTE 409, LIMITE_DE_CITAS 409 | T3.3       |
| GET    | /api/v1/citas/mias                        | C       | 200                          | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                                                                                                                                                                                     | T3.4       |
| GET    | /api/v1/citas/:id                         | C, B, P | 200                          | NO_ENCONTRADO 404, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                                                                                                                                                                                       | T3.4, T4.2 |
| PATCH  | /api/v1/citas/:id/cancelar                | C       | 200                          | NO_ENCONTRADO 404, TRANSICION_INVALIDA 409, CANCELACION_TARDIA 409, DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                                                                                                                                                                                 | T3.5       |
| PATCH  | /api/v1/citas/:id/servicio                | C, B, P | 200                          | NO_ENCONTRADO 404, TRANSICION_INVALIDA 409, CANCELACION_TARDIA 409, RECURSO_INACTIVO 409, ANTICIPO_SUPERA_PRECIO 409, BARBERO_NO_DISPONIBLE 409, HORARIO_OCUPADO 409, CRUCE_DEL_CLIENTE 409, SERVICIO_NO_OFRECIDO 422, FUERA_DE_HORARIO 422, DATOS_INVALIDOS 422, 401                                                                   | T10.36     |
| PUT    | /api/v1/citas/:id/foto-referencia         | C       | 200                          | DATOS_INVALIDOS 422, ACCESO_DENEGADO 403, NO_ENCONTRADO 404, TRANSICION_INVALIDA 409, AUTENTICACION_REQUERIDA 401, INTERNO 500                                                                                                                                                                                                          | T4.11      |
| DELETE | /api/v1/citas/:id/foto-referencia         | C       | 204                          | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, AUTENTICACION_REQUERIDA 401                                                                                                                                                                                                                                                                     | T4.11      |

Las dos rutas de disponibilidad viven en `rutas.ts` de este módulo y se montan en `/barberias` junto a las de `barberias` (no se pisan). Orden por solicitud: `autenticar` (401) → consulta (422) → barbería, servicio y barbero (404, 409, 422). Sin `contextoBarberia`: cualquier usuario autenticado entra, sin membresía (§2.3).

### Consulta

Esquemas `esquemaConsultaDisponibilidad` y `esquemaConsultaDiasDisponibles` de `src/compartido/contrato.ts` (la app usa los mismos). Sin parámetros extra.

| Parámetro            | Regla                                                                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `servicioId`         | UUID, obligatorio                                                                                                                       |
| `barberoId`          | UUID del PerfilBarbero, opcional; sin él = Cualquiera disponible (RES-02). Vacío es inválido                                            |
| `fecha`              | Solo `/disponibilidad`: fecha local `AAAA-MM-DD` que exista (2026-02-30 es inválida)                                                    |
| `desde`              | Solo `/dias`: como `fecha`                                                                                                              |
| `hasta`              | Solo `/dias`: como `fecha`, no anterior a `desde`, rango de 1 a 31 días inclusive                                                       |
| `excluirCitaId`      | UUID opcional (D-71): ignora esa cita en el cálculo solo si pertenece al cliente autenticado                                            |
| `considerarMisCitas` | Booleano opcional (`true` \| `false`, D-112): si es `true`, marca/excluye cruces RN-08 con citas activas del usuario en cualquier local |

### Respuestas

- `GET /disponibilidad` → `{ "datos": { "fecha": "2026-12-02", "horarios": [{ "iniciaEn": "2026-12-02T14:00:00.000Z" }] } }`: inicios ascendentes en ISO UTC, sin repetir y sin barbero (D1). Con `considerarMisCitas=true`, cada horario agrega `cruzaConTuCita: boolean` (D-112).
- `GET /disponibilidad/dias` → `{ "datos": [{ "fecha": "2026-12-01", "disponible": true, "libres": 12, "cerrado": false, "primerInicio": "2026-12-01T14:00:00.000Z" }] }`: un elemento por día del rango pedido, en orden (D-110). Con `considerarMisCitas=true`, `libres`, `disponible` y `primerInicio` excluyen los inicios con cruce propio y se agrega `soloCruzaConTusCitas: boolean` (D-112).
- La app muestra las horas en la `zonaHoraria` que trae GET /barberias/:id (T3.2).

### Cálculo (skill `disponibilidad-horarios`, §8.6)

Por barbero y fecha local de la barbería (`Barberia.zonaHoraria`, con Luxon):

1. Horario propio del barbero recortado al general de la barbería (RN-05). Sin uno de los dos ese día, no trabaja (D-31, N1). `diaSemana` 0 = domingo (D5).
2. Se restan las pausas de ambos horarios, los Bloqueos suyos y los de toda la barbería (RN-26).
3. Se restan sus citas PENDIENTE y CONFIRMADA, semiabiertas `[iniciaEn, terminaEn)` (RN-04). Una PENDIENTE con `anticipoVenceEn` anterior o igual a ahora no ocupa (RN-34, §4.7).
4. Inicios en horas de reloj locales (:00, :15, :30, :45, D5) donde cabe `duracionMinutos` completa (RN-10).
5. Ninguno antes de ahora + `minutosMinAnticipacion` (RN-06; el inicio exacto se ofrece).
6. Solo fechas de hoy local a hoy local + `diasMaxAnticipacion` (RN-07, D5); fuera de esa ventana o en el pasado, lista vacía o `disponible` falso.

`/dias` usa el mismo cálculo del rango sin consultas por día (sin N+1) para obtener `libres`, `cerrado` y `primerInicio` (D-110).

### Candidatos y errores

- Con `barberoId`: solo ese barbero. Sin él: los barberos de la barbería con membresía ACTIVO, Usuario activo y el servicio asignado (`ServicioBarbero`, RN-23, D-33); se unen sus inicios sin repetir. Sin candidatos: 200 con lista vacía.
- Orden de errores: NO_ENCONTRADO → RECURSO_INACTIVO → SERVICIO_NO_OFRECIDO.
  - NO_ENCONTRADO 404: barbería inexistente, que no es UUID, inactiva o no publicada (también para sus miembros, D7); servicio o barbero inexistente o de otra barbería (SEG-02); barbero con Usuario inactivo (D-33) o con membresía INVITADO (nunca fue público), como un barbero ajeno.
  - RECURSO_INACTIVO 409: servicio inactivo (con y sin `barberoId`); barbero de la barbería con membresía INACTIVO y `barberoId` explícito.
  - SERVICIO_NO_OFRECIDO 422: barbero de la barbería que no ofrece el servicio (RN-23).

### Rendimiento (RNF-01)

Seis consultas como máximo, sin importar días ni barberos: barbería, servicio y barbero (o candidatos) en paralelo, y luego horarios, bloqueos y citas del rango de todos los candidatos (`perfilBarberoId: { in: candidatos }`) en paralelo. Todo lo demás se calcula en memoria. Las citas se leen con `iniciaEn` entre el inicio del rango menos un día y su fin (ninguna cita dura más de un día), para usar el índice `(perfilBarberoId, iniciaEn, estado)`. Si el rango cae entero fuera de la ventana o no hay candidatos, no se leen horarios, bloqueos ni citas.

### Decisiones (para el PR)

- Membresía INACTIVO de la misma barbería con `barberoId` explícito → RECURSO_INACTIVO; INVITADO → NO_ENCONTRADO (revisor-seguridad: un invitado nunca fue público). Sin `barberoId`, ninguno de los dos cuenta.
- Usuario inactivo (D-33) o barbero de otra barbería → NO_ENCONTRADO.
- Orden: NO_ENCONTRADO → RECURSO_INACTIVO → SERVICIO_NO_OFRECIDO.
- Estos GET solo leen: una PENDIENTE vencida (RN-34) cuenta como libre sin modificarla; la cancelan el proceso programado y POST /citas.
- Cualquiera disponible = unión sin repetir de los inicios de los candidatos.
- Una PENDIENTE sin `anticipoVenceEn` (no debería existir) ocupa el horario.
- Zona horaria inválida en la base (`IANAZone.isValidZone`): 500 INTERNO (dato corrupto, el detalle va al log).
- El bucle de fechas se acota también por `MAXIMO_DIAS_DISPONIBILIDAD` (31), además de la validación de la consulta.
- Librería nueva `luxon` (con `@types/luxon`): la fijan la skill `disponibilidad-horarios` y `arquitectura-api` para horarios locales y zonas IANA.

## POST /citas (T3.3, RES-06)

`rutasCitas` se monta en `/citas`. Orden por solicitud: `autenticar` (401) → cuerpo (422) → servicio. Cualquier usuario autenticado reserva como cliente (D-31, N2).

### Cuerpo

`esquemaCrearCita` de `src/compartido/contrato.ts` (estricto: campo extra → DATOS_INVALIDOS).

| Campo               | Regla                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `barberiaId`        | UUID                                                                                                                      |
| `servicioId`        | UUID                                                                                                                      |
| `barberoId`         | UUID del PerfilBarbero, opcional; sin él = Cualquiera disponible (CU-07 A3)                                               |
| `iniciaEn`          | ISO 8601 con hora y zona (`Z` o cualquier desfase), en un bloque de 15 minutos sin segundos (RN-10, D6); se guarda en UTC |
| `notas`             | Texto opcional, se recorta, máximo 200 y sin caracteres de control (RES-12); vacío = `null`                               |
| `claveIdempotencia` | UUID; único por cliente (D2)                                                                                              |
| `consultaEstiloId`  | UUID opcional de la ConsultaEstilo que originó la reserva (IA-05, RES-13, D-37)                                           |

### Respuesta

`{ "datos": <cita> }` con `id, estado, iniciaEn, terminaEn, duracionReserva, precioReserva ("8.00"), notas, anticipoVenceEn, barberia { id, nombre, direccion, telefono }, servicio { id, nombre }, barbero { id, nombreVisible, urlFoto }, canceladaEn, motivoCancelacion, cancelacionTardia, puedeCancelar` (D4; `cancelacionTardia`: la barbería la canceló con menos de 2 horas, E4B.L, D-80). 201 al crear; 200 si la clave ya existía.

### Flujo (skill `reservas-concurrencia`, orden de §8.5)

1. Idempotencia (D2): si existe una cita del cliente con esa clave, 200 con ella sin revalidar (aunque la barbería ya no esté publicada o el cuerpo difiera).
2. Barbería, servicio y barbero con la misma validación que la disponibilidad (NO_ENCONTRADO → RECURSO_INACTIVO → SERVICIO_NO_OFRECIDO) y candidatos ordenados por id.
   Con `consultaEstiloId` (D-37): debe ser una ConsultaEstilo del mismo usuario y de la misma barbería; si es de otro usuario, de otra barbería o no existe, NO_ENCONTRADO y no se crea la cita.
3. Transacción READ COMMITTED (10 s): `FOR UPDATE` de los barberos candidatos por id ascendente → cancela sus PENDIENTE con `anticipoVenceEn` ≤ ahora ("Anticipo vencido", `canceladaPorId` nulo, auditadas como `ANTICIPO_VENCIDO`, RN-34) → `FOR UPDATE` del cliente → vuelve a buscar la clave (dos solicitudes simultáneas con la misma clave: 201 y 200) → revalida con lecturas actuales: pasado, anticipación mínima y máxima (RN-06, RN-07, D5) → jornada, pausas, bloqueos y citas con el mismo cálculo de la disponibilidad (FUERA_DE_HORARIO, BARBERO_NO_DISPONIBLE, HORARIO_OCUPADO) → cruce y límite del cliente (RN-08, RN-09; ignoran sus PENDIENTE vencidas con otros barberos) → inserta con `terminaEn`, `precioReserva` y `duracionReserva` copiados (RN-02, RN-03) → con `consultaEstiloId`, guarda `ConsultaEstilo.citaId` solo si estaba nulo (la consulta queda con su primera cita, aunque esta se cancele) → audita `CITA_CREADA` con el cliente como actor.
4. Estado inicial (RN-12): CONFIRMADA; cuando aplica el anticipo, PENDIENTE con política, pago y vencimiento al iniciar la cita o al agotar el plazo (15, 30 o 60 minutos), lo que suceda primero (D-89).
5. Respaldo (D-19): la violación de `ex_citas_barbero_sin_cruce` → HORARIO_OCUPADO; un P2002 del único `(clienteId, claveIdempotencia)` relee la cita y responde 200. P2028, P2034 y 40P01 repiten la transacción hasta 2 veces.

Cualquiera disponible: de los candidatos que pueden atender, el de menos citas activas (PENDIENTE vigente o CONFIRMADA) ese día local, empate por menor id. Si ninguno puede, el error del candidato que llegó más lejos en el orden de §8.5; sin candidatos, HORARIO_OCUPADO.

### Decisiones (para el PR)

- RN-09 cuenta las citas activas con `iniciaEn` ≥ ahora en esa barbería.
- Con Cualquiera disponible y ningún barbero libre, el código es el del candidato que llegó más lejos (FUERA_DE_HORARIO < BARBERO_NO_DISPONIBLE < HORARIO_OCUPADO); sin candidatos, HORARIO_OCUPADO.
- `claveIdempotencia` se guarda en minúsculas.
- `consultaEstiloId` se comprueba antes de la transacción (una consulta no cambia de usuario ni de barbería); la actualización de `citaId` repite el filtro y exige `citaId` nulo. Con una clave repetida (D2) responde la cita existente sin mirar la consulta.
- Las fotos de referencia de las PENDIENTE canceladas se borrarían tras el commit; AlmacenArchivos y RES-14 aún no existen, así que hoy no hay nada que borrar.

## Mis citas y detalle (T3.4, RES-07 a RES-09)

`GET /citas/mias` va antes de `GET /citas/:id` en `rutas.ts` para que `mias` no se tome como id. Cualquier usuario autenticado ve solo sus citas como cliente, de cualquier barbería (SEG-05); el personal no ve aquí las de sus clientes. Orden: `autenticar` (401) → consulta (422, solo en `/mias`) → servicio filtrado por `clienteId`.

### Consulta de `/mias`

`esquemaConsultaMisCitas` de `src/compartido/contrato.ts` (estricto: parámetro extra → DATOS_INVALIDOS).

| Parámetro         | Regla                                                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `estado`          | Uno o varios de PENDIENTE, CONFIRMADA, COMPLETADA, CANCELADA, AUSENTE separados por coma; mayúsculas; vacío es inválido |
| `desde` / `hasta` | ISO 8601 con zona; filtran `iniciaEn` inclusive                                                                         |
| `pagina`          | Entero ≥ 1, por defecto 1                                                                                               |
| `limite`          | Entero de 1 a 50, por defecto 10                                                                                        |

### Respuestas

- `GET /citas/mias` → `{ "datos": [<cita resumida>], "meta": { "pagina", "limite", "total" } }`. `<cita resumida>` = `<cita>` sin `notas`, sin `barberia.direccion` y sin `canceladaEn` ni `motivoCancelacion`; trae `puedeCancelar` y `barberia { id, nombre, telefono }`. Orden (D3): `iniciaEn` ascendente si todos los estados pedidos son PENDIENTE o CONFIRMADA; si no, o sin `estado`, descendente; empate por id. Próximas = `estado=PENDIENTE,CONFIRMADA&desde=<ahora>`; historial = `estado=COMPLETADA,CANCELADA,AUSENTE`.
- `GET /citas/:id` → `{ "datos": <cita> }` completa para el cliente dueño. Cita de otro usuario, inexistente o id que no es UUID: el mismo NO_ENCONTRADO (PO-06).
- T4.2 (AGE-04, AGE-07, AGE-11, D-41): el barbero asignado y el propietario con membresía ACTIVO en la barbería (activa) de la cita reciben `<cita>` más `cliente: { nombre, telefono }` (cita manual: `nombreCliente`, `telefonoCliente`; sin correo ni id, RNF-17) y `pendienteDeCierre` (CONFIRMADA y `terminaEn` + 24 h ≤ ahora, RN-20); su `puedeCancelar` es activa e `iniciaEn` > ahora, sin plazo (RN-14). Un barbero no asignado, el personal de otra barbería o con membresía INACTIVO: NO_ENCONTRADO. Si el usuario es personal con acceso y a la vez el cliente, recibe la vista del personal; un barbero no asignado que reservó como cliente recibe la del cliente (D-31). Contrato: `esquemaRespuestaDetalleCita` (unión de `CitaPersonal` y `Cita`; se distingue con `'cliente' in datos`). `urlFotoReferencia`, `montoSugerido` y pago llegan en otras tareas.
- `puedeCancelar` (D4, RN-13): PENDIENTE o CONFIRMADA y `iniciaEn − ahora() ≥ minutosMinCancelacion` de la barbería de la cita (el límite exacto vale).

### Decisiones (para el PR)

- `desde` posterior a `hasta` no es error: lista vacía.
- `estado` repetido dentro de la lista (`CONFIRMADA,CONFIRMADA`) se acepta y cuenta una vez.
- `desde` y `hasta` aceptan cualquier desfase además de `Z`, como `iniciaEn` de POST /citas.

## Cancelar (T3.5, RES-10, HU-RES-02)

`PATCH /citas/:id/cancelar`. Orden: `autenticar` (401) → cuerpo (422) → servicio: propiedad (404, PO-06) → estado (409 TRANSICION_INVALIDA, RN-16) → plazo (409 CANCELACION_TARDIA, RN-13). Propiedad = `clienteId` del usuario autenticado; el personal de la barbería de la cita recibe NO_ENCONTRADO aquí (B y P cancelan con motivo en la etapa 4). Id que no es UUID: NO_ENCONTRADO.

### Cuerpo

`esquemaCancelarCita` de `src/compartido/contrato.ts` (estricto: campo extra → DATOS_INVALIDOS). Sin cuerpo = `{}`.

| Campo    | Regla                                                                                                                         |
| -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `motivo` | Texto opcional, se recorta, máximo 200 (`MAXIMO_MOTIVO_CANCELACION`), sin caracteres de control ni de formato; vacío = `null` |

### Flujo

1. Transacción READ COMMITTED (10 s): lee la cita por `id` y `clienteId` y valida propiedad, estado y plazo con `ahora()`: `iniciaEn − ahora ≥ minutosMinCancelacion` de la barbería de la cita (límite exacto incluido; ya empezada = CANCELACION_TARDIA con `detalles.telefono` de esa barbería).
2. Una sola actualización condicionada (`id`, `clienteId`, estado PENDIENTE o CONFIRMADA y plazo): guarda `estado` CANCELADA, `canceladaPorId` (el cliente), `canceladaEn` y `motivoCancelacion` (RN-17). Si no cambia filas (otra solicitud la canceló antes), relee la cita para dar el error correcto (NO_ENCONTRADO o TRANSICION_INVALIDA).
3. Audita `CITA_CANCELADA` con el cliente como actor y la barbería de la cita (`antes`/`despues` con estado, quién y cuándo). De varias solicitudes simultáneas solo una actualiza: un 200, las demás TRANSICION_INVALIDA y un solo registro.
4. Responde 200 `{ "datos": <cita> }` ya CANCELADA, con `puedeCancelar` falso. El horario queda libre al instante (RN-15): la CANCELADA no cuenta para la disponibilidad ni para `ex_citas_barbero_sin_cruce`.

### Decisiones (para el PR)

- La auditoría no guarda el texto del motivo (queda en la cita).
- La foto de referencia se suelta al cancelar y se borra del almacén tras el commit (T4.11); si falla, queda una advertencia en el log.
- "Un solo aviso" de la especificación: las notificaciones (NOT) aún no existen; al agregarlas se envían solo cuando la actualización condicionada cambió la fila.

## Pruebas

`detalle-cita-personal.prueba.ts`: GET /citas/:id para el barbero asignado y el propietario (T4.2: cliente, cita manual, `puedeCancelar` RN-14, `pendienteDeCierre` RN-20 en el límite, D-41, D-18, SEG-05, D-31). `mis-citas.prueba.ts`: GET /citas/mias (orden D3, filtros, paginación, resumida, SEG-05, validación, sesión) y GET /citas/:id (completa, cancelada, `puedeCancelar` D4, PO-06, id no UUID). `disponibilidad.prueba.ts`: forma de la respuesta, casos límite de la skill (hueco exacto, cierre, anticipación mínima exacta, PENDIENTE vencida y vigente, bloqueos de barbero y de toda la barbería, cita a las 20:00 locales), RN-05 con horario propio y general, D5 (domingo, ventana por fecha local, Europe/Madrid), Cualquiera disponible, `/dias`, validación de la consulta, sesión, visibilidad (D7), aislamiento (SEG-02), D-33, solo lectura, RNF-01 (5 barberos y 1.000 citas en menos de 1 s) y documentación. `cancelar-cita.prueba.ts`: PATCH /citas/:id/cancelar (PO-08 en el límite exacto y a 119 min, RN-13 con la barbería de la cita, PENDIENTE, ya empezada, PO-09 y estados finales, orden propiedad → estado → plazo, motivo y cuerpo, RN-15 con nueva reserva, RN-17 quién, cuándo y motivo, auditoría única con solicitudes simultáneas, PO-06 con otra barbería y el personal, sesión y documentación). `cancelacion-tardia.prueba.ts`: E4B.L, D-80 (el barbero a 119 min, el propietario, 120 exactos, el cliente y el sistema; aviso tardío al cliente y `cancelacionTardia`). `crear-cita.prueba.ts`: POST /citas (PO-01 a PO-05, RN-02 a RN-12, RN-34, idempotencia D2, Cualquiera disponible, D-31, SEG-02, D7, D-33, N3, orden de §8.5, cuerpo, sesión, concurrencia real y documentación). Bruno: `bruno/reservas/` (cancelar usa `citaId` de "Mis citas próximas" y `citaTardiaId` a mano; el entorno `local` trae `barberiaId`, `servicioId` y `barberoId` de las semillas).

## Foto de referencia (T4.11, RES-14, RN-27, RN-31, SEG-14, D-38, CU-07 A6)

- `PUT /citas/:id/foto-referencia`: `autenticar` (401) → multipart `imagen` con `leerImagen` de `compartido/imagen-subida.ts` (en memoria, 5 MB, JPEG o PNG por contenido, sin otros campos; 422) → servicio: propiedad (404; barbero asignado o propietario: 403) → PENDIENTE o CONFIRMADA antes del inicio (409) → `sharp` (1024 px, JPEG 80, sin metadatos) → `AlmacenArchivos.guardar` → transacción con la fila bloqueada y actualización condicionada. Si no actualiza (cancelada entre medias) o falla, se borra el archivo recién subido; la foto anterior se borra tras el commit.
- `DELETE /citas/:id/foto-referencia`: 204 siempre para el dueño (también sin foto o en estado final).
- `urlFotoReferencia` (`urlTemporal` de 10 minutos; nula sin foto o en estado final) en `GET /citas/:id` y en la respuesta del PUT; la clave nunca se expone.
- `AlmacenArchivos` vive en `src/compartido/almacen-archivos.ts`: `memoria` (pruebas), `local` (carpeta `almacen/`, servida por `GET /api/v1/almacen/*` solo con `ALMACEN_TIPO=local`; las claves `citas/` exigen la firma HMAC y el vencimiento de `urlTemporal`), `s3` aún no implementado. La firma usa una clave derivada de `JWT_SECRETO`.
- Pruebas: `foto-referencia.prueba.ts`. Bruno: `poner-foto-referencia.bru`, `quitar-foto-referencia.bru`, `poner-foto-referencia-ajena.bru`.

## Limpieza de archivos (T8.25, RN-20, RN-27, RN-31, RN-AGE-A, §8.7, D-22, D-60)

Trabajo `limpiar-archivos` de pg-boss, cada hora en punto (`0 * * * *`, UTC). Función `limpiarArchivos` en `src/tareas/limpiar-archivos.ts`; devuelve `{ vencidas, huerfanas, fallidas, noReconocidas }`.

- Candado: toda la ejecución corre en una transacción con `pg_try_advisory_xact_lock`; si otra ejecución lo tiene, devuelve todo en 0 sin tocar nada. Las actualizaciones de citas no van en esa transacción: cada reclamo se confirma solo.
- Fase 1, reclamo: citas PENDIENTE o CONFIRMADA con foto y `terminaEn` anterior a ahora menos 7 días. Se pone `archivoFotoReferencia` en null con una actualización condicionada (id, clave y estado); solo si afectó una fila se elimina el archivo. El estado de la cita no cambia. Si el borrado falla, cuenta en `fallidas` (aviso con `citaId` y código del error) y la fase 2 lo reintenta la hora siguiente, sin tocar la cita.
- Fase 2, barrido de `citas/`: borra la clave si la cita no existe, está en estado final o ya venció (`terminaEn` + 7 días), y la clave no es la de la columna (si la cita es final se borra aunque coincida: dato antiguo, sin tocar la cita). Una cita activa no vencida nunca pierde archivos. Las claves intentadas en la fase 1 se saltan en esa ejecución.
- Claves no reconocidas: las que no son `citas/<uuid>/...` se cuentan en `noReconocidas` y no se borran.
- `LIMITE_BARRIDO_POR_EJECUCION = 500`: máximo de borrados del barrido por hora; lo que sobre sigue la hora siguiente. La fase 1 toma como máximo 500 citas por ejecución y ambas fases se cortan a los 8 minutos (`cortadaPorTiempo` en el log); lo pendiente sigue la hora siguiente.
- Errores: si la ejecución falla se relanza `limpiar-archivos fallo: <código>`, sin el mensaje original (puede traer rutas, SEG-14).
- Log: un `info` final solo con conteos y si se alcanzó el tope; nunca claves, rutas ni datos del cliente (RN-27).
- Pruebas: `src/tareas/limpiar-archivos.prueba.ts`.
