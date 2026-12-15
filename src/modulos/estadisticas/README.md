# Módulo estadisticas

Estadísticas del propietario en el panel (E5.C, EST-01 a EST-08, RN-37, RN-38, RN-EST-A a RN-EST-E, D-85). Especificación: `docs/especificaciones/estadisticas.md`.

## Endpoints

| Método | Ruta                                               | Rol | Éxito     | Errores                                                                                                     | Tarea |
| ------ | -------------------------------------------------- | --- | --------- | ----------------------------------------------------------------------------------------------------------- | ----- |
| GET    | /api/v1/barberias/:id/estadisticas                 | P   | 200       | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401, ACCESO_DENEGADO 403, NO_ENCONTRADO 404 | T6.2  |
| GET    | /api/v1/barberias/:id/estadisticas/demanda         | P   | 200       | Los mismos                                                                                                  | T6.3  |
| GET    | /api/v1/barberias/:id/estadisticas/exportar        | P   | 200 (CSV) | Los mismos                                                                                                  | T6.9  |
| GET    | /api/v1/barberias/:id/estadisticas/resumen-semanal | P   | 200       | AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401, ACCESO_DENEGADO 403, NO_ENCONTRADO 404                      | T6.6  |

Las rutas se montan en `/barberias` con `autenticar → contextoBarberia → exigirRol('PROPIETARIO')`.

## Consulta común

`periodo=hoy|semana|mes|rango` (por defecto `mes`), `desde` y `hasta` (`AAAA-MM-DD`, solo con `rango`, máximo 366 días) y `barberoId` opcional (id del `PerfilBarbero`; de otra barbería → 404). El periodo anterior (RN-EST-A): ayer; los mismos días de la semana anterior; los mismos días del mes anterior (recortado a su último día); o el mismo número de días antes de `desde`.

## Cálculos (D-85)

- **Ingresos (RN-37):** pagos `APROBADO`: `FINAL` siempre; `ANTICIPO` solo si la cita quedó `COMPLETADA`, `CANCELADA` o `AUSENTE` y el anticipo no entró en devolución (D-91). Se asignan al día local del `iniciaEn` de su cita. Por barbero (activos en el periodo o con ingresos), por día (con ceros) y por método (los cuatro, con ceros).
- **Citas:** `COMPLETADA`. **Ticket:** ingresos de citas `COMPLETADA` / citas `COMPLETADA`.
- **Ocupación (RN-EST-B):** minutos de citas `CONFIRMADA`, `COMPLETADA`, `AUSENTE` y `PENDIENTE` no vencida / minutos del horario propio menos pausa, bloqueos (`APROBADO` y `PENDIENTE`) y cierres, con 1 decimal y tope 100. Cada barbero cuenta solo mientras su membresía estuvo `ACTIVO`, reconstruido de la auditoría (`compartido/actividad-barberos.ts`). Las ausencias sí ocupan; el Resumen (`/resumen`) no las cuenta, así que su porcentaje puede diferir.
- **Demanda (`/demanda`):** ocupación por barbero con sus minutos; mapa de calor de citas reservadas por día ISO y hora local (solo celdas con citas); cancelaciones por cliente (`canceladaPorId` = cliente), por personal (otro usuario) y por sistema (sin actor: anticipo vencido) y ausencias; top 5 de servicios por citas `COMPLETADA` y por ingresos RN-37.
- **Asesor (RN-27, solo lo guardado):** consultas de la barbería o del asesor general que terminaron en una cita suya; `conReserva` = con cita no cancelada; `cortesMasRecomendados` = top 5 de los `servicioId` de `recomendaciones` en las consultas de la barbería. No se filtra por barbero. Índice `consultas_estilo (barberiaId, creadoEn)`.
- **Clientes (RN-EST-C):** clientes con al menos una `COMPLETADA` en el periodo, por `clienteId`; una cita sin cuenta se suma a la cuenta con su mismo teléfono si esa cuenta tiene historial en la barbería (D-82), si no cuenta aparte por teléfono. `nuevos` (primera `COMPLETADA` en el periodo; tiene prioridad), `frecuentes` (5 o más hasta el fin del periodo), `recurrentes` (el resto). `sinVisitas45`: última `COMPLETADA` hace 45 días locales o más respecto a hoy, sin cita futura activa; no es "Por recuperar" (D-69).
- **Exportar (RN-EST-D):** `exportar.ts` arma el CSV con `obtenerEstadisticas` y `obtenerDemanda` (mismos valores). BOM UTF-8, CRLF, `seccion,concepto,valor`, todo texto entre comillas RFC 4180 (un Excel en español separa por `;`) y apóstrofo delante del texto que empiece con `=`, `+`, `-`, `@` (también tras espacios o en ancho completo), tabulación o retorno de carro; números y dinero sin apóstrofo ni comillas. Variación `null` = celda vacía. Pasa por `exigirFuncionalidad('REPORTES')`.
- **Resumen semanal (IA-12, RN-EST-E):** el trabajo `src/tareas/resumir-semana.ts` corre cada hora y, el lunes desde las 07:00 locales, resume la semana anterior con `obtenerEstadisticas` y `obtenerDemanda`. Reclama la semana con la fila `GENERANDO` (único `barberiaId` + `semanaInicio`): 1 llamada a `ProveedorIaAsistida.resumirSemana` por barbería y semana, sin `UsoIaAsistida` ni límite mensual. Al prompt van solo agregados con nombres pasados por `limpiarTextoPlanoIa`. Plantilla si la IA falla, vence el plazo, la salida no valida, la semana no tuvo citas o una fila `GENERANDO` lleva más de 15 min (se recupera cualquier día). Al quedar `LISTO` avisa `RESUMEN_SEMANAL` a los propietarios `ACTIVO` solo en la bandeja del panel. `GET /resumen-semanal` devuelve el último `LISTO` o `null` y pasa por `exigirFuncionalidad('RESUMEN_IA')`.
- **Variación:** `(actual − anterior) / anterior × 100` con 1 decimal, `null` si el anterior es 0.

## Rendimiento (RNF-02)

Sumas y conteos en SQL (`$queryRaw` parametrizado, `AT TIME ZONE` con la zona de la barbería) sobre los índices `citas (barberiaId, iniciaEn)` y `pagos uq(citaId, tipo)`. En memoria solo se leen horarios, bloqueos del periodo y la auditoría de las membresías.

## Suscripción (S2)

`src/compartido/plan.ts`: `funcionalidadDisponible(barberiaId, clave)` es el punto único de permisos (D-95). En Básico, `/estadisticas` devuelve citas e ingresos del mes. Los filtros, el comparativo, `/demanda`, la exportación y el resumen semanal requieren Pro (403 `PLAN_PRO_REQUERIDO`).
