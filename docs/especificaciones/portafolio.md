# Especificación: portafolio por barbero

## Propósito

Permitir que cada barbero muestre una galería pública de sus cortes reales por estilo (`ESTILOS_CORTE`, D-49) con respaldo de consentimiento de terceros, ayudar al cliente a elegir barbería y barbero según su estilo, y permitir la moderación del propietario desde el panel web.

## Funcionalidades

| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| D-74 / BUS-07 | Galería pública paginada de trabajos por barbero con filtro por estilo | Debe |
| D-74 | Subida de fotos por el propio barbero desde la app (hasta 30 por perfil, con confirmación obligatoria de permiso) | Debe |
| D-74 / ADM-04 | Borrado de fotos por el barbero dueño o por el propietario desde el panel (con respaldo de consentimiento y auditoría) | Debe |
| D-106 | Visor, edición de estilo y descripción, y selección para borrado múltiple en «Mis trabajos» | Debe |
| D-74 / IA-04 | Hasta 3 fotos recientes del estilo por barbería en "Dónde hacértelo" (`GET /asesor-estilo/barberias`) | Debe |
| D-74 / RES-02 | Miniaturas por barbero en `GET /barberias/:id/barberos` y orden prioritario por `cantidadTrabajosEstilo` con `?estilo=` | Debe |

## Reglas aplicables

- **D-74**: hasta 30 fotos por `PerfilBarbero`, estilo obligatorio de `ESTILOS_CORTE` (D-49), descripción opcional hasta 120 caracteres, consentimiento explícito `"true"` obligatorio (`422 DATOS_INVALIDOS` en cualquier otro valor o ausencia).
- **D-131**: el listado del portafolio de un barbero añade `meta.estilosConFotos` (códigos con al menos una foto visible para quien pregunta, sin aplicar el filtro `estilo`); los filtros de la app y del panel solo muestran esos.
- **SEG-04**: aislamiento por barbería; recurso de otra barbería o ajeno → `404 NO_ENCONTRADO`. `DELETE /barberias/:id/portafolio/:fotoId` verifica `foto.barberiaId === :id`.
- **SEG-13 / SEG-14 / §8.7**: JPEG o PNG verificados por bytes mágicos, máximo 5 MB, recomprimidos con `sharp` a máximo 1024 px en el lado mayor, JPEG calidad 80, sin metadatos EXIF/XMP; clave pública `barberos/<perfilId>/portafolio-<uuid>.jpg`.
- **Visibilidad (D-32, D-33, D-74)**:
  - Clientes/terceros: solo si la barbería está `activo && publicada` y la membresía del barbero está `ACTIVO` (con usuario `activo`); si no, `404 NO_ENCONTRADO`.
  - Barbero dueño (`ACTIVO`) y propietario (`ACTIVO`) de la barbería: pueden consultar el portafolio aunque la barbería aún no esté publicada; el propietario también puede consultar/borrar si la membresía del barbero está `INACTIVO` (para moderación).
  - Si la membresía pasa a `INACTIVO`, las fotos se ocultan al público pero se conservan; al reactivarla vuelven a verse.
  - Al eliminar cuenta (`DELETE /usuarios/yo`, D-56), se borran todas las `FotoPortafolio` del barbero (filas en la transacción y archivos del almacén tras el commit) en todas sus barberías.
- **Borrado físico**: al borrar una foto (o al eliminar cuenta), el archivo se elimina de `AlmacenArchivos` tras el commit. Si el borrado en el almacén falla, se registra un aviso (`warn`) con la clave (sin datos personales) y la petición responde éxito sin fallar.
- **Caché sin conexión (D-73)**: las imágenes públicas usan `expo-image` con `cachePolicy="disk"`. Ni la galería del portafolio ni `['barberias', id, 'barberos', { estilo }]` entran en la caché persistida de D-73. Sin conexión, "Agregar" permanece deshabilitado.

## Modelo

Referencia: DERCAS §9.2 y D-74.

- `FotoPortafolio` (`fotos_portafolio`):
  - `id`: `Uuid` PK
  - `perfilBarberoId`: `Uuid`
  - `barberiaId`: `Uuid`
  - `clave`: `VarChar(255)` único (`barberos/<perfilId>/portafolio-<uuid>.jpg`)
  - `estilo`: `VarChar(40)` (código válido de `ESTILOS_CORTE`, D-49)
  - `descripcion`: `VarChar(120)?`
  - `consentimientoPor`: `Uuid` (FK a `Usuario.id`, el barbero que subió y confirmó)
  - `consentimientoEn`: `Timestamptz(3)`
  - `creadaEn`: `Timestamptz(3)` (por defecto `now()`)
  - FK compuesta `(perfilBarberoId, barberiaId)` → `PerfilBarbero(id, barberiaId)` (`onDelete: Restrict`).
  - Índices: `(barberiaId, estilo, creadaEn DESC)` y `(perfilBarberoId, creadaEn DESC, id DESC)`.

## API

| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| POST | `/api/v1/barberias/:id/barberos/:perfilId/portafolio` | Barbero dueño o Propietario con perfil propio activo (`ACTIVO`, D-150) | 201 |
| GET | `/api/v1/barberias/:id/barberos/:perfilId/portafolio` | Autenticado (público o miembro `ACTIVO`) | 200 |
| PATCH | `/api/v1/barberias/:id/portafolio/:fotoId` | Barbero dueño o Propietario con perfil propio activo (`ACTIVO`, D-150) | 200 |
| DELETE | `/api/v1/barberias/:id/portafolio/:fotoId` | Barbero dueño o Propietario (`ACTIVO`) | 204 |
| POST | `/api/v1/barberias/:id/portafolio/eliminar` | Barbero dueño o Propietario (`ACTIVO`) | 204 |
| GET | `/api/v1/asesor-estilo/barberias` | Autenticado | 200 |
| GET | `/api/v1/barberias/:id/barberos` | Autenticado | 200 |

### Detalles clave

- **`POST /barberias/:id/barberos/:perfilId/portafolio`**:
  - Multipart (`multipart/form-data`, drenado en memoria hasta 10 MB como las demás subidas): `imagen` (JPEG/PNG <= 5 MB), `estilo` (`CodigoEstiloCorte`), `descripcion?` (trim, máx. 120, sin caracteres de control; vacío → `null`), `consentimiento` (debe ser exactamente `"true"`).
  - Solo el dueño de ese `PerfilBarbero` activo (`BARBERO` o `PROPIETARIO` que atiende, con `perfilId === contexto.barberoId`, D-150). Sin perfil propio activo o sobre otro barbero / barbería ajena → `404 NO_ENCONTRADO`.
  - Dentro de la transacción: `SELECT id FROM perfiles_barbero WHERE id = :perfilId AND "barberiaId" = :id FOR UPDATE`, contar fotos existentes; si `>= 30` → `409 LIMITE_PORTAFOLIO` (borrando el archivo subido al almacén).
  - Auditoría: `PORTAFOLIO_FOTO_SUBIDA` en `RegistroAuditoria`.
  - Respuesta `201`: `{ datos: FotoPortafolioRespuesta }`.
- **`GET /barberias/:id/barberos/:perfilId/portafolio?estilo=&cursor=&limite=`**:
  - `estilo` opcional (`CodigoEstiloCorte`), `limite` entero 1..50 (defecto 20), `cursor` opcional (`<creadaEn ISO>|<id UUID>`).
  - Orden: `creadaEn DESC, id DESC`.
  - Respuesta `200`: `{ datos: FotoPortafolioRespuesta[], meta: { total, siguienteCursor } }`.
  - Si consulta el propietario o barbero dueño (`ACTIVO` en esa barbería), cada elemento incluye `consentimiento: { confirmadoPorNombre, confirmadoEn }` para respaldo de moderación en el panel. Para clientes/terceros ese campo se omite.
- **`DELETE /barberias/:id/portafolio/:fotoId`**:
  - Verifica `foto.barberiaId === :id` (si no, `404 NO_ENCONTRADO`). Si actúa un barbero, además `foto.perfilBarberoId === contexto.barberoId` (si no, `404 NO_ENCONTRADO`).
  - Borra fila y registra auditoría `PORTAFOLIO_FOTO_ELIMINADA` en transacción; tras commit elimina la clave en `AlmacenArchivos` (si falla, `registro.warn` con `clave` sin datos personales y responde `204`).
- **`PATCH /barberias/:id/portafolio/:fotoId`** (D-106):
  - JSON estricto con al menos un campo de `{ estilo?, descripcion? }`. El estilo pertenece a `ESTILOS_CORTE`. La descripción se recorta, admite hasta 120 caracteres, excluye caracteres de control y se quita con `null` o texto vacío. Entrada inválida → `422 DATOS_INVALIDOS`.
  - Solo el dueño activo de ese `PerfilBarbero` (`BARBERO` o `PROPIETARIO` que atiende, D-150). Foto inexistente, de otro barbero o de otra barbería → `404 NO_ENCONTRADO`.
  - Edita los campos enviados y registra `PORTAFOLIO_FOTO_EDITADA` en la misma transacción. Devuelve `{ datos: FotoPortafolioRespuesta }` con la misma imagen y respaldo de consentimiento.
- **`POST /barberias/:id/portafolio/eliminar`** (D-106):
  - JSON estricto `{ ids }` con 1 a 30 UUID únicos. Las diferencias de mayúsculas no hacen único un UUID. Entrada inválida → `422 DATOS_INVALIDOS`.
  - Mismos permisos que el DELETE individual. Si una foto no existe o queda fuera de alcance, responde `404 NO_ENCONTRADO` y conserva todas las filas, auditorías y archivos. Si todas son válidas, borra las filas y registra `PORTAFOLIO_FOTO_ELIMINADA` por foto en una transacción. Retira los archivos tras el commit y avisa en el registro ante un fallo del almacén.
- **`GET /asesor-estilo/barberias?estilo=`**:
  - Cada elemento de `datos` añade `fotosPortafolio: { id, url, estilo }[]` con hasta 3 fotos más recientes de ese estilo de barberos con membresía `ACTIVO` y usuario `activo` en esa barbería.
- **`GET /barberias/:id/barberos?estilo=`**:
  - Acepta `?estilo=` opcional (`CodigoEstiloCorte`, validación estricta).
  - Cada barbero añade `totalTrabajos: number` (total de fotos de su portafolio), `miniaturasPortafolio: { id, url, estilo }[]` (hasta 3 más recientes; del estilo indicado si viene `?estilo=`, o generales si no) y `cantidadTrabajosEstilo?: number` (solo presente cuando viene `?estilo=`).
  - Orden con `?estilo=`: primero los barberos con `cantidadTrabajosEstilo > 0` ordenados por `cantidadTrabajosEstilo DESC`, conservando el orden original (`nombreVisible ASC, id ASC`) dentro de cada grupo. Sin `?estilo=`: orden idéntico al actual.

## Errores

`AUTENTICACION_REQUERIDA` (401), `ACCESO_DENEGADO` (403), `NO_ENCONTRADO` (404), `LIMITE_PORTAFOLIO` (409), `DATOS_INVALIDOS` (422), `DEMASIADAS_SOLICITUDES` (429). Ver `docs/errores.md`.

## Pantallas

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Mis trabajos (barbero, app) | — | `(barbero)/agenda/perfil/trabajos` |
| Galería de trabajos del barbero (cliente, app) | — | `(cliente)/barberias/[id]/barberos/[perfilId]/trabajos` |
| Detalle de barbería — botón "Trabajos (N)" (app) | `56:132` | `(cliente)/barberias/[id]` |
| Elegir barbero — miniaturas y "N trabajos de <estilo>" (app) | `69:341` | `(cliente)/barberias/[id]/reserva/barbero` |
| Dónde hacértelo — hasta 3 fotos del estilo (app) | — | `(cliente)/asesor/donde-hacertelo` |
| Detalle de barbero — pestaña "Trabajos" (panel) | `18:1315` | `/equipo/:membresiaId` |

## Criterios de aceptación

- **CA-POR-01**: Dado un barbero `ACTIVO`, cuando sube una foto JPEG/PNG válida (<= 5 MB) con `estilo` de `ESTILOS_CORTE` y `consentimiento = "true"`, entonces se guarda recomprimida sin EXIF/XMP en `barberos/<perfilId>/portafolio-<uuid>.jpg`, responde `201` y audita la subida.
- **CA-POR-02**: Dado un multipart sin `consentimiento` o con valor distinto del texto exacto `"true"`, cuando se llama a `POST`, entonces responde `422 DATOS_INVALIDOS` y no guarda ningún archivo.
- **CA-POR-03**: Dado un perfil con 29 fotos, cuando llegan 2 subidas simultáneas, entonces solo una termina en `201` (total 30) y la otra recibe `409 LIMITE_PORTAFOLIO` sin dejar archivos huérfanos.
- **CA-POR-04**: Dado un cliente, cuando consulta el portafolio de un barbero de una barbería no publicada o cuya membresía está `INACTIVO`, entonces recibe `404 NO_ENCONTRADO`; al reactivar la membresía vuelve a verlo; si el barbero elimina su cuenta (`DELETE /usuarios/yo`), sus filas y archivos se borran definitivamente.
- **CA-POR-05**: Dado un propietario o el barbero dueño, cuando llama a `DELETE /barberias/:id/portafolio/:fotoId` con una foto de esa barbería, entonces responde `204`, audita y elimina el archivo del almacén; si la foto es de otra barbería o de otro barbero (cuando actúa un barbero), responde `404`.
- **CA-POR-06**: Dado `GET /barberias/:id/barberos?estilo=fade`, los barberos con trabajos de `fade` van primero ordenados por `cantidadTrabajosEstilo` descendente con orden estable, y sin `?estilo=` el orden es idéntico al actual.
- **CA-POR-07**: Cuando el dueño activo edita una foto, recibe la foto actualizada y el consentimiento y el archivo se conservan. Si envía una edición vacía, un estilo inválido o una descripción de más de 120 caracteres, recibe 422.
- **CA-POR-08**: Cuando el dueño o propietario activo borra un lote válido, recibe 204, se audita cada foto y se retiran los archivos después del commit. Si un UUID válido no existe o queda fuera de alcance, recibe 404 y no se elimina ninguna foto.
- **CA-POR-09**: En «Mis trabajos», tocar una foto abre el visor deslizable con fecha, estilo y descripción. Editar reutiliza la hoja de Agregar sin pedir consentimiento y habilita «Guardar cambios» solo al cambiar los datos. El borrado individual confirmado avanza a la siguiente foto o vuelve a la cuadrícula al borrar la última.
- **CA-POR-10**: «Seleccionar» y la pulsación larga permiten marcar fotos y confirmar el borrado del lote. «Cancelar» y el retroceso de Android salen de la selección. La galería, los contadores y las consultas que muestran el portafolio se actualizan tras la mutación; la hoja muestra los errores. Editar y Eliminar se deshabilitan sin conexión.

## Pruebas

- Permisos (subida solo barbero dueño; propietario 403 al subir; compañero/otra barbería 404; borrado por dueño o propietario; `foto.barberiaId !== :id` → 404).
- Validaciones (consentimiento distinto de `"true"` o ausente → 422; estilo inválido → 422; descripción > 120 → 422; archivo > 5 MB o no imagen → 422; verificación sin EXIF/XMP).
- Concurrencia en límite de 30 (`Promise.all`).
- Visibilidad (barbería no publicada, membresía inactiva → ocultas, reactivación → visibles de nuevo; propietario/dueño ven barbería sin publicar).
- Borrado de archivo (éxito y resiliencia ante fallo del almacén con log seguro).
- Edición y borrado múltiple (permisos, cuerpo estricto, UUID repetidos, auditoría, lote inválido y retirada de archivos tras el commit).
- Eliminar cuenta de barbero (`DELETE /usuarios/yo`) borra filas y archivos en todas sus barberías.
- "Dónde hacértelo" (hasta 3 fotos por barbería) y `GET /barberias/:id/barberos` con y sin `?estilo=`.
- App: pruebas de "Mis trabajos" (subida, consentimiento, contador, borrar, sin conexión), galería de cliente con filtro, paso de barbero con miniaturas y etiqueta de estilo, "Dónde hacértelo", y verificación de que `['barberias', id, 'barberos', { estilo }]` y portafolio no se persisten en caché D-73.
- Panel: pestaña "Trabajos", filtro por estilo, respaldo de consentimiento y borrado con confirmación.

## Fuera de alcance

- Videos, etiquetas múltiples por foto, likes/comentarios en el portafolio o edición de la imagen ya subida (para cambiarla se borra y se sube otra).

## Referencias

DERCAS §8.7, §9.2, §11.3, §11.7; decisiones D-32, D-33, D-48, D-49, D-56, D-73, D-74, D-77, D-105, D-106.
