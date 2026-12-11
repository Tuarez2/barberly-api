---
name: especificar
description: "Crea o actualiza la especificacion de un modulo en la sesion principal (ej. /especificar reservas 3.3 8.5 10.2)"
argument-hint: "<modulo> <secciones DERCAS>"
disable-model-invocation: true
---

Crea o actualiza la especificacion indicada siguiendo la skill `especificar-sdd`. Lee el DERCAS solo con `bash .claude/skills/especificar-sdd/scripts/seccion-dercas.sh <seccion>...`. Toca solo `docs/especificaciones/`, `docs/reglas.md`, `docs/errores.md` y `docs/decisiones.md`; nada de codigo.

El primer argumento es el modulo; el resto, las secciones del DERCAS:

$ARGUMENTS

Termina con un resumen corto y deja las Dudas al final.
