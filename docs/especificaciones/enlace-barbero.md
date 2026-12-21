# Especificación de Enlace y QR del barbero (D-109)

## Propósito

Permitir que cada barbero comparta un enlace o un QR propio y que el cliente pueda reservar directamente con él.

## Funcionalidades

| Código                | Qué debe hacer                                                                                                                            | Prioridad |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| D-109, D-82           | Abrir el enlace público de un barbero con la marca Barlis y los accesos a la app y a Google Play.                                         | Debe      |
| D-109, ADM-04         | Ofrecer QR, copia del enlace y descarga PNG en Personal para cada barbero activo.                                                         | Debe      |
| D-109, BUS-07, D-74   | Abrir el perfil del barbero en la app y mostrar su foto, nombre, barbería, servicios activos que ofrece y trabajos en el visor existente. | Debe      |
| D-109, RES-01, RES-02 | Iniciar la reserva con el barbero del perfil elegido y ofrecer solo sus servicios activos.                                                | Debe      |
| D-109, D-72, D-114    | Mostrar «Mi *enlace.*» en una pantalla propia del perfil del barbero (accesible desde la cuadrícula de accesos de Perfil solo con `activa.barberoId`), con QR grande, copia, hoja nativa de compartir y guardado en galería. | Debe      |

## Reglas aplicables

- La página pública mantiene la regla de D-82. Con dos UUID válidos muestra solo Barlis, «Abrir en la app» (`barlis://barberias/:barberiaId/barberos/:perfilId`) y Google Play (`VITE_URL_GOOGLE_PLAY`). Con un UUID inválido muestra el aviso de enlace inválido de `/b/`. En ambos casos hay cero llamadas a la API y cero datos de la barbería o del barbero, incluso si el navegador conserva una sesión del panel: las rutas públicas `/b/…`, también la de la barbería de D-82, no recuperan la sesión guardada (ni llaman a `POST /autenticacion/renovar`) y la dejan intacta.
- Si el acceso, el perfil o los términos interrumpen el enlace, la app guarda en memoria únicamente el destino interno exacto con dos UUID válidos. Lo retoma al completar esos pasos, siguiendo D-82.
- Para una barbería no publicada o pausada, usar el detalle y sus reglas de visibilidad y reserva de D-32 y D-83. Para un barbero inexistente, inactivo o de otra barbería, abrir el detalle de la barbería solicitada con «Este barbero ya no atiende aquí». Si el barbero está activo y carece de servicios activos, abrir su perfil con «Por ahora no tiene servicios disponibles para reservar.» y omitir la acción de reservar.
- «Reservar con <nombre>» conserva el `barberoId` en `estado-reserva`. El flujo pasa de Servicio a Fecha y hora y luego a Resumen. Disponibilidad y creación mantienen ese barbero y las validaciones existentes de la API. Si cambia el catálogo durante la reserva, volver a Servicio refresca los servicios y la ficha y conserva el barbero elegido. Los demás orígenes conservan sus pasos vigentes.
- Configurar el mismo origen web público en `VITE_URL_BASE_PUBLICA` y `EXPO_PUBLIC_URL_BASE_PUBLICA`, documentados en `web/.env.example` y `frontend/.env.example`. Con la base ausente o inválida se muestra un aviso y se deshabilitan las acciones del enlace.
- Web y app generan el QR localmente con `qrcode@1.5.4`. La app usa `react-native-svg` para dibujarlo y `npx expo install expo-clipboard` para el portapapeles según el SDK. La hoja nativa comparte el enlace. «Guardar QR» exporta un PNG con el nombre del barbero y Barlis. Pide permiso de solo escritura al tocar, guarda mediante `expo-media-library` y limpia el archivo temporal según D-72.
- Sin conexión, el perfil de cliente sigue las reglas de lectura de D-73 y la reserva requiere conexión. Mostrar un aviso de conexión si faltan datos. El QR y sus acciones se pueden usar localmente cuando la app dispone del perfil propio y de la configuración. El nombre del QR y del mensaje para compartir es el nombre público que ve el cliente, de `GET /barberias/:id/barberos/:perfilId`, en la caché de la sesión (se pierde al cerrar la app; no se persiste y D-73 no cambia). Sin él (sin conexión y sin esa caché, o si la consulta falla) la imagen lleva solo el QR y la marca y el mensaje es «Reserva conmigo en Barlis: <enlace>». Nunca se usa el nombre de la cuenta.

## Modelo

El enlace identifica una `Barberia` y un `PerfilBarbero`. Los servicios elegibles se resuelven con la asignación del barbero y el catálogo activo de la misma barbería.

## API

| Método | Ruta                                           | Rol                          | Éxito                                   |
| ------ | ---------------------------------------------- | ---------------------------- | --------------------------------------- |
| GET    | `/barberias/:id/personal`                      | Propietario de la barbería   | 200, Personal del panel.                |
| GET    | `/barberias/:id/barberos/:perfilId`            | Sesión de la app             | 200, datos públicos del perfil (D-109). |
| GET    | `/barberias/:id/barberos/:perfilId/portafolio` | Sesión de la app, según D-74 | 200, trabajos del perfil.               |
| GET    | `/usuarios/yo`                                 | Barbero con sesión           | 200, usuario y membresías.              |

- El perfil de cliente consulta únicamente el endpoint de perfil y el portafolio. El perfil devuelve `nombreVisible`, `urlFoto`, `barberia` con solo `id` y `nombre`, `servicios` con el `id` y `nombre` públicos de cada servicio activo asignado, y `aceptaReservas`. `servicios` puede estar vacío. `aceptaReservas` no es la columna `PerfilBarbero.atiende` ni la baja del barbero (esa columna solo filtra: un barbero que dejó de atender responde 404): vale `false` solo en la vista previa de una barbería sin publicar (propietario activo o barbero dueño) y `true` en cualquier otro caso que responde 200. Un perfil inexistente, de otra barbería o inactivo (membresía o cuenta inactiva, o dejó de atender) responde 404 y solo entonces la app muestra «Este barbero ya no atiende aquí». Un barbero activo sin servicios responde 200 con `servicios: []` y la app muestra su perfil sin «Reservar». El catálogo BUS-07 conserva su filtro actual.
- El endpoint requiere sesión, el filtro de barbero activo de D-33 y una barbería activa y no pausada. Si está sin publicar, solo pueden consultar el perfil su propietario activo y el barbero dueño con membresía activa, con `aceptaReservas: false` en la respuesta. Un perfil inexistente, inactivo o de otra barbería y una barbería que el usuario no pueda ver devuelven `404 NO_ENCONTRADO`.
- Disponibilidad y creación siguen [Reservas](reservas.md).

## Errores

`NO_ENCONTRADO` y los errores vigentes de sesión, conexión y reserva. Ver [Errores](../errores.md).

## Pantallas

| Pantalla                              | Nodo de Figma                   | Ruta                                           |
| ------------------------------------- | ------------------------------- | ---------------------------------------------- |
| Enlace público de reserva del barbero | —                               | `/b/:barberiaId/barbero/:perfilId`             |
| «Enlace para reservar» en Personal    | 18:1315, referencia del detalle | `/equipo/:membresiaId`                         |
| Perfil del barbero para el cliente    | Sin nodo                        | `(cliente)/barberias/[id]/barberos/[perfilId]` |
| «Mi enlace para reservar» (pantalla)  | 79:1454, referencia de Perfil   | `(barbero)/agenda/perfil/enlace`               |

## Criterios de aceptación

- Con dos UUID válidos, la página pública muestra el enlace profundo correspondiente y Google Play. Con cualquiera de los dos inválido, muestra el aviso de enlace inválido. Montar la aplicación web con un token de renovación del panel ya presente en `localStorage` y verificar cero llamadas a la API en ambas variantes.
- Con un barbero activo, Personal muestra un QR que codifica ambos UUID y permite copiar ese enlace y descargar un PNG. Un invitado o un barbero inactivo carece de la acción.
- Con sesión, al abrir el enlace de Mateo se ve su perfil y se puede abrir un trabajo en el visor. Si se necesita iniciar sesión, completar el perfil o aceptar los términos, se retoma el enlace al finalizar esos pasos.
- Con un perfil inexistente, inactivo o perteneciente a otra barbería, se abre el detalle con «Este barbero ya no atiende aquí». Con una barbería no publicada o pausada, se muestra el estado previsto en D-32 o D-83.
- Con Mateo activo y cero servicios activos en una barbería que sigue publicada y acepta reservas, se muestran su nombre, su foto si la tiene, su barbería y sus trabajos. Se muestra «Por ahora no tiene servicios disponibles para reservar.» y se omite «Reservar con Mateo».
- Con una barbería sin publicar, el endpoint de perfil devuelve 200 al propietario activo y al barbero dueño activo, y 404 al resto. Una barbería pausada responde 404 en el endpoint de perfil. Un UUID válido ajeno, inexistente o de un barbero inactivo devuelve el mismo 404.
- Si la barbería ofrece Corte y Barba, y Mateo solo ofrece Corte, «Reservar con Mateo» muestra únicamente Corte. Al elegirlo se abre Fecha y hora como paso 2 de 3. La disponibilidad y `POST /citas` llevan el perfil de Mateo. La reserva normal sigue pasando por Barbero.
- Al copiar o compartir desde Perfil, el enlace corresponde a la membresía activa. Al conceder permiso, «Guardar QR» produce un PNG escaneable con nombre y marca y retira el temporal. Al denegar permiso, muestra un aviso y no crea una imagen en la galería.
- Sin conexión y sin datos de perfil en caché, abrir el enlace muestra el aviso de conexión. Si el barbero ya tiene sus datos y el origen configurado, puede copiar, compartir y guardar el QR sin una consulta nueva.

## Pruebas

- Automatizar los criterios anteriores, incluida la regresión de la reserva normal. Verificar en Android la lectura del PNG y la apertura de su enlace, la hoja nativa, el permiso y el guardado.
- Validar a 720×1280, densidad 320 y fuente 1,3, en claro y oscuro, que se puede leer el contenido y acceder a todas las acciones mediante desplazamiento cuando haga falta.

## Fuera de alcance

- Para el despliegue con dominio propio quedan el enlace corto con nombre, «reservas desde tu enlace» y Android App Links (D-82) con `/.well-known/assetlinks.json`.

## Referencias

DERCAS §3.2 y §3.3, D-32, D-72, D-73, D-74, D-82, D-83, D-109.
