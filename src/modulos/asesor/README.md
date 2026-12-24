# Módulo asesor

Asesor de estilo por IA (T5.1, D-23). Especificación: `docs/especificaciones/asesor.md`.

## Endpoints

| Método | Ruta                                     | Rol | Éxito | Errores                                                             | Tarea      |
| ------ | ---------------------------------------- | --- | ----- | ------------------------------------------------------------------- | ---------- |
| PUT    | /api/v1/usuarios/yo/consentimiento-ia    | Pub | 200   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401 | T5.2       |
| POST   | /api/v1/asesor-estilo                    | Pub | 200   | Ver la sección de abajo                                             | T5.11      |
| GET    | /api/v1/asesor-estilo/barberias          | Pub | 200   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401                    | T5.11      |
| GET    | /api/v1/asesor-estilo/cortes-disponibles | Pub | 200   | AUTENTICACION_REQUERIDA 401                                         | T10.230    |
| POST   | /api/v1/asesor-estilo/pruebatelo         | Pub | 200   | Ver la sección de abajo                                             | T5.7/T5.11 |
| POST   | /api/v1/barberias/:id/asesor-estilo      | Pub | 200   | Ver la sección de abajo                                             | T5.3/T5.11 |

Las rutas viven en `rutas.ts` de este módulo: `rutasConsentimientoIa` se monta en `/usuarios`, `rutasAsesorEstiloApp` en `/asesor-estilo` y `rutasAsesorEstilo` en `/barberias`. Todos los endpoints multipart leen el cuerpo completo en memoria (drenando hasta 10 MB si excede 5 MB, o hasta 20 MB en el análisis con varias fotos (D-76), y cortando la conexión más allá) antes de responder errores de negocio y limpian el `Buffer` con `fill(0)` en `finally` (RN-27).

### GET /asesor-estilo/barberias (D-48, D-49, D-135)

`estilo` (obligatorio), `pagina`, `limite` y, opcionales, `lat` y `lng` juntas y en rango. Sin coordenadas ordena por precio y nombre; con ellas por cercanía (sin coordenadas al final; empate por precio, nombre e id) y llena `barberia.distanciaKm`. Las coordenadas solo son parámetros de la consulta (RN-BUS-A).

### POST /barberias/:id/asesor-estilo (IA-03, IA-04, IA-07, T5.3)

Multipart con los archivos `frente` (obligatorio), `perfil` y `nuca` (opcionales), cada uno una vez y sin otros campos (D-76). Cualquier usuario autenticado (D-31). Las fotos van juntas al proveedor, con su rol, y la consulta descuenta 1.

Orden de las comprobaciones (la imagen se lee al final):

1. `autenticar`: AUTENTICACION_REQUERIDA 401.
2. Barbería activa y publicada, `:id` UUID: NO_ENCONTRADO 404.
3. Consentimiento vigente (RN-28, D-102): CONSENTIMIENTO_IA_REQUERIDO 403; uno anterior a `IA_CONSENTIMIENTO_VIGENTE_DESDE` no vale.
4. Tope antiabuso diario (RN-29, D-102): consultas guardadas del usuario en el día calendario de America/Guayaquil, sumando todas las barberías; una consulta con 1 a 3 fotos cuenta 1. Si llegan a `IA_LIMITE_ANALISIS_DIARIO` (5): LIMITE_IA_ALCANZADO 429 con `detalles.renuevaEn` (próxima medianoche local, en UTC). El cliente no ve este límite.
5. Una consulta en curso por usuario (RN-IA-C): DEMASIADAS_SOLICITUDES 429. El candado vive en memoria, así que solo vale con una instancia de la API (como los límites de tasa). Con la consulta ya reservada se cuentan de nuevo las consultas del día: si otra del mismo usuario terminó entre medio y llegó al tope, LIMITE_IA_ALCANZADO 429 con `detalles.renuevaEn`, sin leer la imagen ni llamar al proveedor.
6. Archivos (SEG-14, D-76, `imagen.ts`): multer con `memoryStorage`, 5 MB por foto, hasta 3 archivos (`frente`, `perfil`, `nuca`), ningún campo extra; el cuerpo se drena hasta 20 MB. Falta `frente`: DATOS_INVALIDOS 422. El tipo sale de los bytes mágicos (JPEG `FF D8 FF`, PNG con su firma de 8 bytes), no de la extensión. Si no: DATOS_INVALIDOS 422.
7. Tope de intentos (D-129, `compartido/limites.ts`): 10 por hora y 20 por día local y usuario, compartidos con `POST /asesor-estilo`; cada uno es el mayor entre ese valor e `IA_LIMITE_ANALISIS_DIARIO`. Cuenta lo que llega a llamar al proveedor. DEMASIADAS_SOLICITUDES 429 con `detalles.renuevaEn`. El contador vive en memoria: una sola instancia.
8. Proveedor (`ProveedorAsesorEstilo`, en `src/compartido/proveedores-ia/`) con los cortes que ofrece la barbería (D-131) o, si no ofrece ninguno, con su catálogo activo. Un error (también síncrono), una salida que no cumple el esquema Zod estricto (`salida.ts`) o una respuesta que tarda más de `IA_TIEMPO_MAXIMO_MS` dan IA_NO_DISPONIBLE 503. Una respuesta tardía se ignora.
9. `imagenUtil` falso: IMAGEN_NO_VALIDA 422.

**Cancelación (D-129, `cancelacion.ts`, también en `POST /asesor-estilo`).** Si el cliente cierra la conexión sin la respuesta escrita, se aborta la llamada al proveedor (nunca pasa al respaldo), no se guarda ni se descuenta y no se escribe en la respuesta. La señal se comprueba antes de llamar, durante la llamada y justo antes de guardar; si ya se guardó, cuenta. Gemini puede cobrar la llamada cancelada, que deja `ia_uso` con `resultado: "cancelada"`. «Pruébatelo» no usa esta señal.

**Qué elige la IA (D-131).** Un corte está ofrecido si un servicio activo lo marca y tiene un barbero que atiende, con membresía ACTIVO y usuario activo (`compartido/oferta-cortes.ts`, la misma condición de «Dónde hacértelo»; sin barbería, además, la barbería acepta reservas). Si la barbería ofrece algún corte recomendable, la IA elige entre esos cortes (`analizarEstilos`), cada uno va con su servicio más barato (empate: duración, nombre, id), la respuesta trae `estilo` y se guarda `[{ servicioId, codigoEstilo, motivo, indicacionBarbero }]`. Si no ofrece ninguno, elige entre los servicios, como sigue, y `estilo` es `null`. `POST /asesor-estilo` solo envía los cortes ofrecidos por alguna barbería; sin ninguno responde SIN_CORTES_DISPONIBLES 409 sin llamar ni descontar, y `GET /asesor-estilo/cortes-disponibles` lo dice antes (`{ datos: { hayCortes } }`).

Por servicios (RN-30, T5.13) se descartan los servicios que no están en el catálogo activo de esa barbería y los repetidos, y las «poco» (D-134, abajo); se conserva el orden del proveedor, se recorta a 3 y el `motivo` a 120 caracteres en el último espacio con `…`. La consulta se guarda en `ConsultaEstilo` (rasgos y `[{ servicioId, motivo, indicacionBarbero }]`; las consultas anteriores a D-128 no traen la indicación) y descuenta solo si el análisis termina, también sin coincidencias (`sinCoincidencias` true y lista vacía). IMAGEN_NO_VALIDA e IA_NO_DISPONIBLE no descuentan.

Respuesta: `{ datos: { consultaId, rasgos: { formaRostro, tipoCabello, largoCabello, notas }, sinCoincidencias, recomendaciones: [{ servicio: { id, nombre, descripcion, precio, duracionMinutos }, estilo: { codigo, nombre, descripcion } | null, motivo, indicacionBarbero, semanasMantenimiento, minutosPeinado, barberos: [{ id, nombreVisible, urlFoto }] }], pruebasRestantes, renuevaEn, pruebateloDisponible } }`. `pruebasRestantes` y `renuevaEn` (día 1 del mes siguiente) son de «Pruébatelo»: la app decide con ellos y con `pruebateloDisponible` si pide sola la simulación del primer corte (D-102); el análisis no devuelve contador de consultas. `barberos`: membresía ACTIVO, Usuario activo y que ofrece el servicio (D-33) y atiende (D-131). `pruebateloDisponible`: valor de la bandera `pruebatelo` para ese usuario (D-36); si la bandera falla, `false`. Los esquemas de la respuesta viven en `src/compartido/contrato.ts`.

**Tu corte ideal (D-128, D-130).** `src/compartido/fichas-corte/diccionario-cortes.json` (copia idéntica del archivo del equipo, validada con Zod al arrancar) es la única fuente de textos de corte; de él salen la lista `ESTILOS_CORTE` del contrato (111) y las fichas de los 96 recomendables (`fichas.ts`: mantenimiento, peinado e indicación base). Los de catálogo no se recomiendan ni se simulan. Por servicios manda la primera etiqueta recomendable del servicio; sin ella, `semanasMantenimiento` y `minutosPeinado` son nulos. `fichas-corte/indicacion.ts` solo deja pasar la `indicacionBarbero` de la IA si cabe en 160 caracteres y no trae medidas; si no, se usa la de la ficha y el análisis no falla.

**Qué recibe Gemini (D-130).** Las instrucciones y su versión, que sale en el log `ia_uso`, están en `src/compartido/proveedores-ia/instrucciones-asesor.ts`. En los análisis cada corte lleva laterales, nuca, arriba, frente, tipos de cabello, largo necesario y rostros que favorece, y solo se piden cortes que se puedan hacer hoy con el largo que se ve. «Pruébatelo» envía `plantillaImagen` rellenada con la ficha y, salvo en Rapados, con la frase del tipo de cabello: `rasgos.tipoCabello` de la última consulta de hoy del mismo usuario, convertido a uno de cuatro tipos (`fichas-corte/tipo-cabello.ts`). El texto guardado nunca llega a Gemini. El comando local `npm run evaluar:cortes` (`src/herramientas/evaluar-cortes/`) prueba lo mismo con fotos propias o con permiso; ver el README de la raíz.

**Simulación fiel a la persona (D-133).** La plantilla (diccionario 2.7) pide cambiar solo el cabello, con el que ya hay, y conservar expresión, lo que la persona lleva puesto y el fondo. Los dos análisis no recomiendan el corte que ya se lleva ni opciones casi iguales. La app sube las fotos a 1024 px como máximo y recorta a cabeza y hombros; `evaluar:cortes` **no recorta**, así que para parecerse a la app se le pasan fotos ya recortadas. La simulación usa `gemini-nano-banana-2.1`, sin pedir razonamiento; `--razonamiento minimo|alto` y `--modelo-imagen` sirven para comparar antes de cambiarlo.

**Un cambio que se nota (D-134).** En los dos análisis la IA escribe primero `corteActual` (laterales, nuca, arriba y frente) y marca cada candidata con `cambio` (`poco`, `claro`, `grande`). Pide hasta 5; `seleccionarRecomendaciones` quita las inválidas y las repetidas, luego las «poco» (si todas lo son, queda la primera) y se queda con 3. Un `cambio` ausente o raro es `claro` y un `corteActual` incompleto o de más de 80 caracteres por campo se ignora. Ninguno se guarda ni se responde; el log solo lleva `descartadasPorCambio` cuando hubo alguna. El orden se pide con `propertyOrdering` en la función `enOrden` de `proveedor-gemini.ts`: si Google respondiera 400 por él, se quita esa línea.

RN-27: las fotos solo viven en memoria durante la petición y se ponen a ceros en `finally`. Se envía al proveedor y no se guarda en la base, el disco, `AlmacenArchivos`, los logs ni los errores. Ante un fallo del proveedor, el log solo dice el motivo (`error`, `tiempo` o `salida`), nunca el error original.

### POST /barberias/:id/asesor-estilo/pruebatelo (IA-10, D-36, T5.7)

Multipart con el campo `servicioId` y un solo archivo en el campo `imagen`, sin otros campos. Cualquier usuario autenticado (D-31). Respuesta: `{ datos: { imagen, tipoMime, pruebasRestantes, renuevaEn } }`, con `imagen` en base64 crudo (sin data URI); la app muestra el aviso "simulación".

Orden de las comprobaciones:

1. `autenticar`: AUTENTICACION_REQUERIDA 401 (también con la bandera apagada).
2. Bandera `pruebatelo` para ese usuario (`banderas()` de `src/compartido/banderas.ts`): apagada o con fallo, NO_ENCONTRADO 404 como si la ruta no existiera.
3. Barbería activa y publicada, `:id` UUID: NO_ENCONTRADO 404.
4. Se lee el multipart en memoria (`memoryStorage`, 5 MB, un archivo y un solo campo de texto), porque `servicioId` viaja en el cuerpo. `servicioId` ausente, que no es UUID o con campos extra: DATOS_INVALIDOS 422. Servicio que no es activo de esa barbería: NO_ENCONTRADO 404.
5. Consentimiento vigente (RN-28, D-102): CONSENTIMIENTO_IA_REQUERIDO 403.
6. Límite propio (D-36, D-76, D-102): usos de `UsoPruebatelo` del usuario en el mes calendario de America/Guayaquil, sumando todas las barberías. Si llegan a `IA_LIMITE_PRUEBATELO_MENSUAL` (6): LIMITE_IA_ALCANZADO 429 con `detalles.renuevaEn`, sin llamar al proveedor. Es aparte del tope diario de análisis; la simulación automática de la app usa este mismo endpoint y descuenta una. Las pruebas en curso del mismo usuario cuentan para el límite (en memoria, una instancia).
7. Archivo: los mismos errores del multipart (tamaño, archivos o campos de más) y el tipo por bytes mágicos (JPEG o PNG): DATOS_INVALIDOS 422.
8. Proveedor (`generarPruebatelo`): error, más de `IA_TIEMPO_MAXIMO_MS`, salida que no cumple `esquemaSalidaPruebatelo` (Buffer no vacío de hasta 10 MB, `image/jpeg` o `image/png`, sin claves extra) o bytes que no coinciden con `tipoMime`: IA_NO_DISPONIBLE 503. Una respuesta tardía se ignora.

Solo si la generación termina se inserta un `UsoPruebatelo` (usuario, barbería, servicio y `creadoEn` del reloj; sin imagen) y descuenta. La inserción bloquea la fila del usuario y cuenta de nuevo; si el límite ya se llenó entre medio, LIMITE_IA_ALCANZADO y la imagen se descarta. Con `IA_PROVEEDOR=simulado` la imagen es un PNG fijo vertical 3:4 con una figura neutra y el texto «Vista de prueba», igual en cada llamada y nunca la foto recibida.

RN-27 y RN-IA-B: la foto y la imagen generada solo viven en memoria durante la petición. No van a la base, el disco, `AlmacenArchivos`, los logs, la auditoría ni los errores. El log de un fallo solo dice la operación (`pruebatelo`) y el motivo.

### Variables de entorno (asesor)

| Variable                          | Por defecto                 | Qué es                                                                                                                                                |
| --------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IA_PROVEEDOR`                    | `simulado`                  | `simulado` (determinista, sin red) o `gemini`. Obligatoria con `NODE_ENV=production` (sin valor por defecto; `simulado` se acepta si viene explícito) |
| `IA_LIMITE_ANALISIS_DIARIO`       | `5`                         | Tope antiabuso: consultas terminadas por usuario y día de America/Guayaquil (RN-29, D-102); el cliente no lo ve                                       |
| `IA_TIEMPO_MAXIMO_MS`             | `40000`                     | Tiempo máximo de respuesta del proveedor (CU-16 A4)                                                                                                   |
| `IA_SIMULADO_DEMORA_MS`           | `0`                         | Demora del proveedor simulado (0 a 60000 ms) para probar la espera y «Cancelar» (D-129); con `gemini` no hace nada                                    |
| `GEMINI_API_KEY`                  | (sin valor)                 | Obligatoria con `IA_PROVEEDOR=gemini`. Solo una clave de un plan que no entrena con los datos (D-39)                                                  |
| `GEMINI_MODELO`                   | `gemini-3.8-flash`          | Modelo estable de Gemini Flash                                                                                                                        |
| `IA_LIMITE_PRUEBATELO_MENSUAL`    | `6`                         | Simulaciones de "Pruébatelo" (manuales o automáticas) terminadas por usuario y mes de America/Guayaquil (D-36, D-76, D-102)                           |
| `IA_CONSENTIMIENTO_VIGENTE_DESDE` | `2026-12-17T00:00:00-05:00` | Un consentimiento del asesor dado antes de esta fecha no vale y se vuelve a pedir (RN-28, D-102)                                                      |
| `GEMINI_MODELO_IMAGEN`            | `gemini-nano-banana-2.1`    | Modelo de edición de imágenes de Google para "Pruébatelo"                                                                                             |
| `POSTHOG_API_KEY`                 | (sin valor)                 | Con `NODE_ENV=production`, las banderas se consultan en PostHog                                                                                       |
| `POSTHOG_HOST`                    | (sin valor)                 | Servidor de PostHog, si no es el predeterminado                                                                                                       |
| `BANDERAS_ACTIVAS`                | (vacía)                     | Sin PostHog: banderas encendidas para todos, separadas por comas (ej. `pruebatelo`)                                                                   |

### PUT /usuarios/yo/consentimiento-ia (IA-01, RN-28)

Cuerpo sin campos extra: `{ "consentimiento": true }`. Cualquier usuario autenticado (D-31).

- `true` guarda `consentimientoIaEn` con la hora de ahora; si ya había una fecha vigente, la conserva, y si era anterior a `IA_CONSENTIMIENTO_VIGENTE_DESDE`, la renueva (D-102).
- `false` pone `consentimientoIaEn` en null (también si no lo había dado).
- Respuesta: `200 { "datos": { "consentimientoIaEn": "2026-11-26T15:00:00.000Z" } }` o con `null`. `GET /usuarios/yo` devuelve el mismo valor.
- Auditoría: cada cambio crea un `RegistroAuditoria` sin barbería, con `tipoEntidad` `Usuario`, `actorId` y `entidadId` del usuario, `antes` y `despues` con `consentimientoIaEn`, y `accion` `CONSENTIMIENTO_IA_DADO` o `CONSENTIMIENTO_IA_RETIRADO`. Repetir el mismo valor no cambia nada ni se audita.
- Se hace en una transacción que bloquea la fila del usuario, para que dos peticiones a la vez no auditen dos veces.
