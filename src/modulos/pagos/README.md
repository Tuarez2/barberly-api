# Anticipo de prueba · CU-24

PAG-04 a PAG-07, D-24 y D-86 a D-90. Todo el flujo se prueba sin dinero real. La cuenta pertenece a la barbería. Barlis no almacena tarjetas.

## Configuración de la API

| Variable                | Uso                                                                                                                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PASARELA_PAGOS`        | `simulada` para desarrollo y demo, `memoria` solo para pruebas automatizadas, `payphone` única opción en producción. Los valores por defecto son `simulada` en desarrollo, `memoria` en pruebas y `desactivada` en producción. |
| `PAGOS_URL_PUBLICA`     | Origen de la API sin ruta. En demo usar el mismo origen accesible desde el teléfono que en `EXPO_PUBLIC_URL_API`, sin el sufijo `/api/v1`. En Payphone hace falta el dominio HTTPS público registrado.                         |
| `PAGOS_CLAVE_CIFRADO`   | 32 bytes aleatorios codificados en base64, independientes. Necesaria para conectar cuentas y habilitar Payphone.                                                                                                               |
| `PAGOS_VERSION_CLAVE`   | Entero positivo, inicialmente 1. Se guarda por cuenta junto al cifrado.                                                                                                                                                        |
| `PAGOS_SECRETO_WEBHOOK` | Secreto independiente de al menos 32 caracteres para la simulada. En pruebas, sin secretos configurados, se generan claves efímeras.                                                                                           |

La versión de clave identifica el cifrado AES-256-GCM. Antes de cambiar la clave, recifrar las cuentas con la clave anterior y la nueva, incluidas las inactivas con pagos pendientes. Cambiar solo la versión bloquea la lectura. El contexto autenticado incluye barbería, cuenta, proveedor y versión. Un cambio de cuenta preserva la usada por el pago original.

## Prueba local

1. Con sesión de propietario, en Reglas y anticipo, conectar cuenta de prueba. Solo aparece en simulada. Activar el anticipo y guardar. Revisar el ejemplo de comisión y las exclusiones. Los porcentajes antiguos fuera de rango requieren ajuste manual.
2. Reservar desde la app cliente. Ver el importe, plazo y política en la cita pendiente. Aceptar y abrir el navegador del sistema.
3. Probar Aprobar y Rechazar en citas distintas. Al regresar, la app consulta la API. Repetir una aprobación o dejar vencer el plazo antes de aprobar. Un rechazo vigente libera el horario y dispara el aviso a la lista de espera. Un pago tardío se revierte sin reactivar la cita. La prueba no pide tarjeta.
4. La simulada procesa los mismos bytes y la misma verificación que el POST de webhook, sin una petición HTTP del servidor a sí mismo. Firma hexadecimal HMAC-SHA256 sobre el cuerpo sin transformar, en `X-Firma`. El enlace de la página usa un contexto de firma distinto. No registrar URL ni parámetros en proxies.

## Payphone desactivada por defecto

El propietario puede preparar en el panel el token y Store ID de una aplicación en modo Pruebas. El token y la tienda son por barbería. Solo se muestra la terminación del token. El arranque con Payphone requiere clave de cifrado y un origen HTTPS público. Puede arrancar sin cuentas. Cuando hay cuentas activas, comprueba que se puedan descifrar y que el dominio resuelva a direcciones públicas.

- [Botón de pago](https://docs.payphone.app/boton-de-pago). Preparar desde el servidor y abrir el enlace de tarjeta desde el dominio registrado. La duración del formulario de Payphone es independiente del plazo de reserva (15, 30 o 60 minutos, limitado por el inicio). Reabrir reutiliza el mismo enlace y referencia.
- [Notificación externa](https://docs.payphone.app/notificacion-externa). Configurar `/api/v1/pagos/webhook` y registrar el retorno `/api/v1/pagos/retorno`. Ambos son avisos. Solo Confirm en el servidor con el token de la cuenta original permite aprobar. Se llama de inmediato y la transición resultante se serializa con el bloqueo de la cita. Payphone revierte si no se confirma dentro de cinco minutos. Se comprueban transacción, referencia, moneda, importe y estado, además de la tienda cuando viene en la respuesta.
- [Reverso total](https://docs.payphone.app/api-reverse). Ante aprobación tardía se registra la obligación y se pide el reverso por referencia. La tarea de vencimiento recupera interrupciones durante los primeros cinco minutos del mismo día en Ecuador. Si persiste, el pago permanece fuera de ingresos con `reembolsoPendienteEn`. Los reembolsos ordinarios, el comprobante manual y la pausa corresponden a B.
- [Configuración de pruebas](https://docs.payphone.app/configuracion-de-ambiente-y-credenciales). Sin cuenta ni despliegue se usan dobles HTTP. Falta verificar con una aplicación de prueba el modo de las credenciales, dominio y redirecciones, entrega y reintentos de avisos, duración y reapertura del formulario, Confirm y reverso. No está acreditada la posibilidad de deducir el modo de un token ni de renovar un enlace caducado con la misma referencia. No habilitar cobros reales.
