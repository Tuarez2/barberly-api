# Especificación: agenda

## Propósito
Que el barbero y el propietario vean la agenda, cierren las citas (completada, ausencia, cancelada con motivo), bloqueen horarios, y que el cliente adjunte una foto de referencia que el barbero ve en la ficha de estilo (etapa 4 y D-38).

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| AGE-01, AGE-02, AGE-03 | Agenda diaria (citas, bloqueos, huecos) y semanal (citas por día); navegar y volver a Hoy es de la app | Debe |
| AGE-04, AGE-07 | Detalle de la cita con cliente, teléfono (la app abre el marcador), servicio, duración, precio, notas y estado | Debe |
| AGE-05 | Completar, marcar ausencia o cancelar con motivo | Debe |
| AGE-06 | Destacar la próxima cita: la calcula la app con la hora; sin endpoint | Debería |
| AGE-08, AGE-09 | Bloquear un rango o días completos (estos con permiso) y quitar bloqueos | Debería |
| AGE-11 | Citas sin cerrar: `pendienteDeCierre` en la agenda | Debería |
| RES-14 | Foto de referencia opcional por cita, subida por el cliente | Debe |
| AGE-12, IA-06 | Ficha de estilo para el barbero (D-38) | Debe |
| AGE-13 | El pago al completar se especifica en `pagos.md` | Debe |

AGE-10 y ver la agenda de compañeros (ADM-12) quedan fuera (ver Fuera de alcance).

## Reglas aplicables
RN-14, RN-16, RN-17, RN-18, RN-19, RN-20, RN-26, RN-31, RN-AGE-A y RN-AGE-B (nuevas). Ver docs/reglas.md. RN-27: la foto de referencia NO es la del rostro del asesor: es una imagen que el cliente elige para su corte, se guarda en `AlmacenArchivos` (privada, URL temporal de 10 min) solo mientras la cita está activa y se elimina al terminar; la del asesor jamás se guarda.

## Modelo
Referencia: DERCAS §9.2 (Cita, Bloqueo, PerfilBarbero, RegistroAuditoria). Fechas locales según `Barberia.zonaHoraria`; respuestas en ISO 8601 UTC.
- Cita: `archivoFotoReferencia` (clave `citas/<citaId>/referencia-<uuid>.jpg`, nulo sin foto); la API responde `urlFotoReferencia` (`urlTemporal` 10 min). Bloqueo: `perfilBarberoId` (nulo = toda la barbería), `iniciaEn`, `terminaEn`, `motivo`.
- Quién puede (§2.4): barbero = solo su agenda; propietario = toda su barbería. Sin membresía ACTIVO en `/barberias/:id/...`: NO_ENCONTRADO (D-18). Las rutas por cita comprueban la barbería de la cita; el cliente dueño que intenta una acción de personal recibe ACCESO_DENEGADO (PO-07). Un barbero que no es el asignado, o que toca un bloqueo o `barberoId` de un compañero de la misma barbería, recibe NO_ENCONTRADO (D-41, reemplaza el ACCESO_DENEGADO de RN-18).

Contratos (prefijo /api/v1):
- GET /barberias/:id/agenda `?fecha` o `?desde&hasta` (AAAA-MM-DD locales, inclusivos, máximo 31 días) `&barberoId?` (P: cualquier barbero de su barbería, sin él todos; B: solo su propia agenda, y un `barberoId` que no es el suyo, de un compañero o de otra barbería, da NO_ENCONTRADO, D-41). Un `barberoId` de otra barbería da NO_ENCONTRADO también en horarios y pagos. Ambos modos o ninguno: DATOS_INVALIDOS. 200 `{ datos: { desde, hasta, dias: [{ fecha, totalCitas, citas: [<citaAgenda>], bloqueos: [{ id, barberoId, iniciaEn, terminaEn, motivo }], huecos }] } }`, un día por fecha, citas por `iniciaEn` ascendente (todos los estados; `totalCitas` no cuenta CANCELADA), bloqueos que tocan el día (incluye los de toda la barbería, `barberoId` nulo). `huecos: [{ iniciaEn, terminaEn }]` solo al consultar un barbero: jornada del día menos pausa, citas activas y bloqueos; si no, nulo. `<citaAgenda>`: `{ id, estado, iniciaEn, terminaEn, pendienteDeCierre, cliente: { nombre, telefono }, servicio: { id, nombre }, barbero: { id, nombreVisible } }`. Citas sin cerrar: la app pide los últimos 31 días y filtra `pendienteDeCierre` (RN-20: CONFIRMADA y `terminaEn` + 24 h ≤ ahora; el estado no cambia).
- GET /citas/:id (amplía reservas.md): para B (asignado) y P suma a `<cita>` `cliente: { nombre, telefono }` (cita manual: `nombreCliente`, `telefonoCliente`), `pendienteDeCierre` y `urlFotoReferencia` (nulo sin foto o en estado final); `puedeCancelar` = activa y `iniciaEn` > ahora. El cliente dueño también recibe `urlFotoReferencia`. El contrato cambia: se copia a la app y al panel.
- PATCH /citas/:id/estado: `{ estado: "COMPLETADA" | "AUSENTE" }` más, solo en COMPLETADA, `metodo`, `monto`, `motivoAjuste?` y `servicioId?` (servicio realizado, RN-CS-C, D-105; detalle, pago y errores de pago: `pagos.md`, AGE-13, PAG-01, RN-32, RN-33). Solo B asignado o P (RN-18). Orden: (1) autenticación (AUTENTICACION_REQUERIDA); (2) cita inexistente, o usuario que ni es su cliente dueño ni tiene membresía ACTIVO en la barbería de la cita: NO_ENCONTRADO; (3) rol: el cliente dueño (sin membresía de personal) recibe ACCESO_DENEGADO (RN-18, PO-07); (4) si es B, asignada a él (si no, NO_ENCONTRADO, D-41); (5) estado CONFIRMADA (si no, TRANSICION_INVALIDA, RN-16), `iniciaEn` ≤ ahora (si no, TRANSICION_INVALIDA, RN-19, D-41). Una sola actualización condicionada al estado; al pasar a `COMPLETADA` fija `completadaEn = ahora` (D-57); 200 `{ datos: <cita> }`. Pone `archivoFotoReferencia` en nulo en la misma transacción (RN-31). Audita; con COMPLETADA, `CITA_COMPLETADA` lleva en `antes` el servicio reservado y en `despues` el realizado (D-105).
- PATCH /citas/:id/cancelar (amplía reservas.md): B asignado y P cancelan PENDIENTE o CONFIRMADA antes del inicio, sin plazo mínimo (RN-14); `motivo` obligatorio, 1 a 200 caracteres sin control (RN-17: DATOS_INVALIDOS). Guarda quién, cuándo y motivo; libera el horario; foto en nulo. Aviso al cliente (y al barbero si cancela el propietario) tras el commit (D-30, RN-NOT-A, RN-NOT-B). Con `iniciaEn` ≤ ahora: TRANSICION_INVALIDA (se completa o se marca ausente, D-41). La devolución del anticipo (RN-35) es de pagos.
- POST /barberias/:id/bloqueos: `{ barberoId?, iniciaEn, terminaEn, motivo? }` (extra: DATOS_INVALIDOS); extremos en bloque de 15 min (RN-10), fin posterior al inicio, no en el pasado (HORARIO_PASADO), motivo máximo 200. B: `barberoId` omitido o el suyo; P: omitido = cierre de toda la barbería (ADM-07). Día libre = `iniciaEn` y `terminaEn` en medianoche local, sin campo nuevo (D-42); sin `puedeEditarHorario`: ACCESO_DENEGADO (CU-14 A2). Concurrencia (skill `reservas-concurrencia`): una sola transacción que primero toma `FOR UPDATE` sobre la fila del PerfilBarbero (cierre de toda la barbería: los perfiles de todos sus barberos, en orden de `id`) y después busca citas activas e inserta; POST /citas revalida RN-26 (bloqueos) dentro de su transacción, tras su propio `FOR UPDATE`, así que una cita y un bloqueo simultáneos no pueden coexistir. Con citas activas en el rango, también en días completos, no se crea: HORARIO_OCUPADO 409 con `detalles` = citas `{ id, iniciaEn, terminaEn }` (D-42); terminar a las 10:00 y empezar a las 10:00 no choca (RN-04). 201 `{ datos: <bloqueo> }`; audita; quita el rango de la disponibilidad (RN-26).
- GET /barberias/:id/bloqueos `?desde?&hasta?&barberoId?&pagina&limite` (`limite` máximo 50, como las demás listas; mayor: DATOS_INVALIDOS) → 200 `{ datos: [<bloqueo>], meta }` por `iniciaEn`; B ve los suyos y los de toda la barbería; P todos.
- DELETE /barberias/:id/bloqueos/:bloqueoId → 204 (borra la fila y audita); B solo el suyo, P cualquiera. Ajeno (de un compañero) o inexistente: NO_ENCONTRADO (D-41).
- PUT /citas/:id/foto-referencia: multipart, un campo `imagen` (multer en memoria, 5 MB, JPEG o PNG por contenido; sharp 1024 px, JPEG 80, sin metadatos, §8.7) → 200 `{ datos: <cita> }`. Solo el cliente dueño; B o P: ACCESO_DENEGADO; ajena: NO_ENCONTRADO. Cita PENDIENTE o CONFIRMADA y antes del inicio; si no, TRANSICION_INVALIDA. Reemplaza la anterior (RN-31): se sube el archivo nuevo, la actualización de `archivoFotoReferencia` va condicionada a `estado` PENDIENTE o CONFIRMADA dentro de la transacción y la clave vieja se elimina tras el commit; si no actualiza filas (la cita llegó a estado final entre medias), se borra el archivo recién subido (RN-31) y se responde TRANSICION_INVALIDA. Si la subida falla, la cita sigue válida (CU-07 A6).
- DELETE /citas/:id/foto-referencia → 204, también sin foto; solo el cliente dueño; elimina el archivo tras el commit.
- GET /citas/:id/ficha-estilo (D-38): B asignado o P → 200 `{ datos: { citaId, notas, urlFotoReferencia, ultimoServicio } }`; `ultimoServicio` = la COMPLETADA más reciente del mismo cliente en esta barbería con `iniciaEn` anterior: `{ iniciaEn, servicio: { id, nombre }, barbero: { id, nombreVisible } }`, nulo si no hay (o cita manual). Sin rasgos de IA ni recomendación de la `ConsultaEstilo` (D-43). Cliente: ACCESO_DENEGADO; ajena o de otro barbero: NO_ENCONTRADO (D-41).
- Al llegar a estado final (cancelar, estado, `vencerAnticipos`): `archivoFotoReferencia` nulo en la misma transacción y archivo eliminado tras el commit; si falla, se registra y `limpiarArchivos` reintenta.
- `limpiarArchivos` (pg-boss, cada hora, D-22, D-60): (1) a las citas no finales con `archivoFotoReferencia` y `terminaEn` + 7 días < ahora les pone `archivoFotoReferencia` en nulo (condicionado a que la clave no haya cambiado) y elimina el archivo tras el commit, sin cambiar el estado ni avisar a nadie (RN-20, RN-31); (2) recorre `citas/` con `listar` y elimina los archivos de citas finales o que no coinciden con su `archivoFotoReferencia`. Sin registrar la clave ni datos del cliente en el log, solo el `citaId`.

## API
| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| GET | /barberias/:id/agenda | B, P | 200 |
| GET | /citas/:id | C, B, P | 200 |
| PATCH | /citas/:id/estado | B, P | 200 |
| PATCH | /citas/:id/cancelar | C, B, P | 200 |
| POST, GET | /barberias/:id/bloqueos | B, P | 201, 200 |
| DELETE | /barberias/:id/bloqueos/:bloqueoId | B (propio), P | 204 |
| PUT, DELETE | /citas/:id/foto-referencia | C (propio) | 200, 204 |
| GET | /citas/:id/ficha-estilo | B, P | 200 |

## Errores
DATOS_INVALIDOS, AUTENTICACION_REQUERIDA, ACCESO_DENEGADO, NO_ENCONTRADO, TRANSICION_INVALIDA, HORARIO_PASADO, HORARIO_OCUPADO (conflicto de bloqueo, D-42). Ver docs/errores.md. Sin errores nuevos.

## Pantallas
Tomadas de docs/pantallas.md. Las variantes son estados de la misma ruta.

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Hoy (sin citas 77:1047) / Semana | 60:151 / 77:1120 | (barbero)/hoy, (barbero)/semana |
| Detalle de cita iniciada (futura 77:1283; hoja de cancelar 77:1330) | 77:1228 | (barbero)/citas/[id] |
| Bloquear horario (conflicto 78:1277; día completo 78:1246; cancelar en conflicto 78:1316) | 78:1200 | (barbero)/bloquear |
| Mi disponibilidad (con permiso 79:1274) | 79:1206 | (barbero)/disponibilidad |
| Citas sin cerrar | 79:1421 | (barbero)/citas-sin-cerrar |
| Agenda / Detalle de cita (hoja de cancelar 25:2060) | 17:1068 / 17:1190 | /agenda, /citas/:id (panel) |
| Foto de referencia (cliente): Resumen, Éxito, Detalle | 70:410, 70:556, 72:590 | (cliente)/barberias/[id]/reserva/resumen, .../exito, (cliente)/citas/[id] |

### Registrar cita en pasos (D-107)

- La app del barbero mantiene la entrada `/agenda/citas/nueva` y conserva en memoria lo elegido al volver entre Servicio, Fecha y hora, Cliente y Resumen. Valida una fecha y hora de entrada con la disponibilidad del servicio y ofrece «Lo antes posible» solo cuando queda una hora libre hoy en la zona de la barbería.
- Cliente, cita confirmada y clave de idempotencia conservan D-66, D-67 y D2. El conflicto `HORARIO_OCUPADO` devuelve al horario. La salida con cambios pide confirmación.
- Tras registrar, Hoy carga la fecha de la cita y usa su ID como ancla si la respuesta del refresco la trae. En caso contrario usa su ancla normal. Un tramo libre permite registrar al inicio o bloquear el rango.

### Agenda en lista (D-108)

- Hoy y las demás fechas se pintan como una lista por horas (`AgendaLista`), sin escala de píxeles por hora: una fila por cita, hueco libre y bloqueo, en orden de hora, más la línea de «ahora» (solo hoy) y las filas «Abre a las HH:MM» y «Cierre · HH:MM».
- Cita: hora de inicio y duración a la izquierda; cliente y «servicio · marca» a la derecha. Una sola marca por cita con prioridad Ausencias, Nuevo, Volvió y Frecuente. El alto mínimo es el mismo para todas. La cita en curso o la próxima lleva barra roja y la palabra «En curso» o «Próxima». COMPLETADA, AUSENTE y PENDIENTE llevan una palabra de estado; CONFIRMADA, ninguna.
- «Abre» y «Cierre» se ordenan por hora junto con el resto: una cita antes de abrir queda arriba de «Abre» y una posterior al cierre, debajo de «Cierre». Una cita CANCELADA nunca es una fila.
- Hueco libre: sale de los huecos desde ahora, así que toda fila libre abre la hoja de registrar o bloquear (D-107). Sin conexión la fila no actúa, se ve distinta y su etiqueta accesible lo dice. Los huecos pasados no se muestran.
- Las CONFIRMADAS ya terminadas y sin cerrar no se pliegan: se muestran sobre la línea de «ahora» con «Sin cerrar» (color de aviso), con deslizar y tocar; al completarlas pasan a «Antes». En el cierre del día no se separan.
- Hoy agrupa lo que terminó antes de ahora en «Antes · HH:MM – HH:MM · N citas», plegada por defecto. Otras fechas muestran todo. «Ver el día completo» del cierre abre la lista con lo pasado desplegado.

## Criterios de aceptación
Cada criterio debe poder escribirse como una prueba, con valores concretos.
- HU-AGE-01, AGE-01: Dado un barbero con citas 10:00 y 11:30 y un bloqueo 13:00 a 14:00 hoy, cuando GET agenda con `fecha` de hoy, entonces `citas` van 10:00 y 11:30, `bloqueos` trae el de 13:00 y `huecos` excluye citas, bloqueo y pausa; un día sin citas da `citas` vacío y `totalCitas` 0.
- AGE-02: Dado un martes con 3 citas activas y 1 CANCELADA, cuando se pide la semana lunes a domingo con `desde` y `hasta`, entonces 7 días y el martes con `totalCitas` 3 y 4 citas en `citas`; un rango de 32 días, o `fecha` junto con `desde`: DATOS_INVALIDOS.
- AGE-04, SEG-05: Dada una cita del barbero A, cuando A hace GET /citas/:id, entonces ve cliente, teléfono, servicio, `duracionReserva`, `precioReserva`, notas y estado; el propietario también; de otra barbería, NO_ENCONTRADO.
- RN-18, PO-07: Dado el cliente dueño (sin membresía de personal), cuando PATCH /estado, entonces ACCESO_DENEGADO 403 (el orden fijado arriba lo garantiza); un barbero que pide la agenda con el `barberoId` de un compañero: NO_ENCONTRADO (D-41); un barbero de la misma barbería no asignado: NO_ENCONTRADO 404 (D-41).
- RN-19, HU-AGE-02: Dada una CONFIRMADA que inicia 10:00, cuando se marca AUSENTE a las 09:59, entonces TRANSICION_INVALIDA 409 (D-41) y sigue CONFIRMADA; a las 10:00 exactas, 200 AUSENTE y foto nula.
- RN-16, PO-09: Dada una cita COMPLETADA, AUSENTE o CANCELADA, cuando PATCH /estado o /cancelar, entonces TRANSICION_INVALIDA y nada cambia. PO-13 (completar dos veces): `pagos.md`.
- RN-14, RN-17: Dada una CONFIRMADA de mañana, cuando el barbero cancela con motivo "Me enfermé", entonces 200 CANCELADA con `canceladaPorId` suyo y el horario libre; sin motivo, vacío o de 201 caracteres: DATOS_INVALIDOS; con 1 h al inicio sigue 200 (sin plazo); con `iniciaEn` ya pasado (10:00 cancelando a las 10:01): TRANSICION_INVALIDA y sigue CONFIRMADA (D-41).
- AGE-08, HU-AGE-03: Dado un barbero libre, cuando bloquea 14:00 a 15:00, entonces 201 y la disponibilidad no ofrece 14:00 a 14:45; con una cita 14:30 a 15:00, HORARIO_OCUPADO 409 y `detalles` lista esa cita `{ id, iniciaEn, terminaEn }`, sin crear nada; con una cita que termina 14:00, 201 (D-42).
- AGE-09, RN-26, CU-14 A2: Dado `puedeEditarHorario` falso, cuando bloquea un día completo, entonces ACCESO_DENEGADO; con verdadero y sin citas ese día, 201 y `disponibilidad/dias` marca `disponible` falso; con una cita activa ese día, HORARIO_OCUPADO con la cita (D-42); un rango puntual (no medianoche a medianoche) pasa siempre; las citas existentes no cambian.
- AGE-08: Dado un bloqueo propio, cuando DELETE, entonces 204 y la disponibilidad vuelve; el de un compañero o inexistente: NO_ENCONTRADO (D-41); el propietario borra cualquiera; un cierre de toda la barbería lo crea solo el propietario.
- AGE-11, RN-20: Dada una CONFIRMADA que terminó hace 24 h y 1 min, entonces `pendienteDeCierre` verdadero y el estado sigue CONFIRMADA; a 23 h 59 min, falso.
- RES-14, RN-31: Dado el cliente con una CONFIRMADA futura, cuando PUT un JPEG de 1 MB, entonces 200 con `urlFotoReferencia`; una segunda foto reemplaza: queda un solo archivo en `citas/<id>/` y el anterior se elimina.
- RN-31 (carrera): Dada una CONFIRMADA que se cancela mientras el cliente sube una foto, cuando la subida llega después, entonces TRANSICION_INVALIDA, `archivoFotoReferencia` sigue nulo y el archivo recién subido se elimina.
- RN-26, RN-11 (concurrencia): Dados un bloqueo 14:00 a 15:00 y un POST /citas a las 14:15 del mismo barbero simultáneos, entonces o el bloqueo da 201 y la cita BARBERO_NO_DISPONIBLE, o la cita da 201 y el bloqueo HORARIO_OCUPADO con esa cita; nunca coexisten.
- RES-14, SEG-14: Dado un GIF, un PDF .jpg, 5 MB + 1 byte o un campo extra, entonces DATOS_INVALIDOS; cita iniciada o final: TRANSICION_INVALIDA; barbero: ACCESO_DENEGADO; cita ajena: NO_ENCONTRADO.
- RN-31, HU-IA-03: Dada una cita con foto, cuando pasa a COMPLETADA, AUSENTE o CANCELADA (cliente, personal o anticipo vencido), entonces `archivoFotoReferencia` es nulo, el archivo se elimina tras el commit y un fallo al eliminar lo reintenta `limpiarArchivos`.
- AGE-12, IA-06, D-38: Dada una cita con foto y notas "Corte bajo", y una COMPLETADA previa del cliente de "Corte clásico" con Carlos, cuando el barbero asignado hace GET ficha-estilo, entonces `notas`, `urlFotoReferencia` temporal y `ultimoServicio` con esa cita; sin citas previas, `ultimoServicio` nulo; cliente: ACCESO_DENEGADO; otra barbería: NO_ENCONTRADO; cita final: `urlFotoReferencia` nula.
- RN-27, RN-IA-B: Dada una consulta al asesor, entonces `AlmacenMemoria` no tiene archivos nuevos y la ficha nunca incluye la foto del rostro ni rasgos de IA.

## Pruebas
- Casos PO: PO-06 y PO-07 (agenda, estado, ficha, bloqueos), PO-09, PO-13 (en `pagos.md`).
- Por regla: RN-14, RN-17 (motivo), RN-18, RN-19 (límite exacto), RN-20 (24 h exactas), RN-26 (bloqueo y día libre), RN-31 (reemplazo y borrado); zona horaria (cita 20:00 locales en su fecha); también con otra barbería.

## Fuera de alcance
- Pago al completar (`pagos.md`), reasignar y cita manual (ADM-09, RES-16), AGE-10 y horario base (Huecos 1 y 2 de pantallas.md), agenda de compañeros (ADM-12), recordatorios y avisos de bloqueo (NOT).

## Decisiones menores
Resueltas por D-41, D-42 y D-43 (ya en las secciones de arriba). Para el PR: forma de agenda, bloqueos y ficha; la app calcula "próxima cita" y las citas sin cerrar de los últimos 31 días; `totalCitas` excluye canceladas; cliente no dueño en rutas de cita: NO_ENCONTRADO; DELETE de foto siempre 204 y no exige cita activa; el bloqueo en el pasado da HORARIO_PASADO; bloqueos solapados entre sí se permiten; DELETE borra la fila; rutas de agenda de `/barberias/:id` sin membresía: NO_ENCONTRADO (D-18); RN-AGE-A y RN-AGE-B nuevas en reglas.md. Los huecos del panel (bloquear un rango o día de un barbero, citas sin cerrar) ya están en pantallas.md (Huecos 7 y 8).

## E4B.L: bloqueos con aprobación (O1, D-80)
- Modelo: `Barberia.modoBloqueos` (`AVISAR` por defecto o `APROBAR`) y `Bloqueo.estado` (`APROBADO` por defecto o `PENDIENTE`). `<bloqueo>` suma `estado`. Un `PENDIENTE` ocupa el horario igual que uno aprobado: disponibilidad, `POST /citas` (RN-26) y la agenda no distinguen estados.
- POST /barberias/:id/bloqueos: B con `AVISAR` → `APROBADO` y aviso `BLOQUEO_CREADO` a los propietarios ACTIVO; B con `APROBAR` → `PENDIENTE` y aviso `BLOQUEO_POR_APROBAR`; P → `APROBADO` sin aviso. Los avisos salen tras el commit y nunca revierten el bloqueo.
- GET /barberias/:id/bloqueos suma `?estado=PENDIENTE|APROBADO` (otro valor: DATOS_INVALIDOS); el panel cuenta los pendientes con `meta.total`.
- POST /barberias/:id/bloqueos/:bloqueoId/aprobar (solo P) → 200 `{ datos: <bloqueo> }`; ya `APROBADO`: TRANSICION_INVALIDA 409. Audita `BLOQUEO_APROBADO`. No avisa.
- POST /barberias/:id/bloqueos/:bloqueoId/rechazar (solo P) → 204: solo `PENDIENTE` (si no, TRANSICION_INVALIDA); borra la fila, audita `BLOQUEO_RECHAZADO` y avisa `BLOQUEO_RECHAZADO` al barbero del bloqueo.
- PATCH /barberias/:id/bloqueos/:bloqueoId (solo P) `{ iniciaEn?, terminaEn?, motivo? }` (al menos uno; extra: DATOS_INVALIDOS) → 200 `{ datos: <bloqueo> }`. Valida el rango resultante como al crear: bloques de 15 min (RN-10), fin posterior al inicio, HORARIO_PASADO si cambia el inicio y ya pasó o si el fin nuevo ya pasó (un bloqueo en curso se puede alargar o acortar), y con FOR UPDATE de la fila y del o los perfiles, citas activas en el rango nuevo: HORARIO_OCUPADO con `detalles` (RN-AGE-B, D-42); no cuentan las que el rango anterior ya tapaba, y si solo cambia el motivo no se revisan. `motivo: null` lo borra. Conserva `estado` y barbero. Audita `BLOQUEO_EDITADO` con antes y después.
- B en aprobar, rechazar o editar: ACCESO_DENEGADO 403; bloqueo de otra barbería o inexistente: NO_ENCONTRADO (D-41).
- PATCH /barberias/:id/reglas suma `modoBloqueos`; pasar de `APROBAR` a `AVISAR` aprueba en la misma transacción todos los `PENDIENTE` de la barbería, con `BLOQUEO_APROBADO` por cada uno.
- Criterios: (1) con `APROBAR`, el barbero bloquea 14:00 a 15:00 → 201 `PENDIENTE`, la disponibilidad no ofrece 14:00 y el propietario recibe `BLOQUEO_POR_APROBAR`; (2) rechazar → 204, la disponibilidad vuelve a ofrecer 14:00 y el barbero recibe `BLOQUEO_RECHAZADO`; (3) aprobar → `APROBADO`; aprobar otra vez: TRANSICION_INVALIDA; (4) con `AVISAR` → 201 `APROBADO` y `BLOQUEO_CREADO` al propietario; el propietario que bloquea no genera aviso; (5) editar a 14:30–15:30 con una cita 15:00 → HORARIO_OCUPADO con esa cita y el bloqueo no cambia; a 14:30–15:00 → 200; (6) pasar a `AVISAR` con 2 pendientes → ambos `APROBADO` y 2 auditorías; (7) barbero que aprueba, rechaza o edita: ACCESO_DENEGADO; propietario de otra barbería: NO_ENCONTRADO.
- App del barbero: el bloqueo `PENDIENTE` se ve "Pendiente de aprobación". Panel: en Reglas, "Avisarme" o "Pedir mi aprobación"; en Horarios y cierres, "Por aprobar" con Aprobar y Rechazar, y editar y borrar cualquier bloqueo; contador "Por aprobar" en el menú junto a Horarios y cierres y tarjeta en el Resumen cuando hay pendientes.
- Zona horaria (T8.45): las pantallas del barbero Bloquear, Disponibilidad, Citas sin cerrar y Pago usan la `zonaHoraria` de la barbería, nunca una fija.

## Referencias
DERCAS §2.4, §3.3, §3.4, §3.7, §4.3, §8.7, §9.2, §10.2, §12.2, CU-07 A6, CU-10 a CU-15, HU-AGE-01 a 03, HU-IA-03; decisiones D-18, D-30, D-33, D-37, D-38, D-41, D-42, D-43.
