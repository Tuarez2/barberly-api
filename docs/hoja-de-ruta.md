# Hoja de ruta

Seis etapas de dos semanas (D-20). Cada etapa es una rebanada vertical (API, app y web) que termina con una demo en el teléfono. Una rama por tarea y un PR por funcionalidad (ver `docs/flujo-de-trabajo.md`); en el espacio de trabajo se pide con `/funcionalidad <ID>` o `/tarea <ID>` (D-78).
Estado: `pendiente`, `en-curso` o `hecha`. El usuario lo cambia a `hecha` antes del commit final de la tarea.
Repositorio de cada tarea: API (`api/`), app (`frontend/`) o panel (`web/`) (D-11).

## Hecho antes del replanteamiento

| ID | Tarea | Códigos | Rama | Depende | Estado |
| --- | --- | --- | --- | --- | --- |
| T0.1 | Monorepo, API, app y paquete compartido en verde | `preparacion.md` | `chore/fase-0-preparacion` | — | hecha |
| T0.2 | Flujo de trabajo, hoja de ruta, plantilla de PR y CI | — | `docs/flujo-de-trabajo` | T0.1 | hecha |
| T1.1 | Resolver las Dudas de autenticación y agregar la sección Pantallas a su especificación | AUT-01 a AUT-10 | `docs/autenticacion-decisiones` | T0.2 | hecha |
| T1.2 | Modelo de datos completo, índices y restricciones, con su migración | §9.2, §9.4, §9.5 | `feat/base-datos-modelo` | T1.1 | hecha |
| T1.3 | Semillas de desarrollo y fábricas de prueba | §7.1, skill `pruebas-api` | `feat/base-datos-semillas` | T1.2 | hecha |
| T1.4 | Documentación OpenAPI base en `GET /api/v1/documentacion` | §10.7 | `chore/api-documentacion` | T1.2 | hecha |
| T1.5 | API: registro de usuario | AUT-01, HU-AUT-01, SEG-06 | `feat/autenticacion-registro` | T1.3, T1.4 | hecha |
| T1.6 | API: inicio de sesión con límite de intentos | AUT-02, HU-AUT-02, SEG-09 | `feat/autenticacion-iniciar-sesion` | T1.5 | hecha |
| T1.7 | API: renovar y cerrar sesión | AUT-03, AUT-04, HU-AUT-02 | `feat/autenticacion-sesion` | T1.6 | hecha |
| T1.8 | API: `GET /usuarios/yo` con membresías y `contextoBarberia` real; `autenticar` rechaza usuarios inactivos | AUT-08, SEG-03, SEG-04, D-05 | `feat/autenticacion-membresias` | T1.7 | hecha |
| T1.16 | Decisiones del panel web y de los tres repositorios, y documentos afectados | D-10 a D-13 | `docs/panel-web` | T1.4 | hecha |
| T1.17 | Separar en tres repositorios (API, app y web), cada uno con su CI y su copia del contrato | D-11, §8.9 | `chore/separar-repositorios` | T1.16 | hecha |

## Etapa 1 (semanas 1 y 2). Sesión completa en app y panel

Demo: cada rol entra a su interfaz desde el teléfono y el propietario al panel. Las tareas T1.21 a T1.23 y la app de T1.10 a T1.12 son el avance de la primera semana.

| Func. | Rama del PR | Tareas | Entrega |
| --- | --- | --- | --- |
| E1.A | `chore/replanteamiento` | T1.21, T1.22, T1.23 | PostgreSQL, documentos y agentes del replanteamiento (D-19 a D-28) |
| E1.B | `funcionalidad/movil-sesion` | T1.24, T1.10, T1.11, T1.12 | HU-AUT-01, HU-AUT-02 en la app, con el sistema de movimiento |
| E1.C | `funcionalidad/barberia-y-perfil` | T1.9, T1.13, T1.14, T1.15 | HU-AUT-03, perfil y recuperación |
| E1.D | `funcionalidad/panel-acceso` | T1.18, T1.19, T1.20 | El propietario entra al panel (HU-AUT-02, HU-AUT-03) |

| ID | Tarea | Códigos | Rama | Depende | Estado |
| --- | --- | --- | --- | --- | --- |
| T1.21 | API: migrar a PostgreSQL con la restricción sin cruces | D-19, RN-04 | `feat/migrar-postgresql` | T1.8 | hecha |
| T1.22 | Documentos del replanteamiento: DERCAS 1.4, decisiones D-19 a D-28 y hoja de ruta por etapas | D-19 a D-28 | `docs/replanteamiento` | T1.21 | hecha |
| T1.23 | Agentes: espacio de trabajo raíz, orquestador multi-repositorio y especialistas nuevos | D-27 | `chore/agentes-espacio-raiz` | T1.22 | hecha |
| T1.25 | Flujo Git automático (ramas, commits, push y PR por Claude) y carpetas `frontend/` y `web/` | D-29 | `chore/commits-automaticos` | T1.23 | hecha |
| T1.24 | App: sistema de movimiento y componentes base animados | D-26 | `feat/movil-movimiento` | T1.22 | hecha |
| T1.10 | App: sesión (cliente HTTP con token, renovación automática, almacenamiento seguro, TanStack Query) | AUT-04, §11.4 | `feat/movil-sesion` | T1.7 | hecha |
| T1.11 | App: pantallas Registro e Inicio de sesión con sus estados de error | HU-AUT-01, HU-AUT-02 | `feat/movil-registro-iniciar-sesion` | T1.10, T1.24 | hecha |
| T1.12 | App: entrada según el rol (cliente o barbero), aviso del panel para el propietario, rutas protegidas y cerrar sesión | AUT-03, AUT-08, HU-AUT-02, D-10 | `feat/movil-rol` | T1.8, T1.11 | hecha |
| T1.9 | API: registrar barbería y quedar como propietario | AUT-10, HU-AUT-03 | `feat/autenticacion-registrar-barberia` | T1.8 | hecha |
| T1.13 | Perfil: ver y editar datos, cambiar contraseña (API y app) | AUT-05, AUT-06 | `feat/autenticacion-perfil` | T1.12 | hecha |
| T1.14 | Elegir la barbería activa (API y app) | AUT-09 | `feat/autenticacion-barberia-activa` | T1.12 | hecha |
| T1.15 | Recuperar la contraseña con código por correo e interfaz EnvioCorreo (API y app) | AUT-07, D-01 | `feat/autenticacion-recuperar-clave` | T1.7 | hecha |
| T1.18 | Panel: proyecto base con Vite, React Router, TanStack Query, Tailwind, shadcn/ui, tema, cliente HTTP y CI | D-10, D-11, D-26 | `chore/panel-base` | T1.17 | hecha |
| T1.19 | Panel: sesión, registro, inicio de sesión, rutas solo para propietarios y cerrar sesión | AUT-01 a AUT-04, AUT-08, HU-AUT-02, D-12 | `feat/panel-sesion` | T1.8, T1.18 | hecha |
| T1.20 | Panel: registrar barbería, elegir la barbería activa y perfil del propietario | AUT-05, AUT-06, AUT-09, AUT-10, HU-AUT-03, D-13 | `feat/panel-barberia` | T1.9, T1.13, T1.14, T1.19 | hecha |

## Etapa 2 (semanas 3 y 4). Primera reserva real de punta a punta

Demo: un compañero reserva desde su teléfono en una barbería sembrada, sin cruces, y recibe la confirmación push. La configuración de la barbería sale de las semillas; su administración llega en la etapa 4.

| Func. | Rama del PR | Tareas | Entrega |
| --- | --- | --- | --- |
| E2.A | `docs/catalogo-reservas` | T2.1 | Especificaciones de búsqueda, reservas y notificaciones |
| E2.B | `funcionalidad/explorar` | T2.8, T2.9, T2.12, T2.13 | HU-BUS-01 a HU-BUS-03 |
| E2.C | `funcionalidad/reservar` | T3.2, T3.3, T3.7, T3.8 | HU-RES-01, HU-RES-04 |
| E2.D | `funcionalidad/mis-citas-push` | T3.4, T3.5, T3.9, T2.14 | HU-RES-02, HU-RES-03, NOT-02, NOT-03 |
| E2.E | `feat/movil-app2-componentes` | T2.15 | Rediseño App 2.0: tema y componentes (D-26) |
| E2.F | `feat/movil-app2-explorar` | T2.16 | Rediseño App 2.0: Explorar y Detalle de barbería |
| E2.G | `feat/movil-app2-reserva` | T3.10 | Rediseño App 2.0: flujo de Reserva |

| ID | Tarea | Códigos | Rama | Depende | Estado |
| --- | --- | --- | --- | --- | --- |
| T2.1 | Especificaciones de búsqueda, reservas y notificaciones, y sus Dudas | §3.2, §3.3, §3.10, §4.1, §4.2, §8.5, §8.6 | `docs/catalogo-reservas` | Etapa 1 | hecha |
| T2.8 | API: listado y búsqueda de barberías | BUS-01, BUS-02, HU-BUS-01, HU-BUS-03 | `feat/busqueda-listado` | T2.1 | hecha |
| T2.9 | API: detalle de barbería, servicios, barberos y horario | BUS-05 a BUS-08, HU-BUS-02 | `feat/busqueda-detalle` | T2.8 | hecha |
| T2.12 | App cliente: explorar y buscar (pantalla estrella, D-26) | BUS-01, BUS-02 | `feat/movil-explorar` | T2.8 | hecha |
| T2.13 | App cliente: detalle de barbería con Reservar | BUS-05 a BUS-08, BUS-10 | `feat/movil-detalle-barberia` | T2.9 | hecha |
| T3.2 | API: disponibilidad por días y por horas | RES-03, RES-04, RN-05 a RN-07, RN-10, RN-26 | `feat/reservas-disponibilidad` | T2.1 | hecha |
| T3.3 | API: crear cita con transacción, bloqueo y restricción sin cruces | RES-06, RN-01 a RN-12, HU-RES-01, HU-RES-04, PO-01 a PO-05, D-19 | `feat/reservas-crear` | T3.2 | hecha |
| T3.7 | App: reserva pasos 1 y 2 (servicio y barbero) | RES-01, RES-02 | `feat/movil-reserva-servicio-barbero` | T3.2 | hecha |
| T3.8 | App: fecha y hora, resumen y éxito (pantalla estrella, D-26) | RES-03 a RES-06 | `feat/movil-reserva-confirmar` | T3.3, T3.7 | hecha |
| T3.4 | API: mis citas, historial y detalle | RES-07 a RES-09, SEG-05, HU-RES-03 | `feat/reservas-mis-citas` | T3.3 | hecha |
| T3.5 | API: cancelar cita del cliente | RES-10, RN-13, RN-15, RN-17, HU-RES-02, PO-08 | `feat/reservas-cancelar` | T3.4 | hecha |
| T3.9 | App: mis citas, detalle y cancelar | RES-07 a RES-10 | `feat/movil-mis-citas` | T3.5 | hecha |
| T2.14 | API y app: token push, EnvioNotificaciones y avisos de cita creada o cancelada | NOT-02, NOT-03, D-21 | `feat/notificaciones-push` | T3.3 | hecha |
| T2.15 | App: rediseño App 2.0, fuentes, iconos y componentes (Boton, Campo, EncabezadoPaso, OpcionTarjeta, ChipHora, TarjetaBarberia, NavFlotante, NavBarbero), solo interfaz | D-26 | `feat/movil-app2-componentes` | T3.8 | hecha |
| T2.16 | App: rediseño App 2.0 de Explorar, Sin resultados y Detalle de barbería, solo interfaz | BUS-01, BUS-02, BUS-05 a BUS-08, D-26 | `feat/movil-app2-explorar` | T2.15 | hecha |
| T3.10 | App: rediseño App 2.0 del flujo de Reserva (servicio, barbero, fecha y hora, resumen y éxito), solo interfaz | RES-01 a RES-06, D-26 | `feat/movil-app2-reserva` | T2.16 | hecha |

## Etapa 3 (semanas 5 y 6). Asesor de estilo con IA

Demo: selfie, análisis, tres cortes del catálogo, "Pruébatelo" y reservar con un toque. Antes: agente `asesor-ia`.

| Func. | Rama del PR | Tareas | Entrega |
| --- | --- | --- | --- |
| E3.A | `docs/asesor` | T5.1 | Especificación |
| E3.B | `funcionalidad/recomendar` | T5.2, T5.3, T5.4, T5.5, T5.8 | HU-IA-01, HU-IA-02, HU-IA-04 |
| E3.C | `funcionalidad/pruebatelo` | T5.7 | IA-10 |
| E3.D | `funcionalidad/acceso-firebase` | T1.26, T1.27, T1.28, T1.29, T1.30 | Acceso con Firebase, correo y Google, modelo híbrido (D-40) |

| ID | Tarea | Códigos | Rama | Depende | Estado |
| --- | --- | --- | --- | --- | --- |
| T5.1 | Especificación del asesor, proveedor de IA (D-23) y sus Dudas | §3.7, §4.5, §8.7 | `docs/asesor` | Etapa 2 | hecha |
| T5.2 | Consentimiento (API y app) | IA-01, RN-28 | `feat/asesor-consentimiento` | T5.1 | hecha |
| T5.3 | API: recomendación con la foto en memoria y límite diario | IA-03, IA-04, IA-07, RN-27, RN-29, RN-30, SEG-13, SEG-14, PO-11, PO-12, PO-14 | `feat/asesor-recomendar` | T5.2 | hecha |
| T5.4 | App: cámara con guía de encuadre, animación de análisis y compresión (pantalla estrella, D-26) | IA-02 | `feat/movil-asesor-captura` | T5.2 | hecha |
| T5.5 | App: recomendaciones y reservar el corte | IA-04, IA-05, RES-13, HU-IA-02 | `feat/movil-asesor-recomendaciones` | T5.3, T5.4 | hecha |
| T5.8 | API y app: contador de consultas en GET /usuarios/yo y `consultaEstiloId` en POST /citas | IA-07, IA-05, D-35, D-37 | `feat/asesor-contador` | T5.3 | hecha |
| T5.9 | Configuración: `.env.example` con las variables vigentes (Firebase, push y asesor) y modelo estable de Gemini por defecto | D-23, D-39, D-40 | `chore/configuracion-ia` | T5.8 | hecha |
| T5.7 | API y app: "Pruébatelo" con imagen generada en memoria y deslizador antes/después | IA-10, RN-27, D-23 | `feat/asesor-pruebatelo` | T5.3 | hecha |
| T1.26 | Decisión D-40 y especificación del acceso con Firebase | AUT-01, AUT-02, AUT-06, AUT-07, D-40 | `docs/acceso-firebase` | — | hecha |
| T1.27 | API: POST /autenticacion/firebase, migración (firebaseUid, claveHash y telefono opcionales) y `perfilCompleto` | AUT-01, AUT-02, D-40 | `feat/autenticacion-firebase` | T1.26 | hecha |
| T1.28 | App: acceso con Firebase y Google, Verifica tu correo y Completa tu perfil | AUT-01, AUT-02, AUT-07, D-40 | `feat/movil-acceso-firebase` | T1.27 | hecha |
| T1.29 | Panel: acceso con Firebase y Google | AUT-01, AUT-02, D-40 | `feat/panel-acceso-firebase` | T1.27 | hecha |
| T1.30 | API, app y panel: retirar la autenticación con clave propia sin uso | AUT-06, AUT-07, D-40 | `chore/retirar-clave-propia` | T1.28, T1.29 | hecha |
| T1.31 | Agentes: la sesión principal programa con skills; quedan `revisor-seguridad`, `qa-e2e` y `Explore` | D-78 | `chore/simplificar-agentes` | T1.23 | hecha |

## Etapa 4 (semanas 7 y 8). Operación del barbero y del propietario

Demo: la agenda del barbero se actualiza sola al entrar una reserva; el propietario configura su barbería en el panel; llegan los recordatorios.

| Func. | Rama del PR | Tareas | Entrega |
| --- | --- | --- | --- |
| E4.A | `docs/agenda-administracion` | T4.1 | Especificaciones |
| E4.B | `funcionalidad/agenda` | T4.2, T4.4, T4.6, T4.8 | HU-AGE-01, HU-AGE-03 |
| E4.C | `funcionalidad/completar-cobrar` | T4.3, T4.7, T4.11, T5.6 | HU-AGE-02, HU-PAG-01, HU-IA-03 |
| E4.D | `funcionalidad/configurar-barberia` | T2.2, T2.3, T2.4, T2.5, T2.6, T2.7, T2.10, T2.11, T2.17, T2.18 | HU-ADM-01 a HU-ADM-03 |
| E4.E | `funcionalidad/recordatorios` | T4.9, T4.12, T4.10, T4.13 | NOT-01, NOT-04, D-22, D-51, D-52 |

| ID | Tarea | Códigos | Rama | Depende | Estado |
| --- | --- | --- | --- | --- | --- |
| T4.1 | Especificaciones de agenda, administración y pagos, y sus Dudas | §3.4, §3.5, §3.8, §4.3, §4.6 | `docs/agenda-administracion` | Etapa 3 | hecha |
| T4.2 | API: agenda diaria y semanal, y detalle de cita | AGE-01 a AGE-04, HU-AGE-01 | `feat/agenda-vistas` | T4.1 | hecha |
| T4.3 | API: completar con pago, ausencia y cancelar con motivo | AGE-05, AGE-13, PAG-01, RN-14, RN-16, RN-18, RN-19, RN-32, RN-33, PO-09, PO-13 | `feat/agenda-estados-pago` | T4.2 | hecha |
| T4.4 | API: bloqueos y días libres | AGE-08, AGE-09, RN-26, HU-AGE-03 | `feat/agenda-bloqueos` | T4.2 | hecha |
| T4.6 | App barbero: agenda en línea de tiempo y en tiempo real (pantalla estrella, D-26) | AGE-01 a AGE-03 | `feat/movil-agenda` | T4.2 | hecha |
| T4.7 | App barbero: detalle de cita y completar con pago | AGE-04, AGE-05, AGE-13 | `feat/movil-agenda-cita` | T4.3, T4.6 | hecha |
| T4.8 | App barbero: bloqueos y días libres | AGE-08, AGE-09 | `feat/movil-agenda-bloqueos` | T4.4, T4.6 | hecha |
| T4.11 | API y app: foto de referencia opcional por cita | RES-14, RN-31, D-38 | `feat/reservas-foto-referencia` | T4.1 | hecha |
| T5.6 | Ficha de estilo y receta del corte para el barbero, junto con RES-14 (D-38) | AGE-12, IA-06, HU-IA-03, RES-14 | `feat/asesor-ficha-estilo` | T5.3, T4.11, T4.7 | hecha |
| T2.2 | API: editar barbería y portada | ADM-01, skill `almacen-archivos` | `feat/administracion-barberia` | T4.1 | hecha |
| T2.3 | API: servicios con etiquetas de estilo de la lista fija (D-49) | ADM-02, ADM-14, RN-21, RN-22, HU-ADM-01, D-49 | `feat/administracion-servicios` | T2.2 | hecha |
| T2.4 | API: horarios de atención | ADM-05, RN-24, HU-ADM-02 | `feat/administracion-horarios` | T2.2 | hecha |
| T2.5 | API: invitar, aceptar y desactivar barberos | ADM-04, RN-25, HU-ADM-03, PO-10 | `feat/administracion-personal` | T2.2 | hecha |
| T2.6 | API: servicios que ofrece cada barbero | ADM-03, RN-23 | `feat/administracion-servicios-barbero` | T2.3, T2.5 | hecha |
| T2.7 | API: estado de publicación de la barbería | ADM-13, HU-AUT-03 | `feat/administracion-publicacion` | T2.4, T2.6 | hecha |
| T2.10 | Panel: barbería, servicios y horarios | ADM-01, ADM-02, ADM-05, ADM-14, D-10 | `feat/panel-administracion` | T2.4 | hecha |
| T2.11 | Panel: personal e invitaciones | ADM-03, ADM-04, D-10 | `feat/panel-personal` | T2.6 | hecha |
| T2.17 | App: invitaciones del barbero y permiso de horario en la sesión | ADM-04, CU-20, D-44 | `feat/movil-invitaciones` | T2.5 | hecha |
| T2.18 | App barbero: Mi disponibilidad con horario semanal y Editar mi día | ADM-06, D-44 | `feat/movil-disponibilidad-horario` | T2.4, T2.17 | hecha |
| T4.9 | API: cola pg-boss, recordatorios 24 h y 1 h, y vencimiento de anticipos | NOT-01, RN-34, D-22, D-51 | `feat/tareas-cola` | T2.14 | hecha |
| T4.12 | App: abrir el detalle de la cita al tocar un recordatorio (RECORDATORIO_CITA) | NOT-01, D-51 | `feat/movil-recordatorios` | T4.9 | hecha |
| T4.10 | API: lista de espera (endpoints, ofrecerHorariosLiberados en pg-boss y contrato) | NOT-04, D-21, D-22, D-52 | `feat/lista-espera` | T4.9 | hecha |
| T4.13 | App: lista de espera (botón en fecha sin horarios, Mi lista de espera en Perfil y push HORARIO_LIBERADO) | NOT-04, D-52 | `feat/movil-lista-espera` | T4.10, T4.12 | hecha |

## Etapa 4B. Experiencia del cliente

Mejoras de navegación, rutas únicas, cumplimiento legal (LOPDP y Google Play), bandeja de notificaciones, reseñas y experiencia 2.0 del cliente antes de la Etapa 5.

| Func. | Rama del PR | Tareas | Entrega |
| --- | --- | --- | --- |
| E4B.A | `funcionalidad/navegacion-cliente` | T8.1, T8.2, T8.3, T8.4 | Rutas únicas, pestañas reales y Explorar vacío |
| E4B.B | `docs/experiencia-cliente` | T8.5 | Especificaciones, decisiones (D-53 a D-59), borrador LOPDP y hoja de ruta de Etapa 4B |
| E4B.C | `funcionalidad/registro-acceso` | T8.6, T8.7, T8.8 | Términos LOPDP, registro mejorado y pantalla "¿Cómo usarás Barberly?" |
| E4B.D | `funcionalidad/bandeja-notificaciones` | T8.9, T8.10 | Entidad `Notificacion`, bandeja en app, contador de no leídas y purga a 60 días |
| E4B.E | `funcionalidad/perfil-cuenta` | T8.11, T8.12, T8.13, T8.14 | Foto de perfil, preferencias `NOT-07`, accesibilidad y eliminación de cuenta |
| E4B.F | `funcionalidad/resenas` | T8.15, T8.16, T8.17 | Reseñas de citas completadas, push post-visita y vista/reporte en panel |
| E4B.G | `funcionalidad/explorar-2` | T8.18, T8.19, T8.20 | Explorar 2.0, favoritas, ubicación sin guardar, pin en mapa del panel y "Libre hoy" |
| E4B.H | `funcionalidad/mis-citas-2` | T8.21, T8.22 | Mis citas 2.0, calendario nativo, "Cómo llegar", repetir reserva y calificar visita |
| E4B.I | `fix/limpiar-archivos` | T8.25 | Limpieza horaria de fotos de referencia: citas sin cerrar a los 7 días y reintento de borrados fallidos (RN-27, RN-31, D-60) |
| E4B.J | `funcionalidad/cliente-reserva` | T8.26, T8.27, T8.28, T8.29, T8.30, T8.31 | Cliente: reserva y detalle (cerrar la reserva, lista de espera desde la API, acciones del detalle de cita, fuera de plazo con Llamar y WhatsApp, chips de Explorar y nombre por defecto en Completa tu perfil) |
| E4B.K | `funcionalidad/asesor-fotos` | T8.32, T8.33, T8.34, T8.35, T8.36 | Asesor y cámara (D-76): análisis con 1 a 3 fotos (frente, perfil y nuca), límites mensuales, captura guiada con siluetas, flash y cámara montada solo con foco, y Pruébatelo con la foto de perfil |
| E4B.L | `funcionalidad/barbero-avisos-panel` | T8.40, T8.41, T8.42, T8.43, T8.44, T8.45, T8.46 | Barbero, avisos y panel: bloqueos según O1 (D-80) con aprobación en el panel, avisos que abren su destino, cancelación tardía con "Elegir otra hora", zona horaria de la barbería en la app del barbero y aviso de visibilidad del Resumen |
| E4B.M | `funcionalidad/ia-asistida` | T8.47, T8.48, T8.49, T8.50 | IA en portafolio y panel (D-77): sugerencia de estilo y descripción en portafolio con aviso de rostro en todos los planes, botón "Sugerir descripción" en servicio y barbería del panel, límite mensual por barbería sin datos personales y pruebas |
| E4B.N | `funcionalidad/sistema-diseno` | T8.51, T8.52, T8.53, T8.54, T8.55, T8.56 | Sistema de diseño (identidad-visual.md §3, §4, §6.1, C3): cero valores sueltos, `sombraHoja`, componentes base (`Tarjeta`, `FilaOpcion`, `EstadoVacio`, `EstadoError`, `Boton` sin rueda), movimiento 150–250 ms con reducir movimiento, selector de tema Claro/Oscuro/Sistema en Perfil y migración pantalla por pantalla en app y panel |
| E4B.O | `chore/nombre-barlis` | T8.37, T8.38, T8.39 | Nombre comercial Barlis (D-79): textos visibles y wordmark en app, panel y API; paquete de Android `app.barlis` y esquema `barlis://`; documentación |
| E4B.P | `funcionalidad/pulido-ux` | T8.57, T8.65, T8.58, T8.59, T8.60, T8.61, T8.62, T8.63, T8.64, T8.66, T8.67 | Pulido UX integral en docs/semilla/IA, ampliación de API de Resumen y Reseñas, app (transversal, cliente, asesor/perfil, barbero), panel (transversal, negocio, configuración) y correcciones tras revisión |
| E4B.Q | `fix/verificacion-correo` | T8.68, T8.69, T8.70, T8.71 | Verificación de correo confiable (D-81): correos propios desde la API (`EnvioCorreo` SMTP/memoria + `firebase-admin`), página `/accion-cuenta` en el panel y autocomprobación al volver a primer plano/pestaña en app y panel |
| E4B.R | `funcionalidad/auditoria-ux` | T8.72, T8.73, T8.74, T8.75, T8.76 | Auditoría UX automática (D-25, D-26): revisión estática en Node sin dependencias, lint de accesibilidad en app y panel, capturas y reporte axe del panel con Playwright, flujos de captura Maestro en la app (respetando RN-27), skill `/auditar-ux` y primer informe de diagnóstico |
| E4B.S | `funcionalidad/correcciones-ux` | T8.77, T8.78, T8.79, T8.80, T8.81 | Correcciones de la auditoría UX (`ux-2026-12-13`): token `colorSobreError`, contraste oscuro y ARIA en panel, detalles visuales del panel, accesibilidad/botones/áreas táctiles y §6 en app, textos y tokens numéricos, ajustes de Playwright/Maestro y versiones exactas |

| ID | Tarea | Códigos | Rama | Depende | Estado |
| --- | --- | --- | --- | --- | --- |
| T8.1 | App: mover todas las rutas del barbero bajo `/agenda/` para eliminar choques de URL, actualizar `push.ts`, enlaces, `pantallas.md` y prueba de unicidad | §10.5, NOT-01, NOT-02, NOT-04 | `fix/rutas-unicas` | Etapa 4 | hecha |
| T8.2 | App: convertir navegación de cliente (`NavFlotante`) y barbero (`NavBarbero`) a `<Tabs>` reales con fundido corto, `backBehavior="initialRoute"` y `useScrollToTop` | D-26, §10.5 | `feat/pestanas-reales` | T8.1 | hecha |
| T8.3 | App: estado vacío de Explorar fuera del carrusel horizontal, a ancho completo y con icono pequeño (nodo `76:949`) | BUS-01, BUS-02 | `fix/explorar-vacio` | T8.2 | hecha |
| T8.4 | App: pruebas de integración con `renderRouter` de `expo-router/testing-library` (detalle de cita, los 4 push, barra en Perfil, conservación de estado y botón atrás) | §10.5, NOT-01, NOT-04 | `test/rutas-reales` | T8.3 | hecha |
| T8.5 | API (`docs/`): especificaciones de experiencia del cliente (E4B.C a E4B.H), decisiones D-53 a D-59, reglas, errores, pantallas y borrador legal LOPDP | D-53 a D-59, RNF-22, §11.6 | `docs/experiencia-cliente` | T8.4 | hecha |
| T8.6 | API: `terminosAceptadosEn` y `versionTerminos` en `Usuario`, `POST /usuarios/yo/aceptar-terminos`, bloqueo `TERMINOS_PENDIENTES` en `autenticar` (con lista blanca), ampliación de `/autenticacion/firebase` y `/usuarios/yo`, y copia del contrato | AUT-01, RN-CTA-A, D-53 | `feat/terminos-usuario` | T8.5 | hecha |
| T8.7 | Panel: páginas públicas `/terminos` y `/privacidad` (borrador LOPDP) y casilla obligatoria de términos en el registro del panel | AUT-01, RNF-22, D-53 | `feat/panel-terminos` | T8.6 | hecha |
| T8.8 | App: mejoras de Registro y Completa tu perfil (flecha atrás, iconos, ojo, prefijo `+593`, filtros, casilla y reaceptación de términos) y pantalla "¿Cómo usarás Barberly?" | AUT-01, RN-CTA-A, D-53 | `feat/movil-registro-acceso` | T8.6, T8.7 | hecha |
| T8.9 | API: entidad `Notificacion`, guardado en todo envío, `GET /notificaciones`, `PATCH /notificaciones/:id/leida`, `PATCH /notificaciones/leidas`, `notificacionesNoLeidas` en `/usuarios/yo` y purga diaria a 60 días (`pg-boss`) | NOT-01 a NOT-04, RN-NOT-C, D-54 | `feat/notificaciones-bandeja` | T8.5 | hecha |
| T8.10 | App: campana en Explorar con punto rojo y pantalla Notificaciones agrupada (Hoy, Esta semana, Anteriores) con marcado de lectura y navegación al destino | NOT-01 a NOT-04, D-54 | `feat/movil-bandeja-notificaciones` | T8.9 | hecha |
| T8.11 | API: foto de perfil (`Usuario.archivoFoto`, `PUT`/`DELETE /usuarios/yo/foto`), preferencias `NOT-07` (`GET`/`PATCH /usuarios/yo/preferencias-notificaciones`) y filtrado en envíos | AUT-05, NOT-07, RN-NOT-D, D-55, D-56 | `feat/perfil-foto-preferencias` | T8.9 | hecha |
| T8.12 | API: eliminación de cuenta (`DELETE /usuarios/yo` con reautenticación Firebase, bloqueos de propietario/barbero, cancelación de citas futuras, borrado auxiliar y anonimización) | RNF-22, RN-CTA-B, RN-CTA-C, D-56 | `feat/cuenta-eliminar` | T8.11 | hecha |
| T8.13 | Panel: página pública `/eliminar-cuenta` con instrucciones de eliminación de cuenta para Google Play y LOPDP | RNF-22, D-56 | `feat/panel-eliminar-cuenta` | T8.12 | hecha |
| T8.14 | App: Perfil 2.0 (foto de perfil, preferencias `NOT-07`, Ayuda, Legal, Eliminar mi cuenta con confirmación y reautenticación) y repaso de accesibilidad transversal (48 dp, AA, escalado, lector de pantalla) | AUT-05, NOT-07, RNF-22, D-55, D-56 | `feat/movil-perfil-cuenta` | T8.11, T8.12, T8.13 | hecha |
| T8.15 | API: entidades `Resena` y `ReporteResena`, `Cita.completadaEn` (migrando existentes desde `actualizadoEn`), promedio/conteo en `Barberia`, CRUD de reseñas, reportes del propietario y trabajo periódico `solicitar-resenas` (`RESENA_SOLICITADA` en `pg-boss`) | RN-RES-A a RN-RES-C, D-57 | `feat/resenas-api` | T8.9, T8.11 | hecha |
| T8.16 | App: pantalla de reseñar/editar (desde push `RESENA_SOLICITADA`, historial y detalle), pestaña Reseñas en Detalle de barbería (`56:132`) y estrellas en tarjetas | RN-RES-A a RN-RES-C, D-57 | `feat/movil-resenas` | T8.15 | hecha |
| T8.17 | Panel: vista de reseñas de la barbería en solo lectura (`/gestion/resenas`) y acción para reportar una reseña | RN-RES-C, D-57 | `feat/panel-resenas` | T8.15 | hecha |
| T8.18 | API: `Favorito` (`PUT`/`DELETE /barberias/:id/favorito`), `Barberia.latitud`/`longitud` en `PATCH /barberias/:id`, filtros y órdenes de `GET /barberias` (`cercania`, `valoracion`, `libreHoy`, `favoritas`), `proximoHorarioHoy` y detalle 2.0 (`cierraA`, `precioDesde`) | BUS-03, BUS-04, BUS-09, RN-BUS-A, RN-BUS-B, D-58 | `feat/explorar-2-api` | T8.15 | hecha |
| T8.19 | Panel: selector de ubicación con pin en mapa libre (Leaflet + OpenStreetMap) en Datos de la barbería (`/gestion/datos`) | ADM-01, D-58 | `feat/panel-ubicacion-mapa` | T8.18 | hecha |
| T8.20 | App: Explorar 2.0 (`56:20`: ticket próxima cita, accesos rápidos, hoja de filtros, tarjeta asesor, carrusel con estrellas/distancia/"Libre hoy", "Ver todas"), Favoritas en Perfil, ubicación bajo demanda, "Cómo llegar" y Detalle 2.0 (`56:132`) | BUS-03, BUS-04, BUS-09, D-58 | `feat/movil-explorar-2` | T8.10, T8.14, T8.16, T8.18 | hecha |
| T8.21 | API: ampliar `<cita resumida>` y `<cita>` con portada, zona horaria, coordenadas, `cancelableHastaEn`, `anticipoPagado` y estado de reseña (`tieneResena`, `puedeResenar`, `resena`) | RES-07 a RES-09, D-59 | `feat/mis-citas-2-api` | T8.15, T8.18 | hecha |
| T8.22 | App: Mis citas 2.0 (`71:509`, `71:567`, `72:590`: portada en destacada, "Cómo llegar", "Agregar al calendario" con `expo-calendar`, "Reservar de nuevo" y "Califica tu visita") | RES-07 a RES-10, D-59 | `feat/movil-mis-citas-2` | T8.16, T8.20, T8.21 | hecha |
| T8.23 | App: alinear las dependencias de Expo con las versiones esperadas por el SDK 58 (`npx expo install --check`: `expo`, `expo-router`, `expo-notifications`, `expo-file-system`, `@expo/ui`) | — | `chore/alinear-sdk-58` | — | hecha |
| T8.24 | App: retomar "¿Cómo usarás Barberly?" al reabrir la app si el primer registro (correo o Google) se cerró sin elegir, en vez de entrar como cliente | AUT-01, D-53 | `fix/retomar-como-usaras` | T8.8 | hecha |
| T8.25 | API: trabajo `limpiarArchivos` en `pg-boss` cada hora: borra la foto de referencia de citas no finales 7 días después de `terminaEn` (sin cambiar el estado) y reintenta las eliminaciones fallidas de citas finales recorriendo `citas/`; pruebas con reloj fijo (con `/directa`) | RN-20, RN-27, RN-31, §8.7, D-22, D-60 | `fix/limpiar-archivos` | T4.11, T4.9 | hecha |
| T8.26 | App: cerrar la reserva con X en los 4 pasos, hoja inferior "¿Salir de la reserva?" y `useCerrarReserva` (vuelve con `goBack` del navegador padre para conservar la foto de Pruébatelo en memoria) | RES-01 a RES-05, RN-27, D-26 | `tarea/cliente-reserva-t1` | T8.22 | hecha |
| T8.27 | App: lista de espera en Fecha y hora con `GET /lista-espera/mias` ("Ya estás en la lista de espera" si ya hay inscripción para esa barbería, servicio, barbero y fecha) y botón deshabilitado sin conexión | NOT-04, D-52, D-73 | `tarea/cliente-reserva-t2` | T4.13, T8.26 | hecha |
| T8.28 | App: "Agregar al calendario" como `BotonCircular` con icono junto a "Cómo llegar" y "Llamar" en el detalle de cita | RES-09, D-59 | `tarea/cliente-reserva-t3` | T8.22 | hecha |
| T8.29 | App: aviso de fuera de plazo (cancelar y reprogramar) con botones "Llamar" y "WhatsApp" (`wa.me` con el teléfono de la barbería) en vez del número en texto | RES-10, RES-11, RN-13, D-71 | `tarea/cliente-reserva-t4` | T8.22, T10.10 | hecha |
| T8.30 | App: degradado en el borde derecho de los chips de filtros de Explorar para indicar que hay más | BUS-03, D-58 | `tarea/cliente-reserva-t5` | T8.20 | hecha |
| T8.31 | App y panel: en Completa tu perfil, si el nombre guardado es "Cliente" o "Usuario", el campo aparece vacío y es obligatorio | AUT-05, D-40 | `tarea/cliente-reserva-t6` | T8.8 | hecha |
| T8.32 | API: `POST /asesor-estilo` y `POST /barberias/:id/asesor-estilo` reciben `frente`, `perfil` y `nuca` (1 a 3 fotos, solo esos campos), validan cada una y las envían juntas al proveedor; una consulta descuenta 1 | IA-02, IA-03, RN-27, RN-IA-B, D-76 | `tarea/asesor-fotos-t1` | T5.11 | hecha |
| T8.33 | API: límites mensuales de análisis y de Pruébatelo (`IA_LIMITE_ANALISIS_MENSUAL`, `IA_LIMITE_PRUEBATELO_MENSUAL`, mes de America/Guayaquil) con lo que queda y `renuevaEn` en `GET /usuarios/yo` y en el asesor | IA-07, RN-29, RN-IA-A, D-76 | `tarea/asesor-fotos-t2` | T8.32 | hecha |
| T8.34 | App: captura guiada frente → perfil (con "Omitir") → nuca (opcional) con silueta guía por pose, fotos reducidas a 768 px sin metadatos y "Te quedan N este mes" | IA-02, IA-07, RN-27, D-76 | `tarea/asesor-fotos-t3` | T8.33 | hecha |
| T8.35 | App: flash (apagado, encendido, automático) solo si la cámara activa lo soporta y cámara montada solo con la pantalla enfocada (sin pantalla negra al volver) | IA-02, D-76 | `tarea/asesor-fotos-t4` | T8.34 | hecha |
| T8.36 | App: "Pruébatelo" usa la foto de perfil si existe; si no, la de frente | IA-10, RN-27, D-76 | `tarea/asesor-fotos-t5` | T8.34 | hecha |
| T8.37 | API, app y panel: textos visibles dicen Barlis (nombre de la app, permisos, términos, avisos, soporte, consulta a Gemini, "Cliente de Barlis", título y páginas legales del panel) y wordmark Barlis en SVG y PNG | D-79 | `tarea/nombre-barlis-t1` | E4B.K | hecha |
| T8.38 | App: paquete de Android `app.barlis`, esquema `barlis://` y `google-services.json` nuevo de Firebase | D-79 | `tarea/nombre-barlis-t2` | T8.37 | hecha |
| T8.39 | Docs: README de los tres repositorios, `CONTEXTO-IA.md`, `identidad-visual.md`, `pantallas.md` y textos citados en especificaciones hablan de Barlis | D-79 | `tarea/nombre-barlis-t3` | T8.37 | hecha |
| T8.40 | API: `modoBloqueos` en las reglas, `estado` del bloqueo, aprobar y rechazar con sus avisos, y aprobación automática al pasar a "Avisarme" | AGE-08, AGE-09, RN-26, D-80 | `tarea/barbero-avisos-panel-t1` | E4B.K | hecha |
| T8.41 | API: editar un bloqueo (solo propietario) con las mismas validaciones que crear, incluida RN-AGE-B | AGE-08, RN-AGE-B, D-42, D-80 | `tarea/barbero-avisos-panel-t2` | T8.40 | hecha |
| T8.42 | App y panel: bloqueo pendiente en la app del barbero; en el panel, modo en Ajustes, "Por aprobar" con aprobar, rechazar, editar y borrar, contador en el menú y tarjeta en el Resumen | AGE-08, ADM-07, D-80 | `tarea/barbero-avisos-panel-t3` | T8.41 | hecha |
| T8.43 | API y app: el push lleva `notificacionId` y tocarlo lo marca leído; cada aviso abre su destino (cita del barbero, panel para bloqueos) y, si ya no existe, un aviso corto | NOT-02, D-54, D-80 | `tarea/barbero-avisos-panel-t4` | T8.42 | hecha |
| T8.44 | API y app: cancelación de la barbería a menos de 2 horas con aviso claro al cliente, `cancelacionTardia` en `<cita>` y "Elegir otra hora" | RES-09, NOT-02, D-80 | `tarea/barbero-avisos-panel-t5` | T8.43 | hecha |
| T8.45 | App: Bloquear, Disponibilidad, Citas sin cerrar y Pago usan la `zonaHoraria` de la barbería; sin zona por defecto en `src/agenda/bloqueos.ts` | AGE-01, AGE-08, D-42 | `tarea/barbero-avisos-panel-t6` | T8.42 | hecha |
| T8.46 | Panel: el aviso "Tu barbería es visible" del Resumen se cierra con "Entendido" | PNL-02 | `tarea/barbero-avisos-panel-t7` | — | hecha |
| T8.47 | API y app: D-77, `UsoIaAsistida`, `IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL`, `GEMINI_MODELO_LIGERO`, `puedeUsarSugerenciasIa()`, `POST /barberias/:id/barberos/:perfilId/portafolio/analizar` en memoria (60 s, simultáneas, buffers a cero, timeout 8 s, límite) y preselección de estilo/descripción en "Mis trabajos" con copia de ~768 px sin bloquear la subida | D-74, D-77, RN-27, RN-IA-A | `tarea/ia-asistida-t1` | E4B.L | hecha |
| T8.48 | API y app: detección de rostro frontal (`rostroFrontal`) en la misma llamada de portafolio para todos los planes y aviso no bloqueante "Se ve la cara: mejor de lado o de espalda" manteniendo el consentimiento obligatorio | D-74, D-77, RN-27 | `tarea/ia-asistida-t2` | T8.47 | hecha |
| T8.49 | API y panel: `POST /barberias/:id/servicios/sugerir-descripcion` y `POST /barberias/:id/sugerir-descripcion` (solo propietario, límite mensual, timeout 8 s, texto plano sin HTML ni enlaces) y botón "Sugerir descripción" en formulario de servicio y barbería sin guardar por su cuenta | ADM-01, ADM-02, D-77, RN-IA-A | `tarea/ia-asistida-t3` | T8.47 | hecha |
| T8.50 | API, app y panel: pruebas de fallo/timeout, límite y no persistencia, documentación OpenAPI, colección Bruno, README, `.env.example` y sincronización de `contrato.ts` | D-77, RN-27, RN-IA-A | `tarea/ia-asistida-t4` | T8.48, T8.49 | hecha |
| T8.51 | Docs (`api`), app y panel: actualizar `identidad-visual.md` y `pantallas.md` (Apariencia C3), agregar `sombraHoja` en `sombras.ts` y completar tokens de espacio, movimiento y `prefers-reduced-motion` en `web/src/tema/` sin alterar la escala §3/§4/§6.1 | D-26, D-79 | `tarea/sistema-diseno-t1` | E4B.M | hecha |
| T8.52 | App y panel: componentes base con tokens (`Boton` cargando sin rueda y sin cambiar de ancho, `Tarjeta`, `FilaOpcion`, `EstadoVacio`, `EstadoError`, `Chip`, `HojaInferior` con `sombraHoja`) y sus pruebas | D-26, PNL-01 | `tarea/sistema-diseno-t2` | T8.51 | hecha |
| T8.53 | App y panel: movimiento (§6.1, ease-out cúbico, desvanecido simple de `duracionRapida` con reducir movimiento), vibración leve al confirmar, cero `ActivityIndicator` en toda la app y prueba automatizada | D-26 | `tarea/sistema-diseno-t3` | T8.52 | hecha |
| T8.54 | App: `ProveedorTema` (Claro, Oscuro o Sistema, por defecto Sistema, guardado en `barberly.tema` leído antes de ocultar el splash, respetando `ForzarModo`), selector Apariencia en Perfil y pruebas | D-26, D-79 | `tarea/sistema-diseno-t4` | T8.52 | hecha |
| T8.55 | App y panel: pasada pantalla por pantalla (Explorar, detalle, reserva, Mis citas, asesor, Hoy y Semana; Resumen y Agenda en panel) eliminando valores sueltos, dejando un solo botón principal por pantalla y checklist de capturas en el PR | D-26, PNL-01 | `tarea/sistema-diseno-t5` | T8.53, T8.54 | hecha |
| T8.56 | App y panel: migrar pantallas del inventario a `EstadoVacio`, `EstadoError`, `Tarjeta` (solo cajas con borde existentes, §8), `Chip` en Agenda y `FilaOpcion` en Resumen, asegurando cero componentes nuevos sin uso | D-26, PNL-01 | `tarea/sistema-diseno-t6` | T8.55 | hecha |
| T8.57 | API (`docs/`, semilla e IA): actualizar `identidad-visual.md`, `pantallas.md` y `hoja-de-ruta.md`, corregir textos de semilla demo (nombres reales, reseñas sin duplicados) y ajustar instrucciones de "Sugerir descripción" (D-77) sin repetir dirección, servicios, precio ni "Barlis" | D-26, D-77, D-79 | `tarea/pulido-ux-t1` | E4B.N | hecha |
| T8.65 | API: ampliar `GET /barberias/:id/resumen` (`ingresosEsperados`, `serieSemanal` de 7 días y `comparacionSemanaAnterior` en zona horaria de la barbería con `Decimal`) y `GET /barberias/:id/resenas` (filtros `barberoId`/`calificacion`, `meta.distribucion` y `meta.porBarbero`), actualizar especificaciones, contrato en los 3 repos, OpenAPI, Bruno, README y pruebas con aislamiento 404 | PNL-02, D-57, RN-37, RN-38, SEG-04 | `tarea/pulido-ux-t2-api` | T8.57 | hecha |
| T8.58 | App transversal: `BotonFavorita` con zona segura, cabecera y pestañas fijas en Detalle de barbería, config plugin Android sin resaltado autofill, `formatearTelefono` y prefijo `+593` fijo, componente único `Segmentado`, tira de días sin puntos de color y quitar corte decorativo fuera de §6 | D-26, D-79 | `tarea/pulido-ux-t3` | T8.57 | hecha |
| T8.59 | App cliente: pulido de Bienvenida, Iniciar sesión, Explorar, Detalle de barbería (fila tocable, "Cerrada · abre …", 3 líneas, botones chicos, tira de portafolio), Reserva (salto de paso 1 con 3 pasos, duración junto a precio, paso 2 limpio, fecha relativa y línea de pago, Cita lista con calendario y compartir) y Detalle de cita | BUS-01 a BUS-08, RES-01 a RES-10, D-26 | `tarea/pulido-ux-t4` | T8.58 | hecha |
| T8.60 | App asesor y perfil: Tu corte ideal con fotos de portafolio por estilo (sin galería si no hay), "Ver más" abierto, carrusel con peek y puntos, rasgos sin borde, botón con barbería y límite mensual claro; Perfil agrupado en Cuenta y Privacidad sin filo rojo; Editar perfil sin contradicción de foto, hoja inferior, guardar solo con cambios y candado en correo | IA-04, IA-10, AUT-05, D-56, D-74 | `tarea/pulido-ux-t5` | T8.58 | hecha |
| T8.61 | App barbero: Hoy (una fila de 3 cifras, sin cerrar abre primera cita, "Tomar pausa" con duración, cita próxima con borde izquierdo rojo), Semana (tres cifras en una fila, "3%" sin espacio, horario solo si difiere, aviso tocable) y Bloquear ("Hasta el cierre" claro, Desde/Hasta editables, texto pendiente D-80) | AGE-01, AGE-02, AGE-08, D-80 | `tarea/pulido-ux-t6` | T8.58 | hecha |
| T8.62 | Panel transversal: barra fija única "Tienes cambios sin guardar · Descartar · Guardar" con aviso al salir en Barbería, Reglas y Perfil; Iniciar sesión dividido con foto, logo Google, wordmark Barlis con corte y sin línea latón; Elegir barbería con dirección y flecha; menú lateral "Por recuperar" y nombre sin cortar | PNL-01, D-26, D-79 | `tarea/pulido-ux-t7` | T8.65 | hecha |
| T8.63 | Panel negocio: Resumen (aviso compacto, citas sin cerrar a Agenda filtrada, cobrado/esperado, comparativa y gráfico semanal SVG), Agenda (estado con borde lateral, `+` con foco teclado, avatar en columna), Reseñas ("Reportar" en menú "⋯", distribución de estrellas y filtros en servidor) y Por recuperar (`Chip` y WhatsApp con mensaje) | PNL-02, AGE-01, ADM-11, D-57, D-69 | `tarea/pulido-ux-t8` | T8.62, T8.65 | hecha |
| T8.64 | Panel configuración: Barbería (descripción autoajustable, portada unificada, teléfono formateado), Servicios (precio mismo tamaño, fila abre edición, solo marcar inactivos), Horarios (interruptores en tinta, sin "Abierto", un solo "Copiar horario…" junto a Feriados, estado Guardado), Equipo (acciones visibles, Inactivo legible, portafolio/calificación) y Reglas (ejemplo por defecto sin error inicial) | ADM-01 a ADM-15, PNL-01 | `tarea/pulido-ux-t9` | T8.62 | hecha |
| T8.66 | App (correcciones E4B.P): cámara del asesor con una sola `CameraView` que solo cambia `facing` (sin `key={lado}`, que dejaba la vista en negro en Android), flash nativo solo con la trasera y flash de pantalla propio con la frontal (velo blanco que espera `onShow` + 150 ms antes de `takePictureAsync`; nunca `flash="screen"`), `useIsFocused()` en `usar-ahora-visible.ts`, `Segmentado` de Apariencia a todo el ancho con 3 textos visibles, Bienvenida sin hueco entre foto y wordmark, y margen inferior completo sobre barra flotante en todas las pestañas | IA-04, D-26, D-76 | `tarea/pulido-ux-t10`, `tarea/pulido-ux-t12` | T8.61 | hecha |
| T8.67 | Panel (correcciones E4B.P): Iniciar sesión con foto WebP ≤ 200 KB en mitad derecha (oculta en angosto), Google sin bloquear correo ni mostrar error al cerrar popup y liberando el botón al volver el foco, menú lateral `h-dvh` desplazable con `WordmarkBarlis` y gráfico semanal SVG a ancho completo | AUT-02, D-40, PNL-01, PNL-02 | `tarea/pulido-ux-t11` | T8.64 | hecha |
| T8.68 | API (`docs/`): actualizar `autenticacion.md`, `pantallas.md`, `hoja-de-ruta.md` y decisión D-81 para la página propia `/accion-cuenta` y la autocomprobación de verificación | AUT-01, AUT-02, AUT-07, D-40, D-81 | `tarea/verificacion-correo-t1` | E4B.P | hecha |
| T8.69 | Panel: página pública `/accion-cuenta` (`verifyEmail`, `resetPassword` con `esquemaClave`, diagnóstico de código Firebase solo en `DEV`, modos no soportados sin llamar a Firebase, sin persistencia ni registro de `oobCode`) y autocomprobación en `/verificar-correo` al volver a la pestaña (5 s) | AUT-01, AUT-02, AUT-07, D-40, D-81 | `tarea/verificacion-correo-t2` | T8.68 | hecha |
| T8.70 | App: en «Verifica tu correo», comprobar sola la verificación al volver al primer plano (`AppState`) con `reload` + `getIdToken(true)`, intervalo mínimo de 5 s, usar los endpoints propios de la API y pruebas | AUT-01, AUT-02, AUT-07, D-40, D-81 | `tarea/verificacion-correo-t3` | T8.68, T8.71 | hecha |
| T8.71 | API (`EnvioCorreo` + `firebase-admin`): `nodemailer` SMTP y memoria, variables `.env.example`, `POST /autenticacion/correo-verificacion` (204) y `POST /autenticacion/recuperar-clave` (202 neutro) con envío en segundo plano, escape de `displayName`, límites 1/min y 5/h, `contrato.ts` sincronizado, OpenAPI, Bruno y pruebas; conectar panel y app | AUT-01, AUT-02, AUT-07, D-01, D-15, D-40, D-81 | `tarea/verificacion-correo-t4` | T8.68 | hecha |
| T8.72 | API (`espacio-trabajo`): script `auditoria-ux.mjs` sin dependencias con niveles `error`/`revisar`, exclusiones, `auditoria-ux.excepciones.json`, salida JSON y Markdown agrupada, y pruebas | D-25, D-26 | `tarea/auditoria-ux-t1` | E4B.Q | hecha |
| T8.73 | Panel y app: lint de accesibilidad (`eslint-plugin-jsx-a11y` en `web`, `eslint-plugin-react-native-a11y` en `frontend`) configurado en `warn` sin romper `verificar.sh` | D-25, D-26 | `tarea/auditoria-ux-t2` | T8.72 | hecha |
| T8.74 | Panel (`pruebas-e2e/`): script `npm run capturas` con Playwright y `@axe-core/playwright` en `1440×900` y `390×844` (claro/oscuro) usando credenciales de entorno y datos reales de la sesión | D-25, PNL-01 | `tarea/auditoria-ux-t3` | T8.73 | hecha |
| T8.75 | App (`.maestro/capturas/`): flujos de cliente y barbero con `takeScreenshot` contra build de desarrollo (sin cámara ni rostro en Asesor, RN-27) y guía de Maestro/Java/adb en README | D-25, RN-27 | `tarea/auditoria-ux-t4` | T8.73 | hecha |
| T8.76 | API (`espacio-trabajo` y `docs/`): skill única `auditar-ux/SKILL.md` (comando `/auditar-ux [app|panel|todo]`), `instalar.sh` y primer informe `api/docs/auditorias/ux-AAAA-MM-DD.md` | D-25, D-26, RN-27 | `tarea/auditoria-ux-t5` | T8.72, T8.73, T8.74, T8.75 | hecha |
| T8.77 | API (`docs/`), panel y app (token): agregar `colorSobreError` a `identidad-visual.md §2` y tema, corregir contraste en modo oscuro (`marco-acceso`, `Button destructive`, enlaces sobre `<Card>`, `selector-fecha`, `text-primario`) y `role="img"` en `editar-perfil`, con pruebas | D-26, PNL-01 | `tarea/correcciones-ux-t1` | E4B.R | hecha |
| T8.78 | Panel: corte `#D9544F` en `WordmarkBarlis`, quitar doble borde `<Card>` + `<Table>` en Servicios/Equipo/Reseñas, unificar formato USD en Reglas y limpiar `ring-[3px]` / `border-[1.5px]` | D-26, PNL-01 | `tarea/correcciones-ux-t2` | T8.77 | hecha |
| T8.79 | App: accesibilidad en `casilla-terminos` y `deslizador-antes-despues`, confirmación destructiva `tipo="peligro"` en `trabajos`, `hitSlop` a ≥ 48 dp y quitar `<CorteDiagonal>` de `legal/[documento]` y `pantalla-asesor` (§6) | D-26, RN-27 | `tarea/correcciones-ux-t3` | T8.77 | hecha |
| T8.80 | App y panel: mover los 5 textos literales a `src/textos/` y reemplazar los 5 números sueltos con token exacto en `frontend/` | D-26 | `tarea/correcciones-ux-t4` | T8.78, T8.79 | hecha |
| T8.81 | Panel, app y API: corregir carga `/usuarios/yo` para rutas `:id` en `capturas.mjs`, arranque `openLink` en Maestro manteniendo `camera: deny` (RN-27), fijar versiones exactas de devDependencies e informe comparativo `ux-2026-12-13-despues.md` | D-25, RN-27 | `tarea/correcciones-ux-t5` | T8.80 | hecha |

## Etapa 4C. Panel del propietario 2.0

Demo: el propietario configura toda su barbería con la lista de pasos hasta publicarla, ve su Resumen y su Agenda, registra, reasigna y cancela citas, define horarios, cierres y reglas de reserva, y deja el anticipo listo (bloqueado hasta E5.B). Arranca después de T8.25. Especificación: `docs/especificaciones/panel-2.md` (D-60 a D-67).

| Func. | Rama del PR | Tareas | Entrega |
| --- | --- | --- | --- |
| E4C.A | `docs/panel-2` | T9.1 | Auditoría, especificación del panel 2.0, decisiones D-60 a D-67 y hoja de ruta |
| E4C.B | `funcionalidad/panel-navegacion-resumen` | T9.2, T9.3, T9.4, T9.5 | Menú lateral en dos grupos, componentes guiados, Resumen (17:990) y "Configura tu barbería" con la causa de no publicada (ADM-13) |
| E4C.C | `funcionalidad/panel-agenda-citas` | T9.6, T9.7, T9.8, T9.9 | Agenda, detalle, cancelar, reasignar (ADM-09), registrar cita sin cuenta (RES-16) y citas futuras del barbero; registrar cita en la app del barbero |
| E4C.D | `funcionalidad/panel-horarios-cierres` | T9.15, T9.10 | Horario semanal en una grilla (barbería y cada barbero), feriados, cierres y bloqueos (ADM-05, ADM-06, ADM-07) |
| E4C.E | `funcionalidad/panel-reglas-anticipo` | T9.11, T9.12, T9.13 | Reglas de reserva (ADM-10) y configuración del anticipo con el interruptor bloqueado (ADM-15, D-61 a D-65); mensajes de reglas en la app |
| E4C.F | `funcionalidad/menu-panel-resumen` | T9.16 | Menú del propietario más espaciado con notificaciones y tema en Resumen |

| ID | Tarea | Códigos | Rama | Depende | Estado |
| --- | --- | --- | --- | --- | --- |
| T9.1 | API (`docs/`): auditoría del panel, `docs/especificaciones/panel-2.md`, decisiones D-60 a D-67, reglas RN-PNL y RN-PAG-D a F, errores, pantallas y hoja de ruta | ADM-07 a ADM-15, RES-16, D-60 a D-67 | `docs/panel-2` | T8.24 | hecha |
| T9.2 | Panel: componentes base 2.0 con `radix-ui` (Switch, Select, SelectorHora, CampoNumero con − y +, ayuda ⓘ con Tooltip/Popover, Dialog, AlertDialog, Sheet, Tabs, Badge, Skeleton, Table, Breadcrumb), avisos con `sonner`, barra "Cambios sin guardar" con `useBlocker`, `EstadoVacio` y `EstadoError` | PNL-01, D-26 | `feat/panel-componentes-2` | T9.1 | hecha |
| T9.3 | API: `GET /barberias/:id/configuracion` (pasos y causa de no publicada, misma función que recalcula `publicada`) y `GET /barberias/:id/resumen` (citas, ingresos, ocupación, próximas y avisos del día) | ADM-13, PNL-02, PNL-03, D-07, RN-20, RN-37, RN-38 | `feat/panel-resumen-api` | T9.1 | hecha |
| T9.4 | Panel: marco 2.0 (menú lateral en dos grupos con íconos, conmutador de barbería, migas, 404, anchos por tipo de página, redirecciones de `/gestion/*`) y Barbería, Servicios, Equipo, Reseñas y Perfil pasados al nuevo guardado y estados | PNL-01, D-10 | `feat/panel-navegacion` | T9.2 | hecha |
| T9.5 | Panel: Resumen (17:990) y "Configura tu barbería" (`/configurar`, tarjeta con progreso e insignia en el menú) | ADM-13, PNL-02, PNL-03 | `feat/panel-resumen` | T9.3, T9.4 | hecha |
| T9.6 | API: `GET /barberias/:id/citas` con filtros y búsqueda `q` (sale de T4.5) | ADM-08, D-41 | `feat/administracion-citas` | T9.1 | hecha |
| T9.7 | API: `POST /barberias/:id/citas` (cita del personal, con o sin cuenta), `GET /barberias/:id/clientes?telefono` y `PATCH /citas/:id/reasignar` con concurrencia, auditoría y avisos `CITA_CREADA`/`CITA_CANCELADA`; recordatorios y reseñas ignoran citas sin cuenta; copia del contrato | ADM-09, RES-16, RN-PNL-B, RN-PNL-C, D-66, D-67, NOT-02 | `feat/citas-personal-reasignar` | T9.6 | hecha |
| T9.8 | Panel: Agenda (17:1068, día por barbero, semana y lista), Detalle de cita en panel lateral (17:1190) con completar, ausente y cancelar (25:2060), Reasignar (23:1951), Registrar cita (23:1981) y Citas futuras del barbero (23:2168) | AGE-01 a AGE-05, AGE-11, ADM-08, ADM-09, RES-16 | `feat/panel-agenda-citas` | T9.4, T9.7 | hecha |
| T9.9 | App barbero: registrar cita en su agenda (Hueco 4, `(barbero)/agenda/citas/nueva`), cliente sin cuenta en agenda y detalle, y detalle de una cita reasignada fuera de su agenda | RES-16, ADM-09, D-66, D-67 | `feat/movil-registrar-cita` | T9.7 | hecha |
| T9.15 | API: `PUT /barberias/:id/horarios?simular=true` (misma validación, permisos, errores y `citasAfectadas` que el PUT, sin guardar, sin auditoría ni recálculo de `publicada`) | ADM-05, RN-24, D-44 | `feat/horarios-simular` | T9.4 | hecha |
| T9.10 | Panel: Horarios en grilla semanal con pestañas Barbería y cada barbero (18:1365, 23:2025), citas afectadas (18:1424), Feriados y cierres (23:2063), Agregar cierre (23:2085) y bloqueo o día libre de un barbero (Hueco 7); usa la API existente y el modo simular de T9.15 | ADM-05, ADM-06, ADM-07, AGE-08, AGE-09, RN-26, D-44 | `feat/panel-horarios-cierres` | T9.4, T9.15 | hecha |
| T9.11 | API: `tipoAnticipo`, `porcentajeAnticipo`, `minutosPagoAnticipo`, `alcanceAnticipo` y `Servicio.sinAnticipo` (migración y CHECK), `PATCH /barberias/:id/reglas` con ANTICIPO_NO_DISPONIBLE, reglas en `GET /barberias/:id`, `sinAnticipo` en servicios y copia del contrato | ADM-10, ADM-15, RN-PNL-A, RN-PAG-D a RN-PAG-F, D-61 a D-65 | `feat/reglas-anticipo-api` | T9.1 | hecha |
| T9.12 | Panel: Reglas y anticipo (18:1450 y 19:1459 en una pantalla) con campos − y +, interruptor bloqueado "Con pagos en línea", fijo o porcentaje, plazo, alcance, servicios excluidos y vista previa; `sinAnticipo` en Editar servicio | ADM-10, ADM-15, D-61 a D-65 | `feat/panel-reglas-anticipo` | T9.4, T9.11 | hecha |
| T9.13 | App cliente: mensajes con los valores de la barbería (`LIMITE_DE_CITAS` con el máximo, anticipación mínima y máxima en el calendario) y "Cancela gratis hasta <hora>" en Confirmar reserva | RN-06, RN-07, RN-09, RN-13 | `feat/movil-mensajes-reglas` | T9.11 | hecha |
| T9.16 | Panel: redistribuir los accesos de la barra lateral y mover notificaciones y apariencia al encabezado de Resumen | PNL-01, PNL-02, D-26, D-84 | `tarea/menu-panel-resumen` | T10.51 | en-curso |

## Etapa 4D. Fases de valor

Mejoras incrementales de alto valor sobre el MVP ya funcional (agenda del barbero, reservas y retención).

| Func. | Rama del PR | Tareas | Entrega |
| --- | --- | --- | --- |
| E4D.A | `funcionalidad/fase-1a` | T10.1, T10.2, T10.3, T10.4, T10.5, T10.6 | Ganancias del barbero en agenda, pausa rápida en Hoy, promedio de reseñas por barbero y cuenta regresiva precisa |
| E4D.B | `funcionalidad/fase-1b` | T10.7, T10.8 | Recordatorio "Ya te toca cortarte" y reporte de clientes que no vuelven |
| E4D.C | `funcionalidad/fase-1c` | T10.9, T10.10 | Reprogramar cita desde la app y el panel |
| E4D.D | `funcionalidad/pruebatelo-guardar` | T10.11, T10.12, T10.13 | Guardar imagen de Pruébatelo en galería y usarla como foto de referencia en la reserva (D-72) |
| E4D.E | `funcionalidad/sin-conexion` | T10.14, T10.15, T10.16, T10.17, T10.18, T10.19 | Modo sin conexión de solo lectura en la app móvil (D-73) |
| E4D.F | `funcionalidad/portafolio-barbero` | T10.20, T10.21, T10.22, T10.23, T10.24, T10.25, T10.26 | Portafolio de trabajos por barbero en API, app (barbero y cliente) y panel (D-74) |
| E4D.G | `funcionalidad/conoce-tu-cliente` | T10.27, T10.28, T10.29, T10.30, T10.31, T10.32, T10.33 | Paquete "Conoce a tu cliente" (D-82): marcas en la agenda, ficha del cliente con clave HMAC-SHA256, QR imprimible + `/b/:barberiaId` + deep link `barlis://barberias/:id`, y tablero para TV `/tablero` |
| E4D.H | `funcionalidad/pausar-cambiar-servicio` | T10.34, T10.35, T10.36, T10.37, T10.38, T10.39, T10.40, T10.41 | O4 «Visible para clientes» (pausar barbería con fecha de regreso informativa en `timestamptz`, cálculo único listo para S4) y O6 «Cambiar el servicio de una cita» (`CONFIRMADA`, concurrencia `FOR UPDATE`, RN-36, lista de espera y avisos) (D-83) |
| E4D.I | `funcionalidad/notificaciones-panel` | T10.42, T10.43, T10.44, T10.45, T10.46, T10.47, T10.48 | Notificaciones en el panel del propietario (O3, D-84): reutilización de `Notificacion` con `barberiaId`, frontera app/panel (D-10), emisores y tarea diaria, campana + página `/notificaciones` con sondeo 60 s visible y arreglo de prueba intermitente en app |
| E4D.J | `funcionalidad/correcciones-visibles` | T10.50, T10.51, T10.52 | Barlis Premium · Fase 1 A. Correcciones visibles en API, panel y apps |
| E4D.K | `funcionalidad/golpe-visual` | T10.53, T10.54 | Barlis Premium · Fase 1 B. Ticket, portada, catálogo, selección de barbero y agenda móvil |
| E4D.L | `funcionalidad/redes-sociales` | T10.55 | Redes profesionales de barberos, propietarios, barberías y Barlis |
| E4D.M | `funcionalidad/explorar-premium` | T10.56 | Barlis Premium · Explorar y su menú inferior |
| E4D.N | `funcionalidad/detalle-barberia-premium` | T10.57 | Barlis Premium · Detalle de barbería y menú unificado del cliente |
| E4D.O | `funcionalidad/seleccion-barbero-premium` | T10.58 | Barlis Premium · Selección de barbero y portafolio por servicio |
| E4D.P | `funcionalidad/premium-transversal` | T10.59, T10.60, T10.61, T10.62, T10.63 | Barlis Premium · Bienvenida adaptable, menú compartido y superficies que siguen el tema |
| E4D.Q | `funcionalidad/detalle-cita-premium` | T10.64, T10.65 | Barlis Premium · Detalle de cita con el estilo del ticket y Cita lista más simple |
| E4D.R | `funcionalidad/asesor-simulacion-automatica` | T10.66, T10.67, T10.68, T10.69, T10.70 | Asesor fase 1 (D-102): análisis sin límite visible con tope diario de 5, 6 simulaciones al mes, simulación automática del primer corte, consentimiento con fecha de corte, registro de costos y cámara con el texto de privacidad completo |
| E4D.S | `funcionalidad/presupuesto-ia-global` | T10.71 | Presupuesto mensual global de la IA: apaga primero la simulación automática y después el asesor, con un mensaje amable (pendiente) |
| E4D.T | `funcionalidad/escaneo-guiado` | T10.72, T10.73, T10.74, T10.75, T10.76, T10.77, T10.78, T10.79, T10.80, T10.81, T10.82, T10.83, T10.84, T10.85 | Asesor fase 2 (D-103): escaneo guiado con detección de rostro en el teléfono, control de luz sin guardar cuadros, plan B manual a los 20 s y `expo-camera` retirada |
| E4D.U | `funcionalidad/detalle-horario-resenas` | T10.86, T10.87 | Detalle de barbería · Horario agrupado y «Quiero este corte» en reseñas |
| E4D.V | `funcionalidad/hoy-barbero-premium` | T10.88, T10.89, T10.90, T10.91, T10.92, T10.93, T10.94, T10.95 | Barlis Premium · Hoy del barbero: resumen, línea de tiempo, citas por cerrar y acceso Agenda |
| E4D.W | `funcionalidad/cierre-cita-confirmaciones` | T10.96, T10.97, T10.98, T10.99, T10.100 | Cierre de cita y confirmaciones: límite de cambiar servicio, servicio realizado al completar y hoja de confirmación común (app y panel) |
| E4D.X | `funcionalidad/mis-trabajos-edicion` | T10.101, T10.102, T10.103 | Mis trabajos: vista, edición y selección (D-106) |
| E4D.Y | `funcionalidad/registrar-cita-pasos` | T10.104, T10.105, T10.106, T10.107, T10.108 | Registrar cita del barbero en pasos (D-107) |
| E4D.Z | `funcionalidad/agenda-lista` | T10.109, T10.110, T10.111, T10.112 | Agenda en lista, por horas, en lugar de la línea de tiempo (D-108) |
| E4D.AA | `funcionalidad/enlace-barbero` | T10.113, T10.114, T10.115, T10.116, T10.117 | Enlace y QR propios del barbero desde Personal y la app, con entrada directa a la reserva (D-109) |
| E4D.AB | `funcionalidad/reserva-premium-pasos-3-4` | T10.118, T10.119, T10.120, T10.121, T10.122, T10.123, T10.124 | Reserva Premium (pasos 3 y 4) de la app cliente: disponibilidad por día con libres/cerrado/primerInicio, «Lo más pronto», puntos de disponibilidad, Resumen en ticket y «Cambiar» (D-110) |
| E4D.AC | `funcionalidad/pulido-teclado-barra-estado` | T10.125, T10.126, T10.127 | Pulido transversal de la app: teclado sin tapar campos con `react-native-keyboard-controller` y `FondoBarraEstado` en pantallas con desplazamiento (D-111) |
| E4D.AD | `funcionalidad/cruces-cliente-fecha-hora` | T10.128, T10.129, T10.130, T10.131, T10.132, T10.133 | Cruces propios del cliente en Fecha y hora (`considerarMisCitas=true`, chip/día «Tu cita», `CRUCE_DEL_CLIENTE`), navegación atómica en «Ver mi cita», conservación de hora al cambiar desde el Resumen y «Cambiar barbero» en el detalle de cita (D-112) |
| E4D.AE | `funcionalidad/agenda-barbero-premium` | T10.134, T10.135, T10.136, T10.137, T10.138, T10.142, T10.139, T10.141, T10.140, T10.143 | Agenda del barbero Premium (D-113): permiso multi-día, no repetir bloqueos (`BLOQUEO_REPETIDO`) y aviso `rangoLocal` en API; Cierres multi-día en el panel; `FranjaDia`, Semana con navegación ±12, Bloquear (por horas, «Lo que queda de hoy», día completo y varios días con `CalendarioRango`), acceso desde Perfil del barbero a Mi disponibilidad y Editar mi día |
| E4D.AF | `funcionalidad/perfil-bandeja-premium` | T10.144, T10.145, T10.146, T10.147, T10.148, T10.149, T10.150, T10.151, T10.152 | Perfil y bandeja Premium en la app móvil (D-114): `EncabezadoPantalla`, Perfil abierto con tarjeta de rol y cuadrícula de accesos, Bandeja, Avisos con permiso del sistema, Editar perfil, Contraseña, Favoritas (`portadaRecta`), Lista de espera, Invitaciones, Cambiar rol atómico, Ayuda por rol y cierre |
| E4D.AG | `funcionalidad/bienvenida-explorar-invitado` | T10.153, T10.154, T10.155, T10.156, T10.157, T10.158 | Bienvenida final y «Explorar sin cuenta» (D-115): lectura pública sin sesión en la API (`autenticarOpcional`, límites por IP), Bienvenida con un solo botón rojo, velo de barra de estado y `colorBordeSecundario`, modo invitado con `HojaPedirCuenta`, destino pendiente y pila atómica al entrar con cuenta |
| E4D.AN | `funcionalidad/detalle-barberia-comparar` | T10.183 a T10.186 | Detalle de barbería: comparar y reservar (D-122): fila de servicio única, servicio elegido en la barra, asesor debajo de la lista, WhatsApp redondo y un solo acento |
| E4D.AO | `funcionalidad/barberos-comparar` | T10.187 a T10.191 | Barberos: comparar y elegir (D-123): próximo turno y especialidad por barbero, fila nueva, calificación 0/1/2/3 reseñas y barbero elegido en la barra de Reservar |
| E4D.AP | `funcionalidad/horario-primer-turno` | T10.192 a T10.195 | Horario: saber cuándo ir y reservar ese turno (D-124): tabla de la semana con hoy en su fila y su horario real, primer turno, «Reservar ese turno» y toque en toda la tarjeta de barbero |
| E4D.AQ | `funcionalidad/resenas-reservar` | T10.196 a T10.199 | Reseñas que llevan a reservar (D-125): resumen con distribución, filtro por barbero, fila con fecha relativa y «Reservar este corte» en cada reseña y menú de tu reseña (editar y eliminar) |
| E4D.AR | `funcionalidad/avisos-claros` | T10.200 a T10.204 | Avisos que no se repiten y dicen lo importante (D-126): sin pago no hay aviso, textos con barbería y día completo, recordatorios por zona, un aviso por cita en la bandeja y bandeja uniforme de cliente y barbero |
| E4D.AS | `funcionalidad/camara-asesor` | T10.205 a T10.209 | Cámara del asesor: una sola guía y fotos que sirven (D-127): encabezado con salida clara y sin menú, guías fijas que coinciden con las reglas, un solo botón y textos con línea de apoyo |
| E4D.AT | `funcionalidad/corte-ideal` | T10.210 a T10.215 | Tu corte ideal: una opción clara y qué decirle al barbero (D-128): lista con una sola opción abierta, fichas de corte en la API, imagen en un mismo marco, límites claros y la indicación en las notas de la cita |
| E4D.AU | `funcionalidad/analizando-estilo` | T10.216 a T10.222 | «Analizando tu estilo» (D-129): pantalla completa con la foto y los puntos del rostro, cancelar de verdad en la API, 45 s en la app, topes de intentos y error con reintento sin repetir las fotos |
| E4D.AV | `funcionalidad/diccionario-cortes` | T10.223 a T10.228 | Diccionario de cortes v2 y prueba real (D-130): el diccionario en la API, análisis que respeta el largo de hoy, simulación por plantilla y comando local de evaluación. **Entrega siguiente:** unificar los nombres que ve la app («Fade clásico») con los del diccionario («Fade medio») y decidir con las pruebas si los cortes de flequillo se simulan de frente |
| E4D.AW | `funcionalidad/cortes-completos` | T10.229 a T10.237 | Los 111 cortes en la app y el panel (D-131): lista única, asesor con lo que ofrecen las barberías, foto según el corte y selectores con buscador. **Pendiente:** T10.237, aviso de foto de lado demasiado girada |
| E4D.AX | `funcionalidad/semilla-completa` | T10.238 a T10.245 | Semilla completa para probar todo el sistema (D-132): 9 barberías, fechas relativas a hoy, cuentas por caso, tareas automáticas sin avalancha y guía `docs/semilla-demo.md` |
| E4D.AY | `funcionalidad/simulacion-fiel` | T10.246 a T10.251 | Simulación fiel a la persona (D-133): diccionario 2.6, reglas del análisis, comparación de modelos en `evaluar:cortes`, fotos a 1024 px y recorte a cabeza y hombros. **Pendiente:** elegir el modelo y el razonamiento de la imagen tras la comparación |
| E4D.AZ | `funcionalidad/cambio-que-se-nota` | T10.252 a T10.257 | Un cambio que se nota (D-134): el análisis mira primero el corte que ya se lleva y la API descarta lo que casi no cambia, diccionario 2.7 y flechas del deslizador en modo oscuro. **Pendiente:** la prueba real con `evaluar:cortes` antes de fusionar la API |
| E4D.BA | `funcionalidad/donde-hacertelo` | T10.258 a T10.264 | Dónde hacértelo (D-135): barberías por cercanía con distancia, avisos de lejanía y de única opción, tarjeta que dice qué son las fotos y deja conocer la barbería, y precios sin decimales cuando son exactos |
| E4D.BC | `funcionalidad/laton-en-su-sitio` | T10.265 a T10.268 | El latón en su sitio (D-137): el latón marca solo lo especial de cada pantalla y lo seleccionado va en tinta también en modo claro; cambio solo visual en la app | — |
| E4D.BD | `funcionalidad/perfil-con-vida` | T10.269 a T10.274 | Perfil con vida (D-138): cabecera compacta sin rojo, última visita con «Reservar de nuevo», accesos con sus datos, Cuenta más corta y bloque final; cambio solo en la app | — |
| E4D.BB | `funcionalidad/fotos-del-asesor` | T10.282 a T10.286 | Fotos del asesor (D-136): silueta de perfil en las dos cámaras con giro máximo en selfie, instrucciones la primera vez, estado de cada foto en la revisión y la foto de lado en «Analizando» | — |
| E4D.BE | `funcionalidad/tu-cuenta` | T10.275 a T10.281 | Tu cuenta (D-139): celular escrito como 09… en todos lados, Contraseña y Eliminar según cómo entra la cuenta y cambio de correo con enlace propio | — |
| E4D.BF | `tarea/T10.287-pruebas-ligeras` | T10.287 | Pruebas con menos memoria y sin cuelgues: dos procesos fuera del CI, temporizadores de TanStack Query borrados al terminar y límite de tiempo en cada paso de `verificar.sh`; sin cambios de producto | — |
| E4D.BG | `funcionalidad/cliente-sin-fallos` | T10.288 a T10.299 | Cliente sin fallos (D-140): buscador por servicios, botones que responden y avisan, tiempos límite, sesión que no se cierra por fallos, ubicación rápida, sin dobles toques y favoritas en orden | — |
| E4D.BH | `funcionalidad/estados-que-se-leen` | T10.300 a T10.304 | Estados que se leen (D-141): sin aviso falso de dos personas, interruptor propio, paso Barbero claro, botón apagado en gris y «Cambiar de barbero» con disponibilidad; cambio solo en la app | — |
| E4D.BI | `funcionalidad/carga-y-movimiento` | T10.305 a T10.308 | Carga y movimiento (D-142): barbería al instante, listas sin parpadeo, fila de Contraseña fija, un solo movimiento y hojas que se cierran desde el asa; cambio solo en la app | — |
| E4D.BJ | `funcionalidad/lo-que-toca-hacer` | T10.309, T10.310 y T10.312 | Lo que toca hacer (D-143): pagar el anticipo como acción principal, cambiar servicio sin sorpresas, servicios por precio y Ver todas sin conexión; cambio solo en la app | — |
| E4D.BK | `funcionalidad/cerca-y-libre` | T10.313 a T10.318 | Cerca y libre (D-144): filtros que se suman, orden recomendado, hora libre de mañana, fila y hoja de filtros, aceptación vigente del anticipo y pantallas sin destello | — |
| E4D.BL | `funcionalidad/reserva-sin-dudas` | T10.319 a T10.322 | Reserva sin dudas (D-145): días que distinguen «No está» de «Cerrado», «N libres», horas claras y un resumen que avisa del plazo y de la distancia | — |
| E4D.BM | `funcionalidad/claro-antes-de-confirmar` | T10.323 a T10.326 | Todo claro antes de confirmar (D-146): anticipo visible antes de reservar, cambiar servicio y hora a la vez y fotos de servicios sin repetir | E4D.BL |
| E4D.BN | `funcionalidad/acceso-panel` | T10.327 a T10.330 | Acceso del panel (D-147): marco dividido compartido con `colorBordeSecundario`, Iniciar sesión y Crear cuenta alineados a la app con requisitos vivos y regreso tras sesión perdida por estado interno del router; cambio solo en panel y docs | E4D.BM |
| E4D.BO | `funcionalidad/ci-ligero` | T10.331 | CI ligero (D-148): quitar `push` a `main`, agregar `workflow_dispatch` y `schedule` semanal escalonado (09:07/09:17/09:27 UTC), PR solo de documentación sin `npm ci` usando la versión exacta de Prettier de `package.json`, y regla de un solo push por entrega o retoque | E4D.BN |
| E4D.BP | `funcionalidad/sesion-segura` | T10.332 a T10.335 | Sesión segura (D-149): `sesionId`/`cliente`/`iniciadaEn` en `TokenRenovacion`, verificación inmediata de `sid`, cookie `HttpOnly` en `/autenticacion/panel/*` (12 h / 7 d, `Origin`, gracia 30 s, reutilización y bloqueo `FOR UPDATE`), inactividad 12 h y coordinación entre pestañas en el panel, y cierre de sesiones tras cambiar o restablecer contraseña en panel y app | E4D.BO |
| E4D.BQ | `funcionalidad/seguridad-panel-sesiones` | pendiente | Pendiente (D-149): política de contenido (CSP), lista de sesiones activas y reautenticación en acciones delicadas | E4D.BP |
| E4D.BR | `funcionalidad/dueno-barbero` | T10.336 a T10.339 | Dueño que también corta (D-150): `PROPIETARIO` con `PerfilBarbero` opcional (`tambienAtiende`, `atiende`, portafolio propio, `?perfil=barbero`, `actividad-barberos` con pausas, app con `barberoId` obligatorio y panel en Registrar barbería y Equipo) | E4D.BP |
| E4D.BS | `funcionalidad/registro-sin-tropiezos` | T10.340 a T10.343 | Registro sin tropiezos (D-151): 4 plantillas de correo Barlis con logo PNG inline, `latitud`/`longitud` y `telefonoPropietario` en `POST /barberias`, verificación fluida (saludo con nombre, 60 s, 10 min, `BroadcastChannel` y «Corregirlo»), camino directo del dueño nuevo en el panel (`/completar-perfil`, `/sin-acceso`, `/registrar-barberia`), foco neutro en campos, ejemplo `09XXXXXXXX` y aviso de despublicación en Equipo | E4D.BR |
| E4D.BT | `funcionalidad/configurar-publicar` | T10.344 a T10.347 | Configurar y publicar (D-152): requisitos y guía de publicación, destinos precisos y mejoras en registro y verificación | E4D.BS |
| E4D.AM | `funcionalidad/historial-premium` | T10.181, T10.182 | Historial con precio y acciones claras (D-121): precio en las completadas, estrella en «Califica tu visita», acciones repartidas izquierda y derecha y estado solo con el filtro «Todas» |
| E4D.AL | `funcionalidad/mis-citas-premium` | T10.177, T10.178, T10.179, T10.180 | Mis citas premium y un solo sistema de estados (D-120): `tonoEstadoCita` como única fuente (con tono `aviso`), tarjeta destacada con solo la flecha, etiqueta roja solo para hoy y mañana, día completo en la fecha, secciones «Ese mismo día» y «Más adelante», «Reservar otra cita», «Reservar de nuevo» en Historial y recarga solo al deslizar |
| E4D.AK | `funcionalidad/detalle-cita-premium` | T10.173, T10.174, T10.175, T10.176 | Detalle de cita con un solo acento (D-119): botones `tinta`, `textoNeutro` y `textoTinta`, barra con un solo botón relleno, ticket con fecha completa y sello en tinta, fila de pago con anticipo y foto de referencia con visor propio |
| E4D.AJ | `funcionalidad/explorar-premium` | T10.167, T10.168, T10.169, T10.170, T10.171, T10.172 | Explorar con un solo acento (D-118): `abreEn` y orden por abiertas en `GET /barberias`, rojo como único acento, filtro «Todo», línea y estado de las tarjetas y distancia sin preguntar |
| E4D.AI | `funcionalidad/acceso-consistente` | T10.164, T10.165, T10.166 | Iniciar sesión y acceso consistente (D-117): encabezado premium en todo el acceso, `EnlaceFormulario`, contraseña y teclado de Iniciar sesión, Google cancelado sin aviso, correo sin autocorrector y reintento si el perfil falla tras Google desde la hoja |
| E4D.AH | `funcionalidad/registro-sin-friccion` | T10.159, T10.160, T10.161, T10.162, T10.163 | Registro sin fricción y teléfono en la primera cita (D-116): `TELEFONO_REQUERIDO` en `POST /citas`, Registro sin teléfono ni Google, hoja del invitado con Google y atrás a la Bienvenida, requisitos de contraseña, casilla de términos y enlace de dos tonos compartidos, «Completa tu perfil» solo si falta algo, «¿Cómo usarás Barlis?» al entrar y teléfono en el Resumen |

| ID | Tarea | Códigos | Rama | Depende | Estado |
| --- | --- | --- | --- | --- | --- |
| T10.1 | API: hoja de ruta 4D y ganancias del barbero en `GET /barberias/:id/agenda` (`completadas` e `ingresos` por día local y total del rango, ampliando `sumarIngresos` con filtro opcional por `perfilBarberoId`) | AGE-01, AGE-02, RN-37, RN-38, D-41 | `feat/fase-1a-ganancias-api` | T9.8 | hecha |
| T10.2 | API: promedio de reseñas por barbero en `GET /barberias/:id/barberos` (`calificacionPromedio` y `totalResenas` en un solo `groupBy` con `oculta = false`, sin N+1) y copia del contrato a `frontend/` y `web/` | BUS-07, D-57 | `feat/fase-1a-resenas-barbero-api` | T10.1 | hecha |
| T10.3 | App barbero: ganancias del día en Hoy (`"Hoy: 6 cortes · $30.00"`) y total de la semana en Tu semana junto a "Por atender" | AGE-01, AGE-02, RN-37 | `feat/fase-1a-ganancias-app` | T10.2 | hecha |
| T10.4 | App barbero: pausa rápida en Hoy (15, 30 o 60 min desde ahora en bloques de 15 min, aviso si sale de jornada, choque `HORARIO_OCUPADO`, vibración y aviso breve) | AGE-08, RN-10, RN-26, D-42 | `feat/fase-1a-pausa-rapida` | T10.3 | hecha |
| T10.5 | App cliente: promedio de reseñas por barbero (`"★ 4.8 (12)"` o `"Nuevo"`) en Elegir barbero y en el detalle de barbería | BUS-07, RES-02, D-57 | `feat/fase-1a-resenas-barbero-app` | T10.2 | hecha |
| T10.6 | App cliente: cuenta regresiva precisa en Explorar (sin redondeo hacia arriba, actualización cada minuto mientras está visible y al volver al primer plano) y actualización en Mis citas | RES-07, D-59 | `feat/fase-1a-cuenta-regresiva` | T10.5 | hecha |
| T10.7 | API y app: recordatorio periódico "Ya te toca cortarte" para clientes sin visita reciente (consentimiento LOPDP con hasta 2 intentos, preferencia `volver`, tarea `recordar-volver` y apertura de Reservar de nuevo) | NOT-07, D-54, D-55, D-59, D-68 a D-70 | `feat/fase-1b-ya-te-toca` | E4D.A | hecha |
| T10.8 | API y panel: listado de clientes que no vuelven (`GET /barberias/:id/clientes/inactivos` con orden `recientes`/`mas_dias`), aviso en Resumen y seguimiento por WhatsApp | ADM-11, PNL-02, D-69 | `feat/fase-1b-clientes-inactivos` | T10.7 | hecha |
| T10.9 | API: reprogramar cita (`PATCH /citas/:id/reprogramar`), `excluirCitaId` en disponibilidad, concurrencia, auditoría `CITA_REPROGRAMADA`, avisos y copia del contrato | RES-11, RN-04, RN-13, RN-26, D-71 | `feat/fase-1c-reprogramar-api` | E4D.A | hecha |
| T10.10 | App cliente: «Cambiar hora» en el detalle de cita, Fecha y hora en modo reprogramar con cambio de barbero y confirmación «antes → después» (con aviso si la hora nueva ya no es cancelable) | RES-11, D-71 | `feat/fase-1c-reprogramar-app` | T10.9 | hecha |
| T10.11 | App cliente: botón «Guardar en mi galería» en el resultado de Pruébatelo con `expo-media-library` (permiso solo escritura pedido al tocar, aviso corto si lo niega y borrado del temporal) | IA-10, RN-27, D-36, D-72 | `feat/pruebatelo-galeria` | T5.13 | hecha |
| T10.12 | App cliente: preseleccionar la simulación de Pruébatelo como foto de referencia en el resumen de reserva mediante almacén en memoria (con Cambiar, Quitar y limpieza al terminar o salir del flujo) | IA-10, RES-14, RN-27, RN-31, D-72 | `feat/pruebatelo-foto-referencia` | T10.11 | hecha |
| T10.13 | App cliente: pruebas de guardar en galería (permiso concedido/denegado), preselección en resumen, cambiar, quitar y limpieza al salir del flujo | IA-10, RES-14, RN-27, D-72 | `test/pruebatelo-guardar` | T10.12 | hecha |
| T10.14 | App: persistencia de caché de TanStack Query por `usuarioId` sobre `expo-file-system` (`maxAge` 7 días, `buster`, lista exacta D-73, `gcTime >= maxAge`, sanitización pura sin URLs firmadas ni teléfonos de clientes y borrado al cerrar sesión / cambiar cuenta) | AUT-03, RN-27, RN-31, SEG-04, SEG-13, D-73 | `feat/sin-conexion-persistencia` | E4D.D | hecha |
| T10.15 | App: arranque sin conexión en `ProveedorSesion` con perfil y membresía guardados, pausa de consultas offline y renovación previa antes de refrescar al volver la red | AUT-04, HU-AUT-02, D-02, D-73 | `feat/sin-conexion-arranque` | T10.14 | hecha |
| T10.16 | App: estado de conexión único (`onlineManager` + sondeo `/api/v1/salud` cada 30 s solo en primer plano y al volver con `AppState`), banda "Sin conexión · datos de las HH:MM" y acciones deshabilitadas sin red | RES-07, RES-09, AGE-01, AGE-02, D-73 | `feat/sin-conexion-banda` | T10.15 | hecha |
| T10.17 | App barbero: precargar agenda de mañana (`prefetchQuery`) cuando Hoy carga con conexión | AGE-01, D-73 | `feat/sin-conexion-precarga-manana` | T10.16 | hecha |
| T10.18 | App: `expo-image` con `cachePolicy="disk"` en imágenes públicas y sin caché en disco (`memory`/`none`) en imágenes privadas | RN-27, RN-31, SEG-13, D-73 | `feat/sin-conexion-imagenes` | T10.17 | hecha |
| T10.19 | App: pruebas de modo sin conexión (lista exacta, sanitización, borrado por cuenta/sesión, arranque sin red, recuperación con `/salud`, banda y acciones deshabilitadas) | D-73 | `test/sin-conexion` | T10.18 | hecha |
| T10.20 | API (`docs/`): decisión D-74, especificación `portafolio.md`, error `LIMITE_PORTAFOLIO` (409), párrafo de portafolio de terceros en `legal-lopdp.md` y hoja de ruta `E4D.F` | BUS-07, IA-04, RNF-22, D-74 | `docs/portafolio-barbero` | E4D.E | hecha |
| T10.21 | API: modelo `FotoPortafolio` con migración e índice `(barberiaId, estilo, creadaEn)`, endpoints POST/GET/DELETE de portafolio (consentimiento `"true"`, bloqueo `FOR UPDATE` límite 30, `sharp` sin EXIF/XMP, auditoría y borrado de archivo), limpieza en `DELETE /usuarios/yo`, OpenAPI, Bruno y README | SEG-04, SEG-13, SEG-14, D-56, D-74 | `feat/portafolio-api` | T10.20 | hecha |
| T10.22 | API: hasta 3 fotos del estilo en `GET /asesor-estilo/barberias`, `?estilo=` con `cantidadTrabajosEstilo`, `totalTrabajos`, miniaturas y orden estable en `GET /barberias/:id/barberos`, contrato común y copia a `frontend/` y `web/` | BUS-07, RES-02, IA-04, D-48, D-49, D-74 | `feat/portafolio-integracion-api` | T10.21 | hecha |
| T10.23 | API: pruebas de portafolio (permisos, consentimiento exacto, límite de 30 con concurrencia, visibilidad publicada/membresía inactiva, borrado de archivo y fallo en almacén, eliminar cuenta, "Dónde hacértelo" y orden con/sin `?estilo=`) | SEG-04, SEG-13, D-56, D-74 | `test/portafolio-api` | T10.22 | hecha |
| T10.24 | App barbero: Perfil → "Mis trabajos" (cuadrícula, contador "N de 30", cámara/galería con `expo-image-picker`, chips de estilo, descripción opcional, casilla de consentimiento con recomendación sin rostro, borrado con confirmación, `cachePolicy="disk"`, deshabilitado sin red y fuera de caché D-73) | D-73, D-74 | `feat/portafolio-barbero-app` | T10.22 | hecha |
| T10.25 | App cliente: "Trabajos (N)" y galería con filtro por estilo en detalle de barbería, miniaturas y "N trabajos de <estilo>" en elegir barbero, hasta 3 fotos en "Dónde hacértelo", pruebas completas y verificación de exclusión en caché D-73 | BUS-07, RES-02, IA-04, D-73, D-74 | `feat/portafolio-cliente-app` | T10.24 | hecha |
| T10.26 | Panel: pestaña "Trabajos" en detalle del barbero (`/equipo/:membresiaId`) con cuadrícula, filtro por estilo, fecha de subida y respaldo "Consentimiento confirmado por <barbero> el <fecha>", borrado con confirmación y pruebas | ADM-04, D-74 | `feat/portafolio-panel` | T10.22 | hecha |
| T10.27 | API (`docs/`): decisión D-82, actualización de `retencion.md`, `panel-2.md`, `pantallas.md` y hoja de ruta `E4D.G` (incluye clave HMAC-SHA256, riesgo aceptado del tablero TV, gastos solo `APROBADO` y pendiente Android App Links) | ADM-11, AGE-01, PNL-01, D-82 | `tarea/conoce-tu-cliente-t1` | E4D.F | hecha |
| T10.28 | API, app y panel (`contrato.ts`): `SECRETO_CLAVE_CLIENTE` (HMAC-SHA256 en clientes sin cuenta, también en `/clientes/inactivos`), `marcaCliente` y `cliente.clave` en agenda/detalle sin N+1, `GET /barberias/:id/clientes/:clave` (solo P, 404 ajeno, sin correo, solo pagos `APROBADO`), `formatearNombreCorto` (D-57), OpenAPI y Bruno | ADM-11, AGE-01, RN-37, SEG-04, D-57, D-69, D-82 | `tarea/conoce-tu-cliente-t2` | T10.27 | hecha |
| T10.29 | API: pruebas de marcas (reglas, prioridad, D-69, aislamiento por barbería, sin N+1), ficha del cliente (404 ajeno/sin historial, 403 barbero, sin correo, solo pagos `APROBADO`) y no reversibilidad de clave HMAC sin secreto | ADM-11, AGE-01, SEG-04, D-82 | `tarea/conoce-tu-cliente-t3` | T10.28 | hecha |
| T10.30 | App (`frontend/`): chips de `marcaCliente` en Hoy, Semana y detalle del barbero (`Ausencias` con tokens de advertencia, nunca rojo principal) y deep link `barlis://barberias/:id` con retorno tras inicio de sesión; pruebas | AGE-01, AGE-02, BUS-05, D-26, D-82 | `tarea/conoce-tu-cliente-t4` | T10.28 | hecha |
| T10.31 | Panel (`web/`): chips de `marcaCliente` en Agenda y Detalle de cita, pantalla Ficha del cliente (`/clientes/:clave`) abierta desde cita y `/clientes-inactivos` (sin correo ni CSV) y pruebas | ADM-11, PNL-01, PNL-02, D-82 | `tarea/conoce-tu-cliente-t5` | T10.28 | hecha |
| T10.32 | Panel (`web/`): tarjeta "Comparte tu barbería" en `/barberia` con `qrcode` (copiar enlace + descargar PNG), página pública `/b/:barberiaId` sin datos ni llamadas a la API (DERCAS, `VITE_URL_GOOGLE_PLAY`) y pruebas | ADM-01, PNL-01, D-79, D-82 | `tarea/conoce-tu-cliente-t6` | T10.28 | hecha |
| T10.33 | Panel (`web/`): Tablero para TV (`/tablero`, solo P, pantalla completa siempre oscura, sin navegación salvo "Salir del modo TV" → `/agenda`, citas activas de hoy por barbero en formato D-57 sin teléfonos/notas/marcas, auto-refresco 30 s, cortes de red y Wake Lock) y pruebas | AGE-01, PNL-01, D-57, D-82 | `tarea/conoce-tu-cliente-t7` | T10.28 | hecha |
| T10.34 | API (`docs/`): decisión D-83, reglas RN-PAU/RN-CS y RN-NOT-D, errores `BARBERIA_PAUSADA` y `ANTICIPO_SUPERA_PRECIO`, especificaciones (`administracion`, `busqueda`, `reservas`, `notificaciones`, `panel-2`) y hoja de ruta `E4D.H` | ADM-01, BUS-05, RES-09, RN-13, RN-36, D-83 | `tarea/pausar-cambiar-servicio-t1` | E4D.G | hecha |
| T10.35 | API: O4 (`visibleParaClientes`, `fechaRegresoEn` `timestamptz(3)` + CHECK, cálculo único en `publicacion.ts`, `PATCH /barberias/:id/visibilidad`, integración en `barberias`, `reservas`, `asesor`, `notificaciones`, `administracion` y tareas), OpenAPI, Bruno, contrato en 3 repos y pruebas | ADM-01, BUS-01, BUS-05, BUS-09, RN-PAU-A, RN-PAU-B, D-83 | `tarea/pausar-cambiar-servicio-t2` | T10.34 | hecha |
| T10.36 | API: O6 (`PATCH /citas/:id/servicio` solo `CONFIRMADA`, `FOR UPDATE` + `ex_citas_barbero_sin_cruce`, RN-13 cliente vs personal antes de cerrar, `ANTICIPO_SUPERA_PRECIO` RN-36, auditoría `CITA_SERVICIO_CAMBIADO`, disparo de lista de espera y aviso `CITA_SERVICIO_CAMBIADO`), OpenAPI, Bruno, README y contrato en 3 repos | RES-09, RN-02, RN-03, RN-13, RN-23, RN-36, RN-CS-A, RN-CS-B, D-83 | `tarea/pausar-cambiar-servicio-t3` | T10.35 | hecha |
| T10.37 | API: pruebas completas de O6 (límite exacto RN-13, servicio no ofrecido, choque y concurrencia, anticipo > nuevo precio, personal fuera de plazo e iniciada, `PENDIENTE` y estados finales → `TRANSICION_INVALIDA`, otra barbería/barbero → 404, acortar duración + `ofrecerHorariosLiberados`, notas/foto y avisos) | RN-02, RN-03, RN-04, RN-13, RN-16, RN-23, RN-36, D-83 | `tarea/pausar-cambiar-servicio-t4` | T10.36 | hecha |
| T10.38 | Panel (`web/`): O4 interruptor «Visible para clientes» en `/barberia` con diálogo de confirmación (conteo de citas activas hasta `fechaRegresoEn` o próximos 30 días, aclaración de que no se cancelan y fecha opcional en `timestamptz`), aviso «Tu barbería sigue pausada» con reactivar en `/resumen` y pruebas | ADM-01, PNL-02, RN-PAU-A, RN-PAU-B, D-83 | `tarea/pausar-cambiar-servicio-t5` | T10.35 | hecha |
| T10.39 | Panel (`web/`): O6 «Cambiar servicio» en el detalle de cita (`/agenda/citas/:id/cambiar-servicio`) para citas `CONFIRMADA` listando servicios activos del barbero con precio y duración, errores claros y pruebas | ADM-08, RN-CS-A, RN-CS-B, D-83 | `tarea/pausar-cambiar-servicio-t6` | T10.36 | hecha |
| T10.40 | App (`frontend/`): O4 «Cerrada temporalmente» (y fecha de regreso) en Detalle de barbería y Favoritas sin reservar, textos de `BARBERIA_PAUSADA` y `ANTICIPO_SUPERA_PRECIO`, soporte push `CITA_SERVICIO_CAMBIADO` y pruebas | BUS-05, BUS-09, NOT-02, RN-PAU-B, D-83 | `tarea/pausar-cambiar-servicio-t7` | T10.36 | hecha |
| T10.41 | App (`frontend/`): O6 «Cambiar servicio» en detalle de cita del cliente (dentro de plazo, servicios del barbero con precio y duración, aviso si no cabe con botón a Reprogramar) y en detalle de cita del barbero (antes de cerrar), y pruebas | RES-09, RES-11, AGE-04, RN-CS-A, RN-CS-B, D-83 | `tarea/pausar-cambiar-servicio-t8` | T10.40 | hecha |
| T10.42 | API (`docs/`): decisión D-84, especificación en `notificaciones.md` y `panel-2.md`, `RN-NOT-E` en `reglas.md`, `pantallas.md` y hoja de ruta `E4D.I` (incluye pendiente Web Push del panel) | AUT-09, NOT-02, RN-NOT-E, D-10, D-84 | `tarea/notificaciones-panel-t1` | E4D.H | hecha |
| T10.43 | API: `Notificacion.barberiaId` (migración, backfill e índices), endpoints `/barberias/:id/notificaciones` (`GET`, `PATCH /:notificacionId/leida`, `PATCH /leidas`), frontera `barberiaId: null` en bandeja de app y `/usuarios/yo`, contrato sincronizado en 3 repos, OpenAPI, Bruno y README | AUT-09, RN-NOT-C, RN-NOT-E, D-10, D-54, D-84 | `tarea/notificaciones-panel-t2` | T10.42 | hecha |
| T10.44 | API: emisores del propietario (`BLOQUEO_POR_APROBAR` push + panel; solo panel sin push para `BLOQUEO_CREADO`, `CITA_CANCELADA` ≤ 24 h cliente o `< 2 h` barbero, `CITA_SERVICIO_CAMBIADO` cliente, `NUEVA_RESENA` y `RESENA_REPORTADA` otros propietarios) y trabajo periódico `avisar-operacion-panel` (`CITAS_SIN_CERRAR` de ayer y `BARBERIA_PAUSADA`) | NOT-02, RN-13, RN-20, RN-NOT-B, RN-NOT-D, D-57, D-80, D-83, D-84 | `tarea/notificaciones-panel-t3` | T10.43 | hecha |
| T10.45 | API: pruebas completas de bandeja del panel (aislamiento entre barberías 404, rol 403, frontera app/panel y propietario-barbero sin duplicados, contador, marcar uno/todos, privacidad D-57 y `avisarOperacionPanel()` con reloj fijo) | AUT-09, SEG-04, RN-NOT-E, D-10, D-57, D-84 | `tarea/notificaciones-panel-t4` | T10.44 | hecha |
| T10.46 | Panel (`web/`): campana con contador en barra lateral y cabecera móvil, página `/notificaciones` (Hoy/Esta semana/Anteriores en zona horaria de la barbería, marcar uno/todos, paginación, enlaces O3, cambio al cambiar barbería AUT-09), consulta periódica 60 s solo con pestaña visible y pruebas | AUT-09, PNL-01, D-84 | `tarea/notificaciones-panel-t5` | T10.43 | hecha |
| T10.47 | App (`frontend/`): estabilizar prueba intermitente `"T8.26: mientras POST /citas sigue en curso…"` en `pruebas/reserva-confirmar.prueba.tsx` esperando el estado `disabled` con `waitFor` | RES-06, D-26 | `tarea/notificaciones-panel-t6` | E4D.H | hecha |
| T10.48 | App (`frontend/`): al tocar push `BLOQUEO_POR_APROBAR` sin `EXPO_PUBLIC_URL_PANEL`, mostrar el aviso existente de gestión en el panel web en vez de silencio o pantalla rota, y pruebas | D-10, D-80, D-84 | `tarea/notificaciones-panel-t7` | T10.43 | hecha |
| T10.49 | Panel: contraste de enlaces en tarjetas y accesibilidad de contadores (PR panel #50) | D-26, WCAG 1.4.3 | `fix/contraste-enlaces-panel` | T8.77 | hecha |
| T10.50 | API: plantilla de pagos simulados, textos de avisos nuevos y portafolio de demostración con fotos disponibles | PAG-04, NOT-02, D-74, D-97 | `tarea/correcciones-visibles-api` | E5.H | hecha |
| T10.51 | Panel: acceso, gestión de barbería, agenda, controles, navegación, tema y bandeja | ADM-01, AUT-02, PNL-01, NOT-02 | `tarea/correcciones-visibles-panel` | E5.H | hecha |
| T10.52 | App: bandeja, detalle, reserva, asesor, anticipo y agenda del barbero | BUS-05, RES-06, NOT-02, AGE-01, AGE-02, IA-05 | `tarea/correcciones-visibles-app` | T10.50 | hecha |
| T10.53 | API y contrato: miniatura de servicio con visibilidad compartida D-74, pruebas y decisión D-99 | BUS-06, D-74, D-99 | `tarea/golpe-visual-servicios` | E4D.J | hecha |
| T10.54 | App: ticket, portada, tarjetas con foto, Hoy y movimiento accesible | BUS-05, BUS-06, BUS-07, RES-06, AGE-01, D-26, D-99 | `tarea/golpe-visual-app` | T10.53 | hecha |
| T10.55 | API, app y panel: editar y mostrar redes sociales profesionales y oficiales | AUT-09, ADM-01, BUS-05, BUS-07, D-74, D-79 | `tarea/redes-sociales` | E4D.F, T7.9 | hecha |
| T10.56 | App: rediseñar Explorar y su menú inferior según la referencia visual, con boleto, filtros, asesor y portadas en ambos temas. Aprobada tras la validación en un Android físico. | BUS-01 a BUS-04, BUS-09, NOT-02, RES-07, D-26 | `tarea/explorar-premium` | T8.20, T10.54 | hecha |
| T10.57 | App: rediseñar el detalle público de barbería y compartir el menú aprobado de Explorar entre las cuatro pestañas del cliente. Validada en Android físico e integrada en el PR móvil #79. | BUS-05 a BUS-10, D-26 | `funcionalidad/detalle-barberia-premium` | T10.56 | hecha |
| T10.58 | API y app: mostrar primero los trabajos relacionados con el servicio elegido en el carrusel de barberos. Diseño y prioridad de las fotos validados en Android físico. | BUS-07, RES-02, D-49, D-74 | `funcionalidad/seleccion-barbero-premium` | T10.57 | hecha |
| T10.59 | App: portada flexible en Bienvenida, degradado temático y desplazamiento en pantallas pequeñas. | AUT-01, AUT-02, D-100 | `tarea/premium-transversal-t10-59` | E4D.O | hecha |
| T10.60 | App: menú flotante compartido por cliente y barbero, margen medido y etiquetas legibles con letra ampliada. | BUS-01, AGE-01, D-100 | `tarea/premium-transversal-t10-60` | T10.59 | hecha |
| T10.61 | App: tarjetas, tickets y controles según el tema, con excepciones de contraste documentadas. | RES-06, RES-07, D-100 | `tarea/premium-transversal-t10-61` | T10.60 | hecha |
| T10.62 | App: solo la cámara del Asesor va en oscuro, con su menú flotante y la barra de estado; el resto del flujo sigue el tema y el latón en claro cumple contraste. | D-100 | `tarea/premium-transversal-t10-62` | T10.61 | hecha |
| T10.63 | App: tarjeta de la próxima cita en Mis citas con la foto casi completa (remate bajo), estado en el cuerpo y toda la tarjeta presionable. | RES-07, D-26, D-100 | `tarea/premium-transversal-t10-63` | T10.62 | hecha |
| T10.64 | App: Cita lista sin «Compartir»; «Añadir al calendario» a todo el ancho. | RES-06, D-101 | `tarea/detalle-cita-premium-t10-64` | E4D.P | hecha |
| T10.65 | App: detalle de cita con el ticket (variante sin animaciones), tarjeta de la barbería con WhatsApp o «Llamar» y componentes separados. | RES-09, RES-10, RN-13, D-101 | `tarea/detalle-cita-premium-t10-65` | T10.64 | hecha |
| T10.66 | API (`docs/`): decisión D-102, RN-28, RN-29, RN-IA-A, RN-IA-B, `asesor.md`, `pantallas.md`, errores y hoja de ruta | IA-01, IA-07, IA-10, RN-28, RN-29, D-102 | `docs/asesor-simulacion-automatica` | T10.65 | hecha |
| T10.67 | API: tope diario de análisis (`IA_LIMITE_ANALISIS_DIARIO`), 6 simulaciones al mes, `pruebasRestantes` en las respuestas, retiro de `consultasIaRestantes` y `consultasRestantes`, consentimiento con fecha de corte y copia del contrato a `frontend/` y `web/` | RN-28, RN-29, IA-01, IA-07, D-102 | `feat/asesor-limites-diario` | T10.66 | hecha |
| T10.68 | API: Gemini con `mediaResolution` MEDIUM y razonamiento bajo en el análisis, log `ia_uso` con `usageMetadata` y modelo de simulación recomendado en `.env.example` y README | RN-IA-B, D-23, D-102 | `feat/asesor-gemini-costos` | T10.66 | hecha |
| T10.69 | App: simulación automática una sola vez por análisis, esqueleto «Generando tu simulación…», avisos amables (`IA_NO_DISPONIBLE`, sin simulaciones, bandera apagada), consentimiento con el texto nuevo, contador de 6 rayas y texto de privacidad completo en la cámara | IA-01, IA-07, IA-10, RNF-19, RN-27, D-39, D-100, D-102 | `feat/asesor-simulacion-automatica` | T10.67 | hecha |
| T10.70 | Panel: copia del contrato (`consultasIaRestantes` retirado y `pruebasRestantes` en las respuestas del asesor) | D-11, D-102 | `chore/contrato-asesor-fase-1` | T10.67 | hecha |
| T10.71 | API: presupuesto mensual global de la IA (`IA_PRESUPUESTO_MENSUAL_GLOBAL`): al alcanzarlo apaga primero la simulación automática y después el asesor, con un mensaje amable, usando los costos de T10.68 | RN-29, D-102 | `feat/presupuesto-ia-global` | T10.68 | pendiente |
| T10.72 | API (`docs/`): decisión D-103, `asesor.md`, `pantallas.md` y hoja de ruta | IA-02, RN-27, RNF-10, D-103 | `docs/escaneo-guiado` | T10.71 | hecha |
| T10.73 | App: lógica pura de captura (centrado, yaw por pose, estabilidad, luz, 20 s) con pruebas de datos simulados | IA-02, D-103 | `feat/escaneo-logica` | T10.72 | hecha |
| T10.74 | App: lecturas fuera del render, medición de luz dentro del óvalo y panel de umbrales solo en builds de desarrollo | IA-02, RN-27, D-103 | `feat/escaneo-luz` | T10.73 | hecha |
| T10.75 | App: pantalla del asesor con `react-native-vision-camera` (frente, perfil a 45°, nuca, flash, plan B y galería) y retiro de `expo-camera` | IA-02, RN-27, RNF-10, D-76, D-100, D-103 | `feat/escaneo-pantalla` | T10.74 | hecha |
| T10.76 | App: verificación, revisión de seguridad y build de desarrollo para ajustar umbrales en el teléfono | RN-27, D-103 | `chore/escaneo-verificacion` | T10.75 | hecha |
| T10.77 | App: un solo flujo de análisis (detector y brillo sobre el mismo cuadro), foto ~1280×720 y análisis ~640×480, respaldo en niveles y modo manual con aviso si la cámara rechaza la combinación | IA-02, RN-27, D-103 | `fix/escaneo-un-analisis` | T10.76 | hecha |
| T10.78 | App: `moverACache` async con nombre único en la caché; si el movimiento falla se borra el original y la captura falla con el aviso amable; simulador de `expo-file-system` fiel a la API real | RN-27, D-103 | `fix/escaneo-mover-foto` | T10.77 | hecha |
| T10.79 | App: perfil hacia cualquiera de los dos lados (|yaw| 20°–40°), frente con giro < 10°, estabilidad 0,6 s, flecha del giro real y umbrales ajustables en el panel de desarrollo | IA-02, D-103 | `fix/escaneo-perfil-ambos-lados` | T10.78 | hecha |
| T10.80 | App: cámara trasera con disparador manual siempre operativo y escaneo automático (instrucciones para quien sostiene el teléfono, háptica y señal visible en cada captura) | IA-02, D-103 | `fix/escaneo-trasera` | T10.79 | hecha |
| T10.81 | App: la simulación, las pruebas restantes y la foto del rostro se conservan solo en memoria durante el flujo del asesor; se descartan al salir, cerrar sesión o tras 10 min en segundo plano; «Guardar en mi galería» visible | IA-10, RN-27, D-72, D-103 | `fix/escaneo-simulacion-memoria` | T10.80 | hecha |
| T10.82 | App: guía que sigue el rostro (anillo con Reanimated, dorado/verde y progreso), centrado por zona central con conversión de coordenadas a la vista previa, flecha del giro, mensajes concretos con anuncio al lector de pantalla y botón manual fuera de la vista previa | IA-02, D-103 | `fix/escaneo-guia-dinamica` | T10.81 | hecha |
| T10.83 | App: perfil sin tope superior (|yaw| ≥ 20°), flecha hacia donde mira la nariz, guía de esquinas con la diagonal de 9° como progreso (reemplaza el anillo) y pantalla de cámara fija sin scroll con avisos importantes en hoja inferior | IA-02, D-103 | `fix/escaneo-esquinas-pantalla-fija` | T10.82 | hecha |
| T10.84 | App: pantalla «Revisa tus fotos» antes de analizar (tira de miniaturas, «Repetir» por pose, análisis solo con «Analizar mis fotos»), perfil recomendado y nuca opcional desde la revisión, sin «Omitir»; miniaturas con `expo-image` sin caché en disco | IA-02, RN-27, D-103 | `fix/escaneo-revision-fotos` | T10.83 | hecha |
| T10.85 | App: el enlace «Revisar mis fotos» del paso del perfil sale junto con «Tomar las fotos manualmente» a los 20 s sin captura, no desde el inicio | IA-02, D-103 | `fix/revisar-fotos-tras-espera` | T10.84 | hecha |
| T10.86 | App y documentación: horario agrupado, estado de hoy y cierres próximos en la zona de la barbería | BUS-05, BUS-08, D-32 | `tarea/horario-agrupado` | T10.57 | hecha |
| T10.87 | App y documentación: enlace desde cada reseña con servicio activo a Fecha y hora, con «Cualquiera disponible» si el barbero dejó de ofrecerlo | BUS-06, BUS-10, RES-01, RES-02, RN-23 | `tarea/reservar-desde-resena` | T10.86, T8.16 | hecha |
| T10.88 | App: Estabilizar y animar las cifras de Hoy con texto de React | D-104 | `tarea/cifras-hoy-barbero` | T10.57 | pendiente |
| T10.89 | App: Unificar progreso, ingresos y citas por atender | D-104 | `tarea/resumen-hoy-barbero` | T10.88 | pendiente |
| T10.90 | App: Ajustar el enfoque, los huecos y el contraste de la línea de tiempo | D-104 | `tarea/linea-tiempo-hoy-barbero`, `tarea/ajustes-linea-tiempo` | T10.89 | pendiente |
| T10.91 | App: Dar contexto a la cabecera y acciones a las citas sin cerrar | D-104 | `tarea/contexto-hoy-barbero` | T10.90 | pendiente |
| T10.92 | App: Mostrar el cierre del día con pendientes unificados | D-104 | `tarea/cierre-dia-barbero` | T10.91 | pendiente |
| T10.93 | App: Etiquetar Agenda en la navegación del barbero | D-104 | `tarea/etiqueta-agenda-barbero` | T10.92 | pendiente |
| T10.94 | App: Pulir y validar Hoy, Semana y el flujo Maestro del barbero; quitar los textos sin uso y las advertencias de act(...) de resumen-cifras.tsx en las pruebas | D-104 | `tarea/validar-hoy-barbero` | T10.93 | pendiente |
| T10.95 | App: Pulir Hoy abierto en otra fecha (volver a hoy, título, estado vacío, resumen y citas sin cerrar) | D-104 | `tarea/otro-dia-hoy-barbero` | T10.94 | pendiente |
| T10.96 | API: Limitar el cambio de servicio del personal a antes de `terminaEn` y registrar el servicio realizado al completar (`servicioId`, sugerido, ajuste y auditoría `CITA_COMPLETADA`) | D-105 | `tarea/limite-servicio-realizado` | T10.95 | pendiente |
| T10.97 | App: Detalle de cita sin «Cambiar servicio» desde `terminaEn`, confirmar Ausente y «¿Hiciste otro servicio?» en Registrar pago | D-105 | `tarea/servicio-realizado-barbero` | T10.96 | pendiente |
| T10.98 | App: `HojaConfirmar` común y confirmaciones de ausente, lista de espera, foto de referencia, invitación y cerrar sesión; migrar las cuatro hojas existentes | D-105 | `tarea/hoja-confirmar` | T10.97 | pendiente |
| T10.99 | Panel (`web/`): ocultar «Cambiar servicio» desde `terminaEn`, traducir el error y copiar el contrato | D-105 | `tarea/limite-servicio-panel` | T10.96 | pendiente |
| T10.100 | Panel (`web/`): «Marcar ausente» pide confirmación en el diálogo accesible del panel (foco atrapado, Escape cierra, botón «Marcar ausente»), con el error dentro del diálogo y sin doble envío | D-105 | `tarea/confirmar-ausente-panel` | T10.99 | pendiente |
| T10.101 | API y contrato: editar estilo y descripción, borrar varias fotos en transacción, auditar y retirar archivos tras el commit; pruebas y documentación | D-74, D-106, SEG-04 | `tarea/mis-trabajos-api` | E4D.W | hecha |
| T10.102 | App: visor de trabajos, edición en la hoja reutilizada y borrado individual con HojaConfirmar; sincronización de consultas públicas y pruebas | D-73, D-105, D-106 | `tarea/mis-trabajos-visor` | T10.101 | hecha |
| T10.103 | App: selección múltiple accesible, cancelación por cabecera y retroceso de Android, borrado con HojaConfirmar y pruebas | D-73, D-105, D-106 | `tarea/mis-trabajos-seleccion` | T10.102 | hecha |
| T10.104 | App: Stack y proveedor de Registrar cita; pasos Servicio y Fecha y hora con disponibilidad, hora de entrada y «Lo antes posible»; marco compartido con la reserva | D-26, D-107, RES-16 | `tarea/registrar-cita-servicio-horario` | E4D.X | hecha |
| T10.105 | App: pasos Cliente y Resumen, confirmación de descarte, idempotencia D2 y regreso a Hoy con foco en la nueva cita | D-66, D-67, D-105, D-107, RES-16, AGE-01 | `tarea/registrar-cita-cliente-resumen` | T10.104 | hecha |
| T10.106 | App: entrar desde Agenda conservando la fecha de Hoy y ofrecer registro o bloqueo al tocar un tramo libre | D-73, D-104, D-107, AGE-01 | `tarea/registrar-cita-accesos` | T10.105 | hecha |
| T10.107 | App y docs: retirar formulario anterior, consolidar pruebas del flujo, actualizar capturas Maestro y rutas documentadas, y validar en Android | D-26, D-107, RES-16 | `tarea/registrar-cita-validacion` | T10.106 | hecha |
| T10.108 | App: botón «Cancelar registro» (X) en los cuatro pasos de Registrar cita, con la misma salida que Atrás: con datos pide «¿Descartar la cita?», sin datos sale a Hoy y se bloquea con el envío en curso o en duda | D-107, AGE-01 | `tarea/registrar-cita-cancelar` | T10.107 | hecha |
| T10.109 | App: componente AgendaLista con filas por hora (cita, hueco libre, bloqueo, línea de ahora, abre y cierre), marca única del cliente y accesibilidad | D-26, D-104, D-108, AGE-01, AGE-06, HU-AGE-01 | `tarea/agenda-lista-componente` | T10.108 | hecha |
| T10.110 | App: Hoy usa AgendaLista con lo pasado agrupado en una fila plegable y el desplazamiento medido en la fila ancla | D-104, D-108, AGE-01, AGE-06 | `tarea/agenda-lista-hoy` | T10.109 | hecha |
| T10.111 | App: retirar LineaTiempo y lo que queda sin uso (estilos, textos y utilidades) | D-108 | `tarea/agenda-lista-limpieza` | T10.110 | hecha |
| T10.112 | App y docs: pruebas de la lista, capturas Maestro, D-108, pantallas y validación a 720×1280, densidad 320 y fuente 1,3 en claro y oscuro | D-26, D-108 | `tarea/agenda-lista-validacion` | T10.111 | hecha |
| T10.113 | Docs: decisión D-109, especificación, pantallas y hoja de ruta del Enlace y QR del barbero | D-72, D-82, D-109, BUS-07, RES-02 | `tarea/enlace-barbero-especificacion` | E4D.Z | hecha |
| T10.114 | Panel: ruta pública sin datos ni llamadas a la API, QR del barbero activo en Personal, copia, descarga PNG, configuración y pruebas | ADM-04, D-82, D-109 | `tarea/enlace-barbero-panel` | T10.113 | hecha |
| T10.115 | API y app: endpoint de perfil sin alterar el catálogo, contrato compartido, enlace profundo y retorno tras el acceso, perfil con visor y pruebas de visibilidad y servicios vacíos | BUS-07, D-32, D-73, D-74, D-82, D-83, D-109 | `tarea/enlace-barbero-perfil` | T10.113 | hecha |
| T10.116 | App: reserva desde el perfil con barbero preseleccionado, servicios filtrados, salto a Fecha y hora y regresión de la reserva normal | RES-01, RES-02, D-109 | `tarea/enlace-barbero-reserva` | T10.115 | hecha |
| T10.117 | App: QR del perfil propio, copiar, compartir y guardar PNG en galería, configuración, pruebas y validación en Android | D-26, D-72, D-73, D-109 | `tarea/enlace-barbero-compartir` | T10.114, T10.116 | hecha |
| T10.118 | Docs: decisión D-110, especificación de reservas, pantallas y hoja de ruta de Reserva Premium (pasos 3 y 4) | RES-01 a RES-06, RES-11, RES-12, RES-14, D-110 | `tarea/reserva-premium-especificacion` | E4D.AA | hecha |
| T10.119 | API y contrato: `libres`, `cerrado` y `primerInicio` en `GET /barberias/:id/disponibilidad/dias` sin N+1, copia del contrato a `frontend/` y `web/`, OpenAPI y pruebas | RES-03, RN-04 a RN-10, RN-26, D-110 | `tarea/reserva-premium-dias-api` | T10.118 | hecha |
| T10.120 | App: paso 3 Fecha y hora Premium (tarjeta tu reserva, «Lo más pronto», tira `DiaCalendario` con puntos/Lleno/Cerrado, bloques Mañana/Tarde/Noche, lista de espera y barra inferior) | RES-03, RES-04, D-26, D-100, D-110 | `tarea/reserva-premium-fecha-hora` | T10.119 | hecha |
| T10.121 | App: paso 4 Resumen Premium (ticket con muescas, enlaces «Cambiar» con reglas de navegación, avisos sin tarjeta, «Para tu barbero» con notas 0/200 y foto discontinua, y barra inferior) | RES-05, RES-06, RES-12, RES-14, D-26, D-72, D-100, D-109, D-110 | `tarea/reserva-premium-resumen` | T10.120 | hecha |
| T10.122 | App y docs: pruebas de componentes y regresiones, actualización de Maestro y capturas, validación en Android (claro/oscuro, 720×1280, densidad 320, fuente 1,3) y cierre en `pantallas.md` | RES-01 a RES-06, D-26, D-109, D-110 | `tarea/reserva-premium-validacion` | T10.121 | hecha |
| T10.123 | App: salida de «Cambiar cita» sin duplicar pantallas (`dismissTo` al detalle y a Fecha y hora en `reprogramar.tsx`) y chip «Actual» deshabilitado en la hora actual con el mismo barbero | RES-11, D-71, D-110 | `tarea/reserva-premium-reprogramar-salida` | T10.122 | hecha |
| T10.124 | App: detalles visuales del Resumen (subrayado uniforme en los tres «Cambiar») y fondo sólido detrás de la barra de estado en `PantallaPaso` | RES-05, D-100, D-110 | `tarea/reserva-premium-detalles-visuales` | T10.123 | hecha |
| T10.125 | Docs: decisión D-111 y hoja de ruta de «Pulido transversal: teclado y barra de estado» (E4D.AC) | D-26, D-53, D-100, D-111 | `tarea/pulido-teclado-barra-estado-docs` | E4D.AB | hecha |
| T10.126 | App: `react-native-keyboard-controller` (`KeyboardProvider`, `KeyboardAwareScrollView`, `KeyboardStickyView`) en contenedores compartidos y las 17 pantallas con campos, retirando `KeyboardAvoidingView` y validando `HojaInferior` en `Modal` Android | D-26, D-53, D-100, D-111 | `tarea/pulido-teclado-controlador` | T10.125 | hecha |
| T10.127 | App: `FondoBarraEstado` en `PantallaNotificaciones` y el resto de pantallas con desplazamiento auditadas (excluyendo pantallas con portada/foto bajo la barra de estado) | D-100, D-111 | `tarea/pulido-fondo-barra-estado` | T10.126 | hecha |
| T10.128 | Docs: decisión D-112, actualización de `especificaciones/reservas.md` y hoja de ruta de cruces propios del cliente en Fecha y hora (E4D.AD) | RES-03, RES-04, RES-06, RES-11, RN-08, D-112 | `tarea/cruces-cliente-docs` | E4D.AC | hecha |
| T10.129 | API y contrato: `considerarMisCitas=true` en `/disponibilidad` (`cruzaConTuCita`) y `/disponibilidad/dias` (`libres`/`disponible`/`primerInicio` sin cruces + `soloCruzaConTusCitas`) en una sola consulta sin N+1, copia del contrato a `frontend/` y `web/`, OpenAPI y pruebas | RES-03, RES-04, RN-08, RN-34, PO-06, RNF-01, D-112 | `tarea/cruces-cliente-api` | T10.128 | hecha |
| T10.130 | App: `considerarMisCitas=true` en reserva y reprogramar, `ChipHora` y `DiaCalendario` «Tu cita» sin lista de espera, carrera `CRUCE_DEL_CLIENTE` → `dismissTo` conservando notas y foto, `VERSION_ESQUEMA_CACHE` a 3 y pruebas (incluido cambiar barbero desde Resumen) | RES-03 a RES-06, RES-11, RN-08, D-71, D-73, D-110, D-112 | `tarea/cruces-cliente-app` | T10.129 | hecha |
| T10.131 | App: navegación atómica en «Ver mi cita» de `exito.tsx` (reset del stack de `(cliente)` reutilizando `(pestanas)` con Explorar activo) y en `volverAlPaso` de `resumen.tsx`, auditoría de `dismissTo`/`dismissAll` y prueba con rutas reales y temporizadores | RES-06, D-110, D-112 | `tarea/fix-ver-mi-cita-atomico` | T10.130 | hecha |
| T10.132 | App: conservar la hora al cambiar servicio o barbero desde el Resumen (directo al Resumen con pila rearmada si sigue libre y sin cruce; aviso en Fecha y hora si ya no está libre; respaldo sin aviso ante error de red/servidor) | RES-03 a RES-06, RN-08, D2, D-110, D-112 | `tarea/conservar-hora-al-cambiar` | T10.131 | hecha |
| T10.133 | App: opción «Cambiar barbero» en la hoja «¿Qué quieres cambiar?» del detalle de cita (orden Cambiar hora, Cambiar barbero, Cambiar servicio), validando la hora con `validarHoraDisponible` y `excluirCitaId` hacia confirmación o Fecha y hora sin duplicar pantallas | RES-11, RN-08, D-71, D-109, D-112 | `tarea/cambiar-barbero-detalle-cita` | T10.132 | hecha |
| T10.134 | Docs: decisión D-113, actualización de `especificaciones/agenda.md`, `pantallas.md`, `identidad-visual.md` y hoja de ruta de Agenda del barbero Premium (E4D.AE) | AGE-02, AGE-08, AGE-09, RN-24, RN-26, D-80, D-82, D-100, D-105, D-113 | `tarea/agenda-barbero-premium-docs` | E4D.AD | hecha |
| T10.135 | API: exigir `puedeEditarHorario` a bloqueos de barbero que tocan más de una fecha local (en `zonaHoraria`), nuevo formato `rangoLocal` en avisos, OpenAPI, pruebas con zona distinta del servidor y revisión de solo lectura en `web/` | AGE-08, AGE-09, RN-10, RN-26, D-42, D-80, D-113 | `tarea/bloqueo-varios-dias-api` | T10.134 | hecha |
| T10.136 | App: `FranjaDia` compartida con función pura de tramos y Semana Premium (navegación ±12 semanas, resumen compartido con `ProgresoCitasDia`, eje semanal común, sin marca del cliente por día, leyenda y retiro de `ResumenCifras` si queda sin uso) | AGE-02, AGE-11, RN-20, D-26, D-82, D-100, D-104, D-108, D-113 | `tarea/semana-premium` | T10.135 | hecha |
| T10.137 | App: Bloquear horario Premium (por horas y día completo / «Lo que queda de hoy»), `Segmentado` con opción deshabilitada, `DiaCalendario` con `nota`, `ParHoras`, `HojaSelectorHora` en cuadrícula con `coloresDeSeleccion`, `ListaBloqueos`, vista de conflicto estilo `AgendaLista` y retiro de `BarraDiaBloqueo` | AGE-08, AGE-09, RN-10, RN-26, D-42, D-80, D-100, D-105, D-108, D-110, D-113 | `tarea/bloquear-premium` | T10.136 | hecha |
| T10.138 | App: Bloquear varios días (`CalendarioRango` sin librerías hasta 31 días y 12 meses, consulta por mes calendario, conflicto agrupado por día con cancelación parcial y `descripcionBloqueo` multi-día verificado en Hoy, Semana y hoja de quitar bloqueo) | AGE-08, AGE-09, RN-10, RN-26, D-42, D-80, D-100, D-113 | `tarea/bloquear-varios-dias` | T10.137 | hecha |
| T10.142 | API y app: no repetir bloqueos (RN-AGE-C, `409 BLOQUEO_REPETIDO` cuando la unión de bloqueos existentes cubre todo el rango, sin cambiar `contrato.ts`; en la app, bloqueos como tiempo ocupado en Por horas y Tomar pausa, cobertura en Día completo y Varios días priorizando citas en conflicto, recarga ante `BLOQUEO_REPETIDO` y pruebas) | AGE-08, AGE-09, RN-26, RN-AGE-C, D-80, D-113 | `tarea/bloqueos-sin-repetir` | T10.135, T10.138 | hecha |
| T10.139 | App: Mi disponibilidad y Editar mi día Premium (total neto semanal, tarjeta de 7 días con `FranjaDia` de 8 px, citas afectadas RN-24, `ParHoras` + `HojaSelectorHora` filtrada, confirmación `HojaConfirmar` ante otros días fuera de horario y manejo de `FUERA_DE_HORARIO` por índice) | ADM-06, RN-05, RN-24, D-44, D-100, D-105, D-113 | `tarea/disponibilidad-premium` | T10.138, T10.142 | hecha |
| T10.141 | Panel (`web/`): `etiquetaCierre` para bloqueos hasta medianoche (mismo día `12:00 a 24:00` y varios días desde una hora `14:15 – Dom 27 dic`), editar bloqueos de varios días que empiezan a una hora sin reducirlos a un día, cierre «Todo el día» desde hoy arrancando en el próximo cuarto de hora y texto de `BLOQUEO_REPETIDO` en errores | ADM-07, AGE-08, AGE-09, RN-10, RN-AGE-C, D-42, D-80, D-113 | `tarea/cierres-varios-dias-panel` | T10.135, T10.142 | hecha |
| T10.140 | App y docs: regresiones (Hoy, Registrar cita, Reserva y Reprogramar), `FondoBarraEstado`, `KeyboardAwareScrollView`, accesibilidad (720×1280 densidad 320, fuente 1,3, reducir movimiento), actualización de Maestro con capturas, suite completa en verde y cierre de documentos y PRs (orden de fusión: API → panel → móvil) | AGE-02, AGE-08, AGE-09, ADM-06, D-26, D-100, D-111, D-113 | `tarea/agenda-barbero-premium-validacion` | T10.139, T10.141, T10.142 | hecha |
| T10.143 | App y docs: fila «Mi disponibilidad» en el Perfil del barbero (`boton-abrir-mi-disponibilidad`) hacia `/(barbero)/agenda/disponibilidad`, prueba unitaria y con rutas reales (`Perfil → Mi disponibilidad → Editar mi día`), actualización de `barbero.yaml` y `pantallas.md` | ADM-06, D-44, D-113 | `tarea/acceso-disponibilidad` | T10.140 | hecha |
| T10.144 | Docs y app: decisión D-114, hoja de ruta E4D.AF, especificaciones afectadas, `EncabezadoPantalla` (con `tituloDetalle` 32/36 y `respaldoVolver` obligatorio), icono `ajustes`, variante `premium` en `PantallaFormulario` sin alterar Acceso y migración de «Mis *redes.*», «Mi *enlace.*» y «Eliminar mi *cuenta.*» | AUT-05, RNF-22, D-109, D-111, D-114 | `tarea/perfil-bandeja-base` | T10.143 | hecha |
| T10.145 | App y docs: Perfil Premium (cliente y barbero) con cabecera abierta, campana por grupo, tarjeta de rol presionable en latón suave, cuadrícula adaptable (2 columnas o fila compacta), secciones Cuenta y Ayuda y privacidad, fila abierta del panel web para no propietarios con URL y propietarios con/sin URL, y botón secundario Cerrar sesión | AUT-05, AUT-08, AUT-09, D-56, D-109, D-113, D-114 | `tarea/perfil-premium` | T10.144 | hecha |
| T10.146 | App y docs: Bandeja Premium («Tus *notificaciones.*», botón `ajustes` → Avisos, contador por `meta.noLeidas` con respaldo del perfil, no leídas en tarjeta vs. leídas abiertas sin salto de altura, iconos por tipo con candado en `BLOQUEO_RECHAZADO`, `accionDeAviso` en fila para cliente, error/bloqueo de «Reservar de nuevo» bajo la fila y vacío por rol) | NOT-01 a NOT-04, D-54, D-114 | `tarea/bandeja-premium` | T10.145 | hecha |
| T10.147 | App y docs: Avisos Premium («Elige tus *avisos.*», secciones por rol, tarjeta de permiso apagado con `usar-permiso-avisos`, Android ≤ 32 vs. 33+, canal `default` compartido, `AppState` + `registrarDispositivo()`, valor optimista en interruptores y actualización de textos internos a «Perfil → Avisos») | NOT-07, D-30, D-55, D-114 | `tarea/avisos-premium` | T10.146 | hecha |
| T10.148 | App y docs: Editar perfil (avatar 112 con insignia de cámara 40, nota por grupo bajo Teléfono/Nombre, iconos, exclusión foto/guardado y `useAvisoBreve`), Contraseña (enlace «¿Olvidaste tu contraseña?» bajo la actual, requisitos en vivo accesibles con `revisarClaveNueva` sobre `esquemaClave`, errores de Firebase en campo, `gcTime: 0` y `useAvisoBreve`) y navegación compartida `volverORespaldo`/`respaldoPerfilDeGrupo` | AUT-05, D-56, D-114 | `tarea/editar-perfil-clave-premium` | T10.144 | hecha |
| T10.149 | App y docs: Favoritas Premium (`EncabezadoPantalla`, `portadaRecta` también en `barberias/index.tsx`, errores mutuamente excluyentes y `irAExplorarSinDuplicar`) y Lista de espera Premium (`TarjetaListaEspera` con bloque de fecha, separador punteado, `useAvisoBreve`, vacío con Explorar y `rutaFechaHora` compartida con `destinoDeAviso`) | BUS-09, NOT-04, D-52, D-58, D-114 | `tarea/favoritas-lista-espera-premium` | T10.144 | hecha |
| T10.150 | App: Invitaciones Premium y Cambiar rol («¿Cómo entras *ahora?*» con `OpcionTarjeta` barbero, regreso al tocar opción activa y verificación/corrección con rutas reales, reinicio de pila entre barberías y reemplazo al cambiar de rol) | AUT-08, AUT-09, CU-20, D-06, D-114 | `tarea/invitaciones-cambiar-rol-premium` | T10.145 | hecha |
| T10.151 | App: Ayuda Premium («¿En qué te *ayudamos?*», preguntas por rol, «Escríbenos» solo con canales configurados y aviso si falla al abrir) y documentación en `frontend/README.md` | AUT-05, D-56, D-114 | `tarea/ayuda-soporte-premium` | T10.144 | hecha |
| T10.152 | App y docs: cierre E4D.AF (pruebas con rutas reales de todos los accesos desde Perfil cliente/barbero y regreso, revisión claro/oscuro/720×1280/1,3/lector, actualización Maestro `cliente.yaml` y `barbero.yaml`, `pantallas.md`, `identidad-visual.md`, hoja de ruta, suite completa y PRs) | AUT-05, NOT-07, D-26, D-100, D-114 | `tarea/perfil-bandeja-cierre` | T10.145, T10.146, T10.147, T10.148, T10.149, T10.150, T10.151 | hecha |
| T10.153 | Docs: decisión D-115, hoja de ruta E4D.AG, especificación de búsqueda, `pantallas.md` e `identidad-visual.md` | AUT-08, SEG-02, BUS-01, BUS-05 a BUS-08, D-115 | `funcionalidad/bienvenida-explorar-invitado` | T10.152 | hecha |
| T10.154 | App: Bienvenida (Iniciar sesión como único botón rojo, enlace «¿No tienes cuenta? Crear cuenta», velo y íconos claros en la barra de estado, logo a `espacio5` del título) y token `colorBordeSecundario` en los botones secundarios | AUT-02, D-40, D-100, D-115 | `funcionalidad/bienvenida-explorar-invitado` | T10.153 | hecha |
| T10.155 | API: `autenticarOpcional` y lectura pública sin sesión en los siete GET (listado, detalle, servicios, barberos, perfil del barbero, portafolio y reseñas), `usuarioId` nulo sin ramas de membresía, `favoritas=true` sin sesión → 401, límites por IP de invitados (120/min y 30/min con `libreHoy`), OpenAPI con seguridad opcional, Bruno y pruebas | AUT-08, SEG-02, SEG-09, BUS-01, BUS-05 a BUS-08, D-115 | `funcionalidad/bienvenida-explorar-invitado` | T10.153 | hecha |
| T10.156 | App: modo invitado (`invitado` y `entrarComoInvitado` en `ProveedorSesion`, «Explorar sin cuenta», guardia de rutas del cliente, Explorar sin perfil ni consultas privadas, `HojaPedirCuenta` y barra del invitado) | AUT-08, D-82, D-109, D-115 | `funcionalidad/bienvenida-explorar-invitado` | T10.154, T10.155 | hecha |
| T10.157 | Cierre E4D.AG: revisión de seguridad de la API, verificación local y PRs | D-115 | `funcionalidad/bienvenida-explorar-invitado` | T10.156 | hecha |
| T10.158 | Continuación E4D.AG: `Cache-Control: private, no-store` común a los siete GET (también en errores), guardia del layout del cliente con `useSegments`, barra del invitado con cuatro pestañas y hoja «tener tu perfil», destino pendiente al pedir cuenta, pila raíz atómica al entrar con cuenta, pruebas con rutas reales, capturas de Maestro y «Reglas de pantalla» | AUT-08, D-82, D-109, D-115 | `funcionalidad/bienvenida-explorar-invitado` | T10.157 | hecha |
| T10.159 | Docs: decisión D-116, hoja de ruta E4D.AH, `autenticacion.md`, `reservas.md`, `reglas.md`, `pantallas.md` e `identidad-visual.md` | AUT-01, AUT-02, RES-06, D-116 | `funcionalidad/registro-sin-friccion` | T10.158 | hecha |
| T10.160 | API: `POST /citas` responde 409 `TELEFONO_REQUERIDO` si el cliente no tiene teléfono (después de la clave de idempotencia y antes de `preparar`), errores.md, OpenAPI, Bruno y pruebas | RES-06, D-116 | `funcionalidad/registro-sin-friccion` | T10.159 | hecha |
| T10.161 | App: Registro sin teléfono (sin Google ni separador, requisitos de contraseña, `CasillaTerminos` de una frase y enlace de dos tonos compartidos) | AUT-01, AUT-02, RN-CTA-A, D-116 | `funcionalidad/registro-sin-friccion` | T10.160 | hecha |
| T10.162 | App: «Completa tu perfil» solo si falta algo (regla única), sin teléfono en `registrarConCorreo`, «¿Cómo usarás Barlis?» al entrar y destino pendiente tras elegir, Editar perfil sin teléfono obligatorio | AUT-08, D-53, D-115, D-116 | `funcionalidad/registro-sin-friccion` | T10.161 | hecha |
| T10.163 | App: bloque «Tu teléfono» en el Resumen de la reserva, `TELEFONO_REQUERIDO` y pruebas con rutas reales | RES-06, D-116 | `funcionalidad/registro-sin-friccion` | T10.162 | hecha |
| T10.164 | Docs: decisión D-117, hoja de ruta E4D.AI, `autenticacion.md`, `pantallas.md` e `identidad-visual.md` | AUT-01, AUT-02, D-117 | `funcionalidad/acceso-consistente` | T10.163 | hecha |
| T10.165 | App: Iniciar sesión (encabezado premium, contraseña con credenciales incorrectas, teclado, Google cancelado sin aviso también en Bienvenida), `EnlaceFormulario` compartido con Cambiar contraseña y correo sin autocorrector | AUT-02, D-117 | `funcionalidad/acceso-consistente` | T10.164 | hecha |
| T10.166 | App: encabezado premium en Recuperar contraseña, Verificar correo, Aceptar términos, Completa tu perfil y ¿Cómo usarás Barlis? (`ocultarVolver`, sin variante clásica) y reintento en `(cliente)/_layout` si el perfil falla tras Google desde la hoja | AUT-02, AUT-07, D-117 | `funcionalidad/acceso-consistente` | T10.165 | hecha |
| T10.167 | Docs: decisión D-118, hoja de ruta E4D.AJ, `busqueda.md`, `pantallas.md`, `reglas.md` e `identidad-visual.md` | BUS-01, BUS-04, RN-BUS-A, D-118 | `funcionalidad/explorar-premium` | T10.166 | hecha |
| T10.168 | API: `abreEn` en `esquemaBarberiaListada` (próxima apertura en 7 días, consultas por lote), orden `nombre` con abiertas primero y pausadas al final, copia de `contrato.ts` en la app y el panel, OpenAPI, Bruno y pruebas | BUS-01, BUS-04, D-118 | `funcionalidad/explorar-premium` | T10.167 | hecha |
| T10.169 | App: Explorar con un solo acento (ticket, tarjeta del asesor, «Ver todas», filtros, `Chip` sin variante `acento`, etiqueta activa del menú en oscuro) | D-118 | `funcionalidad/explorar-premium` | T10.168 | hecha |
| T10.170 | App: chip «Todo» como primer filtro de Explorar | BUS-03, D-118 | `funcionalidad/explorar-premium` | T10.169 | hecha |
| T10.171 | App: línea y estado de las tarjetas (Explorar, Ver todas, Favoritas, `FilaBarberia`, Dónde hacértelo) y barberías únicas por id | BUS-01, D-118 | `funcionalidad/explorar-premium` | T10.170 | hecha |
| T10.172 | App: distancia sin preguntar (permiso solo consultado al abrir Explorar, posición en segundo plano, sin parpadeo) | BUS-04, RN-BUS-A, D-118 | `funcionalidad/explorar-premium` | T10.171 | hecha |
| T10.173 | Docs: decisión D-119, hoja de ruta E4D.AK, `pantallas.md`, `reservas.md` e `identidad-visual.md` | RES-06, D-101, D-119 | `funcionalidad/detalle-cita-premium` | T10.172 | hecha |
| T10.174 | App: tipos de botón `tinta`, `textoNeutro` y `textoTinta`; barra del detalle con «Cambiar cita» relleno y «Cancelar cita» neutro; márgenes iguales en `BarraInferior` | RES-06, D-119 | `funcionalidad/detalle-cita-premium` | T10.173 | hecha |
| T10.175 | App: ticket del detalle con fecha completa, sello por estado, sin resplandor y fila de pago con anticipo | RES-06, D-119 | `funcionalidad/detalle-cita-premium` | T10.174 | hecha |
| T10.176 | App: foto de referencia con miniatura de 88, «Cambiar» y «Quitar» y visor propio en memoria (RN-31) | RES-14, RN-31, D-119 | `funcionalidad/detalle-cita-premium` | T10.175 | hecha |
| T10.177 | Docs: decisión D-120, hoja de ruta E4D.AL, `identidad-visual.md`, `pantallas.md` y `especificaciones/reservas.md` | RES-07, RES-08, D-120 | `funcionalidad/mis-citas-premium` | T10.176 | hecha |
| T10.178 | App: un solo sistema de estados (`tonoEstadoCita`, tono `aviso`, sello del ticket y detalle del barbero) | RES-07, RES-09, D-120 | `funcionalidad/mis-citas-premium` | T10.177 | hecha |
| T10.179 | App: Próximas (tarjeta destacada solo con flecha, etiqueta de días, día completo, flecha en la fila, «Ese mismo día», «Más adelante» y «Reservar otra cita») | RES-07, D-120 | `funcionalidad/mis-citas-premium` | T10.178 | hecha |
| T10.180 | App: Historial («Reservar de nuevo», colores de los enlaces), recarga solo al deslizar y el visor de la foto que no se abre solo | RES-08, RN-31, D-120 | `funcionalidad/mis-citas-premium` | T10.179 | hecha |
| T10.181 | Docs: decisión D-121, hoja de ruta E4D.AM, `identidad-visual.md`, `pantallas.md` y `especificaciones/reservas.md` | RES-08, D-121 | `funcionalidad/historial-premium` | T10.180 | hecha |
| T10.182 | App: Historial con precio en las completadas, estrella en «Califica tu visita», acciones a izquierda y derecha y estado oculto con los filtros por estado | RES-08, D-121 | `funcionalidad/historial-premium` | T10.181 | hecha |
| T10.183 | Docs: decisión D-122, hoja de ruta E4D.AN, `identidad-visual.md`, `pantallas.md` y especificaciones de búsqueda y reservas | BUS-10, D-122 | `funcionalidad/detalle-barberia-comparar` | T10.182 | hecha |
| T10.184 | App: fila de servicio única para el detalle, el paso Servicio y «Nueva cita» | BUS-10, D-122 | `funcionalidad/detalle-barberia-comparar` | T10.183 | hecha |
| T10.185 | App: elegir servicio en el detalle y barra con el servicio elegido | BUS-10, D-122 | `funcionalidad/detalle-barberia-comparar` | T10.184 | hecha |
| T10.186 | App: asesor debajo de la lista, «Cómo llegar» con WhatsApp redondo, «Ver más» medido, un solo acento y recarga solo al deslizar | BUS-10, D-122 | `funcionalidad/detalle-barberia-comparar` | T10.185 | hecha |
| T10.187 | Docs: decisión D-123, hoja de ruta E4D.AO, `identidad-visual.md`, `pantallas.md` y especificaciones de búsqueda y reservas | BUS-07, D-123 | `funcionalidad/barberos-comparar` | T10.186 | hecha |
| T10.188 | API: `GET /barberias/:id/barberos/proximos-turnos` (próximo turno por barbero, con `servicioId` opcional, sobre el cálculo de disponibilidad) | BUS-07, D-123 | `funcionalidad/barberos-comparar` | T10.187 | hecha |
| T10.189 | API: `estilosFrecuentes` en `GET /barberias/:id/barberos` y contrato idéntico en los tres repositorios | BUS-07, D-123 | `funcionalidad/barberos-comparar` | T10.188 | hecha |
| T10.190 | App: fila de barbero como tarjeta (foto 72, especialidad, próximo turno, «Trabajos» discreto) y calificación 0/1/2/3 reseñas en toda la app | BUS-07, D-123 | `funcionalidad/barberos-comparar` | T10.189 | hecha |
| T10.191 | App: elegir barbero en el detalle (barra, «Reservar», atenuado, turnos con esqueleto y recarga) | BUS-07, BUS-10, D-123 | `funcionalidad/barberos-comparar` | T10.190 | hecha |
| T10.192 | Docs: decisión D-124, hoja de ruta E4D.AP, `identidad-visual.md`, `pantallas.md` y especificaciones de búsqueda y reservas | BUS-08, BUS-10, D-124 | `funcionalidad/horario-primer-turno` | T10.191 | hecha |
| T10.193 | App: tabla de la semana con hoy en su propia fila y su horario real, pausa común como última fila y cierres sin los de hoy | BUS-05, BUS-08, D-124 | `funcionalidad/horario-primer-turno` | T10.192 | hecha |
| T10.194 | App: primer turno sobre la tabla, «Reservar ese turno» y comprobación de la hora en Fecha y hora | BUS-08, BUS-10, RES-03, D-124 | `funcionalidad/horario-primer-turno` | T10.193 | hecha |
| T10.195 | App: toda la tarjeta de barbero elige al barbero | BUS-07, D-124 | `funcionalidad/horario-primer-turno` | T10.194 | hecha |
| T10.196 | Docs: decisión D-125, hoja de ruta E4D.AQ, `identidad-visual.md`, `pantallas.md` y especificaciones de reseñas, búsqueda y reservas | BUS-05, E4B.F-07, D-125 | `funcionalidad/resenas-reservar` | T10.195 | hecha |
| T10.197 | App: tarjeta de resumen con distribución y filtro por barbero en Reseñas | BUS-05, E4B.F-04, E4B.F-07, D-125 | `funcionalidad/resenas-reservar` | T10.196 | hecha |
| T10.198 | App: fila de reseña con fecha relativa y «Reservar este corte»; la reseña deja de ser tocable | BUS-05, BUS-10, E4B.F-07, D-125 | `funcionalidad/resenas-reservar` | T10.197 | hecha |
| T10.199 | App: menú de tu reseña (editar dentro del plazo y eliminar con confirmación) | E4B.F-02, E4B.F-07, D-125 | `funcionalidad/resenas-reservar` | T10.198 | hecha |
| T10.200 | Docs: decisión D-126, hoja de ruta E4D.AR, `reglas.md` (RN-NOT-B y RN-NOT-C), especificaciones de notificaciones y pagos, `identidad-visual.md` (regla de íconos) y `pantallas.md` | NOT-01, NOT-02, D-126 | `funcionalidad/avisos-claros` | T10.199 | hecha |
| T10.201 | API: sin pago no hay aviso (PENDIENTE silenciosa; confirmar, vencer, rechazar y pago tardío con su destinatario) | NOT-02, PAG-06, D-126 | `funcionalidad/avisos-claros` | T10.200 | hecha |
| T10.202 | API: textos al cliente con barbería, fechas con día completo y recordatorios por zona (1 h solo con 3 h de anticipación) | NOT-01, NOT-02, D-126 | `funcionalidad/avisos-claros` | T10.201 | hecha |
| T10.203 | API: un aviso por cita en la bandeja de la app, con relectura bajo bloqueo | NOT-02, RN-NOT-B, RN-NOT-C, D-126 | `funcionalidad/avisos-claros` | T10.202 | hecha |
| T10.204 | App: bandeja de cliente y barbero con filas iguales, barra «sin leer», tuerca y hora corta | NOT-02, D-114, D-126 | `funcionalidad/avisos-claros` | T10.203 | hecha |
| T10.205 | Docs: decisión D-127, hoja de ruta E4D.AS, especificación del asesor, `pantallas.md` e `identidad-visual.md` | IA-02, D-127 | `funcionalidad/camara-asesor` | T10.204 | hecha |
| T10.206 | App: encabezado con salida (X y atrás), menú oculto en cámara y revisión, simulaciones en la revisión | IA-02, IA-07, RN-27, D-127 | `funcionalidad/camara-asesor` | T10.205 | hecha |
| T10.207 | App: una sola guía fija por pose, con la misma geometría que las reglas de captura | IA-02, D-127 | `funcionalidad/camara-asesor` | T10.206 | hecha |
| T10.208 | App: botón único con anillo, bloqueo de doble foto, cabello completo, de lado desde 25° en selfie y 35° con la trasera, e inclinación | IA-02, RN-27, D-127 | `funcionalidad/camara-asesor` | T10.207 | hecha |
| T10.209 | App: instrucción en vivo y línea de apoyo, y flash solo con ícono | IA-02, D-127 | `funcionalidad/camara-asesor` | T10.208 | hecha |
| T10.210 | Docs: decisión D-128, hoja de ruta E4D.AT, especificación del asesor y `pantallas.md` | IA-03, IA-04, IA-10, D-128 | `funcionalidad/corte-ideal` | T10.209 | hecha |
| T10.211 | API: fichas por estilo, instrucciones de Gemini con versión, `indicacionBarbero`, mantenimiento y peinado, `limitesIa` en el perfil y proveedor simulado creíble | IA-03, IA-04, IA-07, IA-10, RN-27, RN-30, D-128 | `funcionalidad/corte-ideal` | T10.210 | hecha |
| T10.212 | App: «Tu corte ideal» en lista, con una opción abierta y un solo botón rojo | IA-04, IA-05, D-128 | `funcionalidad/corte-ideal` | T10.211 | hecha |
| T10.213 | App: marco único de imagen, generación por tarjeta, «Guardar» y aviso al salir | IA-10, RN-27, D-72, D-128 | `funcionalidad/corte-ideal` | T10.212 | hecha |
| T10.214 | App: límites claros con los números de la API | IA-07, RN-29, D-128 | `funcionalidad/corte-ideal` | T10.213 | hecha |
| T10.215 | App: «Dile a tu barbero» en las notas de la cita | IA-05, RES-06, D-43, D-128 | `funcionalidad/corte-ideal` | T10.214 | hecha |
| T10.216 | Docs: decisión D-129, hoja de ruta E4D.AU, especificación del asesor, `pantallas.md`, `identidad-visual.md` y `errores.md` | IA-02, D-129 | `funcionalidad/analizando-estilo` | T10.215 | hecha |
| T10.217 | API: cancelar el análisis cuando el cliente cierra la conexión y topes de intentos por hora y por día | IA-03, IA-04, RN-29, RN-IA-A, RN-IA-C, D-129 | `funcionalidad/analizando-estilo` | T10.216 | hecha |
| T10.218 | App: envío cancelable, 45 s, respuestas viejas ignoradas y un solo dueño de las fotos temporales | IA-02, RN-27, D-129 | `funcionalidad/analizando-estilo` | T10.217 | hecha |
| T10.219 | App: pantalla «Analizando tu estilo» con la foto, la línea y los puntos del rostro | IA-02, RN-27, D-26, D-129 | `funcionalidad/analizando-estilo` | T10.218 | hecha |
| T10.220 | App: error con salida, reintento con las mismas fotos y aviso del tope | IA-02, RN-27, D-129 | `funcionalidad/analizando-estilo` | T10.219 | hecha |
| T10.221 | API: demora opcional del proveedor simulado (`IA_SIMULADO_DEMORA_MS`) | IA-03, D-129 | `funcionalidad/analizando-estilo` | T10.220 | hecha |
| T10.222 | App: «Analizando tu estilo» se queda hasta abrir los resultados, sin mostrar la cámara | IA-02, RN-27, D-129 | `funcionalidad/analizando-estilo` | T10.221 | hecha |
| T10.223 | Docs: decisión D-130, hoja de ruta E4D.AV y especificación del asesor | IA-04, IA-10, RN-27, D-130 | `funcionalidad/diccionario-cortes` | T10.222 | hecha |
| T10.224 | API: diccionario de cortes validado y las 18 fichas salidas de él | IA-04, D-49, D-130 | `funcionalidad/diccionario-cortes` | T10.223 | hecha |
| T10.225 | API: instrucciones nuevas de análisis y simulación para Gemini | IA-03, IA-04, IA-10, RN-30, D-130 | `funcionalidad/diccionario-cortes` | T10.224 | hecha |
| T10.226 | API: comando local `evaluar:cortes` con informe, y README | IA-10, RN-27, RN-IA-B, D-130 | `funcionalidad/diccionario-cortes` | T10.225 | hecha |
| T10.227 | API: diccionario 2.2 (no nombrar rasgos ausentes) y `--modelo-imagen` en `evaluar:cortes` | IA-10, RN-27, D-130 | `funcionalidad/diccionario-cortes` | T10.226 | hecha |
| T10.228 | API: la simulación conserva el tipo de cabello (diccionario 2.3, consulta de hoy, `--cabello`) | IA-04, IA-10, RN-27, D-130 | `funcionalidad/diccionario-cortes` | T10.227 | hecha |
| T10.229 | Contrato con los 111 cortes, diccionario 2.5, decisión D-131 y especificación | IA-04, IA-10, D-49, D-131 | `funcionalidad/cortes-completos` | T10.228 | hecha |
| T10.230 | API: corte ofrecido (condición única) y asesor sin barbería | IA-04, RN-29, RN-30, D-131 | `funcionalidad/cortes-completos` | T10.229 | hecha |
| T10.231 | API: asesor desde una barbería por cortes | IA-03, IA-04, RN-30, D-131 | `funcionalidad/cortes-completos` | T10.230 | hecha |
| T10.232 | API: estilos con fotos, IA del portafolio y del servicio, y vista en `evaluar:cortes` | IA-10, D-74, D-77, D-131 | `funcionalidad/cortes-completos` | T10.231 | hecha |
| T10.233 | Panel: selector de cortes del servicio y filtro de trabajos | ADM-02, D-131 | `funcionalidad/cortes-completos` | T10.232 | hecha |
| T10.234 | App: asesor con los cortes (aviso sin cortes y desde una barbería) | IA-03, IA-04, D-131 | `funcionalidad/cortes-completos` | T10.233 | hecha |
| T10.235 | App: foto según el corte | IA-10, RN-27, D-131 | `funcionalidad/cortes-completos` | T10.234 | hecha |
| T10.236 | App: hoja del barbero para elegir estilo y filtro de la galería | D-74, D-131 | `funcionalidad/cortes-completos` | T10.235 | hecha |
| T10.237 | App: avisar si la foto de lado está demasiado girada. Señales: (1) el giro pasa de un máximo, (2) el rostro desaparece tras un giro grande, (3) en una foto fija no hay rostro o el giro pasa del máximo. **Condición previa:** medir en el teléfono, con cada cámara, el giro que marca el panel de desarrollo a medio lado, en perfil completo y más allá | IA-02, RN-27, D-131 | por definir | T10.236 | pendiente |
| T10.238 | Decisión D-132 y hoja de ruta | — | `funcionalidad/semilla-completa` | T10.236 | hecha |
| T10.239 | Semilla: servicios de barba sin cortes marcados | IA-04, D-131, D-132 | `funcionalidad/semilla-completa` | T10.238 | hecha |
| T10.240 | Semilla dividida por temas: fechas relativas, 9 barberías y cuentas | D-132 | `funcionalidad/semilla-completa` | T10.239 | hecha |
| T10.241 | Semilla: cortes ofrecidos y portafolio | D-132, D-74 | `funcionalidad/semilla-completa` | T10.240 | hecha |
| T10.242 | Semilla: citas por volumen, pagos, anticipos y suscripciones | D-132, RN-12, RN-34 | `funcionalidad/semilla-completa` | T10.241 | hecha |
| T10.243 | Semilla: reseñas, avisos, asesor, listas y casos raros | D-132, RN-27 | `funcionalidad/semilla-completa` | T10.242 | hecha |
| T10.244 | Semilla: protección frente a tareas automáticas y pruebas | D-132, D-22 | `funcionalidad/semilla-completa` | T10.243 | hecha |
| T10.245 | Guía `docs/semilla-demo.md` y README | D-132 | `funcionalidad/semilla-completa` | T10.244 | hecha |
| T10.246 | Docs: decisión D-133, hoja de ruta E4D.AY y especificación del asesor | RN-27, D-133 | `funcionalidad/simulacion-fiel` | T10.245 | hecha |
| T10.247 | API: diccionario 2.6, fichas de frente y contrato | IA-04, IA-10, D-133 | `funcionalidad/simulacion-fiel` | T10.246 | hecha |
| T10.248 | API: el análisis no recomienda el corte que ya se lleva ni opciones casi iguales | IA-04, RN-30, D-133 | `funcionalidad/simulacion-fiel` | T10.247 | hecha |
| T10.249 | API: `evaluar:cortes` con razonamiento, `gemini-nano-banana-2.1` y fotos a 1024 px | IA-10, RN-27, D-133 | `funcionalidad/simulacion-fiel` | T10.248 | hecha |
| T10.250 | App: fotos a 1024 px y recorte a cabeza y hombros | IA-02, IA-10, RN-27, RN-IA-B, D-133 | `funcionalidad/simulacion-fiel` | T10.249 | hecha |
| T10.251 | Panel: copiar el contrato | D-131, D-133 | `funcionalidad/simulacion-fiel` | T10.247 | hecha |
| T10.252 | Docs: decisión D-134, hoja de ruta E4D.AZ y especificación del asesor | RN-27, D-134 | `funcionalidad/cambio-que-se-nota` | T10.251 | hecha |
| T10.253 | API: diccionario 2.7, fichas de difuminado y contrato | IA-04, IA-10, D-134 | `funcionalidad/cambio-que-se-nota` | T10.252 | hecha |
| T10.254 | API: el análisis mira el corte que ya se lleva y descarta lo que casi no cambia | IA-04, RN-30, RN-27, D-134 | `funcionalidad/cambio-que-se-nota` | T10.253 | hecha |
| T10.255 | API: `evaluar:cortes` muestra el corte actual, el cambio y los descartes | IA-10, RN-27, D-134 | `funcionalidad/cambio-que-se-nota` | T10.254 | hecha |
| T10.256 | App: flechas del deslizador visibles en los dos temas y contrato | IA-10, D-26, D-134 | `funcionalidad/cambio-que-se-nota` | T10.253 | hecha |
| T10.257 | Panel: copiar el contrato | D-131, D-134 | `funcionalidad/cambio-que-se-nota` | T10.253 | hecha |
| T10.258 | API: `GET /asesor-estilo/barberias` con `lat` y `lng`, distancia y orden por cercanía | IA-05, RN-BUS-A, D-135 | `funcionalidad/donde-hacertelo` | T10.257 | hecha |
| T10.259 | Panel: copiar el contrato | D-135 | `funcionalidad/donde-hacertelo` | T10.258 | hecha |
| T10.260 | App: contrato y una sola función de precios | D-135 | `funcionalidad/donde-hacertelo` | T10.258 | hecha |
| T10.261 | App: «Dónde hacértelo», encabezado, simulación, ubicación y avisos | IA-05, RN-BUS-A, RN-27, RN-IA-B, D-135 | `funcionalidad/donde-hacertelo` | T10.260 | hecha |
| T10.262 | App: tarjeta de barbería del corte y color de texto de reprogramar | IA-05, D-135 | `funcionalidad/donde-hacertelo` | T10.261 | hecha |
| T10.263 | App: la barbería abre con el servicio marcado y conserva el corte del asesor | RES-13, IA-05, D-135 | `funcionalidad/donde-hacertelo` | T10.262 | hecha |
| T10.264 | Docs: decisión D-135, hoja de ruta E4D.BA, especificación del asesor, pantallas y semilla | D-135 | `funcionalidad/donde-hacertelo` | T10.257 | hecha |
| T10.265 | App: latón en «Mejor opción», la tarjeta del asesor, la cuenta regresiva y «Cita lista» | D-137 | `funcionalidad/laton-en-su-sitio` | T10.264 | hecha |
| T10.266 | App: dejar neutro el latón del Resumen, Fecha y hora, Perfil, Ayuda y avisos | D-137 | `funcionalidad/laton-en-su-sitio` | T10.265 | hecha |
| T10.267 | App: selección en tinta en modo claro y pruebas de color y contraste | D-137, D-100 | `funcionalidad/laton-en-su-sitio` | T10.266 | hecha |
| T10.268 | Docs: identidad visual, decisión D-137, hoja de ruta y pantallas | D-137 | `funcionalidad/laton-en-su-sitio` | T10.267 | hecha |
| T10.269 | App: cabecera de Perfil, «Tu última visita», accesos con datos, Cuenta, Ayuda y bloque final, con sus pruebas | D-138 | `funcionalidad/perfil-con-vida` | T10.268 | hecha |
| T10.270 | Docs: decisión D-138, hoja de ruta, pantallas, identidad visual y especificación | D-138 | `funcionalidad/perfil-con-vida` | T10.269 | hecha |
| T10.271 | App: campana en su fila, nombre sin palabras cortadas y refresco al volver a Perfil, con sus pruebas | D-138 | `funcionalidad/perfil-con-vida` | T10.270 | hecha |
| T10.272 | Docs: ajustes de D-138, pantallas y especificación | D-138 | `funcionalidad/perfil-con-vida` | T10.271 | hecha |
| T10.273 | App: Perfil sin campana, conservando el refresco del perfil al volver, con sus pruebas | D-138 | `funcionalidad/perfil-con-vida` | T10.272 | hecha |
| T10.274 | Docs: Perfil sin campana en D-138, pantallas y especificaciones | D-138 | `funcionalidad/perfil-con-vida` | T10.273 | hecha |
| T10.275 | Contrato y API: una sola limpieza del celular de Ecuador y `normalizarTelefono`, con pruebas | D-139, AUT-05 | `funcionalidad/tu-cuenta` | T10.274 | hecha |
| T10.276 | API: métodos de acceso de la cuenta y cambio de correo, con pruebas | D-139, AUT-05, D-81 | `funcionalidad/tu-cuenta` | T10.275 | hecha |
| T10.277 | Panel: `/accion-cuenta` acepta el cambio de correo y celular personal como 09… | D-139 | `funcionalidad/tu-cuenta` | T10.276 | hecha |
| T10.278 | App: celular en Completar perfil, Editar perfil, Resumen de la reserva y Nueva cita | D-139 | `funcionalidad/tu-cuenta` | T10.275 | hecha |
| T10.279 | App: Contraseña y Eliminar cuenta según cómo entra la cuenta | D-139, D-56 | `funcionalidad/tu-cuenta` | T10.276 | hecha |
| T10.280 | App: cambiar el correo desde Editar perfil | D-139, AUT-05 | `funcionalidad/tu-cuenta` | T10.279 | hecha |
| T10.281 | Docs: D-139, especificación, pantallas, errores y hoja de ruta | D-139 | `funcionalidad/tu-cuenta` | T10.280 | hecha |
| T10.282 | App: silueta de lado en las dos cámaras, giro y encuadre de la selfie, textos y panel, con sus pruebas | D-136, D-127 | `funcionalidad/fotos-del-asesor` | T10.281 | hecha |
| T10.283 | App: tarjeta de instrucciones la primera vez y botón «?», con sus pruebas | D-136, RN-27 | `funcionalidad/fotos-del-asesor` | T10.282 | hecha |
| T10.284 | App: estado de cada foto en «Revisa tus fotos», con sus pruebas | D-136, D-133, RN-27 | `funcionalidad/fotos-del-asesor` | T10.283 | hecha |
| T10.285 | App: foto de lado en «Analizando», borde del paso y «Después» de Reprogramar, con sus pruebas | D-136, D-129 | `funcionalidad/fotos-del-asesor` | T10.284 | hecha |
| T10.286 | Docs: D-136, especificación, pantallas y hoja de ruta | D-136 | `funcionalidad/fotos-del-asesor` | T10.285 | hecha |
| T10.287 | Los tres repositorios: menos memoria en Jest y Vitest, temporizadores de TanStack Query, límites en `verificar.sh` y la regla de no correr dos suites a la vez | — | `tarea/T10.287-pruebas-ligeras` | T10.286 | hecha |
| T10.288 | API: `q` busca también en los servicios activos, palabra por palabra | BUS-02, D-140 | `funcionalidad/cliente-sin-fallos` | — | hecha |
| T10.289 | App: área táctil fija en los botones y foto y nombre de Perfil que abren Editar perfil (causa sin confirmar) | D-140 | `funcionalidad/cliente-sin-fallos` | — | hecha |
| T10.290 | App: botones en espera con indicador y texto de la acción | D-26, D-140 | `funcionalidad/cliente-sin-fallos` | T10.289 | hecha |
| T10.291 | App: confirmaciones que faltaban y error junto a la acción | D-140 | `funcionalidad/cliente-sin-fallos` | T10.290 | hecha |
| T10.292 | App: tiempos límite y sesión que no se cierra por fallos | AUT-03, D-140 | `funcionalidad/cliente-sin-fallos` | — | hecha |
| T10.293 | App: «Cerca de ti» rápido, cancelable y con avisos claros | RN-BUS-A, D-118, D-140 | `funcionalidad/cliente-sin-fallos` | — | hecha |
| T10.294 | App: borrar el buscador con «×» y resultados arriba | BUS-02, D-140 | `funcionalidad/cliente-sin-fallos` | T10.288 | hecha |
| T10.295 | App: un solo toque abre y regresa, y «atrás» desde un enlace no cierra la app | D-114, D-140 | `funcionalidad/cliente-sin-fallos` | — | hecha |
| T10.296 | App: favoritas en orden y reversión de un solo corazón | BUS-09, D-140 | `funcionalidad/cliente-sin-fallos` | — | hecha |
| T10.297 | App: Explorar, Ver todas y Mis citas al día al volver | D-138, D-140 | `funcionalidad/cliente-sin-fallos` | — | hecha |
| T10.298 | Documentación de D-140 | D-140 | `funcionalidad/cliente-sin-fallos` | T10.288 a T10.297 | hecha |
| T10.299 | App: hallazgos de la revisión (cola de favoritas por sesión, orden y «atrás» desde enlaces) | D-140 | `funcionalidad/cliente-sin-fallos` | T10.298 | hecha |
| T10.300 | App: unir cajas solapadas y no decir «más de una persona» de lado | D-136, D-141, RN-27 | `funcionalidad/estados-que-se-leen` | T10.299 | hecha |
| T10.301 | App: interruptor propio en Avisos y en Mi disponibilidad, con cambios en orden | NOT-07, D-141 | `funcionalidad/estados-que-se-leen` | T10.300 | hecha |
| T10.302 | App: paso Barbero con «Cualquiera» marcada, selección en tinta y «Sus trabajos» | RES-02, D-141 | `funcionalidad/estados-que-se-leen` | T10.301 | hecha |
| T10.303 | App: botón apagado en gris, y docs de D-141 | D-141 | `funcionalidad/estados-que-se-leen` | T10.302 | hecha |
| T10.304 | App: «Cambiar de barbero» dice con quién es la cita y quién está libre; foto en Fecha y hora | RES-11, D-101, D-141 | `funcionalidad/estados-que-se-leen` | T10.303 | hecha |
| T10.305 | App: la barbería se abre con lo que ya tenía el listado y pide los datos al apoyar el dedo | BUS-05, D-142 | `funcionalidad/carga-y-movimiento` | T10.304 | hecha |
| T10.306 | App: listas sin parpadeo y cascada de 4 pasos solo en la primera carga | BUS-06, D-142 | `funcionalidad/carga-y-movimiento` | T10.305 | hecha |
| T10.307 | App: fila de «Contraseña» fija y «Un momento…» para el cliente | AUT-05, D-139, D-142 | `funcionalidad/carga-y-movimiento` | T10.306 | hecha |
| T10.308 | App: un solo movimiento, cerrar hojas desde el asa, y docs de D-142 | D-26, D-142 | `funcionalidad/carga-y-movimiento` | T10.307 | hecha |
| T10.309 | App: pagar el anticipo es lo principal del detalle y «Falta pagar» para el cliente | PAG-02, D-89, D-143 | `funcionalidad/lo-que-toca-hacer` | T10.308 | hecha |
| T10.310 | App: cambiar servicio dice cómo quedaría la cita y si cabe | D-83, D-112, D-143 | `funcionalidad/lo-que-toca-hacer` | T10.309 | hecha |
| T10.312 | App: servicios por precio, cuenta en horas hasta mañana, Ver todas sin conexión y docs de D-143 | D-101, D-143 | `funcionalidad/lo-que-toca-hacer` | T10.310 | hecha |
| T10.313 | API: `radioKm`, `libreManana`, `calificacionMinima`, orden recomendado y «Mejor valoradas» sin ocultar | BUS-01, BUS-03, BUS-04, D-144 | `funcionalidad/cerca-y-libre` | T10.316 | hecha |
| T10.314 | App: fila rápida y hoja de filtros con el mismo estado | BUS-03, BUS-04, RN-BUS-A, D-144 | `funcionalidad/cerca-y-libre` | T10.317 | hecha |
| T10.315 | App: orden al abrir, aviso de lejanía, sin resultados y hora de la tarjeta | BUS-01, D-144 | `funcionalidad/cerca-y-libre` | T10.314 | hecha |
| T10.316 | Docs: D-144, especificación de búsqueda, reglas, pantallas y hoja de ruta | D-144 | `funcionalidad/cerca-y-libre` | T10.312 | hecha |
| T10.317 | API: aceptación de la política con la fecha límite vigente | PAG-02, D-143, D-144 | `funcionalidad/cerca-y-libre` | T10.313 | hecha |
| T10.318 | App: sin destello claro al cambiar de pantalla (tema de la navegación, ventana y pestañas) | D-26, D-142 | `funcionalidad/cerca-y-libre` | T10.315 | hecha |
| T10.319 | App: los días dicen «No está» o «Cerrado» y «N libres» sustituye a los puntos | RES-03, D-110, D-145 | `funcionalidad/reserva-sin-dudas` | T10.318 | hecha |
| T10.320 | App: bloques por la mañana, tarde y noche, «Horas de la barbería» solo si difiere y tarjeta de la reserva | RES-04, D-145 | `funcionalidad/reserva-sin-dudas` | T10.319 | hecha |
| T10.321 | App: resumen con el plazo según la hora actual, «Tu cita» en la barra y aviso de distancia | RN-13, RN-BUS-A, D-145 | `funcionalidad/reserva-sin-dudas` | T10.320 | hecha |
| T10.322 | Docs: D-145, pantallas, identidad visual y hoja de ruta | D-145 | `funcionalidad/reserva-sin-dudas` | T10.321 | hecha |
| T10.323 | API y app: anticipo previsto antes de confirmar | RN-34, D-89, D-146 | `funcionalidad/claro-antes-de-confirmar` | T10.322 | hecha |
| T10.324 | API y app: cambiar servicio y hora a la vez | RES-11, RN-23, RN-36, D-146 | `funcionalidad/claro-antes-de-confirmar` | T10.323 | hecha |
| T10.325 | API: fotos de los servicios sin repetir | BUS-06, D-99, D-146 | `funcionalidad/claro-antes-de-confirmar` | T10.324 | hecha |
| T10.326 | Docs: D-146, especificaciones, pantallas y hoja de ruta | D-146 | `funcionalidad/claro-antes-de-confirmar` | T10.325 | hecha |
| T10.327 | Panel: marco dividido del acceso y token `colorBordeSecundario` | D-147, D-26 | `funcionalidad/acceso-panel` | T10.326 | hecha |
| T10.328 | Panel: Iniciar sesión alineado a la app (orden, credenciales, espera y portada) | AUT-02, D-117, D-140, D-147 | `funcionalidad/acceso-panel` | T10.327 | hecha |
| T10.329 | Panel: Crear cuenta dividido, `RequisitosClave` vivos y pasos de alta | AUT-01, D-53, D-116, D-147 | `funcionalidad/acceso-panel` | T10.328 | hecha |
| T10.330 | Panel y docs: sesión terminada con regreso por estado del router y D-147 | AUT-03, AUT-04, AUT-08, D-12, D-147 | `funcionalidad/acceso-panel` | T10.329 | hecha |
| T10.331 | CI y docs: CI ligero en `api`, `web` y `frontend` y D-148 | D-148, D-29 | `funcionalidad/ci-ligero` | T10.330 | hecha |
| T10.332 | API: `TokenRenovacion` (`sesionId`, `cliente`, `iniciadaEn`, índices y purga diaria), verificación de `sid`, rutas `/autenticacion/panel/*` con cookie `HttpOnly`, CORS/Origin, gracia 30 s, detección de reutilización y bloqueo `FOR UPDATE` | AUT-03, AUT-04, D-03, D-17, D-149 | `funcionalidad/sesion-segura` | T10.331 | hecha |
| T10.333 | Panel: cookie `HttpOnly` en `/autenticacion/panel/*`, limpieza de `barberly.tokenRenovacion`, indicio sin llamada en primera visita, inactividad 12 h (con `/tablero` activo), `navigator.locks` y cierre entre pestañas conservando D-147 | AUT-03, AUT-04, D-12, D-147, D-149 | `funcionalidad/sesion-segura` | T10.332 | hecha |
| T10.334 | API, panel y app: `POST /usuarios/yo/sesiones/cerrar-otras` y `POST /autenticacion/cerrar-sesiones` con borrado de push, flujo de Cambiar contraseña y `/accion-cuenta` con reintento seguro sin guardar contraseñas | AUT-06, AUT-07, D-56, D-139, D-149 | `funcionalidad/sesion-segura` | T10.332, T10.333 | hecha |
| T10.335 | Docs: D-149, `autenticacion.md`, `reglas.md`, `errores.md`, `pantallas.md`, `hoja-de-ruta.md`, OpenAPI, Bruno, READMEs (mismo dominio principal con HTTPS y `localhost` en desarrollo) y pendiente E4D.BQ | D-149 | `funcionalidad/sesion-segura` | T10.334 | hecha |
| T10.336 | API: `tambienAtiende` en `POST /barberias`, `atiende` / `nombreVisible` / `serviciosIds` en `PATCH personal` para propietario propio con cupo, concurrencia, `BARBERO_CON_CITAS`, auditoría y reactivación/invitación sin activar perfil | ADM-04, RN-25, D-07, D-96, D-150 | `funcionalidad/dueno-barbero` | T10.335 | hecha |
| T10.337 | API: `barberoId`/`puedeEditarHorario` en `GET /usuarios/yo`, portafolio propio para propietario, `mis-redes?perfil=`, `actividad-barberos` con `ACTIVO && atiende`, push deduplicado y bloqueos propios sin aprobación | D-18, D-80, D-84, D-150 | `funcionalidad/dueno-barbero` | T10.336 | hecha |
| T10.338 | App: `esMembresiaBarbero`, `barberoId` obligatorio en agenda, bloqueos, pausa rápida, citas y horarios (`GET /horarios` sin filtro), `?perfil=barbero`, aviso de propietario y `FilaPanelWeb` | AUT-08, AUT-09, D-10, D-150 | `funcionalidad/dueno-barbero` | T10.337 | hecha |
| T10.339 | Panel y docs: pregunta obligatoria en Registrar barbería, «Yo también atiendo clientes», «Propietario · Atiende», detalle completo, «Dejar de atender», límite vs suscripción suspendida y D-150 | AUT-10, ADM-04, D-96, D-150 | `funcionalidad/dueno-barbero` | T10.338 | hecha |
| T10.340 | API: 4 plantillas de correo Barlis con logo PNG inline (`cid`) y vista previa, adjuntos SMTP y `latitud`/`longitud` + `telefonoPropietario` opcionales en `POST /barberias` | AUT-01, AUT-07, AUT-10, D-58, D-81, D-151 | `funcionalidad/registro-sin-tropiezos` | T10.339 | hecha |
| T10.341 | Panel y app: `getIdToken(true)` tras `updateProfile`, fallo visible de envío, cuenta regresiva 60 s y 429 en espera, tope 10 min por `uid`, marco dividido/Gmail/«Corregirlo» y aviso entre pestañas por `BroadcastChannel` en `/accion-cuenta` | AUT-01, D-40, D-81, D-149, D-151 | `funcionalidad/registro-sin-tropiezos` | T10.340 | hecha |
| T10.342 | Panel: entrada directa de `/registro` a `/registrar-barberia`, dos opciones en `/sin-acceso`, `/completar-perfil` sin teléfono para no propietarios y `/registrar-barberia` dividido con mapa, celular personal, sin descripción, bloqueo de doble clic y destino `/configurar` | AUT-08, AUT-10, D-13, D-53, D-150, D-151 | `funcionalidad/registro-sin-tropiezos` | T10.341 | hecha |
| T10.343 | Panel, app y docs: ejemplo `09XXXXXXXX`, campos base con borde `colorBordeSecundario`, foco en tinta y autocompletado temático, Equipo (borde, redirección, «Sin servicios asignados» único y aviso de despublicación según `publicacion.ts`) y D-151 | ADM-04, D-07, D-116, D-147, D-151 | `funcionalidad/registro-sin-tropiezos` | T10.342 | hecha |
| T10.344 | API: evaluación, bloqueo, horario propio, pin y contrato | D-152, ADM-13, PNL-03 | `funcionalidad/configurar-publicar` | T10.343 | hecha |
| T10.345 | Panel: lista compartida de pasos y destinos | D-152, ADM-13, PNL-03 | `funcionalidad/configurar-publicar` | T10.344 | hecha |
| T10.346 | Panel: inicio, ayudas y aviso de publicación | D-152, ADM-13, PNL-03 | `funcionalidad/configurar-publicar` | T10.345 | hecha |
| T10.347 | Panel y docs: contraste, correo, registro y D-152 | D-152, ADM-13, PNL-03 | `funcionalidad/configurar-publicar` | T10.346 | hecha |

## Etapa 5 (semanas 9 y 10). Dinero e inteligencia del negocio

Demo: anticipo pagado con Payphone en modo de prueba, estadísticas y resumen semanal por IA en el panel. **En esta etapa arranca la prueba cerrada de Google Play (12 testers, 14 días).**

| Func. | Rama del PR | Tareas | Entrega |
| --- | --- | --- | --- |
| E5.A | `funcionalidad/anticipo` | T6.11 | Especificación del flujo de pago del anticipo (la configuración ya está en `panel-2.md`); la de estadísticas pasó a E5.C (T6.1) |
| E5.B | `funcionalidad/anticipo` | T6.5 | PAG-04 a PAG-07, D-24, D-61 a D-65; desbloquea el interruptor del anticipo |
| E5.C | `funcionalidad/panel-estadisticas` | T6.1, T6.2, T6.3, T6.9, T6.4, T6.10, T6.6 | EST-01 a EST-08, HU-ADM-04, HU-EST-01 a HU-EST-03, IA-12, D-85; Estadísticas en el menú del panel 2.0, exportar CSV y resumen semanal con IA en la bandeja del panel |
| E5.G | `funcionalidad/devoluciones-riesgo` | T6.12, T6.7, T6.13, T6.14 | Devoluciones, pausa de anticipos y riesgo de ausencia (D-91 a D-93) |
| E5.H | `funcionalidad/suscripcion` | T6.15 | Suscripción de barberías, permisos, prueba, gracia y activación (D-94 a D-98) |
| E5.F | `funcionalidad/pagos-local-riesgo` | T4.5, T9.14 | PAG-02, PAG-03; Pagos en el menú del panel 2.0 (salió de E5.C) |
| E5.D | `chore/prueba-cerrada` | T6.13 | API: aislar cuentas Payphone con credenciales ilegibles al arrancar | D-24, D-87 | `fix/cuentas-payphone-arranque` | T6.5 | pendiente |
| T6.8 | Prueba cerrada de Google Play |
| E5.E | `funcionalidad/asesor-de-la-app` | T5.10, T5.11, T5.12, T5.13 | Asesor mixto sin elegir barbería (D-48 a D-50) |

| ID | Tarea | Códigos | Rama | Depende | Estado |
| --- | --- | --- | --- | --- | --- |
| T6.1 | API (`docs/`): decisión D-85 (periodos, fórmulas de ingresos, ocupación, mapa de calor, clientes, asesor, CSV, resumen semanal con IA y punto único de suscripción), `especificaciones/estadisticas.md`, `RN-EST-A` a `RN-EST-E`, `RESUMEN_SEMANAL` en `notificaciones.md`, `pantallas.md` y hoja de ruta | §3.9, IA-12, RN-37, RN-38, D-85 | `tarea/panel-estadisticas-t1` | Etapa 4C | hecha |
| T6.11 | Especificación del flujo de pago del anticipo (cobro, webhook, vencimiento y devolución) y sus Dudas; la configuración ya está decidida (D-61 a D-65, `panel-2.md`) | §3.8, §4.6 | `docs/pagos-anticipo` | Etapa 4C | hecha |
| T4.5 | API: pagos de la barbería con filtros y corregir pago (`PATCH /pagos/:id`); las citas pasaron a T9.6 | PAG-02, PAG-03, D-47 | `feat/administracion-pagos` | T6.11 | pendiente |
| T6.5 | API, app y panel: cobro de prueba, cuenta por barbería, aceptación, confirmación y reverso tardío (D-86 a D-90). Devoluciones por cancelación y riesgo quedan en B (D-91 a D-93) | PAG-04 a PAG-07, RN-34, RN-35, RN-PAG-D a RN-PAG-F, SEG-16, D-24, D-61 a D-65 | `feat/pagos-anticipo` | T4.9, T9.11, T9.12, T6.11 | hecha |
| T6.2 | API: `GET /barberias/:id/estadisticas` (periodos y periodo anterior, tarjetas con ocupación, ingresos por barbero, día y método en SQL) y punto único `funcionalidadDisponible` en `src/compartido/plan.ts`; contrato en los 3 repos | EST-01 a EST-03, RN-37, RN-38, RN-EST-A, RN-EST-B, HU-EST-01, D-85 | `tarea/panel-estadisticas-t2` | T6.1 | hecha |
| T6.3 | API: `GET /barberias/:id/estadisticas/demanda` (ocupación por barbero, mapa de calor, cancelaciones, ausencias, servicios y asesor) e índice `consultas_estilo (barberiaId, creadoEn)` | EST-04 a EST-06, RN-EST-B, HU-EST-02, D-85 | `tarea/panel-estadisticas-t3` | T6.2 | hecha |
| T6.9 | API: clientes del periodo (nuevos, recurrentes, frecuentes y sin visitas en 45 días) en `demanda` y `GET /barberias/:id/estadisticas/exportar` (CSV con BOM y fórmulas neutralizadas) | EST-07, EST-08, RN-EST-C, RN-EST-D, HU-EST-03, D-85 | `tarea/panel-estadisticas-t4` | T6.3 | hecha |
| T9.14 | Panel: Pagos (19:1366) y Corregir pago (19:1426) en el menú del panel 2.0 | PAG-02, PAG-03, D-47 | `feat/panel-pagos` | T4.5, T9.4 | pendiente |
| T6.4 | Panel: `/estadisticas` en el menú (Negocio, `ChartColumn`), filtros de periodo y barbero, tarjetas con variación, gráficos de ingresos en SVG sin dependencias y esqueletos | ADM-11, EST-01 a EST-03, HU-EST-01, D-10, D-85 | `tarea/panel-estadisticas-t5` | T6.2, T9.4 | hecha |
| T6.10 | Panel: ocupación, mapa de calor (cuadrícula con tabla accesible), cancelaciones, servicios, asesor, clientes ("Sin visitas en 45 días" distinto de "Por recuperar") y botón Exportar CSV | EST-04 a EST-08, HU-EST-02, HU-EST-03, D-85 | `tarea/panel-estadisticas-t6` | T6.9, T6.4 | hecha |
| T6.6 | API y panel: resumen semanal con IA (trabajo `resumir-semana`, `ResumenSemanal`, plantilla sin IA, aviso `RESUMEN_SEMANAL` en la bandeja del panel y tarjeta en `/estadisticas`) | IA-12, RN-EST-E, D-23, D-84, D-85 | `tarea/panel-estadisticas-t7` | T6.3, T6.4 | hecha |
| T6.12 | API, app y panel: devolución del anticipo, evidencia, bandeja y pausa por vencimiento o reclamo | PAG-07, RN-35, D-91, D-92 | `feat/devoluciones-anticipo` | T6.5 | pendiente |
| T6.14 | API: reservar el intento de reverso, llamar a la pasarela fuera de la transacción y recuperar resultados inciertos | PAG-07, D-91, SEG-16 | `fix/reverso-fuera-transaccion` | T6.12 | pendiente |
| T6.15 | API, app y panel: ciclo de suscripción, límites de plan, pago simulado y comando de administración | S1 a S7, A4, D-94 a D-98 | `feat/suscripcion-barberias` | T6.14 | pendiente |
| T6.7 | API y app: riesgo de ausencia (reglas) y anticipo solo cuando hay riesgo | IA-11, D-23 | `feat/riesgo-ausencia` | T6.5 | pendiente |
| T6.8 | EAS Build de producción, ficha interna e inicio de la prueba cerrada | §13.2, D-25 | `chore/prueba-cerrada` | Etapa 4 | pendiente |
| T5.10 | Especificación del asesor mixto, lista fija de estilos y Pruébatelo por estilo | IA-03, IA-04, IA-10, D-48, D-49, D-50 | `docs/asesor-de-la-app` | T5.7 | hecha |
| T5.11 | API: POST /asesor-estilo sin barbería, "Dónde hacértelo", Pruébatelo por estilo y lectura completa del multipart antes de rechazar (Android muestra "sin conexión" si se corta la subida) | IA-03, IA-04, IA-05, IA-10, RN-27, D-48 a D-50 | `feat/asesor-de-la-app` | T5.10, T2.3 | hecha |
| T5.12 | App: asesor desde la pestaña sin elegir barbería, "Dónde hacértelo" y renovar el token antes de subir la foto | IA-02, IA-04, IA-05, IA-10, D-48, D-50 | `feat/movil-asesor-de-la-app` | T5.11 | hecha |
| T5.13 | App y API: simplificar "Tu corte ideal" (chips de rasgos, carrusel horizontal 1 por página, un solo Pruébatelo y motivo en una frase de hasta 120 caracteres) | IA-03, IA-04, IA-10, RN-30, D-48 a D-50 | `feat/asesor-resultados-simple` | T5.12 | hecha |

## Etapa 6 (semanas 11 y 12). Piloto y publicación

Entrega: MVP estable en Google Play. Se cierra con los 14 casos PO de DERCAS §12.2.

| Func. | Rama del PR | Tareas | Entrega |
| --- | --- | --- | --- |
| E6.A | `funcionalidad/operacion` | T7.6, T7.1 | D-25, SEG-10 |
| E6.B | `funcionalidad/pruebas-obligatorias` | T7.2, T7.3, T7.5, T7.7 | 14 casos PO y Maestro |
| E6.C | `fix/textos-errores` | T7.4 | Errores y textos |
| E6.D | `chore/publicacion` | T7.8 | Barberly en Google Play |
| E6.E | `funcionalidad/pagina-comercial` | T7.9 | Página comercial pública de Barlis con demo y acceso al registro |

| ID | Tarea | Códigos | Rama | Depende | Estado |
| --- | --- | --- | --- | --- | --- |
| T7.6 | Entornos staging y producción, Sentry, PostHog, EAS Update y despliegue automático | D-25, §13.1 | `chore/operacion` | Etapa 5 | pendiente |
| T7.1 | Auditoría de acciones críticas | SEG-10, §11.7 | `feat/seguridad-auditoria` | Etapa 5 | pendiente |
| T7.2 | Repaso de aislamiento entre barberías, roles y concurrencia | PO-05 a PO-07, SEG-04, SEG-07 | `test/seguridad-aislamiento` | Etapa 5 | pendiente |
| T7.3 | Repaso de privacidad de fotos (también "Pruébatelo") | PO-14, RN-27, RN-31, SEG-13 | `test/seguridad-fotos` | Etapa 5 | pendiente |
| T7.4 | Revisión de errores y textos de la app y del panel | SEG-08, §10.6 | `fix/textos-errores` | Etapa 5 | pendiente |
| T7.5 | Los 14 casos PO en verde y casos adicionales de §12.2 | §12.2, §12.5 | `test/casos-obligatorios` | T7.2, T7.3 | pendiente |
| T7.7 | Flujos de Maestro (registro, reserva y cancelación) en CI | D-25 | `test/maestro` | T7.6 | pendiente |
| T7.8 | Piloto con barberías reales, ficha de la tienda, política de privacidad y producción | §12.4, §13.2 | `chore/publicacion` | T6.8 | pendiente |
| T7.9 | Panel web: página pública para barberías, demo local de la reserva, vistas por rol y planes | D-10, D-26, D-79, D-94 a D-98 | `tarea/pagina-comercial` | E5.H | en-curso |

## Pendientes Debería y Podría

Se programan al cerrar la etapa de su módulo, si hay tiempo: BUS-03, RES-12, AGE-06, AGE-07, IA-08, IA-09, NOT-05, NOT-06, NOT-07.

Seguridad / despliegue diferidos:
- **Obligatorio antes de publicar en Play (D-139, D-149):** al cambiar el correo, ofrecer cerrar las sesiones de los demás dispositivos (el cierre tras cambiar o restablecer la contraseña ya quedó cubierto en E4D.BP / D-149).
- **Pendiente E4D.BQ (D-149):** política de contenido (CSP), lista de sesiones activas y reautenticación en acciones delicadas.
- **Obligatorio antes de publicar en Play (RN-27, D-129):** si Android cierra la app a mitad de un análisis, las fotos temporales quedan en la caché. Guardarlas en una carpeta propia y vaciarla al abrir la app.
- Textos legales (D-118): `legal-lopdp.md` (punto 6 de la sección de datos) dice que la ubicación se solicita solo al tocar «Cerca de ti»; con D-118 la app también la usa, sin pedirla, si el permiso ya estaba concedido. Revisar el texto antes de publicar en Play Store.
- Proteger la apertura con huella o rostro (opcional, desde Perfil). La sesión ya se mantiene abierta, así que protege la app en vez de reemplazar el inicio de sesión. Requiere módulo nativo y una compilación nueva (D-117).
- Token de solo lectura dedicado para el tablero TV (`/tablero`) en lugar de mantener abierta la sesión del propietario en el dispositivo del local (D-82).
- Android App Links (`https://` verificado con `/.well-known/assetlinks.json`) al tener dominio propio para abrir la app directamente desde los QR de barbería y barbero (D-82, D-109).
- Enlace corto con nombre y «reservas desde tu enlace» para el barbero cuando haya dominio propio (D-109).
- Notificaciones push del navegador (Web Push) en el panel web del propietario (D-84).

Mejoras `[API]` diferidas de E4B.P para evaluar después:
- "Próximo libre" por barbero (`proximoHorarioLibre` en `GET /barberias/:id/barberos?servicioId=`).
- Ordenar servicios arrastrando (campo `orden` en `Servicio` y `PATCH /barberias/:id/servicios/orden`).
- Calificación y citas del mes para todos los barberos en `GET /barberias/:id/personal`.
- Dirección de la barbería en `membresias[].barberia` de `GET /usuarios/yo`.
- `fechaMasAntigua` en avisos `CITAS_SIN_CERRAR` de `GET /barberias/:id/resumen`.
- Pagos (D-91): incorporar feriados de Ecuador al calendario de devoluciones.
- Reservas y agenda (D-105): extraer una validación común del servicio y del anticipo (RN-23, RN-36) entre `cambiarServicioCita` (`reservas/servicio.ts`) y `validarServicioRealizado` (`agenda/servicio.ts`), para que el orden y los mensajes no se separen con el tiempo.
- Reservas y agenda (D-107, RES-16): `POST /barberias/:id/citas` con la misma `claveIdempotencia` y un cuerpo distinto hoy devuelve 200 con la cita existente sin comparar los datos. Evaluar responder 422 cuando los datos no coinciden con los de la primera cita (la app ya renueva la clave al cambiar cualquier dato, así que no la afecta).
- App, pruebas (D-107): `pruebas/persistencia-cache.prueba.tsx` deja dos manejadores abiertos (temporizadores) que obligan a Jest a forzar el cierre de un worker («A worker process has failed to exit gracefully»); detectados con `--detectOpenHandles` al validar E4D.Y. Cerrarlos en el `afterEach` de esa suite.
- App, archivos temporales (D-72, D-109): si `File.write` falla a mitad en `escribirImagenTemporal` (`frontend/src/asesor/guardar-galeria.ts`), el archivo parcial queda en `Paths.cache` porque el `finally` solo borra una URI ya devuelta. Afecta a «Guardar QR» del barbero y a Pruébatelo (RN-27). Borrarlo dentro de `escribirImagenTemporal` si la escritura falla.

- Panel, confirmaciones (D-105; sin implementar): confirmar «Cerrar sesión» en el panel, como ya hace la app.
- Panel, confirmaciones (D-105; sin implementar): revisar si «Aprobar» un bloqueo de un barbero cancela citas (O1, D-80) y, si es así, pedir confirmación.
- Panel, confirmaciones (D-105; sin implementar): revisar «Guardar horarios» cuando hay citas afectadas (Figma 18:1424, `PUT /barberias/:id/horarios`) y qué confirma hoy.
- Panel, confirmaciones (D-105; sin implementar): confirmar al conectar PayPhone real (junto con las suscripciones reales con PayPhone, P0 de la auditoría funcional del 16 dic); el modo de prueba (D-24) no lo necesita.
- Suscripciones (D-94): definir la eliminación o anonimización tras los 90 días de retención.
- Textos legales (D-116): `legal-lopdp.md` (líneas 21 y 48) dice que el teléfono se proporciona al crear la cuenta; actualizar antes de publicar en Play Store: el teléfono se pide al reservar la primera cita.
- Textos legales (D-114): `legal-lopdp.md` menciona Perfil → Notificaciones y Perfil → Asesor de estilo, rutas que ya no existen; corregir al revisar los textos legales, antes de publicar en Play Store.
- App, Perfil y Bandeja (D-114): migrar a `EncabezadoPantalla` Premium Ver todas, Mis trabajos y Mi disponibilidad.
- App, portafolio (D-114): mostrar aviso si falla el refresco de Mis trabajos mientras conserva fotos.
- App, E4D.AG: revisar en teléfono la Bienvenida (claro y oscuro, escala de letra 1,3, lector de pantalla), «Explorar sin cuenta», la hoja «Crea tu cuenta para…» y que los botones secundarios sobre la foto sigan legibles con `colorBordeSecundario`.
- API, E4D.AG (D-115): `libreHoy=true` sin sesión (30 por minuto por IP) puede ocupar la cola de 4 cálculos simultáneos con muchas IP; evaluar un tope global para invitados.
- App, E4D.AF: revisar en teléfono las pantallas de ambos modos, con claro y oscuro, escala de letra 1,3, lector de pantalla y capturas de Maestro.
