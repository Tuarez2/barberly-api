# Especificación: asesor

## Propósito
Analizar en memoria la foto del rostro del cliente con inteligencia artificial para recomendar hasta 3 cortes de cabello, con consentimiento explícito, límite diario y opción «Pruébatelo» (T5.1, T5.10; D-23, D-34 a D-39, D-48 a D-50).

El asesor es **mixto** (D-48):
- **Desde la app (sin barbería):** analiza la foto y recomienda hasta 3 estilos de la lista fija de D-49 (`ESTILOS_CORTE`), con nombre, descripción y motivo personalizado. Desde cada estilo ofrece **«Pruébatelo»** y **«Dónde hacértelo»** (barberías publicadas que ofrecen ese estilo) para saltar directo a la reserva con el servicio ya elegido.
- **Desde una barbería:** analiza la foto contra el catálogo activo de esa barbería y recomienda hasta 3 de sus servicios con precio, duración, barberos y reserva con un toque (IA-05, RES-13).

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| IA-01 | Consentimiento explícito antes de la primera consulta; se puede dar y retirar | Debe |
| IA-02 | Foto por selfie o galería con guía de encuadre: solo app; la API recibe un archivo | Debe |
| IA-03 | Analizar la foto: forma del rostro, tipo y largo del cabello, notas | Debe |
| IA-04 (D-48, D-49) | Sin barbería: hasta 3 estilos de la lista fija `ESTILOS_CORTE` con nombre, descripción y motivo personalizado, más «Dónde hacértelo» por estilo. Desde una barbería: hasta 3 servicios activos de esa barbería con motivo, precio, duración y barberos | Debe |
| IA-05, RES-13 (D-37, D-48) | Reservar una recomendación: desde una barbería o desde «Dónde hacértelo», la app abre la reserva con barbería y servicio elegidos y `POST /citas` acepta `consultaEstiloId` opcional (en cualquier barbería si la consulta fue sin barbería) | Debe |
| IA-06, AGE-12 | Foto de referencia y ficha para el barbero: especificado con RES-14 (D-38, D-43) en `agenda.md` | Debe |
| IA-07 | Contador de análisis y pruebas restantes del mes, también en `GET /usuarios/yo` (D-35, D-76) | Debe |
| IA-10 (D-36, D-50) | «Pruébatelo»: imagen simulada en memoria, aviso «simulación», límite propio de 2 al mes (D-76) y detrás de bandera `pruebatelo`. Único endpoint `POST /asesor-estilo/pruebatelo` que acepta un estilo de la lista fija (en el flujo desde barbería, la app envía la primera etiqueta de `etiquetasEstilo` del servicio y oculta el botón si el servicio no tiene etiquetas) | Debería |

## Reglas aplicables
RN-27, RN-28, RN-29, RN-30 y RN-IA-A a RN-IA-C. Ver `docs/reglas.md`. SEG-13 (foto sin logs ni almacén) y SEG-14 (límite 5 MB, JPEG o PNG verificado por contenido). Cualquier usuario autenticado actúa como cliente (D-10, D-31). Privacidad del proveedor: D-39.

## Modelo
Referencia: DERCAS §9.2 (`Usuario.consentimientoIaEn`, `ConsultaEstilo`), D-36 (`UsoPruebatelo`) y D-48 a D-50.

- **Lista fija de estilos (`ESTILOS_CORTE`, D-49):** vive en `src/compartido/contrato.ts` (copiada a app y panel). Son 18 estilos con `{ codigo, nombre, descripcion }` en español (`fade`, `fade-bajo`, `fade-alto`, `taper`, `undercut`, `buzz-cut`, `pompadour`, `quiff`, `crew-cut`, `french-crop`, `side-part`, `slick-back`, `mohicano`, `cesar`, `flat-top`, `mullet`, `texturizado`, `afro-natural`). `Servicio.etiquetasEstilo` solo admite códigos de esa lista (T2.3, T2.10), y la IA sin barbería solo puede recomendar códigos de esa lista.
- **`ConsultaEstilo` (D-48):** `id`, `usuarioId`, `barberiaId` (**opcional / nullable** desde T5.11: nulo cuando la consulta viene de `POST /asesor-estilo`; con UUID cuando viene de `POST /barberias/:id/asesor-estilo`), `rasgos` (jsonb), `recomendaciones` (jsonb: `[{ codigoEstilo, motivo }]` sin barbería o `[{ servicioId, motivo }]` con barbería), `citaId` (nulo), `creadoEn`, `actualizadoEn`. Nunca guarda la foto ni la imagen de «Pruébatelo».
- **`UsoPruebatelo` (D-36, D-50):** `id`, `usuarioId`, `barberiaId` (opcional / nullable desde T5.11, por compatibilidad con filas previas), `servicioId` (opcional / nullable desde T5.11), `estilo` (`varchar(40)` opcional / nullable desde T5.11: código de `ESTILOS_CORTE` guardado por `POST /asesor-estilo/pruebatelo`), `creadoEn`, `actualizadoEn`. Sin imagen ni rasgos. Una fila por generación terminada; cuenta el límite único de 2 al día por usuario.
- **Interfaz `ProveedorAsesorEstilo` (§8.7, `src/compartido/proveedores-ia/`):**
  - `analizar({ imagen: Buffer, tipoMime, catalogo })`: flujo desde barbería (servicios activos de la barbería).
  - `analizarEstilos({ imagen: Buffer, tipoMime, estilos })`: flujo sin barbería (recibe los 18 estilos de `ESTILOS_CORTE` y devuelve `{ imagenUtil, rasgos, recomendaciones: [{ codigoEstilo, motivo }] }`).
  - `generarPruebatelo({ imagen, tipoMime, servicio })`: acepta el objetivo a simular (`{ id, nombre, descripcion?, etiquetasEstilo? }` o `{ codigo, nombre, descripcion }` del estilo de D-49) y devuelve `{ imagen, tipoMime }`.
  - Implementaciones: `ProveedorGemini` (`IA_PROVEEDOR=gemini`, Gemini Flash + `GEMINI_MODELO_IMAGEN`) y `ProveedorSimulado` (pruebas y desarrollo, determinista: recomienda los primeros 3 estilos o servicios y devuelve una imagen fija).
- **Validación y saneamiento (RN-30, D-49):** la salida del proveedor se valida con Zod estricto (claves extra rechazadas). Fallo del esquema o proveedor, o más de 15 s (`IA_TIEMPO_MAXIMO_MS`): `IA_NO_DISPONIBLE` 503.
  - En `POST /asesor-estilo`: se descartan códigos que no estén en `ESTILOS_CORTE` o repetidos, se recorta a 3 y `motivo` a 200 caracteres; `nombre` y `descripcion` salen siempre de `ESTILOS_CORTE`.
  - En `POST /barberias/:id/asesor-estilo`: se descartan servicios inexistentes, inactivos o repetidos, se recorta a 3 y `motivo` a 200 caracteres.
  - El catálogo, la lista de estilos y la imagen se pasan como datos, nunca como instrucciones.
- **Configuración:** `IA_LIMITE_ANALISIS_MENSUAL` (5, RN-29, D-76), `IA_LIMITE_PRUEBATELO_MENSUAL` (2, D-36, D-76), `IA_TIEMPO_MAXIMO_MS` (15000), `IA_PROVEEDOR`, `GEMINI_API_KEY`, `GEMINI_MODELO`, `GEMINI_MODELO_IMAGEN`, `POSTHOG_API_KEY`, `POSTHOG_HOST`, `BANDERAS_ACTIVAS` (ej. `pruebatelo`); validadas con Zod.
- **Bandera `pruebatelo`:** detrás de la interfaz `Banderas` (PostHog o en memoria con `BANDERAS_ACTIVAS`).
- **Privacidad del proveedor (D-39):** Gemini solo con un plan cuyos términos excluyan usar los datos para entrenar; el aviso de consentimiento (`73:665`) lo informa expresamente.

## Lectura completa del multipart y descarte en memoria (Android + RN-27)
En Android (`OkHttp` / `fetch` de React Native), si el servidor responde un error (`403`, `404`, `422`, `429`) antes de leer el cuerpo `multipart/form-data` y corta la conexión mientras el teléfono sigue subiendo la foto, el cliente recibe un fallo de socket y muestra «Sin conexión» en vez del error real.

Por eso, **en todos los endpoints multipart del asesor** (`POST /asesor-estilo`, `POST /barberias/:id/asesor-estilo` y `POST /asesor-estilo/pruebatelo`):
1. **Renovación previa en la app (T5.12):** antes de construir y subir el `FormData`, la app verifica el vencimiento (`exp`) del `tokenAcceso` en memoria; si falta o vence en menos de 60 segundos, llama primero a `renovarSesion()` (una sola renovación a la vez, D-17). Así evita `401 TOKEN_VENCIDO` a mitad de subida.
2. **Lectura completa en memoria antes de rechazar en la API (T5.11):** tras `autenticar`, el controlador lee el cuerpo multipart completo con `multer.memoryStorage()` (respetando SEG-14: máx. 5 MB, 1 archivo, sin escribir nada a disco ni a `AlmacenArchivos`) **antes** de evaluar las reglas de negocio (bandera, barbería, consentimiento, límite diario, consulta en curso o validez del archivo).
   - Si el cuerpo pasa de 5 MB (o trae campos/archivos de más), el servidor drena el resto del stream entrante sin acumular bytes en RAM **hasta un tope de 10 MB totales** antes de responder `422 DATOS_INVALIDOS`; si el cuerpo sigue más allá de 10 MB, corta la conexión para evitar abuso de ancho de banda.
   - Luego se aplican las comprobaciones en el orden exacto de cada endpoint, devolviendo el código de negocio correcto con el socket intacto.
3. **Descarte garantizado sin almacenamiento (RN-27, RN-IA-B):**
   - La foto nunca toca disco, `AlmacenArchivos`, base de datos, auditoría ni logs (tampoco en errores).
   - Si cualquier comprobación rechaza antes del proveedor, el `Buffer` nunca se envía a la IA.
   - En el bloque `finally` del controlador —tanto en éxito como ante cualquier error— el `Buffer` se pone a ceros (`buffer.fill(0)`) y se sueltan las referencias (`req.file = undefined`, `req.body = undefined`).
   - En la app, los archivos temporales de cámara/galería/compresión se borran en `finally`, y la foto en memoria para «Pruébatelo» (`data:` URI) nunca va a caché ni a disco y se descarta al salir de resultados. Por **D-72**, el cliente puede explícitamente guardar la simulación en su galería (`expo-media-library`, permiso de solo escritura) o llevarla en memoria como foto de referencia preseleccionada al reservar (subida vía `PUT /citas/:id/foto-referencia` con sus reglas de privacidad y borrado a los 7 días de `terminaEn`), borrándose de memoria y de la caché temporal al terminar la reserva o al salir del flujo.

## Varias fotos y límites mensuales (D-76, E4B.K)
- **Fotos:** `POST /asesor-estilo` y `POST /barberias/:id/asesor-estilo` reciben de 1 a 3 archivos en los campos `frente` (obligatorio), `perfil` (recomendado) y `nuca` (opcional), cada uno a lo sumo una vez. Cualquier otro campo de texto o de archivo, un campo repetido o más de 3 archivos → `DATOS_INVALIDOS` 422 (el campo `imagen` ya no se acepta en estas rutas). Cada foto: JPEG o PNG por contenido y máx. 5 MB; el cuerpo se drena hasta 20 MB antes de responder y por encima se corta la conexión. Sin `frente` → `DATOS_INVALIDOS` 422.
- **Proveedor:** `analizar` y `analizarEstilos` reciben `fotos: [{ rol: 'frente' | 'perfil' | 'nuca', imagen, tipoMime }]` (frente primero) y Gemini las envía juntas en una sola consulta, cada una precedida por su rol como dato. Ninguna se guarda ni se registra (RN-27, RN-IA-B) y todas se ponen a ceros en `finally`.
- **Descuento:** una consulta terminada descuenta 1 análisis aunque traiga 2 o 3 fotos (RN-IA-A).
- **Recepción:** hasta 20 MB de cuerpo y 60 s para recibirlo (al vencer se corta la conexión); como mucho 2 lecturas simultáneas por usuario y 10 en total por instancia: la que sobra se drena sin guardar nada y responde `429 DEMASIADAS_SOLICITUDES`.
- **Límites mensuales:** mes calendario de America/Guayaquil (`[día 1 00:00, día 1 del mes siguiente 00:00)` en UTC); `renuevaEn` es el inicio del mes siguiente. `IA_LIMITE_ANALISIS_MENSUAL` (5) suma consultas con y sin barbería; `IA_LIMITE_PRUEBATELO_MENSUAL` (2) cuenta `UsoPruebatelo`.
- **App:** captura guiada frente → perfil («Omitir») → nuca (opcional, sugiere la cámara trasera o la galería), con silueta por pose; cada foto se reduce a ~768 px y se recodifica a JPEG (sin EXIF ni GPS). «Pruébatelo» envía la foto de perfil si existe; si no, la de frente.
- **Criterios:**
  - Dada una consulta con `frente`, `perfil` y `nuca`, responde `200`, el proveedor recibe las 3 con su rol y `consultasRestantes` baja en 1.
  - Dado un campo `imagen`, `otra` o un texto extra, o dos `frente`, responde `422 DATOS_INVALIDOS` sin llamar al proveedor ni descontar.
  - Dadas 5 consultas el 31 de enero a las 23:59 de Guayaquil, la sexta a esa hora responde `429` con `renuevaEn = 2027-02-01T05:00:00.000Z`; el 1 de febrero a las 00:00 de Guayaquil responde `200` y `GET /usuarios/yo` reporta `consultasIaRestantes = 4`.

## Contratos (prefijo `/api/v1`; cualquier usuario autenticado)

### 1. Consentimiento: `PUT /usuarios/yo/consentimiento-ia`
- Cuerpo estricto `{ consentimiento: boolean }` (campo extra → `DATOS_INVALIDOS`).
- Responde `200 { datos: { consentimientoIaEn } }`. `true` guarda ahora (si ya había, conserva la fecha); `false` la pone en nulo. Audita ambos cambios.

### 2. Asesor de la app (sin barbería): `POST /asesor-estilo` (D-48, D-49)
- Entrada (D-76): `multipart/form-data` con los archivos `frente` (obligatorio), `perfil` y `nuca` (opcionales), cada uno JPEG o PNG verificado por bytes mágicos y de máx. 5 MB; ver «Varias fotos y límites mensuales». Texto anterior a D-76: un único campo de archivo `imagen` (JPEG o PNG verificado por bytes mágicos, máx. 5 MB, sin otros campos).
- Orden tras `autenticar` y lectura completa del multipart en memoria:
  1. Consentimiento (`CONSENTIMIENTO_IA_REQUERIDO` 403).
  2. Límite diario (`LIMITE_IA_ALCANZADO` 429 con `detalles.renuevaEn` en ISO UTC; suma consultas con y sin barbería, día calendario `America/Guayaquil`, D-34).
  3. Una consulta a la vez por usuario (`DEMASIADAS_SOLICITUDES` 429, RN-IA-C).
  4. Reconfirmación del límite con la reserva tomada (evita carreras).
  5. Validación del archivo (`DATOS_INVALIDOS` 422 si faltó, excedió 5 MB, hubo campos/archivos extra o los bytes no son JPEG/PNG).
  6. Proveedor (`IMAGEN_NO_VALIDA` 422 si `imagenUtil` es falso; `IA_NO_DISPONIBLE` 503 si falla, devuelve JSON inválido o supera `IA_TIEMPO_MAXIMO_MS`).
- Respuesta `200`:
  ```json
  {
    "datos": {
      "consultaId": "<uuid>",
      "rasgos": {
        "formaRostro": "ovalado",
        "tipoCabello": "ondulado",
        "largoCabello": "medio",
        "notas": "..."
      },
      "sinCoincidencias": false,
      "recomendaciones": [
        {
          "estilo": {
            "codigo": "fade-bajo",
            "nombre": "Fade bajo",
            "descripcion": "Degradado que empieza sobre la oreja"
          },
          "motivo": "Suaviza los laterales y equilibra la proporción del rostro."
        }
      ],
      "consultasRestantes": 4,
      "renuevaEn": "2026-12-05T05:00:00.000Z",
      "pruebateloDisponible": true
    }
  }
  ```
- Se guarda `ConsultaEstilo` con `barberiaId = null` y se descuenta 1 consulta solo si el análisis termina (también cuando `sinCoincidencias` es `true`). `IMAGEN_NO_VALIDA` e `IA_NO_DISPONIBLE` no guardan ni descuentan (RN-IA-A).

### 3. «Dónde hacértelo» por estilo: `GET /asesor-estilo/barberias` (D-48, D-49)
- Parámetros de consulta (esquema estricto; parámetro extra → `DATOS_INVALIDOS` 422):
  - `estilo` (obligatorio): código válido de `ESTILOS_CORTE`. Si falta o no existe en la lista → `DATOS_INVALIDOS` 422.
  - `pagina` (opcional, defecto `1`, entero ≥ 1) y `limite` (opcional, defecto `10`, entero 1 a 50; §10.1).
- Inclusión: solo barberías con `activo = true` y `publicada = true` que tengan **al menos un servicio** con `activo = true`, cuyo `etiquetasEstilo` contenga `estilo` y que esté asignado (`ServicioBarbero`) a **al menos un barbero** con `Membresia.estado = 'ACTIVO'` y `Usuario.activo = true` (D-33).
- Servicio mostrado por barbería: si una barbería tiene varios servicios elegibles para ese estilo, selecciona el de **menor precio** (desempate: menor `duracionMinutos`, luego `nombre` ascendente, luego `id` ascendente). `precioDesde` coincide con el precio de ese servicio (texto decimal con 2 decimales, RN-PAG-A) y `duracionMinutos` es su duración entera.
- Orden de la lista: `precioDesde` ascendente, desempate por `barberia.nombre` ascendente y `barberia.id` ascendente.
- Respuesta `200`:
  ```json
  {
    "datos": [
      {
        "barberia": {
          "id": "<uuid>",
          "nombre": "Barbería Centro",
          "direccion": "Av. 9 de Octubre 100, Guayaquil",
          "urlPortada": "https://... | null",
          "abierta": true
        },
        "servicio": {
          "id": "<uuid>",
          "nombre": "Corte clásico",
          "descripcion": "... | null",
          "precio": "8.00",
          "duracionMinutos": 30
        },
        "precioDesde": "8.00",
        "duracionMinutos": 30
      }
    ],
    "meta": { "pagina": 1, "limite": 10, "total": 1 }
  }
  ```
- Si ninguna barbería publicada ofrece ese estilo: `200 { datos: [], meta: { pagina, limite, total: 0 } }`.
- E4B.G (D-58): `datos[].barberia` comparte `esquemaBarberiaListada` con `GET /barberias` (busqueda.md): además de `id`, `nombre`, `direccion`, `urlPortada` y `abierta`, trae `calificacionPromedio`, `totalResenas`, `esFavorita`, `distanciaKm` (siempre `null`: este endpoint no recibe `lat`/`lng`), `proximoHorarioHoy` (ISO UTC o `null`, solo para la página devuelta) y `precioDesde`. Se llenan reutilizando el mismo constructor de filas del listado; aquí `precioDesde` de la fila de nivel superior sigue siendo el del servicio elegido para el estilo. Criterio: dado `estilo=fade` con una barbería favorita con hueco hoy 15:30 local, la fila trae `esFavorita: true` y `proximoHorarioHoy` en ISO UTC.

### 4. Asesor desde una barbería: `POST /barberias/:id/asesor-estilo` (se conserva, D-48)
- Mismo flujo actual para quien abre el asesor desde el detalle de una barbería (IA-05, RES-13), incorporando la **lectura completa del multipart en memoria antes de rechazar**.
- Orden tras `autenticar` y lectura completa del multipart: barbería publicada y activa (`NO_ENCONTRADO` 404) → consentimiento (`403`) → límite diario (`429`) → consulta en curso (`429`) → reconfirmación de límite → validación del archivo (`422`) → proveedor (`422`, `503`).
- Responde `200 { datos: { consultaId, rasgos, sinCoincidencias, recomendaciones: [{ servicio: { id, nombre, descripcion, precio, duracionMinutos, etiquetasEstilo }, motivo, barberos: [{ id, nombreVisible, urlFoto }] }], consultasRestantes, renuevaEn, pruebateloDisponible } }`.

### 5. «Pruébatelo» por estilo: `POST /asesor-estilo/pruebatelo` (D-50)
- Único endpoint de «Pruébatelo» (se retira `POST /barberias/:id/asesor-estilo/pruebatelo`).
- Entrada: `multipart/form-data` en memoria con `imagen` (mismas reglas de SEG-14) y `estilo` (código válido de `ESTILOS_CORTE`, D-49). Sin otros campos ni archivos.
- Orden tras `autenticar` y lectura completa del multipart en memoria:
  1. Bandera `pruebatelo` apagada para el usuario → `NO_ENCONTRADO` 404 (como si la ruta no existiera).
  2. Campo `estilo` presente y perteneciente a `ESTILOS_CORTE` (`DATOS_INVALIDOS` 422).
  3. Consentimiento (`CONSENTIMIENTO_IA_REQUERIDO` 403).
  4. Límite propio de 2 al mes (`IA_LIMITE_PRUEBATELO_MENSUAL`, mes de D-76; `LIMITE_IA_ALCANZADO` 429 con `detalles.renuevaEn`, sin tocar el límite de 5 consultas).
  5. Validación del archivo (`DATOS_INVALIDOS` 422).
  6. Proveedor (`IA_NO_DISPONIBLE` 503).
- Responde `200 { datos: { imagen: "<base64>", tipoMime, pruebasRestantes, renuevaEn } }`. Solo inserta `UsoPruebatelo` (`estilo`, con `barberiaId = null` y `servicioId = null`) y descuenta si la generación termina.
- **En el flujo desde una barbería (app):** cada servicio recomendado incluye `etiquetasEstilo`; la app envía el primer código de `etiquetasEstilo` a `POST /asesor-estilo/pruebatelo`, y si el servicio no tiene etiquetas de estilo, oculta el botón «Pruébatelo».

### 6. Contador en perfil y vínculo con citas
- `GET /usuarios/yo` mantiene `consultasIaRestantes` y `renuevaEn` (D-35) y agrega `pruebasIaRestantes` (D-76), contando todas las `ConsultaEstilo` y `UsoPruebatelo` del mes del usuario (con y sin barbería).
- `POST /citas` (`consultaEstiloId` opcional, D-37, D-48):
  - Debe pertenecer al usuario autenticado (`usuarioId`).
  - Si `ConsultaEstilo.barberiaId` **no es nulo**, debe coincidir con la barbería de la cita; si es de otra barbería → `NO_ENCONTRADO` 404.
  - Si `ConsultaEstilo.barberiaId` **es nulo** (consulta sin barbería), se acepta en **cualquier** barbería (D-48).
  - Guarda `ConsultaEstilo.citaId` solo si estaba nulo (la consulta conserva su primera cita).

## API
| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| PUT | `/usuarios/yo/consentimiento-ia` | C (Pub, D-31) | 200 |
| POST | `/asesor-estilo` (D-48, D-49) | C (Pub, D-31) | 200 |
| GET | `/asesor-estilo/barberias?estilo=&pagina=&limite=` (D-48, D-49) | C (Pub, D-31) | 200 |
| POST | `/asesor-estilo/pruebatelo` (D-50) | C (Pub, D-31) | 200 |
| POST | `/barberias/:id/asesor-estilo` (flujo desde barbería) | C (Pub, D-31) | 200 |

## Errores
`DATOS_INVALIDOS`, `AUTENTICACION_REQUERIDA`, `TERMINOS_PENDIENTES`, `NO_ENCONTRADO`, `CONSENTIMIENTO_IA_REQUERIDO`, `LIMITE_IA_ALCANZADO`, `IMAGEN_NO_VALIDA`, `IA_NO_DISPONIBLE`, `DEMASIADAS_SOLICITUDES`. Ver `docs/errores.md`. Sin errores nuevos.

## Pantallas
Tomadas de `docs/pantallas.md`. Las variantes son estados de la misma ruta.

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Asesor de la app: inicio/consentimiento (`73:665`), cámara (`58:135`), analizando (`73:791`) y estados (`73:716`, `74:726`, `74:705`, `74:753`) | 73:665, 58:135, 73:791, 73:716, 74:726, 74:705, 74:753 | `(cliente)/(pestanas)/asesor` |
| Recomendaciones de la app (3 estilos de D-49, Pruébatelo con deslizador antes/después y botón «Dónde hacértelo») | 59:139 (adaptada a estilos) | `(cliente)/asesor/recomendaciones` |
| Dónde hacértelo (barberías por estilo, paginada, con servicio, precio desde y duración → reserva paso 2) | sin nodo (componentes App 2.0) | `(cliente)/asesor/donde-hacertelo` |
| Asesor desde una barbería (flujo actual) | 73:665, 58:135, 73:791, 73:716, 74:726, 74:705, 74:753 | `(cliente)/barberias/[id]/asesor` |
| Recomendaciones desde una barbería (flujo actual, reservar con un toque) | 59:139 | `(cliente)/barberias/[id]/asesor/recomendaciones` |
| Retirar consentimiento (hoja) | 75:894 | `(cliente)/(pestanas)/perfil` |

**Flujo principal (pestaña Asesor):** la pestaña `Asesor` de `NavFlotante` abre el asesor **directo**, sin «Elige la barbería».
1. Consentimiento (`73:665`, solo la primera vez o si lo retiró) → muestra contador de consultas restantes del día (`IA-07`).
2. Cámara frontal con guía de encuadre (`58:135`) o galería → renueva el token si vence en < 60 s → comprime a JPEG < 5 MB → animación de análisis (`73:791`) → borra temporales en `finally`.
3. Estados de error/borde: foto no válida (`73:716`), sin coincidencias (`74:705`), límite alcanzado (`74:726`, con hora local de renovación) y no disponible (`74:753`).
4. Resultados (`(cliente)/asesor/recomendaciones`, base `59:139`): rasgos detectados + hasta 3 tarjetas de estilo con nombre, descripción y motivo personalizado. Cada tarjeta ofrece **«Pruébatelo»** (cuando `pruebateloDisponible` es `true`, con `DeslizadorAntesDespues` y aviso «simulación») y **«Dónde hacértelo»**.
5. «Dónde hacértelo» (`(cliente)/asesor/donde-hacertelo`): lista paginada de barberías que ofrecen ese estilo con nombre, dirección, portada, estado abierta/cerrada, servicio sugerido, precio desde y duración. Tocar una barbería abre `(cliente)/barberias/[id]/reserva/barbero` con `servicioId` y `consultaEstiloId` cargados (y descarta la foto en memoria, RN-27).

## Criterios de aceptación
Cada criterio debe poder escribirse como una prueba, con valores concretos.

### Asesor mixto sin barbería (`POST /asesor-estilo`, D-48, D-49)
- **PO-11, HU-IA-01, D-48:** Dado un usuario con consentimiento y `ProveedorSimulado`, cuando hace `POST /asesor-estilo` con un JPEG de 1 MB, entonces responde `200` con 1 a 3 recomendaciones cuyos `estilo.codigo`, `nombre` y `descripcion` pertenecen a `ESTILOS_CORTE`, `consultaId` válido, `consultasRestantes` descontado en 1, `renuevaEn` en ISO UTC, `pruebateloDisponible` booleano, y una fila en `ConsultaEstilo` con `barberiaId = null`.
- **RN-30, D-49:** Dado un proveedor que devuelve un código fuera de `ESTILOS_CORTE`, uno repetido y dos válidos con un motivo de 250 caracteres, cuando consulta `POST /asesor-estilo`, entonces responde solo los 2 válidos en orden con el motivo recortado a 200 caracteres y el `nombre`/`descripcion` oficiales de `ESTILOS_CORTE`; si ninguno es válido, `sinCoincidencias` es `true`, `recomendaciones` es `[]` y la consulta se guarda y descuenta.
- **RN-29, D-34 (límite compartido):** Dado `IA_LIMITE_ANALISIS_MENSUAL = 5`, 3 consultas sin barbería y 2 consultas con barbería el mismo mes de `America/Guayaquil`, cuando intenta la sexta en cualquiera de los dos endpoints, entonces responde `429 LIMITE_IA_ALCANZADO` con `detalles.renuevaEn` sin llamar al proveedor; `GET /usuarios/yo` reporta `consultasIaRestantes = 0`.
- **CU-16 A3 / A4, RN-IA-A:** Dado `imagenUtil = false`, entonces `POST /asesor-estilo` responde `422 IMAGEN_NO_VALIDA` sin guardar ni descontar; dado fallo del proveedor, JSON inválido o timeout > `IA_TIEMPO_MAXIMO_MS`, responde `503 IA_NO_DISPONIBLE` sin guardar ni descontar.
- **RN-IA-C:** Dada una consulta en curso del mismo usuario en `POST /asesor-estilo` o `POST /barberias/:id/asesor-estilo`, cuando llega otra en cualquiera de los dos endpoints, entonces responde `429 DEMASIADAS_SOLICITUDES` y solo se guarda una consulta.

### Lectura completa del multipart y privacidad (`RN-27`, `SEG-13`, `SEG-14`, `PO-14`)
- **Multipart completo antes de rechazar:** Dado un usuario sin consentimiento o con el límite diario agotado que envía un multipart con un JPEG de 1 MB a `POST /asesor-estilo`, `POST /barberias/:id/asesor-estilo` o `POST /asesor-estilo/pruebatelo`, cuando la API procesa la solicitud, entonces **lee el cuerpo multipart completo** antes de responder `403 CONSENTIMIENTO_IA_REQUERIDO` o `429 LIMITE_IA_ALCANZADO`, no llama al proveedor, no escribe en disco ni en `AlmacenArchivos`, y limpia el `Buffer` en memoria.
- **SEG-14 y tope de drenaje (10 MB):** Dado un archivo de 5 MB + 1 byte (y hasta 10 MB totales), un GIF, un PDF con extensión `.jpg`, un campo extra o dos archivos en `POST /asesor-estilo`, entonces drena el cuerpo sin acumular RAM y responde `422 DATOS_INVALIDOS` sin llamar al proveedor; un PNG de 5 MB exactos pasa; si un cuerpo supera 10 MB totales, el servidor corta la conexión sin seguir drenando.
- **PO-14, RN-27, RN-IA-B:** Dada cualquier llamada terminada a `POST /asesor-estilo` o `POST /asesor-estilo/pruebatelo` (con éxito o con error), cuando se inspecciona el sistema, entonces `AlmacenMemoria` está vacío, no hay archivos nuevos en disco, `ConsultaEstilo` y `UsoPruebatelo` no contienen la imagen y los logs capturados no contienen ni sus bytes ni su base64.

### «Dónde hacértelo» (`GET /asesor-estilo/barberias`, D-48, D-49)
- **Filtrado exacto:** Dadas 4 barberías: (A) publicada y activa con servicio activo de estilo `fade` a `$8.00` y otro a `$12.00` ofrecidos por un barbero ACTIVO con usuario activo, (B) publicada con servicio de estilo `fade` a `$6.00` ofrecido solo por un barbero con usuario inactivo (D-33), (C) no publicada con servicio `fade`, y (D) publicada con servicio `fade` a `$10.00` ofrecido por barbero activo; cuando se llama `GET /asesor-estilo/barberias?estilo=fade`, entonces responde `200` con solo `[A, D]` en orden por `precioDesde` ascendente (`A` con `$8.00`, luego `D` con `$10.00`) y `meta.total = 2`.
- **Desempate y paginación:** Dadas 3 barberías elegibles al mismo precio `$8.00`, cuando se pide `pagina=1&limite=2`, entonces devuelve las 2 primeras ordenadas alfabéticamente por `barberia.nombre` con `meta: { pagina: 1, limite: 2, total: 3 }`.
- **Sin resultados:** Dado un estilo válido de `ESTILOS_CORTE` que ninguna barbería publicada ofrece, entonces responde `200 { datos: [], meta: { pagina: 1, limite: 10, total: 0 } }`.
- **Validación:** Dado `estilo` ausente, un código fuera de `ESTILOS_CORTE`, `limite=51` o un parámetro extra, entonces responde `422 DATOS_INVALIDOS`; sin token, `401 AUTENTICACION_REQUERIDA`.

### Vínculo con citas (`POST /citas`, D-37, D-48)
- **Consulta sin barbería en cualquier barbería:** Dada una `ConsultaEstilo` del cliente creada con `POST /asesor-estilo` (`barberiaId = null`), cuando el cliente crea una cita en la barbería B enviando su `consultaEstiloId`, entonces responde `201` y guarda `ConsultaEstilo.citaId`; si otro usuario envía ese mismo `consultaEstiloId`, responde `404 NO_ENCONTRADO` y no crea la cita.
- **Consulta con barbería sigue restringida:** Dada una `ConsultaEstilo` del cliente creada en la barbería A, cuando intenta reservar en la barbería B con ese `consultaEstiloId`, entonces responde `404 NO_ENCONTRADO` y no crea la cita.

### «Pruébatelo» por estilo (`POST /asesor-estilo/pruebatelo`, D-50)
- **Bandera y límite:** Dada la bandera `pruebatelo` apagada, cuando hace `POST /asesor-estilo/pruebatelo`, entonces responde `404 NO_ENCONTRADO` y `pruebateloDisponible` es `false` en `POST /asesor-estilo`. Con la bandera encendida y `estilo=fade`, responde `200` con `{ imagen, tipoMime, pruebasRestantes: 1, renuevaEn }`, guarda `UsoPruebatelo` con `estilo = 'fade'` (`barberiaId = null`, `servicioId = null`) sin imagen, y la tercera prueba del día responde `429 LIMITE_IA_ALCANZADO` sin descontar del límite de 5 consultas. La ruta anterior `POST /barberias/:id/asesor-estilo/pruebatelo` ya no existe (`404`).
- **Validación y fallos:** Dado `estilo` inválido o ausente, responde `422 DATOS_INVALIDOS`; sin consentimiento, `403 CONSENTIMIENTO_IA_REQUERIDO`; si el proveedor falla, `503 IA_NO_DISPONIBLE` sin insertar `UsoPruebatelo` ni descontar.

### App móvil (T5.12)
- **Renovación previa:** Dado un `tokenAcceso` que expira en menos de 60 segundos, cuando la app va a enviar la foto a `POST /asesor-estilo` o `POST /asesor-estilo/pruebatelo`, entonces llama primero a `renovarSesion()` y sube el `FormData` ya con el token nuevo.
- **Flujo directo y descarte de foto:** Al abrir la pestaña Asesor no aparece «Elige la barbería», sino el flujo directo consentimiento → cámara → análisis → resultados con los 3 estilos → Pruébatelo con `DeslizadorAntesDespues` / «Dónde hacértelo» → reserva paso 2 con `servicioId` y `consultaEstiloId`. Al salir o pasar a reservar, la foto en memoria y las simulaciones se descartan (RN-27).

## Pruebas
- Casos PO: PO-11, PO-12, PO-14 (§12.2); cada código de error del orden de arriba en ambos flujos (sin barbería y con barbería).
- Por regla: RN-27 (almacén, disco, BD, logs y `buffer.fill(0)`), RN-28, RN-29 (límite compartido entre ambos endpoints), RN-30 (filtro contra `ESTILOS_CORTE` y contra servicios de barbería), lectura completa del multipart antes de rechazar, «Dónde hacértelo» (filtros, orden, paginación), D-37 con `barberiaId = null` y `POST /asesor-estilo/pruebatelo`. Solo con `ProveedorSimulado`; sin llamadas reales a Gemini.

## Fuera de alcance
- IA-08 y IA-09 (historial `GET /consultas-estilo/mias`, borrar historial), IA-11 e IA-12 (E5.C), orden por cercanía/valoración en «Dónde hacértelo» (se puede añadir después de E4B.G) y cobro de anticipo.

## Dudas
Sin dudas abiertas. Decisiones cerradas en T5.10:
- `GET /asesor-estilo/barberias`: requiere `autenticar` (`Pub`), devuelve 1 fila por barbería con su servicio elegible más económico (`precioDesde` + `duracionMinutos`), ordenado por `precioDesde` ascendente y luego `barberia.nombre` ascendente.
- `POST /barberias/:id/asesor-estilo/pruebatelo` se retira (D-50): queda únicamente `POST /asesor-estilo/pruebatelo`; en el flujo desde una barbería, `recomendaciones[].servicio` incluye `etiquetasEstilo`, la app envía el primer código y oculta «Pruébatelo» si el servicio no tiene etiquetas.
- Al exceder 5 MB en los endpoints multipart del asesor, se drena como máximo hasta 10 MB totales antes de responder `422 DATOS_INVALIDOS`; si el cuerpo sigue pasando de 10 MB, se corta la conexión.

Decididas anteriormente: D-34 a D-39, D-48 a D-50.

## Referencias
DERCAS §3.7, §4.5, §8.7, §9.2, §10.2, §11.1, §12.2, CU-16, CU-17, HU-IA-01 a HU-IA-04; decisiones D-10, D-18, D-23, D-31, D-33 a D-39, D-48 a D-50, D-53.
