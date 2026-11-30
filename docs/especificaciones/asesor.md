# Especificación: asesor

## Propósito
Analizar en memoria la foto del cliente y recomendar hasta 3 servicios activos de la barbería elegida, con consentimiento y límite diario (T5.1, D-23).

Pendiente de T5.10: D-48 a D-50 cambian el asesor a mixto (análisis sin barbería, lista fija de estilos, "Dónde hacértelo" y Pruébatelo por estilo). Hasta entonces rige lo de abajo.

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| IA-01 | Consentimiento explícito antes de la primera consulta; se puede dar y retirar | Debe |
| IA-02 | Foto por selfie o galería con guía de encuadre: solo app; la API recibe un archivo | Debe |
| IA-03 | Analizar la foto: forma del rostro, tipo y largo del cabello, notas | Debe |
| IA-04 | Hasta 3 servicios del catálogo con motivo, precio, duración y barberos | Debe |
| IA-05, RES-13 | Reservar una recomendación: la app abre la reserva con barbería y servicio elegidos; POST /citas acepta `consultaEstiloId` opcional (D-37) | Debe |
| IA-06, AGE-12 | Foto de referencia y ficha para el barbero: se especifica con RES-14 (D-38); fuera de esta rebanada | Debe |
| IA-07 | Contador de consultas restantes del día, también en GET /usuarios/yo (D-35) | Debe |
| IA-10 | "Pruébatelo": imagen simulada en memoria, aviso "simulación", límite propio de 2 al día y detrás de bandera (D-36) | Debería |

## Reglas aplicables
RN-27, RN-28, RN-29, RN-30 y RN-IA-A a RN-IA-C (nuevas). Ver docs/reglas.md. SEG-13 (foto sin logs ni almacén) y SEG-14 (límite, 5 MB, JPEG o PNG). Cualquier usuario autenticado actúa como cliente (D-10, D-31). Privacidad del proveedor: D-39.

## Modelo
Referencia: DERCAS §9.2 (Usuario.`consentimientoIaEn`, ConsultaEstilo). Tabla nueva solo para IA-10 (UsoPruebatelo).
- UsoPruebatelo (T5.7): id, usuarioId, barberiaId, servicioId, creadoEn, actualizadoEn. Sin imagen ni rasgos. Una fila por generación terminada; cuenta el límite de 2 al día.
- ConsultaEstilo: id, usuarioId, barberiaId, rasgos (jsonb), recomendaciones (jsonb: `[{ servicioId, motivo }]`), citaId (nulo), creadoEn, actualizadoEn. Nunca la foto ni la imagen de "Pruébatelo".
- Interfaz `ProveedorAsesorEstilo` (§8.7, `src/asesor/`): `analizar({ imagen: Buffer, tipoMime, catalogo })`. Implementaciones `ProveedorGemini` (Gemini Flash, `IA_PROVEEDOR=gemini`) y `ProveedorSimulado` (pruebas y desarrollo, determinista: recomienda los primeros servicios del catálogo). La interfaz agrega `imagenUtil: boolean` a la salida (Decidido, menor) y `generarPruebatelo({ imagen, tipoMime, servicio })`, que devuelve `{ imagen, tipoMime }`: Gemini con `GEMINI_MODELO_IMAGEN` (modelo de edición de imágenes de Google); el simulado devuelve una imagen fija determinista.
- La salida se valida con Zod (esquema fijo, claves extra rechazadas). Fallo del esquema o proveedor, o más de 15 s (`IA_TIEMPO_MAXIMO_MS`): IA_NO_DISPONIBLE. Luego se descartan servicios inexistentes, inactivos o repetidos, se recorta a 3 y `motivo` a 200 caracteres (RN-30). El catálogo y la imagen son datos, nunca instrucciones.
- Configuración: `IA_LIMITE_DIARIO` (5, RN-29), `IA_LIMITE_PRUEBATELO_DIARIO` (2, D-36), `IA_TIEMPO_MAXIMO_MS` (15000), `IA_PROVEEDOR`, `GEMINI_API_KEY`, `GEMINI_MODELO`, `GEMINI_MODELO_IMAGEN`, `POSTHOG_API_KEY`, `POSTHOG_HOST`, `BANDERAS_ACTIVAS` (ej. `pruebatelo`); validadas con Zod, sin leer `.env` en código de pruebas.
- Bandera de PostHog `pruebatelo` (Decidido, menor), tras la interfaz `Banderas` (D-36): versión PostHog (`posthog-node`, `POSTHOG_API_KEY`, `POSTHOG_HOST`) y versión en memoria (desarrollo, pruebas y sin clave), que lee `BANDERAS_ACTIVAS`.
- Gemini solo con un plan que no entrene con los datos; el aviso de consentimiento (73:665) dice que la foto se envía a Google para analizarla, no se guarda y no se usa para entrenar; el plan se confirma antes de producción (D-39).

Contratos (prefijo /api/v1; cualquier usuario autenticado):
- PUT /usuarios/yo/consentimiento-ia: `{ consentimiento: boolean }` (campo extra: DATOS_INVALIDOS) → 200 `{ datos: { consentimientoIaEn } }`. `true` guarda ahora (si ya había, conserva la fecha); `false` la pone en nulo. Audita ambos.
- POST /barberias/:id/asesor-estilo: multipart, un solo campo `imagen` (multer en memoria, 5 MB, JPEG o PNG verificado por contenido, nada a disco ni a AlmacenArchivos). Orden: autenticación, barbería publicada y activa (NO_ENCONTRADO), CONSENTIMIENTO_IA_REQUERIDO, LIMITE_IA_ALCANZADO (con `detalles.renuevaEn` ISO UTC), una consulta a la vez por usuario (otra en curso: DEMASIADAS_SOLICITUDES), archivo (DATOS_INVALIDOS), IMAGEN_NO_VALIDA (`imagenUtil` falso: un solo rostro reconocible), proveedor (IA_NO_DISPONIBLE).
- 200 `{ datos: { consultaId, rasgos: { formaRostro, tipoCabello, largoCabello, notas }, sinCoincidencias, recomendaciones: [{ servicio: { id, nombre, descripcion, precio, duracionMinutos }, motivo, barberos: [{ id, nombreVisible, urlFoto }] }], consultasRestantes, renuevaEn, pruebateloDisponible } }` (`pruebateloDisponible`: booleano, valor de la bandera `pruebatelo` para ese usuario; cambia el contrato y se copia a la app y al panel). `barberos` = membresía ACTIVO, Usuario activo (D-33) y que ofrece el servicio. Sin servicio que encaje: `sinCoincidencias` true y lista vacía (la app sugiere consultar al barbero). La consulta se guarda y descuenta solo si el análisis termina (también sin coincidencias); IMAGEN_NO_VALIDA e IA_NO_DISPONIBLE no descuentan (CU-16 A3, A4). El día es el día calendario de America/Guayaquil, sumando todas las barberías; `renuevaEn` = próxima medianoche local en UTC (D-34).
- GET /usuarios/yo (D-18) agrega `consultasIaRestantes` y `renuevaEn` (D-35; tarea T5.8).
- POST /citas (RES-06) acepta `consultaEstiloId` opcional (UUID): ConsultaEstilo del mismo usuario y de la misma barbería, si no NO_ENCONTRADO; guarda `ConsultaEstilo.citaId` solo si estaba nulo (D-37).
- POST /barberias/:id/asesor-estilo/pruebatelo (D-36): multipart `imagen` (mismas reglas que arriba) y `servicioId` (servicio activo de esa barbería, si no NO_ENCONTRADO); exige consentimiento y su propio límite de 2 al día (LIMITE_IA_ALCANZADO con `detalles.renuevaEn`; día de D-34, `IA_LIMITE_PRUEBATELO_DIARIO`). Bandera `pruebatelo` apagada: NO_ENCONTRADO 404, como si la ruta no existiera (se comprueba primero). Orden: autenticación, bandera, barbería y servicio, consentimiento, límite, archivo, proveedor (IA_NO_DISPONIBLE). 200 `{ datos: { imagen: <base64>, tipoMime, pruebasRestantes, renuevaEn } }`. Solo se inserta UsoPruebatelo y descuenta si la generación termina; error del proveedor o IA_NO_DISPONIBLE no descuentan. La app muestra el aviso "simulación".
- RN-27, RN-IA-B: la foto y la imagen generada nunca van a disco, almacén, BD, logs ni auditoría, tampoco en errores; se descartan al terminar, también ante error. En la app solo viven en memoria (data URI), nunca en caché ni en el sistema de archivos.

## API
| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| PUT | /usuarios/yo/consentimiento-ia | C (Pub, D-31) | 200 |
| POST | /barberias/:id/asesor-estilo | C (Pub, D-31) | 200 |
| POST | /barberias/:id/asesor-estilo/pruebatelo (D-36, T5.7) | C (Pub, D-31) | 200 |

## Errores
DATOS_INVALIDOS, AUTENTICACION_REQUERIDA, NO_ENCONTRADO, CONSENTIMIENTO_IA_REQUERIDO, LIMITE_IA_ALCANZADO, IMAGEN_NO_VALIDA, IA_NO_DISPONIBLE, DEMASIADAS_SOLICITUDES. Ver docs/errores.md. Sin errores nuevos.

## Pantallas
Tomadas de docs/pantallas.md. Las variantes son estados de la misma ruta.

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Descubre tu estilo (consentimiento) | 73:665 | (cliente)/barberias/[id]/asesor |
| Asesor cámara | 58:135 | (cliente)/barberias/[id]/asesor |
| Asesor analizando | 73:791 | (cliente)/barberias/[id]/asesor |
| Asesor foto no válida | 73:716 | (cliente)/barberias/[id]/asesor |
| Asesor límite alcanzado | 74:726 | (cliente)/barberias/[id]/asesor |
| Asesor sin coincidencias | 74:705 | (cliente)/barberias/[id]/asesor |
| Asesor no disponible | 74:753 | (cliente)/barberias/[id]/asesor |
| Recomendaciones | 59:139 | (cliente)/barberias/[id]/asesor/recomendaciones |
| Retirar consentimiento (hoja) | 75:894 | (cliente)/perfil |
| Pruébatelo (sin nodo Figma) | hueco, sin nodo | (cliente)/barberias/[id]/asesor/recomendaciones |

Pruébatelo: dentro de asesor/recomendaciones, con el componente `DeslizadorAntesDespues` (foto original, imagen simulada) y el aviso "simulación". Solo si `pruebateloDisponible` es true. Estados: generando, resultado, límite alcanzado, no disponible (404 o IA_NO_DISPONIBLE) y error de red.

Acceso: la pestaña Asesor de NavFlotante muestra "Elige la barbería" (la misma lista de Explorar) y, al elegir una, lleva a `(cliente)/barberias/[id]/asesor`. El detalle de barbería tiene su acceso propio a esa misma ruta.

## Criterios de aceptación
Cada criterio debe poder escribirse como una prueba, con valores concretos.
- PO-11, HU-IA-01: Dado consentimiento, `ProveedorSimulado` y una barbería con 5 servicios activos, cuando POST con un JPEG de 1 MB, entonces 200 con 1 a 3 recomendaciones, todas de esa barbería, y una fila en ConsultaEstilo.
- RN-30: Dado un proveedor que devuelve un servicio inexistente, uno inactivo, uno de otra barbería y uno válido, cuando se consulta, entonces solo sale el válido; si ninguno es válido, `sinCoincidencias` es true y la consulta se guarda.
- IA-01, RN-28: Dado un usuario sin consentimiento, cuando POST, entonces CONSENTIMIENTO_IA_REQUERIDO 403 sin llamar al proveedor; tras PUT `true` pasa; tras PUT `false`, `consentimientoIaEn` es null y vuelve el 403.
- PO-12, RN-29: Dado `IA_LIMITE_DIARIO` 5 y 5 consultas guardadas hoy, cuando hace la sexta, entonces LIMITE_IA_ALCANZADO 429 con `detalles.renuevaEn`; el proveedor no se llama. Con `IA_LIMITE_DIARIO` 2, la tercera. El límite es por usuario, sumando todas las barberías.
- IA-07: Dadas 2 consultas hoy con límite 5, cuando la tercera responde 200, entonces `consultasRestantes` es 2.
- CU-16 A3: Dado un proveedor con `imagenUtil` falso, cuando se consulta, entonces IMAGEN_NO_VALIDA 422, sin ConsultaEstilo y `consultasRestantes` no baja.
- CU-16 A4: Dado un proveedor que lanza error, devuelve JSON inválido o tarda más de 15 s (reloj simulado), entonces IA_NO_DISPONIBLE 503 y no se descuenta.
- SEG-14: Dado un archivo de 5 MB + 1 byte, un GIF, un PDF con extensión .jpg, un campo extra o dos archivos, entonces DATOS_INVALIDOS 422 y el proveedor no se llama; un PNG de 5 MB exactos pasa.
- PO-14, HU-IA-04, RN-27, SEG-13: Dada una consulta terminada, con éxito o con error, cuando se inspecciona, entonces `AlmacenMemoria` está vacío, no hay archivos nuevos en disco, ConsultaEstilo no contiene la imagen y los logs capturados no contienen sus bytes ni su base64.
- RN-IA-C: Dada una consulta en curso del mismo usuario, cuando llega otra, entonces DEMASIADAS_SOLICITUDES 429 y solo se guarda una consulta.
- SEG-02: Dada una barbería inexistente, inactiva o no publicada, o un `:id` que no es UUID, entonces NO_ENCONTRADO 404; sin token, AUTENTICACION_REQUERIDA.
- IA-04: Dado un servicio recomendado que ofrecen dos barberos ACTIVO y uno con Usuario inactivo, entonces `barberos` trae solo los dos primeros, con precio y duración como texto decimal y entero.
- IA-10 (D-36): Dada la bandera `pruebatelo` apagada, cuando POST /pruebatelo, entonces NO_ENCONTRADO 404 y `pruebateloDisponible` es false en el asesor; con ella encendida, 200 con `imagen`, `tipoMime`, `pruebasRestantes` 1 y `renuevaEn`, ninguna imagen se guarda ni se registra (almacén vacío, sin archivos, logs sin bytes ni base64, UsoPruebatelo sin imagen), y la tercera prueba del día es LIMITE_IA_ALCANZADO sin tocar el límite de 5 de las consultas.
- IA-10: Dado un proveedor que falla en `generarPruebatelo`, entonces IA_NO_DISPONIBLE 503, sin fila en UsoPruebatelo y `pruebasRestantes` no baja.
- RN-29 (D-34): Dadas 5 consultas el lunes a las 23:50 de America/Guayaquil, cuando consulta a las 23:59, entonces LIMITE_IA_ALCANZADO con `renuevaEn` = martes 00:00 local (05:00 UTC); a las 00:00 del martes pasa.
- IA-05 (D-37): Dada una ConsultaEstilo del cliente en la barbería A, cuando POST /citas en A con su `consultaEstiloId`, entonces 201 y `citaId` queda guardado; con una consulta de otro usuario o de la barbería B, NO_ENCONTRADO y no se crea la cita.

## Pruebas
- Casos PO: PO-11, PO-12, PO-14 (§12.2); cada código de error del orden de arriba.
- Por regla: RN-27 (almacén y logs), RN-28 (dar, retirar y repetir), RN-29 (límite exacto y descuento solo si termina), RN-30 (filtro y recorte a 3). Esquema Zod con salidas malformadas. Pruebas solo con `ProveedorSimulado`; sin llamadas reales a Gemini.

## Fuera de alcance
- IA-08 y IA-09 (historial `GET /consultas-estilo/mias`, borrar historial), IA-11 e IA-12 (E5.C), RES-14 (subir foto de referencia) y cobro de anticipo.

## Dudas
Ninguna abierta. Decididas: D-34 a D-39.
Decidido (menor, para el PR): salida con `imagenUtil`; bandera `pruebatelo`; IA-10: tabla UsoPruebatelo (id, usuarioId, barberiaId, servicioId, creadoEn, actualizadoEn; sin imagen ni rasgos), límite de 2 con el día de D-34 y descuento solo si termina, respuesta 200 `{ imagen, tipoMime, pruebasRestantes, renuevaEn }`, bandera apagada = NO_ENCONTRADO 404, `pruebateloDisponible` en la respuesta del asesor, `generarPruebatelo` con `GEMINI_MODELO_IMAGEN` y simulado fijo, `Banderas` PostHog o en memoria con `BANDERAS_ACTIVAS`; nombres de variables y de la interfaz `Banderas`; consentimiento repetido conserva la fecha; PUT y POST abiertos a cualquier usuario autenticado; sin recomprimir en el servidor (solo verificar por contenido); una consulta simultánea por usuario con DEMASIADAS_SOLICITUDES; consentimiento y límite se comprueban antes de leer la imagen; la API recorta a 3 y a 200 caracteres.

## Referencias
DERCAS §3.7, §4.5, §8.7, §9.2, §10.2, §11.1, §12.2, CU-16, CU-17, HU-IA-01 a HU-IA-04; decisiones D-10, D-18, D-23, D-31, D-33 a D-39.
