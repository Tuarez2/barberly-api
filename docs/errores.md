# Catálogo de errores

Fuente: DERCAS Anexo B y docs/decisiones.md. Formato de respuesta: §10.1.

| Código | HTTP | Cuándo |
| --- | --- | --- |
| DATOS_INVALIDOS | 422 | Algún campo no cumple su validación (incluye enviar solo una coordenada en `POST`/`PATCH /barberias`, o enviar `tambienAtiende`/`telefonoPropietario` en `PATCH /barberias/:id`, D-150, D-151) |
| AUTENTICACION_REQUERIDA | 401 | Falta el token, es inválido, su sesión (`sid`) fue revocada o venció, o el usuario está inactivo (D-02, D-05, D-149) |
| TOKEN_VENCIDO | 401 | El token de acceso venció, o `POST /usuarios/yo/sesiones/cerrar-otras` recibió un token heredado sin `sid` para forzar la renovación (D-149) |
| REAUTENTICACION_REQUERIDA | 401 | Acción sensible (eliminar cuenta, cambiar el correo o cerrar sesiones tras cambiar/restablecer contraseña) sin un ID token de Firebase emitido recientemente (`auth_time <= 5 min`) (D-56, D-139, D-149) |
| ACCESO_DENEGADO | 403 | El rol no permite la acción, una ruta `/autenticacion/panel/*` llegó sin `Origin` válido de `ORIGENES_CORS` (D-149), otro propietario intentó cambiar `atiende` sobre la membresía de un compañero, o un barbero pidió `mis-redes?perfil=propietario` (D-150) |
| PLAN_PRO_REQUERIDO | 403 | La función está disponible en Pro (D-95) |
| LIMITE_BARBEROS | 409 | El plan no admite otra activación de barbero o propietario que atiende, o la suscripción está `SUSPENDIDA` (D-96, D-150) |
| TERMINOS_PENDIENTES | 403 | El usuario no ha aceptado la versión vigente de Términos y Política de privacidad (D-53) |
| NO_ENCONTRADO | 404 | Recurso inexistente o de otra barbería |
| CORREO_REGISTRADO | 409 | El correo ya está vinculado con otra cuenta de Firebase (D-40) |
| CORREO_NO_CAMBIABLE | 409 | Cambiar el correo de una cuenta que entra con Google (D-139) |
| ACCESO_NO_DISPONIBLE | 503 | No se pudo consultar en Firebase cómo entra la cuenta (D-139) |
| CORREO_NO_VERIFICADO | 403 | El ID token de Firebase no trae el correo verificado (D-40) |
| CREDENCIALES_INVALIDAS | 401 | Sin uso desde D-40 (era: correo o contraseña incorrectos) |
| CODIGO_INVALIDO | 422 | Sin uso desde D-40 (era: código de recuperación inválido, D-01) |
| TELEFONO_REQUERIDO | 409 | El cliente no tiene teléfono al confirmar su primera cita (`POST /citas`); se guarda con `PATCH /usuarios/yo` y se reintenta con la misma `claveIdempotencia` (D-116) |
| HORARIO_OCUPADO | 409 | El horario ya fue reservado, o un bloqueo cae sobre citas activas (`detalles` = las citas, D-42) |
| BLOQUEO_REPETIDO | 409 | El rango que se intenta bloquear ya está cubierto por completo por bloqueos existentes (`APROBADO` o `PENDIENTE`, RN-AGE-C, D-113) |
| HORARIO_PASADO | 422 | El horario ya pasó |
| ANTICIPACION_INSUFICIENTE | 422 | No cumple la anticipación mínima |
| FECHA_DEMASIADO_LEJANA | 422 | Supera la anticipación máxima |
| FUERA_DE_HORARIO | 422 | Fuera del horario de atención |
| BARBERO_NO_DISPONIBLE | 409 | El barbero tiene un bloqueo o día libre |
| SERVICIO_NO_OFRECIDO | 422 | El barbero no ofrece ese servicio |
| RECURSO_INACTIVO | 409 | Servicio, barbero o barbería desactivados |
| BARBERIA_PAUSADA | 409 | La barbería está cerrada temporalmente (`visibleParaClientes: false`) y no acepta reservas nuevas ni lista de espera (`detalles`: `{ fechaRegresoEn }`, D-83) |
| UBICACION_REQUERIDA | 409 | Una barbería publicada que ya tiene ubicación puede mover el pin. |
| ANTICIPO_SUPERA_PRECIO | 409 | El anticipo ya aprobado supera el precio del servicio destino al cambiar el servicio de una cita (`detalles`: `{ anticipoPagado, precioNuevo }`, D-83) |
| CRUCE_DEL_CLIENTE | 409 | El cliente ya tiene una cita que se solapa |
| LIMITE_DE_CITAS | 409 | El cliente superó el máximo de citas activas |
| HAY_HORARIOS_DISPONIBLES | 409 | El día elegido todavía tiene horarios disponibles; el cliente puede reservar directamente (NOT-04, D-52) |
| LIMITE_LISTA_ESPERA | 409 | El cliente alcanzó el máximo de 5 inscripciones vigentes en la lista de espera (NOT-04, D-52) |
| LIMITE_PORTAFOLIO | 409 | El perfil del barbero ya alcanzó el máximo de 30 fotos en su portafolio (D-74) |
| CANCELACION_TARDIA | 409 | Pasó el tiempo límite para cancelar |
| TRANSICION_INVALIDA | 409 | La cita no puede cambiar a ese estado: estado final, completar o marcar ausencia antes del inicio, o cancelar por el personal una cita ya iniciada (D-41); corregir un pago que no es FINAL APROBADO (D-47); aprobar o rechazar un bloqueo que ya no está PENDIENTE (D-80); cambiar el servicio de una cita que no está `CONFIRMADA` (`PENDIENTE` o estado final, D-83) o que el personal intenta cambiar desde `terminaEn` (D-105) |
| BARBERO_CON_CITAS | 409 | El barbero (o propietario que deja de atender con `atiende: false`, D-150) tiene citas futuras sin resolver |
| ULTIMO_PROPIETARIO | 409 | Se intenta desactivar o quitar al último propietario activo (CU-20 A3, D-08) |
| PROPIETARIO_CON_BARBERIA_ACTIVA | 409 | No se puede eliminar la cuenta mientras sea propietario activo de una barbería activa (D-56) |
| CUENTA_BARBERO_CON_CITAS | 409 | No se puede eliminar la cuenta mientras tenga citas futuras asignadas como barbero (D-56) |
| RESENA_YA_EXISTE | 409 | La cita ya tiene una reseña registrada (D-57) |
| PLAZO_RESENA_VENCIDO | 409 | Pasaron más de 30 días desde la cita completada y ya no admite reseña (D-57) |
| PLAZO_EDICION_RESENA_VENCIDO | 409 | Pasaron más de 7 días desde la creación de la reseña y ya no se puede editar (D-57) |
| RESENA_YA_REPORTADA | 409 | El usuario ya reportó esta reseña previamente (D-57) |
| DEMASIADAS_SOLICITUDES | 429 | Demasiados intentos. En el análisis del asesor, el tope de intentos por hora o por día trae `detalles.renuevaEn` (cuándo se puede volver a intentar); sin `detalles`, hay una consulta o subida en curso y se libera en segundos (D-129) |
| CONSENTIMIENTO_IA_REQUERIDO | 403 | Falta el consentimiento para usar el asesor, o el que dio es anterior a `IA_CONSENTIMIENTO_VIGENTE_DESDE` (D-102) |
| LIMITE_IA_ALCANZADO | 429 | Se alcanzó el tope antiabuso diario de análisis (5 al día) o el límite mensual de "Pruébatelo" (6 al mes) (D-34, D-36, D-102); `detalles.renuevaEn` trae cuándo se renueva |
| IA_NO_DISPONIBLE | 503 | El servicio de IA falló, se quedó sin saldo, devolvió un JSON inválido o no respondió a tiempo (análisis y simulación: 40 s por defecto); no descuenta la consulta ni la simulación. La app muestra un aviso amable, sin esqueleto girando (D-102) |
| SIN_CORTES_DISPONIBLES | 409 | Asesor sin barbería: ninguna barbería que acepte reservas ofrece un corte recomendable; no se llama a la IA ni se descuenta (D-131) |
| IMAGEN_NO_VALIDA | 422 | La foto no muestra un solo rostro reconocible |
| PAGO_YA_REGISTRADO | 409 | La cita ya tiene un pago registrado |
| ANTICIPO_VENCIDO | 409 | Venció el plazo para pagar el anticipo |
| ANTICIPO_NO_DISPONIBLE | 409 | Se intenta activar el anticipo sin cuenta disponible (D-87) |
| FIRMA_INVALIDA | 401 | La notificación de la pasarela no tiene una firma válida |
| INTERNO | 500 | Error interno (mensaje genérico; el detalle solo en logs) |

## Lecciones de la app

- **Jest no calcula medidas** (D-140): las pruebas de la app no ejecutan el motor de disposición (Yoga), así que un botón que se estira hasta llenar la pantalla pasa en verde. Un cambio en un componente base (`Presionable`, `Boton`, `Tarjeta` y similares) se prueba en el teléfono antes de fusionar.

## Dudas

1. Para fallos de transporte de la pasarela se reutiliza ANTICIPO_NO_DISPONIBLE con 503 (§10.4).
