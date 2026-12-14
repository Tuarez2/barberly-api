# Auditoría UX — Barlis (2026-12-13, después de E4B.S)

> Informe comparativo posterior a la funcionalidad **E4B.S — Correcciones de la auditoría UX** (`T8.77`–`T8.81`), contrastando los resultados contra el diagnóstico inicial [`ux-2026-12-13.md`](./ux-2026-12-13.md), `api/docs/identidad-visual.md`, `api/docs/pantallas.md`, WCAG 2.1 AA y RN-27.

---

## 1. Tabla comparativa antes / después

| Métrica | Antes (`ux-2026-12-13`) | Después (`E4B.S`) | Variación |
| --- | ---: | ---: | --- |
| Estática (`auditoria-ux.mjs`) — `error` | 0 | **0** | Sin cambios (en verde) |
| Estática (`auditoria-ux.mjs`) — `revisar` (total) | 90 | **39** | **−51 (−56.7%)** |
| Estática — `revisar` en app (`frontend/`) | 39 | **31** | **−8 (−20.5%)** |
| Estática — `revisar` en panel (`web/`) | 51 | **8** | **−43 (−84.3%)** |
| Estática — `tailwind-arbitrario` | 43 | **3** | **−40 (−93.0%)** |
| Estática — `texto-fuera-de-textos` | 6 | **0** | **−6 (−100%)** |
| Estática — `numero-suelto-estilo` | 28 | **23** | **−5** (todos los que tenían token exacto) |
| Estática — `area-tactil-pequena` | 7 | **7** | 4 controles de app ahora tienen `hitSlop` a ≥ 48 dp (heurística de estilo base no evalúa `hitSlop`) |
| Estática — `multiples-primarios` | 6 | **6** | Confirmaciones condicionales / `trabajos.tsx` migrado a `tipo="peligro"` |
| `@axe-core/playwright` — violaciones WCAG 2.1 AA | 9 (`serious`) | **0** | **−9 (−100%)** |
| `@axe-core/playwright` — combinaciones evaluadas (ruta × tema) | 48 | **58** | **+10** (todas las rutas dinámicas `:id` cubiertas) |
| Capturas del panel (`web/pruebas-e2e/capturas/`) | 96 PNG (5 rutas `:id` omitidas) | **116 PNG (0 omitidas)** | **+20 PNG** (cobertura total de rutas del panel) |
| Lint a11y panel (`eslint-plugin-jsx-a11y`) | 0 avisos | **0 avisos** | En verde |
| Lint a11y app (`eslint-plugin-react-native-a11y`, producción) | 2 avisos | **0 avisos** | **−2 (−100%)** |
| Capturas de la app (Maestro en Android USB) | Bloqueada en arranque `expo-dev-client` | **Pendiente: requiere build `preview`** | Flujos actualizados con `openLink` + `extendedWaitUntil` + `camera: deny` (RN-27) y documentados en `frontend/README.md` (`adb reverse` y build `preview`). |

---

## 2. Verificación de hallazgos resueltos en E4B.S

### Bloqueantes resueltos (7 de 7)

| ID | Hallazgo | Corrección aplicada | Verificación |
| --- | --- | --- | --- |
| B-01 | Velo crema sobre foto en `/iniciar-sesion` modo oscuro | `web/src/componentes/marco-acceso.tsx`: `bg-velo` y `from-velo/75 via-velo/25` | Captura `iniciar-sesion-escritorio-oscuro.png` verificada visualmente + `contraste-oscuro.prueba.tsx` |
| B-02 | Botón `destructive` ilegible (2.5:1) y competencia visual en `/perfil` | Nuevo token `colorSobreError` (`#F4EFE6` claro / `#161512` oscuro) en `identidad-visual.md §2`, `web/src/tema/` y `frontend/src/tema/colores.ts`; `Button destructive` usa `text-sobre-error`; disparador «Eliminar mi cuenta» en `/perfil` cambiado a `outline` con borde/texto `error` | `perfil-escritorio-oscuro.png` + `axe-core` 0 violaciones + `contraste-oscuro.prueba.tsx` |
| B-03 | Enlaces chicos en `text-texto-primario` sobre `<Card>` oscuro (4.2:1) en 6 rutas | Cambiados a `text-tinta underline` (§2) en `iniciar-sesion`, `registro`, `recuperar-clave`, `casilla-terminos`, `paginas-legales`, `accion-cuenta` | 0 violaciones `color-contrast` en las 58 evaluaciones `axe-core` |
| B-04 | `aria-label` prohibido en `<div>` sin rol en `/perfil` | `web/src/pantallas/editar-perfil.tsx`: agregado `role="img"` | 0 violaciones `aria-prohibited-attr` en claro y oscuro |
| B-05 | Token inexistente `primario-texto` en `selector-fecha.tsx` | Corregido a `text-sobre-primario` y `bg-sobre-primario` | `contraste-oscuro.prueba.tsx` + `selector-fecha.prueba.tsx` |
| B-06 | `text-primario` usado en textos/enlaces sobre tarjetas oscuras | Corregido en `cita-contenido`, `horarios-citas`, `cierres-choque`, `cierres-fila` (`Editar` en `text-tinta underline`, `Quitar` en `text-error`) y `cierres-pendientes` | `agenda-cita-detalle-escritorio-oscuro.png` + `axe-core` 0 violaciones |
| B-07 | Avisos `react-native-a11y` en `casilla-terminos.tsx` y `deslizador-antes-despues.tsx` | `accessibilityRole="checkbox"`, `accessibilityLabel` y `accessibilityState` en `casilla-terminos.tsx`; `accessibilityValue={{ text }}` sin mezcla numérica en `deslizador-antes-despues.tsx` | `npm run lint` en `frontend/`: 0 errores, 0 avisos `react-native-a11y` |

### Importantes y herramienta resueltos

- **I-01 (`wordmark-barlis.tsx`):** el corte del wordmark usa `var(--color-texto-primario)` (`#9E2A2B` claro / `#D9544F` oscuro), alineado con `identidad-visual.md §5`.
- **I-02 (`<CorteDiagonal>` fuera de sus 3 usos, §6):** retirado de `frontend/app/legal/[documento].tsx` y `frontend/src/asesor/pantalla-asesor.tsx`. Quedan exactamente los 3 usos permitidos por `identidad-visual.md §6` (detalle de barbería, confirmación «Cita lista» y pantalla de carga).
- **I-03 (áreas táctiles < 48 dp en app):** añadido `hitSlop` para garantizar área efectiva ≥ 48×48 dp sin alterar el tamaño visual en `barberias/[id]/index.tsx`, `fila-barbero.tsx` y `trabajos.tsx`.
- **I-04 (botón destructivo en `trabajos.tsx`):** `boton-confirmar-borrar-foto` usa `tipo="peligro"` (`colorError` sobre superficie, contraste 6.2:1 en oscuro y 5.1:1 en claro).
- **I-05 / T8.78 (detalles visuales del panel):** eliminado el doble borde `<Card>` + `<Table>` vía regla global en `web/src/tema/estilos.css` (verificado en `servicios-escritorio-claro.png`); unificado el formato de moneda USD (`$8.00` / `$2.00`) en `reglas-esquema.ts` (verificado en `reglas-escritorio-claro.png`); reemplazados los 39 `ring-[3px]` por `ring-3` y `border-[1.5px]` en `chip.tsx` por `border`.
- **I-06 / T8.80 (textos y tokens numéricos):** `texto-fuera-de-textos` bajó a **0** (3 literales movidos en `web/src/textos/index.ts` y `pistaCorreo` en `frontend/src/textos/index.ts`); migrados los 5 números sueltos con token exacto en `frontend/`.
- **T8.81 (herramienta de auditoría):**
  - `web/pruebas-e2e/capturas.mjs` consulta siempre `GET /usuarios/yo`, lee `m.barberia.id`, `membresiaId` en personal y pasa `desde`/`hasta` en `/citas`, logrando **116 PNG y 58 análisis `axe-core` con 0 rutas omitidas y 0 violaciones**.
  - Versiones exactas fijadas (sin `^`) en `web/package.json` y `frontend/package.json` (y sus `package-lock.json`).
  - Flujos Maestro actualizados con respaldo `openLink`, `extendedWaitUntil` y `camera: deny` (RN-27), y documentados en `frontend/README.md` (`adb reverse` y recomendación de build `preview`).

---

## 3. Hallazgos remanentes (diferidos a propósito)

1. **Capturas de la app móvil (Maestro):** **pendiente: requiere build `preview`** (`npx eas-cli@latest build --profile preview --platform android`), ya que con `expo-dev-client` el arranque depende de la descarga del bundle desde Metro y el diálogo inicial del Developer Menu.
2. **23 números sueltos en estilos de `frontend/` sin token exacto en `src/tema/`:** `gap: 2` (11 usos), `gap: 1` (1), `paddingVertical: 1/2/3` (4), `borderRadius: 1/3/6` (3) y `lineHeight: 15/16/18/21` (4). Se listan completos en la descripción del PR de `barberly-movil` para decidir si se incorporan micro-tokens a `identidad-visual.md` o se registran como excepciones.
3. **3 valores arbitrarios de layout en `web/`:** `size-[18px]` (`acceso-google.tsx:19`, ícono SVG oficial de Google), `lg:pl-[11.75rem]` (`horarios-fila.tsx:155`) y `lg:grid-cols-[1fr_320px]` (`reglas.tsx:418`), anotados en el PR de `barberly-panel`.
4. **Áreas táctiles en `web/` (`min-h-11` = 44 px, cumple WCAG 2.5.8 ≥ 24 px y guías iOS/web ≥ 44 px):** `agenda-semana.tsx:87` y `cita-contenido.tsx:119`.
