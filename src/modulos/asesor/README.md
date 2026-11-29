# Módulo asesor

Asesor de estilo por IA (T5.1, D-23). Especificación: `docs/especificaciones/asesor.md`.

## Endpoints

| Método | Ruta                                  | Rol | Éxito | Errores                                                             | Tarea |
| ------ | ------------------------------------- | --- | ----- | ------------------------------------------------------------------- | ----- |
| PUT    | /api/v1/usuarios/yo/consentimiento-ia | Pub | 200   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401 | T5.2  |
| POST   | /api/v1/barberias/:id/asesor-estilo   | Pub | 200   | Ver la sección de abajo                                             | T5.3  |

Las rutas viven en `rutas.ts` de este módulo: `rutasConsentimientoIa` se monta en `/usuarios` junto a las de `autenticacion` y `notificaciones`, y `rutasAsesorEstilo` en `/barberias` junto a las de `barberias` y `reservas` (no se pisan).

### POST /barberias/:id/asesor-estilo (IA-03, IA-04, IA-07, T5.3)

Multipart con un solo archivo en el campo `imagen` y sin otros campos. Cualquier usuario autenticado (D-31).

Orden de las comprobaciones (la imagen se lee al final):

1. `autenticar`: AUTENTICACION_REQUERIDA 401.
2. Barbería activa y publicada, `:id` UUID: NO_ENCONTRADO 404.
3. Consentimiento (RN-28): CONSENTIMIENTO_IA_REQUERIDO 403.
4. Límite diario (RN-29, D-34): consultas guardadas del usuario en el día de America/Guayaquil, sumando todas las barberías. Si llegan a `IA_LIMITE_DIARIO`: LIMITE_IA_ALCANZADO 429 con `detalles.renuevaEn` (la próxima medianoche local, en UTC).
5. Una consulta en curso por usuario (RN-IA-C): DEMASIADAS_SOLICITUDES 429. El candado vive en memoria, así que solo vale con una instancia de la API (como los límites de tasa). Con la consulta ya reservada se cuentan de nuevo las consultas del día: si otra del mismo usuario terminó entre medio y llegó al límite, LIMITE_IA_ALCANZADO 429 con `detalles.renuevaEn`, sin leer la imagen ni llamar al proveedor. `consultasRestantes` sale de este segundo conteo.
6. Archivo (SEG-14, `imagen.ts`): multer con `memoryStorage`, 5 MB, un archivo, ningún campo extra. El tipo sale de los bytes mágicos (JPEG `FF D8 FF`, PNG con su firma de 8 bytes), no de la extensión. Si no: DATOS_INVALIDOS 422.
7. Proveedor (`ProveedorAsesorEstilo`, en `src/compartido/proveedores-ia/`) con el catálogo activo de la barbería. Un error (también síncrono), una salida que no cumple el esquema Zod estricto (`salida.ts`) o una respuesta que tarda más de `IA_TIEMPO_MAXIMO_MS` dan IA_NO_DISPONIBLE 503. Una respuesta tardía se ignora.
8. `imagenUtil` falso: IMAGEN_NO_VALIDA 422.

Luego (RN-30) se descartan los servicios que no están en el catálogo activo de esa barbería y los repetidos, se conserva el orden del proveedor, se recorta a 3 y el `motivo` a 200 caracteres. La consulta se guarda en `ConsultaEstilo` (rasgos y `[{ servicioId, motivo }]`) y descuenta solo si el análisis termina, también sin coincidencias (`sinCoincidencias` true y lista vacía). IMAGEN_NO_VALIDA e IA_NO_DISPONIBLE no descuentan.

Respuesta: `{ datos: { consultaId, rasgos: { formaRostro, tipoCabello, largoCabello, notas }, sinCoincidencias, recomendaciones: [{ servicio: { id, nombre, descripcion, precio, duracionMinutos }, motivo, barberos: [{ id, nombreVisible, urlFoto }] }], consultasRestantes, renuevaEn } }`. `barberos`: membresía ACTIVO, Usuario activo y que ofrece el servicio (D-33).

RN-27: la imagen solo vive en memoria durante la petición. Se envía al proveedor y no se guarda en la base, el disco, `AlmacenArchivos`, los logs ni los errores. Ante un fallo del proveedor, el log solo dice el motivo (`error`, `tiempo` o `salida`), nunca el error original.

### Variables de entorno (asesor)

| Variable              | Por defecto           | Qué es                                                                                                                                                |
| --------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IA_PROVEEDOR`        | `simulado`            | `simulado` (determinista, sin red) o `gemini`. Obligatoria con `NODE_ENV=production` (sin valor por defecto; `simulado` se acepta si viene explícito) |
| `IA_LIMITE_DIARIO`    | `5`                   | Consultas terminadas por usuario y día de America/Guayaquil (RN-29)                                                                                   |
| `IA_TIEMPO_MAXIMO_MS` | `15000`               | Tiempo máximo de respuesta del proveedor (CU-16 A4)                                                                                                   |
| `GEMINI_API_KEY`      | (sin valor)           | Obligatoria con `IA_PROVEEDOR=gemini`. Solo una clave de un plan que no entrena con los datos (D-39)                                                  |
| `GEMINI_MODELO`       | `gemini-flash-latest` | Modelo de Gemini Flash                                                                                                                                |

### PUT /usuarios/yo/consentimiento-ia (IA-01, RN-28)

Cuerpo sin campos extra: `{ "consentimiento": true }`. Cualquier usuario autenticado (D-31).

- `true` guarda `consentimientoIaEn` con la hora de ahora; si ya había fecha, la conserva.
- `false` pone `consentimientoIaEn` en null (también si no lo había dado).
- Respuesta: `200 { "datos": { "consentimientoIaEn": "2026-11-26T15:00:00.000Z" } }` o con `null`. `GET /usuarios/yo` devuelve el mismo valor.
- Auditoría: cada cambio crea un `RegistroAuditoria` sin barbería, con `tipoEntidad` `Usuario`, `actorId` y `entidadId` del usuario, `antes` y `despues` con `consentimientoIaEn`, y `accion` `CONSENTIMIENTO_IA_DADO` o `CONSENTIMIENTO_IA_RETIRADO`. Repetir el mismo valor no cambia nada ni se audita.
- Se hace en una transacción que bloquea la fila del usuario, para que dos peticiones a la vez no auditen dos veces.
