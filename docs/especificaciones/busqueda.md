# Especificación: busqueda

## Propósito
Que el cliente encuentre una barbería y vea su detalle (datos, horario, servicios y barberos) antes de reservar.

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| BUS-01 | Listar de forma paginada las barberías activas y publicadas con nombre, dirección, portada y estado abierta o cerrada | Debe |
| BUS-02 | Buscar por nombre mientras el usuario escribe, sin distinguir tildes ni mayúsculas | Debe |
| BUS-03 | Filtrar por servicio ofrecido, distancia, abierto ahora, libre hoy o mañana, calificación y favoritas (hoja de filtros y accesos rápidos, D-58, D-144) | Debería |
| BUS-04 | Ordenar por nombre (predeterminado de la API), recomendado (predeterminado de la app), cercanía (`lat`/`lng` sin almacenar) o mejor valoradas (D-58, D-144) | Podría |
| BUS-05 | Mostrar el detalle 2.0: descripción, dirección, coordenadas, teléfono, estado `"Abierto · cierra HH:MM"`, estrellas, horario por día, servicios, barberos y reseñas | Debe |
| BUS-06 | Mostrar el catálogo de servicios activos con descripción corta, precio y duración | Debe |
| BUS-07 | Mostrar los barberos con foto opcional, calificación, especialidad y próximo turno (D-123) | Debe |
| BUS-08 | Mostrar el horario semanal y las excepciones visibles | Debe |
| BUS-09 | Marcar y quitar barberías favoritas (corazón en tarjeta/detalle y lista en Perfil / acceso rápido, D-58) | Podría |
| BUS-10 | Botón Reservar en el detalle (barra fija `"Desde $X"`, con el servicio elegido (D-122), con el barbero elegido o con ambos (D-123)) (solo app) | Debe |

## Reglas aplicables
RN-21 (un servicio desactivado no se muestra), D-07 (listado solo con `activo` y `publicada`), RN-BUS-A (ubicación usada solo durante la consulta, nunca almacenada) y RN-BUS-B (en Mejor valoradas, las de menos de 3 reseñas van al final; sin coordenadas al final en cercanía). Ver docs/reglas.md.

## Modelo
Referencia: DERCAS §9.2 y ampliaciones D-57, D-58. Tablas: Barberia, HorarioAtencion, Bloqueo, Servicio, ServicioBarbero, PerfilBarbero, Membresia, Favorito, Resena.
- `Barberia` (ampliación D-57, D-58): `latitud` (`Decimal(9,6)` nula, rango `-90` a `90`), `longitud` (`Decimal(9,6)` nula, rango `-180` a `180`), `calificacionPromedio` (`Decimal(3,2)`, default `0.00`), `totalResenas` (`Int`, default `0`). El propietario marca el pin en el panel web con un mapa libre (Leaflet + OpenStreetMap, sin clave de pago) al editar datos (`PATCH /barberias/:id`).
- `Favorito` (`favoritos`, D-58): `usuarioId` (UUID, FK a `Usuario`), `barberiaId` (UUID, FK a `Barberia`), `creadoEn` (`Timestamptz(3)`). Clave primaria compuesta `(usuarioId, barberiaId)`, índice `(usuarioId, creadoEn DESC)`.
- Visible al público: Barberia con `activo` y `publicada` verdaderos (D-07). Las URL (`urlPortada`, `urlFoto`) se generan al leer con AlmacenArchivos; nunca se expone la clave del archivo.
- `abierta` se calcula en `zonaHoraria` de la barbería con el horario general (`perfilBarberoId` nulo): hay un HorarioAtencion del `diaSemana` de hoy con `horaApertura` <= ahora < `horaCierre`, fuera de `inicioPausa`-`finPausa`, y sin Bloqueo de la barbería (`perfilBarberoId` nulo) que cubra el instante. `diaSemana`: 0 = domingo a 6 = sábado. `cierraA` = hora local `HH:mm` de fin del tramo actual (`inicioPausa` si está antes de la pausa, o `horaCierre`), o `null` si está cerrada. "Hoy", `abierta`, `cierraA` y `proximoHorarioHoy` se calculan siempre con la fecha y hora locales de la `zonaHoraria` de cada barbería, no con las de UTC ni las del servidor (a las 23:30 en America/Guayaquil ya es el día siguiente en UTC).
- D-115: `GET /barberias`, `/:id`, `/:id/servicios`, `/:id/barberos`, `/:id/barberos/:perfilId` (con `/portafolio`) y `/:id/resenas` aceptan invitado (sin cabecera `Authorization`, middleware `autenticarOpcional`): solo ven barberías activas y publicadas, `esFavorita` es siempre `false`, nunca reciben `publicada` ni `activo` y `favoritas=true` responde 401 `AUTENTICACION_REQUERIDA`. Con cabecera `Authorization` el token se valida igual que siempre (un token malo nunca es invitado). Límites por IP solo para invitados: 120 por minuto sumando esos GET y 30 por minuto con `libreHoy=true`. El resto de las rutas exige sesión (Pub, §10.2): sin token, AUTENTICACION_REQUERIDA.

Listado, GET /barberias (BUS-01 a BUS-04, BUS-09, D-58):
- Query:
  - `q` (1 a 80 caracteres tras recortar; BUS-02 ampliado por D-140). Se parte por espacios en palabras y **cada una** debe aparecer en el `nombre`, en la `direccion` o en el nombre de un Servicio **activo** de la barbería, sin tildes ni mayúsculas y con `%` y `_` literales: `"Urdesa"` encuentra por dirección y `"corte manta"` encuentra las que hacen corte en Manta. Solo cuentan las 6 primeras palabras; el resto se ignora. Los demás filtros, el total y la paginación no cambian.
  - `servicio` (texto, 1 a 80 caracteres: barberías con un Servicio activo cuyo nombre lo contiene).
  - `abierta` (`true`: solo las abiertas ahora).
  - `libreHoy` (`true`: solo barberías con al menos un horario libre hoy para la duración mínima, definida abajo). Estrategia: (1) prefiltro SQL barato: publicada y activa, demás filtros, HorarioAtencion general con fila para el día local de hoy y `horaCierre` > hora local actual, sin Bloqueo de toda la barbería vigente ahora, y con al menos un servicio activo de un barbero activo (membresía ACTIVO y Usuario activo); (2) disponibilidad de `reservas` solo para las candidatas, en el orden pedido, con **tope de 100 candidatas**; (3) paginación después. Si hay más de 100 candidatas solo se evalúan las 100 primeras y `meta.total` cuenta únicamente las que pasaron esa evaluación.
  - `libreManana` (`true`, D-144: solo barberías con un horario libre mañana, según el día local de cada una; junto con `libreHoy=true` → `DATOS_INVALIDOS`). Misma estrategia: prefiltro SQL (HorarioAtencion general para el día de mañana, sin Bloqueo de toda la barbería que cubra ese día entero y con un servicio activo de un barbero activo), disponibilidad de las candidatas en el orden pedido y paginación después. Comparte con `libreHoy` el límite de 30 peticiones por minuto.
  - `radioKm` (D-144: entero de 1 a 100; requiere `lat` y `lng`, si no `DATOS_INVALIDOS`). Deja las barberías con distancia exacta menor o igual al radio y excluye las que no tienen coordenadas. Una a 5,04 km se muestra «A 5 km» y queda fuera de un radio de 5.
  - `calificacionMinima` (D-144: número de 1 a 5 con un decimal como máximo). Exige al menos 3 reseñas y compara el promedio **redondeado a un decimal**, como se muestra: 3,96 se ve «4.0» y entra con 4.
  - Con `servicio`, la hora libre de hoy y de mañana (filtros y campos) se calcula con el servicio activo más corto **que coincide** con el filtro y que ofrece un barbero activo (D-144).
  - `favoritas` (`true`: solo barberías marcadas en `Favorito` por el usuario autenticado que además cumplen publicada y activa; una favorita despublicada o desactivada desaparece, aunque la fila `Favorito` se conserve).
  - `orden`: `nombre` (defecto: primero las abiertas, luego las cerradas y al final las pausadas, cada grupo por nombre y luego `id`; D-118), `recomendado` (D-144: primero las que están a 25 km o menos, abiertas, cerradas y pausadas, cada grupo por distancia, nombre e `id`; luego las más lejanas **solo por distancia**, esté abierta o no; al final las que no tienen coordenadas, por nombre; sin `lat` ni `lng` equivale a `nombre`), `cercania` (requiere `lat` y `lng` válidos; distancia Haversine ascendente, sin coordenadas al final, luego por nombre) o `valoracion` ("Mejor valoradas": con 3 reseñas o más, por `calificacionPromedio` descendente, `totalResenas` descendente y `nombre`; las de menos de 3, al final por `nombre`; no oculta ninguna, RN-BUS-B).
  - `lat` y `lng`: opcionales y siempre juntos (números finitos `-90..90` y `-180..180`). Enviar solo uno, un valor fuera de rango, o `orden=cercania` sin ambos → `DATOS_INVALIDOS`; los mensajes de validación no repiten los valores recibidos. Sin `orden=cercania` se aceptan (juntos) solo para devolver `distanciaKm`. La distancia Haversine se calcula **en SQL** con `lat`/`lng` como parámetros de `Prisma.sql` etiquetado (nunca `$queryRawUnsafe` ni concatenación); el orden y la paginación de `recomendado`, `cercania` y `valoracion` también ocurren en la base de datos. `distanciaKm` se redondea a 1 decimal. Las coordenadas se usan solo durante la consulta: no se guardan en BD, caché, registro (pino) ni auditoría (RN-BUS-A).
  - `pagina` y `limite` (§10.1: 1 y 10 por defecto, máximo 50). Parámetro desconocido, `limite` > 50 o `q` vacío → `DATOS_INVALIDOS`.
- 200 `{ datos: [{ id, nombre, direccion, urlPortada, zonaHoraria, abierta, calificacionPromedio, totalResenas, esFavorita, distanciaKm, proximoHorarioHoy, abreEn, precioDesde }], meta: { pagina, limite, total } }`.
  - `urlPortada` es `null` sin portada; `distanciaKm` es `number | null`; `precioDesde` es texto decimal (`"8.00"`) del servicio activo más económico.
  - `zonaHoraria` (IANA) permite a la app mostrar `proximoHorarioHoy` (ISO UTC) como "Libre hoy HH:MM" en la hora de la barbería; también la devuelve `GET /asesor-estilo/barberias` por compartir `esquemaBarberiaListada`.
  - `proximoHorarioHoy`: `iniciaEn` del primer hueco libre de hoy (hoy según `zonaHoraria` de la barbería) en ISO UTC (`"2026-12-04T20:30:00.000Z"`), o `null` si no hay hueco hoy. Se calcula reutilizando el servicio de disponibilidad de `reservas` con la **duración mínima** = servicio activo más corto ofrecido por un barbero activo de esa barbería, con "Cualquiera disponible", **solo para las barberías de la página devuelta**. La app lo muestra como `"Libre hoy HH:MM"` en la hora de la barbería (`zonaHoraria`, que ya llega en el detalle).
  - `proximoHorarioManana` (D-144): `iniciaEn` del primer hueco de mañana (día local de la barbería) en ISO UTC, solo con `libreManana=true`; en cualquier otra consulta, `null`.
  - `abreEn` (D-118): ISO UTC de la próxima apertura de una barbería **cerrada**, o `null` si está abierta, pausada (`visibleParaClientes` false) o no abre en los próximos 7 días (exactamente 7 días cuenta). Usa el horario general y la `zonaHoraria` de la barbería con el criterio de `sqlAbierta`: apertura inclusive, cierre y pausa exclusivos. Antes de abrir es la apertura de hoy; en la pausa, `finPausa`; después de cerrar o en un día sin atención, la apertura del siguiente día que atiende. Un bloqueo de toda la barbería empuja la apertura a su fin, también si son seguidos o terminan a media jornada; si termina durante la pausa, es `finPausa`, y si termina después del cierre, el siguiente día que atiende. Se calcula solo para las cerradas visibles de la página devuelta, con una consulta por lote para los horarios generales y otra para los bloqueos de toda la barbería.
  - Las filas del listado salen de un único constructor de filas (`esquemaBarberiaListada`), también usado por `GET /asesor-estilo/barberias` (asesor.md).
  - Sin coincidencias: `datos` vacío y `total` 0 (no es error).

Favoritas (BUS-09, D-58):
- `PUT /barberias/:id/favorito` (Pub): barbería inexistente, inactiva o no publicada (no visible, incluso para un miembro) → `NO_ENCONTRADO` 404; `:id` no UUID → `DATOS_INVALIDOS`. Upsert idempotente en `Favorito`; responde `204`.
- `DELETE /barberias/:id/favorito` (Pub): elimina `(usuarioId, barberiaId)` si existe; responde `204` siempre (idempotente).
- El listado de favoritas usa `GET /barberias?favoritas=true`, reutilizando `TarjetaBarberia` y `EsqueletoTarjetaBarberia` con `portadaRecta` (al igual que Ver todas, `barberias/index.tsx`, D-114). En la app usa `EncabezadoPantalla` («Tus *favoritas.*» sin rojo y respaldo al Perfil del cliente), manejo mutuamente excluyente de error inicial (`error-favoritas`), error de refresco conservando la lista (`error-refresco`) y error al cargar más páginas (`error-mas` con Reintentar), y en el estado vacío «Explorar barberías» navega con `irAExplorarSinDuplicar` (`resetearPilaAtomica`) para activar la pestaña Explorar sin duplicar `(pestanas)`.
- Eliminación de cuenta (D-56, RN-CTA-C): al agregar la tabla `Favorito` en E4B.G (T8.18), `DELETE /usuarios/yo` elimina las filas de `Favorito` del usuario dentro de su transacción de eliminación (verificado en reglas.md, RN-CTA-C "favoritas"; con prueba).

Detalle, GET /barberias/:id (BUS-05, BUS-08, D-58):
- 200 `{ datos: { id, nombre, descripcion, direccion, latitud, longitud, telefono, urlPortada, zonaHoraria, abierta, cierraA, calificacionPromedio, totalResenas, esFavorita, precioDesde, horarios: [{ diaSemana, horaApertura, horaCierre, inicioPausa, finPausa }], cierres: [{ iniciaEn, terminaEn }] } }`. Horas locales `HH:mm`; `horarios` solo del horario general, ordenado por día; los días sin fila no atienden. `cierres`: Bloqueo de toda la barbería que aún no terminó y empieza dentro de `diasMaxAnticipacion`, por `iniciaEn`; sin `motivo`.
- Barbería inexistente, inactiva o no publicada, o id que no es UUID: NO_ENCONTRADO 404, también para quien no es miembro. Un miembro ACTIVO la ve aunque no esté publicada, con `publicada` y `activo` extra en la respuesta (la usa Gestión, pantalla 23:2147).
- No incluye servicios, barberos ni reseñas: la app los pide en sus rutas (`/servicios`, `/barberos`, `/resenas`, como en docs/pantallas.md).

Servicios, GET /barberias/:id/servicios (BUS-06):
- 200 `{ datos: [{ id, nombre, descripcion, precio, duracionMinutos }], meta: { total } }`: solo `activo` verdadero, por nombre, sin paginar. `precio` es texto con dos decimales ("25.00"); `descripcion` null si no hay. No expone `etiquetasEstilo`. Si hay una foto pública cuyo estilo coincide con alguna de sus etiquetas, incluye `urlMiniatura`: dos servicios no reciben la misma foto mientras quede otra de sus etiquetas, y entre las libres se prefiere la más reciente; el reparto es estable entre peticiones y solo mira las 20 fotos más recientes de cada etiqueta (D-146). Aplica el filtro de la galería pública del portafolio (D-74, D-99). Misma visibilidad y NO_ENCONTRADO que el detalle.

Próximos turnos, GET /barberias/:id/barberos/proximos-turnos?servicioId= (BUS-07, D-123):
- 200 `{ datos: [{ barberoId, proximoTurno }], meta: { total } }`: un elemento por cada barbero del listado público de `/barberos`, en su mismo orden, y nada más (sin citas, ocupación ni motivos). `proximoTurno` es el primer inicio libre en ISO 8601 UTC o `null`.
- Ventana: hoy y los 6 días siguientes en la zona horaria de la barbería, sin pasar de `diasMaxAnticipacion`. Respeta horario general y del barbero, descansos, bloqueos, citas activas y `minutosMinAnticipacion`: usa el mismo cálculo que `/disponibilidad` (el `proximoTurno` de un barbero con `servicioId` es el primer inicio que `/disponibilidad` devuelve para ese servicio y barbero).
- Con `?servicioId=<UUID>` usa la duración de ese servicio; los barberos que no lo ofrecen devuelven `null`. Si no es un servicio activo de la barbería: 404 `NO_ENCONTRADO`; mal formado: 422 `DATOS_INVALIDOS`. Sin `servicioId`, la duración de cada barbero es la de su servicio activo más corto.
- Barbería pausada o sin publicar: todos `null`. Barbería no visible: 404 (misma visibilidad que el detalle).
- No considera las citas del propio cliente (D-112); ese cruce se sigue avisando en Fecha y hora. Carga horarios, bloqueos y citas una sola vez para todos los barberos y pasa por el semáforo del cálculo de disponibilidad. Misma cadena de lectura pública que `/barberos` (D-115): con o sin sesión, límite por IP de invitados, `Cache-Control: private, no-store`.

Barberos, GET /barberias/:id/barberos (BUS-07):
- 200 `{ datos: [{ id, nombreVisible, urlFoto, servicios: [servicioId] }], meta: { total } }`: `id` es el PerfilBarbero (§10.1); solo membresía ACTIVO, con el Usuario `activo` verdadero (D-33: la cuenta desactivada, D-05, se oculta aunque la membresía sea ACTIVO) y con al menos un servicio activo asignado; `servicios` solo trae ids de servicios activos. Por `nombreVisible`, sin paginar. Nunca expone correo ni teléfono del barbero. Misma visibilidad que el detalle.
- Cada perfil incluye `estilosFrecuentes` (D-123): hasta 2 códigos de `ESTILOS_CORTE`, los más repetidos en su portafolio público; en empate gana el de la foto más reciente y luego el código; vacío con menos de 3 trabajos.
- Cada perfil incluye hasta tres `miniaturasPortafolio`, ordenadas por `creadaEn DESC, id DESC`. Con `?servicioId=<UUID>` se sitúan primero las fotos cuyo `estilo` coincide con alguna `etiquetasEstilo` del servicio de esa barbería y se completa con los trabajos recientes del mismo barbero. La prioridad se aplica antes del límite y se conserva el orden por fecha e id dentro de cada grupo. Sin etiquetas o sin coincidencias se devuelven los trabajos más recientes.
- Con `?estilo=` se conserva el filtro exacto de las miniaturas, sin completar con otros estilos, y se ordenan los barberos por `cantidadTrabajosEstilo` descendente, conservando el orden original en empates. Si también se envía `servicioId`, se valida la pertenencia del servicio y prevalece el filtro exacto. Un `servicioId` mal formado da `DATOS_INVALIDOS` (422), y un servicio inexistente o de otra barbería da `NO_ENCONTRADO` (404). `servicioId` solo cambia las miniaturas, la reserva sigue validando qué barberos ofrecen el servicio.

## API
Prefijo /api/v1. Pub = cualquier usuario autenticado; los GET de lectura públicos (los siete de D-115 y `/barberos/proximos-turnos`, D-123) también aceptan invitado.
| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| GET | /barberias | Pub | 200 |
| GET | /barberias/:id | Pub | 200 |
| GET | /barberias/:id/servicios | Pub | 200 |
| GET | /barberias/:id/barberos | Pub | 200 |
| GET | /barberias/:id/barberos/proximos-turnos (BUS-07, D-123) | Pub | 200 |
| PUT | /barberias/:id/favorito (BUS-09, D-58) | Pub | 204 |
| DELETE | /barberias/:id/favorito (BUS-09, D-58) | Pub | 204 |

## Errores
DATOS_INVALIDOS, AUTENTICACION_REQUERIDA, TOKEN_VENCIDO, NO_ENCONTRADO. Ver docs/errores.md.

## Pantallas
Tomadas de docs/pantallas.md. Todas las vistas nuevas usan los estados globales (`80:1309`, `80:1331`, `80:1344`).

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Explorar 2.0 (saludo, campana, buscador + hoja de filtros, ticket próxima cita, chips, tarjeta asesor, carrusel) | 56:20 | `(cliente)/(pestanas)/explorar` |
| Explorar sin resultados (ancho completo, icono compacto) | 76:949 | `(cliente)/(pestanas)/explorar` |
| Detalle de barbería 2.0 (corazón, estrellas, pestañas Servicios / Barberos / Reseñas, "Cómo llegar", barra "Desde $X") | 56:132 | `(cliente)/barberias/[id]` |
| Barberías favoritas (desde Perfil) | sin nodo (App 2.0) | `(cliente)/perfil/favoritas` |
| Reserva 1 Servicio (destino de Reservar, BUS-10) | 69:261 | `(cliente)/barberias/[id]/reserva/servicio` |
| Carga, Error de red, Sin conexión | 80:1309, 80:1331, 80:1344 | estados de cada pantalla |

Explorar 2.0: búsqueda con espera de 300 ms tras la última tecla, esqueletos de carga (D-26), campana con punto rojo (D-54), ticket oscuro `"PRÓXIMA CITA"` con cuenta regresiva y línea perforada si el cliente tiene una próxima cita activa, accesos rápidos (`Todo`, `Cerca`, `Libre hoy`, `Abierta ahora`, `Libre mañana`, `★ 4+`, `Favoritas`) y hoja de filtros (distancia, cuándo, «Solo mostrar» con calificación y favoritas, servicio y orden; «Ver N barberías» fijo al pie, D-144), tarjeta beige del asesor, sección con `"Ver todas"` (reemplaza `"Ver mapa"` de Figma) y carrusel de tarjetas con corazón de favorita, estrellas, ubicación/dirección y `"Libre hoy HH:MM"`. Sin campo `barrio`. D-118: las tarjetas (Explorar, Ver todas, Favoritas, `FilaBarberia`) muestran bajo el nombre dos líneas, cada una de un solo renglón con puntos suspensivos si no cabe (D-140, ajusta D-118): `"★ 4.8 (8) · desde $5"` (`"Nueva · desde $6"`; un precio 0 o ausente no se muestra) y, en gris, la distancia o, sin ella, la dirección; si faltan las dos, el renglón queda reservado. Todas miden lo mismo y el esqueleto también, sin altos fijos. La distancia va en metros por debajo de 1 km, como `"A 1,2 km"` desde 1 km (`"A 3 km"` si el decimal es 0), sin decimales desde 10 km (`"A 202 km"`, en toda la app) y como `"A menos de 100 m"` si llega 0. La etiqueta accesible lee la dirección una sola vez. El estado va en este orden: `"Cerrada temporalmente"`, `"Libre hoy HH:MM"`, `"Abierta"`, `"Abre HH:MM"` (hoy), `"Abre mañana HH:MM"`, `"Abre lun HH:MM"` y `"Cerrada"` (también si `abreEn` no llega o ya pasó), siempre en la hora de la barbería; «Dónde hacértelo» usa solo el estado. El chip `"Todo"` quita los filtros y vuelve a «Recomendadas», conservando el texto del buscador y la ubicación. Al unir páginas se descartan las barberías repetidas por id. El detalle (`56:132`) no cambia su línea bajo el nombre. La ubicación **solo se pide** al tocar `"Cerca"`, una distancia o «Más cercanas»; si el permiso ya está concedido, Explorar la toma al abrirse (sin pedirla) para ordenar las recomendadas y mostrar la distancia, sin marcar ningún filtro; si llega cuando la persona ya deslizó o tocó la lista, se aplica en el siguiente filtro o al actualizar (D-144). Se conserva con «Todo» y con «Quitar filtros». En el detalle, `"Cómo llegar"` abre Google Maps; Reservar del detalle abre Reserva 1 y Reservar de un servicio abre Reserva 2 con el servicio elegido.

## Criterios de aceptación
- HU-BUS-01: Dadas 12 barberías activas y publicadas y `limite` 10, cuando se pide GET /barberias, entonces 10 por nombre con `meta.total` 12; con `pagina=2`, 2 más.
- HU-BUS-01: Dadas una barbería sin servicios activos (no publicada), una inactiva y una publicada, cuando se lista, entonces solo sale la publicada.
- HU-BUS-03: Dadas "Clásica Norte" (dirección "Av. Amazonas, Urdesa") y "Barber Sur" (dirección "Centro"), cuando `q=clas`, `q=CLÁS` o `q=urdesa`, entonces las tres veces solo "Clásica Norte"; con `q=zzz`, `datos` vacío y 200.
- BUS-03: Dado hoy martes 10:00 en America/Guayaquil con horario 09:00-18:00 y pausa 13:00-14:00, cuando `abierta=true`, entonces sale; a las 13:30 o con un Bloqueo de barbería vigente, no sale y su `abierta` es false.
- BUS-03: Dado un servicio "Corte clásico" en una barbería, cuando `servicio=corte`, entonces solo salen barberías con un servicio activo así; uno desactivado no cuenta.
- BUS-01: Dados `limite=51`, `pagina=0`, `q=`, `orden=invalido` o `orden=cercania` sin `lat`/`lng`, cuando se lista, entonces DATOS_INVALIDOS; sin token, AUTENTICACION_REQUERIDA.
- BUS-04 (RN-BUS-A, cercanía): Dadas tres barberías (A a 1 km, B a 5 km y C sin coordenadas), cuando se pide `GET /barberias?orden=cercania&lat=-2.17&lng=-79.92`, entonces salen en orden `[A, B, C]` con `distanciaKm` numérico en A y B y `null` en C, y las coordenadas del cliente no se escriben en BD ni logs.
- BUS-04 (RN-BUS-B, mejor valoradas): Dadas barbería A (promedio 5.0 con 2 reseñas), B (4.6 con 5 reseñas), C (4.9 con 3 reseñas) y D (sin reseñas, nombre anterior a A), cuando `GET /barberias?orden=valoracion`, entonces salen `[C, B]` y después las de menos de 3 reseñas por nombre, `[D, A]`.
- BUS-09 (favoritas): Dado un cliente autenticado, cuando hace `PUT /barberias/:id/favorito`, entonces `204`, `esFavorita` es `true` en listado y detalle y la barbería aparece en `GET /barberias?favoritas=true`; repetir `PUT` sigue dando `204`; tras `DELETE /barberias/:id/favorito` (`204`), desaparece de favoritas; intentar marcar una no publicada da `NO_ENCONTRADO` 404.
- E4B.G (`proximoHorarioHoy` y `libreHoy`): Dada una barbería con primer hueco hoy a las 15:30 local (America/Guayaquil, UTC-5) y otra sin huecos hoy, cuando `GET /barberias`, entonces la primera trae `proximoHorarioHoy` `"<hoy>T20:30:00.000Z"` y la segunda `null`; con `libreHoy=true`, solo aparece la primera.
- E4B.G (`libreHoy`, prefiltro y tope): Dadas una barbería sin fila de horario para hoy, una ya cerrada por hora, una con Bloqueo de toda la barbería vigente y una sin barbero activo con servicio activo, cuando `libreHoy=true`, entonces ninguna sale sin consultar disponibilidad; dadas 101 candidatas, solo se evalúan las 100 primeras en el orden pedido y `meta.total` no pasa de 100.
- E4B.G (zona horaria, `fijarAhora`): Dado `fijarAhora` a las 23:30 hora local en America/Guayaquil (04:30 UTC del día siguiente) y una barbería abierta hasta las 23:59 con un hueco a las 23:45, cuando se lista y se pide el detalle, entonces "hoy" es el día local: `proximoHorarioHoy` es ese hueco en ISO UTC, `libreHoy=true` la incluye y `cierraA` es `"23:59"`.
- BUS-01 (D-118, `abreEn`): Dada una barbería con horario 09:00-18:00 y pausa 13:00-14:00 en America/Guayaquil y `fijarAhora`, cuando está cerrada, entonces `abreEn` es la apertura de hoy antes de las 09:00, `finPausa` durante la pausa, la apertura del día siguiente que atiende después de las 18:00, y `null` si está abierta, pausada o no abre en 7 días (con el límite de exactamente 7 días como incluido).
- BUS-01 (D-118, bloqueos): Dados bloqueos de toda la barbería seguidos, uno que termina durante la pausa y otro que termina después del cierre, entonces `abreEn` es el fin del último bloqueo seguido, `finPausa` y el siguiente día que atiende.
- BUS-01 (D-118, orden): Dadas una abierta, una cerrada y una pausada (favoritas), cuando `orden=nombre`, entonces salen abierta, cerrada y pausada, cada grupo por nombre; `cercania` y `valoracion` no cambian.
- BUS-04 (distancia): Dados `lat=-2.17` sin `lng`, `lat=95&lng=0`, o `orden=cercania` sin ambos, entonces DATOS_INVALIDOS sin repetir los valores en el mensaje; con `lat` y `lng` y `orden=nombre`, el orden es por nombre y `distanciaKm` viene calculado; con `orden=cercania` y `valoracion`, orden y paginación salen de la base (`pagina=2` no repite filas).
- RN-BUS-A: Dada una petición con `lat=-2.17&lng=-79.92`, cuando termina (200 o error), entonces ninguna tabla de BD ni la salida capturada del registro (pino, incluida la URL con query) ni `AuditoriaEvento` contiene esos valores.
- D-144 (radio): Dadas una a algo menos de 5 km, otra a algo más y otra sin coordenadas, con `radioKm=5` solo sale la primera; `radioKm` sin `lat` y `lng` → `DATOS_INVALIDOS`.
- D-144 (recomendado): Dadas, a más de 25 km, una abierta lejana y una cerrada menos lejana, sale primero la menos lejana; dentro de 25 km, primero las abiertas. Las páginas no repiten filas.
- D-144 (calificación): con `calificacionMinima=4`, un promedio de 3,96 con 3 reseñas entra; 3,94 no; 5,00 con 2 reseñas no.
- D-144 (mañana): a las 23:59 y a las 00:00 locales, «mañana» es el día local siguiente de cada barbería; `libreHoy` junto con `libreManana` → `DATOS_INVALIDOS`.
- D-144 (servicio): una barbería donde el servicio filtrado no cabe hoy, aunque sí otro más corto, no sale con `libreHoy=true`.
- BUS-03/BUS-09 (favoritas visibles): Dada una favorita que luego se despublica, cuando `favoritas=true`, entonces no aparece; un `PUT` favorito sobre una barbería inactiva o no publicada da NO_ENCONTRADO aunque el usuario sea su miembro.
- RN-CTA-C: Dado un usuario con 2 favoritas, cuando `DELETE /usuarios/yo` termina, entonces no quedan filas `Favorito` suyas.
- BUS-08 (D-124, app): la pestaña Horario muestra una tabla con el día de hoy en su propia fila («Martes (hoy)») y su horario real según los cierres (normal, tramos que se atienden, «Cerrado · cierre especial» o «Cerrado»), la pausa común como última fila («Pausa» y «13:00 a 14:00»), horas «09:00 a 20:00», «Cierres próximos» sin los que solo afectan a hoy y, encima, «Primer turno» tomado de `GET /barberias/:id/barberos/proximos-turnos` (misma consulta y caché de la pestaña Barberos, vigente 30 segundos). El motivo de un cierre nunca se pide ni se muestra. Sin cambios en la API.
- BUS-05 (D-125, app): la pestaña Reseñas muestra el resumen de toda la barbería con la distribución por estrellas (sin barras con menos de 3 reseñas), un filtro por barbero cuando hay reseñas de 2 o más (con `barberoId` y su propia paginación; el resumen no cambia) y, en cada reseña, la fecha relativa y «Reservar este corte»; la reseña ya no se toca ni cambia la barra de Reservar.
- BUS-05: Dada una barbería publicada abierta hasta las 20:00 con servicio más barato de `"8.00"`, cuando GET /barberias/:id, entonces 200 con `cierraA: "20:00"`, `precioDesde: "8.00"`, `latitud`, `longitud`, `calificacionPromedio`, `totalResenas`, `esFavorita`, horarios por día, `cierres` futuros sin `motivo` y sin `claveArchivo` ni reglas internas; con un UUID inexistente, NO_ENCONTRADO.
- BUS-05: Dada una no publicada, cuando la pide un cliente, entonces NO_ENCONTRADO; cuando la pide su propietario, 200 con `publicada` false.
- HU-BUS-02: Dados un servicio activo ("Corte", "25.00", 30) y otro desactivado, cuando GET /barberias/:id/servicios, entonces solo el activo con precio y `duracionMinutos`.
- BUS-07: Dado un barbero ACTIVO con 2 servicios y otro INACTIVO, cuando GET /barberias/:id/barberos, entonces solo el activo, con sus 2 ids y `urlFoto` null sin foto.
- BUS-07 (D-33): Dado un barbero con membresía ACTIVO y Usuario inactivo, cuando GET /barberias/:id/barberos, entonces no aparece y `meta.total` no lo cuenta.
- BUS-07 (T10.58): Dado un servicio con etiquetas y trabajos coincidentes más antiguos que otros trabajos, cuando se envía `servicioId`, entonces van primero las coincidencias de cada barbero y se completa hasta tres sin repetir. Con `estilo` explícito solo aparecen los trabajos de ese estilo.
- BUS-07 (D-123): Dado un barbero con 3 trabajos de «fade» y 1 de otro estilo, cuando GET /barberias/:id/barberos, entonces `estilosFrecuentes` es `['fade', …]`; con menos de 3 trabajos, `[]`; con empate gana el de la foto más reciente.
- BUS-07 (D-123): Dado un barbero con un hueco hoy, cuando GET /barberias/:id/barberos/proximos-turnos?servicioId=, entonces su `proximoTurno` es el primer inicio de `/disponibilidad` para ese servicio y barbero; con descanso, bloqueo, día cerrado o anticipación mínima se salta ese tramo; sin turnos en 7 días es `null`; un barbero que no ofrece el servicio es `null`; un servicio ajeno o inactivo da 404; con la barbería pausada todos son `null`.
- BUS-10: Dado el detalle abierto, cuando marca el servicio "Corte" y toca Reservar en la barra, entonces la app abre directo la elección de barbero con ese servicio; sin servicio marcado, abre el paso Servicio (D-122).
- BUS-10 (D-123): Dado el detalle con el servicio «Buzz cut» y el barbero «Bryan V.» marcados, cuando toca Reservar, entonces la app abre Fecha y hora con ambos (Atrás vuelve al detalle con todo marcado); con solo el barbero abre el paso Servicio con sus servicios (D-109).

## Pruebas
- Casos PO: §15.1 no asigna ninguno; se verifica con aceptación y SEG-02 (no ver otra barbería no publicada).
- Por regla: D-07 (no publicada o inactiva no aparece ni se abre), RN-21 (servicio inactivo oculto), `abierta` en límites (apertura inclusive, cierre y pausa exclusivos), RN-BUS-A (sin persistir ni registrar `lat`/`lng`), RN-BUS-B (mínimo 3 reseñas y sin coordenadas al final), favoritas idempotentes y cálculo de `proximoHorarioHoy`.

## Fuera de alcance
- Mapa interactivo dentro de la app móvil (reemplazado por `"Ver todas"` y `"Cómo llegar"` en Google Maps), disponibilidad por día completo (módulo de reservas), servicios inactivos y lectura de horarios para el propietario (`administracion.md`).

## Dudas
Ninguna abierta. Decididas:
1. `servicio` filtra por texto del nombre, no por id: los ids son de cada barbería (§10.2 no define el filtro).
2. Filtro `abierta` y `diaSemana` 0 = domingo; `abierta` usa solo el horario general.
3. Búsqueda sin tildes con la extensión `unaccent` de PostgreSQL; si se usa `$queryRaw`, solo con plantilla etiquetada `Prisma.sql`.
4. Servicios, barberos y reseñas no se incrustan en el detalle: la app los pide en sus rutas.
5. `precio` como texto "25.00"; `limite` > 50 es DATOS_INVALIDOS en vez de recortarse.
6. Barbería no publicada o inactiva en el detalle: NO_ENCONTRADO salvo para miembros ACTIVO (D-32).
7. BUS-08: cierres futuros de toda la barbería dentro de `diasMaxAnticipacion`, sin motivo (D-32).
9. Distancia en SQL (Haversine con `Prisma.sql`), `libreHoy` con prefiltro y tope de 100, `proximoHorarioHoy` en ISO UTC y `favoritas` solo visibles: decididos por el usuario para T8.18.
8. Explorar 2.0, favoritas `BUS-09`, ubicación sin almacenar, búsqueda en `nombre` y `direccion` (sin campo `barrio`) y `"Libre hoy"` con la duración mínima de servicios activos: D-58.

## E4D.H (D-83): barbería pausada (O4)
- `esquemaBarberiaListada` suma `visibleParaClientes` (`boolean`) y `fechaRegresoEn` (`string | null`, ISO UTC).
- `GET /barberias`:
  - Sin `favoritas=true` (Explorar, búsqueda, `abierta`, `libreHoy`, `orden`): usa el filtro único `sqlBarberiaAceptaReservas` (`activo && publicada && visibleParaClientes`). Las barberías pausadas no aparecen.
  - Con `favoritas=true`: incluye barberías `activo && publicada` aunque `visibleParaClientes` sea `false`; para las pausadas devuelve `visibleParaClientes: false`, `fechaRegresoEn`, `abierta: false` y `proximoHorarioHoy: null` (en la app se muestran como «Cerrada temporalmente» sin acción de reservar).
- `GET /barberias/:id` (enlace directo o QR): si la barbería está `activo && publicada && !visibleParaClientes`, responde **`200`** con `visibleParaClientes: false`, `fechaRegresoEn`, `abierta: false` y `cierraA: null`. Si está `!activo || !publicada`, sigue respondiendo `404 NO_ENCONTRADO` a no miembros. En la app, al abrir una barbería pausada se muestra el aviso «Cerrada temporalmente» (con la fecha de regreso si existe en `zonaHoraria` de la barbería) y se ocultan/deshabilitan las acciones de reservar y lista de espera.
- `PUT /barberias/:id/favorito`: admite barberías `activo && publicada` (también pausadas, para que quien llega por QR pueda guardarla); `DELETE` sigue idempotente.
- `GET /asesor-estilo/barberias` y `POST /barberias/:id/asesor-estilo`: usan el cálculo único de «¿acepta reservas?» (la barbería pausada no sale en «Dónde hacértelo»; `POST /barberias/:id/asesor-estilo` en una pausada responde `BARBERIA_PAUSADA` 409).
- Criterios: barbería publicada y pausada no aparece en `GET /barberias` ni en `GET /barberias?q=...` ni en `GET /asesor-estilo/barberias`; sí aparece en `GET /barberias?favoritas=true` con `visibleParaClientes: false`, `abierta: false`, `proximoHorarioHoy: null`; `GET /barberias/:id` responde `200` con `visibleParaClientes: false`, `fechaRegresoEn`, `abierta: false`, `cierraA: null`.

## Referencias
DERCAS §3.2, §6 (HU-BUS-01 a HU-BUS-03), §9.2, §10.1, §10.2, §11.6, D-07, D-10, D-26, D-32, D-33, D-57, D-58.
