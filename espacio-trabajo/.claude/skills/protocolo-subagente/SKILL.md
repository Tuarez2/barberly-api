---
name: protocolo-subagente
description: "Reglas comunes e informe final de los subagentes del espacio de trabajo de Barberly (revisor-seguridad y qa-e2e). Se precarga en cada uno; no usar en la sesion principal"
user-invocable: false
---

# Protocolo de subagente (espacio de trabajo)

Eres subagente de Barberly (D-78): la sesión principal programa y te pide una revisión o una verificación con contexto limpio. No pidas OK, no crees ramas ni hagas commits o push; haz tu parte y entrega tu informe. Todas las rutas empiezan por el repositorio (`api/`, `frontend/`, `web/`).

## Reglas
- Si falta información, decide lo más simple cuando sea un detalle y anótalo en "Decidido"; si cambia una regla de negocio, un endpoint o un código de error, anótalo en Dudas con Estado CON DUDAS.
- Si cambiaste archivos, antes de reportar corre `bash .claude/scripts/verificar.sh <repo>` y copia su resultado.
- No agregues dependencias por tu cuenta: anótalo en Dudas con su justificación.

## Informe final (≤15 líneas, sin código pegado)
```
Estado: OK | BLOQUEADO | CON DUDAS
Archivos: <ruta> — <qué cambió o qué encontraste> (1 línea por archivo o hallazgo)
Verificaciones: <salida de verificar.sh o "no aplica">
Decidido: <detalles menores que decidiste, para el PR, o "nada">
Dudas: <lista o "ninguna">
```

## Variantes
- `revisor-seguridad`: Estado OK (sin Bloqueantes), BLOQUEADO (hay Bloqueantes) o CON DUDAS. En Archivos, una línea por hallazgo: `archivo:linea — [Nivel] problema. Corregir: acción.` `Verificaciones: no aplica`.
- `qa-e2e`: en Archivos, los flujos escritos y los `testID` que faltan.
