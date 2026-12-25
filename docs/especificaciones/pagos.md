# Especificación: pagos

## Propósito
Registrar el pago final al completar una cita, listarlo y corregirlo (etapa 4 y E5.A); el anticipo en línea con pasarela de prueba se integra en E5.B (T6.5).

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| PAG-01, AGE-13 | Registrar método, monto y fecha del pago al completar la cita, en la misma transacción | Debe |
| PAG-02 | Listar los pagos de la barbería con filtros por fecha, barbero y método | Debe |
| PAG-03 | Corregir un pago con motivo, con auditoría | Debería |
| PAG-04 a PAG-07 | Anticipo en línea, webhook, vencimiento y devolución (T6.5 y D-91) | Podría |

## Reglas aplicables
RN-14, RN-16, RN-32, RN-33, RN-36 y RN-PAG-A a RN-PAG-C (nuevas); RN-34 y RN-35 en CU-24. RN-37 y RN-38 son de estadísticas (EST-03): solo leen los pagos de aquí. Ver docs/reglas.md. SEG-10 (auditoría), SEG-15 y SEG-16 (D-86), D-24 (pasarela solo en modo de prueba).

## Modelo
Referencia: DERCAS §9.2 (Pago, Cita, RegistroAuditoria).
- Pago: `id`, `citaId`, `barberiaId`, `tipo` (ANTICIPO o FINAL), `metodo` (EFECTIVO, TRANSFERENCIA, DEUNA o TARJETA), `monto` (decimal 10,2 mayor que 0), `estado` (PENDIENTE, APROBADO, REEMBOLSADO o FALLIDO), `referenciaPasarela` (única, solo anticipos), `motivoAjuste` (200). `registradoEn` (timestamptz, por defecto ahora; es la fecha del pago, usada en la lista y los filtros, D-46).
- Dinero siempre `Decimal` en Prisma y PostgreSQL, nunca `float`/`Number`. En JSON, texto decimal con dos decimales ("25.00"); `monto` que no cumpla `^\d{1,8}(\.\d{1,2})?$` o sea 0: DATOS_INVALIDOS.
- Pago FINAL: `metodo` EFECTIVO, TRANSFERENCIA o DEUNA (RN-33; TARJETA es solo del anticipo); nace APROBADO. Respaldo en BD: a lo sumo un FINAL por cita.
- Monto sugerido = `precioReserva` menos la suma de los ANTICIPO APROBADO de la cita (RN-32, RN-36); sin anticipo es el precio. Si el anticipo APROBADO es igual o mayor al precio, el sugerido es 0: no se crea Pago FINAL, `metodo` y `monto` se omiten (con ellos: DATOS_INVALIDOS) y la cita se completa sin pago (D-46).
- Quién (§2.4): PATCH estado: B asignado o P (agenda.md); lista y corrección: solo P. Sin membresía ACTIVO en la barbería (ruta o del pago): NO_ENCONTRADO (D-18); cliente o barbero en rutas P: ACCESO_DENEGADO (PO-07); pago o cita de otra barbería: NO_ENCONTRADO (PO-06).

Contratos (prefijo /api/v1):
- PATCH /citas/:id/estado con `{ estado: "COMPLETADA", metodo, monto, motivoAjuste?, servicioId? }` (AGE-13; `servicioId` es el servicio realizado, RN-CS-C, D-105: si viene, el sugerido y el ajuste se calculan con su precio vigente y el anticipo `APROBADO` no puede superarlo, ANTICIPO_SUPERA_PRECIO; el resto del endpoint, en agenda.md). Con AUSENTE, `metodo`, `monto` o `motivoAjuste` son DATOS_INVALIDOS; con COMPLETADA faltan `metodo` o `monto`, campo extra o `metodo` fuera de los tres: DATOS_INVALIDOS. Orden: el de agenda.md (propiedad, rol, CONFIRMADA, `iniciaEn` ≤ ahora) y después el monto: si difiere del sugerido y falta `motivoAjuste` (1 a 200, sin control) o sobra con monto igual: DATOS_INVALIDOS. Una cita ya COMPLETADA: TRANSICION_INVALIDA y sigue un solo pago (PO-13); PAGO_YA_REGISTRADO solo si el respaldo de BD detecta un FINAL previo. En una transacción: actualiza la cita condicionada a CONFIRMADA, crea el Pago FINAL, audita (acción de completar con `despues` = pago); si falla algo, no cambia nada. 200 `{ datos: <cita> }` con `pago` (`{ id, tipo, metodo, monto, motivoAjuste, registradoEn }`, nulo si el anticipo cubrió todo; D-46).
- GET /citas/:id (amplía agenda.md; D-46): para B asignado y P suma `montoSugerido` (texto decimal, solo en CONFIRMADA; si no, nulo) y `pago` (el FINAL APROBADO de la cita o nulo). El contrato cambia: se copia a la app y al panel.
- GET /barberias/:id/pagos `?desde&hasta&barberoId?&metodo?&pagina&limite` (P): `desde` y `hasta` AAAA-MM-DD locales de la barbería, inclusivos, opcionales, `desde` ≤ `hasta`; `barberoId` es el PerfilBarbero de esa barbería (otro: NO_ENCONTRADO); `limite` máximo 50. 200 `{ datos: [<pago>], meta }` por fecha del pago descendente; solo APROBADO y REEMBOLSADO (un PENDIENTE o FALLIDO no es dinero). `<pago>`: `{ id, citaId, tipo, metodo, monto, estado, motivoAjuste, registradoEn, cita: { iniciaEn, cliente: { nombre }, servicio: { id, nombre }, barbero: { id, nombreVisible } } }`.
- PATCH /pagos/:id `{ metodo?, monto?, motivo }` (P): al menos uno de `metodo` o `monto`; `motivo` obligatorio, 1 a 200 sin control; extra o regla de pago FINAL incumplida: DATOS_INVALIDOS. En una sola transacción con la auditoría, el pago se lee con `FOR UPDATE` (o se actualiza con condición sobre `estado` APROBADO y tipo FINAL), de modo que `antes` es el valor realmente reemplazado; dos correcciones simultáneas se serializan. Solo un FINAL APROBADO; un anticipo o un pago PENDIENTE, FALLIDO o REEMBOLSADO: TRANSICION_INVALIDA 409 (D-47, cuerpo D-47). Si el monto nuevo difiere del sugerido, `motivoAjuste` pasa a ser `motivo`; si coincide, queda nulo; si solo cambia `metodo`, `motivoAjuste` no cambia (decisión menor). Audita siempre con `antes`, `despues` y `motivo`; no cambia el estado de la cita ni la fecha. 200 `{ datos: <pago> }`.

### Anticipo de prueba (T6.11, T6.5, D-86 a D-90)

- El propietario consulta y conecta la cuenta de su barbería con GET y PUT /barberias/:id/cuenta-pagos. Simulada genera credenciales de demo. Payphone requiere token y tienda de pruebas. El panel muestra la comisión del proveedor y el neto aproximado para USD 5.00. DeUna figura como próxima.
- En POST /citas aplicar RN-PAG-D/E bajo bloqueo y congelar cobro y política. El personal sigue D-67. El cliente consulta el detalle de su propia cita, acepta y solicita POST /citas/:id/anticipo con `{acepto:true}`. Responde 201 con URL de navegador. El plazo es el de D-89. Un fallo cancela la cita. El cliente puede reabrir el cobro vigente: recibe el mismo enlace y, si `devolucionHastaEn` cambió desde su última aceptación (reprogramación), se registra la nueva con su política y su auditoría, sin crear otro cobro; si no cambió, no se registra nada (D-144). Reprogramar no borra `anticipoAceptadoEn`, así que un pago en curso se admite.
- Anticipo previsto (D-146): `GET /barberias/:id/anticipo-previsto?servicioId&iniciaEn` (autenticado) responde 200 `{ datos: { requiereAnticipo: false } }` o `{ datos: { requiereAnticipo: true, monto, saldo, minutosParaPagar, devolucionHastaEn } }`, con los importes como texto de dos decimales. Usa el mismo cálculo que la reserva (RN-PAG-D/E, D-89), sin escribir ni bloquear nada: al crear la cita se decide de nuevo. No devuelve el motivo ni las ausencias. 30 consultas por minuto y usuario (`DEMASIADAS_SOLICITUDES`), `Cache-Control: no-store`. Errores: DATOS_INVALIDOS, AUTENTICACION_REQUERIDA, NO_ENCONTRADO, ANTICIPO_NO_DISPONIBLE, ANTICIPO_VENCIDO (la hora ya pasó) y los de la barbería o el servicio al reservar. Riesgo conocido (D-146): con anticipo solo por ausencias, el cálculo también cuenta las citas sin cuenta con el mismo teléfono del perfil, que no está verificado; quien ponga un número ajeno puede deducir si tiene ausencias en esa barbería. Ya se podía deducir reservando; la consulta lo permite sin crear citas, hasta su límite por minuto.
- POST /pagos/webhook procesa la simulación firmada (firma inválida 401 FIRMA_INVALIDA). En Payphone, notificación externa o GET /pagos/retorno disparan Confirm autenticado, comparando referencia, importe, moneda, transacción y estado. Solo una aprobación vigente confirma la cita. El duplicado resulta inocuo y la aprobación tardía inicia reverso. La simulación se abre en GET /pagos/prueba y responde mediante POST en esa ruta.
- El cliente nunca envía tarjeta a Barlis. El cobro conserva su relación con la cuenta original. Las notificaciones, la auditoría y los ingresos respetan la transición efectiva. Los avisos dependen del cambio de estado de la cita y no del proveedor de pago (D-126): al confirmarse, «Cita confirmada» al cliente y «Nueva cita» al barbero; vencida o rechazada, solo el cliente («Tu reserva venció» o «No se completó tu pago»); el pago que llega con la cita ya cancelada avisa solo al cliente «Tu pago llegó tarde». No cambian el cobro, la comisión ni las devoluciones. El flujo manual de reembolsos y riesgo corresponde a B (D-91 a D-93).
- Pruebas CU-24 A1 a A5, carrera entre duplicados y vencimiento exacto, aislamiento, exposición de secretos y PO-13. El pago simulado permite probar ambos desenlaces. Payphone se valida con dobles HTTP hasta contar con tienda de prueba y dominio registrados.

### Devoluciones y pausa (T6.12, D-91 y D-92)

- Cancelar en plazo, cancelar por la barbería o aprobar un anticipo tarde genera un caso por pago. Al cancelar se registra antes de confirmar la transacción. La devolución automática usa la cuenta original, por el monto total y el mismo día del cobro en America/Guayaquil. Si falla o el día cambió, el caso queda PENDIENTE con plazo hasta el final del quinto día hábil siguiente a la solicitud. Un caso vencido se presenta como VENCIDA.
- T6.14: un intento de reverso se reserva en PostgreSQL y la pasarela se llama fuera de la transacción. El resultado solo se aplica si el pago sigue en EN_REVERSO con la misma versión e intento. Si queda un intento sin finalizar por al menos 30 segundos, la tarea lo registra como posible reverso hecho y lo pasa a gestión manual. El propietario debe comprobar el movimiento en Payphone antes de enviar un reembolso manual.
- El propietario registra un número de comprobante para marcar el reembolso. El cliente responde a esa versión del caso. El reclamo requiere un comprobante nuevo. A los siete días corridos de quedar MARCADA sin respuesta, pasa a RECIBIDA con un evento de cierre automático.
- La pausa se deriva de cualquier caso VENCIDA o RECLAMADA de esa barbería. Solo afecta a reservas nuevas. D-84 emite avisos al quedar pendiente, cerca del plazo, al vencer y al recibir un reclamo. Los anticipos en devolución quedan fuera de ingresos desde que se solicita la devolución.
- El detalle entrega evidencia al titular de la cita y al propietario activo de esa barbería. Incluye monto, fechas, política aceptada (la más reciente, D-144), comprobantes y transiciones. Barlis conserva el historial y no arbitra.
- `GET /barberias/:id/devoluciones` (P) admite `pagina` y `limite` y devuelve los casos abiertos primero y el indicador `anticipoPausado`. `PATCH /barberias/:id/devoluciones/:pagoId` (P) recibe `{ comprobante, version }`.
- `GET /citas/:id/devolucion` (C titular) devuelve el caso o nulo. `PATCH /citas/:id/devolucion` (C titular) recibe `{ recibido, version }`. Roles y propiedad se validan como en D-18. Una transición inválida o una versión anterior responde TRANSICION_INVALIDA.

### Riesgo y disponibilidad de cuentas (T6.7 y T6.13)

- En CON_AUSENCIAS, evaluar I5 dentro de la reserva del cliente, con las últimas cinco citas COMPLETADA o AUSENTE de esa barbería y el criterio D-82. Con dos o más ausencias se exige anticipo. Con una se exige si el inicio es en menos de dos horas. El cliente solo ve el requisito.
- El punto único de suscripción es `funcionalidadDisponible(barberiaId, 'RIESGO_AUSENCIA')`, habilitado por defecto. La configuración TODOS y las excepciones de servicio siguen vigentes.
- Una cuenta Payphone ilegible al arrancar se registra y se desactiva de forma aislada. El propietario puede volver a conectar una cuenta de prueba.

## API
| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| PATCH | /citas/:id/estado (con pago, AGE-13) | B asignado, P | 200 |
| GET | /barberias/:id/pagos | P | 200 |
| PATCH | /pagos/:id | P | 200 |
| POST | /citas/:id/anticipo (E5.B) | C | 201 |
| GET | /barberias/:id/anticipo-previsto (D-146) | C | 200 |
| GET y PUT | /barberias/:id/cuenta-pagos | P | 200 |
| GET y POST | /pagos/prueba | Enlace firmado | 200 |
| GET | /pagos/abrir | Enlace firmado | 200 |
| GET | /pagos/retorno | Navegador de Payphone | 200 |
| POST | /pagos/webhook (E5.B) | Pasarela | 200 |

## Errores
DATOS_INVALIDOS, AUTENTICACION_REQUERIDA, ACCESO_DENEGADO, NO_ENCONTRADO, TRANSICION_INVALIDA, PAGO_YA_REGISTRADO; en E5.B ANTICIPO_VENCIDO, FIRMA_INVALIDA y el 503 de la pasarela (errores.md). Ver docs/errores.md. Sin errores nuevos.

## Pantallas
Tomadas de docs/pantallas.md. Variantes: estados de la misma ruta.

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Registrar pago (con ajuste 78:1152) | 78:1113 | (barbero)/citas/[id]/pago |
| Pagos (panel) | 19:1366 | /gestion/pagos |
| Corregir pago (panel) | 19:1426 | /gestion/pagos/:id |
| Pago del anticipo (E5.B; vencido 72:804) | 70:488 | (cliente)/citas/[id]/anticipo |

## Criterios de aceptación
- HU-PAG-01, PAG-01: Dada una CONFIRMADA de "25.00" iniciada, sin anticipo, cuando B asignado hace PATCH `{ estado: "COMPLETADA", metodo: "EFECTIVO", monto: "25.00" }`, entonces 200 COMPLETADA, un Pago FINAL APROBADO de 25.00 con fecha y `motivoAjuste` nulo.
- RN-32, RN-36: Dada una de "25.00" con anticipo APROBADO de "5.00", cuando se completa con "20.00", entonces 200 sin motivo; con "25.00" y sin `motivoAjuste`, DATOS_INVALIDOS y la cita sigue CONFIRMADA; con "22.00" y `motivoAjuste` "Descuento", 200 y se guarda el motivo.
- RN-33: Dado `metodo` TARJETA, "PAYPAL" o ausente, o `monto` "0", "-1", "12.345" o 12.5 (número), cuando se completa, entonces DATOS_INVALIDOS y no hay pago ni cambio de estado.
- PO-13, RN-16: Dada una COMPLETADA, cuando se vuelve a completar (o marcar AUSENTE), entonces TRANSICION_INVALIDA y sigue un solo FINAL; con dos solicitudes simultáneas gana una y la otra falla sin crear segundo pago.
- RN-18, PO-07: Dado el cliente dueño, cuando PATCH estado con pago, entonces ACCESO_DENEGADO; propietario de otra barbería: NO_ENCONTRADO.
- RN-19: Dada una CONFIRMADA futura, cuando se completa con pago, entonces TRANSICION_INVALIDA (agenda.md, D-41) y no se crea pago.
- D-46: Dada una de "25.00" con anticipo APROBADO de "25.00" (o más), cuando se completa sin `metodo` ni `monto`, entonces 200 COMPLETADA, `pago` nulo y ningún FINAL; con `monto` o `metodo`: DATOS_INVALIDOS.
- D-46: Dada una CONFIRMADA de "25.00" con anticipo de "5.00", cuando B hace GET /citas/:id, entonces `montoSugerido` "20.00" y `pago` nulo; una COMPLETADA trae `pago` y `montoSugerido` nulo; el cliente no recibe ninguno de los dos.
- RN-CS-C, D-105: Dada una CONFIRMADA iniciada de "25.00" con anticipo de "5.00", cuando B asignado completa con `servicioId` de un servicio activo que ofrece, de "30.00", `metodo` y `monto` "25.00", entonces 200, la cita queda con ese servicio y `precioReserva` "30.00", `iniciaEn`, `terminaEn` y `duracionReserva` intactos, y `monto` "25.00" iguala el sugerido (sin `motivoAjuste`); con "30.00" sin motivo, DATOS_INVALIDOS; la auditoría guarda el servicio reservado en `antes` y el realizado en `despues`.
- RN-CS-C, D-105: Dado `servicioId` inactivo, de otra barbería, no ofrecido por el barbero, igual al actual o con precio menor que el anticipo `APROBADO`, cuando se completa, entonces RECURSO_INACTIVO, NO_ENCONTRADO, SERVICIO_NO_OFRECIDO, DATOS_INVALIDOS y ANTICIPO_SUPERA_PRECIO respectivamente y la cita sigue CONFIRMADA sin pago.
- Atomicidad: Dado un fallo al crear el Pago, entonces la cita sigue CONFIRMADA y `archivoFotoReferencia` intacto.
- PAG-02: Dados 5 pagos (EFECTIVO y DEUNA, dos barberos, dos fechas), cuando P pide `desde`, `hasta`, `barberoId` y `metodo`, entonces solo coinciden, `meta.total` los cuenta y vienen por fecha descendente; un barbero: ACCESO_DENEGADO; otra barbería o `barberoId` ajeno: NO_ENCONTRADO; `desde` > `hasta`: DATOS_INVALIDOS.
- PAG-02, zona horaria: Dado un pago a las 22:00 locales (03:00 UTC del día siguiente), cuando se filtra por su fecha local, entonces aparece en ese día.
- PAG-03: Dado un FINAL de "25.00", cuando P hace PATCH `{ monto: "20.00", motivo: "Cobré de menos" }`, entonces 200, `motivoAjuste` "Cobré de menos", un RegistroAuditoria con `antes` y `despues` y la cita sigue COMPLETADA; sin `motivo`, vacío o de 201 caracteres: DATOS_INVALIDOS; un barbero: ACCESO_DENEGADO; pago de otra barbería: NO_ENCONTRADO; un anticipo, o un FINAL no APROBADO: TRANSICION_INVALIDA y nada cambia (D-47); sin `metodo` ni `monto`: DATOS_INVALIDOS.

## Pruebas

- D-144: reabrir el cobro sin cambios no duplica la auditoría; tras reprogramar registra la nueva aceptación una sola vez; pagar con la página abierta mientras se reprograma confirma la cita; la devolución muestra la última aceptación.
- B: reverso el día del cobro, reembolso manual, vencimiento en Guayaquil, nuevo comprobante tras reclamo, cierre por respuesta y por siete días sin respuesta. Dos devoluciones de una barbería sostienen la pausa hasta resolver ambas. Otra barbería devuelve 404 y un barbero 403 en las operaciones del propietario.
- B: webhook, cancelación y registro manual concurrentes sin duplicar devolución. Reprogramar y marcar ausencia conservan el anticipo. Ingresos y estadísticas excluyen los casos abiertos. Probar cinco citas cerradas, dos horas exactas, otra barbería y cuenta Payphone ilegible entre cuentas válidas.
- Casos PO: PO-06, PO-07, PO-09, PO-13; E5.B: webhook duplicado o con firma inválida y anticipo vencido que libera el horario.
- Por regla: RN-32 (sugerido con y sin anticipo, motivo), RN-33 (métodos), RN-PAG-A (Decimal sin redondeo flotante), RN-PAG-B (transacción), RN-PAG-C (auditoría); también con otra barbería.

## Fuera de alcance
- Estadísticas (RN-37, RN-38, EST-03), configurar el anticipo (ADM-15, en `panel-2.md`), el cierre de la cita (agenda.md), cobros reales (D-24), suscripción Kushki y la comisión de D-28.

## Decisiones menores
Resueltas por D-46 y D-47 (ya en las secciones de arriba). Para el PR: `monto` en JSON como texto decimal; `motivoAjuste` sobrante con monto igual es DATOS_INVALIDOS; la corrección no cambia la fecha del pago; la lista excluye PENDIENTE y FALLIDO y trae ambos tipos; `barberoId` ajeno es NO_ENCONTRADO; PAGO_YA_REGISTRADO queda como respaldo del índice único y la carrera la gana la actualización condicionada (TRANSICION_INVALIDA); RN-PAG-A a RN-PAG-C nuevas en reglas.md. El hueco del panel (sin Registrar pago; completa desde Detalle de cita 17:1190) ya está en pantallas.md. Si solo cambia `metodo` en la corrección, `motivoAjuste` no cambia.

## Referencias
DERCAS §3.4, §3.8, §4.6, §8.7, §9.2, §10.2, §11.2, §12.2, HU-PAG-01, HU-PAG-02; decisiones D-10, D-18, D-24, D-28, D-41, D-46, D-47.

Los formularios simulados de anticipo y suscripción comparten la plantilla Barlis y envían la confirmación a su ruta firmada mediante POST.
