# Especificación: estadísticas del propietario y resumen semanal con IA

## Propósito

Dar al propietario, en el panel, indicadores de su barbería (ingresos, citas, ocupación, demanda, servicios, asesor y clientes) calculados solo con sus datos y en su zona horaria, exportables a CSV, y un resumen semanal redactado por IA.

## Funcionalidades

| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| EST-01 | Tarjetas de ingresos, citas, ocupación y ticket promedio comparadas con el periodo anterior | Debe |
| EST-02 | Filtrar por hoy, semana, mes o rango y por barbero | Debe |
| EST-03 | Ingresos totales, por barbero, por día y por método de pago | Debe |
| EST-04 | Ocupación, mapa de calor de demanda, cancelaciones y ausencias | Debe |
| EST-05 | Servicios más solicitados y que más ingresos generan | Debe |
| EST-06 | Consultas del asesor, recomendaciones que terminaron en reserva y cortes más recomendados | Debe |
| EST-07 | Clientes nuevos, recurrentes, frecuentes y sin visitas en 45 días | Debería |
| EST-08 | Exportar el reporte del periodo en CSV (PDF pendiente) | Debería |
| IA-12 | Resumen semanal del negocio redactado por IA con una recomendación concreta | Debería |

## Reglas aplicables

RN-27, RN-37, RN-38, RN-EST-A a RN-EST-E y RN-NOT-E. Ver `docs/reglas.md`. Fórmulas exactas en D-85 (`docs/decisiones.md`), reutilizando D-69, D-80, D-82 y D-84.

## Modelo

Referencia: DERCAS §9.2 y D-85.

- Se leen `Cita`, `Pago`, `Servicio`, `PerfilBarbero`, `Membresia`, `HorarioAtencion`, `Bloqueo`, `ConsultaEstilo` y `RegistroAuditoria` (intervalos de actividad del barbero; para `PROPIETARIO` que atiende, `actividad-barberos` cruza los tramos `estado = ACTIVO` con los tramos `atiende = true` desde `PerfilBarbero.creadoEn`, respetando pausas para no inflar la ocupación, D-150).
- Índice nuevo `consultas_estilo (barberiaId, creadoEn)` en lugar de `(barberiaId)`.
- `ResumenSemanal` (`resumenes_semanales`): `id`, `barberiaId`, `semanaInicio` (`Date`, lunes local), `estado` (`GENERANDO`, `LISTO`), `origen` (`IA`, `PLANTILLA`), `texto` (≤ 600), `recomendacion` (≤ 200), `datos` (`Json`, agregados), `creadoEn`, `actualizadoEn`; único `(barberiaId, semanaInicio)`.
- Tipo de notificación del panel nuevo: `RESUMEN_SEMANAL` (`{ tipo, barberiaId, semanaInicio }`).
- `src/compartido/plan.ts`: `funcionalidadDisponible(barberiaId, 'ESTADISTICAS_AVANZADAS' | 'REPORTES' | 'RESUMEN_IA' | 'SUGERENCIAS_IA')`, hoy siempre `true` (S2).

## API

Consulta común: `periodo=hoy|semana|mes|rango`, `desde` y `hasta` (`YYYY-MM-DD`, solo con `rango`, máximo 366 días) y `barberoId?`. Dinero como texto `"0.00"`; porcentajes con 1 decimal.

| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| GET | /api/v1/barberias/:id/estadisticas | P | 200: `periodo`, `tarjetas` (`actual`, `anterior`, `variacion`), `ingresos` (`total`, `porBarbero`, `porDia`, `porMetodo`) |
| GET | /api/v1/barberias/:id/estadisticas/demanda | P | 200: `ocupacion` (total y `porBarbero`), `mapaCalor`, `cancelaciones`, `ausencias`, `servicios`, `asesor`, `clientes` |
| GET | /api/v1/barberias/:id/estadisticas/exportar | P | 200 `text/csv` con BOM, `seccion,concepto,valor` |
| GET | /api/v1/barberias/:id/estadisticas/resumen-semanal | P | 200: el último `ResumenSemanal` `LISTO` o `null` |

## Errores

DATOS_INVALIDOS, AUTENTICACION_REQUERIDA, TOKEN_VENCIDO, ACCESO_DENEGADO (barbero), NO_ENCONTRADO (otra barbería o `barberoId` ajeno). Ver `docs/errores.md`.

## Pantallas

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Estadísticas | 19:1581 | `/estadisticas` |

## Criterios de aceptación

- HU-EST-01: Dado Carlos con pagos de 30.00 y 20.00 y Luis con 15.00 en diciembre, cuando el propietario filtra Mes, entonces el total es `"65.00"` y `porBarbero` suma `"65.00"`.
- HU-EST-02: Dadas 3 citas el martes a las 10:00 locales y 1 a las 15:00, cuando pide la demanda, entonces `mapaCalor` tiene `{ diaSemana: 2, hora: 10, citas: 3 }` y `{ diaSemana: 2, hora: 15, citas: 1 }`.
- HU-EST-03: Dado el periodo Mes, cuando exporta, entonces cada valor del CSV es igual al de los endpoints del panel; un barbero llamado `=HYPERLINK(...)` sale como `'=HYPERLINK(...)`.
- RN-37: un pago `REEMBOLSADO` no suma; un anticipo `APROBADO` de una cita `AUSENTE` suma; el de una cita `CONFIRMADA` todavía no.
- RN-38: una cita a las 23:30 del 31 de diciembre en `America/Guayaquil` (04:30 UTC del 1 de enero) cuenta en diciembre; otra barbería → 404; barbero → 403.
- Ocupación: un barbero desactivado el día 15 solo suma minutos disponibles hasta ese momento.
- IA-12: con el proveedor simulado, el lunes a las 07:00 locales se guarda 1 resumen `IA` y 1 aviso por propietario; una segunda ejecución no llama otra vez; si la IA falla o la semana no tuvo citas, se guarda uno de `PLANTILLA`.

## Pruebas

- Por regla: RN-37 (reembolsos y anticipos), RN-38 (zona horaria y días límite), RN-EST-A a RN-EST-E, aislamiento 404 y rol 403 en los 4 endpoints.
- CSV con BOM y fórmulas neutralizadas; resumen IA con proveedor simulado, fallo, plazo vencido y semana sin citas.

## Fuera de alcance

- PDF (sin dependencias pesadas), bloqueo por plan (solo el punto único `funcionalidadDisponible`) y Web Push del resumen.

## Referencias

DERCAS §3.9, §3.7 (IA-12), §4.6 y RNF-02. `docs/especificaciones/panel-2.md`, `notificaciones.md` y `asesor.md`. D-23, D-69, D-80, D-82, D-84 y D-85.
