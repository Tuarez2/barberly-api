# Barlis — API

> Nombre comercial: **Barlis** (D-79). Los nombres internos (repositorios `barberly-*`, carpeta `Barberly/`, paquetes, claves de almacenamiento y variables) no cambian.

API de Barlis (citas para barberías con asesor de estilo por IA), hecha con Express, Prisma y PostgreSQL (D-19). La documentación del proyecto vive en `docs/` (DERCAS, decisiones, reglas, errores, especificaciones, pantallas y hoja de ruta).

Los tres repositorios de Barlis (D-11) se clonan en la misma carpeta `Barberly/`:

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

- **Base y seguridad:** `DATABASE_URL`, `JWT_SECRETO` (mínimo 32 caracteres), `ORIGENES_CORS` (lista exacta de orígenes permitidos sin comodín; incluye `http://localhost:5173` para el panel web), `TOKEN_PANEL_INACTIVIDAD_HORAS` (12 por defecto), `TOKEN_PANEL_MAXIMO_DIAS` (7 por defecto) y `ALMACEN_TIPO` (`local`, `memoria` o `s3`).
- **Cookie de sesión del panel (D-149):** en desarrollo local, el panel y la API deben abrirse con el **mismo nombre de host** (`localhost` con `localhost`; si uno usa una IP y el otro `localhost`, la cookie `SameSite=Strict` no viaja). En producción, ambos deben compartir el mismo dominio principal bajo HTTPS (por ejemplo `panel.midominio` y `api.midominio`).
- **Asesor de estilo con IA:** `IA_PROVEEDOR` (`simulado` sin red o `gemini` real) y `GEMINI_*` (`GEMINI_API_KEY`, `GEMINI_MODELO`, `GEMINI_MODELO_RESPALDO` opcional y `GEMINI_MODELO_IMAGEN` para «Pruébatelo»). Límites (D-102): `IA_LIMITE_ANALISIS_DIARIO` (tope antiabuso de 5 análisis al día, invisible para el cliente), `IA_LIMITE_PRUEBATELO_MENSUAL` (6 simulaciones al mes, manuales o automáticas) e `IA_CONSENTIMIENTO_VIGENTE_DESDE` (un consentimiento anterior se vuelve a pedir). Para la simulación se recomienda `GEMINI_MODELO_IMAGEN=gemini-nano-banana-2.1` (D-133), que es el que usa el código si no se define; si tu archivo de variables fija otro, manda ese. La API no le pide razonamiento: queda el nivel por defecto del modelo. Cada llamada terminada al proveedor deja el log `ia_uso` (operación, modelo y `promptTokenCount`, `candidatesTokenCount` y `thoughtsTokenCount`) para vigilar el costo, sin foto, sin texto de la respuesta y sin datos personales (RN-IA-B); el análisis pide `mediaResolution` MEDIUM y razonamiento bajo (`thinkingLevel` LOW solo en modelos 3.x).
- **Banderas de funcionalidad:** `BANDERAS_ACTIVAS=pruebatelo` para habilitar «Pruébatelo» en desarrollo sin PostHog.
- **Avisos push y semillas:** `ENVIO_PUSH`, `EXPO_ACCESS_TOKEN`, `SEMILLA_CORREO_PROPIETARIO`, `SEMILLA_CORREO_BARBERO`, `SEMILLA_CORREOS_PROPIETARIOS`, `SEMILLA_CORREOS_BARBEROS`, `SEMILLA_CORREOS_CLIENTES` y `GOOGLE_APPLICATION_CREDENTIALS` (solo para `semilla:firebase`, fuera de `Barberly/`).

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

### Semilla de demostración

Deja la base local lista para probar todo el sistema (D-132): 9 barberías, unas 1.200 citas alrededor de la semana actual y una cuenta para cada caso. Borra lo que haya en la base y en `almacen`, así que copia ambos antes.

```bash
npm run semilla:demo
```

La guía [docs/semilla-demo.md](docs/semilla-demo.md) tiene las variables necesarias, el orden completo de comandos, cómo restaurar la copia y qué probar con cada cuenta.

### Cuentas demo en Firebase (`semilla:firebase`)

Como el acceso es solo por Firebase con correo verificado (D-40), **las cuentas `@barberly.test` sembradas por `semilla:demo` solo pueden iniciar sesión después de ejecutar `npm run semilla:firebase`**:

1. Descarga una clave privada JSON de cuenta de servicio desde **Firebase Console → Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada**.
2. Guarda ese archivo **fuera** de la carpeta `Barberly/` y fuera de cualquier repositorio git (por ejemplo `~/.config/barberly/firebase-sa.json`). Nunca lo pegues ni lo subas a git: el script se niega a correr si el archivo está dentro de `Barberly/` o de cualquier repo.
3. Exporta la ruta y sincroniza solo las cuentas `@barberly.test`:

```bash
export GOOGLE_APPLICATION_CREDENTIALS="$HOME/.config/barberly/firebase-sa.json"
npm run semilla:firebase
```

- Si vuelves a ejecutar `npm run semilla:demo`, las cuentas que ya estaban en Firebase se enlazan solas por correo. Corre `npm run semilla:firebase` otra vez para crear las que falten, o si usaste `--borrar` o cambió `CLAVE_PRUEBA`.
- **Limpieza después de la presentación:** para eliminar de Firebase exclusivamente las cuentas `@barberly.test` (pide escribir `BORRAR` para confirmar, salvo que pases también `--si`):

```bash
npm run semilla:firebase -- --borrar
```

Documentación OpenAPI en `GET /api/v1/documentacion` y colección Bruno en `bruno/`.

## Verificación

Desde la carpeta raíz `Barberly/`:

```bash
bash .claude/scripts/verificar.sh api
```

También puedes correr en `api/`: `npm run formato && npx prettier --check .`, `npm run lint`, `npm run typecheck` y `npm run test` (usa la base `barberly_prueba`).

## Prueba real de cortes (`evaluar:cortes`, D-130)

Herramienta **local** para ver cómo quedan los cortes del diccionario sobre una foto real, con el mismo proveedor, las mismas instrucciones y la misma resolución de foto que la app. No toca la base de datos ni los límites.

**La herramienta no recorta.** La app recorta a cabeza y hombros antes de subir la foto (D-133), así que con una foto de medio cuerpo los resultados no serán iguales. Pásale fotos **ya recortadas** a cabeza y hombros (3:4), por ejemplo desde el editor de fotos del teléfono.

> RN-27 protege las fotos de los clientes en la app: nunca se guardan. Este comando sí deja la foto y los resultados en tu computador, así que úsalo **solo con fotos tuyas o de alguien que te dio permiso**, y bórralas al terminar.

Escríbelo siempre con `-s --logs-max=0`: sin eso, `npm` repite la ruta de la foto en la consola y la guarda en `~/.npm/_logs`.

Necesita `IA_PROVEEDOR=gemini` y `GEMINI_API_KEY` en tu archivo de variables, con un proyecto de Google con facturación activa (D-39). Desde `api/`:

```bash
# Sin --confirmar no llama a nadie: muestra modelo, cortes y número de llamadas.
npm run -s --logs-max=0 evaluar:cortes -- --foto ~/Imágenes/yo.jpg --grupo corto
# Genera las imágenes (cada una es una llamada de pago).
npm run -s --logs-max=0 evaluar:cortes -- --foto ~/Imágenes/yo.jpg --grupo corto --confirmar
```

| Opción                        | Qué hace                                                                           |
| ----------------------------- | ---------------------------------------------------------------------------------- |
| `--foto <ruta>`               | Foto de frente, JPEG o PNG (obligatoria)                                           |
| `--perfil <ruta>`             | Foto de perfil: cada corte usa la vista del diccionario, como en la app (D-131)    |
| `--vista frente\|perfil`      | Fuerza una vista para todos los cortes (`perfil` pide `--perfil`)                  |
| `--cortes a,b,c`              | Códigos del diccionario; solo los `recomendar`, máximo 12                          |
| `--grupo corto\|medio\|largo` | Los de `pruebaInicial`, según el largo que **ya tiene** la persona de la foto      |
| `--analisis`                  | Una llamada de análisis: rasgos, corte que ya lleva, candidatas y hasta 3 elegidos |
| `--cabello <tipo>`            | `liso`, `ondulado`, `rizado` o `afro`; sin esto, el que vea `--analisis`           |
| `--modelo-imagen <nombre>`    | Otro modelo de imagen (`…-image` o `gemini-nano-banana-…`) solo en esa ejecución   |
| `--razonamiento <nivel>`      | `minimo` o `alto` para el modelo de imagen; sin esto no se pide (D-133)            |
| `--confirmar`                 | Hace las llamadas                                                                  |

Genera una imagen por corte, de una en una, sin reintentos y con 60 s por llamada. Si una falla sigue con las demás; con cuota agotada o clave no válida se detiene. Si Google rechaza la solicitud con `--razonamiento` (400), la tanda se salta como «variante saltada» y el comando termina sin error. Deja en `~/Escritorio/Barberly/evaluacion-cortes/{fecha-hora}/`, fuera de los repositorios, las fotos, `informe.html` (ábrelo en el navegador, marca los criterios y usa «Copiar resumen») y `resultados.json`. Se niega a correr con `NODE_ENV=production`.

**Borrar al terminar** las fotos y resultados, y también la foto de origen:

```bash
rm -rf ~/Escritorio/Barberly/evaluacion-cortes
```

## Administración de suscripciones en el servidor

Desde la carpeta `api` del despliegue, ejecuta el comando con el mismo entorno de la API y sus dependencias instaladas. En un despliegue con contenedor, abre una sesión en la instancia de la API y ejecuta el comando allí. La conexión disponible debe ser la de ese despliegue. Aplica primero las migraciones con `npx prisma migrate deploy`. El comando requiere acceso al servidor y a su base de datos.

Los cambios se simulan por defecto y se muestran con su estado anterior y posterior. Agrega `--confirmar` para aplicarlos y escribir la auditoría en la misma transacción. Indica siempre `--operador` y `--motivo`. Puedes repetir `--barberia UUID` para operar sobre varios IDs. `--demo` selecciona las barberías de la semilla demo por nombre y dirección.

```sh
npm run admin:suscripcion -- extender --demo --hasta 2027-02-28 --operador tuarez --motivo "Prueba hasta la defensa"
npm run admin:suscripcion -- extender --demo --hasta 2027-02-28 --operador tuarez --motivo "Prueba hasta la defensa" --confirmar
npm run admin:suscripcion -- activar --barberia UUID --plan PRO --operador operador --motivo "Activación manual autorizada" --confirmar
npm run admin:suscripcion -- cambiar-plan --barberia UUID --plan BASICO --barbero ID_PERFIL_1 --barbero ID_PERFIL_2 --operador operador --motivo "Cambio solicitado por el propietario" --confirmar
```

`--hasta` incluye el día indicado en la zona de cada barbería. `--barbero` identifica el perfil que seguirá atendiendo y se puede repetir. El pago simulado no usa la cuenta de anticipo de la barbería y solo está disponible fuera de producción. Configura los precios con `SUSCRIPCION_PRECIO_BASICO` y `SUSCRIPCION_PRECIO_PRO`, y los plazos de las nuevas pruebas con `SUSCRIPCION_DIAS_PRUEBA` y `SUSCRIPCION_DIAS_GRACIA`.
