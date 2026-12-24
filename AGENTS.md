# AGENTS.md — Barberly (API)

Barberly: citas para barberías con asesor de estilo por IA. Este repositorio es `barberly-api`: la API (monolito modular en Express) y la documentación del proyecto en `docs/`.
Hay tres repositorios (D-11), clonados en la carpeta de trabajo `Barberly/` como `api/` (este), `frontend/` (`barberly-movil`, app de clientes y barberos) y `web/` (`barberly-panel`, panel web del propietario, D-10). La app y el panel leen la documentación en `../api/docs/`. El espacio de trabajo multi-repositorio vive en `Barberly/CLAUDE.md` (D-27, D-78).
`src/compartido/contrato.ts` es el contrato común: la app y el panel guardan una copia; si cambia, se copia en la misma funcionalidad.
Fuente de verdad: `docs/DERCAS.md` + `docs/decisiones.md`; si se contradicen, gana la decisión más reciente. Si difieren de este archivo, ganan ellos: avisa, no improvises.

## Stack (fijo: no cambies de librería sin preguntar)

- API: Node.js LTS, Express, TypeScript estricto, Zod, Prisma con PostgreSQL 17+ (`@prisma/adapter-pg`, D-19), JWT, `bcryptjs`, `pg-boss` para trabajos (D-22), Vitest + Supertest.
- App (`barberly-movil`): React Native, Expo Router, TanStack Query, React Hook Form + Zod, Luxon, expo-secure-store, Reanimated, expo-haptics, expo-notifications, jest-expo.
- Panel (`barberly-panel`, D-10): React + Vite, React Router, TanStack Query, React Hook Form + Zod, Luxon, Tailwind + shadcn/ui (D-26), Vitest + Testing Library; sesión según D-12.
- Servicios externos detrás de interfaces propias: `ProveedorAsesorEstilo` (D-23), `PasarelaPagos` (D-24), `EnvioNotificaciones` (D-21), `EnvioCorreo` (D-01), `AlmacenArchivos` (§8.7).
- ESLint y Prettier. Sin microservicios. Toda dependencia nueva se justifica en el PR.

## Nombres

- Lo propio va en español sin tildes ni ñ: modelos, tablas, campos, enums, rutas, JSON, errores, módulos, carpetas, archivos, funciones, variables, tipos y pruebas.
- En inglés solo lo que impone la tecnología: palabras reservadas, librerías y sus APIs, métodos y cabeceras HTTP, `id`, términos técnicos (`token`, `hash`, `webhook`, `JWT`) y archivos estándar.
- Modelos `PascalCase`; campos y variables `camelCase`; enums y errores `MAYUSCULAS`; rutas y archivos en minúsculas con guiones.
- Claves foráneas en `Id`; fechas con hora en `En`; booleanos sin prefijo inglés (`activo`).

## Flujo SDD

1. Lee `docs/especificaciones/<modulo>.md` y lo que referencia.
2. Si cambia el comportamiento, actualiza antes la especificación.
3. Presenta un plan de 5 a 8 líneas por funcionalidad (no por tarea) y espera OK (D-27).
4. Tareas pequeñas, una rama por tarea, un PR por funcionalidad; no refactorices fuera del alcance.
5. Dudas menores: decide lo más simple y déjalo anotado en el PR; solo las que cambian reglas de negocio pasan por `/decidir`.
6. Pruebas desde los criterios de aceptación.
7. Cita los códigos RN/AUT en commits y pruebas.

### Verificación y entrega

- Durante el trabajo, corre `npm run lint`, `npm run typecheck` y solo las pruebas relacionadas con los archivos tocados. Usa `npx vitest related --run src/ruta/archivo.ts` o el archivo de prueba concreto con `npm test -- src/ruta/archivo.prueba.ts`.
- Nunca dos suites a la vez (tampoco en dos repositorios o dos sesiones), ni lint o typecheck en paralelo con las pruebas: la memoria no alcanza.
- Para cambios solo en `docs/**` o `*.md`, basta `npx prettier --check --ignore-unknown -- <archivos cambiados>`. Revisa solo los archivos existentes, respeta las exclusiones del proyecto y omite la suite de pruebas.
- Para los demás cambios, ejecuta `bash .claude/skills/verificar/scripts/verificar.sh` una sola vez al final, antes del push. Repite la suite completa solo si algo falla.
- Publica, abre o actualiza el PR, informa y termina. El usuario revisa el CI exigido por la protección de `main` antes de fusionarlo.

## Tareas y Git

- Si la tarea no está en `docs/hoja-de-ruta.md`, primero se agrega.
- Git es automático (D-29): Claude crea la rama de la funcionalidad y la de cada tarea, hace el commit de cada tarea tras las comprobaciones del flujo y con `revisor-seguridad` sin Bloqueantes, la une a su funcionalidad con `--no-ff`, publica la rama y abre el PR con `gh pr create`.
- El usuario aprueba el plan, prueba en el teléfono, revisa el PR y lo fusiona en GitHub con el CI en verde. Claude nunca fusiona un PR.
- Nunca commit ni merge en `main`, nunca push a `main` ni con `--force`: lo bloquea el hook `proteger`.
- Programa la sesión principal con las skills, incluidas las pruebas; los subagentes (`revisor-seguridad`, `Explore`) no crean ramas ni hacen commit o push (D-78).

## Comandos

- `npm install` en la raíz. Base local: `docker compose up -d` o PostgreSQL instalado (ver README).
- `npm run dev` · `npm run lint` · `npm run typecheck` · `npm run test` · `npm run seed` · `npm run formato`.
- `npx prisma migrate dev` · `npx prisma migrate deploy` (producción).

## Referencias

- `docs/reglas.md` (RN) · `docs/errores.md` · `docs/decisiones.md` · `docs/especificaciones/` · `docs/especificaciones/preparacion.md` (Fase 0).
- `docs/flujo-de-trabajo.md` (roles, ramas, commits y PR) · `docs/hoja-de-ruta.md` (tareas, ramas y estado: solo la fila de la tarea, nunca completa).
- `docs/identidad-visual.md` (tokens; enlace a Figma) · `docs/pantallas.md` (pantalla → nodo, ruta y endpoints).
- `docs/DERCAS.md`: solo la sección puntual, nunca completo.

## Reglas no negociables

- Reglas de negocio: el backend las aplica siempre; ver `docs/reglas.md`.
- Reservas: transacción con bloqueo y restricción `ex_citas_barbero_sin_cruce` de respaldo; ver skill `reservas-concurrencia`.
- Disponibilidad: cálculo en el backend; ver skill `disponibilidad-horarios`.
- Seguridad: aislamiento por barbería, recurso ajeno → 404; ver skill `multi-tenencia-seguridad`.
- API: lógica solo en `servicio.ts`; ver skill `arquitectura-api`.
- Datos: UUID, `Decimal`, `timestamptz` en UTC y borrado lógico; ver skill `prisma-postgresql`.
- Imágenes: ver skill `almacen-archivos`.
- Pruebas: cada regla y endpoint, también con otra barbería; ver skill `pruebas-api`.
- App y panel web: solo hablan con la API y viven en sus repositorios; la app no tiene pantallas de propietario (D-10).

## Hecho significa

Cumple su HU · pruebas pasan · `lint` y `typecheck` limpios · `documentacion.ts`, Bruno y README del módulo actualizados.

## No hacer

- Nombrar en inglés algo propio.
- Saltarse la validación de reservas "porque la app ya valida".
- Incumplir RN-27 (foto del rostro); ver skill `multi-tenencia-seguridad`.
- Exponer correos de otros usuarios o datos entre barberías.
- Usar `float` para dinero o fechas locales en BD.
- Hacer cobros reales: la pasarela solo en modo de prueba (D-24).
- Guardar o registrar en logs la foto del rostro o la imagen de "Pruébatelo" (RN-27, D-23).
- Inventar endpoints, campos o errores: usa DERCAS §9, §10 y Anexo B, o pregunta.
