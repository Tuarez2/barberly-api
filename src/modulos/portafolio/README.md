# Módulo: portafolio

Portafolio de trabajos reales por perfil de barbero (`E4D.F`, decisión `D-74`, especificación `docs/especificaciones/portafolio.md`).

## Endpoints

| Método   | Ruta                                                  | Rol                                    | Descripción                                                                                                                                                                                                                       |
| -------- | ----------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/api/v1/barberias/:id/barberos/:perfilId/portafolio` | Barbero dueño (`ACTIVO`)               | Sube una foto (`imagen`, `estilo`, `descripcion?`, `consentimiento="true"`), máx. 30 por perfil con bloqueo `FOR UPDATE`.                                                                                                         |
| `GET`    | `/api/v1/barberias/:id/barberos/:perfilId/portafolio` | Autenticado                            | Lista paginada por cursor (`?estilo=&cursor=&limite=`), más recientes primero. Público solo si barbería publicada y membresía `ACTIVO`; propietario y dueño ven también en barbería sin publicar, con respaldo de consentimiento. |
| `DELETE` | `/api/v1/barberias/:id/portafolio/:fotoId`            | Barbero dueño o Propietario (`ACTIVO`) | Elimina la foto verificando `foto.barberiaId === :id`, registra auditoría y borra el archivo en `AlmacenArchivos` tras el commit.                                                                                                 |

## Reglas clave

- **Almacenamiento**: clave pública `barberos/<perfilId>/portafolio-<uuid>.jpg`, JPEG o PNG verificado por bytes mágicos, máx. 5 MB, recomprimido con `sharp` (1024 px lado mayor, JPEG 80, sin EXIF/XMP).
- **Concurrencia**: el tope de 30 fotos (`LIMITE_PORTAFOLIO` 409) se cuenta dentro de la transacción tras `SELECT ... FOR UPDATE` sobre `perfiles_barbero`.
- **Eliminación de cuenta**: `DELETE /usuarios/yo` elimina las filas y los archivos de portafolio del barbero en todas sus barberías; desactivar una membresía solo oculta las fotos y al reactivarla vuelven a mostrarse.
