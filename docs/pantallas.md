# Pantallas de Barlis

Mapa entre el prototipo de Figma, las rutas de Expo Router (app), las del panel web (React Router, D-10) y la API. Archivo: https://www.figma.com/design/r8GKmXYO7AVhJBvdBqq992 (fileKey `r8GKmXYO7AVhJBvdBqq992`).
Los nodos son los de la página **App 2.0** (nodo 51:2179), que reemplaza al diseño 1.0. Las pantallas del propietario siguen en 1.0 hasta tener su versión de escritorio.
Para ver una pantalla: herramienta de Figma `get_design_context` o `get_screenshot` con el nodo indicado.
Las variantes ("con errores", "vacío", "(hoja)"...) son estados de la misma ruta, no rutas nuevas.
Las rutas de la app son relativas a la carpeta de Expo Router, las del panel a la raíz del sitio, y los endpoints van bajo `/api/v1` (DERCAS §10.2). Todas las rutas del barbero viven bajo `(barbero)/agenda/...` para garantizar URLs públicas únicas sin choques con `(cliente)`.
Editar perfil, Contraseña, Avisos, Invitaciones, Cambiar rol, Ayuda y Eliminar mi cuenta comparten pantalla entre `(cliente)/perfil` y `(barbero)/agenda/perfil`. D-114 describe las variantes por grupo. El propietario usa el panel web (D-10); en la app solo ve el aviso para ir al panel.

## Acceso

| Pantalla | Nodo | Ruta Expo Router | Endpoints |
| --- | --- | --- | --- |
| Inicio de sesión | 67:172 | `(autenticacion)/iniciar-sesion` | Firebase y `POST /autenticacion/firebase` (D-40) |
| Inicio de sesión credenciales inválidas | 67:201 | `(autenticacion)/iniciar-sesion` | Firebase y `POST /autenticacion/firebase` (D-40) |
| Inicio de sesión demasiados intentos (`auth/too-many-requests` de Firebase o DEMASIADAS_SOLICITUDES del canje) | 67:251 | `(autenticacion)/iniciar-sesion` | Firebase y `POST /autenticacion/firebase` (D-40) |
| Registro | 67:286 | `(autenticacion)/registro` | Firebase y `POST /autenticacion/firebase` con `aceptarTerminos` (D-40, D-53) |
| Registro con errores | 67:324 | `(autenticacion)/registro` | Firebase y `POST /autenticacion/firebase` (D-40, D-53) |
| Bienvenida Premium (portada flexible, "Continuar con Google" y "Explorar sin cuenta", D-115) | 54:18 | `(autenticacion)/bienvenida` | Firebase y `POST /autenticacion/firebase` (D-40) |
| Completa tu perfil | Sin nodo (base 67:286) | `(autenticacion)/completar-perfil` | `POST /usuarios/yo/aceptar-terminos` y `PATCH /usuarios/yo` (D-40, D-53) |
| Aceptar términos vigentes (cuando cambia la versión) | Sin nodo (componentes App 2.0) | `(autenticacion)/aceptar-terminos` | `POST /usuarios/yo/aceptar-terminos` (D-53) |
| Términos de uso y Política de privacidad (dentro de la app) | Sin nodo (componentes App 2.0) | `legal/[documento]` | — (contenido local resumido de `legal-lopdp.md`, D-53) |
| ¿Cómo usarás Barlis? (primera vez tras registrarse) | Sin nodo (componentes App 2.0) | `(autenticacion)/como-usaras` | `GET /invitaciones/mias` (si elige "Soy barbero", D-53) |

## Cliente

| Pantalla | Nodo | Ruta Expo Router | Endpoints |
| --- | --- | --- | --- |
| Explorar (2.0: campana, ticket próxima cita, accesos rápidos, hoja de filtros, tarjeta asesor, carrusel) | 56:20 | `(cliente)/(pestanas)/explorar` | `GET /barberias`, `GET /citas/mias`, `GET /usuarios/yo`, `PUT`/`DELETE /barberias/:id/favorito` (D-54, D-58) |
| Bandeja Premium («Tus *notificaciones.*», ajustes hacia Avisos) | Sin nodo (componentes App 2.0) | `(cliente)/notificaciones` | `GET /notificaciones`, `PATCH /notificaciones/:id/leida`, `PATCH /notificaciones/leidas` (D-54) |
| Reserva 1 Servicio | 69:261 | `(cliente)/barberias/[id]/reserva/servicio` | `GET /barberias/:id/servicios` |
| Reserva 2 Barbero | 69:341 | `(cliente)/barberias/[id]/reserva/barbero` | `GET /barberias/:id/barberos` |
| Reserva 3 Fecha y hora (Premium, D-110: tu reserva, «Lo más pronto», tira con puntos/Lleno/Cerrado, bloques Mañana/Tarde/Noche, lista de espera y modo reprogramar) | 57:109 | `(cliente)/barberias/[id]/reserva/fecha-hora` | `GET /barberias/:id/disponibilidad/dias`, `GET /barberias/:id/disponibilidad`, `POST /barberias/:id/lista-espera`, `GET /lista-espera/mias` |
| Reserva 4 Resumen (Premium, D-110: ticket con muescas, «Cambiar» hora/servicio/barbero, avisos sin tarjeta y «Para tu barbero») | 70:410 | `(cliente)/barberias/[id]/reserva/resumen` | `POST /citas`, `PUT /citas/:id/foto-referencia` |
| Reserva exitosa (ticket con calendario) | 70:556 | `(cliente)/barberias/[id]/reserva/exito` | Resultado de `POST /citas` o `GET /citas/:id` |
| Detalle de barbería (2.0: corazón favorita, estrellas, pestaña Reseñas, "Cómo llegar", barra "Desde $X") | 56:132 | `(cliente)/barberias/[id]` | `GET /barberias/:id`, `/servicios`, `/barberos`, `/resenas`, `PUT`/`DELETE /barberias/:id/favorito` (D-57, D-58) |
| Perfil del barbero desde su enlace (D-109) | Sin nodo (componentes App 2.0) | `(cliente)/barberias/[id]/barberos/[perfilId]` | `GET /barberias/:id/barberos/:perfilId` y `GET /barberias/:id/barberos/:perfilId/portafolio`. Ver [Enlace y QR del barbero](especificaciones/enlace-barbero.md). |
| Mis citas Próximas | 71:509 | `(cliente)/(pestanas)/citas` | `GET /citas/mias` (D-59) |
| Mis citas Historial (con "Reservar otra vez" y "Califica tu visita") | 71:567 | `(cliente)/(pestanas)/citas` | `GET /citas/mias` (D-57, D-59) |
| Asesor de la app (pestaña Asesor del menú flotante: consentimiento, cámara, análisis y estados) | 73:665, 58:135, 73:791, 73:716, 74:726, 74:705, 74:753 | `(cliente)/(pestanas)/asesor` | `PUT /usuarios/yo/consentimiento-ia`, `POST /asesor-estilo` (D-48, D-49) |
| Recomendaciones del asesor de la app (3 estilos, Pruébatelo y «Dónde hacértelo») | 59:139 (adaptada a estilos) | `(cliente)/asesor/recomendaciones` | Resultado de `POST /asesor-estilo`, `POST /asesor-estilo/pruebatelo` (D-48, D-50) |
| Dónde hacértelo (barberías por estilo → reserva paso 2) | Sin nodo (componentes App 2.0) | `(cliente)/asesor/donde-hacertelo` | `GET /asesor-estilo/barberias?estilo=` (D-48, D-49) |
| Descubre tu estilo (desde detalle de barbería) | 73:665 | `(cliente)/barberias/[id]/asesor` | `PUT /usuarios/yo/consentimiento-ia`, `POST /barberias/:id/asesor-estilo` |
| Recomendaciones (desde detalle de barbería) | 59:139 | `(cliente)/barberias/[id]/asesor/recomendaciones` | Resultado de `POST /barberias/:id/asesor-estilo`, `POST /barberias/:id/asesor-estilo/pruebatelo` |
| Detalle de cita (2.0: Cómo llegar, Agregar al calendario, Reservar de nuevo, Califica tu visita) | 72:590 | `(cliente)/citas/[id]` | `GET /citas/:id`, `PUT` y `DELETE /citas/:id/foto-referencia` (D-59) |
| Calificar / editar reseña de visita | Sin nodo (componentes App 2.0) | `(cliente)/citas/[id]/resenar` | `POST /citas/:id/resena`, `PATCH` y `DELETE /resenas/:id` (D-57) |
| Cancelar cita (hoja) | 72:641 | `(cliente)/citas/[id]` | `PATCH /citas/:id/cancelar` |
| Detalle de cita fuera de plazo | 72:696 | `(cliente)/citas/[id]` | `GET /citas/:id` |
| Detalle de cita cancelada | 72:751 | `(cliente)/citas/[id]` | `GET /citas/:id` |
| Perfil Premium (cliente: cabecera abierta, campana, cambio de rol cuando corresponde y accesos a Favoritas y Lista de espera) | 75:745 | `(cliente)/(pestanas)/perfil` | `GET /usuarios/yo`, `POST /autenticacion/cerrar-sesion` (D-55, D-56, E4B.N) |
| Editar perfil («Edita tu *perfil.*», avatar privado y correo bloqueado) | 75:831 | `(cliente)/perfil/editar` | `PATCH /usuarios/yo`, `PUT` y `DELETE /usuarios/yo/foto` (D-56) |
| Contraseña («Cambia tu *contraseña.*», solo proveedor correo) | Sin nodo (componentes App 2.0) | `(cliente)/perfil/cambiar-clave` | Firebase `reauthenticateWithCredential` + `updatePassword` / `sendPasswordResetEmail` (D-56) |
| Avisos («Elige tus *avisos.*», NOT-07) | Sin nodo (componentes App 2.0) | `(cliente)/perfil/notificaciones` | `GET` y `PATCH /usuarios/yo/preferencias-notificaciones` (D-55) |
| Lista de espera («Tu lista de *espera.*», NOT-04) | Sin nodo (componentes App 2.0) | `(cliente)/perfil/lista-espera` | `GET /lista-espera/mias`, `DELETE /lista-espera/:id` (D-52) |
| Favoritas («Tus *favoritas.*», BUS-09) | Sin nodo (componentes App 2.0) | `(cliente)/perfil/favoritas` | `GET /barberias?favoritas=true`, `DELETE /barberias/:id/favorito` (D-58) |
| Ver todas (listado desde Explorar con portada rectangular) | Sin nodo propio | `(cliente)/barberias` | `GET /barberias`, `PUT` y `DELETE /barberias/:id/favorito` |
| Ayuda («¿En qué te *ayudamos?*», preguntas por modo y contacto opcional) | Sin nodo (componentes App 2.0) | `(cliente)/perfil/ayuda` | — (enlaces a correo/WhatsApp, D-56) |
| Eliminar mi cuenta | Sin nodo (componentes App 2.0) | `(cliente)/perfil/eliminar-cuenta` | Reautenticación Firebase y `DELETE /usuarios/yo` (D-56) |
| Pago del anticipo | 70:488 | `(cliente)/citas/[id]/anticipo` | `POST /citas/:id/anticipo` |
| Anticipo vencido | 72:804 | `(cliente)/citas/[id]/anticipo` | `GET /citas/:id` |
| Explorar sin resultados | 76:949 | `(cliente)/(pestanas)/explorar` | `GET /barberias` |
| Mis citas vacío | 71:657 | `(cliente)/(pestanas)/citas` | `GET /citas/mias` |
| Reserva 3 horario ocupado | 69:432 | `(cliente)/barberias/[id]/reserva/fecha-hora` | `GET /barberias/:id/disponibilidad/dias`, `GET /barberias/:id/disponibilidad` |
| Asesor cámara | 58:135 | `(cliente)/(pestanas)/asesor` y `(cliente)/barberias/[id]/asesor` | — (captura en memoria, RN-27) |
| Asesor analizando | 73:791 | `(cliente)/(pestanas)/asesor` y `(cliente)/barberias/[id]/asesor` | `POST /asesor-estilo` / `POST /barberias/:id/asesor-estilo` |
| Asesor foto no válida | 73:716 | `(cliente)/(pestanas)/asesor` y `(cliente)/barberias/[id]/asesor` | `POST /asesor-estilo` / `POST /barberias/:id/asesor-estilo` |
| Asesor límite alcanzado | 74:726 | `(cliente)/(pestanas)/asesor` y `(cliente)/barberias/[id]/asesor` | `POST /asesor-estilo` / `POST /barberias/:id/asesor-estilo` |
| Asesor sin coincidencias | 74:705 | `(cliente)/(pestanas)/asesor` y `(cliente)/barberias/[id]/asesor` | `POST /asesor-estilo` / `POST /barberias/:id/asesor-estilo` |
| Asesor no disponible | 74:753 | `(cliente)/(pestanas)/asesor` y `(cliente)/barberias/[id]/asesor` | `POST /asesor-estilo` / `POST /barberias/:id/asesor-estilo` |
| Historial de recomendaciones | 74:774 | `(cliente)/perfil/recomendaciones` | `GET /consultas-estilo/mias` |
| Retirar consentimiento (hoja) | 75:894 | `(cliente)/(pestanas)/perfil` | `PUT /usuarios/yo/consentimiento-ia` |
| Invitaciones | 76:879 | `(cliente)/perfil/invitaciones` | `GET /invitaciones/mias`, `PATCH /invitaciones/:id` |
| Cambiar rol («¿Cómo entras *ahora?*») | 76:905 | `(cliente)/perfil/cambiar-rol` | `GET /usuarios/yo` |

## Barbero

| Pantalla | Nodo | Ruta Expo Router | Endpoints |
| --- | --- | --- | --- |
| Hoy (cita destacada, cifras, progreso y acciones en la agenda en lista, D-108) | 60:151 | `(barbero)/agenda/(pestanas)/hoy` | `GET /barberias/:id/agenda`, `GET /citas/:id`, `PATCH /citas/:id/estado`, `GET /usuarios/yo` (D-54) |
| Bandeja Premium (barbero, «Tus *notificaciones.*») | Sin nodo (componentes App 2.0) | `(barbero)/agenda/notificaciones` | `GET /notificaciones`, `PATCH /notificaciones/:id/leida`, `PATCH /notificaciones/leidas` (D-54) |
| Hoy sin citas | 77:1047 | `(barbero)/agenda/hoy` | `GET /barberias/:id/agenda` |
| Semana (Premium, D-113: navegación entre semanas ±12, resumen compartido con anillo y `FranjaDia` por día) | 77:1120 | `(barbero)/agenda/(pestanas)/semana` | `GET /barberias/:id/agenda` |
| Detalle de cita iniciada | 77:1228 | `(barbero)/agenda/citas/[id]` | `GET /citas/:id`, `GET /citas/:id/ficha-estilo`, `PATCH /citas/:id/estado` |
| Detalle de cita futura | 77:1283 | `(barbero)/agenda/citas/[id]` | `GET /citas/:id`, `GET /citas/:id/ficha-estilo` |
| Registrar pago | 78:1113 | `(barbero)/agenda/citas/[id]/pago` | `GET /citas/:id` (`montoSugerido`, D-46), `PATCH /citas/:id/estado` |
| Registrar pago con ajuste | 78:1152 | `(barbero)/agenda/citas/[id]/pago` | `GET /citas/:id` (`montoSugerido`, D-46), `PATCH /citas/:id/estado` |
| Cancelar cita (hoja) | 77:1330 | `(barbero)/agenda/citas/[id]` | `PATCH /citas/:id/cancelar` |
| Registrar cita, paso 1: Servicio (D-107) | Sin nodo (componentes App 2.0) | `(barbero)/agenda/citas/nueva/servicio` | `GET /barberias/:id/barberos`, `GET /barberias/:id/servicios` |
| Registrar cita, paso 2: Fecha y hora (D-107) | Sin nodo (componentes App 2.0) | `(barbero)/agenda/citas/nueva/fecha-hora` | `GET /barberias/:id/disponibilidad/dias`, `GET /barberias/:id/disponibilidad` |
| Registrar cita, paso 3: Cliente (D-66, D-67, D-107) | Sin nodo (componentes App 2.0) | `(barbero)/agenda/citas/nueva/cliente` | `GET /barberias/:id/clientes?telefono=` |
| Registrar cita, paso 4: Resumen (D-107) | Sin nodo (componentes App 2.0) | `(barbero)/agenda/citas/nueva/resumen` | `POST /barberias/:id/citas` |
| Registrar cita aquí / Bloquear horario (hoja de un tramo libre, D-107) | Sin nodo (componentes App 2.0) | `(barbero)/agenda/(pestanas)/hoy` | — |
| Bloquear horario — por horas (Premium, D-113: `ParHoras`, `HojaSelectorHora`, `FranjaDia`, vecinos y `ListaBloqueos`) | 78:1200 | `(barbero)/agenda/bloquear` | `GET /barberias/:id/agenda`, `GET /barberias/:id/bloqueos`, `POST /barberias/:id/bloqueos`, `DELETE /barberias/:id/bloqueos/:bloqueoId` |
| Bloquear horario con conflicto — un día o varios días agrupados por día (Premium, D-113) | 78:1277 | `(barbero)/agenda/bloquear` | `POST /barberias/:id/bloqueos`, `PATCH /citas/:id/cancelar` |
| Mi disponibilidad (Premium, D-113: abierta desde Perfil del barbero; total semanal, tarjeta de 7 días con `FranjaDia` de 8 px, citas afectadas RN-24 y `ListaBloqueos`) | 79:1206 | `(barbero)/agenda/disponibilidad` | `GET /barberias/:id/bloqueos`, `DELETE /barberias/:id/bloqueos/:bloqueoId`, `GET /barberias/:id/horarios?barberoId=` (D-44) |
| Perfil Premium (barbero: campana, cambio de rol y cuadrícula de accesos) | 79:1454 | `(barbero)/agenda/(pestanas)/perfil` | `GET /usuarios/yo`, `POST /autenticacion/cerrar-sesion`, `PUT` y `DELETE /usuarios/yo/foto` (D-55, D-56, E4B.N) |
| Mi enlace (D-109) | 79:1454 (referencia de Perfil) | `(barbero)/agenda/perfil/enlace` (acceso de Perfil con perfil de barbero en la membresía activa) | QR local a partir de la membresía activa de `GET /usuarios/yo`; el nombre público sale de `GET /barberias/:id/barberos/:perfilId` en caché. |
| Mis trabajos (portafolio) | Perfil → Mis trabajos | `(barbero)/agenda/perfil/trabajos` | `GET` y `POST /barberias/:id/barberos/:perfilId/portafolio`, `PATCH` y `DELETE /barberias/:id/portafolio/:fotoId`, `POST /barberias/:id/portafolio/eliminar` (D-74) |
| Mis redes («Mis *redes.*») | Sin nodo propio | `(barbero)/agenda/perfil/redes` | `GET` y `PUT /barberias/:id/mis-redes` |
| Contraseña (barbero, solo proveedor correo) | Sin nodo (componentes App 2.0) | `(barbero)/agenda/perfil/cambiar-clave` | Firebase `reauthenticateWithCredential` + `updatePassword` / `sendPasswordResetEmail` (D-56) |
| Avisos (barbero, NOT-07) | Sin nodo (componentes App 2.0) | `(barbero)/agenda/perfil/notificaciones` | `GET` y `PATCH /usuarios/yo/preferencias-notificaciones` (D-55) |
| Ayuda (barbero) | Sin nodo (componentes App 2.0) | `(barbero)/agenda/perfil/ayuda` | — (preguntas frecuentes y enlaces de soporte opcionales, D-56) |
| Eliminar mi cuenta (barbero) | Sin nodo (componentes App 2.0) | `(barbero)/agenda/perfil/eliminar-cuenta` | Reautenticación Firebase y `DELETE /usuarios/yo` (D-56) |
| Citas sin cerrar | 79:1421 | `(barbero)/agenda/citas-sin-cerrar` | `GET /barberias/:id/agenda`, `PATCH /citas/:id/estado` |
| Cancelar citas en conflicto (hoja) | 78:1316 | `(barbero)/agenda/bloquear` | `PATCH /citas/:id/cancelar` |
| Bloquear día completo / «Lo que queda de hoy» y Bloquear varios días (Premium, D-113: `CalendarioRango` hasta 31 días) | 78:1246 | `(barbero)/agenda/bloquear` | `GET /barberias/:id/agenda`, `POST /barberias/:id/bloqueos` |
| Mi disponibilidad con permiso (Premium, D-113: filas tocables hacia Editar mi día) | 79:1274 | `(barbero)/agenda/disponibilidad` | `GET /barberias/:id/bloqueos`, `DELETE /barberias/:id/bloqueos/:bloqueoId`, `GET /barberias/:id/horarios?barberoId=` (D-44) |
| Editar mi día (Premium, D-113: `FranjaDia` en vivo, `ParHoras` + `HojaSelectorHora` filtrada, confirmación `HojaConfirmar` ante otros días fuera de horario) | 79:1363 | `(barbero)/agenda/disponibilidad/[dia]` | `GET` y `PUT /barberias/:id/horarios` con `barberoId` (D-44) |

## Propietario (panel web, D-10)

Rutas de React Router del panel. Los nodos son el diseño móvil: sirven de referencia de contenido hasta tener el de escritorio (ver Huecos).

| Pantalla | Nodo | Ruta del panel | Endpoints |
| --- | --- | --- | --- |
| Inicio de sesión | 67:172 | `/iniciar-sesion` | Firebase y `POST /autenticacion/firebase` (D-40) |
| Registro | 67:286 | `/registro` | Firebase y `POST /autenticacion/firebase` con `aceptarTerminos` (D-40, D-53) |
| Términos de uso (pública) | — | `/terminos` | — (texto legal LOPDP, D-53) |
| Política de privacidad (pública) | — | `/privacidad` | — (texto legal LOPDP, D-53) |
| Eliminar cuenta (pública, Google Play) | — | `/eliminar-cuenta` | — (instrucciones de eliminación, D-56) |
| Acciones de cuenta Firebase (pública, verificación y restablecimiento) | — | `/accion-cuenta` | Firebase `applyActionCode`, `verifyPasswordResetCode` y `confirmPasswordReset` con la configuración fija del panel (D-81) |
| Sin acceso (usuario sin membresía de propietario) | — | `/sin-acceso` | `GET /usuarios/yo` |
| Registrar barbería | 22:1922 | `/registrar-barberia` | `POST /barberias` (D-13) |
| Elegir barbería | 76:905 | `/elegir-barberia` | `GET /usuarios/yo` |
| Editar perfil | 75:831 | `/perfil/editar` | `PATCH /usuarios/yo` |
| Resumen | 17:990 | `/resumen` (inicio; `/` redirige) | `GET /barberias/:id/resumen`, `GET /barberias/:id/configuracion`, `GET /barberias/:id/agenda` (panel-2.md) |
| Configura tu barbería (pasos y causa de no publicada) | 23:2147 | `/configurar` | `GET /barberias/:id/configuracion` (ADM-13, panel-2.md) |
| Agenda | 17:1068 | `/agenda` | `GET /barberias/:id/agenda`, `GET /barberias/:id/citas` |
| Detalle de cita (panel lateral) | 17:1190 | `/agenda/citas/:id` | `GET /citas/:id`, `GET /citas/:id/ficha-estilo`, `PATCH /citas/:id/estado` |
| Cancelar cita (diálogo) | 25:2060 | `/agenda/citas/:id` | `PATCH /citas/:id/cancelar` |
| Reasignar cita | 23:1951 | `/agenda/citas/:id/reasignar` | `GET /barberias/:id/barberos`, `GET /barberias/:id/disponibilidad`, `PATCH /citas/:id/reasignar` |
| Registrar cita | 23:1981 | `/agenda/citas/nueva` | `POST /barberias/:id/citas`, `GET /barberias/:id/clientes`, `GET /barberias/:id/disponibilidad` (D-66, D-67) |
| Barbería (datos, portada y pin de ubicación OSM/Leaflet) | 17:1333 | `/barberia` | `PATCH /barberias/:id`, `PUT` y `DELETE /barberias/:id/portada` (D-58) |
| Reseñas de la barbería (solo lectura y reportar) | — | `/resenas` | `GET /barberias/:id/resenas`, `POST /barberias/:id/resenas/:resenaId/reportar` (D-57) |
| Servicios | 17:1367 | `/servicios` | `GET /barberias/:id/servicios?incluirInactivos=true` |
| Agregar servicio | 23:2107 | `/servicios/nuevo` | `POST /barberias/:id/servicios` |
| Editar servicio | 18:1233 | `/servicios/:servicioId` | `PATCH /barberias/:id/servicios/:servicioId` (con `sinAnticipo`, D-62) |
| Equipo | 18:1273 | `/equipo` | `GET /barberias/:id/personal` |
| Detalle de barbero | 18:1315 | `/equipo/:membresiaId` | `PATCH /barberias/:id/personal/:membresiaId`, `PUT` y `DELETE /barberias/:id/barberos/:barberoId/foto` |
| Enlace para reservar del barbero activo (D-109) | 18:1315 (referencia del detalle) | `/equipo/:membresiaId` | QR local a partir del perfil de `GET /barberias/:id/personal`. |
| Citas futuras de barbero | 23:2168 | `/equipo/:membresiaId/citas` | `GET /barberias/:id/citas`, `PATCH /citas/:id/reasignar` |
| Invitar barbero | 18:1347 | `/equipo/invitar` | `POST /barberias/:id/personal/invitaciones` |
| Horarios (grilla semanal; pestañas Barbería y cada barbero, Hueco 9) | 18:1365, 23:2025 | `/horarios` (`?barbero=<id>`) | `GET` y `PUT /barberias/:id/horarios` con `barberoId` opcional (D-44) |
| Horario con citas afectadas (diálogo) | 18:1424 | `/horarios` | `PUT /barberias/:id/horarios` |
| Feriados y cierres (con Por aprobar, D-80) | 23:2063 | `/horarios/cierres` | `GET /barberias/:id/bloqueos` (`?estado=PENDIENTE` para Por aprobar, el contador del menú y la tarjeta del Resumen), `DELETE /barberias/:id/bloqueos/:bloqueoId`, `POST /barberias/:id/bloqueos/:bloqueoId/aprobar` y `/rechazar` |
| Agregar cierre (o bloqueo de un barbero, Hueco 7) | 23:2085 | `/horarios/cierres/nuevo` (`?barbero=<id>`) | `POST /barberias/:id/bloqueos` |
| Editar cierre (D-80) | 23:2085 | `/horarios/cierres/:bloqueoId/editar` (el bloqueo llega desde la lista) | `PATCH /barberias/:id/bloqueos/:bloqueoId` |
| Reglas de reserva y Anticipo (una pantalla) | 18:1450, 19:1459 | `/reglas` | `GET /barberias/:id`, `PATCH /barberias/:id/reglas` (D-61 a D-65) |
| Pagos | 19:1366 | `/pagos` | `GET /barberias/:id/pagos?desde&hasta&barberoId&metodo` |
| Corregir pago | 19:1426 | `/pagos/:id` | `PATCH /pagos/:id` (D-47); los datos salen de la lista |
| Estadísticas | 19:1581 | `/estadisticas` | `GET /barberias/:id/estadisticas`, `GET /barberias/:id/estadisticas/demanda`, `GET /barberias/:id/estadisticas/exportar`, `GET /barberias/:id/estadisticas/resumen-semanal` (D-85) |
| Perfil | 19:1482 | `/perfil` | `GET /usuarios/yo`, `POST /autenticacion/cerrar-sesion` |
| Ficha del cliente (D-82) | — | `/clientes/:clave` | `GET /barberias/:id/clientes/:clave` |
| Enlace público del QR (D-82) | — | `/b/:barberiaId` | — (pública sin sesión ni API; abre `barlis://barberias/:id` o Google Play) |
| Enlace público del QR del barbero (D-109) | — | `/b/:barberiaId/barbero/:perfilId` | — (cero llamadas a la API y cero datos. Abre `barlis://barberias/:barberiaId/barberos/:perfilId` o Google Play). |
| Tablero para TV (D-82) | — | `/tablero` | `GET /barberias/:id/agenda` (pantalla completa siempre oscura, sin menú lateral) |
| Notificaciones del panel (O3, D-84) | — | `/notificaciones` | `GET /barberias/:id/notificaciones`, `PATCH /barberias/:id/notificaciones/:notificacionId/leida`, `PATCH /barberias/:id/notificaciones/leidas` |

Panel 2.0 (`docs/especificaciones/panel-2.md`): menú lateral con íconos en dos grupos (Negocio: Resumen, Agenda, Pagos, Estadísticas, Reseñas; Configuración: Barbería, Servicios, Horarios y cierres, Equipo, Reglas y anticipo). Las rutas viejas `/gestion/*` redirigen a las nuevas; `/gestion/personal/:membresiaId/horarios/:dia` y `/gestion/horarios/:dia` pasan a `/horarios?barbero=<id>`.

### Barlis Premium · Fase 1 A

- **Panel.** Barbería muestra el título arriba y, desde `lg`, el formulario a dos tercios con vista previa fija a un tercio. El acceso identifica el panel en Iniciar sesión y Registro. Recuperar clave y Acción de cuenta comparten la marca Barlis. El menú lateral recuerda el tema y los grupos plegados, con Perfil y Cerrar sesión al pie.
- **Notificaciones.** En las tres bandejas, el punto rojo y el título en negrita indican que un aviso está sin leer. El cuerpo de los nuevos avisos aporta los datos de la cita.
- **Cliente.** El acceso a Descubre tu estilo está encima de las pestañas. La acción para adjuntar una foto aparece en Revisa tu cita y, cuando falta la foto, en el detalle de cita. Dónde hacértelo muestra las fotos disponibles. El anticipo pendiente resume el importe, el saldo y el plazo de devolución, con las condiciones desplegables y un estado visible mientras abre el pago.
- **Barbero.** Hoy protege la zona segura superior y ofrece una acción compacta por hueco libre. Semana evolucionó al diseño Premium con navegación entre semanas, resumen con anillo y `FranjaDia` (D-113).

### Barlis Premium · Fase 1 B

- **Cita lista.** La confirmación muestra un ticket con hora, fecha, barbería, servicio y barbero. Desde el ticket se puede añadir el evento al calendario y compartir los datos públicos de la visita como texto.
- **Detalle de barbería.** La pantalla entra y sale con un fundido y un desplazamiento horizontal leve de 240 ms. Con movimiento reducido se abre y cierra sin animación. Al volver se conserva la posición de Explorar.
- **Servicios y barberos.** En la pestaña Servicios y en el paso 1, la tarjeta usa la foto pública más reciente que coincide con una etiqueta del servicio (D-99). Cuando falta una coincidencia, conserva nombre, precio y duración en una tarjeta tipográfica. En el paso 2 se muestra el retrato del barbero o su primer trabajo visible, la calificación y hasta tres miniaturas. «Cualquiera disponible» tiene su propia tarjeta.
- **Hoy.** La tarjeta Ahora o Siguiente muestra el servicio, la cuenta regresiva, la foto de referencia si está disponible y las acciones permitidas. El resumen reúne el progreso, lo ganado y las citas por atender. «Agenda» abre Registrar cita, Pausa rápida y Bloquear horario. En las citas confirmadas que ya iniciaron, deslizar a la derecha abre el registro de pago y deslizar a la izquierda pide confirmar la ausencia. Las acciones también están disponibles con el lector de pantalla.
- **Movimiento.** El ticket, la portada, las cifras y el tacto de los componentes siguen la [identidad visual, sección 6.1](identidad-visual.md#61-movimiento-d-26). Con reducir movimiento se muestran directamente los estados finales y se mantiene la respuesta háptica.

### Página comercial (E6.E)

`/para-barberias` es pública. Presenta la app de clientes y barberos y el panel de propietarios. Se puede confirmar una reserva de ejemplo y ver el mismo servicio y horario en la agenda simulada. Todo el ejercicio es local a la página y usa datos ficticios.

Las pestañas por rol muestran capturas sin datos personales. La comparación usa los planes Básico y Pro vigentes. «Empezar prueba Pro» abre el registro existente en `/registro`. La página vincula también el acceso al panel, términos y privacidad.

### Accesos del panel (T9.16)

En Resumen, el encabezado reúne la campana de notificaciones y el selector de apariencia. El menú lateral ofrece más separación entre enlaces, mantiene plegables Negocio y Configuración y deja Perfil y Cerrar sesión al pie.

### Redes profesionales (T10.55)

- **Barbero.** Perfil → Mis redes guarda los enlaces de la barbería activa. Los clientes los abren desde su portafolio.
- **Panel.** Barbería → Redes sociales actualiza los enlaces del local. Perfil → Redes del propietario permite publicar las cuentas profesionales en la ficha del local.
- **Página comercial.** El pie muestra únicamente las redes oficiales configuradas por el equipo de Barlis.

## Estados

| Pantalla | Nodo | Ruta Expo Router | Endpoints |
| --- | --- | --- | --- |
| Carga | 80:1309 | Sin ruta: estado de cualquier pantalla | — |
| Error de red | 80:1331 | Sin ruta: estado de cualquier pantalla | — |
| Sin conexión | 80:1344 | Sin ruta: estado de cualquier pantalla | — |

## Huecos

Pantallas con diseño que §10.2 todavía no cubre. No se inventan rutas: se deciden antes de construirlas.

1. Horario base del barbero: resuelto por D-44 (`PUT /barberias/:id/horarios` con `barberoId`).
2. Leer horarios: resuelto por D-44 (`GET /barberias/:id/horarios`).
3. Servicios inactivos: resuelto en docs/especificaciones/administracion.md (`incluirInactivos=true`, solo propietario).
4. Registrar cita del barbero: §10.5 la incluye, pero Figma solo tiene el nodo de Propietario (23:1981). La app lo resuelve en cuatro pasos (D-107) con componentes App 2.0: `/agenda/citas/nueva` abre Servicio (admite `fecha` y `hora` opcionales) y sigue por `servicio`, `fecha-hora`, `cliente` y `resumen`; termina con `POST /barberias/:id/citas`.
5. Recuperar la contraseña con sendPasswordResetEmail, Verifica tu correo y Completa tu perfil (D-40): no hay nodo en Figma; se arman con CampoTexto, Boton y los componentes App 2.0 existentes.
6. Panel web (D-10): Figma solo tiene el diseño móvil del propietario. Falta el diseño de escritorio (menú lateral, tablas y gráficos) con los mismos tokens de `docs/identidad-visual.md`, y la pantalla Sin acceso. La estructura de escritorio (menú, anchos, controles y estados) se define en `docs/especificaciones/panel-2.md` sin nodo nuevo.
7. Panel: no hay diseño para bloquear el horario o un día de un barbero, ni para Citas sin cerrar; se arman con los componentes de Feriados y cierres y de Agenda (docs/especificaciones/agenda.md).
8. Panel: no hay Registrar pago; el propietario completa desde Detalle de cita (17:1190) reutilizando el diseño móvil 78:1113 (docs/especificaciones/pagos.md).
9. Panel: no hay diseño en Figma para editar el horario propio de un barbero (D-31: un barbero sin horario propio no trabaja, y un barbero recién aceptado nace sin horario). Se resuelve en `/gestion/personal/:membresiaId` y `/gestion/personal/:membresiaId/horarios/:dia` reutilizando el formulario de Editar día (23:2025) con `PUT /barberias/:id/horarios` y `barberoId` (D-44).
10. Pantallas nuevas de E4B.C a E4B.H sin nodo propio en Figma (¿Cómo usarás Barlis?, Aceptar términos, Bandeja de notificaciones, Preferencias NOT-07, Favoritas, Ayuda, Eliminar mi cuenta, Calificar visita, hoja de filtros de Explorar y páginas públicas `/terminos`, `/privacidad`, `/eliminar-cuenta` y `/gestion/resenas` del panel): se construyen con los tokens de `docs/identidad-visual.md`, los componentes App 2.0 / shadcn existentes y los tres estados globales (`80:1309`, `80:1331`, `80:1344`).

## Referencias visuales verificadas (App 2.0)

Notas tomadas directamente de los nodos de Figma consultados en E4B.B (lienzo `360×800`) junto con las mejoras acordadas en D-53 a D-59, para evitar nuevas consultas a Figma:

- **Explorar Premium (`56:20`, T10.56):** saludo «Hola, <nombre>» y título Fraunces con «haces» en rojo y cursiva. La campana circular indica avisos sin leer y el buscador redondeado integra el botón de filtros. El boleto de próxima cita toma la altura de su contenido y separa fecha, hora y servicio de la cuenta regresiva con una línea discontinua. Para anchos reducidos o texto ampliado, el boleto se apila. Debajo se muestran los filtros horizontales, el acceso al asesor IA con borde dorado y la sección «Barberías» con el enlace «Ver todas». El carrusel muestra la portada real, disponibilidad, favoritos y valoración. El menú flotante sigue el tema, marca la pestaña activa en rojo y respeta la zona segura inferior (D-100). La pantalla admite tema claro y oscuro, con un degradado radial sutil en oscuro. Diseño aprobado tras la validación en un Android físico.
- **Explorar sin resultados (`76:949`):** mantiene saludo, campana, buscador activo con borde tinta y fila de chips; debajo del buscador (fuera del carrusel, ancho completo), círculo claro con lupa, título `"No encontramos esa barbería"`, subtítulo `"Revisa el nombre o quita un filtro."` y enlace rojo `"Quitar filtros"`. En Barlis (T8.3) el círculo se mantiene compacto (`56×56`, icono `24 px`).
- **Detalle de barbería Premium (`56:132`, T10.57):** portada adaptable con foto real, degradado oscuro y nombre en Fraunces. Los botones circulares de volver y favorita respetan la zona segura superior. Al desplazar aparece una cabecera compacta fija con el control de `Servicios`, `Barberos`, `Horario` y `Reseñas`. El detalle muestra el estado de apertura, acceso a reseñas, dirección, `Cómo llegar` y, con teléfono válido, `WhatsApp` con icono monocromático. La tarjeta `Descubre tu estilo` comparte el diseño de Explorar y abre el asesor con esa barbería. Cada servicio lleva al paso de selección de barbero y la barra fija conserva `Desde $X` y `Reservar`. Explorar, Mis citas, Asesor y Perfil comparten el menú flotante con las pestañas del barbero (D-100). El menú sigue el tema, salvo mientras la cámara del Asesor está visible (D-100). Diseño aprobado en Android físico.
  - **Horario (T10.86):** de lunes a domingo, una fila por grupo de días consecutivos con apertura, cierre y pausa iguales. Los días sin horario se muestran como «Cerrado». Si una pausa coincide en más de la mitad de los días abiertos, se muestra una vez sobre la lista como «Pausa habitual». Los días abiertos sin pausa cuentan para esa mayoría. Con pausa habitual, las excepciones muestran «pausa HH:mm a HH:mm» o «sin pausa» debajo de su fila. Sin pausa habitual, cada grupo muestra su pausa cuando la tiene. Las filas alinean el día a la izquierda y el horario a la derecha con cifras tabulares. Con letra ampliada, el horario puede bajar debajo del día. El bloque «Hoy» muestra el estado en la zona horaria de la barbería y se resalta el grupo que incluye ese día. «Cierres próximos» muestra las fechas locales de los cierres vigentes que entrega `GET /barberias/:id`, hasta 30 días y dentro del plazo de la API (D-32).
  - **Reseñas (T10.87):** cuando hay una reseña seleccionable, la lista empieza con «Toca una reseña para reservar el mismo corte». Tocar una reseña de un servicio activo la selecciona, volver a tocarla limpia la selección y tocar otra la cambia. La reseña se anuncia como botón con estado seleccionado. El borde y el tinte siguen el tema y aparecen de inmediato con «reducir movimiento». La barra inferior anuncia el cambio y muestra el servicio con el barbero, el precio actual y «Reservar este corte». El texto de la izquierda admite dos líneas y se anuncia completo. La reserva abre Fecha y hora con ambos identificadores. Si el barbero dejó de estar disponible para el servicio, Fecha y hora muestra «Cualquiera disponible» y el aviso existente. Al salir de la pestaña o del detalle, vuelve la barra con «Desde $…» y «Reservar».
- **Bienvenida (`54:18`):** portada flexible de mínimo 260 puntos, con una franja de alto fijo que funde hacia `colorFondo`. Debajo, logo, lema y descripción van sobre un bloque sólido de `colorFondo`, sin foto detrás; el logo (106×43) queda a `espacio5` del título. Las acciones quedan al pie y se puede desplazar toda la pantalla cuando falta altura. D-115: conserva el subtítulo sobre el asesor con IA y, en este orden, el único botón rojo `"Iniciar sesión"` (`boton-ir-iniciar-sesion`), el secundario `"Continuar con Google"` (`boton-google`), el enlace `"¿No tienes cuenta? Crear cuenta"` (`boton-crear-cuenta`; la pregunta en `colorTextoSecundario` y solo «Crear cuenta» en `colorTextoPrimario` y negrita) y el enlace discreto `"Explorar sin cuenta"` (`boton-explorar-sin-cuenta`), cada enlace de 44 puntos como mínimo. Un degradado oscuro fijo bajo la barra de estado (inset superior + `espacio5`) y los íconos claros en ambos temas, solo mientras la pantalla está enfocada. Sin línea legal.
- **Modo invitado (D-115):** «Explorar sin cuenta» abre Explorar o el destino pendiente por enlace o QR. Solo se abren Explorar, Ver todas, Detalle de barbería, Perfil del barbero y sus trabajos; cualquier otra ruta lleva a la Bienvenida. Explorar muestra «Hola», sin ticket de próxima cita, campana ni consentimiento de volver, y no lanza consultas privadas (mis citas, notificaciones, perfil, push). La barra trae Explorar, Mis citas y Asesor (sin Perfil); Mis citas, Asesor, Reservar y el corazón de favoritas abren `HojaPedirCuenta` («Crea tu cuenta para *reservar*», «…*guardar favoritas*», «…*usar el asesor*», «…*ver tus citas*») con «Crear cuenta», «Ya tengo cuenta» y «Ahora no». Llama a los siete GET públicos sin sesión (`GET /barberias`, `/:id`, `/servicios`, `/barberos`, `/barberos/:perfilId`, `/portafolio` y `/resenas`).
- **Registro (`67:286`) y Registro con errores (`67:324`):** botón circular atrás arriba a la izquierda, título `"Crea tu cuenta."` (`"cuenta."` en cursiva roja) y subtítulo `"Un minuto y ya puedes reservar."`. Campos redondeados `Nombre`, `Correo`, `Teléfono` y `Contraseña` (ayuda `"Mínimo 8 caracteres, con una letra y un número."`). En error (`67:324`), borde rojo del campo y línea inferior con triángulo rojo y texto específico (ej. `"Ya existe una cuenta con ese correo."`, `"Te falta: mínimo 8 caracteres y un número."`). Abajo botón rojo `"Crear cuenta"` y enlace `"¿Ya tienes cuenta? Inicia sesión"`. **Mejoras E4B.C:** iconos dentro de los campos, botón ojo en contraseña, prefijo fijo `+593` con 9 dígitos que quita el `0` inicial, teclado/filtro/límite por campo y casilla obligatoria de Términos y privacidad.
- **Inicio de sesión (`67:172`):** sin corte decorativo; título `"Hola de nuevo"` y subtítulo `"Reserva tu corte en minutos."`; campos `Correo` y `Contraseña`, `"¿Olvidaste tu contraseña?"` debajo de la contraseña a la derecha, botón rojo `"Iniciar sesión"` sin ícono, separador `"o"` legible, `"Continuar con Google"` y `"Crear cuenta"` en tinta subrayada.
- **Flujo de reserva (`69:261`, `69:341`, `57:109`, `70:410`, `70:556`, D-110):** si llega con servicio ya elegido, salta el paso 1 (barra de 3 pasos y Atrás desde barbero vuelve al detalle); si llega desde el enlace del barbero (D-109), conserva `progresoPaso` y `EncabezadoPaso` sin cambios. Paso 1 muestra duración junto al precio y descripción a 2 líneas. **Paso 3 Fecha y hora Premium (`57:109`, D-110):** conserva el encabezado y título «¿Cuándo te / *esperamos?*»; incluye tarjeta «tu reserva» (avatar o inicial en latón suave, servicio, duración, barbero o «con quien esté disponible», barbería y precio tabular), tarjeta «Lo más pronto» con «Elegir»/«Elegida» (oculta si no hay huecos o si en modo reprogramar coincide con la hora actual de la cita), cabecera de mes con «Horas de la barbería», tira de días `DiaCalendario` (`variante="premium"`, 64×88) con puntos de disponibilidad (3 con ≥ 8, 2 con 3–7, 1 en latón con 1–2, «Lleno» seleccionable que abre tarjeta discontinua de lista de espera, «Cerrado» deshabilitado con opacidad 0,4), leyenda «Muchos libres / Quedan pocos», bloques Mañana/Tarde/Noche con ícono en latón, contador de libres y rejilla adaptable de 4 columnas de `ChipHora` (baja a 3 cuando el ancho y la escala de fuente no dejan caber `09:30` completo), y barra inferior «TU CITA» + «Continuar →» (cambiar de día borra la hora elegida). **Paso 4 Resumen Premium (`70:410`, D-110):** título «Revisa tu *cita.*», ticket con muescas laterales en `Perforado` (`conMuescas`), cabecera de barbería, fecha larga en latón, hora grande tabular con «hasta HH:mm», filas Servicio y Te atiende y pie «Total» —cada bloque agrupado como un solo elemento accesible—, con enlaces independientes «Cambiar» (`dismissTo` sobre pasos existentes o reemplazo de base cuando el paso 1 se saltó para que Atrás salga al detalle sin volver a Fecha y hora ni duplicar pantallas; sin «Cambiar» barbero con `barberoFijo`; al cambiar barbero hacia uno sin esa hora libre, la hora se borra en el paso 3); debajo, avisos sin tarjeta sobre el fondo (plazo de cancelación y forma de pago según anticipo), sección «Para tu barbero» con notas de 96 dp (`0/200`, Enter cierra el teclado y texto pegado sin saltos de línea) y foto de referencia discontinua (miniatura de 56 tappable para cambiarla, «Foto adjunta · Se sube al confirmar» y «Quitar», conservando Pruébatelo de D-72), y barra inferior «TOTAL» + «Confirmar cita». Un borrador en memoria conserva notas, foto y clave D2 al usar «Cambiar» (la clave se renueva si cambia servicio, barbero u hora) y se limpia al confirmar o salir. Cita lista (`70:556`) sigue el tema (D-100) e incluye `"Añadir al calendario"` como un solo botón secundario a todo el ancho (D-101, sin `"Compartir"`) y no vuelve a pedir foto de referencia si ya hay una subida.
- **Selección de barbero Premium (`69:341`, T10.58):** carrusel horizontal de profesionales que ofrecen el servicio, con tarjetas al 83 % del ancho útil, encaje al deslizar, foto en 4:3, valoración dorada y hasta tres miniaturas cuadradas. La selección lleva borde rojo y marca de confirmación. El contador aparece cuando hay más de un profesional. `Cualquiera disponible` queda debajo en una fila compacta y `Continuar` permanece en la barra inferior. `GET /barberias/:id/barberos` prioriza las miniaturas que coinciden con las etiquetas del servicio y completa con trabajos recientes. Si el asesor indica un estilo, se aplica ese filtro exacto. Diseño y prioridad aprobados en Android físico.
- **Mis citas Próximas (`71:509`), Historial (`71:567`) y Vacío (`71:657`):** título `"Mis citas."` (`"citas."` en cursiva roja) y control `Segmentado` `Próximas / Historial`. En Próximas (`71:509`): tarjeta destacada con superficie del tema y portada de la barbería casi completa, con un remate bajo de unos 3° al pie (identidad visual §6), insignia roja `"En 2 días"` arriba a la derecha; en el cuerpo, etiqueta de estado, fecha/hora grande `"Mar 1 dic · 10:30"`, barbería + servicio + barbero y enlace `"Ver cita ›"`. Toda la tarjeta es un solo botón, con escala 0,97 y háptica (D-26); debajo sección `"Más adelante"` con tarjetas claras compactas (bloque de fecha a la izquierda `SÁB / 12 / DIC`, barbería, servicio + barbero + hora, estado). En Historial (`71:567`): chips de filtro (`Todas`, `Completadas`, `Canceladas`, `Ausencias`), agrupado por mes en mayúsculas con línea divisoria y tarjetas compactas con `"Reservar otra vez"` en rojo (en E4B.H se suma `"Califica tu visita"` en completadas sin reseña). En Vacío (`71:657`): círculo claro con poste de barbero, `"Aún no tienes citas."`, subtítulo y botón rojo `"Explorar barberías"`.
- **Detalle de cita (`72:590`, D-101):** botón circular atrás y, debajo, la cita como el ticket de Cita lista (`70:556`): día, hora grande, barbería, servicio con duración, precio, avatar y nombre del barbero y sello con el estado real (`Pendiente`, `Confirmada`, `Completada`, `Cancelada`, `Ausente`). Sin portada, sin línea diagonal y sin animaciones de entrada; una cancelada lleva la fecha tachada. Con la cita activa y sin empezar, junto a la fecha va el tiempo que falta (`"Mañana"`, `"En 3 días"` como en Mis citas; el mismo día, `"En 2 h"` o `"En 40 min"`), que se actualiza cada minuto mientras la pantalla está visible y al volver a primer plano (RES-07). Después, en este orden: anticipo (pago pendiente, plazo y devolución), tarjeta de la barbería (dirección a todo el ancho, sin repetir el nombre, y debajo los botones redondos `Mapa`, `WhatsApp` o `Llamar` y, solo con la cita activa, `Calendario`, repartidos a lo ancho) y la tarjeta `"Para tu barbero"` con las notas y, solo si la cita está activa, la foto de referencia (sin notas ni foto, solo ofrece agregarla). La barra inferior, dentro del plazo, tiene `"Cambiar cita"` (secundario) y `"Cancelar cita"` como texto en color de error. `"Cambiar cita"` abre una hoja con `"Cambiar hora"` y `"Cambiar servicio"`; si solo cabe cambiar la hora, va directo a reprogramar. Terminada o cancelada conserva la reseña y `"Reservar de nuevo"`; fuera de plazo ofrece el contacto que la tarjeta no muestra.
- **Perfil y Editar perfil (Premium, D-114).** Perfil tiene cabecera abierta con campana, foto privada o iniciales, nombre en Fraunces y botón «Editar perfil». Si corresponde, muestra la tarjeta de rol seguida de una cuadrícula adaptable. Los accesos restantes se agrupan en «Cuenta» y «Ayuda y privacidad». Editar perfil usa «Edita tu *perfil.*», avatar de 112 con insignia de cámara, nota según el grupo y correo bloqueado.
- **Asesor de estilo (`73:665`, `58:135`, `73:791`, `59:139`, `73:716`, `74:726`, `74:705`, `74:753`):** sigue el tema de la app, salvo la etapa de cámara (D-100). Cabecera con botón circular cerrar (`44×44`, salvo en la pestaña principal), título `"Descubre tu estilo"` e insignia latón `"IA"` con destello.
  - **Inicio / consentimiento (`73:665`):** muestra sin fotos (`232 px`) con óvalo guía punteado (`120×160`), explicación de privacidad (la foto se envía a Google solo en memoria, no se guarda ni entrena modelos, D-39), casilla de consentimiento (`24×24`), aviso de que, además del análisis, se genera automáticamente una imagen simulada con su foto, en memoria y sin guardarse (D-102), contador visual de 6 rayas (`16×6`) para las simulaciones restantes del mes (`IA-07`) y botón primario `"Continuar"`.
  - **Cámara (`58:135`):** única etapa en modo oscuro (`ForzarModo`), junto con su menú flotante y la barra de estado (D-100). Visor frontal `0.7` de proporción con esquinas de encuadre (`28 px`), guía oval (`190×260`) con escaneo guiado (D-103: instrucción por pose, indicación del lado a girar, «Busca más luz» sin disparar, captura automática y «Tomar las fotos manualmente» a los 20 s), contador de simulaciones restantes (6 rayas), texto «Tus fotos solo se analizan y no se guardan.» completo a 720×1280 y con `font_scale` 1,3 (sin quedar detrás de la fila del disparador), disparador circular (`76 px` con interior `64 px`) y botones laterales (`48 px`) para galería y voltear cámara.
  - **Revisa tus fotos (T10.84, sin nodo de Figma; componentes de la App 2.0):** tras frente y perfil, miniaturas con su etiqueta, «Repetir» (48 dp) en cada una y vista en grande al tocar; «+ Agregar perfil (recomendado)» si falta y «+ Agregar la nuca (opcional)» (cámara trasera manual o galería); «Analizar mis fotos» como acción principal y «Cancelar». Sin desplazamiento si cabe; si no, desplazamiento normal. Las miniaturas no se guardan en disco (RN-27).
  - **Analizando (`73:791`):** animación `AnalisisAsesor` con pasos progresivos sobre el fondo del tema.
  - **Estados (`73:716` foto no válida, `74:726` límite alcanzado, `74:705` sin coincidencias, `74:753` no disponible):** círculo de `144 px` dentro de anillo punteado de `172 px`, título de estado, mensaje explicativo (con «vuelve mañana» y la hora de renovación del tope diario en `74:726`, consejos en `73:716` y aviso amable en `74:753`, también si el proveedor se quedó sin saldo, D-102) y acciones para tomar otra foto o explorar barberías.
  - **Resultados (`59:139`, Tu corte ideal):** rasgos detectados (`formaRostro`, `tipoCabello`, `largoCabello`) sin borde como datos; carrusel deslizable horizontal con borde visible de la siguiente tarjeta y puntos (sin flechas ni `"1 de 3"`); cada recomendación muestra fotos reales de trabajos del estilo si existen en el portafolio (sin galería ni imagen de relleno si no hay), `"Ver más"` abierto por defecto, botón `"Pruébatelo"` con mensaje `"Esta fue tu última prueba del mes. Se renuevan el 1 de <mes>."` cuando quedan 0 (también sin simulación automática ni bandera), la primera tarjeta pide sola su simulación una vez (esqueleto `"Generando tu simulación…"` y luego antes/después; si falla queda con `"Pruébatelo"` manual, D-102) y acción principal (`"Dónde hacerme un <estilo>"` en asesor de la app o `"Reservar <estilo> en <barbería>"` desde una barbería).
- **Barbero (`60:151`, `77:1120`, `78:1200`, `79:1206`, `79:1363`):** Hoy muestra una tarjeta de resumen con anillo, importe ganado y citas por atender (D-104). La cabecera cambia con el contexto. Durante la jornada, la tarjeta de citas sin cerrar permite actuar sobre la primera cita marcada por RN-20. El cierre del día reúne los pendientes actuales e históricos y permite desplegar la agenda del día con lo pasado ya abierto. **La agenda del día es una lista por horas, no una escala (D-108, reemplaza la escala de D-104):** una fila por cita, hueco libre y bloqueo, en orden de hora. La cita lleva hora y duración a la izquierda, cliente y «servicio · marca» a la derecha (una sola marca: Ausencias, Nuevo, Volvió o Frecuente), alto mínimo igual para todas; la próxima o en curso lleva una barra roja y la palabra «Próxima» o «En curso»; Completada, Ausente y Pendiente se dicen con una palabra. El hueco libre es una fila punteada con «+» («Libre hasta las HH:MM» o «Libre · HH:MM – HH:MM») que abre la hoja Registrar cita aquí / Bloquear horario; sin conexión se ve sin «+» y su etiqueta lo explica. Hoy agrupa lo que ya terminó en una fila plegable «Antes · 09:00 – 16:12 · N citas», cerrada al entrar; las citas confirmadas ya terminadas y sin cerrar quedan fuera del grupo, sobre la línea de «ahora», con «Sin cerrar»; la línea de «ahora» es un separador con la hora en una píldora roja; antes de abrir y tras el cierre hay filas de texto («Abre a las 09:00», «Cierre · 20:00»); cuando no hay jornada ni citas y un bloqueo cubre el día, Hoy muestra `EstadoVacio` con candado, título «Día bloqueado» y el motivo sin botón «Bloquear horario» (D-113). **Semana (Premium, D-113):** rango en latón a todo el ancho, título «Tu *semana*.» y selector de semana con flechas `‹ ›` (±12 semanas, sin botón aparte para volver: se regresa con las flechas o tocando otra vez la pestaña Semana del menú); tarjeta de resumen compartida con `ProgresoCitasDia` (anillo, ganado, «N citas por atender» o «N ausentes» en semanas pasadas y ocupación); aviso de sin cerrar («de esa semana» en otras semanas); 7 días con marcas de hora en eje común semanal y `FranjaDia` de 10 px, barra roja de 4 px y marca «ahora» en hoy, pasado atenuado por color de texto (nunca opacidad), bloqueos de día completo con candado, sin `MarcaClienteChip` ni horario visible en la fila (sigue en la etiqueta accesible), leyenda al pie y toque hacia Hoy con `?fecha=`. **Bloquear (Premium, D-113):** `Segmentado` (`Por horas` / `Día completo` / `Varios días`, los dos últimos deshabilitados sin `puedeEditarHorario` con nota debajo); tira `DiaCalendario` `variante="premium"` con `nota` (`N citas`, `Libre`, `Cerrado`, `Bloqueado`); tarjeta `ParHoras` (`horaRango`) + chips de duración + `HojaSelectorHora` en cuadrícula (5×4) con `coloresDeSeleccion` (D-100), `FranjaDia` de 16 px y vecinos Antes/Después (bloqueos tratados como tiempo ocupado; `409 BLOQUEO_REPETIDO` recarga sin abrir conflicto); para hoy, «Por horas» inicia en el próximo cuarto de hora y «Día completo» muestra «Lo que queda de hoy» (del próximo cuarto de hora o fin de cita en curso al cierre); «Varios días» usa `CalendarioRango` (hasta 31 días, tope 12 meses adelante, punto latón en días con citas); vista de conflicto (de un día o agrupada por día) con filas estilo `AgendaLista`, `HojaCancelarCitas` separando omitidas (`TRANSICION_INVALIDA`/`NO_ENCONTRADO`) de canceladas y recarga única al finalizar; pie `BarraInferior` (`estiloEtiqueta="bloque"`, `varianteValor="marca"`) y `ListaBloqueos` compartida con candado, fondo `colorBorde` y «Pendiente de aprobación» en su propia línea con reloj en `colorTinta` (D-80). **Mi disponibilidad y Editar mi día (Premium, D-113):** se abre desde «Mi disponibilidad» en la cuadrícula del Perfil del barbero; Mi disponibilidad muestra el total semanal neto («59 h · 6 días»), una sola tarjeta con los 7 días y `FranjaDia` de 8 px sobre el horario general de la barbería («Hoy» en latón, aviso en `colorAviso` si la barbería cerró o el día quedó fuera del horario general), citas afectadas (RN-24) en tarjeta de aviso y `ListaBloqueos`; Editar mi día muestra tarjeta de horario de la barbería con `FranjaDia` en vivo, tarjetas «Trabajo este día» y «Pausa o almuerzo» con `ParHoras` y `HojaSelectorHora` filtrada, aviso sin recorte automático si el día editado quedó fuera del general, confirmación `HojaConfirmar` ante otros días fuera de horario antes de enviar el `PUT` semanal, y pie `BarraInferior` con el total neto y «Guardar horario».
- **Panel web (E4B.P):** barra fija única `"Tienes cambios sin guardar · Descartar · Guardar"` con aviso al salir en Barbería, Reglas y Perfil; Iniciar sesión dividido con foto de portada, wordmark Barlis con corte, logo de Google, título `"Hola de nuevo"` y sin línea de latón; Elegir barbería con dirección y flecha y elegir como principal; Menú lateral con `"Por recuperar"` y nombre de barbería sin cortarse; Resumen con aviso compacto, enlaces de citas sin cerrar a Agenda filtrada, cobrado/esperado y gráfico semanal en SVG; Agenda con borde de estado, `+` con foco de teclado en huecos libres y avatar en columnas; Reseñas con `"Reportar"` en menú `"⋯"`, distribución de estrellas y filtros en servidor; Barbería con descripción autoajustable, portada unificada y teléfono formateado; Servicios con precio del mismo tamaño que el nombre, fila completa editable y etiqueta solo en inactivos; Horarios con interruptores en tinta, sin `"Abierto"` repetido y un solo `"Copiar horario…"` junto a Feriados; Equipo con acciones visibles, `"Inactivo"` legible y portafolio/calificación; Reglas con ejemplo por defecto sin error inicial.
- **Estados globales (`80:1309`, `80:1331`, `80:1344`):**
  - **Carga (`80:1309`):** bloques esqueleto con brillo suave que replican la estructura de la pantalla y píldora oscura flotante abajo `"Un momento..."` con el poste de barbero.
  - **Error de red (`80:1331`):** círculo rosado suave centrado con icono de alerta en rojo y línea diagonal roja debajo, título `"Sin respuesta."` (`"respuesta."` en cursiva), subtítulo `"No pudimos conectar. Revisa tu internet e intenta de nuevo."` y botón rojo ancho `"Reintentar"` abajo.
  - **Sin conexión (`80:1344`):** la pantalla sigue mostrando los datos en caché con acciones deshabilitadas y un banner oscuro redondeado sobre la barra inferior con punto latón y texto `"Sin conexión. Ves tus datos guardados; no puedes reservar ni cancelar."`.

## Componentes (marco "Componentes 2.0", nodo 53:4)

Nombre en `src/componentes/` de la app cuando no coincide con el de Figma.

| Componente | Nodo | En la app |
| --- | --- | --- |
| Iconos 2.0 | 53:5 | `Icono` (Lucide) |
| Boton | 8:77 | `Boton` |
| Campo (normal, foco, error, bloqueado) | 65:189 | `CampoTexto` |
| EncabezadoPaso (paso 1 a 4) | 65:314 | `EncabezadoPaso` |
| OpcionTarjeta | 65:332 | `OpcionTarjeta` |
| ChipHora | 53:37 | `ChipHora` |
| TarjetaBarberia | 53:38 | `TarjetaBarberia` |
| Menú flotante del cliente (Explorar, Mis citas, Asesor, Perfil; tocar la activa sube al inicio; con la cámara del Asesor visible, barra y velo van en oscuro, como la pantalla) | 70:842 | `NavPestanas` con `MarcoNavFlotante` (D-100) |
| Menú flotante del barbero (Hoy, Semana, Agenda y Perfil) | 77:1022 | `NavPestanas` con `MarcoNavFlotante` (D-100) |
| Chip | 3:25 y 3:27 (dentro de Explorar) | `Chip` |
| Pestañas del detalle | 56:155 | `Pestanas` |
| Barra inferior | 56:184 | `BarraInferior` |
| Aviso | 69:520 | `Aviso` |
| Día de la tira semanal | 57:148 | `DiaCalendario` |
| Franja del día (D-113) | Sin nodo (maqueta aprobada E4D.AE) | `FranjaDia` |
| Par de horas con duración (D-113) | Sin nodo (maqueta aprobada E4D.AE) | `ParHoras` |
| Calendario de rango mensual (D-113) | Sin nodo (maqueta aprobada E4D.AE) | `CalendarioRango` |
| Lista de próximos bloqueos (D-113) | Sin nodo (maqueta aprobada E4D.AE) | `ListaBloqueos` |

Los componentes 1.0 sin versión 2.0 (FilaCita, FilaMenu, FilaAgenda, FilaDia, FilaBloqueo, TarjetaDato, Interruptor, FilaBarra, EtiquetaEstado, LogoBarberly) siguen en el marco "Componentes" 1.0 (nodo 3:2).

Índice navegable del prototipo: nodo 81:1520 (App 2.0); el de 1.0 es el 26:2078.
