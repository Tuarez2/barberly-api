---
name: especificar
description: "Crea o actualiza la especificacion de un modulo en la sesión principal (ej. /especificar reservas 3.3 8.5 10.2)"
argument-hint: "<modulo> <secciones DERCAS>"
disable-model-invocation: true
---

Crea o actualiza la especificación indicada en `api/docs/especificaciones/`, siguiendo la skill `especificar-sdd`. Lee el DERCAS solo con `bash .claude/scripts/seccion-dercas.sh <seccion>...`. Toca solo `api/docs/especificaciones/`, `api/docs/reglas.md`, `api/docs/errores.md` y `api/docs/decisiones.md`; nada de código. Termina con un resumen corto y las Dudas al final.

El primer argumento es el módulo; el resto, las secciones del DERCAS:

$ARGUMENTS
