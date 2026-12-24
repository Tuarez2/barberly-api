# Especificación: asesor

## Propósito
Analizar en memoria la foto del rostro del cliente con inteligencia artificial para recomendar hasta 3 cortes de cabello, con consentimiento explícito, tope antiabuso diario y opción «Pruébatelo», que desde la fase 1 también se genera sola para el primer corte (T5.1, T5.10; D-23, D-34 a D-39, D-48 a D-50, D-102).

El asesor es **mixto** (D-48):
- **Desde la app (sin barbería):** analiza la foto y recomienda hasta 3 estilos de la lista fija de D-49 (`ESTILOS_CORTE`), con nombre, descripción y motivo personalizado. Desde cada estilo ofrece **«Pruébatelo»** y **«Dónde hacértelo»** (barberías publicadas que ofrecen ese estilo) para saltar directo a la reserva con el servicio ya elegido.
- **Desde una barbería:** analiza la foto contra el catálogo activo de esa barbería y recomienda hasta 3 de sus servicios con precio, duración, barberos y reserva con un toque (IA-05, RES-13).

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| IA-01 (D-102) | Consentimiento explícito antes de la primera consulta, con el aviso de que además del análisis se genera una imagen simulada con su foto, en memoria y sin guardarse (D-39); se puede dar y retirar, y quien aceptó antes de `IA_CONSENTIMIENTO_VIGENTE_DESDE` vuelve a aceptar | Debe |
| IA-02 | Foto por selfie o galería con guía de encuadre: solo app; la API recibe un archivo | Debe |
| IA-03 | Analizar la foto: forma del rostro, tipo y largo del cabello, notas | Debe |
| IA-04 (D-48, D-49, D-128) | Sin barbería: hasta 3 estilos de la lista fija `ESTILOS_CORTE` con nombre, descripción, motivo personalizado, indicación para el barbero, semanas de mantenimiento y minutos de peinado, más «Dónde hacértelo» por estilo. Desde una barbería: hasta 3 servicios activos de esa barbería con lo mismo, precio, duración y barberos | Debe |
| IA-05, RES-13 (D-37, D-48) | Reservar una recomendación: desde una barbería o desde «Dónde hacértelo», la app abre la reserva con barbería y servicio elegidos y `POST /citas` acepta `consultaEstiloId` opcional (en cualquier barbería si la consulta fue sin barbería) | Debe |
| IA-06, AGE-12 | Foto de referencia y ficha para el barbero: especificado con RES-14 (D-38, D-43) en `agenda.md` | Debe |
| IA-07 (D-102, D-127) | Contador de simulaciones restantes del mes (en el consentimiento, con tantas rayas como el límite; en «Revisa tus fotos» y en los resultados, solo cuando quedan 2 o menos, D-128), también en `GET /usuarios/yo` con los límites configurados; el análisis no muestra contador, solo un tope antiabuso diario de 5 (D-35, D-76) | Debe |
| IA-10 (D-36, D-50) | «Pruébatelo»: imagen simulada en memoria, aviso «simulación», límite propio de 6 al mes (D-76, D-102), detrás de bandera `pruebatelo` y, al terminar el análisis, pedido solo por la app para el primer corte (D-102). Único endpoint `POST /asesor-estilo/pruebatelo` que acepta un estilo de la lista fija (en el flujo desde barbería, la app envía la primera etiqueta de `etiquetasEstilo` del servicio y oculta el botón si el servicio no tiene etiquetas) | Debería |

## Reglas aplicables
RN-27, RN-28, RN-29, RN-30 y RN-IA-A a RN-IA-C. Ver `docs/reglas.md`. SEG-13 (foto sin logs ni almacén) y SEG-14 (límite 5 MB, JPEG o PNG verificado por contenido). Cualquier usuario autenticado actúa como cliente (D-10, D-31). Privacidad del proveedor: D-39.

## Modelo
Referencia: DERCAS §9.2 (`Usuario.consentimientoIaEn`, `ConsultaEstilo`), D-36 (`UsoPruebatelo`) y D-48 a D-50.

- **Lista fija de estilos (`ESTILOS_CORTE`, D-49):** vive en `src/compartido/contrato.ts` (copiada a app y panel). Son los 111 cortes del diccionario (D-131), de ellos 96 recomendables; los demás son de catálogo. `Servicio.etiquetasEstilo` solo admite códigos de esa lista (T2.3, T2.10), y la IA sin barbería solo puede recomendar códigos de esa lista.
- **`ConsultaEstilo` (D-48):** `id`, `usuarioId`, `barberiaId` (**opcional / nullable** desde T5.11: nulo cuando la consulta viene de `POST /asesor-estilo`; con UUID cuando viene de `POST /barberias/:id/asesor-estilo`), `rasgos` (jsonb), `recomendaciones` (jsonb: `[{ codigoEstilo, motivo, indicacionBarbero }]` sin barbería o `[{ servicioId, motivo, indicacionBarbero }]` con barbería; las filas anteriores a D-128 no traen `indicacionBarbero` y se siguen leyendo), `citaId` (nulo), `creadoEn`, `actualizadoEn`. Nunca guarda la foto ni la imagen de «Pruébatelo».
- **`UsoPruebatelo` (D-36, D-50):** `id`, `usuarioId`, `barberiaId` (opcional / nullable desde T5.11, por compatibilidad con filas previas), `servicioId` (opcional / nullable desde T5.11), `estilo` (`varchar(40)` opcional / nullable desde T5.11: código de `ESTILOS_CORTE` guardado por `POST /asesor-estilo/pruebatelo`), `creadoEn`, `actualizadoEn`. Sin imagen ni rasgos. Una fila por generación terminada; cuenta el límite de 6 al mes por usuario (D-76, D-102).
- **Interfaz `ProveedorAsesorEstilo` (§8.7, `src/compartido/proveedores-ia/`):**
  - `analizar({ imagen: Buffer, tipoMime, catalogo })`: flujo desde barbería (servicios activos de la barbería).
  - `analizarEstilos({ imagen: Buffer, tipoMime, estilos })`: flujo sin barbería (recibe los cortes ofrecidos, D-131, y devuelve `{ imagenUtil, rasgos, recomendaciones: [{ codigoEstilo, motivo, indicacionBarbero }] }`).
  - `generarPruebatelo({ imagen, tipoMime, servicio })`: acepta el objetivo a simular (`{ id, nombre, descripcion?, etiquetasEstilo? }` o `{ codigo, nombre, descripcion }` del estilo de D-49) y devuelve `{ imagen, tipoMime }`.
  - Implementaciones: `ProveedorGemini` (`IA_PROVEEDOR=gemini`, Gemini Flash + `GEMINI_MODELO_IMAGEN`) y `ProveedorSimulado` (pruebas y desarrollo, determinista: recomienda los primeros 3 estilos o servicios y devuelve una imagen fija 3:4 con una figura neutra y «Vista de prueba», nunca la foto recibida; D-128).
- **Validación y saneamiento (RN-30, D-49):** la salida del proveedor se valida con Zod estricto (claves extra rechazadas). Fallo del esquema o proveedor, o más de 40 s (`IA_TIEMPO_MAXIMO_MS`, D-133): `IA_NO_DISPONIBLE` 503.
  - En `POST /asesor-estilo`: se descartan códigos que no estén en `ESTILOS_CORTE` o repetidos, se recorta a 3 y `motivo` a 200 caracteres; `nombre` y `descripcion` salen siempre de `ESTILOS_CORTE`.
  - En `POST /barberias/:id/asesor-estilo`: se descartan servicios inexistentes, inactivos o repetidos, se recorta a 3 y `motivo` a 200 caracteres.
  - El catálogo, la lista de estilos y la imagen se pasan como datos, nunca como instrucciones.
- **Configuración:** `IA_LIMITE_ANALISIS_DIARIO` (5, tope antiabuso, RN-29, D-102), `IA_LIMITE_PRUEBATELO_MENSUAL` (6, D-36, D-76, D-102), `IA_CONSENTIMIENTO_VIGENTE_DESDE` (`2026-12-17T00:00:00-05:00`, RN-28, D-102), `IA_TIEMPO_MAXIMO_MS` (40000), `IA_SIMULADO_DEMORA_MS` (0; solo el proveedor simulado, D-129), `IA_PROVEEDOR`, `GEMINI_API_KEY`, `GEMINI_MODELO`, `GEMINI_MODELO_IMAGEN`, `POSTHOG_API_KEY`, `POSTHOG_HOST`, `BANDERAS_ACTIVAS` (ej. `pruebatelo`); validadas con Zod.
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
   - En la app, los archivos temporales de cámara/galería/compresión se borran en `finally`, y la foto en memoria para «Pruébatelo» (`data:` URI) nunca va a caché ni a disco se conserva mientras el cliente siga en el flujo del asesor (resultados, «Dónde hacértelo» y los pasos de reserva) y se descarta al salir del asesor, al cerrar sesión o tras 10 minutos en segundo plano (D-103). Por **D-72**, el cliente puede explícitamente guardar la simulación en su galería (`expo-media-library`, permiso de solo escritura) o llevarla en memoria como foto de referencia preseleccionada al reservar (subida vía `PUT /citas/:id/foto-referencia` con sus reglas de privacidad y borrado a los 7 días de `terminaEn`), borrándose de memoria y de la caché temporal al terminar la reserva o al salir del flujo.

## Varias fotos y límites mensuales (D-76, E4B.K)
- **Fotos:** `POST /asesor-estilo` y `POST /barberias/:id/asesor-estilo` reciben de 1 a 3 archivos en los campos `frente` (obligatorio), `perfil` (recomendado) y `nuca` (opcional), cada uno a lo sumo una vez. Cualquier otro campo de texto o de archivo, un campo repetido o más de 3 archivos → `DATOS_INVALIDOS` 422 (el campo `imagen` ya no se acepta en estas rutas). Cada foto: JPEG o PNG por contenido y máx. 5 MB; el cuerpo se drena hasta 20 MB antes de responder y por encima se corta la conexión. Sin `frente` → `DATOS_INVALIDOS` 422.
- **Proveedor:** `analizar` y `analizarEstilos` reciben `fotos: [{ rol: 'frente' | 'perfil' | 'nuca', imagen, tipoMime }]` (frente primero) y Gemini las envía juntas en una sola consulta, cada una precedida por su rol como dato. Ninguna se guarda ni se registra (RN-27, RN-IA-B) y todas se ponen a ceros en `finally`.
- **Descuento:** una consulta terminada descuenta 1 análisis aunque traiga 2 o 3 fotos (RN-IA-A).
- **Recepción:** hasta 20 MB de cuerpo y 60 s para recibirlo (al vencer se corta la conexión); como mucho 2 lecturas simultáneas por usuario y 10 en total por instancia: la que sobra se drena sin guardar nada y responde `429 DEMASIADAS_SOLICITUDES`.
- **Límites mensuales:** mes calendario de America/Guayaquil (`[día 1 00:00, día 1 del mes siguiente 00:00)` en UTC); `renuevaEn` es el inicio del mes siguiente. `IA_LIMITE_PRUEBATELO_MENSUAL` (6) cuenta `UsoPruebatelo`. **Desde D-102** el análisis ya no tiene límite mensual: solo el tope antiabuso diario `IA_LIMITE_ANALISIS_DIARIO` (5), que suma consultas con y sin barbería en el día de America/Guayaquil (`[00:00, 00:00 del día siguiente)` en UTC) y cuyo `renuevaEn` es la próxima medianoche local.
- **App:** captura guiada frente → perfil (recomendado); desde D-103 el escaneo es automático y termina en la pantalla «Revisa tus fotos» (ver «Fase 2»); la nuca es opcional y se agrega desde la revisión (cámara trasera manual o galería); cada foto se reduce a ~768 px y se recodifica a JPEG (sin EXIF ni GPS). «Pruébatelo» envía la foto de perfil si existe; si no, la de frente.
- **Criterios:**
  - Dada una consulta con `frente`, `perfil` y `nuca`, responde `200`, el proveedor recibe las 3 con su rol y se guarda una sola `ConsultaEstilo`.
  - Dado un campo `imagen`, `otra` o un texto extra, o dos `frente`, responde `422 DATOS_INVALIDOS` sin llamar al proveedor ni descontar.
  - Dadas 5 consultas el 31 de enero a las 23:59 de Guayaquil, la sexta a esa hora responde `429` con `renuevaEn = 2027-02-01T05:00:00.000Z` (medianoche local siguiente, D-102); el 1 de febrero a las 00:00 de Guayaquil responde `200`.

## Fase 1: simulación automática, costos y consentimiento (D-102, E4D.R)
- **Análisis sin límite visible:** solo el tope antiabuso diario de 5 (`IA_LIMITE_ANALISIS_DIARIO`, RN-29). Se retira `IA_LIMITE_ANALISIS_MENSUAL`; `consultasIaRestantes` y `consultasRestantes` ya no existen.
- **Simulación automática (app):** al terminar el análisis, la app pide sola, una vez por `consultaId`, `POST /asesor-estilo/pruebatelo` con el `estilo.codigo` del primer corte recomendado y la foto que ya tiene en memoria (perfil si existe; si no, frente). No hay endpoint nuevo y el servidor no guarda nada (RN-27, RN-IA-B); descuenta una de las 6 como una manual.
  - Una sola vez: no se repite al volver a la pantalla, al volver a mostrarse ni en un reintento; una clave en memoria por `consultaId` lo impide y nunca descuenta dos veces por el mismo análisis.
  - No se pide con `pruebasRestantes = 0` ni con `pruebateloDisponible = false`: los resultados salen sin simulación y con el aviso de cuándo se renuevan (día 1 del mes siguiente). En el flujo desde una barbería solo se pide si el servicio trae `etiquetasEstilo`.
  - Si el cliente sale antes de que termine, la app cancela la petición y descarta resultado y foto (si el servidor ya generó la imagen, el uso queda descontado).
  - Si falla (`IA_NO_DISPONIBLE`, también por saldo agotado del proveedor, `LIMITE_IA_ALCANZADO` u otro error), la tarjeta deja de mostrar el esqueleto «Generando tu simulación…» y queda con «Pruébatelo» manual y un aviso amable; las otras tarjetas y la reserva no se bloquean. «Ver opción 2 / 3» sigue bajo demanda.
- **Cámara:** desde D-127 la cámara no muestra las simulaciones ni el texto largo de privacidad (ver «Fase 2»).
- **Modelos y costos:** el análisis usa `GEMINI_MODELO` con `mediaResolution` MEDIUM y razonamiento bajo. La simulación usa `GEMINI_MODELO_IMAGEN`, por defecto y recomendado `gemini-nano-banana-2.1` (D-133), sin pedir razonamiento: queda el nivel por defecto del modelo. Cada llamada terminada deja el log `ia_uso` con `operacion`, `modelo`, `promptTokenCount`, `candidatesTokenCount` y `thoughtsTokenCount` de `usageMetadata`, sin foto, sin texto de la respuesta y sin datos personales (RN-IA-B).
- **Consentimiento (`73:665`):** el texto dice que, además del análisis, se genera automáticamente una imagen simulada con su foto, en memoria y sin guardarse (D-39). Un consentimiento anterior a `IA_CONSENTIMIENTO_VIGENTE_DESDE` (por defecto `2026-12-17T00:00:00-05:00`) no vale: `GET /usuarios/yo` devuelve `consentimientoIaEn: null`, el asesor responde `CONSENTIMIENTO_IA_REQUERIDO` y `PUT /usuarios/yo/consentimiento-ia` con `true` renueva la fecha.
- **Presupuesto global:** el tope mensual global que apaga primero la simulación automática y después el asesor queda en T10.71 (E4D.S).

## Fase 2: escaneo guiado (D-103, E4D.T; ajustado por D-127, E4D.AS)
- **Detección en el teléfono:** `react-native-vision-camera` 5 con `react-native-vision-camera-face-detector` (ML Kit), sin red. Reemplaza a `expo-camera` en el asesor: escaneo, captura al tocar, cámara trasera de la nuca y flash de pantalla frontal (D-76). Sin micrófono y sin `RECORD_AUDIO`; `CAMERA` y `NSCameraUsageDescription` van en `app.json` con el mismo texto en español (RNF-10).
- **Poses:** de frente (giro menor de 10° y cabeza inclinada no más de 12°, `roll`) y de lado, con un giro hacia cualquiera de los dos lados que **depende de la cámara** (D-136): en selfie, a medio lado, de 25° a 60° (a más, «Gira un poco menos», antes que cualquier aviso de encuadre); con la trasera, de perfil, con 35° o más y sin tope mientras el detector encuentre la cara. La nuca sigue opcional con la cámara trasera o la galería. Valores iniciales: rostro estable 0,6 s (0,4 s en la foto de lado en selfie) y salto máximo de 4°; todos se ajustan en el panel de desarrollo con pruebas en el teléfono.
- **Una sola guía fija por pose (D-127, D-136):** óvalo de frente (68 % del ancho y del alto de la vista, centro en y = 0,47); de lado, en las dos cámaras, la cabeza de perfil (72 % de ancho, solo el contorno), que empieza mirando a la izquierda y se voltea según el lado del giro tras 3 lecturas seguidas (la selfie se ve en espejo); y la silueta de la nuca. La silueta de perfil es una referencia: no se exige que el contorno coincida. Clara y de puntos redondos mientras falta algo; `colorExito` y continua cuando todo se cumple; debajo, una sombra oscura fina y suave, de puntos o continua igual que el trazo. Sin esquinas, diagonal ni flecha. Sin permiso de cámara no se dibuja.
- **Encaje (misma geometría que la guía):** tamaño de la cara entre 0,35 y 0,60 del alto de la vista; margen superior de 0,35 del alto de la cara para el cabello; el mentón cabe; la cara (menos 0,10 de tolerancia por costado) cabe en la franja de la vista que sale en la foto (al menos 10 % de margen por costado). De frente, centro dentro de ±0,15 del rostro ideal (y ≈ 0,56). De lado, en las dos cámaras, ±0,20 a lo ancho alrededor de 0,42 (nariz a la izquierda) o 0,58, y sin saber el lado no se pide centrar; a lo alto y para la nuca, cada cámara con lo suyo (D-136): trasera ±0,15 y 0,08; selfie ±0,20 y 0,04. Las coordenadas del detector se convierten a la vista previa (orientación, espejo y recorte `cover`).
- **Cámara del asesor (D-127):** sin desplazamiento y sin menú inferior (tampoco en «Revisa tus fotos»). Encabezado igual en los dos pasos: X (44 pt), «Asesor de estilo», «Paso 1 de 2 · De frente» o «Paso 2 de 2 · De lado» y dos barritas (la activa más larga, en `colorAcento`); con la nuca o al repetir una foto, solo su nombre. La X y el atrás de Android: desde una barbería vuelven a la pantalla que ya estaba abierta; desde la pestaña, a la pestaña anterior (si no se sabe, Explorar); al repetir o agregar una foto, a la revisión sin perder las demás; en los otros casos borran las fotos sin preguntar (RN-27); una hoja o foto grande se cierra primero. Debajo de la vista: instrucción en vivo, línea de apoyo, «Tus fotos no se guardan» (con el escudo) y galería, disparador y voltear cámara, con alto reservado. Los avisos importantes (límite, IA no disponible, error al tomar la foto) van en una hoja inferior o en su pantalla de estado. Cabe a 720×1280, densidad 320 y fuente 1,3.
- **Botón único y textos (D-127):** un botón blanco cuyo anillo se llena con la estabilidad y captura solo; al tocarlo toma la foto aunque falte una condición (pasa a la revisión); un bloqueo inmediato impide dos fotos. De lado en selfie la vibración guía: un toque suave al estar en posición y, sin otro toque en medio, la de foto tomada (dos pulsos). Al cambiar de cámara en el paso de lado cambian a la vez las reglas y los textos, y la cuenta empieza de cero. Instrucciones: «Centra tu rostro en el óvalo», «Ubica tu rostro en la silueta», «Acércate un poco», «Aléjate un poco», «Aléjate un poco, que se vea tu cabello», «Busca más luz», «Mira al frente», «Gira la cabeza de lado», «Gira un poco más», «Gira un poco menos», «Endereza la cabeza», «Perfecto, no te muevas» (con la trasera, dirigidas a quien sostiene el teléfono). De lado en selfie, la instrucción de partida es «Gira un poco la cabeza, sin dejar de ver la pantalla» y para centrar, «Ubica tu rostro en la silueta, sin dejar de ver la pantalla» (D-136). Apoyo: «Sin gorra, que se vea todo tu cabello» de frente; «Vibrará cuando la foto esté lista» de lado en selfie; con la trasera, «Con esta foto verá cómo le quedaría el corte», o «Así vemos los lados y la nuca» sin simulaciones; «Toca el botón para tomarla con flash» con poca luz y el flash encendido. El flash muestra solo el ícono (tachado, rayo, rayo con «A») con su estado en la etiqueta accesible.
- **Revisión (T10.84, D-127):** tras cada captura sale «Foto tomada»; al terminar frente y lado, la pantalla «Revisa tus fotos» muestra las miniaturas (tocar = verla en grande, con `expo-image` y `cachePolicy="none"`: sin copias en disco) y «Repetir» en cada una, que reescanea solo esa pose. Sobre «Analizar mis fotos» se muestran las simulaciones que quedan, solo con 2 o menos. Un bloqueo inmediato impide enviar dos veces y se libera cuando termina la consulta, también si falla. En «foto no válida», elegir otra de la galería limpia el error y sigue el recorrido (frente, lado, revisión); cancelar la galería no cambia nada. El análisis se envía solo con «Analizar mis fotos», que se puede tocar con solo la de frente; la de lado, si falta, se ofrece con «+ Agregar foto de lado (recomendado)» y la nuca con «+ Agregar la nuca (opcional)» (cámara trasera o galería). Salir (X o atrás) descarta las fotos (`borrarTemporales`, RN-27) sin consultar a la API ni descontar; no hay botón «Cancelar» (D-136). No hay «Omitir»; para quien no puede girar, el paso de lado ofrece «Revisar mis fotos» en lugar de la línea de apoyo, con la de frente ya tomada: a los 10 s sin captura (con las dos cámaras), o de inmediato si la cámara no puede escanear o no hay permiso de cámara.
- **Cámara trasera:** el escaneo automático también funciona con la trasera de frente y de lado (la nuca solo al tocar), con el yaw invertido (no hay espejo). Las instrucciones van dirigidas a quien sostiene el teléfono («Pídele que mire al frente», «Pídele que gire la cabeza de lado»). De lado, la trasera conserva los 35°, su centro y su espacio de nuca. La cámara se marca lista tras cambiar de lado sin depender de que se repita `onStarted`; el nivel del respaldo se lleva por lado. Cada captura da háptica y una señal visible clara.
- **Simulación en memoria:** la imagen simulada, las pruebas restantes y la foto del rostro se conservan solo en memoria mientras el cliente siga en el flujo del asesor (resultados, «Dónde hacértelo», pasos de reserva y volver entre ellos); se descartan al salir del asesor, al cerrar sesión o tras 10 minutos en segundo plano; nunca a disco ni a parámetros de ruta (RN-27). «Guardar en mi galería» (D-72) queda visible bajo la imagen.
- **Captura automática:** solo con la cara encajada en la guía, el giro de la pose, estabilidad y luz suficiente; háptica al cumplirse y «reducir movimiento» respetado (el anillo avanza por pasos). Cámara oscura (D-100).
- **Luz:** brillo medio de la luminancia muestreada dentro del óvalo unas 2 veces por segundo; solo sale un número y no se guarda ningún cuadro. El ISO y la exposición del controlador son respaldo. Con poca luz se muestra «Busca más luz» y no se dispara aunque haya rostro.
- **Un solo flujo de análisis (compatibilidad):** muchas cámaras frontales solo admiten Preview + captura + 1 análisis, así que el detector y el brillo comparten cuadro (detector ~10 por segundo, brillo ~2). Foto de unos 1280×720 y análisis de unos 640×480 (la app reduce la foto a ~768 px). Si la cámara rechaza la combinación, respaldo en niveles: 0 detector y brillo; 1 solo detector a menor resolución (luz por ISO y exposición); 2 sin análisis: guía fija y captura solo al tocar, sin error en consola.
- **Frecuencia:** detección a unos 10 cuadros por segundo en modo rápido; la cámara se apaga al perder el foco o pasar a segundo plano. Las lecturas viajan fuera del render de la cámara.
- **Plan B:** el botón toma la foto en cualquier momento; la galería siempre está disponible y cubre la falla de la cámara o del detector. Tomar o elegir fotos no necesita internet; «Analizar mis fotos», sí.
- **Privacidad:** ni video ni fotogramas se guardan; la foto final sigue la ruta de la fase 1 (archivo temporal que se borra en `finally`, RN-27). La foto de la cámara se mueve a la caché con un nombre único y se espera a que termine; si falla, se borra el original y la captura falla con el aviso amable. El límite de 6 simulaciones y el consentimiento vigente no cambian (D-102).
- **Desarrollo:** solo en builds de desarrollo, un panel muestra yaw, brillo, ISO y exposición con sus umbrales.

## Fase 3: Tu corte ideal (D-128, E4D.AT)
- **Fichas por estilo (`src/compartido/fichas-corte/`):** una ficha por código de `ESTILOS_CORTE` con semanas de mantenimiento, minutos de peinado, indicación base (máx. 160, sin medidas); cómo es el corte para la IA sale del diccionario (Fase 5). Es la única fuente de esos datos y no la decide la IA; desde D-130 salen del diccionario de cortes (Fase 5). Agregar campos o corregir textos no toca contrato, app ni panel. Valores **provisionales hasta que los revise un barbero**.
- **Instrucciones de Gemini:** análisis (con y sin barbería) e imagen en un solo archivo, con una versión que sale en `ia_uso` (`versionInstrucciones`), sin fotos ni texto de la respuesta.
- **Lo que responde la IA:** `motivo` (máx. 120) con el efecto del corte y por qué conviene, sin repetir rasgos ni nombre del corte, en positivo (nada de defectos, atractivo, edad, origen o salud, ni «disimula» u «oculta»); `indicacionBarbero` (máx. 160) sobre laterales, parte de arriba y acabado. Sale en la misma llamada del análisis.
- **Salida no fiable:** si `indicacionBarbero` falta, pasa de 160 o trae medidas (cualquier número, centímetros, milímetros, dedos, o máquina, peine o «al» con un número escrito), se usa la indicación base del estilo. Nunca hace fallar el análisis. Desde una barbería la ficha es la de la primera etiqueta del servicio; sin etiqueta, mantenimiento y peinado son nulos e `indicacionBarbero` es la de la IA si vale, o nula.
- **Simulación:** cambia solo largo, forma y peinado y el corte debe notarse; conserva identidad, rasgos, piel, expresión, barba, color y textura natural del cabello, ropa, ángulo, luz, encuadre y fondo; sin texto, accesorios ni otras personas. El pedido es la plantilla del diccionario (Fase 5).
- **Resultados (app):** encabezado con volver, «Tu corte ideal» y, si la opción abierta tiene simulación, «Guardar» (luego «Guardada»); rasgos «Rostro …», «Cabello …» y el largo, sin duplicar palabras; lista vertical con exactamente una opción abierta, empezando por la primera («Mejor opción»), sin cambiar el orden. La tarjeta «Mejor opción», abierta o compacta, lleva el borde en latón y los íconos de mantenimiento, peinado y «Dile a tu barbero» en latón; en las demás van en gris y todos quedan ocultos al lector de pantalla (D-137). La abierta: nombre, imagen, porqué, «cada N semanas», «N minutos», «Dile a tu barbero» y, desde una barbería, precio, duración y barberos. Las demás, en «Otras opciones para ti» («Mira cómo te quedaría la que más te guste»): miniatura, nombre, porqué en 2 líneas, mantenimiento y «Ver cómo me quedaría». Tocar la tarjeta la abre sin gastar; el botón la abre y genera. Un botón rojo fijo sigue a la abierta. Se conservan el aviso orientativo y el de imagen simulada.
- **Imagen (app):** el mismo marco 3:4 para antes y después, «Preparando cómo te quedaría…» y foto de referencia (una foto real del portafolio de ese estilo, etiquetada «Foto de referencia»; si no hay o no carga, sin hueco). Una generación a la vez; si falla, foto de referencia, mensaje amable y reintento en esa tarjeta. La automática de la primera sigue saliendo una sola vez por análisis.
- **Salir (app):** con simulaciones sin guardar, el botón volver y el atrás de Android abren «¿Salir sin guardar tu simulación?» con «Guardar y salir» (guarda todas; si falla, se queda y lo explica) y «Salir sin guardar». No se interceptan los reinicios de navegación ni aparece al reservar, al terminar la cita, al cerrar sesión o sin nada pendiente.
- **Límites (app):** en el consentimiento, «Revisa tus fotos» y al final de los resultados, con los números de `limitesIa`: «5 análisis al día y 6 simulaciones al mes». La frase «Cada análisis usa una simulación para mostrarte la primera opción» sale en consentimiento y resultados solo si la primera opción puede simularse. Las restantes solo con 2 o menos; con 0, «Usaste tus 6 simulaciones de este mes. Se renuevan el 1 de <mes>» y sin botones de generar. Límite diario: «Llegaste a tus 5 análisis de hoy. Vuelve mañana». Sin `limitesIa` (perfil guardado sin conexión) se usan los textos sin número.
- **Notas (app):** al reservar desde el asesor, el Resumen llega con «<corte>: <indicación>» (máx. 200) y «Lo sugirió el asesor. Puedes cambiarlo o borrarlo». Nunca reemplaza lo escrito; si cambia de corte sin haberlo tocado, se actualiza; si lo borra, no vuelve. Vive en memoria con el flujo del asesor. La API de citas y la ficha no cambian: el barbero lo lee porque es una nota del cliente (D-43).

## Fase 4: analizando tu estilo (D-129, E4D.AU)

### Cancelación en la API (los dos flujos)
- Si el cliente cierra la conexión antes de que la respuesta esté escrita, se cancela. El cierre normal después de responder no cancela.
- La señal se comprueba antes de llamar al proveedor, durante la llamada (junto con `IA_TIEMPO_MAXIMO_MS`, también en el modelo de respaldo; una cancelación nunca dispara el respaldo) y justo antes de guardar.
- Cancelado: no se crea `ConsultaEstilo`, no descuenta del tope diario, no se registra como falla del proveedor ni como error 500, no se escribe en la respuesta cerrada y se liberan la consulta en curso y los buffers. Si la consulta ya se guardó, cuenta: es un caso límite aceptado.
- Una llamada a Gemini cancelada deja `ia_uso` con `operacion`, `modelo`, `versionInstrucciones` y `resultado: "cancelada"`, sin tokens ni datos del usuario. Cancelar solo corta del lado de la API: Google puede cobrar esa llamada.
- Detrás de un proxy, la cancelación depende de que el proxy cierre la conexión con la API cuando el cliente la cierra; si no lo hace, el análisis termina y cuenta.

### Topes de intentos
- Un intento es toda solicitud que llega a llamar al proveedor, termine bien, falle o se cancele. Se comparten entre los dos flujos y por usuario.
- **10 por hora** (ventana móvil de 60 minutos) y **20 por día** local de `America/Guayaquil`, el mismo día que el tope diario de análisis. Cada tope es el mayor entre ese valor e `IA_LIMITE_ANALISIS_DIARIO`: ninguno frena antes que él.
- Al llegar: `429 DEMASIADAS_SOLICITUDES` con `detalles.renuevaEn` (ISO UTC, cuando puede volver a intentarlo), después de leer o drenar el multipart. Las demás causas del mismo código (consulta en curso o demasiadas subidas) van sin `renuevaEn`.
- El contador vive en memoria y vale para una sola instancia de la API, igual que los demás límites: un reinicio lo pone a cero.

### Demora del proveedor simulado
`IA_SIMULADO_DEMORA_MS` (entero de 0 a 60000, por defecto 0) hace que `ProveedorSimulado` tarde a propósito en el análisis y en «Pruébatelo», para probar en el teléfono la espera y «Cancelar». En el análisis, cancelar corta la espera. Una demora igual o mayor que `IA_TIEMPO_MAXIMO_MS` responde `IA_NO_DISPONIBLE`. Con `IA_PROVEEDOR=gemini` no hace nada.

### App
- **Pantalla completa:** sin menú inferior, insignia «IA», subtítulo ni X; solo «Asesor de estilo». Foto de frente nítida en un óvalo (`expo-image`, `cachePolicy="none"`, sin transición), línea que la recorre, puntos en ojos, nariz, boca y mejillas, «Analizando tu estilo», texto según la demora, tres pasos y «Cancelar» abajo (atrás hace lo mismo). Cabe o se desplaza a 720×1280 con letra 1,3 sin tapar «Cancelar».
- **Foto de lado (D-136):** si se envía, en el segundo paso el óvalo pasa a ella con un fundido (sin fundido con movimiento reducido), sin puntos del rostro, y ese paso dice «Tu cabello y tu corte actual». El borde de un paso terminado es continuo.
- **Puntos:** salen del detector del teléfono sobre la copia comprimida, después de enviar y de pintar la foto. Una sola detección. Sin rostro, con varios, con error, con la copia ya borrada o cancelado: solo la línea. Nunca puntos inventados. La foto y los puntos son decorativos para el lector de pantalla.
- **Textos:** «Esto toma unos segundos.» (0 s), «Estamos eligiendo tus cortes.» (8 s), «Está tardando más de lo normal.» (20 s). Los pasos avanzan cada 2,5 s y el último no se marca antes de la respuesta.
- **Respuesta:** se marcan los tres pasos, 400 ms sin poder cancelar y se abren los resultados. «Analizando tu estilo» se queda mientras entran, sin asomar la cámara, y al volver de ellos se ve el inicio de la cámara; si la navegación no quita el foco en 1 s, vuelve a la cámara. Las originales se borran al abrir, como antes (la foto ya pintada sigue a la vista). Si la pantalla pierde el foco en la pausa, los resultados se abren al volver, también sin asomar la cámara; mientras esperan no se pinta la foto ni sus puntos (RN-27), así que el óvalo sale vacío ese instante. Con movimiento reducido: línea quieta, sin giros y sin la pausa.
- **Cancelar:** botón, atrás o perder el foco cortan el envío (también durante la compresión y la renovación del token), borran las fotos y vuelven al inicio de la cámara. En segundo plano el análisis sigue, dentro de los 45 s.
- **45 s** desde «Analizar mis fotos»: se corta y sale el error. Una respuesta de un intento cancelado, vencido o anterior se ignora por completo.

### Error con salida
Pantalla sin menú y con X. «Intentar de nuevo» reenvía las mismas fotos (un solo envío aunque se toque dos veces); «Tomar otras fotos» las borra.

| Causa | Título | Mensaje |
| --- | --- | --- |
| Sin conexión | «Sin conexión.» | «Revisa tu internet e inténtalo de nuevo.» |
| 45 s | «Tardó demasiado.» | «El análisis tardó más de lo esperado. Inténtalo de nuevo.» |
| `IA_NO_DISPONIBLE` | «El asesor no responde.» | «No pudimos analizar tus fotos. Este intento no cuenta en tu límite de hoy.» |
| Error interno | «Algo salió mal.» | «Algo falló de nuestro lado. Inténtalo de nuevo.» |
| `DEMASIADAS_SOLICITUDES` sin `renuevaEn` | «Un momento.» | «Espera un momento e inténtalo de nuevo.» |
| `DEMASIADAS_SOLICITUDES` con `renuevaEn` | «Muchos intentos seguidos.» | «Podrás volver a intentarlo a las {hora}.» (con el día completo si no es hoy), solo «Entendido», que sale como la X |

Foto no válida, límite diario, consentimiento y sin coincidencias quedan como estaban; los demás errores (barbería pausada, datos no válidos o foto que no se pudo preparar) siguen como aviso en la cámara.

### Fotos temporales (RN-27, RN-IA-B)
| Situación | Originales | Copias comprimidas | Pruébatelo (memoria) |
| --- | --- | --- | --- |
| Éxito | Se borran | Al terminar el envío | Se guarda si está disponible |
| Sin coincidencias, foto no válida, límite diario, consentimiento | Se borran | Al terminar | No se guarda |
| Sin conexión, 45 s, IA no disponible, error interno, análisis en curso | Se conservan para reintentar | Al terminar | No se guarda |
| Tope de intentos | Se borran al mostrar el aviso | Al terminar | No se guarda |
| Cancelar, atrás, perder el foco, salir | Se borran | Al terminar el paso en curso | No se guarda |
| Segundo plano analizando | Se conservan y sigue | Según el envío | Según el resultado |
| Segundo plano en el error, o error que llega en segundo plano | Se borran; queda «Tomar otras fotos» | Ya borradas | No hay |

Las fotos, sus rutas y los puntos del rostro nunca van a logs, base de datos, caché persistente, parámetros de ruta ni analítica.

### Criterios de aceptación
- **Cancelar en el proveedor:** dada una consulta con el proveedor en curso, cuando el cliente cierra la conexión, entonces la señal del proveedor queda abortada, no hay fila de `ConsultaEstilo`, el tope diario no cambia, no hay log de falla ni de error 500 y otra consulta entra enseguida.
- **Respaldo:** dado el modelo de respaldo en curso, cancelar lo aborta; dado un 503 del principal con el cliente ya desconectado, el respaldo no se llama.
- **Cierre normal:** dada una respuesta `200`, el cierre de la conexión no aborta nada.
- **Tope:** dados 10 intentos en una hora sumando los dos flujos, el undécimo responde `429` con `renuevaEn` de una hora después del primero, sin llamar al proveedor; dados 20 en el día, `renuevaEn` es la medianoche local; con `IA_LIMITE_ANALISIS_DIARIO = 25` caben 25.
- **App:** con el botón o atrás se corta y vuelve a la cámara; una respuesta tardía no navega ni vibra; a los 45 s sale el error; «Intentar de nuevo» envía las mismas fotos una sola vez; cada salida borra los temporales.

## E4D.AW: los 111 cortes en la app y el panel (D-131)

Manda sobre lo anterior de esta especificación donde difiera.

- **Corte ofrecido** (`src/compartido/oferta-cortes.ts`, única condición): un servicio activo lo marca y tiene al menos un barbero que atiende, con membresía `ACTIVO` y usuario activo. Sin barbería, además, la barbería acepta reservas.
- **`GET /asesor-estilo/cortes-disponibles`** (con sesión): `{ datos: { hayCortes } }`. La app lo pide al entrar al asesor sin barbería, antes del consentimiento y de la cámara. Con `false` muestra el aviso y el botón a Explorar. Si no se puede leer, deja entrar.
- **`POST /asesor-estilo`:** la IA recibe solo los cortes recomendables ofrecidos y se descarta cualquier otro que devuelva. Sin ninguno: `SIN_CORTES_DISPONIBLES` 409, sin llamar a la IA ni descontar, y la app borra las fotos.
- **`POST /barberias/:id/asesor-estilo`:** la IA elige entre los cortes recomendables ofrecidos en esa barbería. Cada corte elegido va con su servicio activo más barato con barbero (desempate: duración, nombre, id); dos cortes pueden llevar al mismo servicio. La recomendación añade `estilo: { codigo, nombre, descripcion }`, y el mantenimiento, el peinado y la indicación base son los de ese corte. Se guarda `[{ servicioId, codigoEstilo, motivo, indicacionBarbero }]`; las filas sin `codigoEstilo` se siguen leyendo. Si la barbería no ofrece ningún corte, se recomienda por servicios como antes y `estilo` es `null`.
- **Vista:** cada simulación usa la foto de frente o la de perfil según `vista`; sin foto de perfil, siempre la de frente. «Antes» y «Después» usan la misma. Ambas solo en memoria (RN-27, RN-IA-B).
- **Catálogo:** `POST /asesor-estilo/pruebatelo` lo rechaza con `DATOS_INVALIDOS`.
- **`evaluar:cortes`:** con `--perfil`, cada corte usa su `vista`; `--vista frente|perfil` la fuerza.

## Fase 5: diccionario de cortes y prueba real (D-130, E4D.AV)

### Diccionario

- `src/compartido/fichas-corte/diccionario-cortes.json` es una copia idéntica del archivo del equipo (versión 2.7, 111 cortes) y la única fuente de textos; no se reescribe en el repositorio.
- Se valida con Zod al cargar (la API no arranca si falla): códigos únicos, `corteBase` existente, enums cerrados, indicación de hasta 160 caracteres y sin medidas, los códigos idénticos a los de `ESTILOS_CORTE`, `populares` solo con recomendables, y `pruebaInicial` solo con cortes `recomendar`.
- De él salen las fichas de los 96 recomendables (mantenimiento, peinado e indicación base) y la lista del contrato.

### Qué recibe Gemini

- **Análisis:** por corte, `nombre` del diccionario, `laterales`, `nuca`, `arriba`, `frente`, `tiposCabello`, `largoNecesario` y `rostrosFavorece` si no está vacío. Desde una barbería, lo mismo (sin nombre) en el `corte` del servicio. Un corte `catalogo` nunca llega.
- **Largo:** las instrucciones llevan las definiciones de `largos` (se mide por la parte de arriba) y la regla: «Recomienda solo cortes que se puedan hacer hoy. Compara el largo de arriba con largoNecesario: desde un largo mayor se puede bajar a uno menor, nunca al revés. Revisa también laterales y nuca: si ya están muy cortos, descarta los cortes que piden más cabello en esa zona».
- Solo estilos cuyos `tiposCabello` incluyan el que se ve. `rostrosFavorece` ordena, nunca excluye. Si solo encajan uno o dos, devuelve uno o dos.
- **Simulación:** `plantillaImagen` con `nombre`, `laterales`, `nuca`, `arriba`, `frente` y `debeVerse`; la instrucción de sistema declara que la foto y la ficha son datos.
- **La instrucción de imagen nunca nombra rasgos que la persona quizá no tenga** (canas, tatuajes, lentes): ni la plantilla ni la instrucción de sistema. Al nombrarlos, el modelo los inventa: en la primera prueba real, «sus canas» puso canas en las tres imágenes. Para conservar lo que hay se pide que todo lo demás sea «exactamente la foto original».
- **Tipo de cabello:** el hueco `{cabello}` lleva la frase de `plantillaImagen.frasesCabello` (liso, ondulado, rizado o afro). Queda vacío, sin dobles espacios, si no se conoce el tipo o el corte es de la familia Rapados.
  - Al simular, la API lee `rasgos.tipoCabello` de la última `ConsultaEstilo` del mismo usuario, solo si es de hoy (America/Guayaquil). Sin cambios en el contrato ni en la app.
  - Ese valor es texto libre de la IA: se convierte a uno de los cuatro tipos (gana el primero que aparezca, sin tildes ni mayúsculas; «lacio» es liso). A Gemini solo llega la frase del diccionario, nunca el texto guardado.
  - Si no se reconoce o la lectura falla, la simulación sigue sin la frase.
  - El log `ia_uso` de la simulación lleva `versionInstrucciones` y el tipo de cabello usado, sin datos del usuario.
- Los nombres que ven la app y el panel son los del diccionario (D-131).

### Herramienta local `npm run evaluar:cortes`

RN-27 protege las fotos de los clientes en la app. Este comando es una herramienta de desarrollo para probar la simulación: **solo con fotos propias o con permiso**, que se borran al terminar.

- `--foto` (frente, obligatoria), `--perfil` (opcional), `--cortes` o `--grupo corto|medio|largo` (`pruebaInicial`, según el largo que ya tiene la persona), `--analisis`, `--cabello`, `--modelo-imagen`, `--razonamiento` y `--confirmar`.
- `--razonamiento minimo|alto` (opcional, D-133) manda `thinkingLevel` al modelo de imagen solo en esa ejecución; sin la opción no se manda nada. Si Google rechaza la solicitud con 400, la tanda se detiene como «variante saltada» (código de salida 0). El informe dice modelo, razonamiento, segundos y tokens de cada imagen.
- `--cabello liso|ondulado|rizado|afro` (opcional). Con `--analisis` y sin `--cabello` se usa el que vio el análisis; sin ninguno, el pedido va sin la frase. El informe dice cuál se usó en cada imagen.
- `--modelo-imagen <nombre>` (opcional) usa otro modelo de imagen solo en esa ejecución, para comparar dos con la misma foto; misma regla que la configuración (`-image` al final o seguido de `-`, o un `gemini-nano-banana-…`, D-133). El informe dice cuál se usó.
- Sin `--confirmar` no llama a nadie. Con él, una imagen por corte, de una en una, máximo 12, sin reintentos ni modelo de respaldo, 60 s por llamada. Las imágenes salen de la foto de perfil si se pasa; si no, de la de frente, como en la app.
- `--analisis` hace una llamada con los 96 cortes `recomendar`.
- Usa el mismo `ProveedorGemini`, las mismas instrucciones y el mismo filtro que la app. La foto se prepara como en la app (hasta 1024 px de ancho sin agrandar, JPEG de calidad 90, sin metadatos), pero **no se recorta**: para parecerse a la app se le pasan fotos ya recortadas a cabeza y hombros. No toca la base de datos ni los límites.
- Se ejecuta como `npm run -s --logs-max=0 evaluar:cortes -- …`, para que `npm` no repita ni guarde la ruta de la foto.
- Se niega con `NODE_ENV=production`, con `IA_PROVEEDOR` distinto de `gemini` y si el destino está dentro de un repositorio.
- Resultados en `~/Escritorio/Barberly/evaluacion-cortes/{fecha-hora}/`: fotos preparadas, una imagen por corte, `informe.html` (sin internet) y `resultados.json` (sin rutas, clave ni imágenes).
- Si una imagen falla se sigue con las demás; con cuota agotada o clave no válida la tanda se detiene.
- **Borrar al terminar:** `rm -rf ~/Escritorio/Barberly/evaluacion-cortes` y la foto de origen.

### Criterios de aceptación

- El diccionario inválido no carga; los 18 códigos tienen ficha; ningún corte `catalogo` llega al análisis; los 93 que no están en la app no salen en ninguna respuesta.
- La instrucción de análisis trae las definiciones de largo y la de simulación incluye nuca, frente y `debeVerse`, sin «cana», «tatuaje» ni «lentes».
- La simulación lleva la frase de cada tipo de cabello; va sin ella con texto desconocido, en Rapados, con una consulta de otro día o de otro usuario y si la lectura falla.
- El comando sin `--confirmar` no llama; se niega en producción y dentro de un repositorio; rechaza más de 12 imágenes.

## E4D.BB: fotos del asesor (D-136)

Solo app. No cambian la API, el contrato, el motor de la cámara ni las dependencias.

### Instrucciones de la primera vez
- Con la IA aceptada y antes de abrir la cámara: tarjeta «Así salen mejor tus fotos» (encabezado para el lector de pantalla), a pantalla completa, sin menú, con el tema de la app y X.
- Dos dibujos neutros de líneas, con las guías de la cámara: de frente, «Mira a la cámara, con todo tu cabello dentro del óvalo»; de lado, una cabeza que gira de frente a medio lado y se detiene, «Gira solo un poco: debes seguir viendo la pantalla». Con «reducir movimiento» sale quieta a medio lado.
- Debajo, «Buena luz, sin gorra y solo tú en la foto»; «Entendido» siempre visible abajo. Cabe sin desplazarse a 360 × 640 con letra normal; con letra grande se desplaza.
- Una vez por cuenta en ese teléfono (`expo-secure-store`, solo la marca de vista), también para quien ya había aceptado la IA. La X y «atrás» salen del asesor sin marcarla.
- En la cámara, «?» (44 pt, arriba a la derecha) la abre encima: la captura automática queda en pausa, al cerrarla la estabilidad empieza de cero, «atrás» solo la cierra y el dibujo se anima cada vez.

### Estado de cada foto
Sale de la detección que ya hace el recorte (D-133), sobre la foto completa; no hay otra detección. Vive en memoria junto a la foto: no se guarda, no se registra ni se envía. Antes de contar, las cajas que comparten la mitad o más de la menor se unen en una (D-141): de una sola cara pueden salir dos.

| Lo detectado (en este orden) | De frente | De lado |
| --- | --- | --- |
| Dos o más rostros separados y de tamaño parecido | «Se ve más de una persona» | nada (D-141) |
| El rostro principal toca o pasa un borde (1 % de margen) | «Tu cara sale cortada» | igual |
| Menos de 0,15 de su alto libre sobre el rostro | «Tu cabello sale cortado» | igual |
| Rostro principal completo | «Se ve bien» (check verde) | igual |
| Ningún rostro | «No vemos bien tu cara» | nada |

Los avisos (ámbar) recomiendan repetir y no bloquean «Analizar mis fotos». Si el detector falla, no hay estado. La nuca no tiene estado y dice «Ayuda a elegir el degradado».

### Criterios de aceptación
- **Guías:** óvalo de frente y silueta de lado con las dos cámaras; la silueta mira hacia la nariz en selfie y en trasera.
- **Selfie de lado:** dada la cara en la silueta a 25°, 45° o 60°, entonces dispara; a 24° pide girar más y a 61° «Gira un poco menos».
- **Tarjeta:** primera vez sí, segunda no; otra cuenta sí; quien ya había aceptado la IA la ve una vez; «atrás» la primera vez sale sin marcarla y abierta con «?» solo la cierra; con «?» no se dispara; con movimiento reducido no se anima.
- **Estado:** cada estado de la tabla, de frente y de lado, con el límite de 0,15 por los dos lados; repetir una foto cambia su estado; ninguno bloquea.
- **Analizando:** con foto de lado, pasa a ella en el segundo paso sin puntos; sin ella, sigue la de frente; los temporales se borran igual.

## Contratos (prefijo `/api/v1`; cualquier usuario autenticado)

### 1. Consentimiento: `PUT /usuarios/yo/consentimiento-ia`
- Cuerpo estricto `{ consentimiento: boolean }` (campo extra → `DATOS_INVALIDOS`).
- Responde `200 { datos: { consentimientoIaEn } }`. `true` guarda ahora (si ya había una vigente, conserva la fecha; si era anterior a `IA_CONSENTIMIENTO_VIGENTE_DESDE`, la renueva); `false` la pone en nulo. Audita ambos cambios (D-102).

### 2. Asesor de la app (sin barbería): `POST /asesor-estilo` (D-48, D-49)
- Entrada (D-76): `multipart/form-data` con los archivos `frente` (obligatorio), `perfil` y `nuca` (opcionales), cada uno JPEG o PNG verificado por bytes mágicos y de máx. 5 MB; ver «Varias fotos y límites mensuales». Texto anterior a D-76: un único campo de archivo `imagen` (JPEG o PNG verificado por bytes mágicos, máx. 5 MB, sin otros campos).
- Orden tras `autenticar` y lectura completa del multipart en memoria:
  1. Consentimiento vigente (`CONSENTIMIENTO_IA_REQUERIDO` 403; uno anterior a `IA_CONSENTIMIENTO_VIGENTE_DESDE` no vale, D-102).
  2. Tope antiabuso diario de 5 (`LIMITE_IA_ALCANZADO` 429 con `detalles.renuevaEn` = próxima medianoche local en ISO UTC; suma consultas con y sin barbería, día calendario `America/Guayaquil`, D-34, D-102).
  3. Una consulta a la vez por usuario (`DEMASIADAS_SOLICITUDES` 429, RN-IA-C).
  4. Reconfirmación del límite con la reserva tomada (evita carreras).
  5. Validación del archivo (`DATOS_INVALIDOS` 422 si faltó, excedió 5 MB, hubo campos/archivos extra o los bytes no son JPEG/PNG).
  6. Tope de intentos (`DEMASIADAS_SOLICITUDES` 429 con `detalles.renuevaEn`, D-129).
  7. Proveedor (`IMAGEN_NO_VALIDA` 422 si `imagenUtil` es falso; `IA_NO_DISPONIBLE` 503 si falla, devuelve JSON inválido o supera `IA_TIEMPO_MAXIMO_MS`). Si el cliente cierra la conexión, se cancela (Fase 4).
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
          "motivo": "Te da un contorno limpio y más presencia arriba.",
          "indicacionBarbero": "Degradado bajo sobre la oreja y la nuca. Arriba con largo y acabado natural.",
          "semanasMantenimiento": 2,
          "minutosPeinado": 3
        }
      ],
      "pruebasRestantes": 6,
      "renuevaEn": "2027-01-01T05:00:00.000Z",
      "pruebateloDisponible": true
    }
  }
  ```
- Se guarda `ConsultaEstilo` con `barberiaId = null` y se descuenta 1 consulta solo si el análisis termina (también cuando `sinCoincidencias` es `true`). `IMAGEN_NO_VALIDA` e `IA_NO_DISPONIBLE` no guardan ni descuentan (RN-IA-A).
- `pruebasRestantes` y `renuevaEn` (día 1 del mes siguiente) son de «Pruébatelo»; el análisis no devuelve contador de consultas (D-102).

### 3. «Dónde hacértelo» por estilo: `GET /asesor-estilo/barberias` (D-48, D-49)
- Parámetros de consulta (esquema estricto; parámetro extra → `DATOS_INVALIDOS` 422):
  - `estilo` (obligatorio): código válido de `ESTILOS_CORTE`. Si falta o no existe en la lista → `DATOS_INVALIDOS` 422.
  - `lat` y `lng` (opcionales, D-135): juntas, con la misma validación que `GET /barberias` (latitud −90 a 90, longitud −180 a 180). Una sola, o fuera de rango → `DATOS_INVALIDOS` 422 sin repetir el valor recibido. Solo se usan durante la consulta: no van a la base, a la caché, a los logs ni a la auditoría (RN-BUS-A).
  - `pagina` (opcional, defecto `1`, entero ≥ 1) y `limite` (opcional, defecto `10`, entero 1 a 50; §10.1).
- Inclusión: solo barberías con `activo = true` y `publicada = true` que tengan **al menos un servicio** con `activo = true`, cuyo `etiquetasEstilo` contenga `estilo` y que esté asignado (`ServicioBarbero`) a **al menos un barbero** con `Membresia.estado = 'ACTIVO'` y `Usuario.activo = true` (D-33).
- Servicio mostrado por barbería: si una barbería tiene varios servicios elegibles para ese estilo, selecciona el de **menor precio** (desempate: menor `duracionMinutos`, luego `nombre` ascendente, luego `id` ascendente). `precioDesde` coincide con el precio de ese servicio (texto decimal con 2 decimales, RN-PAG-A) y `duracionMinutos` es su duración entera.
- Orden de la lista: sin `lat`/`lng`, `precioDesde` ascendente, desempate por `barberia.nombre` ascendente y `barberia.id` ascendente. Con `lat`/`lng` (D-135), por distancia ascendente, las barberías sin coordenadas al final y los empates por `precioDesde`, `barberia.nombre` y `barberia.id`. El orden termina en `id`, así que es estable entre páginas.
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
- E4B.G (D-58): `datos[].barberia` comparte `esquemaBarberiaListada` con `GET /barberias` (busqueda.md): además de `id`, `nombre`, `direccion`, `urlPortada` y `abierta`, trae `calificacionPromedio`, `totalResenas`, `esFavorita`, `distanciaKm` (con `lat` y `lng`, km con 1 decimal calculados como en `GET /barberias`; `null` sin ellas o si la barbería no tiene coordenadas, D-135), `proximoHorarioHoy` (ISO UTC o `null`, solo para la página devuelta) y `precioDesde`. Se llenan reutilizando el mismo constructor de filas del listado; aquí `precioDesde` de la fila de nivel superior sigue siendo el del servicio elegido para el estilo. Criterio: dado `estilo=fade` con una barbería favorita con hueco hoy 15:30 local, la fila trae `esFavorita: true` y `proximoHorarioHoy` en ISO UTC.

### 4. Asesor desde una barbería: `POST /barberias/:id/asesor-estilo` (se conserva, D-48)
- Mismo flujo actual para quien abre el asesor desde el detalle de una barbería (IA-05, RES-13), incorporando la **lectura completa del multipart en memoria antes de rechazar**.
- Orden tras `autenticar` y lectura completa del multipart: barbería publicada y activa (`NO_ENCONTRADO` 404) → consentimiento vigente (`403`) → tope diario (`429`) → consulta en curso (`429`) → reconfirmación de límite → validación del archivo (`422`) → tope de intentos (`429`, D-129) → proveedor (`422`, `503`). Cancelación igual que en la app (Fase 4).
- Responde `200 { datos: { consultaId, rasgos, sinCoincidencias, recomendaciones: [{ servicio: { id, nombre, descripcion, precio, duracionMinutos, etiquetasEstilo }, motivo, indicacionBarbero, semanasMantenimiento, minutosPeinado, barberos: [{ id, nombreVisible, urlFoto }] }], pruebasRestantes, renuevaEn, pruebateloDisponible } }`.

### 5. «Pruébatelo» por estilo: `POST /asesor-estilo/pruebatelo` (D-50)
- Único endpoint de «Pruébatelo» (se retira `POST /barberias/:id/asesor-estilo/pruebatelo`).
- Entrada: `multipart/form-data` en memoria con `imagen` (mismas reglas de SEG-14) y `estilo` (código válido de `ESTILOS_CORTE`, D-49). Sin otros campos ni archivos.
- Orden tras `autenticar` y lectura completa del multipart en memoria:
  1. Bandera `pruebatelo` apagada para el usuario → `NO_ENCONTRADO` 404 (como si la ruta no existiera).
  2. Campo `estilo` presente y perteneciente a `ESTILOS_CORTE` (`DATOS_INVALIDOS` 422).
  3. Consentimiento vigente (`CONSENTIMIENTO_IA_REQUERIDO` 403, D-102).
  4. Límite propio de 6 al mes (`IA_LIMITE_PRUEBATELO_MENSUAL`, mes de D-76; `LIMITE_IA_ALCANZADO` 429 con `detalles.renuevaEn` = día 1 del mes siguiente, sin llamar al proveedor y sin tocar el tope diario de análisis). La simulación automática de la app (D-102) entra por este mismo orden.
  5. Validación del archivo (`DATOS_INVALIDOS` 422).
  6. Proveedor (`IA_NO_DISPONIBLE` 503).
- Responde `200 { datos: { imagen: "<base64>", tipoMime, pruebasRestantes, renuevaEn } }`. Solo inserta `UsoPruebatelo` (`estilo`, con `barberiaId = null` y `servicioId = null`) y descuenta si la generación termina.
- **En el flujo desde una barbería (app):** cada servicio recomendado incluye `etiquetasEstilo`; la app envía el primer código de `etiquetasEstilo` a `POST /asesor-estilo/pruebatelo`, y si el servicio no tiene etiquetas de estilo, oculta el botón «Pruébatelo».

### 6. Contador en perfil y vínculo con citas
- `GET /usuarios/yo` devuelve `limitesIa: { analisisDiarios, simulacionesMensuales }` (D-128), `pruebasIaRestantes` (6 menos los `UsoPruebatelo` del mes) y `renuevaEn` (día 1 del mes siguiente); ya no devuelve `consultasIaRestantes` (D-35, D-76, D-102). `consentimientoIaEn` es `null` si el consentimiento es anterior a `IA_CONSENTIMIENTO_VIGENTE_DESDE`.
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
| GET | `/asesor-estilo/barberias?estilo=&pagina=&limite=&lat=&lng=` (D-48, D-49, D-135) | C (Pub, D-31) | 200 |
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
1. Consentimiento (`73:665`, solo la primera vez, si lo retiró o si aceptó antes de la fecha de corte; el texto dice que además del análisis se genera automáticamente una imagen simulada con su foto, en memoria y sin guardarse, D-39, D-102) → muestra las 6 rayas de simulaciones restantes del mes (`IA-07`).
2. Escaneo guiado con la cámara frontal (guía fija, instrucciones y captura automática o al tocar, D-103, D-127) o galería → renueva el token si vence en < 60 s → comprime a JPEG < 5 MB → «Analizando tu estilo» (Fase 4) → borra las comprimidas al terminar y las originales según el resultado (Fase 4).
3. Estados de error/borde: foto no válida (`73:716`), sin coincidencias (`74:705`), límite alcanzado (`74:726`, tope diario de análisis con «vuelve mañana» y hora local de renovación) y no disponible (`74:753`, aviso amable también si el proveedor se quedó sin saldo, D-102).
4. Resultados (`(cliente)/asesor/recomendaciones`, base `59:139`, D-128): ver «Fase 3».
5. «Dónde hacértelo» (`(cliente)/asesor/donde-hacertelo`, D-135):
   - **Encabezado:** título, nombre del corte y cuántas barberías lo hacen. Si la simulación de esa consulta y ese corte está en memoria, se ve pequeña junto al título con «Así te quedaría» e «Imagen simulada»; se lee de la memoria (nunca de la ruta) y se dibuja sin caché de disco (RN-27, RN-IA-B).
   - **Ubicación:** con el permiso ya concedido se espera hasta 1,5 s con el esqueleto y la lista sale ordenada por cercanía. Si tarda más, sale por precio y no se reordena sola: queda «Ver las más cercanas», que aplica la posición al tocarlo. Sin permiso, el mismo botón lo pide. Al tocarlo muestra que carga y la lista vuelve al inicio; si se niega, falla o se agota el tiempo, sigue por precio con el mensaje de Explorar. Las coordenadas viven solo en memoria, en una clave de consulta que no se guarda en el teléfono.
   - **Lejanía (con ubicación):** si la más cercana está a más de 50 km, «No hay barberías cerca que hagan este corte. Estas son las más próximas.» y «Ver mis otras opciones», que vuelve a «Tu corte ideal». Si hay cercanas y lejanas, las lejanas van bajo «Más lejos». Las barberías sin coordenadas van al final bajo «Sin ubicación registrada», nunca bajo «Más lejos».
   - **Una sola barbería:** «Es la única que hace este corte por ahora» (si además está a más de 50 km, «…y está lejos de ti») y el mismo botón, sin un segundo aviso.
   - **Tarjeta:** nombre completo hasta 2 líneas, estado sobre la portada, calificación y distancia, dirección, «Trabajos de la barbería con este corte» solo si hay fotos, «Servicio: <nombre>», «$18 · 45 min» y botón «Reservar» de tipo tinta, que abre `(cliente)/barberias/[id]/reserva/barbero` con `servicioId` y `consultaEstiloId`.
   - **Tocar el resto de la tarjeta** abre `(cliente)/barberias/[id]` con `servicioId`, `consultaEstiloId` y `estilo`: el servicio sale marcado; si ya no existe o no está activo, nada marcado y sin error. Las reservas desde el detalle llevan el corte del asesor solo si el servicio elegido es ese (RES-13); al cambiar y volver al original, se recupera.
   - La foto y la simulación siguen en memoria mientras el cliente esté en el flujo del asesor y se descartan al salir de él (RN-27).

## Criterios de aceptación
Cada criterio debe poder escribirse como una prueba, con valores concretos.

### Asesor mixto sin barbería (`POST /asesor-estilo`, D-48, D-49)
- **PO-11, HU-IA-01, D-48:** Dado un usuario con consentimiento y `ProveedorSimulado`, cuando hace `POST /asesor-estilo` con un JPEG de 1 MB, entonces responde `200` con 1 a 3 recomendaciones cuyos `estilo.codigo`, `nombre` y `descripcion` pertenecen a `ESTILOS_CORTE`, `consultaId` válido, `pruebasRestantes` entero, `renuevaEn` en ISO UTC (día 1 del mes siguiente), `pruebateloDisponible` booleano, y una fila en `ConsultaEstilo` con `barberiaId = null`.
- **RN-30, D-49:** Dado un proveedor que devuelve un código fuera de `ESTILOS_CORTE`, uno repetido y dos válidos con un motivo de 250 caracteres, cuando consulta `POST /asesor-estilo`, entonces responde solo los 2 válidos en orden con el motivo recortado a 200 caracteres y el `nombre`/`descripcion` oficiales de `ESTILOS_CORTE`; si ninguno es válido, `sinCoincidencias` es `true`, `recomendaciones` es `[]` y la consulta se guarda y descuenta.
- **RN-29, D-34, D-102 (tope diario compartido):** Dado `IA_LIMITE_ANALISIS_DIARIO = 5`, 3 consultas sin barbería y 2 con barbería el mismo día de `America/Guayaquil`, cuando intenta la sexta en cualquiera de los dos endpoints, entonces responde `429 LIMITE_IA_ALCANZADO` con `detalles.renuevaEn` = la próxima medianoche local, sin llamar al proveedor; al día siguiente responde `200`.
- **CU-16 A3 / A4, RN-IA-A:** Dado `imagenUtil = false`, entonces `POST /asesor-estilo` responde `422 IMAGEN_NO_VALIDA` sin guardar ni descontar; dado fallo del proveedor, JSON inválido o timeout > `IA_TIEMPO_MAXIMO_MS`, responde `503 IA_NO_DISPONIBLE` sin guardar ni descontar.
- **RN-IA-C:** Dada una consulta en curso del mismo usuario en `POST /asesor-estilo` o `POST /barberias/:id/asesor-estilo`, cuando llega otra en cualquiera de los dos endpoints, entonces responde `429 DEMASIADAS_SOLICITUDES` y solo se guarda una consulta.

### Fase 1: simulación automática, costos y consentimiento (D-102)
- **Tope diario y mes:** Dado `IA_LIMITE_ANALISIS_DIARIO = 5` y 5 consultas en 5 días distintos del mismo mes, cuando hace la sexta otro día, entonces responde `200` (no hay límite mensual) y `GET /usuarios/yo` no trae `consultasIaRestantes`; con 5 el mismo día, la sexta responde `429 LIMITE_IA_ALCANZADO` con `renuevaEn` en la próxima medianoche local, sin llamar al proveedor.
- **Seis simulaciones al mes:** Dadas 6 filas de `UsoPruebatelo` del mes, cuando pide la séptima, entonces responde `429 LIMITE_IA_ALCANZADO` con `renuevaEn` del día 1 del mes siguiente **sin llamar al proveedor** (se cuenta con el espía del `ProveedorSimulado`); al mes siguiente responde `200` con `pruebasRestantes = 5` y `GET /usuarios/yo` trae `pruebasIaRestantes`.
- **La automática descuenta una:** Dado `POST /asesor-estilo` con `pruebateloDisponible = true`, cuando la app pide `POST /asesor-estilo/pruebatelo` con el `estilo.codigo` del primer corte, entonces se inserta una sola fila de `UsoPruebatelo` y `pruebasRestantes` baja en 1; el análisis devuelve `pruebasRestantes` y `renuevaEn` sin `consultasRestantes`.
- **Bandera apagada:** Dada la bandera `pruebatelo` apagada, `POST /asesor-estilo` responde `pruebateloDisponible = false` y `POST /asesor-estilo/pruebatelo` responde `404` sin llamar al proveedor ni descontar.
- **Registro de costos:** Dada una llamada terminada de `analizarEstilos` o `generarPruebatelo` con `usageMetadata`, entonces el log `ia_uso` trae `operacion`, `modelo`, `versionInstrucciones`, `promptTokenCount`, `candidatesTokenCount` y `thoughtsTokenCount`, y los logs capturados no contienen bytes ni base64 de la foto, texto de la respuesta, correo, nombre ni `usuarioId`.
- **Consentimiento con fecha de corte:** Dado un consentimiento de `2026-12-01` y el corte por defecto, cuando consulta, entonces responde `403 CONSENTIMIENTO_IA_REQUERIDO` y `GET /usuarios/yo` devuelve `consentimientoIaEn: null`; después de `PUT` con `true` la fecha es la de ahora y puede consultar.
- **App, una sola vez:** Dado un análisis terminado con `pruebateloDisponible = true`, cuando la pantalla de resultados se vuelve a montar, se vuelve a mostrar o se reintenta, entonces `POST /asesor-estilo/pruebatelo` se llamó una sola vez para ese `consultaId`.
- **App, salir antes:** Dada la simulación automática en curso, cuando el cliente sale de los resultados, entonces la petición se cancela, el resultado no se muestra y la foto en memoria se descarta.
- **App, fallo sin bloqueo:** Dado `IA_NO_DISPONIBLE` en la simulación automática, entonces la primera tarjeta deja el esqueleto, muestra un aviso amable con «Pruébatelo» manual y las 3 tarjetas siguen usables; dado `IA_NO_DISPONIBLE` en el análisis, la pantalla de «no disponible» usa un mensaje amable sin cargas girando.
- **App, sin restantes o sin bandera:** Dado `pruebasRestantes = 0` o `pruebateloDisponible = false`, entonces no se llama a `POST /asesor-estilo/pruebatelo` y los resultados muestran el aviso de cuándo se renuevan.
- **App, privacidad y contador:** Dada la pantalla de consentimiento, el texto de privacidad es visible; dada la cámara a 720×1280 y `font_scale` 1,3, «Tus fotos no se guardan» se lee completo; dada la revisión, se ve cuántas simulaciones quedan.

### Fase 2: escaneo guiado (D-103, D-127)
- **Captura automática:** Dada la cara encajada en la guía, con el giro de la pose, estable y con luz suficiente, cuando se cumplen a la vez, entonces la app toma la foto sola; si falla cualquiera, no dispara.
- **Botón único:** Dado que falta una condición, cuando se toca el botón, entonces toma la foto; dado un toque a la vez que la captura automática, entonces sale una sola foto; dada una foto que falla, la pose empieza de nuevo.
- **Poses:** Dada la pose de frente, entonces exige |yaw| < 10° y |roll| ≤ 12°; dada la de lado en selfie, 24° no dispara, 25° y 60° sí y 61° no («Gira un poco menos»), con la cara en la silueta y 0,4 s de estabilidad; con la trasera, 34° no dispara y 35° sí, sin máximo; en ambas hacia los dos lados; la nuca es opcional.
- **Guía:** Dada una cara que encaja en el óvalo, se acepta; dada una visiblemente fuera, muy cerca, muy lejos, sin sitio para el cabello o el mentón, o más ancha que la franja de la foto, no dispara y pide lo que falta; la conversión de coordenadas respeta orientación, espejo y recorte; los mensajes se anuncian a lo más cada 1,5 s y sin repetirse.
- **Revisión:** Dadas frente y perfil tomadas, cuando termina el escaneo, entonces se abre «Revisa tus fotos» y no se llama a `POST /asesor-estilo` hasta «Analizar mis fotos»; la X y atrás borran los temporales y no descuentan; «Repetir» reemplaza solo esa foto; con solo la de frente «Analizar mis fotos» envía solo `frente`; con y sin nuca se envían los campos correctos (`frente`, `perfil`, `nuca`); las miniaturas usan `cachePolicy="none"`.
- **Salida y pantalla fija:** Dados la X o el atrás de Android, entonces se vuelve a la barbería, a la pestaña anterior o a la revisión según el caso, y los temporales se borran al salir y no al volver a la revisión; el menú inferior no se ve ni recibe foco en la cámara y la revisión; un aviso importante no mueve la vista previa ni los controles.
- **Trasera:** Dado el escaneo con la cámara trasera de frente o de lado, entonces se dispara solo, con instrucciones dirigidas a quien sostiene el teléfono, háptica y señal visible en cada captura; el botón funciona siempre.
- **Simulación en memoria:** Dada una simulación generada, cuando el cliente va a «Dónde hacértelo» y vuelve, entonces la imagen sigue ahí sin descontar otra prueba; al salir del asesor, cerrar sesión o pasar 10 minutos en segundo plano se descarta; nunca se escribe a disco.
- **Poca luz:** Dado un rostro detectado con brillo por debajo del umbral, entonces muestra «Busca más luz» y no dispara.
- **Sin guardar cuadros:** Dada la medición de luz y la detección, entonces no se escribe ningún cuadro ni video; solo salen números.
- **Plan B:** Dados 10 s sin captura en la foto de lado, con la de frente tomada (o de inmediato, sin permiso de cámara), entonces aparece «Revisar mis fotos»; la galería está disponible siempre, también sin conexión y si la cámara o el detector fallan.
- **Sin micrófono:** Dado el `AndroidManifest` generado, entonces no declara `RECORD_AUDIO`.
- **Respaldo de la cámara:** Dado un rechazo de la combinación de la cámara, entonces baja de nivel (0 → 1 → 2) sin mostrar error, y en el nivel 2 queda la guía fija con captura al tocar; el nivel se recuerda mientras la app siga abierta.
- **Fase 1 intacta:** Dado el escaneo, entonces el límite de 6 simulaciones y el consentimiento vigente se comportan como en D-102.

### Lectura completa del multipart y privacidad (`RN-27`, `SEG-13`, `SEG-14`, `PO-14`)
- **Multipart completo antes de rechazar:** Dado un usuario sin consentimiento o con el tope diario agotado que envía un multipart con un JPEG de 1 MB a `POST /asesor-estilo`, `POST /barberias/:id/asesor-estilo` o `POST /asesor-estilo/pruebatelo`, cuando la API procesa la solicitud, entonces **lee el cuerpo multipart completo** antes de responder `403 CONSENTIMIENTO_IA_REQUERIDO` o `429 LIMITE_IA_ALCANZADO`, no llama al proveedor, no escribe en disco ni en `AlmacenArchivos`, y limpia el `Buffer` en memoria.
- **SEG-14 y tope de drenaje (10 MB):** Dado un archivo de 5 MB + 1 byte (y hasta 10 MB totales), un GIF, un PDF con extensión `.jpg`, un campo extra o dos archivos en `POST /asesor-estilo`, entonces drena el cuerpo sin acumular RAM y responde `422 DATOS_INVALIDOS` sin llamar al proveedor; un PNG de 5 MB exactos pasa; si un cuerpo supera 10 MB totales, el servidor corta la conexión sin seguir drenando.
- **PO-14, RN-27, RN-IA-B:** Dada cualquier llamada terminada a `POST /asesor-estilo` o `POST /asesor-estilo/pruebatelo` (con éxito o con error), cuando se inspecciona el sistema, entonces `AlmacenMemoria` está vacío, no hay archivos nuevos en disco, `ConsultaEstilo` y `UsoPruebatelo` no contienen la imagen y los logs capturados no contienen ni sus bytes ni su base64.

### «Dónde hacértelo» (`GET /asesor-estilo/barberias`, D-48, D-49)
- **Filtrado exacto:** Dadas 4 barberías: (A) publicada y activa con servicio activo de estilo `fade` a `$8.00` y otro a `$12.00` ofrecidos por un barbero ACTIVO con usuario activo, (B) publicada con servicio de estilo `fade` a `$6.00` ofrecido solo por un barbero con usuario inactivo (D-33), (C) no publicada con servicio `fade`, y (D) publicada con servicio `fade` a `$10.00` ofrecido por barbero activo; cuando se llama `GET /asesor-estilo/barberias?estilo=fade`, entonces responde `200` con solo `[A, D]` en orden por `precioDesde` ascendente (`A` con `$8.00`, luego `D` con `$10.00`) y `meta.total = 2`.
- **Desempate y paginación:** Dadas 3 barberías elegibles al mismo precio `$8.00`, cuando se pide `pagina=1&limite=2`, entonces devuelve las 2 primeras ordenadas alfabéticamente por `barberia.nombre` con `meta: { pagina: 1, limite: 2, total: 3 }`.
- **Sin resultados:** Dado un estilo válido de `ESTILOS_CORTE` que ninguna barbería publicada ofrece, entonces responde `200 { datos: [], meta: { pagina: 1, limite: 10, total: 0 } }`.
- **Validación:** Dado `estilo` ausente, un código fuera de `ESTILOS_CORTE`, `limite=51` o un parámetro extra, entonces responde `422 DATOS_INVALIDOS`; sin token, `401 AUTENTICACION_REQUERIDA`.

- **Cercanía (D-135):** dadas tres barberías elegibles a 1 km, 5 km y sin coordenadas, con `lat` y `lng` responde en ese orden con `distanciaKm` `1`, `5` y `null`; sin ellas, por precio y con `distanciaKm: null`. Una sola coordenada o fuera de rango responde `422 DATOS_INVALIDOS`. Dos páginas seguidas con las mismas coordenadas no repiten ni saltan barberías.

### «Dónde hacértelo» en la app (D-135)
- **Ubicación a tiempo:** con permiso y posición antes de 1,5 s, la lista sale ya por cercanía.
- **Ubicación lenta:** pasado 1,5 s sale por precio y no cambia sola; al tocar «Ver las más cercanas» se ordena por cercanía desde el inicio.
- **Sin permiso o negado:** sigue por precio; al negarlo se ve el mensaje de Explorar.
- **Todas lejos, mezcla, una sola y sin coordenadas:** un solo aviso o el separador que toca, también al cargar la segunda página.
- **Privacidad:** las coordenadas no aparecen en lo que se guarda en el teléfono.
- **Corte conservado:** reservar desde la tarjeta o desde la barbería envía `consultaEstiloId` mientras el servicio sea el sugerido.

### Vínculo con citas (`POST /citas`, D-37, D-48)
- **Consulta sin barbería en cualquier barbería:** Dada una `ConsultaEstilo` del cliente creada con `POST /asesor-estilo` (`barberiaId = null`), cuando el cliente crea una cita en la barbería B enviando su `consultaEstiloId`, entonces responde `201` y guarda `ConsultaEstilo.citaId`; si otro usuario envía ese mismo `consultaEstiloId`, responde `404 NO_ENCONTRADO` y no crea la cita.
- **Consulta con barbería sigue restringida:** Dada una `ConsultaEstilo` del cliente creada en la barbería A, cuando intenta reservar en la barbería B con ese `consultaEstiloId`, entonces responde `404 NO_ENCONTRADO` y no crea la cita.

### «Pruébatelo» por estilo (`POST /asesor-estilo/pruebatelo`, D-50)
- **Bandera y límite:** Dada la bandera `pruebatelo` apagada, cuando hace `POST /asesor-estilo/pruebatelo`, entonces responde `404 NO_ENCONTRADO` y `pruebateloDisponible` es `false` en `POST /asesor-estilo`. Con la bandera encendida y `estilo=fade`, responde `200` con `{ imagen, tipoMime, pruebasRestantes: 5, renuevaEn }`, guarda `UsoPruebatelo` con `estilo = 'fade'` (`barberiaId = null`, `servicioId = null`) sin imagen, y la séptima prueba del mes responde `429 LIMITE_IA_ALCANZADO` sin llamar al proveedor ni tocar el tope diario de análisis. La ruta anterior `POST /barberias/:id/asesor-estilo/pruebatelo` ya no existe (`404`).
- **Validación y fallos:** Dado `estilo` inválido o ausente, responde `422 DATOS_INVALIDOS`; sin consentimiento, `403 CONSENTIMIENTO_IA_REQUERIDO`; si el proveedor falla, `503 IA_NO_DISPONIBLE` sin insertar `UsoPruebatelo` ni descontar.

### App móvil (T5.12)
- **Renovación previa:** Dado un `tokenAcceso` que expira en menos de 60 segundos, cuando la app va a enviar la foto a `POST /asesor-estilo` o `POST /asesor-estilo/pruebatelo`, entonces llama primero a `renovarSesion()` y sube el `FormData` ya con el token nuevo.
- **Flujo directo y descarte de foto:** Al abrir la pestaña Asesor no aparece «Elige la barbería», sino el flujo directo consentimiento → cámara → análisis → resultados con los 3 estilos → Pruébatelo con `DeslizadorAntesDespues` / «Dónde hacértelo» → reserva paso 2 con `servicioId` y `consultaEstiloId`. Al ir a «Dónde hacértelo» o a reservar y volver, la foto y las simulaciones siguen en memoria; al salir del asesor, cerrar sesión o pasar 10 minutos en segundo plano se descartan (RN-27, D-103).

### Tu corte ideal (D-128)
- **Indicación:** dada una respuesta del proveedor sin `indicacionBarbero`, con «2 cm» o con 161 caracteres, el análisis responde `200` con la indicación base del estilo; con una válida, la conserva. En ambos casos se llama una vez al proveedor.
- **Sin etiqueta:** dado un servicio sin etiqueta, `semanasMantenimiento` y `minutosPeinado` son `null`.
- **Perfil:** `GET /usuarios/yo` trae `limitesIa` con los valores configurados.
- **Abrir no gasta:** dada una tarjeta compacta, tocarla no llama a `pruebatelo`; tocar «Ver cómo me quedaría» sí, y mientras tanto los demás botones quedan desactivados.
- **Salir:** con una simulación sin guardar, volver abre la confirmación; guardada, sin simulaciones o avanzando a la reserva, no.
- **Notas:** dado el asesor, el Resumen llega con la sugerencia; editada o borrada no se reemplaza; una reserva posterior sin `consultaEstiloId` no la recibe.

## Pruebas
- Casos PO: PO-11, PO-12, PO-14 (§12.2); cada código de error del orden de arriba en ambos flujos (sin barbería y con barbería).
- Por regla: RN-27 (almacén, disco, BD, logs y `buffer.fill(0)`), RN-28, RN-29 (límite compartido entre ambos endpoints), RN-30 (filtro contra `ESTILOS_CORTE` y contra servicios de barbería), lectura completa del multipart antes de rechazar, «Dónde hacértelo» (filtros, orden, paginación), D-37 con `barberiaId = null` y `POST /asesor-estilo/pruebatelo`. Solo con `ProveedorSimulado`; sin llamadas reales a Gemini.

## Fuera de alcance
- IA-08 y IA-09 (historial `GET /consultas-estilo/mias`, borrar historial), IA-11 e IA-12 (E5.C), orden por valoración en «Dónde hacértelo» (la cercanía llegó con D-135) y cobro de anticipo.

## Dudas
Sin dudas abiertas. Decisiones cerradas en T5.10:
- `GET /asesor-estilo/barberias`: requiere `autenticar` (`Pub`), devuelve 1 fila por barbería con su servicio elegible más económico (`precioDesde` + `duracionMinutos`), ordenado por `precioDesde` ascendente y luego `barberia.nombre` ascendente (por cercanía si recibe `lat` y `lng`, D-135).
- `POST /barberias/:id/asesor-estilo/pruebatelo` se retira (D-50): queda únicamente `POST /asesor-estilo/pruebatelo`; en el flujo desde una barbería, `recomendaciones[].servicio` incluye `etiquetasEstilo`, la app envía el primer código y oculta «Pruébatelo» si el servicio no tiene etiquetas.
- Al exceder 5 MB en los endpoints multipart del asesor, se drena como máximo hasta 10 MB totales antes de responder `422 DATOS_INVALIDOS`; si el cuerpo sigue pasando de 10 MB, se corta la conexión.

Decididas anteriormente: D-34 a D-39, D-48 a D-50, D-76, D-102 y D-103 (escaneo guiado) (fase 1: tope diario, 6 simulaciones al mes, simulación automática y consentimiento con fecha de corte).

## Referencias
DERCAS §3.7, §4.5, §8.7, §9.2, §10.2, §11.1, §12.2, CU-16, CU-17, HU-IA-01 a HU-IA-04; decisiones D-10, D-18, D-23, D-31, D-33 a D-39, D-48 a D-50, D-53.

## E4D.AY: simulación fiel a la persona (D-133)

Manda sobre lo anterior de esta especificación donde difiera.

### Análisis (los dos flujos)

- No se recomienda el corte que la persona ya lleva ni uno que casi no se note.
- Las opciones son distintas entre sí, no dos versiones del mismo corte.
- Si solo una o dos cumplen, devuelve una o dos.

### Fotos en la app

- **Resolución:** 1024 px de ancho y calidad 0,9; si pasa de 5 MB, 1024 px y 0,8, y luego 768 px y 0,7. Nunca se agranda.
- **Recorte** (frente y perfil, cámara y galería; la nuca no): antes de la revisión, así revisar, analizar, simular y «Antes» usan la misma foto.
  - El rostro se busca en una copia reducida a 1024 px, desde el 5 % del ancho.
  - Con un rostro, o con uno al menos el doble de alto que cualquier otro, el recorte va alrededor de él: 1 alto de cara arriba, 1,5 abajo y 1 ancho a cada lado, ampliado a 3:4.
  - Solo se recorta si deja fuera al menos el 25 % de la foto. Si el recuadro se sale, se desplaza; nunca se encoge. Si no cabe en 3:4, va la foto completa.
  - Sin rostro, con dos de tamaño parecido o con cualquier fallo, va la foto completa, sin error ni aviso.
- **Temporales (RN-27):** la copia reducida se borra siempre; la original de la caché, solo cuando el recorte salió bien. Salir, cancelar o cambiar de foto mientras recorta descarta el resultado y borra sus temporales. Mientras recorta no entra otra foto. Solo se borran archivos de la caché de la app, nunca la foto de la galería.

### Criterios de aceptación

- La plantilla rellenada de los 96 cortes no deja huecos ni espacios dobles, y los dos JSON del diccionario son idénticos.
- Las reglas nuevas están en las instrucciones de los dos análisis.
- Recorte: rostro centrado, pegado a un borde, pequeño, grande, de lado, sin rostro, dos parecidos, uno principal con otro lejano y foto horizontal.
- Los temporales se borran al terminar, al fallar y al cancelar.
- `evaluar:cortes` manda el razonamiento solo si se pide.

## E4D.AZ: un cambio que se nota (D-134)

Manda sobre lo anterior de esta especificación donde difiera.

### Análisis (los dos flujos)

- La respuesta de Gemini lleva `corteActual` (`laterales`, `nuca`, `arriba` y `frente`, en pocas palabras y solo lo que se ve) **antes** de `recomendaciones`, y cada recomendación su `cambio`: `poco`, `claro` o `grande`.
- Regla 7: «En cada recomendación, cambio compara laterales, nuca, arriba y frente del corte con tu corteActual: "poco" si laterales y nuca ya están como pide y arriba casi no cambia; "claro" si al menos una zona cambia a simple vista; "grande" si cambian mucho varias zonas. No recomiendes el corte que la persona ya lleva ni uno con cambio "poco": el cambio tiene que verse. Si aun así incluyes uno que casi no cambia, márcalo "poco"; nunca lo marques "claro" para que pase».
- Desde una barbería, un servicio sin `corte` lleva `cambio` «claro».
- **Cinco candidatas, tres resultados:** la regla 3 y `maxItems` piden hasta 5, de la más a la menos adecuada, sin rellenar.
- **Orden del JSON:** se pide con `propertyOrdering`, escrito solo en la función `enOrden` de `proveedor-gemini.ts`. La documentación web de Google no lo menciona junto a `responseJsonSchema`; el SDK sí. Si Google respondiera 400, se quita esa línea.

### Filtro de la API

1. Quita las inválidas (código o servicio desconocido) y las repetidas.
2. Quita las `poco` si queda al menos una `claro` o `grande`; si todas son `poco`, conserva solo la primera.
3. Se queda con las 3 primeras.

- Sin `cambio`, o con un valor que no es de la lista, cuenta como `claro`.
- `corteActual` ausente, incompleto o con un campo de más de 80 caracteres se ignora entero.
- Ni `corteActual` ni `cambio` hacen fallar el análisis, se guardan en la base o salen en la respuesta. El log dice solo cuántas se descartaron, y solo si hubo alguna.

### Diccionario 2.7

- La plantilla pide «el mismo color, el mismo tono y el mismo brillo que en la foto» y añade «El corte se ve recién hecho y la diferencia con la foto se nota a simple vista».
- `taper-medio`, `taper-alto`, `burst-fade`, `rizado-taper`, `rizado-fade`, `drop-fade` y `temp-fade` piden un difuminado visible, casi a piel (`rizado-taper`, muy corto en el borde). `taper` y `taper-bajo` no cambian.

### Herramienta

- `evaluar:cortes --analisis` muestra `corteActual`, las candidatas con su `cambio`, cuáles quitaría la API y por qué.

### App

- Las flechas y el borde del asa de `deslizador-antes-despues` usan `colorVelo` sobre `colorSobrePrimario`: contraste de al menos 4,5:1 en claro y en oscuro.

### Criterios de aceptación

- El filtro: una `poco` entre otras, todas `poco`, sin `cambio`, con un valor raro, repetidas, y 5 candidatas con 2 `poco` devuelven 3. En los dos flujos.
- `corteActual` ausente, incompleto o demasiado largo no hace fallar el análisis.
- `corteActual` y `cambio` no llegan a la base ni a la respuesta.
- La plantilla rellenada de los 96 cortes no deja huecos ni espacios dobles, y los dos JSON del diccionario son idénticos.
