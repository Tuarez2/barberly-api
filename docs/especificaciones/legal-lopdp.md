# Borrador legal: Términos de uso, Política de privacidad (LOPDP) y Eliminación de cuenta

> **BORRADOR: requiere revisión legal.** Este documento sirve como contenido base en español para las páginas públicas `/terminos`, `/privacidad` y `/eliminar-cuenta` del panel web (`barberly-panel`, D-53 y D-56), conforme a la Ley Orgánica de Protección de Datos Personales de Ecuador (LOPDP) y a las políticas de publicación de Google Play (RNF-22). Antes de publicar en producción, un abogado debe revisar este texto y completar los datos marcados entre `[corchetes]`.

- **Versión vigente inicial (`VERSION_TERMINOS_VIGENTE`):** `2026-12`
- **Rutas públicas en el panel web (sin sesión):** `/terminos`, `/privacidad`, `/eliminar-cuenta`

---

## 1. Borrador de Términos de uso (`/terminos`)

**BORRADOR: requiere revisión legal — Versión 2026-12**

### 1.1 Identificación del servicio
Barberly es una plataforma tecnológica operada por `[Nombre o razón social del titular]`, con RUC `[RUC]` y domicilio en `[Ciudad, provincia, Ecuador]`, correo de contacto `[correo@dominio.ec]` ("Barberly"). Permite a clientes descubrir barberías, agendar y gestionar citas, recibir avisos y utilizar un asesor de estilo con inteligencia artificial, y a barberías administrar su agenda, servicios y personal.

### 1.2 Aceptación y cambios de versión
Al marcar la casilla de aceptación al crear una cuenta o completar tu perfil aceptas estos Términos y la Política de privacidad. Guardamos la fecha y la versión aceptada (`versionTerminos`). Si actualizamos los Términos de forma sustancial, incrementaremos la versión y te pediremos aceptarlos nuevamente antes de continuar usando la aplicación o el panel web.

### 1.3 Cuenta y veracidad de datos
Debes ser mayor de 18 años (o contar con autorización de tu representante legal) y proporcionar información veraz (nombre, correo verificado y teléfono). Eres responsable de la seguridad de tu cuenta y de la actividad realizada con ella. Barberly puede suspender o desactivar cuentas que incumplan estos Términos o realicen un uso fraudulento o abusivo.

### 1.4 Reservas, cancelaciones y reseñas
- Las barberías son responsables directas de los servicios prestados, precios, horarios y atención en el local; Barberly actúa como intermediario tecnológico.
- Cada barbería fija su plazo mínimo de cancelación y, cuando aplique, las condiciones de anticipo mostradas antes de confirmar la cita.
- Las reseñas solo pueden publicarse tras completar una cita real, deben reflejar una experiencia genuina, no pueden incluir enlaces, lenguaje ofensivo ni datos personales de terceros, y pueden ser reportadas por la barbería para revisión manual.

### 1.5 Asesor de estilo con inteligencia artificial
Las recomendaciones de corte y las imágenes generadas por "Pruébatelo" son orientativas y constituyen una simulación. No garantizan un resultado idéntico al corte físico, que depende del criterio del barbero y de las características reales del cabello.

### 1.6 Limitación de responsabilidad y ley aplicable
Barberly se ofrece "tal cual" y no garantiza disponibilidad ininterrumpida por fallas de red o de terceros. Estos Términos se rigen por las leyes de la República del Ecuador; cualquier controversia se someterá a los jueces competentes de `[Ciudad, Ecuador]`.

---

## 2. Borrador de Política de privacidad (`/privacidad`)

**BORRADOR: requiere revisión legal — Versión 2026-12**

Esta Política explica cómo `[Nombre o razón social del titular]` trata tus datos personales conforme a la **Ley Orgánica de Protección de Datos Personales del Ecuador (LOPDP)** y su reglamento.

### 2.1 Responsable del tratamiento y contacto
- **Responsable:** `[Nombre o razón social del titular]` · RUC `[RUC]`
- **Domicilio:** `[Dirección, ciudad, Ecuador]`
- **Correo para derechos de datos personales (LOPDP):** `[privacidad@dominio.ec]`

### 2.2 Datos personales que tratamos
1. **Cuenta y perfil:** nombre, correo electrónico, número de teléfono, identificador de autenticación de Firebase y, si decides subirla, foto de perfil.
2. **Citas y actividad:** barbería, servicio, barbero asignado, fecha y hora, notas para el barbero, historial de estados, reseñas publicadas, barberías favoritas, inscripciones en lista de espera y preferencias de notificación.
3. **Foto de referencia para una cita (opcional):** imagen del estilo deseado que subes voluntariamente para mostrársela a tu barbero.
4. **Asesor de estilo con IA (opcional, con consentimiento previo explícito):**
   - Tu foto del rostro se envía cifrada en tránsito al proveedor de IA (Google Gemini, bajo un plan cuyos términos excluyen usar los datos para entrenar modelos) **únicamente en memoria** para generar recomendaciones de corte o una simulación ("Pruébatelo").
   - **Nunca almacenamos la foto de tu rostro ni la imagen simulada** en servidores, discos, base de datos, registros técnicos ni almacenamiento del teléfono (RN-27).
   - Solo guardamos los rasgos textuales generales y la recomendación devuelta, junto con la fecha de tu consentimiento, el cual puedes retirar en cualquier momento desde tu Perfil.
5. **Notificaciones push:** token del dispositivo (Expo Push Service) y plataforma (Android/iOS), más el historial de notificaciones de tu bandeja en la app.
6. **Ubicación (opcional y bajo demanda):** solo se solicita cuando tocas **"Cerca de ti"** en Explorar. Tus coordenadas (`lat`, `lng`) se usan únicamente en memoria para ordenar las barberías por distancia y calcular los kilómetros en esa consulta; **nunca las almacenamos** en base de datos, caché ni registros técnicos.

7. **Clientes sin cuenta registrados por una barbería (Pendiente de revisión legal):** la barbería puede registrar el nombre y el teléfono de una persona que no tiene cuenta en Barberly, solo para gestionar su cita (agendar, atender y contactarla por esa cita). En este caso la barbería es la responsable del tratamiento y Barberly lo trata por su cuenta, como encargado del tratamiento. Conservación: mientras la cita exista en el historial de la barbería, según los plazos de la sección 2.5; no se usan para otros fines ni se envían avisos a esa persona. Para pedir su eliminación, la persona puede escribir a la barbería o al contacto de Barberly de la sección 2.1 (`[privacidad@dominio.ec]`).
8. **Fotos de trabajos en el portafolio de barberos (imágenes de terceros, Pendiente de revisión legal):** los barberos pueden publicar fotografías de cortes realizados en su portafolio público dentro de Barberly. Antes de subir cada imagen, el barbero debe confirmar expresamente que cuenta con el permiso de la persona fotografiada (se recomienda tomar la foto de lado o de espalda, sin mostrar el rostro) y Barberly registra quién confirmó dicho permiso y en qué fecha; además se eliminan los metadatos EXIF/XMP al procesar la imagen. Cualquier persona que aparezca en una foto de portafolio (o su representante) puede solicitar su retiro inmediato directamente a la barbería o escribiendo a `[soporte@dominio.ec]` indicando la barbería o el barbero y la foto a retirar; el propietario de la barbería y el propio barbero también pueden eliminarla en cualquier momento desde la plataforma.

### 2.3 Finalidades y bases de legitimación (art. 7 LOPDP)
- **Ejecución de la relación contractual:** crear tu cuenta, gestionar reservas, avisos esenciales de cita creada o cancelada, y permitir la operación de las barberías.
- **Consentimiento explícito:** uso del Asesor de estilo con IA (consentimiento específico y revocable), recepción de notificaciones opcionales (recordatorios, lista de espera y reseñas), carga de foto de perfil o de referencia y uso puntual de ubicación.
- **Cumplimiento de obligaciones legales e interés legítimo:** conservación anonimizada de registros de citas, pagos y bitácora de auditoría para integridad contable y prevención de fraude.

### 2.4 Encargados y transferencias internacionales
Para prestar el servicio utilizamos proveedores tecnológicos que pueden procesar datos fuera del Ecuador bajo salvaguardas contractuales adecuadas:
- **Google Firebase Authentication:** gestión segura del acceso con correo/contraseña y Google.
- **Google Gemini API (plan de pago sin entrenamiento):** procesamiento efímero en memoria de la foto del Asesor de estilo.
- **Expo Push Service / Google FCM / Apple APNs:** entrega de notificaciones push a tus dispositivos.
- **Proveedor de infraestructura y almacenamiento de archivos (`[Proveedor hosting / S3]`):** alojamiento de la API, base de datos y fotos autorizadas (portadas, foto de perfil y foto de referencia temporal).

### 2.5 Plazos de conservación
- **Foto del rostro (Asesor IA y "Pruébatelo"):** 0 segundos tras finalizar la solicitud (descartada en memoria).
- **Ubicación del cliente:** 0 segundos tras responder la búsqueda (nunca guardada).
- **Foto de referencia de cita:** eliminada automáticamente cuando la cita pasa a completada, cancelada o ausente (RN-31).
- **Bandeja de notificaciones:** purgada automáticamente a los **60 días**.
- **Nombre y teléfono de clientes sin cuenta (registrados por la barbería, Pendiente de revisión legal):** mientras la cita exista en el historial de la barbería; no se usan para otros fines y se borran cuando la barbería o la persona lo solicitan (ver 2.2, punto 7), conservando solo el registro anonimizado de la cita.
- **Fotos de portafolio de barberos (imágenes de terceros, Pendiente de revisión legal):** mientras la barbería esté publicada y la membresía del barbero esté activa; se ocultan si el barbero queda inactivo y se eliminan definitivamente junto con su archivo cuando las borra el barbero o el propietario, cuando la persona fotografiada solicita su retiro a `[soporte@dominio.ec]` o cuando el barbero elimina su cuenta.
- **Cuenta y datos de perfil:** mientras mantengas tu cuenta activa. Si solicitas eliminar tu cuenta, tus datos identificativos se anonimizan y tus datos auxiliares se borran de inmediato (ver sección 3).

### 2.6 Derechos del titular (LOPDP)
Puedes ejercer tus derechos de **acceso, rectificación y actualización, eliminación, oposición, suspensión del tratamiento, portabilidad y revocación del consentimiento**:
- Directamente desde la app: editar nombre, teléfono y foto en **Perfil → Edita tu perfil**; retirar consentimiento de IA en **Perfil → Asesor de estilo**; gestionar avisos en **Perfil → Notificaciones**; eliminar tu cuenta en **Perfil → Eliminar mi cuenta**.
- Por correo electrónico a `[privacidad@dominio.ec]`, con respuesta dentro del plazo legal de 15 días previsto en la LOPDP. También puedes acudir ante la Superintendencia de Protección de Datos Personales del Ecuador.

---

## 3. Borrador de Eliminación de cuenta (`/eliminar-cuenta`)

**BORRADOR: requiere revisión legal — Página pública requerida por Google Play (RNF-22, D-56)**

### 3.1 Cómo eliminar tu cuenta desde la app Barberly
1. Abre Barberly e inicia sesión con tu cuenta.
2. Ve a la pestaña **Perfil** y desplázate hasta el final.
3. Toca **Eliminar mi cuenta**.
4. Escribe la palabra **ELIMINAR** y confirma tu identidad volviendo a autenticarte (contraseña o Google).

Si ya desinstalaste la app o no puedes acceder, puedes solicitar la eliminación escribiendo desde tu correo registrado a `[privacidad@dominio.ec]` con el asunto `"Solicitud de eliminación de cuenta"`.

### 3.2 Condiciones previas
- Si eres **propietario activo** de una barbería activa, primero debes desactivar la barbería o transferir la propiedad a otro propietario desde el panel web.
- Si eres **barbero** con citas futuras asignadas, primero deben completarse, reasignarse o cancelarse con aviso a los clientes.

### 3.3 Qué datos se eliminan y cuáles se conservan anonimizados
- **Se eliminan de inmediato:** tus inscripciones en lista de espera, tus tokens de notificaciones push, tu bandeja de notificaciones, tus preferencias de aviso, tus barberías favoritas, tu foto de perfil, fotos de referencia activas, tus sesiones activas y tu cuenta de acceso en Firebase Authentication. Además, se cancelan automáticamente tus citas futuras como cliente y se avisa a los barberos afectados.
- **Se conservan de forma anonimizada (sin tu nombre, correo ni teléfono):** el registro histórico de citas pasadas, pagos registrados, reseñas (mostradas como *"Cliente de Barberly"*) y registros técnicos de auditoría, para preservar la integridad contable de las barberías y obligaciones legales. Tu registro interno de usuario queda anonimizado (`"Usuario eliminado"`, correo y teléfono irreconocibles) e inactivo de forma irreversible.
