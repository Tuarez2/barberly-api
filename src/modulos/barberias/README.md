# Módulo barberias

Registro de la barbería por su propietario, listado y detalle públicos y, más adelante, su administración (§10.2). Especificaciones: `docs/especificaciones/autenticacion.md` (bloque POST /barberias) y `docs/especificaciones/busqueda.md` (GET /barberias, /barberias/:id, /servicios y /barberos).

## Endpoints

| Método | Ruta                                           | Rol | Éxito | Errores                                                                                | Tarea   |
| ------ | ---------------------------------------------- | --- | ----- | -------------------------------------------------------------------------------------- | ------- |
| GET    | /api/v1/barberias                              | Pub | 200   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                    | T2.8    |
| POST   | /api/v1/barberias                              | Pub | 201   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                    | T1.9    |
| GET    | /api/v1/barberias/:id                          | Pub | 200   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401 | T2.9    |
| GET    | /api/v1/barberias/:id/servicios                | Pub | 200   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401 | T2.9    |
| GET    | /api/v1/barberias/:id/barberos                 | Pub | 200   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401 | T2.9    |
| GET    | /api/v1/barberias/:id/barberos/proximos-turnos | Pub | 200   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401 | T10.188 |
| GET    | /api/v1/barberias/:id/barberos/:perfilId       | Pub | 200   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401 | T10.115 |
| PUT    | /api/v1/barberias/:id/favorito                 | Pub | 204   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401 | T8.18   |
| DELETE | /api/v1/barberias/:id/favorito                 | Pub | 204   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                    | T8.18   |

### GET /barberias/:id/barberos/proximos-turnos (D-123)

Misma cadena de lectura pública que `/barberos` (invitado o sesión, sin caché). Consulta opcional `?servicioId=` (UUID de un servicio activo de la barbería; otro, inexistente o inactivo → 404). Devuelve `{ datos: [{ barberoId, proximoTurno }], meta: { total } }`: un elemento por barbero del listado público, en su mismo orden, con el primer inicio libre en ISO UTC o `null`. Solo esos dos campos. La ventana es hoy y los 6 días siguientes en la zona de la barbería, sin pasar de `diasMaxAnticipacion`.

La lógica vive en `primerosTurnos` (`reservas/servicio.ts`) y reutiliza el cálculo de disponibilidad (`ventana`, `diaLocal`, `cargarRango` y `evaluarDiaDeBarbero`): lee horarios, bloqueos y citas una sola vez para todos los barberos (6 consultas en total, 7 con `servicioId`, sin importar cuántos barberos haya) y pasa por el semáforo `conSemaforo`. Con `servicioId` usa su duración y quien no lo ofrece devuelve `null`; sin él, cada barbero usa su servicio activo más corto. Barbería pausada o sin publicar: todos `null`. No considera las citas del propio cliente (D-112).

### `estilosFrecuentes` en GET /barberias/:id/barberos (D-123)

Hasta 2 códigos de `ESTILOS_CORTE` con más trabajos en el portafolio público del barbero (un solo `groupBy`). Empate: gana el de la foto más reciente y luego el código. Con menos de 3 trabajos, `[]`. No depende de `?estilo=`.

### GET /barberias/:id/barberos/:perfilId (D-109)

Exige token de acceso, ambos UUID y una consulta vacía. Devuelve `{ datos: { nombreVisible, urlFoto, barberia: { id, nombre }, servicios, aceptaReservas } }`. `servicios` contiene el `id` y `nombre` públicos de los servicios activos asignados al perfil en esa barbería, en orden por nombre. Puede estar vacío aunque el perfil siga activo. `urlFoto` es una URL pública o `null`. `aceptaReservas` vale `false` en la vista previa autorizada de una barbería sin publicar.

La barbería debe estar activa y no pausada. Para una barbería sin publicar, se admite únicamente a su propietario activo y al barbero activo dueño del perfil. Un perfil inexistente, ajeno o con membresía o cuenta inactiva responde `404 NO_ENCONTRADO`, igual que una barbería fuera de la visibilidad del solicitante. Los identificadores mal formados o la consulta con parámetros responden `422 DATOS_INVALIDOS`.

### GET /barberias (BUS-01 a BUS-04, HU-BUS-01, HU-BUS-03, D-07, D-31)

Exige `Authorization: Bearer <token de acceso>`; cualquier rol ve el mismo listado. Consulta (`esquemaConsultaBarberias` de `src/compartido/contrato.ts`, sin parámetros extra):

| Parámetro            | Regla                                                                                          |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `q`                  | 1 a 80 caracteres; cada palabra (máximo 6) en el nombre, la dirección o un servicio activo     |
| `servicio`           | Igual que `q`, contra el nombre de un Servicio activo de la barbería (sin repetir la barbería) |
| `abierta`            | `true`: solo las abiertas ahora; `false` o ausente: todas                                      |
| `orden`              | `nombre` (por defecto), `recomendado`, `cercania` (exige `lat` y `lng`) o `valoracion` (D-144) |
| `lat`,`lng`          | Siempre juntos, números en `-90..90` y `-180..180`; calculan `distanciaKm`, radio y orden      |
| `favoritas`          | `true`: solo las marcadas por el usuario (siguen publicadas y activas)                         |
| `libreHoy`           | `true`: solo con un horario libre hoy (ver límite abajo)                                       |
| `libreManana`        | `true`: solo con un horario libre mañana; no va junto con `libreHoy` (D-144)                   |
| `radioKm`            | Entero de 1 a 100; exige `lat` y `lng`; excluye las que no tienen coordenadas                  |
| `calificacionMinima` | 1 a 5 con un decimal; promedio redondeado a un decimal y 3 reseñas o más                       |
| `pagina`             | Entero desde 1; por defecto 1                                                                  |
| `limite`             | Entero de 1 a 50; por defecto 10                                                               |

Respuesta 200:

```json
{
  "datos": [
    {
      "id": "…",
      "nombre": "Clásica Norte",
      "direccion": "Av. 9 de Octubre 100",
      "urlPortada": null,
      "abierta": true,
      "calificacionPromedio": "4.60",
      "totalResenas": 5,
      "esFavorita": false,
      "distanciaKm": 1.2,
      "proximoHorarioHoy": "2026-12-04T20:30:00.000Z",
      "proximoHorarioManana": null,
      "abreEn": null,
      "precioDesde": "8.00"
    }
  ],
  "meta": { "pagina": 1, "limite": 10, "total": 1 }
}
```

- Solo barberías `activo` y `publicada` (D-07). Es público: tampoco sus miembros ven aquí su barbería no publicada (D-32).
- Búsqueda con `unaccent` de PostgreSQL en los dos lados e `ILIKE`; `%`, `_` y `\` del texto se escapan y se buscan literales. La consulta es `$queryRaw` con `Prisma.sql` etiquetada: nunca se concatena el texto.
- `abierta` (D-31) se calcula en la `zonaHoraria` de cada barbería con el horario general (`perfilBarberoId` nulo) del día de hoy (0 = domingo): apertura inclusive, cierre y pausa exclusivos, y sin un Bloqueo de toda la barbería que cubra el instante. Los horarios y bloqueos de barberos no cuentan.
- `urlPortada` se genera al leer con `urlPublicaArchivo` de `src/compartido/urls-archivos.ts` y es `null` sin portada; nunca se expone `archivoPortada`. Mientras no exista `AlmacenArchivos`, apunta a `/api/v1/almacen/<clave>`.
- `q` busca cada palabra en `nombre`, `direccion` y los nombres de servicios activos (D-140). Orden, distancia (Haversine) y paginación de todos los órdenes ocurren en SQL (`Prisma.sql`). `recomendado`: hasta 25 km, abiertas, cerradas y pausadas, cada grupo por distancia; más lejos, solo por distancia; sin coordenadas, al final por nombre; sin `lat` ni `lng` es `nombre`. `valoracion` no oculta: las de menos de 3 reseñas van al final por nombre (RN-BUS-B). `lat` y `lng` son parámetros de la consulta: no se guardan ni llegan al registro (solo `req.path`) ni a la auditoría (RN-BUS-A); los mensajes de validación no repiten sus valores.
- `proximoHorarioHoy`: primer hueco de hoy (día local de la barbería) en ISO UTC o `null`, solo para las barberías de la página. Usa `primerHorarioLibre` de `reservas/servicio.ts` (mismo cálculo de disponibilidad, Cualquiera disponible) con el servicio activo más corto de un barbero activo (con `servicio`, el más corto que coincide). `proximoHorarioManana` es lo mismo para mañana y solo llega con `libreManana=true`; hasta 5 cálculos en paralelo.
- `abreEn` (D-118): próxima apertura (ISO UTC) de una barbería cerrada y visible, o `null` si está abierta, pausada o no abre en 7 días. Lo calcula `proxima-apertura.ts` con el horario general y los bloqueos de toda la barbería de las filas cerradas de la página, con dos consultas por lote; el orden por defecto pone primero las abiertas y al final las pausadas.
- **Límite de `libreHoy` y `libreManana`**: un prefiltro SQL (horario general ese día, hoy con el cierre por llegar, sin Bloqueo de toda la barbería que lo tape y con servicio activo de barbero activo) deja las candidatas en el orden pedido; solo las **100 primeras** pasan por la disponibilidad y la paginación se aplica después. `meta.total` cuenta únicamente las que tienen hueco entre esas 100.
- **Protección de recursos**: los cálculos de disponibilidad del listado (las horas libres, `libreHoy` y `libreManana`) pasan por un semáforo de módulo de 4 simultáneos en todo el proceso (además de 5 por petición), para no agotar el pool de conexiones. `GET /barberias` con `libreHoy=true` o `libreManana=true` tiene un límite de tasa por usuario de 30 por minuto, compartido (`limitarLibreHoyPorUsuario`, `compartido/limites.ts`; DEMASIADAS_SOLICITUDES 429); sin ellos no cuenta. No hay caché de resultados (RN-BUS-A).
- Las filas salen de `aBarberiaListada` (`esquemaBarberiaListada`), también usada por `GET /asesor-estilo/barberias` (`listadasPorIds`).
- Página sin resultados o sin coincidencias: `datos` vacío con el `total` real (no es error).

### Lectura pública sin sesión (D-115)

Ocho GET aceptan invitado con `autenticarOpcional` (los siete de D-115 y `/barberos/proximos-turnos`, D-123): `/barberias`, `/barberias/:id`, `/servicios`, `/barberos`, `/barberos/proximos-turnos`, `/barberos/:perfilId`, `/barberos/:perfilId/portafolio` y `/barberias/:id/resenas`. Sin cabecera `Authorization` siguen sin `req.usuario`; con cabecera (cualquier valor) se comportan igual que `autenticar` (TOKEN_VENCIDO, usuario inactivo, TERMINOS_PENDIENTES): un token malo nunca es invitado. Los servicios reciben `usuarioId: string | null`; con `null` no se agregan las ramas de membresía, propietario ni barbero dueño (con `undefined` Prisma ignoraría el filtro y mostraría barberías sin publicar). El invitado: `esFavorita` siempre `false`, solo reglas públicas, nunca `publicada` ni `activo`, y `favoritas=true` → 401 AUTENTICACION_REQUERIDA. Límites por IP (`req.ip` respetando `trust proxy`, IPv6 por subred) solo para invitados: 120 por minuto sumando esos ocho GET y 30 por minuto con `libreHoy=true`; con sesión conservan los suyos. Disponibilidad, citas, favoritos, asesor y `incluirInactivos` siguen exigiendo sesión.

La cadena `lecturaPublica` (`src/compartido/lectura-publica.ts`) es común a los ocho GET: `sinCache` (`Cache-Control: private, no-store`, antes de todo para que salga también en 401, 403, 404 y 429) → `autenticarOpcional` → límite por IP solo de invitados.

### Visibilidad de GET /barberias/:id, /servicios y /barberos (D-07, D-32, D-115)

Aceptan sesión opcional (ver arriba); no reciben parámetros de consulta (uno desconocido es DATOS_INVALIDOS, como en el listado). Orden: `autenticarOpcional` (401 si el token es malo) → consulta vacía (422) → visibilidad (404).

- Visible si la barbería está `activo` y `publicada`, o si el usuario tiene una membresía `ACTIVO` en ella (propietario o barbero), aunque esté inactiva o sin publicar. Una membresía INVITADO o INACTIVO, o en otra barbería, no cuenta.
- Id inexistente, que no es UUID, o barbería no visible: NO_ENCONTRADO 404 (nunca DATOS_INVALIDOS ni 403, para no revelar que existe).
- Sin `contextoBarberia`: el público también entra, y el miembro ACTIVO la ve aunque esté inactiva (el middleware exige barbería activa).

### GET /barberias/:id (BUS-05, BUS-08, D-31, D-32)

Respuesta 200:

```json
{
  "datos": {
    "id": "…",
    "nombre": "Barberia Centro",
    "descripcion": null,
    "direccion": "Av. 9 de Octubre 100, Guayaquil",
    "telefono": "042345678",
    "urlPortada": null,
    "abierta": true,
    "cierraA": "13:00",
    "calificacionPromedio": "0.00",
    "totalResenas": 0,
    "esFavorita": false,
    "precioDesde": "5.00",
    "latitud": -2.17,
    "longitud": -79.92,
    "horarios": [
      {
        "diaSemana": 0,
        "horaApertura": "09:00",
        "horaCierre": "19:00",
        "inicioPausa": "13:00",
        "finPausa": "14:00"
      }
    ],
    "cierres": [
      { "iniciaEn": "2026-12-10T14:00:00.000Z", "terminaEn": "2026-12-10T23:00:00.000Z" }
    ],
    "zonaHoraria": "America/Guayaquil"
  }
}
```

- `horarios`: solo el horario general (`perfilBarberoId` nulo), por `diaSemana` (0 = domingo); horas locales `HH:mm`; pausa `null` si no hay. Los días sin fila no atienden.
- `abierta`: el mismo cálculo SQL que el listado (D-31).
- `cierres`: Bloqueo de toda la barbería con `terminaEn` posterior a ahora (uno que termina justo ahora ya no sale) e `iniciaEn` antes del inicio del día local siguiente a hoy + `diasMaxAnticipacion` (días calendario locales de la barbería, inclusive, como reservas D5). Por `iniciaEn`; nunca `motivo`.
- Solo los miembros ACTIVO reciben además `publicada` y `activo`, también si está publicada (la usa Gestión, pantalla 23:2147); el resto nunca. Nunca salen `archivoPortada` ni las reglas internas.
- `cierraA` (D-58): `HH:mm` local en que termina el tramo actual (inicio de la pausa si está antes de ella, o cierre); `null` si está cerrada. `latitud` y `longitud` son número o `null`; `precioDesde` y `esFavorita` como en el listado.
- `zonaHoraria` (IANA, T3.2): para todos; la app muestra en ella las horas de la disponibilidad.
- No incluye servicios ni barberos: la app los pide en sus rutas.

### PUT y DELETE /barberias/:id/favorito (BUS-09, D-58)

Responden 204 sin cuerpo y son idempotentes. `PUT` hace upsert de `(usuarioId, barberiaId)` solo si la barbería está activa y publicada; si no (también para su propietario) responde NO_ENCONTRADO 404. `DELETE` borra solo la fila del usuario autenticado. `:id` que no es UUID es DATOS_INVALIDOS. `DELETE /usuarios/yo` borra sus favoritos (RN-CTA-C).

### GET /barberias/:id/servicios (BUS-06, HU-BUS-02, RN-21)

`urlMiniatura` aparece cuando hay una foto pública del portafolio que coincide con una etiqueta del servicio (D-74, D-99). Dos servicios no reciben la misma foto mientras quede otra de sus etiquetas, entre las 20 más recientes de cada una (D-146).

Respuesta 200: `{ "datos": [{ "id", "nombre", "descripcion", "precio": "25.00", "duracionMinutos": 30 }], "meta": { "total": 1 } }`.

- Solo servicios `activo`, por nombre (y luego `id`), sin paginar. El propietario tampoco ve los inactivos (son de Gestión). `precio` es texto con 2 decimales (`Decimal.toFixed(2)`); `descripcion` `null` si no hay; no expone `etiquetasEstilo`.

### GET /barberias/:id/barberos (BUS-07, RN-21, D-33)

Respuesta 200: `{ "datos": [{ "id", "nombreVisible", "urlFoto": null, "servicios": ["<servicioId>"] }], "meta": { "total": 1 } }`.

- `id` es el PerfilBarbero (§10.1). Solo membresía `ACTIVO` con al menos un servicio activo asignado; `servicios` trae solo ids de servicios activos, ordenados por nombre del servicio. Por `nombreVisible` (y luego `id`), sin paginar.
- D-33: un barbero cuyo Usuario está desactivado (`activo` falso, D-05) no sale aunque su membresía sea `ACTIVO`, ni cuenta en `meta.total`.
- `urlFoto` con `urlPublicaArchivo`, `null` sin foto. Nunca correo, teléfono, usuario ni membresía (RNF-17).
- `miniaturasPortafolio` contiene hasta tres trabajos por `creadaEn DESC, id DESC`. Con `?servicioId=<UUID>` se priorizan los trabajos cuyo estilo coincide con alguna etiqueta del servicio y se completa con los trabajos recientes del mismo barbero. Dentro de cada grupo se conserva el orden por fecha e id. Sin etiquetas o coincidencias se muestran los más recientes.
- `?estilo=` filtra por coincidencia exacta sin completar con otros estilos y ordena los barberos por `cantidadTrabajosEstilo` descendente. Si se envían ambos parámetros, prevalece `estilo` y se valida también `servicioId`. Un UUID mal formado responde `DATOS_INVALIDOS` (422). Un servicio inexistente o de otra barbería responde `NO_ENCONTRADO` (404).

### POST /barberias (AUT-10, HU-AUT-03, D-13)

Exige `Authorization: Bearer <token de acceso>`. Cuerpo, sin campos extra:

```json
{
  "nombre": "Corte Fino",
  "direccion": "Av. Amazonas 123",
  "telefono": "0991234567",
  "descripcion": "Cortes clásicos y modernos"
}
```

Respuesta 201:

```json
{
  "datos": {
    "id": "…",
    "nombre": "Corte Fino",
    "descripcion": "Cortes clásicos y modernos",
    "direccion": "Av. Amazonas 123",
    "telefono": "+593991234567",
    "publicada": false,
    "activo": true,
    "membresia": { "id": "…", "rol": "PROPIETARIO", "estado": "ACTIVO" }
  }
}
```

- Validación en `esquemaRegistroBarberia` de `src/compartido/contrato.ts`: el panel usa la misma. `nombre` de 3 a 80 y `direccion` de 3 a 200 (sin espacios al inicio ni al final); `telefono` con la validación y normalización de Usuario (D-14); `descripcion` opcional, hasta 500, y vacía se guarda `null`. Ninguno admite caracteres de control (tampoco saltos de línea).
- En una transacción crea la Barberia (`activo` verdadero, `publicada` falso: D-07) y la Membresia PROPIETARIO ACTIVO del usuario autenticado. Si algo falla, no queda ninguna de las dos.
- Reglas, zona horaria, anticipo y portada quedan con los valores por defecto del modelo; se editan con PATCH /barberias/:id (ADM). Campos como `publicada`, `zonaHoraria` o `propietarioId` en el cuerpo responden DATOS_INVALIDOS.
- Un usuario puede registrar varias barberías; no hay límite ni unicidad de nombre.
- Sin `contextoBarberia`: la barbería todavía no existe. La app o el panel vuelven a pedir GET /usuarios/yo para ver la membresía nueva.
- La barbería no aparece en el listado público hasta cumplir D-07 (servicios, horarios y barberos).

## Pruebas

`barberias.prueba.ts`: criterios de HU-AUT-03, cada validación con sus límites, la sesión (sin token, vencido, usuario inactivo o inexistente) y el aislamiento con la otra barbería. `listado.prueba.ts`: criterios de HU-BUS-01 y HU-BUS-03, los filtros, `abierta` en sus límites y en hora local, la validación de la consulta, la sesión y el aislamiento (D-07, D-32). `invitado.prueba.ts`: lectura pública sin sesión, token malo, visibilidad, límites por IP y rutas que siguen privadas (D-115). `detalle.prueba.ts`: criterios de BUS-05 a BUS-08 y HU-BUS-02, la visibilidad para público y miembros según su estado, el aislamiento con la otra barbería, la sesión y la documentación. Bruno: `bruno/barberias/` (el entorno `local` trae `barberiaId` de la Barbería Centro de las semillas).
