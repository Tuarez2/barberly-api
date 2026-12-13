# Barberly — espacio de trabajo (D-27)

Barberly: citas para barberías con asesor de estilo por IA. Esta carpeta no es un repositorio: contiene los tres (D-11).

| Carpeta     | Repositorio      | Qué es                                                                      | Reglas               |
| ----------- | ---------------- | --------------------------------------------------------------------------- | -------------------- |
| `api/`      | `barberly-api`   | API Express + Prisma + PostgreSQL y **toda la documentación** (`api/docs/`) | `api/AGENTS.md`      |
| `frontend/` | `barberly-movil` | App Expo para clientes y barberos                                           | `frontend/AGENTS.md` |
| `web/`      | `barberly-panel` | Panel web del propietario (React + Vite)                                    | `web/AGENTS.md`      |

Fuente de verdad: `api/docs/DERCAS.md` (solo la sección puntual, con `.claude/scripts/seccion-dercas.sh`) + `api/docs/decisiones.md`; si se contradicen, gana la decisión más reciente. El AGENTS.md de cada repositorio manda dentro de él.

## Cómo se trabaja

- Por rebanadas verticales (D-20): una funcionalidad de `api/docs/hoja-de-ruta.md` entrega API, app y panel juntos.
- `/funcionalidad <ID>` (ej. `/funcionalidad E2.C`): la sesión principal planifica toda la funcionalidad, pide un solo OK y programa tarea por tarea, con sus pruebas, cargando las skills de cada repositorio (D-78).
- Subagentes solo para tres cosas (D-78): `Explore` para buscar en muchos archivos, `revisor-seguridad` para revisar con contexto limpio y `qa-e2e` para verificar de punta a punta. No se delega la programación por rol.
- `/tarea <ID>`: una sola tarea. `/directa <ID>`: tarea pequeña que sigue un patrón. `/verificar [repo]` · `/revisar` · `/auditar-ux [app|panel|todo]` · `/especificar <modulo> <secciones>` · `/decidir <modulo>`.
- Dudas menores: se decide lo más simple y se anota en el PR; solo las que cambian reglas de negocio van a `/decidir`.
- Cada repositorio tiene su git: usa `git -C api …`, `git -C frontend …` o `git -C web …`.

## Git

- Una rama por tarea y un PR por funcionalidad, en cada repositorio que toque la funcionalidad (`api/docs/flujo-de-trabajo.md`).
- Git es automático (D-29): Claude crea la rama de la funcionalidad y la de cada tarea, hace el commit de cada tarea cuando `verificar.sh` está en verde (y `revisor-seguridad` sin Bloqueantes si la tarea toca algo sensible; el revisor completo corre una vez por funcionalidad antes del push), la une a su funcionalidad con `--no-ff`, publica la rama y abre el PR con `gh pr create`.
- El usuario aprueba el plan, prueba en el teléfono, revisa el PR y lo fusiona en GitHub con el CI en verde. Claude nunca fusiona un PR.
- Nunca commit ni merge en `main`, nunca push a `main` ni con `--force`: lo bloquea el hook `proteger`.
- Los subagentes no crean ramas ni hacen commit o push: lo hace la sesión principal.
- Requisito único: `gh auth login` hecho en este computador.

## Contrato

`api/src/compartido/contrato.ts` es el original; `frontend/src/api/contrato.ts` y `web/src/api/contrato.ts` son copias. Si cambia, se copia en la misma funcionalidad.

## No negociable

Lo de los AGENTS.md de cada repositorio, y además: nunca leer ni tocar `.env`; nunca guardar la foto del rostro ni la imagen de "Pruébatelo" (RN-27); pasarelas solo en modo de prueba (D-24).
