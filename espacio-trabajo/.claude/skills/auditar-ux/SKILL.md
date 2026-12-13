---
name: auditar-ux
description: "Audita la UI de la app móvil y del panel web contra identidad-visual.md y pantallas.md sin modificar código (ej. /auditar-ux todo)"
argument-hint: "[app|panel|todo]"
disable-model-invocation: true
---

Ejecuta una auditoría UX de diagnóstico sobre el alcance `$ARGUMENTS` (`app`, `panel` o `todo`; si está vacío, usa `todo`).

## Reglas no negociables

- **Solo diagnóstico:** nunca modifiques código de producto en `frontend/` ni `web/`, ni propongas otro estilo visual. Solo marca dónde el código o las capturas se desvían de `api/docs/identidad-visual.md` y `api/docs/pantallas.md`.
- **Privacidad y seguridad:** nunca leas ni modifiques archivos `.env`, nunca ejecutes semillas y cumple **RN-27** (en el Asesor nunca capturar cámara activa ni rostro; solo estado de consentimiento o permiso).

## Procedimiento

### 1. Revisión estática y lint de accesibilidad

1. Corre el script estático sin dependencias (desde la raíz `Barberly/`):
   ```bash
   node .claude/scripts/auditoria-ux.mjs --alcance <app|panel|todo> --formato markdown
   ```
   (Si aún no se ejecutó `instalar.sh`, usa `api/espacio-trabajo/.claude/scripts/auditoria-ux.mjs`.)
   Respeta las excepciones documentadas en `auditoria-ux.excepciones.json`.
2. Corre el lint de accesibilidad según el alcance (son avisos `warn`, no deben bloquear):
   - Si `panel` o `todo`: `npm --prefix web run lint` (`eslint-plugin-jsx-a11y`).
   - Si `app` o `todo`: `npm --prefix frontend run lint` (`eslint-plugin-react-native-a11y`).

### 2. Capturas disponibles (sin detenerse si falta entorno)

- **Panel (`panel` o `todo`):**
  1. Comprueba si el panel (`http://localhost:5173` o `AUDITORIA_URL_PANEL`) y la API (`http://localhost:3000/api/v1/salud` o `AUDITORIA_URL_API`) responden. No levantes servidores.
  2. Si responden, corre `npm --prefix web run capturas` (las credenciales de prueba llegan solo por variables de entorno `AUDITORIA_PROPIETARIO_CORREO` y `AUDITORIA_PROPIETARIO_CLAVE`).
  3. Si alguno no responde o falta Chromium (`npx playwright install chromium`), anótalo explícitamente en el informe y continúa.
  4. Si generó `web/pruebas-e2e/capturas/accesibilidad.json`, incluye sus violaciones WCAG 2.1 AA en el informe.

- **App (`app` o `todo`):**
  1. Comprueba `command -v maestro` y `adb devices` (al menos una línea con estado `device`).
  2. Si falta Maestro o `adb devices` está vacío, anótalo explícitamente en el informe y continúa con lo demás.
  3. Si hay teléfono conectado con la build de desarrollo (`app.barlis`) y Metro corriendo, corre los flujos en `frontend/.maestro/capturas/` (`acceso.yaml`, `cliente.yaml` y `barbero.yaml`) con salida en `frontend/.maestro/salida/`, pasando credenciales de semilla solo por `-e` y verificando que `camara-asesor` nunca sea visible (RN-27).

### 3. Revisión contra el sistema de diseño y Figma

Revisa cada captura generada (y los archivos señalados en el paso 1) contra `api/docs/identidad-visual.md`:

- **Tokens y paleta (§2):** solo variables del tema en claro y oscuro, contrastes WCAG AA, sin `colorAcento` claro para texto, proporción sobria con un solo acento fuerte por pantalla.
- **Tipografía (§3):** Fraunces solo en títulos cortos/momentos de marca y precios/totales App 2.0; DM Sans con números tabulares en horas y precios.
- **Forma, espacio y controles (§4):** escala base 4, sin sombras difusas fuera de `sombraHoja` y `sombraNav`, íconos lineales sin emojis, `Segmentado` único, interruptores en `colorTinta` (nunca rojo), teléfonos en formato local, áreas táctiles ≥ 48 px/dp.
- **Un solo botón principal por pantalla** y textos visibles centralizados en `src/textos/`.
- **El corte (§6):** máximo en sus 3 usos (portada del detalle de barbería, confirmación "Cita lista" y carga); nunca decorativo en otras pantallas.
- **Estados y movimiento (§6.1, `pantallas.md`):** vacío, error y carga con esqueletos o pulso suave (cero `ActivityIndicator`), respetando reducir movimiento.
- **Figma (si hay acceso al MCP de Figma):** consulta nodos clave de `api/docs/pantallas.md` (archivo `r8GKmXYO7AVhJBvdBqq992`) para contrastar tokens, jerarquía y composición.

### 4. Redactar el informe

Escribe `api/docs/auditorias/ux-AAAA-MM-DD.md` (fecha actual en formato ISO) con esta estructura:

1. **Resumen ejecutivo y alcance ejecutado:** fecha, alcance, herramientas que corrieron y cuáles se omitieron por entorno (panel/API apagados, falta Maestro o teléfono USB, Figma disponible o no), y tabla de totales.
2. **Hallazgos priorizados** divididos en **Bloqueante**, **Importante** y **Sugerencia**. Cada hallazgo debe indicar:
   - **Pantalla**
   - **Archivo:línea**
   - **Captura** (ruta de la captura revisada o `Sin captura (solo estático/código)`)
   - **Regla incumplida** (sección de `identidad-visual.md`, `pantallas.md`, WCAG o RN)
   - **Arreglo propuesto** (concreto y dentro del sistema actual, sin cambiar código)
3. **Consistencia entre plataformas (app móvil vs. panel web):** tabla comparando el mismo aspecto en ambas plataformas (paleta/tema, botones primarios, áreas táctiles, textos, estados de carga/error/vacío, accesibilidad, formato de teléfono/fechas) y desviaciones encontradas.

Termina entregando al usuario un resumen conciso con los hallazgos más importantes.
