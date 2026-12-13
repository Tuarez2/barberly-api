# Espacio de trabajo de agentes (D-27)

Copia versionada del espacio de trabajo `Barberly/`, la carpeta que contiene `api/`, `frontend/` y `web/`. Esa carpeta no es un repositorio, así que su configuración vive aquí.

```bash
cd api
bash espacio-trabajo/instalar.sh
cd .. && claude          # Claude Code en Barberly/
```

Contenido (D-78): `CLAUDE.md` (mapa de repositorios y reglas), dos subagentes (`revisor-seguridad` y `qa-e2e`), los comandos `/funcionalidad`, `/tarea`, `/directa`, `/verificar`, `/revisar`, `/auditar-ux`, `/especificar` y `/decidir`, y los mismos hooks de los repositorios con las rutas vistas desde la raíz. La sesión principal programa con las skills técnicas, que se enlazan desde cada repositorio para no duplicarlas. Al reinstalar, `instalar.sh` borra de la raíz los agentes retirados por D-78.
