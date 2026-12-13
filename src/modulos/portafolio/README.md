# Módulo: portafolio

Portafolio de trabajos reales por perfil de barbero (`E4D.F`, decisión `D-74`, especificación `docs/especificaciones/portafolio.md`).

## Endpoints

| Método   | Ruta                                                           | Rol                                    | Descripción                                                                                                                                                                                                                       |
| -------- | -------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/api/v1/barberias/:id/barberos/:perfilId/portafolio/analizar` | Barbero dueño o Propietario (`ACTIVO`) | Analiza una foto en memoria (D-77, RN-27) sin guardarla: sugiere `estilo` de `ESTILOS_CORTE` y `descripcion` (≤ 120, texto plano) si la confianza no es baja y el plan permite, y devuelve `rostroFrontal` en todos los planes.   |
| `POST`   | `/api/v1/barberias/:id/barberos/:perfilId/portafolio`          | Barbero dueño (`ACTIVO`)               | Sube una foto (`imagen`, `estilo`, `descripcion?`, `consentimiento="true"`), máx. 30 por perfil con bloqueo `FOR UPDATE`.                                                                                                         |
| `GET`    | `/api/v1/barberias/:id/barberos/:perfilId/portafolio`          | Autenticado                            | Lista paginada por cursor (`?estilo=&cursor=&limite=`), más recientes primero. Público solo si barbería publicada y membresía `ACTIVO`; propietario y dueño ven también en barbería sin publicar, con respaldo de consentimiento. |
| `DELETE` | `/api/v1/barberias/:id/portafolio/:fotoId`                     | Barbero dueño o Propietario (`ACTIVO`) | Elimina la foto verificando `foto.barberiaId === :id`, registra auditoría y borra el archivo en `AlmacenArchivos` tras el commit.                                                                                                 |

## Reglas clave

- **Almacenamiento**: clave pública `barberos/<perfilId>/portafolio-<uuid>.jpg`, JPEG o PNG verificado por bytes mágicos, máx. 5 MB, recomprimido con `sharp` (1024 px lado mayor, JPEG 80, sin EXIF/XMP).
- **Concurrencia**: el tope de 30 fotos (`LIMITE_PORTAFOLIO` 409) se cuenta dentro de la transacción tras `SELECT ... FOR UPDATE` sobre `perfiles_barbero`.
- **Eliminación de cuenta**: `DELETE /usuarios/yo` elimina las filas y los archivos de portafolio del barbero en todas sus barberías; desactivar una membresía solo oculta las fotos y al reactivarla vuelven a mostrarse.
- **Análisis en memoria (D-77, RN-27)**: usa `almacenamientoMemoriaSeguro()`, validación por bytes mágicos, plazo de lectura de 60 s, tope de lecturas simultáneas (`ocuparLecturaMultipart`) y borrado de buffers a ceros en `finally` (`limpiarImagenEnMemoria`). Plazo de IA de 8 s (`IA_SUGERENCIA_TIEMPO_MAXIMO_MS`) y límite mensual por barbería (`IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL`, tabla `UsoIaAsistida` sin datos personales). Si la IA falla o excede el plazo responde `503 IA_NO_DISPONIBLE` sin descontar límite.
