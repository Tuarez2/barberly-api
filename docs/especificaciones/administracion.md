# Especificación: administracion

## Propósito
Que el propietario (panel web, D-10) configure su barbería: datos y portada, servicios, personal y horarios, y vea las citas de la barbería (etapa 4; ADM-08 en la etapa 5).

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| ADM-01 | Editar nombre, descripción, dirección, teléfono; subir y quitar la portada | Debe |
| ADM-02, ADM-14 | Crear, editar, desactivar y reactivar servicios, con `etiquetasEstilo` (códigos de la lista fija `ESTILOS_CORTE`, D-49) | Debe |
| ADM-03 | Definir qué servicios ofrece cada barbero | Debe |
| ADM-04 | Invitar barberos por correo, ver su estado, activarlos y desactivarlos | Debe |
| ADM-05, ADM-06 | Horario por día de la barbería y de cada barbero (dentro del de la barbería) | Debe, Debería |
| ADM-07 | Feriados y cierres puntuales: son los bloqueos de `agenda.md` (POST, GET, DELETE `/barberias/:id/bloqueos`) | Debería |
| ADM-08 | Listar las citas de la barbería con filtros (esbozo, T4.5, etapa 5) | Debe |

Fuera: ADM-09 a ADM-13 y ADM-15 (ver Fuera de alcance).

## Reglas aplicables
RN-05, RN-21 a RN-26, D-07; nuevas RN-ADM-A a RN-ADM-D en docs/reglas.md. Rutas del propietario (P): sin membresía ACTIVO en la barbería, NO_ENCONTRADO (D-18); barbero de la barbería, ACCESO_DENEGADO (§2.4); servicio, membresía o cita de otra barbería, NO_ENCONTRADO. Todas auditan y los campos extra dan DATOS_INVALIDOS.

## Modelo
Referencia: DERCAS §9.2 (Barberia, Servicio, ServicioBarbero, Membresia, PerfilBarbero, HorarioAtencion).
- Portada: `archivoPortada` (clave `barberias/<id>/portada-<uuid>.jpg`, pública); la API responde `urlPortada` (null sin portada). Foto del barbero: `barberos/<perfilBarberoId>/foto-<uuid>.jpg`.
- Invitación (CU-20, D-40): se busca el Usuario por `correo` en minúsculas. Firebase solo crea usuarios con correo verificado, así que la Membresia INVITADO queda ligada al `usuarioId`, no al correo; la acepta solo ese usuario (`PATCH /invitaciones/:id`, autenticacion.md). Un usuario sin `firebaseUid` que canjea su token se vincula por correo y conserva sus membresías. Sin cuenta: no se crea nada, no se envía aviso (D-45: el propietario lo comunica) y quien se registre después necesita una invitación nueva. Al aceptar se crea PerfilBarbero (`nombreVisible` = nombre del usuario, `puedeEditarHorario` falso).

Contratos (prefijo /api/v1; rol P salvo que se diga otra cosa):
- PATCH /barberias/:id `{ nombre?, descripcion?, direccion?, telefono?, latitud?, longitud? }` (al menos uno; validaciones y teléfono como POST /barberias, autenticacion.md; `latitud` `-90..90` y `longitud` `-180..180` deben enviarse juntas o ambas `null` para quitar el pin, si solo viene una → `DATOS_INVALIDOS`, D-58; rechaza `tambienAtiende` y `telefonoPropietario`, D-150, D-151) → 200 con la forma de su 201 más `urlPortada`, `latitud` y `longitud`. Las reglas de reserva y el anticipo (ADM-10, ADM-15) van en `PATCH /barberias/:id/reglas` (`panel-2.md`). En el panel web, Datos de la barbería (`/barberia`) permite ubicar el pin en un mapa libre (Leaflet + OpenStreetMap, sin clave de pago). Las reseñas de la barbería (`/resenas`, solo lectura y reportar) se especifican en `docs/especificaciones/resenas.md` (D-57).
- PUT /barberias/:id/portada: multipart, campo `imagen` (multer en memoria, 5 MB, JPEG o PNG por contenido, sharp 1024 px, JPEG 80, sin metadatos; skill almacen-archivos) → 200 `{ datos: { urlPortada } }`. Reemplaza: la clave vieja se elimina tras el commit. DELETE → 204, también sin portada. Foto del barbero: mismas reglas, B (propia) o P.
- POST /barberias/:id/servicios `{ nombre, descripcion?, etiquetasEstilo?, precio, duracionMinutos }` → 201 `{ datos: <servicio> }`; `<servicio>`: `{ id, nombre, descripcion, etiquetasEstilo, precio, duracionMinutos, activo }`. `nombre` 1 a 80 y único en la barbería, `descripcion` hasta 300, `etiquetasEstilo` arreglo de `codigo` de `ESTILOS_CORTE` (D-49; sin repetir, puede ir vacío, por defecto `[]`; un código fuera de la lista o repetido es DATOS_INVALIDOS), `precio` > 0 con 2 decimales (RN-22), `duracionMinutos` múltiplo de 15 de 15 a 240 (RN-22); incumplir cualquiera, o un nombre repetido, es DATOS_INVALIDOS.
- PATCH /barberias/:id/servicios/:servicioId: los mismos campos y `activo`, al menos uno → 200. Nunca se elimina (RN-21): desactivar con citas futuras es válido y las citas conservan precio y duración (RN-02, RN-03); reservar uno inactivo da RECURSO_INACTIVO.
- GET /barberias/:id/servicios `?incluirInactivos=true` (Hueco 3): solo P; trae activos e inactivos con `<servicio>`; otro rol, ACCESO_DENEGADO. Sin el parámetro no cambia (busqueda.md).
- PUT /barberias/:id/horarios (P; B solo con `barberoId` propio y `puedeEditarHorario` verdadero; D-44: el `barberoId` de un compañero o de otra barbería da NO_ENCONTRADO 404; el propio sin `puedeEditarHorario`, o sin `barberoId`, ACCESO_DENEGADO 403) `{ barberoId?, horarios: [{ diaSemana, horaApertura, horaCierre, inicioPausa?, finPausa? }] }`: reemplaza todo el horario (barbería, o del barbero si hay `barberoId`, D-44); un día sin fila queda cerrado (D-31). Horas `HH:mm` en bloques de 15 min (RN-10), `diaSemana` 0 a 6 sin repetir, cierre > apertura, pausa completa y dentro del horario; si no, DATOS_INVALIDOS. Horario de barbero fuera del de la barbería: FUERA_DE_HORARIO (RN-05). 200 `{ datos: { horarios, citasAfectadas: [{ id, iniciaEn, terminaEn, barbero: { id, nombreVisible }, servicio: { id, nombre } }] } }`: PENDIENTE o CONFIRMADA futuras que ya no caben (RN-24); se guarda igual y no se cancela nada. `?simular=true` (T9.15): ejecuta la misma validación, los mismos permisos y los mismos errores y calcula las mismas `citasAfectadas`, pero NO guarda nada (sin auditoría y sin recalcular `publicada`); responde 200 con la misma forma `{ datos: { horarios, citasAfectadas } }`, donde `horarios` es lo que quedaría. `simular` solo acepta `true` o `false`; cualquier otro valor es DATOS_INVALIDOS.
- GET /barberias/:id/horarios `?barberoId?` (D-44; P todos, B el general y el suyo; el `barberoId` de un compañero o de otra barbería: NO_ENCONTRADO 404; B consulta el suyo aunque no tenga `puedeEditarHorario`, es solo lectura) → 200 `{ datos: [{ barberoId, diaSemana, horaApertura, horaCierre, inicioPausa, finPausa }] }`; `barberoId` nulo = barbería; sin filtro, todos.
- GET /barberias/:id/personal `?pagina&limite` (`limite` máximo 50, como las demás listas; mayor: DATOS_INVALIDOS) → 200 `{ datos: [{ membresiaId, rol, estado, usuario: { nombre, correo }, barbero: { id, nombreVisible, urlFoto, puedeEditarHorario, servicios: [servicioId] } | null, citasFuturas }], meta }` por nombre; `barbero` es null en INVITADO; `citasFuturas` cuenta PENDIENTE y CONFIRMADA con `iniciaEn` > ahora.
- POST /barberias/:id/personal/invitaciones `{ correo }` → 201 `{ datos: { correo } }` idéntico exista o no la cuenta, ya sea miembro o no (CU-20 A1, RN-ADM-D). Con cuenta y sin membresía: crea INVITADO (rol BARBERO); INACTIVO la devuelve a INVITADO (D-06); ACTIVO o INVITADO: sin cambios. Límite (D-15): 20 invitaciones por hora por barbería (valor configurable, `INVITACIONES_LIMITE_POR_HORA`), el exceso da DEMASIADAS_SOLICITUDES 429. Riesgo residual aceptado: la fila INVITADO en GET personal revela al propietario qué correos tienen cuenta; solo ve su barbería y el límite frena la enumeración (RN-ADM-D).
- PATCH /barberias/:id/personal/:membresiaId `{ estado?, atiende?, serviciosIds?, puedeEditarHorario?, nombreVisible? }` (D-150): `estado` ACTIVO (solo desde INACTIVO con PerfilBarbero en BARBERO; en PROPIETARIO conserva su `atiende` previo y solo exige cupo si ya atendía) o INACTIVO (también cancela una invitación); `atiende` solo aplica sobre la membresía PROPIETARIO del propio solicitante (otro propietario → `403 ACCESO_DENEGADO`; BARBERO → `422 DATOS_INVALIDOS`): `true` crea o reactiva `PerfilBarbero` asegurando `puedeEditarHorario = true` con `verificarCupoBarbero` (idempotente y bloqueado con `FOR NO KEY UPDATE`/`FOR UPDATE`), `false` apaga `atiende` sin borrar el perfil ni tocar `rol`/`estado` y responde `409 BARBERO_CON_CITAS` si hay citas futuras; `serviciosIds` reemplaza el conjunto (de la barbería, activos o no; si no, NO_ENCONTRADO); `serviciosIds` y `nombreVisible` aplican a BARBERO o a PROPIETARIO con perfil que atiende; `puedeEditarHorario` no aplica a propietarios (`DATOS_INVALIDOS`). ACTIVO a INACTIVO con citas futuras: BARBERO_CON_CITAS con `detalles` = citas `{ id, iniciaEn }` (RN-25, PO-10); último propietario ACTIVO: ULTIMO_PROPIETARIO (D-08). 200 `{ datos: <elemento de personal> }`.
- GET /barberias/:id/citas `?desde&hasta&barberoId?&estado?&pagina&limite` (ADM-08; desde y hasta AAAA-MM-DD locales como agenda.md; `estado` varios por coma; máximo 50) → 200 `{ datos: [<citaAgenda> + precioReserva], meta }` por `iniciaEn` descendente.
- `etiquetasEstilo` (D-49, D-131): en PATCH, el arreglo reemplaza el conjunto (`[]` lo vacía). La lista vive como constante `ESTILOS_CORTE` en `src/compartido/contrato.ts` (copias en app y panel): 111 cortes del diccionario con `codigo`, `nombre`, `descripcion`, `otrosNombres`, `familia`, `vista`, `recomendable` y `popular`. Se pueden marcar todos, también los de catálogo.
- Selector del panel (D-131): elegidos arriba con opción de quitarlos, «Los más pedidos», familias plegadas con contador, «Marcar toda la familia» y «Quitar todos», y buscador por nombre y otros nombres sin tildes ni mayúsculas. Los de catálogo llevan «El asesor no lo sugiere, pero tus clientes lo verán en tus trabajos». Sin cortes elegidos: «Marca los cortes que incluye para que el asesor lo sugiera. Si no es un corte, déjalo vacío.» La lista de servicios no avisa de los que no tienen cortes.
- En BD, `Servicio.etiquetasEstilo` es `text[]` con los códigos (migración; el texto previo no tiene datos que conservar). Ninguna ruta pública lo expone (busqueda.md); `GET servicios?incluirInactivos=true` lo trae.
- Qué recalcula `publicada` (D-07, RN-ADM-B, D-150): en la misma transacción de cada mutación que cambia uno de sus datos, la barbería afectada se evalúa con la regla completa (activa, un servicio activo, un día con HorarioAtencion general, un barbero ACTIVO —o propietario ACTIVO con `atiende = true`— que ofrezca un servicio activo). Cambian el resultado: crear o PATCH de servicio (`activo`), PUT horarios general, PATCH personal (`estado`, `atiende`, `serviciosIds`), PATCH `/invitaciones/:id` al aceptar (nueva membresía ACTIVO con PerfilBarbero y sin servicios: normalmente no publica hasta que se le asignan, pero se recalcula igual; rechazar no cambia nada) y la desactivación de la barbería. Invitar, PATCH `/barberias/:id`, portada, foto y bloqueos no. Las lecturas no recalculan: GET `/barberias/:id` devuelve a los miembros ACTIVO (T2.7) el valor guardado de `publicada` y `activo` (busqueda.md); el indicador de causa (ADM-13) sigue fuera.

## API
| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| PATCH | /barberias/:id | P | 200 |
| PUT, DELETE | /barberias/:id/portada | P | 200, 204 |
| PUT, DELETE | /barberias/:id/barberos/:barberoId/foto | B (propia), P | 200, 204 |
| POST, PATCH | /barberias/:id/servicios, .../servicios/:servicioId | P | 201, 200 |
| GET | /barberias/:id/servicios?incluirInactivos=true | P | 200 |
| PUT, GET | /barberias/:id/horarios (D-44) | P (B con permiso) | 200 |
| GET, PATCH | /barberias/:id/personal, .../personal/:membresiaId | P | 200 |
| POST | /barberias/:id/personal/invitaciones | P | 201 |
| GET | /barberias/:id/citas | P | 200 |

## Errores
DATOS_INVALIDOS, AUTENTICACION_REQUERIDA, ACCESO_DENEGADO, NO_ENCONTRADO, FUERA_DE_HORARIO, BARBERO_CON_CITAS, ULTIMO_PROPIETARIO, DEMASIADAS_SOLICITUDES (invitaciones). Ver docs/errores.md. Sin errores nuevos.

## Pantallas
Tomadas de docs/pantallas.md (panel; la de la app, D-44).

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Datos de la barbería | 17:1333 | /gestion/datos |
| Servicios / Editar servicio / Agregar servicio | 17:1367 / 18:1233 / 23:2107 | /gestion/servicios, .../:servicioId, .../nuevo |
| Personal / Detalle de barbero / Invitar barbero | 18:1273 / 18:1315 / 18:1347 | /gestion/personal, .../:membresiaId, .../invitar |
| Citas futuras de barbero | 23:2168 | /gestion/personal/:membresiaId/citas |
| Horarios (con citas afectadas 18:1424) / Editar día | 18:1365 / 23:2025 | /gestion/horarios, /gestion/horarios/:dia |
| Feriados y cierres / Agregar cierre (agenda.md) | 23:2063 / 23:2085 | /gestion/horarios/cierres, .../nuevo |
| Mi disponibilidad (con permiso 79:1274) / Editar mi día | 79:1206 / 79:1363 | (barbero)/disponibilidad, .../[dia] |

## Criterios de aceptación
- HU-ADM-01: Dado un servicio válido ("Corte", "25.00", 30), cuando POST servicios, entonces 201 y GET público lo lista; con precio 0, duración 20 o 255, o nombre repetido: DATOS_INVALIDOS.
- HU-ADM-01, RN-21: Dado un servicio con una cita futura a "25.00", cuando PATCH `{ precio: "30.00", activo: false }`, entonces 200, la cita conserva "25.00" y el público ya no lo muestra; PATCH `{ activo: true }` lo restituye.
- Hueco 3: Dado un servicio inactivo, cuando P pide `incluirInactivos=true`, entonces lo ve con `activo` falso; un barbero recibe ACCESO_DENEGADO.
- D-49: Dado POST servicios con `etiquetasEstilo: ["fade","undercut"]`, entonces 201 y `<servicio>` las devuelve como arreglo; omitido o `[]` da `[]`; `["fade","fade"]`, `["Fade"]`, `["rapado"]` o un texto en vez de arreglo: DATOS_INVALIDOS. PATCH `["buzz-cut"]` reemplaza el conjunto.
- ADM-03, RN-23: Dado un barbero con `serviciosIds` [A], cuando se envía [A, B], entonces ofrece ambos; con un servicio de otra barbería: NO_ENCONTRADO.
- HU-ADM-02, RN-24: Dado un martes 09:00 a 18:00 con una cita a las 17:30, cuando PUT cierra a 17:00, entonces 200, la cita sigue CONFIRMADA y `citasAfectadas` la lista; la disponibilidad ya no ofrece 17:00.
- HU-ADM-02, T9.15: Dado el mismo caso de la cita a las 17:30, cuando PUT `?simular=true` cierra a 17:00, entonces 200 y simular no cambia nada en la base (horarios, auditoría, publicada); `?simular=si` da DATOS_INVALIDOS.
- HU-ADM-02, T9.15: Dado un mismo cuerpo, simular devuelve exactamente la misma lista de `citasAfectadas` que el guardado real.
- ADM-05: Dado cierre igual o anterior a apertura, pausa fuera del horario o `horaApertura` "09:10", cuando PUT, entonces DATOS_INVALIDOS y nada cambia; un día omitido queda cerrado.
- ADM-06, RN-05: Dada la barbería de 09:00 a 18:00, cuando el horario de un barbero llega a 19:00, entonces FUERA_DE_HORARIO.
- D-44: Dado un barbero con `puedeEditarHorario` verdadero, cuando PUT horarios con su `barberoId`, entonces 200; con el de un compañero o de otra barbería: NO_ENCONTRADO 404; sin `barberoId` o con su permiso falso: ACCESO_DENEGADO 403. GET horarios: P ve todos; B el general y el suyo; con el `barberoId` de un compañero o de otra barbería: NO_ENCONTRADO.
- HU-ADM-03: Dados un correo con cuenta y otro sin ella, cuando POST invitaciones, entonces ambos 201 con el mismo cuerpo, solo el primero crea una Membresia INVITADO y GET /invitaciones/mias del usuario la muestra.
- RN-ADM-D, D-15: Dado un propietario que ya envió 20 invitaciones en la hora, cuando envía la 21, entonces DEMASIADAS_SOLICITUDES 429 y no se crea nada; otra barbería no se ve afectada.
- D-40: Dado un usuario creado sin `firebaseUid` e invitado, cuando canjea un token Firebase verificado de ese correo, entonces conserva la invitación y la puede aceptar.
- RN-25, PO-10: Dado un barbero ACTIVO con una cita futura, cuando PATCH `estado` INACTIVO, entonces BARBERO_CON_CITAS con esa cita y sigue ACTIVO; sin citas futuras (o CANCELADA), 200 y no aparece en GET barberos.
- D-08: Dado un único propietario ACTIVO, cuando se desactiva, entonces ULTIMO_PROPIETARIO; con dos propietarios, 200.
- ADM-12: Dado `puedeEditarHorario` verdadero, cuando se consulta el personal, entonces el barbero lo trae y `bloqueos` de día libre pasa (agenda.md).
- D-07: Dada una barbería publicada, cuando se desactiva su único servicio, entonces `publicada` pasa a falso; reactivarlo la recalcula. Dado un barbero que acepta su invitación en una barbería con servicios y horario pero sin barbero ACTIVO, cuando PATCH /invitaciones/:id acepta, entonces sigue sin publicar hasta que PATCH personal le asigna un servicio activo; entonces `publicada` pasa a verdadero y GET /barberias/:id del propietario lo muestra.
- ADM-01: Dado un JPEG de 1 MB, cuando PUT portada, entonces 200 con `urlPortada`; una segunda la reemplaza y el archivo anterior se elimina; un GIF o 5 MB + 1 byte: DATOS_INVALIDOS.
- PO-06, PO-07: Dado un propietario de otra barbería, cuando llama cualquier ruta con otro `:id`, entonces NO_ENCONTRADO; un barbero o cliente en rutas P: ACCESO_DENEGADO o NO_ENCONTRADO según membresía.
- ADM-01, D-58: Dado PATCH `/barberias/:id` con `{ latitud: -2.17, longitud: -79.92 }`, entonces 200 con ambos; con `{ latitud: null, longitud: null }` quita el pin; con solo `latitud`, solo `longitud`, una sola `null`, `latitud: 91` o `longitud: -181`: DATOS_INVALIDOS y nada cambia.
- ADM-08: Dadas 12 citas de dos barberos, cuando se pide `barberoId`, `estado=CONFIRMADA` y un rango, entonces solo coinciden y `meta.total` las cuenta.

## Pruebas
- Casos PO: PO-06, PO-07, PO-10.
- Por regla: RN-21 (precio congelado), RN-22 (límites 15, 240, precio), RN-23, RN-24 (lista sin cancelar), RN-25, RN-05 en horarios; con otra barbería.

## Fuera de alcance
- ADM-09 (reasignar), ADM-10 y ADM-15 (reglas y anticipo en `PATCH /barberias/:id/reglas`), ADM-13 (causa de no publicación, `GET /barberias/:id/configuracion`) y la cita manual RES-16: en `panel-2.md` (Etapa 4C). ADM-11, ADM-12 (ver agenda de compañeros), crear la barbería (autenticacion.md), bloqueos (agenda.md).

## Decisiones menores
Resueltas por D-44 y D-45 (ya en las secciones de arriba). Para el PR: `incluirInactivos` solo P (Hueco 3); nombre repetido = DATOS_INVALIDOS; `puedeEditarHorario` y `nombreVisible` van en el PATCH de personal; `serviciosIds` en una membresía PROPIETARIO o sin PerfilBarbero responde DATOS_INVALIDOS (igual que `puedeEditarHorario` y `nombreVisible`), y no admite UUID repetidos (DATOS_INVALIDOS); horario de barbero fuera del general al reducirlo queda y la disponibilidad usa la intersección; el PUT guarda y devuelve las citas afectadas sin bloquear; horas en múltiplos de 15; `citasFuturas` en el personal; listado de citas descendente; el panel filtra los cierres de la barbería (`barberoId` nulo) en el cliente; `etiquetasEstilo` pasa de texto de 200 a `text[]` de códigos (D-49); los 18 estilos y sus textos son una propuesta editable mientras sea solo la constante; `publicada` se recalcula al aceptar una invitación aunque normalmente no cambie (T2.7: una sola función `recalcularPublicada` en `src/compartido/publicacion.ts` llamada en crear/PATCH `activo` de servicio, PUT horarios general, PATCH personal `estado`/`serviciosIds` y PATCH `/invitaciones/:id` al aceptar; contempla también `barberia.activo` y `usuario.activo` según D-33).

## E4B.L (D-80)
- `<reglas>` y `PATCH /barberias/:id/reglas` suman `modoBloqueos` (`AVISAR` o `APROBAR`); el detalle está en agenda.md, sección E4B.L.
- Panel, Resumen: el aviso "Tu barbería es visible" se cierra con "Entendido" (solo oculta el aviso en ese navegador; no cambia la publicación).

## E4D.H (D-83): O4 Visible para clientes
- `Barberia` agrega `visibleParaClientes` (`Boolean`, default `true`, independiente de `publicada` de D-07) y `fechaRegresoEn` (`Timestamptz(3)` nula; `CHECK`: si `visibleParaClientes = true`, `fechaRegresoEn IS NULL`).
- Ruta nueva `PATCH /barberias/:id/visibilidad` (solo P; barbero → `ACCESO_DENEGADO` 403; otra barbería → `NO_ENCONTRADO` 404): cuerpo estricto `{ visibleParaClientes: boolean, fechaRegresoEn?: string | null }`.
  - Con `visibleParaClientes: true`: deja `fechaRegresoEn` en `null`; si llega `fechaRegresoEn` no nulo → `DATOS_INVALIDOS` 422.
  - Con `visibleParaClientes: false`: `fechaRegresoEn` opcional (ISO UTC con desplazamiento, `> ahora`; pasada o igual → `DATOS_INVALIDOS` 422).
  - No recalcula `publicada` (D-07). Audita `BARBERIA_VISIBILIDAD_CAMBIADA` con antes y después. Responde `200 { datos: { id, publicada, visibleParaClientes, fechaRegresoEn } }`.
- `GET /barberias/:id/configuracion` suma `visibleParaClientes` y `fechaRegresoEn`.
- `GET /barberias/:id/resumen` emite el aviso `{ tipo: "BARBERIA_PAUSADA", cantidad: 1 }` cuando `!visibleParaClientes && fechaRegresoEn !== null && ahora >= fechaRegresoEn` (informativa: no reactiva sola).
- `POST /barberias/:id/citas` (cita manual del personal) también se rechaza con `BARBERIA_PAUSADA` (409, `detalles: { fechaRegresoEn }`) mientras `visibleParaClientes` es `false` (RN-PAU-A).
- Cálculo único de «¿acepta reservas?» en `src/compartido/publicacion.ts` (`barberiaAceptaReservas`, `filtroBarberiaAceptaReservas`, `sqlBarberiaAceptaReservas`), listo para extenderse con S4 sin caminos paralelos.
- Criterios: P pausa con `fechaRegresoEn` futura → `200`, auditoría `BARBERIA_VISIBILIDAD_CAMBIADA`, `publicada` intacta; P intenta pausar con `fechaRegresoEn` pasada o reactivar enviando `fechaRegresoEn` → `DATOS_INVALIDOS` 422; B → `403`; otra barbería → `404`; P reactiva → `200` con `fechaRegresoEn: null`; si pasa `fechaRegresoEn` y sigue pausada, `GET /resumen` trae aviso `BARBERIA_PAUSADA`.

## Referencias
DERCAS §2.4, §2.5, §3.5, §4.4, §8.7, §9.2, §10.2, §12.2, CU-20, HU-ADM-01 a 03; decisiones D-06, D-07, D-08, D-10, D-18, D-31, D-40, D-44, D-45, D-49.
