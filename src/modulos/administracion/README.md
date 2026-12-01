# Módulo administracion

Configuración de la barbería por el propietario (panel web, D-10). Especificación: `docs/especificaciones/administracion.md`. Esta entrega: T2.2 (ADM-01).

## Endpoints

| Método | Ruta                                           | Rol           | Éxito | Errores                                                                       | Tarea |
| ------ | ---------------------------------------------- | ------------- | ----- | ----------------------------------------------------------------------------- | ----- |
| PATCH  | /api/v1/barberias/:id                          | P             | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, DATOS_INVALIDOS 422, 401              | T2.2  |
| PUT    | /api/v1/barberias/:id/portada                  | P             | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, DATOS_INVALIDOS 422, INTERNO 500, 401 | T2.2  |
| DELETE | /api/v1/barberias/:id/portada                  | P             | 204   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, 401                                   | T2.2  |
| PUT    | /api/v1/barberias/:id/barberos/:barberoId/foto | B (propia), P | 200   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, INTERNO 500, 401                      | T2.2  |
| DELETE | /api/v1/barberias/:id/barberos/:barberoId/foto | B (propia), P | 204   | NO_ENCONTRADO 404, 401                                                        | T2.2  |

`rutasAdministracion` se monta en `/barberias` junto a `rutasBarberias`, `rutasDisponibilidad`, `rutasAsesorEstilo` y `rutasAgenda` (no se pisan). Orden por solicitud: `autenticar` (401) → `contextoBarberia`: membresía ACTIVO en `:id` de una barbería activa (404, D-18, PO-06) → `exigirRol` (403, §2.4) → cuerpo (422) → propiedad del perfil (404, D-41) → negocio y auditoría.

### PATCH /barberias/:id

`esquemaEdicionBarberia` de `src/compartido/contrato.ts`: los campos de POST /barberias (`nombre` 3 a 80, `direccion` 3 a 200, `descripcion` hasta 500 y vacía = null, `telefono` normalizado como el de Usuario, D-14), todos opcionales pero al menos uno; estricto. Cambia solo los enviados. Responde la forma de POST /barberias (con la membresía del propietario) más `urlPortada`. No recalcula `publicada` (D-07, RN-ADM-B). Audita `BARBERIA_EDITADA` con los campos enviados en `antes` y `despues`.

### Portada y foto del barbero (§8.7, skill almacen-archivos)

- Multipart con un solo archivo `imagen` (multer en memoria, 5 MB, JPEG o PNG por contenido; `leerImagen` de `asesor/imagen.ts`). Campo extra, segundo archivo, otro campo o sin archivo: DATOS_INVALIDOS.
- sharp: 1024 px en el lado mayor, JPEG calidad 80, sin metadatos. Claves `barberias/<id>/portada-<uuid>.jpg` y `barberos/<perfilBarberoId>/foto-<uuid>.jpg`; URL pública (`urlPublica`).
- Se sube primero el archivo; luego, en transacción con la fila bloqueada (`FOR UPDATE`), se guarda la clave y se audita. Si la transacción falla, se borra el archivo nuevo; si el almacén falla, la imagen anterior queda y responde 500 INTERNO. La anterior se borra tras el commit; si eso falla, solo queda una advertencia en el log.
- DELETE: clave en nulo y archivo borrado tras el commit; 204 también sin imagen (entonces no audita).
- Foto: P cualquier perfil de su barbería; B solo el suyo (compañero, otra barbería o inexistente: 404, D-41). El perfil se verifica antes de leer el archivo.
- Auditoría: `PORTADA_CAMBIADA`, `PORTADA_ELIMINADA` (entidad Barberia), `FOTO_BARBERO_CAMBIADA`, `FOTO_BARBERO_ELIMINADA` (entidad PerfilBarbero).
- No recalculan `publicada` (RN-ADM-B). RN-27 no aplica: no son fotos del rostro del asesor.

## Decisiones (para el PR)

- El procesado con sharp se repite aquí (igual al de la foto de referencia de `reservas`) para no tocar ese módulo; se puede unificar en `compartido` más adelante.
- DELETE sin imagen no crea registro de auditoría.
