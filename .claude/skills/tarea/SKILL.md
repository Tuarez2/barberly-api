---
name: tarea
description: "Ejecuta una tarea de docs/hoja-de-ruta.md en la sesion principal (ej. /tarea T1.5)"
argument-hint: "<ID de la tarea>"
disable-model-invocation: true
---

Ejecuta esta tarea en la sesion principal (D-78): tu programas el codigo y sus pruebas; no delegas por rol.

1. Busca la fila con `grep -n '^| T1.5 |' docs/hoja-de-ruta.md` (nunca la hoja completa) y lee `docs/reglas.md` y `docs/especificaciones/<modulo>.md`. Si falta o cambia la especificacion, escribela primero con `especificar-sdd`.
2. Plan de 5 lineas como maximo y espera OK.
3. Ramas, commit, merge y PR segun `docs/flujo-de-trabajo.md` (D-29).
4. Pruebas primero con `pruebas-api` (rojo por la razon correcta) y luego el codigo hasta verde, con las skills del tema: `arquitectura-api`, `multi-tenencia-seguridad`, `prisma-postgresql`, `reservas-concurrencia`, `disponibilidad-horarios`, `almacen-archivos`, `asesor-ia` o `pagos`.
5. `bash .claude/skills/verificar/scripts/verificar.sh` en verde y revision del subagente `revisor-seguridad` sin Bloqueantes antes del commit.
6. Para buscar en muchos archivos usa el subagente `Explore`. No hay otros subagentes.

$ARGUMENTS
