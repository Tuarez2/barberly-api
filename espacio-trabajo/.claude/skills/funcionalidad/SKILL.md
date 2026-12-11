---
name: funcionalidad
description: "Ejecuta una funcionalidad completa de api/docs/hoja-de-ruta.md (API, app y web) con un solo plan (ej. /funcionalidad E2.C)"
argument-hint: "<ID de la funcionalidad>"
disable-model-invocation: true
---

Ejecuta en esta sesión principal la funcionalidad indicada al final. Tú programas cada tarea de punta a punta, con sus pruebas, cargando las skills que correspondan (D-78). Mandan `CLAUDE.md` y el AGENTS.md de cada repositorio.

## Protocolo

1. **Entender.** Busca la funcionalidad y cada tarea sin leer la hoja de ruta completa: `grep -n '^| E2.C |' api/docs/hoja-de-ruta.md` y `grep -n '^| T3.2 |' api/docs/hoja-de-ruta.md`. De cada fila salen códigos, rama, dependencias y estado; si una dependencia no está `hecha`, avisa y espera. Lee `api/docs/reglas.md` y `api/docs/especificaciones/<modulo>.md`. Si falta o cambia la especificación, escríbela primero con la skill `especificar-sdd`.
2. **Plan único.** Máximo 8 líneas para toda la funcionalidad: tareas en orden, repositorio de cada una, archivos principales y qué se demuestra al final. Espera un solo OK.
3. **Ramas (D-29).** En cada repositorio que toca la funcionalidad: `git -C <repo> switch main && git -C <repo> pull --ff-only` y `git -C <repo> switch -c <rama de la funcionalidad>` (o `switch` si ya existe). Antes de cada tarea, `git -C <repo> switch -c <rama de la tarea>` desde la funcionalidad. Si hay cambios sin commit que no son tuyos, para y pregunta.
4. **Programar cada tarea.** Quien escribe el código escribe sus pruebas, en la misma tarea:
   - API: modelo con `prisma-postgresql` si cambia; pruebas primero con `pruebas-api` (rojo por la razón correcta) y luego el código hasta verde, con `arquitectura-api` y `multi-tenencia-seguridad`. Según el tema: `reservas-concurrencia`, `disponibilidad-horarios`, `almacen-archivos`, `asesor-ia` o `pagos`.
   - App: `expo-pantallas` y `diseno-movil`. Panel: `web/AGENTS.md`.
   - Si cambia `api/src/compartido/contrato.ts`, cópialo byte a byte a `frontend/src/api/contrato.ts` y `web/src/api/contrato.ts` en la misma tarea.
   - Tarea pequeña: hasta ~5 archivos de producción; si pide más, divídela.
5. **Verificar** tras cada repositorio tocado: `bash .claude/scripts/verificar.sh <repo>`. Si falla, corrige; si a la tercera sigue en rojo, para y reporta.
6. **Dudas.** Si es menor (nombres, textos, detalles visuales), decide lo más simple y anótalo para el PR. Si cambia una regla de negocio, un endpoint o un código de error, para y pregunta (`/decidir`).
7. **Revisión.** Al cerrar cada tarea que toca algo sensible (permisos, datos entre barberías, fotos, pagos, sesión, reservas) y siempre una vez al final de la funcionalidad, pide la revisión al subagente `revisor-seguridad`, que la hace con contexto limpio y solo lectura. Corrige cada Bloqueante tú mismo, máximo 2 rondas.
8. **Cierre de tarea (D-29).** Solo con `verificar.sh` en verde y sin Bloqueantes:
   - Marca la fila de la tarea como `hecha` en `api/docs/hoja-de-ruta.md` (si la tarea no es de `api/`, ese cambio va en un commit `docs(hoja-de-ruta)` en la rama de la funcionalidad de `api/` o en la próxima tarea de `api/`).
   - `git -C <repo> add -A` y `git -C <repo> commit -m "tipo(modulo): descripcion (CODIGOS, Tn.n)"` con las líneas de atribución que pida el sistema.
   - `git -C <repo> switch <funcionalidad>`, `git -C <repo> merge --no-ff <tarea> -m "Merge branch '<tarea>' into <funcionalidad>"` y `git -C <repo> branch -d <tarea>`.
   - Informe de ≤4 líneas y sigue con la siguiente tarea sin pedir otro plan.
9. **Cierre de funcionalidad (D-29).** Con todas sus tareas `hecha`, en cada repositorio tocado:
   - Si hay criterios de punta a punta, pide al subagente `qa-e2e` los flujos de Maestro o de navegador: los escribe desde los criterios de aceptación, sin ver tu implementación.
   - `git -C <repo> push -u origin <funcionalidad>`.
   - `gh pr create -R Tuarez2/<barberly-api|barberly-movil|barberly-panel> --base main --head <funcionalidad> --title "<tipo(modulo): funcionalidad (CODIGOS)>" --body-file <archivo temporal>` con la plantilla `.github/pull_request_template.md` llena: qué entrega, tareas, cómo probarlo en el teléfono, dudas menores decididas y resultado de `revisor-seguridad`.
   - Si `gh` no está o no tiene sesión, deja la rama publicada y dile al usuario que corra `gh auth login`.
   - Informe final (≤10 líneas): enlaces de los PR, qué se demuestra y cómo probarlo. El usuario revisa y fusiona en GitHub.

## Cuándo usar subagentes (D-78)

- `Explore` (incluido en Claude Code): para buscar en muchos archivos (10 o más) y traer solo la conclusión.
- `revisor-seguridad`: revisión independiente, de solo lectura.
- `qa-e2e`: verificación de punta a punta desde los criterios, sin ver la implementación.
- Nada más: no se delega la programación por rol (API, app, panel, pruebas), porque cada traspaso pierde contexto y gasta tokens.

## Reglas

- No inventes endpoints, campos ni códigos de error.
- Nunca `gh pr merge`, commit o merge en `main`, ni push a `main` o con `--force` (lo bloquea el hook `proteger`).
- Si el CI de un PR falla: rama `fix/<tema>` desde la funcionalidad, mismo ciclo de tarea y push de la funcionalidad.

Funcionalidad:

$ARGUMENTS
