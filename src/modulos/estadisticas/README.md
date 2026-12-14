# Módulo estadisticas

Estadísticas del propietario en el panel (E5.C, EST-01 a EST-08, RN-37, RN-38, RN-EST-A a RN-EST-E, D-85). Especificación: `docs/especificaciones/estadisticas.md`.

## Endpoints

| Método | Ruta                               | Rol | Éxito | Errores                                                                                                     | Tarea |
| ------ | ---------------------------------- | --- | ----- | ----------------------------------------------------------------------------------------------------------- | ----- |
| GET    | /api/v1/barberias/:id/estadisticas | P   | 200   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401, ACCESO_DENEGADO 403, NO_ENCONTRADO 404 | T6.2  |

Las rutas se montan en `/barberias` con `autenticar → contextoBarberia → exigirRol('PROPIETARIO')`.

## Consulta común

`periodo=hoy|semana|mes|rango` (por defecto `mes`), `desde` y `hasta` (`AAAA-MM-DD`, solo con `rango`, máximo 366 días) y `barberoId` opcional (id del `PerfilBarbero`; de otra barbería → 404). El periodo anterior (RN-EST-A): ayer; los mismos días de la semana anterior; los mismos días del mes anterior (recortado a su último día); o el mismo número de días antes de `desde`.

## Cálculos (D-85)

- **Ingresos (RN-37):** pagos `APROBADO`: `FINAL` siempre; `ANTICIPO` solo si la cita quedó `COMPLETADA`, `CANCELADA` o `AUSENTE`. Se asignan al día local del `iniciaEn` de su cita. Por barbero (activos en el periodo o con ingresos), por día (con ceros) y por método (los cuatro, con ceros).
- **Citas:** `COMPLETADA`. **Ticket:** ingresos de citas `COMPLETADA` / citas `COMPLETADA`.
- **Ocupación (RN-EST-B):** minutos de citas `CONFIRMADA`, `COMPLETADA`, `AUSENTE` y `PENDIENTE` no vencida / minutos del horario propio menos pausa, bloqueos (`APROBADO` y `PENDIENTE`) y cierres, con 1 decimal y tope 100. Cada barbero cuenta solo mientras su membresía estuvo `ACTIVO`, reconstruido de la auditoría (`compartido/actividad-barberos.ts`). Las ausencias sí ocupan; el Resumen (`/resumen`) no las cuenta, así que su porcentaje puede diferir.
- **Variación:** `(actual − anterior) / anterior × 100` con 1 decimal, `null` si el anterior es 0.

## Rendimiento (RNF-02)

Sumas y conteos en SQL (`$queryRaw` parametrizado, `AT TIME ZONE` con la zona de la barbería) sobre los índices `citas (barberiaId, iniciaEn)` y `pagos uq(citaId, tipo)`. En memoria solo se leen horarios, bloqueos del periodo y la auditoría de las membresías.

## Suscripción (S2)

`src/compartido/plan.ts`: `funcionalidadDisponible(barberiaId, clave)` es el único punto; hoy siempre `true`. Este endpoint es del plan Básico.
