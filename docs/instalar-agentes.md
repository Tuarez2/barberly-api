# Agentes y skills de Barberly

Desde D-78 programa la sesión principal de Claude Code, con las skills técnicas de cada repositorio, y escribe el código y sus pruebas en la misma tarea. Los subagentes quedan solo para tres cosas: buscar en muchos archivos (`Explore`, incluido en Claude Code), revisar con contexto limpio (`revisor-seguridad`, solo lectura) y escribir flujos de punta a punta desde los criterios (`qa-e2e`, solo en el espacio de trabajo).

## Que hay en cada repositorio
```
CLAUDE.md          # Claude Code lee este archivo; importa AGENTS.md
.claude/
  agents/          # revisor-seguridad
  hooks/           # proteger, limitar-rutas (subagentes) y formatear
  skills/          # skills tecnicas, protocolo-subagente y comandos
  settings.json    # permisos del proyecto
```

## Verificar
Abre Claude Code en la carpeta `Barberly/` (o en un repositorio):
- `/agents` → `revisor-seguridad` (y `qa-e2e` en el espacio de trabajo), sin errores.
- `/skills` → las del proyecto. Las que tienen `user-invocable: false` no salen en el menu `/`: Claude las carga cuando hacen falta.
- `/hooks` → `proteger`, `limitar-rutas` y `formatear`.

## Comandos
| Comando | Que hace |
| --- | --- |
| `/funcionalidad <ID>` | Funcionalidad completa (API, app y panel) con un solo plan; solo en el espacio de trabajo |
| `/tarea <ID>` | Una tarea de `docs/hoja-de-ruta.md` (ej. `/tarea T1.5`) |
| `/especificar <modulo> <secciones DERCAS>` | Especificacion del modulo con `especificar-sdd`; muestra las Dudas al final |
| `/decidir <modulo>` | Resuelve contigo las Dudas del modulo, una por una, y las registra en `docs/decisiones.md` |
| `/revisar` | Solo `revisor-seguridad` sobre los cambios actuales |
| `/verificar` | Corre lint, typecheck y test y resume en 5 lineas o menos |

## Flujo
- Ramas, revision y PR: [flujo-de-trabajo.md](flujo-de-trabajo.md).
- Dentro de una funcionalidad: `espacio-trabajo/.claude/skills/funcionalidad/SKILL.md`.
- Tareas y estado: [hoja-de-ruta.md](hoja-de-ruta.md).

## Agregar conocimiento
Lo nuevo va como skill, no como agente: `.claude/skills/<nombre>/SKILL.md` con una `description` que diga cuando usarla y cuando no. Un subagente nuevo solo se justifica si aisla contexto de verdad (busqueda amplia, revision o verificacion independiente) o si se trabaja en paralelo sobre partes independientes (D-78).

## Espacio de trabajo multi-repositorio (D-27, D-78)
Para trabajar una funcionalidad completa en una sola sesion, instala el espacio de trabajo en la carpeta que contiene los tres repositorios: `bash espacio-trabajo/instalar.sh` desde `api/`, y abre Claude Code en esa carpeta. Ver `espacio-trabajo/README.md`.
