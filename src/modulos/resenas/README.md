# Módulo: resenas

Reseñas de citas completadas, recálculo transaccional del promedio en `Barberia` y reportes del propietario para revisión manual (E4B.F, `T8.15`, `D-57`, `RN-RES-A` a `RN-RES-C`).

## Endpoints (`/api/v1`)

- `POST /citas/:id/resena` (cliente dueño): crea una reseña (1 a 5 estrellas, comentario opcional de hasta 500 caracteres sin enlaces) para una cita `COMPLETADA` dentro de los 30 días desde `completadaEn`. Bloquea la barbería (`FOR UPDATE`), inserta `Resena` (`P2002` → `RESENA_YA_EXISTE`), recalcula `calificacionPromedio` y `totalResenas` sobre `oculta = false`, y audita `CREAR_RESENA`.
- `PATCH /resenas/:id` (autor): edita calificación y/o comentario dentro de los 7 días desde `creadoEn` (`PLAZO_EDICION_RESENA_VENCIDO` 409). Bloquea la barbería (`FOR UPDATE`), actualiza, recalcula promedio y audita `EDITAR_RESENA`.
- `DELETE /resenas/:id` (autor): borra físicamente la reseña (y sus reportes en cascada) sin límite de días, bloqueando la barbería (`FOR UPDATE`), recalculando promedio (`"0.00"` y `0` si queda sin reseñas) y auditando `ELIMINAR_RESENA`.
- `GET /barberias/:id/resenas` (autenticado, visibilidad `D-32`, ampliado en `T8.65`): lista paginada (`limite` defecto 10, máx 50) y filtrable por `barberoId` (UUID) y `calificacion` (1 a 5), ordenada por `creadoEn DESC, id DESC`, solo `oculta = false`. `meta.distribucion` (1 a 5) y `meta.porBarbero` (`barberoId`, `nombreVisible`, `promedio`, `total`) se calculan sobre todas las reseñas visibles de esa barbería. El autor se formatea como `"Nombre A."` o `"Cliente de Barlis"` si la cuenta fue eliminada.
- `POST /barberias/:id/resenas/:resenaId/reportar` (solo `PROPIETARIO` activo): crea un `ReporteResena` en estado `PENDIENTE` sin cambiar `Resena.oculta` (`RESENA_YA_REPORTADA` 409 si repite) y audita `REPORTAR_RESENA`.

## Trabajo periódico

`src/tareas/solicitar-resenas.ts` (`solicitar-resenas`, cron cada minuto UTC): selecciona citas `COMPLETADA` de clientes activos (`cliente.activo = true`), sin reseña, con `resenaSolicitadaEn = null` y `completadaEn` entre 2 h y 48 h atrás; reclama atómicamente cada fila y delega en `enviarAvisoAUsuario` (`RESENA_SOLICITADA`), respetando `PreferenciaNotificacion.resenas`.

## Pruebas

- `src/modulos/resenas/resenas.prueba.ts`: validaciones, detector de enlaces, concurrencia del promedio y unicidad, edición/borrado, reportes, aislamiento `PO-06`/`PO-07` y conservación con `"Cliente de Barlis"` tras eliminar cuenta.
- `src/tareas/solicitar-resenas.prueba.ts`: función pura `solicitarResenas()` con `fijarAhora` (ventana 2 h–48 h, concurrencia, preferencia apagada y cuenta eliminada).
