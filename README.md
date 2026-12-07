# Barberly — API

API de Barberly (citas para barberías con asesor de estilo por IA), hecha con Express, Prisma y PostgreSQL (D-19). La documentación del proyecto vive en `docs/` (DERCAS, decisiones, reglas, errores, especificaciones, pantallas y hoja de ruta).

Los tres repositorios de Barberly (D-11) se clonan en la misma carpeta `Barberly/`:

- `api/` (`barberly-api`): este repositorio.
- `frontend/` (`barberly-movil`): app Expo para clientes y barberos.
- `web/` (`barberly-panel`): panel web del propietario (D-10).

`src/compartido/contrato.ts` es el contrato común; la app y el panel guardan una copia idéntica.

## Requisitos

- Node.js 26 (`nvm use` lee `.nvmrc`).
- PostgreSQL 17 o superior en local (o Docker con `compose.yaml`).

## Instalación

```bash
nvm use
npm install
cp .env.example .env
cp .env.prueba.example .env.prueba
```

Base de datos local (elige una opción):

- **Script automático (Linux Mint):** `bash scripts/crear-base-local.sh` (crea usuario y bases, migra y siembra).
- **Docker:** `docker compose up -d` (levanta PostgreSQL 17 con `barberly` y `barberly_prueba`).
- **PostgreSQL manual:** crea un usuario con `CREATEDB` y las bases `barberly` y `barberly_prueba`.

## Variables de entorno

Todas las variables (obligatorias y opcionales) están documentadas en `.env.example` (y `.env.prueba.example` para pruebas). En particular:

- **Base y seguridad:** `DATABASE_URL`, `JWT_SECRETO` (mínimo 32 caracteres), `ORIGENES_CORS` (incluye `http://localhost:5173` para el panel web), `ALMACEN_TIPO` (`local`, `memoria` o `s3`).
- **Asesor de estilo con IA:** `IA_PROVEEDOR` (`simulado` sin red o `gemini` real) y `GEMINI_*` (`GEMINI_API_KEY`, `GEMINI_MODELO`, `GEMINI_MODELO_RESPALDO` opcional y `GEMINI_MODELO_IMAGEN` para «Pruébatelo»).
- **Banderas de funcionalidad:** `BANDERAS_ACTIVAS=pruebatelo` para habilitar «Pruébatelo» en desarrollo sin PostHog.
- **Avisos push y semillas:** `ENVIO_PUSH`, `EXPO_ACCESS_TOKEN`, `SEMILLA_CORREO_PROPIETARIO`, `SEMILLA_CORREO_BARBERO`, `SEMILLA_CORREOS_PROPIETARIOS` y `SEMILLA_CORREOS_BARBEROS`.

## Migración, semilla y arranque

```bash
npx prisma migrate deploy
npm run seed
npm run dev   # API en http://localhost:3000/api/v1
```

Para entrar a la barbería sembrada con cuentas reales de Firebase (D-40), pasa los correos al sembrar (idempotente):

```bash
SEMILLA_CORREO_PROPIETARIO=propietario@correo.com SEMILLA_CORREO_BARBERO=barbero@correo.com npm run seed
```

### Semilla de demostración (presentación)

Para cargar un escenario completo de presentación (5 barberías en Ecuador, servicios, barberos, portafolios, citas pasadas/hoy/futuras, pagos, reseñas, bloqueos, lista de espera, notificaciones, favoritos y clientes que no vuelven), reinicia la base local y corre `semilla:demo`:

```bash
npx prisma migrate reset --skip-seed
npm run semilla:demo
```

- **Fechas relativas:** todas las citas, bloqueos, reseñas y fechas de lista de espera se calculan de forma relativa al momento en que ejecutas `npm run semilla:demo` (zona `America/Guayaquil`). Conviene ejecutarla el mismo día de la presentación.
- **Vincular tus cuentas de Firebase:** pon tus correos (separados por comas) en `SEMILLA_CORREOS_PROPIETARIOS` y/o `SEMILLA_CORREOS_BARBEROS` **antes** de correr `npm run semilla:demo`. Al iniciar sesión con Firebase con ese correo verificado, tu cuenta quedará enlazada automáticamente a su barbería.
- **Imágenes:** genera JPEG de 1024 px con `sharp` sin internet y limpia primero el almacén local para no acumular huérfanas. Si prefieres fotos reales con licencia libre, sigue `prisma/semilla-imagenes/README.md`.

Documentación OpenAPI en `GET /api/v1/documentacion` y colección Bruno en `bruno/`.

## Verificación

Desde la carpeta raíz `Barberly/`:

```bash
bash .claude/scripts/verificar.sh api
```

También puedes correr en `api/`: `npm run formato && npx prettier --check .`, `npm run lint`, `npm run typecheck` y `npm run test` (usa la base `barberly_prueba`).
