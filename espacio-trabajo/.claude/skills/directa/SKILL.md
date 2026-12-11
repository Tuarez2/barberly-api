---
name: directa
description: "Tarea pequeña que sigue un patrón (ej. /directa T2.17): igual que /tarea, con plan corto y una sola verificación"
argument-hint: "<ID de la tarea>"
disable-model-invocation: true
---

Desde D-78 toda tarea se programa en la sesión principal; `/directa` es `/tarea` para lo pequeño. Úsalo para tareas de hasta ~8 archivos que siguen un patrón existente (pantallas, pruebas, documentación, configuración).

1. Busca la fila en `api/docs/hoja-de-ruta.md` con grep, lee la especificación del módulo y el AGENTS.md del repositorio. Plan de máximo 6 líneas y espera OK.
2. Ramas, commit, merge `--no-ff`, push y PR como en los pasos 3, 8 y 9 de `.claude/skills/funcionalidad/SKILL.md`.
3. Escribe código y pruebas siguiendo las skills del tema. Al final, una sola vez: `bash .claude/scripts/verificar.sh <repo>`.
4. `revisor-seguridad` solo si el diff toca `src/compartido/`, seguridad, fotos, pagos o datos de otros usuarios.

$ARGUMENTS
