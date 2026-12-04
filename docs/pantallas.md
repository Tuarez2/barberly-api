# Pantallas de Barberly

Mapa entre el prototipo de Figma, las rutas de Expo Router (app), las del panel web (React Router, D-10) y la API. Archivo: https://www.figma.com/design/r8GKmXYO7AVhJBvdBqq992 (fileKey `r8GKmXYO7AVhJBvdBqq992`).
Los nodos son los de la página **App 2.0** (nodo 51:2179), que reemplaza al diseño 1.0. Las pantallas del propietario siguen en 1.0 hasta tener su versión de escritorio.
Para ver una pantalla: herramienta de Figma `get_design_context` o `get_screenshot` con el nodo indicado.
Las variantes ("con errores", "vacío", "(hoja)"...) son estados de la misma ruta, no rutas nuevas.
Las rutas de la app son relativas a la carpeta de Expo Router, las del panel a la raíz del sitio, y los endpoints van bajo `/api/v1` (DERCAS §10.2). Todas las rutas del barbero viven bajo `(barbero)/agenda/...` para garantizar URLs públicas únicas sin choques con `(cliente)`.
Las pantallas comunes de §10.5 (Editar perfil, Invitaciones, Cambiar de barbería o rol; Cambiar contraseña se retira con D-40) figuran en `(cliente)` y se reutilizan en `(barbero)/agenda/perfil/...`. El propietario usa el panel web (D-10); en la app solo ve el aviso para ir al panel.

## Acceso

| Pantalla | Nodo | Ruta Expo Router | Endpoints |
| --- | --- | --- | --- |
| Inicio de sesión | 67:172 | `(autenticacion)/iniciar-sesion` | Firebase y `POST /autenticacion/firebase` (D-40) |
| Inicio de sesión credenciales inválidas | 67:201 | `(autenticacion)/iniciar-sesion` | Firebase y `POST /autenticacion/firebase` (D-40) |
| Inicio de sesión demasiados intentos (`auth/too-many-requests` de Firebase o DEMASIADAS_SOLICITUDES del canje) | 67:251 | `(autenticacion)/iniciar-sesion` | Firebase y `POST /autenticacion/firebase` (D-40) |
| Registro | 67:286 | `(autenticacion)/registro` | Firebase y `POST /autenticacion/firebase` (D-40) |
| Registro con errores | 67:324 | `(autenticacion)/registro` | Firebase y `POST /autenticacion/firebase` (D-40) |
| Bienvenida (con "Continuar con Google") | 54:18 | `(autenticacion)/bienvenida` | Firebase y `POST /autenticacion/firebase` (D-40) |

## Cliente

| Pantalla | Nodo | Ruta Expo Router | Endpoints |
| --- | --- | --- | --- |
| Explorar | 56:20 | `(cliente)/explorar` | `GET /barberias` |
| Reserva 1 Servicio | 69:261 | `(cliente)/barberias/[id]/reserva/servicio` | `GET /barberias/:id/servicios` |
| Reserva 2 Barbero | 69:341 | `(cliente)/barberias/[id]/reserva/barbero` | `GET /barberias/:id/barberos` |
| Reserva 3 Fecha y hora | 57:109 | `(cliente)/barberias/[id]/reserva/fecha-hora` | `GET /barberias/:id/disponibilidad/dias`, `GET /barberias/:id/disponibilidad` |
| Reserva 4 Resumen | 70:410 | `(cliente)/barberias/[id]/reserva/resumen` | `POST /citas`, `PUT /citas/:id/foto-referencia` |
| Reserva exitosa | 70:556 | `(cliente)/barberias/[id]/reserva/exito` | `PUT /citas/:id/foto-referencia` (Reintentar) |
| Detalle de barbería | 56:132 | `(cliente)/barberias/[id]` | `GET /barberias/:id`, `GET /barberias/:id/servicios`, `GET /barberias/:id/barberos` |
| Mis citas Próximas | 71:509 | `(cliente)/citas` | `GET /citas/mias` |
| Mis citas Historial | 71:567 | `(cliente)/citas` | `GET /citas/mias` |
| Asesor: Elige la barbería (pestaña Asesor de NavFlotante) | Sin nodo: la lista de Explorar (56:20) | `(cliente)/asesor` | `GET /barberias`; al elegir una lleva a `(cliente)/barberias/[id]/asesor`. El detalle de barbería tiene su acceso propio a esa ruta |
| Descubre tu estilo | 73:665 | `(cliente)/barberias/[id]/asesor` | `PUT /usuarios/yo/consentimiento-ia`, `POST /barberias/:id/asesor-estilo` |
| Recomendaciones | 59:139 | `(cliente)/barberias/[id]/asesor/recomendaciones` | Resultado de `POST /barberias/:id/asesor-estilo` |
| Detalle de cita | 72:590 | `(cliente)/citas/[id]` | `GET /citas/:id`, `PUT` y `DELETE /citas/:id/foto-referencia` |
| Cancelar cita (hoja) | 72:641 | `(cliente)/citas/[id]` | `PATCH /citas/:id/cancelar` |
| Detalle de cita fuera de plazo | 72:696 | `(cliente)/citas/[id]` | `GET /citas/:id` |
| Detalle de cita cancelada | 72:751 | `(cliente)/citas/[id]` | `GET /citas/:id` |
| Perfil | 75:745 | `(cliente)/perfil` | `GET /usuarios/yo`, `POST /autenticacion/cerrar-sesion` |
| Editar perfil | 75:831 | `(cliente)/perfil/editar` | `PATCH /usuarios/yo` |
| Pago del anticipo | 70:488 | `(cliente)/citas/[id]/anticipo` | `POST /citas/:id/anticipo` |
| Anticipo vencido | 72:804 | `(cliente)/citas/[id]/anticipo` | `GET /citas/:id` |
| Explorar sin resultados | 76:949 | `(cliente)/explorar` | `GET /barberias` |
| Mis citas vacío | 71:657 | `(cliente)/citas` | `GET /citas/mias` |
| Reserva 3 horario ocupado | 69:432 | `(cliente)/barberias/[id]/reserva/fecha-hora` | `GET /barberias/:id/disponibilidad/dias`, `GET /barberias/:id/disponibilidad` |
| Asesor cámara | 58:135 | `(cliente)/barberias/[id]/asesor` | — (captura en memoria, RN-27) |
| Asesor analizando | 73:791 | `(cliente)/barberias/[id]/asesor` | `POST /barberias/:id/asesor-estilo` |
| Asesor foto no válida | 73:716 | `(cliente)/barberias/[id]/asesor` | `POST /barberias/:id/asesor-estilo` |
| Asesor límite alcanzado | 74:726 | `(cliente)/barberias/[id]/asesor` | `POST /barberias/:id/asesor-estilo` |
| Asesor sin coincidencias | 74:705 | `(cliente)/barberias/[id]/asesor` | `POST /barberias/:id/asesor-estilo` |
| Asesor no disponible | 74:753 | `(cliente)/barberias/[id]/asesor` | `POST /barberias/:id/asesor-estilo` |
| Historial de recomendaciones | 74:774 | `(cliente)/perfil/recomendaciones` | `GET /consultas-estilo/mias` |
| Retirar consentimiento (hoja) | 75:894 | `(cliente)/perfil` | `PUT /usuarios/yo/consentimiento-ia` |
| Invitaciones | 76:879 | `(cliente)/perfil/invitaciones` | `GET /invitaciones/mias`, `PATCH /invitaciones/:id` |
| Cambiar de barbería o rol | 76:905 | `(cliente)/perfil/cambiar-rol` | `GET /usuarios/yo` |

## Barbero

| Pantalla | Nodo | Ruta Expo Router | Endpoints |
| --- | --- | --- | --- |
| Hoy | 60:151 | `(barbero)/agenda/hoy` | `GET /barberias/:id/agenda` |
| Hoy sin citas | 77:1047 | `(barbero)/agenda/hoy` | `GET /barberias/:id/agenda` |
| Semana | 77:1120 | `(barbero)/agenda/semana` | `GET /barberias/:id/agenda` |
| Detalle de cita iniciada | 77:1228 | `(barbero)/agenda/citas/[id]` | `GET /citas/:id`, `GET /citas/:id/ficha-estilo`, `PATCH /citas/:id/estado` |
| Detalle de cita futura | 77:1283 | `(barbero)/agenda/citas/[id]` | `GET /citas/:id`, `GET /citas/:id/ficha-estilo` |
| Registrar pago | 78:1113 | `(barbero)/agenda/citas/[id]/pago` | `GET /citas/:id` (`montoSugerido`, D-46), `PATCH /citas/:id/estado` |
| Registrar pago con ajuste | 78:1152 | `(barbero)/agenda/citas/[id]/pago` | `GET /citas/:id` (`montoSugerido`, D-46), `PATCH /citas/:id/estado` |
| Cancelar cita (hoja) | 77:1330 | `(barbero)/agenda/citas/[id]` | `PATCH /citas/:id/cancelar` |
| Bloquear horario | 78:1200 | `(barbero)/agenda/bloquear` | `POST /barberias/:id/bloqueos` |
| Bloquear horario con conflicto | 78:1277 | `(barbero)/agenda/bloquear` | `POST /barberias/:id/bloqueos` |
| Mi disponibilidad | 79:1206 | `(barbero)/agenda/disponibilidad` | `GET /barberias/:id/bloqueos`, `DELETE /barberias/:id/bloqueos/:bloqueoId`, `GET /barberias/:id/horarios?barberoId=` (D-44) |
| Perfil | 79:1454 | `(barbero)/agenda/perfil` | `GET /usuarios/yo`, `POST /autenticacion/cerrar-sesion`, `PUT` y `DELETE /barberias/:id/barberos/:barberoId/foto` |
| Citas sin cerrar | 79:1421 | `(barbero)/agenda/citas-sin-cerrar` | `GET /barberias/:id/agenda`, `PATCH /citas/:id/estado` |
| Cancelar citas en conflicto (hoja) | 78:1316 | `(barbero)/agenda/bloquear` | `PATCH /citas/:id/cancelar` |
| Bloquear día completo | 78:1246 | `(barbero)/agenda/bloquear` | `POST /barberias/:id/bloqueos` |
| Mi disponibilidad con permiso | 79:1274 | `(barbero)/agenda/disponibilidad` | `GET /barberias/:id/bloqueos`, `DELETE /barberias/:id/bloqueos/:bloqueoId`, `GET /barberias/:id/horarios?barberoId=` (D-44) |
| Editar mi día | 79:1363 | `(barbero)/agenda/disponibilidad/[dia]` | `GET` y `PUT /barberias/:id/horarios` con `barberoId` (D-44) |

## Propietario (panel web, D-10)

Rutas de React Router del panel. Los nodos son el diseño móvil: sirven de referencia de contenido hasta tener el de escritorio (ver Huecos).

| Pantalla | Nodo | Ruta del panel | Endpoints |
| --- | --- | --- | --- |
| Inicio de sesión | 67:172 | `/iniciar-sesion` | Firebase y `POST /autenticacion/firebase` (D-40) |
| Registro | 67:286 | `/registro` | Firebase y `POST /autenticacion/firebase` (D-40) |
| Sin acceso (usuario sin membresía de propietario) | — | `/sin-acceso` | `GET /usuarios/yo` |
| Registrar barbería | 22:1922 | `/registrar-barberia` | `POST /barberias` (D-13) |
| Elegir barbería | 76:905 | `/elegir-barberia` | `GET /usuarios/yo` |
| Editar perfil | 75:831 | `/perfil/editar` | `PATCH /usuarios/yo` |
| Resumen | 17:990 | `/resumen` | `GET /barberias/:id/estadisticas`, `GET /barberias/:id/agenda` |
| Agenda | 17:1068 | `/agenda` | `GET /barberias/:id/agenda` |
| Detalle de cita | 17:1190 | `/citas/:id` | `GET /citas/:id`, `GET /citas/:id/ficha-estilo`, `PATCH /citas/:id/estado` |
| Gestión | 17:1233 | `/gestion` | `GET /barberias/:id` |
| Datos de la barbería | 17:1333 | `/gestion/datos` | `PATCH /barberias/:id`, `PUT` y `DELETE /barberias/:id/portada` |
| Servicios | 17:1367 | `/gestion/servicios` | `GET /barberias/:id/servicios?incluirInactivos=true` |
| Editar servicio | 18:1233 | `/gestion/servicios/:servicioId` | `PATCH /barberias/:id/servicios/:servicioId` |
| Personal | 18:1273 | `/gestion/personal` | `GET /barberias/:id/personal` |
| Detalle de barbero con citas | 18:1315 | `/gestion/personal/:membresiaId` | `PATCH /barberias/:id/personal/:membresiaId`, `PUT` y `DELETE /barberias/:id/barberos/:barberoId/foto`, `GET /barberias/:id/horarios` |
| Editar día del barbero (Hueco 9) | — | `/gestion/personal/:membresiaId/horarios/:dia` | `GET` y `PUT /barberias/:id/horarios` con `barberoId` (D-44) |
| Invitar barbero | 18:1347 | `/gestion/personal/invitar` | `POST /barberias/:id/personal/invitaciones` |
| Horarios | 18:1365 | `/gestion/horarios` | `GET` y `PUT /barberias/:id/horarios` (D-44) |
| Horario con citas afectadas | 18:1424 | `/gestion/horarios` | `PUT /barberias/:id/horarios` |
| Reglas de reserva | 18:1450 | `/gestion/reglas` | `PATCH /barberias/:id` |
| Pagos | 19:1366 | `/gestion/pagos` | `GET /barberias/:id/pagos?desde&hasta&barberoId&metodo` |
| Corregir pago | 19:1426 | `/gestion/pagos/:id` | `PATCH /pagos/:id` (D-47); los datos salen de la lista |
| Anticipo | 19:1459 | `/gestion/anticipo` | `PATCH /barberias/:id` |
| Perfil | 19:1482 | `/perfil` | `GET /usuarios/yo`, `POST /autenticacion/cerrar-sesion` |
| Estadísticas | 19:1581 | `/estadisticas` | `GET /barberias/:id/estadisticas`, `GET /barberias/:id/estadisticas/exportar` |
| Reasignar cita | 23:1951 | `/citas/:id/reasignar` | `GET /barberias/:id/barberos`, `PATCH /citas/:id/reasignar` |
| Registrar cita | 23:1981 | `/citas/nueva` | `POST /barberias/:id/citas`, `GET /barberias/:id/disponibilidad` |
| Editar día | 23:2025 | `/gestion/horarios/:dia` | `GET` y `PUT /barberias/:id/horarios` (D-44) |
| Feriados y cierres | 23:2063 | `/gestion/horarios/cierres` | `GET /barberias/:id/bloqueos`, `DELETE /barberias/:id/bloqueos/:bloqueoId` |
| Agregar cierre | 23:2085 | `/gestion/horarios/cierres/nuevo` | `POST /barberias/:id/bloqueos` |
| Agregar servicio | 23:2107 | `/gestion/servicios/nuevo` | `POST /barberias/:id/servicios` |
| Gestión no publicada | 23:2147 | `/gestion` | `GET /barberias/:id` |
| Citas futuras de barbero | 23:2168 | `/gestion/personal/:membresiaId/citas` | `GET /barberias/:id/citas`, `PATCH /citas/:id/reasignar` |
| Cancelar cita (hoja) | 25:2060 | `/citas/:id` | `PATCH /citas/:id/cancelar` |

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
4. Registrar cita del barbero: §10.5 la incluye, pero Figma solo tiene el nodo de Propietario (23:1981). Se reutiliza ese diseño en `(barbero)/agenda/citas/nueva` con `POST /barberias/:id/citas`.
5. Recuperar la contraseña con sendPasswordResetEmail, Verifica tu correo y Completa tu perfil (D-40): no hay nodo en Figma; se arman con CampoTexto, Boton y los componentes App 2.0 existentes.
6. Panel web (D-10): Figma solo tiene el diseño móvil del propietario. Falta el diseño de escritorio (menú lateral, tablas y gráficos) con los mismos tokens de `docs/identidad-visual.md`, y la pantalla Sin acceso.
7. Panel: no hay diseño para bloquear el horario o un día de un barbero, ni para Citas sin cerrar; se arman con los componentes de Feriados y cierres y de Agenda (docs/especificaciones/agenda.md).
8. Panel: no hay Registrar pago; el propietario completa desde Detalle de cita (17:1190) reutilizando el diseño móvil 78:1113 (docs/especificaciones/pagos.md).
9. Panel: no hay diseño en Figma para editar el horario propio de un barbero (D-31: un barbero sin horario propio no trabaja, y un barbero recién aceptado nace sin horario). Se resuelve en `/gestion/personal/:membresiaId` y `/gestion/personal/:membresiaId/horarios/:dia` reutilizando el formulario de Editar día (23:2025) con `PUT /barberias/:id/horarios` y `barberoId` (D-44).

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
| NavFlotante (explorar, citas, asesor, perfil) | 70:842 | `NavFlotante` |
| NavBarbero (hoy, semana, perfil) | 77:1022 | `NavBarbero` |
| Chip | 3:25 y 3:27 (dentro de Explorar) | `Chip` |
| Pestañas del detalle | 56:155 | `Pestanas` |
| Barra inferior | 56:184 | `BarraInferior` |
| Aviso | 69:520 | `Aviso` |
| Día de la tira semanal | 57:148 | `DiaCalendario` |

Los componentes 1.0 sin versión 2.0 (FilaCita, FilaMenu, FilaAgenda, FilaDia, FilaBloqueo, TarjetaDato, Interruptor, FilaBarra, EtiquetaEstado, LogoBarberly) siguen en el marco "Componentes" 1.0 (nodo 3:2).

Índice navegable del prototipo: nodo 81:1520 (App 2.0); el de 1.0 es el 26:2078.
