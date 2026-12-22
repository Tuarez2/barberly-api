# Especificación: resenas

## Propósito
Permitir que los clientes califiquen y comenten sus citas completadas, mantener el promedio y conteo en cada barbería, enviar un aviso push post-visita y permitir que el propietario vea y reporte reseñas desde el panel web (E4B.F, D-57).

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| E4B.F-01 | Crear una reseña (1 a 5 estrellas y comentario opcional de hasta 500 caracteres sin enlaces) para una cita `COMPLETADA` propia dentro de los 30 días | Debe |
| E4B.F-02 | Editar la reseña propia dentro de los 7 días desde su creación y borrarla en cualquier momento | Debe |
| E4B.F-03 | Mantener en `Barberia` el promedio (`calificacionPromedio`) y conteo (`totalResenas`) visibles, y guardar `perfilBarberoId` para promedios futuros | Debe |
| E4B.F-04 | Listar las reseñas visibles de una barbería paginadas por más recientes, mostrando nombre de pila e inicial del apellido | Debe |
| E4B.F-05 | Enviar push `"¿Cómo te fue?"` (`RESENA_SOLICITADA`) 2 horas después de completar la cita, una sola vez | Debería |
| E4B.F-06 | Ver reseñas de la barbería en el panel (solo lectura) y reportar una reseña para revisión manual | Debería |
| E4B.F-07 | En el detalle de la app: resumen con distribución, filtro por barbero, fecha relativa, «Reservar este corte» en cada reseña y, en la propia, menú para editar o eliminar (D-125, solo app) | Debería |

## Reglas aplicables
RN-RES-A, RN-RES-B, RN-RES-C, RN-NOT-A, RN-NOT-C, RN-NOT-D, RN-BUS-B y D-57. Ver `docs/reglas.md`.

## Modelo
Referencia: ampliación de DERCAS §9.2 por D-57. Todas las tablas incluyen `creadoEn` y `actualizadoEn` (§9.1).
- `Resena` (`resenas`): `id` (UUID), `citaId` (UUID único, FK a `Cita`), `barberiaId` (UUID, FK compuesta `(citaId, barberiaId)` a `Cita`), `clienteId` (UUID, FK a `Usuario`), `perfilBarberoId` (UUID, FK compuesta `(perfilBarberoId, barberiaId)` a `PerfilBarbero`, copiado de la cita para promedios por barbero futuros), `calificacion` (`SmallInt`, 1 a 5), `comentario` (`VarChar(500)` nulo), `oculta` (`Boolean`, default `false`). Índices: `(barberiaId, oculta, creadoEn DESC)`, `(perfilBarberoId)`, `(clienteId)`.
- `ReporteResena` (`reportes_resena`): `id` (UUID), `resenaId` (UUID, FK a `Resena`), `barberiaId` (UUID, FK a `Barberia`), `reportadoPorId` (UUID, FK a `Usuario`), `motivo` (`VarChar(300)`), `estado` (`PENDIENTE` | `REVISADO` | `DESCARTADO`, default `PENDIENTE`), `creadoEn`. Único `(resenaId, reportadoPorId)`. Índice `(barberiaId, estado, creadoEn DESC)`.
- `Barberia` (ampliación): `calificacionPromedio` (`Decimal(3,2)`, default `0.00`), `totalResenas` (`Int`, default `0`). Recalculados en la misma transacción (sobre reseñas con `oculta = false`) al crear, editar o borrar una reseña (y al cambiar `oculta` en el futuro); si `totalResenas = 0`, `calificacionPromedio = "0.00"`.
- `Cita` (ampliación): `completadaEn` (`Timestamptz(3)` nula, fijada al pasar a `COMPLETADA` en `PATCH /citas/:id/estado`; en la migración, las citas `COMPLETADA` existentes reciben `actualizadoEn`) y `resenaSolicitadaEn` (`Timestamptz(3)` nula), con índice `(estado, completadaEn)` para el trabajo periódico `solicitar-resenas`.

Validaciones y formato:
- `calificacion`: entero entre 1 y 5 inclusive; otro valor → `DATOS_INVALIDOS`.
- `comentario`: opcional, texto recortado de 0 a 500 caracteres sin caracteres de control (vacío se guarda `null`); no puede contener enlaces (`http://`, `https://`, `www.` o patrones `<texto>.<tld>` como `.com`, `.ec`, `.net`, `.org`, `.io`, `.me`, `.ly`, `.gl`); si contiene un enlace → `DATOS_INVALIDOS`.
- Autor público (`autor`): si el cliente sigue activo, nombre de pila + inicial del primer apellido con punto (p. ej. `"Mateo Vera"` → `"Mateo V."`, `"Ana"` → `"Ana"`); si el usuario fue anonimizado/eliminado (`activo = false`), **`"Cliente de Barlis"`**. Nunca expone correo, teléfono ni `clienteId`.
- `<resena>`: `{ id, citaId, calificacion, comentario, autor, barbero: { id, nombreVisible }, servicio: { id, nombre }, esPropia, editableHastaEn, creadoEn, actualizadoEn }`. `esPropia` = `clienteId === usuarioAutenticadoId`; `editableHastaEn` = `creadoEn + 7 días` en ISO UTC (o `null` si no es propia).

Contratos (prefijo `/api/v1`; campos extra → `DATOS_INVALIDOS`):
- `POST /citas/:id/resena` (Pub — solo el cliente dueño): cuerpo `{ calificacion, comentario? }`.
  - Orden de validación: (1) autenticación (`AUTENTICACION_REQUERIDA`), (2) `:id` UUID (`DATOS_INVALIDOS`), (3) cita existe y `clienteId === usuario.id` (ajena o inexistente → `NO_ENCONTRADO` 404; barbero o propietario intentando reseñar una cita de otro cliente → `NO_ENCONTRADO` 404), (4) `estado === "COMPLETADA"` (si no, `TRANSICION_INVALIDA` 409), (5) ya tiene reseña (`RESENA_YA_EXISTE` 409), (6) plazo de 30 días desde `completadaEn` (`ahora <= completadaEn + 30 días`; si pasó, `PLAZO_RESENA_VENCIDO` 409).
  - En una sola transacción: inserta `Resena` (manejando `P2002` en `citaId` como `RESENA_YA_EXISTE`), recalcula `Barberia.calificacionPromedio` y `totalResenas`, y audita. Responde `201 { datos: <resena> }`.
- `PATCH /resenas/:id` (Pub — solo el autor): cuerpo `{ calificacion?, comentario? }` con al menos uno.
  - Reseña inexistente, `oculta`, o de otro usuario → `NO_ENCONTRADO` 404.
  - Si `ahora > creadoEn + 7 días` → `PLAZO_EDICION_RESENA_VENCIDO` 409.
  - En transacción: actualiza y recalcula `calificacionPromedio` y `totalResenas` de la barbería. Responde `200 { datos: <resena> }`.
- `DELETE /resenas/:id` (Pub — solo el autor): sin límite de días.
  - Inexistente o de otro usuario → `NO_ENCONTRADO` 404.
  - En transacción: elimina físicamente la `Resena` (y sus reportes asociados en cascada), recalcula `Barberia.calificacionPromedio` y `totalResenas`, y audita. Responde `204`. Tras borrarla, el cliente puede volver a reseñar esa misma cita mientras siga dentro de los 30 días desde `completadaEn`.
- `GET /barberias/:id/resenas` (`?pagina&limite&barberoId?&calificacion?`, Pub; ampliado en T8.65):
  - Misma visibilidad que `GET /barberias/:id` (D-32: barbería no publicada o inactiva → `NO_ENCONTRADO` 404 salvo miembros `ACTIVO`).
  - `limite` por defecto 10, máximo 50 (`> 50` → `DATOS_INVALIDOS`). Filtros opcionales: `barberoId` (UUID de `PerfilBarbero`) y `calificacion` (entero de 1 a 5); valores inválidos o parámetros extra → `DATOS_INVALIDOS` 422. Solo `oculta = false`, ordenadas por `creadoEn` descendente.
  - Responde `200 { datos: [<resena>], meta: { pagina, limite, total, promedio, totalResenas, distribucion: { "1", "2", "3", "4", "5" }, porBarbero: [{ barberoId, nombreVisible, promedio, total }] } }`.
  - `meta.total` cuenta los resultados que cumplen los filtros activos; `meta.promedio`, `meta.totalResenas`, `meta.distribucion` y `meta.porBarbero` se calculan siempre sobre **todas** las reseñas visibles (`oculta = false`) de esa barbería, sin verse alterados por `barberoId`, `calificacion` ni la paginación. Un `barberoId` ajeno a la barbería devuelve lista vacía sin revelar existencia.
- `POST /barberias/:id/resenas/:resenaId/reportar` (solo P de esa barbería, D-18): cuerpo `{ motivo }` (obligatorio, 5 a 300 caracteres sin control).
  - Barbería sin membresía P activa → `NO_ENCONTRADO` 404 (barbero de la barbería → `ACCESO_DENEGADO` 403). Reseña inexistente o de otra barbería → `NO_ENCONTRADO` 404.
  - Si ese propietario ya la reportó → `RESENA_YA_REPORTADA` 409.
  - Inserta `ReporteResena` con `estado: "PENDIENTE"`, **sin** cambiar `Resena.oculta` (queda para revisión manual), y audita. Responde `201 { datos: { id, resenaId, motivo, estado, creadoEn } }`.

Trabajo periódico `solicitarResenas` (cola `solicitar-resenas` en `pg-boss`, cron `* * * * *` UTC, `pollingIntervalSeconds: 30`, mismo patrón que D-51):
- Función pura `solicitarResenas()`, probada sin arrancar `pg-boss`.
- Citas elegibles: `estado = "COMPLETADA"`, `clienteId` no nulo, sin `Resena` asociada, `resenaSolicitadaEn` nulo, y `completadaEn` entre 2 horas y 48 horas atrás (`ahora - 48 h <= completadaEn <= ahora - 2 h`).
- Respeta `PreferenciaNotificacion.resenas` del cliente (D-55): si el cliente tiene `resenas = false`, marca `resenaSolicitadaEn = ahora` sin enviar push **ni** insertar registro en `Notificacion` (RN-NOT-D).
- Marca atómicamente `resenaSolicitadaEn = ahora` con `updateMany({ where: { id, estado: "COMPLETADA", resenaSolicitadaEn: null } })` y envía solo si `count === 1`.
- Guarda en `Notificacion` (D-54) y envía push con `EnvioNotificaciones`: `titulo: "¿Cómo te fue?"`, `cuerpo: "Cuéntanos qué tal estuvo tu visita en <barberia>"`, `datos: { tipo: "RESENA_SOLICITADA", citaId, barberiaId }`. Al tocar el aviso (o desde la bandeja), la app abre `(cliente)/citas/[id]/resenar`.

## API
Prefijo `/api/v1`. Pub = cualquier usuario autenticado; P = propietario activo de la barbería.

| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| POST | /citas/:id/resena | Pub (cliente dueño) | 201 |
| PATCH | /resenas/:id | Pub (autor) | 200 |
| DELETE | /resenas/:id | Pub (autor) | 204 |
| GET | /barberias/:id/resenas | Pub | 200 |
| POST | /barberias/:id/resenas/:resenaId/reportar | P | 201 |

## Errores
`DATOS_INVALIDOS`, `AUTENTICACION_REQUERIDA`, `ACCESO_DENEGADO`, `NO_ENCONTRADO`, `TRANSICION_INVALIDA`, `RESENA_YA_EXISTE`, `PLAZO_RESENA_VENCIDO`, `PLAZO_EDICION_RESENA_VENCIDO`, `RESENA_YA_REPORTADA`. Ver `docs/errores.md`.

## Pantallas
Tomadas de `docs/pantallas.md`. Todas las pantallas nuevas usan los tres estados globales (`80:1309` carga, `80:1331` error de red, `80:1344` sin conexión).

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Detalle de barbería — pestaña Reseñas | 56:132 | `(cliente)/barberias/[id]` |
| Calificar / editar reseña de visita | Sin nodo (componentes App 2.0) | `(cliente)/citas/[id]/resenar` |
| Mis citas Historial (botón "Califica tu visita") | 71:567 | `(cliente)/(pestanas)/citas` |
| Detalle de cita (botón "Califica tu visita" / ver reseña propia) | 72:590 | `(cliente)/citas/[id]` |
| Reseñas de la barbería (panel web, solo lectura + reportar) | Sin nodo (componentes del panel) | `/gestion/resenas` |

## Criterios de aceptación
- E4B.F-01 (RN-RES-A): Dada una cita `COMPLETADA` del cliente hace 5 días, cuando hace `POST /citas/:id/resena` con `{ calificacion: 5, comentario: "Excelente degradado" }`, entonces `201` con `autor` `"Nombre A."`, `Barberia.totalResenas` sube en 1 y `calificacionPromedio` se actualiza con precisión de 2 decimales.
- E4B.F-01 (límites y enlaces): Dado `calificacion: 0` o `6`, `comentario` de 501 caracteres, o `comentario: "Miren https://spam.com"` o `"visita www.ejemplo.ec"`, cuando `POST /citas/:id/resena`, entonces `DATOS_INVALIDOS` 422 y no se crea nada.
- E4B.F-01 (estado, unicidad y plazo): Dada una cita `CONFIRMADA` o `CANCELADA`, `POST` responde `TRANSICION_INVALIDA` 409; dada una cita ya reseñada (o dos `POST` en paralelo), el segundo responde `RESENA_YA_EXISTE` 409; dada una cita completada hace 31 días, `PLAZO_RESENA_VENCIDO` 409; dada una cita de otro cliente, `NO_ENCONTRADO` 404.
- E4B.F-02 (RN-RES-B): Dada una reseña creada hace 3 días, cuando su autor hace `PATCH /resenas/:id` con `{ calificacion: 4 }`, entonces `200` y `Barberia.calificacionPromedio` se recalcula; tras 7 días y 1 minuto, `PLAZO_EDICION_RESENA_VENCIDO` 409; otro usuario recibe `NO_ENCONTRADO` 404.
- E4B.F-02 (borrado y re-reseña): Dada una reseña creada hace 20 días de una cita completada hace 22 días, cuando su autor hace `DELETE /resenas/:id`, entonces `204`, la reseña desaparece de `GET /barberias/:id/resenas`, `Barberia.totalResenas` y `calificacionPromedio` se recalculan (0 y `"0.00"` si era la última), y el cliente puede volver a enviar `POST /citas/:id/resena` mientras siga dentro de los 30 días desde `completadaEn`.
- E4B.F-04 (RN-RES-C): Dadas 12 reseñas visibles (una de una cuenta eliminada) y 1 con `oculta: true` en una barbería, cuando `GET /barberias/:id/resenas?pagina=1&limite=10`, entonces `200` con 10 ordenadas por `creadoEn` descendente, sin la oculta, `meta.total: 12`, autores activos formateados como `"Mateo V."` y la de cuenta eliminada como `"Cliente de Barlis"`, sin exponer correo ni teléfono.
- E4B.F-05 (`solicitarResenas`): Dada una cita `COMPLETADA` con `completadaEn` hace 2 h y 1 min sin reseña y con preferencia `resenas: true`, cuando corre `solicitarResenas()`, entonces marca `resenaSolicitadaEn`, guarda la `Notificacion` y envía push `RESENA_SOLICITADA`; ejecutarla dos veces en paralelo envía un solo aviso; una cita con `completadaEn` hace 49 h no recibe aviso; si el cliente ya la reseñó o tiene `resenas: false`, no envía push ni crea `Notificacion`.
- E4B.F-06 (reportes y aislamiento): Dado el propietario activo de la barbería, cuando `POST /barberias/:id/resenas/:resenaId/reportar` con `{ motivo: "Comentario ofensivo" }`, entonces `201` con `estado: "PENDIENTE"` y `Resena.oculta` sigue `false`; repetir el reporte da `RESENA_YA_REPORTADA` 409; un barbero recibe `ACCESO_DENEGADO` 403 y un propietario de otra barbería recibe `NO_ENCONTRADO` 404.

- E4B.F-07 (D-125, app): Dado el detalle con 8 reseñas de 2 barberos, cuando abre Reseñas, entonces ve la tarjeta de resumen con las cinco filas de la distribución (cada una anunciada como «5 estrellas, 6 reseñas»), «Todas son de citas completadas en Barlis» una sola vez y el filtro «Todas» y cada barbero; al elegir un barbero la app pide `GET /barberias/:id/resenas?barberoId=<id>` con su propia paginación y el resumen no cambia. Cada reseña muestra su fecha («Hoy», «Ayer», «hace 6 días», «15 nov») y «Reservar este corte», que abre Fecha y hora con el servicio y el barbero de la reseña; en la reseña propia, el menú ofrece «Editar reseña» solo dentro de `editableHastaEn` y «Eliminar reseña» siempre, con confirmación; tras eliminar, la lista, el resumen y la calificación de la cabecera se actualizan.

## Pruebas
- Casos PO: aislamiento entre barberías y clientes (PO-06, PO-07).
- Por regla: RN-RES-A (estado, plazo exacto de 30 días desde `completadaEn`, unicidad en paralelo, detección de enlaces), RN-RES-B (edición límite 7 días, borrado sin límite, re-reseña dentro de 30 días y recálculo exacto de promedio), RN-RES-C (formato de autor, cuenta eliminada `"Cliente de Barlis"`, reporte sin ocultar), función pura `solicitarResenas()` con `fijarAhora` (ventana 2 h a 48 h y preferencia `resenas: false`) sin arrancar `pg-boss`.

## Fuera de alcance
- Respuestas del propietario a reseñas (fase del rol propietario), moderación administrativa / ocultamiento automático de reseñas reportadas, fotos adjuntas en reseñas y promedios visibles por barbero (aunque `perfilBarberoId` ya queda guardado).

## Dudas
Ninguna abierta (todas resueltas en D-57).

## Referencias
DERCAS §9.2, §14.4; decisiones D-18, D-21, D-22, D-51, D-54, D-55, D-57, D-58, D-59.
