# Especificación: reservas

## Propósito
Calcular disponibilidad, crear citas sin doble reserva y que el cliente las consulte y cancele (rebanada T3.2 a T3.5).

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| RES-01, RES-02 | Un servicio por cita; barbero específico o "Cualquiera disponible" | Debe |
| RES-03 | Días del calendario con horario libre (`disponibilidad/dias`) | Debe |
| RES-04 | Horarios libres de una fecha, barbero y servicio | Debe |
| RES-05 | Resumen previo: lo arma la app con datos ya consultados; sin endpoint propio | Debe |
| RES-06 | Crear la cita validando RN-01 a RN-12; CONFIRMADA (PENDIENTE con anticipo) | Debe |
| RES-07, RES-08 | Mis citas: futuras activas y historial filtrable por estado | Debe |
| RES-09 | Detalle de la cita con estado y motivo de cancelación | Debe |
| RES-10 | El cliente cancela dentro del plazo | Debe |
| RES-11 | El cliente reprograma fecha, hora y/o barbero dentro del plazo (`PATCH /citas/:id/reprogramar`, D-71) | Debe |
| RES-12 | Notas del cliente, máximo 200 caracteres | Debería |

## Reglas aplicables
RN-01 a RN-13, RN-15, RN-16, RN-17 (cliente), RN-26 (en disponibilidad y creación). Ver docs/reglas.md. Valores de `Barberia` (§9.2): `minutosMinAnticipacion` 30, `diasMaxAnticipacion` 30, `minutosMinCancelacion` 120, `maxCitasActivas` 3 (D-09).

## Modelo
Referencia: DERCAS §9.2 (Cita, Barberia, HorarioAtencion, Bloqueo). Todas las tablas incluyen `creadoEn` y `actualizadoEn`.
- Cita: id, barberiaId, clienteId, perfilBarberoId, servicioId, iniciaEn, terminaEn, precioReserva, duracionReserva, estado, notas, canceladaPorId, canceladaEn, motivoCancelacion, claveIdempotencia (única por cliente), anticipoVenceEn. Restricción `ex_citas_barbero_sin_cruce` (D-19).
- Estados (§4.8). Aquí: creación → CONFIRMADA (RN-12); creación → PENDIENTE con `anticipoVenceEn` = mínimo entre inicio y creación más 15, 30 o 60 min si corresponde anticipo (D-89); PENDIENTE o CONFIRMADA → CANCELADA por el cliente si `inicio − ahora ≥ minutosMinCancelacion` (RN-13, exacto en el límite). CANCELADA, COMPLETADA y AUSENTE son finales: TRANSICION_INVALIDA (RN-16).
- Barberos que cuentan (D-33): solo membresía ACTIVO con Usuario `activo` verdadero (D-05). Uno con la cuenta desactivada no aporta horarios a la disponibilidad ni entra en "Cualquiera disponible", y GET /disponibilidad o POST /citas con su `barberoId` responden NO_ENCONTRADO, como con un barbero ajeno. Sus citas existentes no cambian.
- Disponibilidad: algoritmo de la skill `disponibilidad-horarios` (§8.6); `ahora` viene de `reloj.ahora()`; fechas locales según `Barberia.zonaHoraria`, respuesta en ISO 8601 UTC.

Contratos (prefijo /api/v1; usuario autenticado con cualquier rol: el cliente no necesita membresía, §2.3). Una barbería inexistente, inactiva o no publicada responde NO_ENCONTRADO para todos, también para sus miembros (la excepción de D-32 es solo para ver el detalle en busqueda). Un `servicioId` o `barberoId` inexistente o de otra barbería responde NO_ENCONTRADO, antes que SERVICIO_NO_OFRECIDO.
- GET /barberias/:id/disponibilidad `?servicioId&barberoId?&fecha=AAAA-MM-DD&excluirCitaId?&considerarMisCitas?` → 200 `{ datos: { fecha, horarios: [{ iniciaEn, cruzaConTuCita? }] } }` (D1, D-71, D-112), ascendentes en UTC, sin repetir con Cualquiera disponible y sin barbero asignado. Fecha pasada o fuera de `diasMaxAnticipacion`: lista vacía. `excluirCitaId` opcional (UUID): ignora esa cita en el cálculo solo si pertenece al usuario autenticado (`clienteId`), para permitir correr una cita sobre parte de su propia franja al reprogramar sin revelar citas ajenas. `considerarMisCitas` opcional (booleano, por defecto `false`, D-112): si es `true`, cada horario incluye `cruzaConTuCita` (booleano) evaluado con la regla de solapamiento RN-08 contra las citas activas del usuario autenticado en cualquier barbería (respetando `excluirCitaId` propio), sin eliminar horarios del arreglo; si se omite o es `false`, no consulta citas del cliente ni devuelve `cruzaConTuCita`. Servicio o barbero de otra barbería o inexistente: NO_ENCONTRADO; barbero de la barbería que no ofrece el servicio: SERVICIO_NO_OFRECIDO; servicio o barbero inactivos: RECURSO_INACTIVO; parámetros mal formados: DATOS_INVALIDOS.
- GET /barberias/:id/disponibilidad/dias `?servicioId&barberoId?&desde&hasta&excluirCitaId?&considerarMisCitas?` → 200 `{ datos: [{ fecha, disponible, libres, cerrado, primerInicio, soloCruzaConTusCitas? }] }`, un elemento por día del rango (D-110, D-112; campos aditivos). Más de 31 días o `desde` > `hasta`: DATOS_INVALIDOS. Mismos errores y soporte de `excluirCitaId` que el anterior. `libres` (entero ≥ 0) y `primerInicio` (ISO UTC o `null`) se calculan con las mismas reglas que deciden `disponible` (antelación mínima, ventana máxima, duración del servicio, pausas, bloqueos y citas), en el mismo recorrido del rango y sin consultas por día (sin N+1). `cerrado` (booleano) es `true` cuando ningún candidato tiene jornada restante utilizable ese día (horario general/propio, feriado o cierre, bloqueo de día completo o bloqueos parciales que dejan menos tiempo que la duración del servicio, día fuera de la ventana máxima, o hoy cuando ya pasaron todas sus horas restantes con antelación mínima). Un día con jornada pendiente pero sin huecos libres por citas es `cerrado: false, libres: 0, primerInicio: null` («Lleno»). Con `considerarMisCitas=true` (D-112), `libres`, `disponible` y `primerInicio` excluyen los inicios que cruzan con otra cita activa del usuario autenticado en cualquier barbería (una sola consulta por rango, respetando `excluirCitaId` propio) y se agrega `soloCruzaConTusCitas` (`true` cuando el barbero tiene horas libres ese día pero todas se cruzan con citas del cliente); sin el parámetro o en `false`, responde igual que antes y omite `soloCruzaConTusCitas`.
- POST /citas: cuerpo `{ barberiaId, servicioId, barberoId?, iniciaEn, notas?, claveIdempotencia (UUID) }`; campo extra → DATOS_INVALIDOS. `iniciaEn` ISO UTC en bloque de 15 minutos (D6). Sin `barberoId` = Cualquiera disponible (CU-07 A3). 201 `{ datos: <cita> }`; la cita trae el barbero asignado. Sigue el orden de §8.5 y la skill `reservas-concurrencia` (bloqueo FOR UPDATE, cancelar PENDIENTE vencidas, revalidar, insertar con `terminaEn`, `precioReserva`, `duracionReserva` copiados). Idempotencia (D2): primero se busca por (`clienteId`, `claveIdempotencia`); si existe, 200 con esa cita sin revalidar. Si el insert falla con P2002 del índice único de idempotencia, se relee la cita y se responde 200; esto es distinto de la violación de `ex_citas_barbero_sin_cruce`, que da HORARIO_OCUPADO.
  - D-116: el cliente debe tener teléfono. Si no lo tiene, 409 `TELEFONO_REQUERIDO` («Agrega tu teléfono para confirmar la cita»), comprobado después de buscar por `claveIdempotencia` y antes de `preparar`; la app lo guarda con `PATCH /usuarios/yo` y reintenta con la misma clave. No aplica a las citas que registra el personal ni a reprogramar, cancelar o cambiar el servicio.
- GET /citas/mias `?estado?&desde?&hasta?&pagina&limite`: `estado` admite varios separados por coma; `desde` y `hasta` filtran `iniciaEn` (ISO UTC); `limite` máximo 50 (mayor: DATOS_INVALIDOS). Solo citas del cliente. 200 `{ datos: [<cita resumida>], meta }`. Orden `iniciaEn` ascendente si todos los estados pedidos son PENDIENTE o CONFIRMADA; si no, descendente (D3). Próximas = `estado=PENDIENTE,CONFIRMADA&desde=<ahora>`; historial = `estado=COMPLETADA,CANCELADA,AUSENTE`.
- GET /citas/:id → 200 `{ datos: <cita> }`; cita de otro usuario o inexistente: NO_ENCONTRADO (sin revelar que existe). En esta rebanada solo el cliente dueño; B y P llegan en la etapa 4.
- PATCH /citas/:id/cancelar: cuerpo `{ motivo? }` (máximo 200, sin caracteres de control; vacío = null). Orden: propiedad (NO_ENCONTRADO), estado no final (TRANSICION_INVALIDA), plazo (CANCELACION_TARDIA con el teléfono de la barbería en `detalles`). Se cancela con una sola actualización condicionada (`id`, `clienteId` y estado PENDIENTE o CONFIRMADA); si no actualiza filas, se relee la cita para dar el error correcto (NO_ENCONTRADO o TRANSICION_INVALIDA). Un solo registro de auditoría y un solo aviso aunque haya solicitudes simultáneas. Guarda `canceladaPorId`, `canceladaEn`, `motivoCancelacion`; libera el horario al instante. 200 `{ datos: <cita> }`.
- PATCH /citas/:id/reprogramar (E4D.C, RES-11, D-71): solo el cliente dueño (`ACCESO_DENEGADO` 403 para el personal de la cita; `NO_ENCONTRADO` 404 para cita ajena, inexistente o id no UUID). Cuerpo `{ iniciaEn, barberoId? }` (campo extra → `DATOS_INVALIDOS`; `iniciaEn` ISO con zona en bloque de 15 min). En una sola transacción `READ COMMITTED` bloquea perfiles de barbero implicados en orden de `id`, al usuario cliente y la cita; valida estado activo (`PENDIENTE` no vencida o `CONFIRMADA` → si no, `TRANSICION_INVALIDA`), plazo actual (`ahora <= iniciaEn - minutosMinCancelacion` → si no, `CANCELACION_TARDIA` con `{ telefono }` en `detalles`), cambio real de fecha/hora o barbero (`DATOS_INVALIDOS`), barbería activa/publicada, barbero destino activo y ofreciendo el mismo servicio, reglas de horario/bloqueos/anticipación/ventana/cruce del cliente excluyendo la propia cita y sin contar `maxCitasActivas`. Actualiza en la misma fila `iniciaEn`, `terminaEn` (con `duracionReserva` original) y `perfilBarberoId`, reinicia `recordatorio24hEnviadoEn` y `recordatorio1hEnviadoEn` a `null`, conserva `precioReserva`, `duracionReserva`, `notas`, `archivoFotoReferencia` y el `Pago` `ANTICIPO`, y audita `CITA_REPROGRAMADA` (solo ids y horas). `ex_citas_barbero_sin_cruce` respalda la concurrencia (`HORARIO_OCUPADO` 409) asegurando que el hueco nuevo se reserva antes de liberar el anterior. Permite mover la cita a una hora cuyo nuevo plazo de cancelación ya esté vencido (devuelve `puedeCancelar: false`). Sin límite de reprogramaciones dentro del plazo. El horario anterior queda libre al instante para disponibilidad y lista de espera (D-52). Avisos tras el commit (nunca al cliente): barbero anterior `CITA_CANCELADA` y barbero nuevo `CITA_CREADA`; si es el mismo barbero, un solo aviso `CITA_CREADA` con la hora nueva. 200 `{ datos: <cita> }`.
- `<cita>`: `{ id, estado, iniciaEn, terminaEn, duracionReserva, precioReserva, notas, anticipoVenceEn, anticipoPagado, cancelableHastaEn, barberia: { id, nombre, direccion, telefono, urlPortada, zonaHoraria, latitud, longitud }, servicio: { id, nombre }, barbero: { id, nombreVisible, urlFoto }, canceladaEn, motivoCancelacion, cancelacionTardia, puedeCancelar, tieneResena, puedeResenar, resena }` (D4, D-59, D-80: `cancelacionTardia` en E4B.L). La resumida (`GET /citas/mias`) incluye `barberia: { id, nombre, telefono, urlPortada, zonaHoraria }`, `tieneResena` y `puedeResenar`, y omite `notas`, `direccion`, coordenadas, `cancelableHastaEn`, `resena` y datos de cancelación. `cancelableHastaEn` = `iniciaEn - minutosMinCancelacion` en ISO UTC solo si `estado` es PENDIENTE o CONFIRMADA; `null` en CANCELADA, COMPLETADA y AUSENTE. `anticipoPagado` = monto del `Pago` de tipo `ANTICIPO` en estado `APROBADO` como texto decimal, o `null`; se obtiene con la misma consulta (`select`/`include`), sin consultas por cita (sin N+1 en `GET /citas/mias`). `puedeResenar` = `estado === "COMPLETADA"` && `!tieneResena` && `completadaEn !== null` && `ahora <= completadaEn + 30 días` (D-57); `resena` = la `<resena>` completa, con la misma forma que `esquemaResena` del contrato (la pantalla `resenar` la usa así), o `null`. Dinero como texto decimal.
  - Los campos de D-59 (`barberia.urlPortada`, `zonaHoraria`, `latitud`, `longitud`, `cancelableHastaEn`, `anticipoPagado`, `tieneResena`, `puedeResenar`, `resena`) van en las respuestas de detalle (`GET /citas/:id` del cliente y del personal y `PUT /citas/:id/foto-referencia`, `esquemaCitaConFoto`). `POST /citas` y `PATCH /citas/:id/cancelar` conservan la forma base de `esquemaCita`.
  - `cancelableHastaEn` para el personal (propietario o barbero asignado en `GET /citas/:id`) es `iniciaEn` en PENDIENTE o CONFIRMADA, porque RN-14 le permite cancelar hasta el inicio; `null` en estados finales.
- Mis citas 2.0 en la app (E4B.H, Figma `71:509`, `71:567`, `71:657`, `72:590`, D-59):
  - Próximas (`71:509`): tarjeta destacada con la foto `barberia.urlPortada`, etiqueta de días (roja solo `"Hoy"` y `"Mañana"`; `"En N días"` neutra), estado, fecha/hora con el día completo y la flecha como único indicador de acción (D-120). Debajo, `"Ese mismo día"` con las citas de la misma fecha local que la destacada y `"Más adelante"` con las demás, cada fecha en la zona de su barbería y sin secciones vacías, con tarjetas compactas de bloque de fecha. Al final, `"Reservar otra cita"` (secundario, abre Explorar) solo si hay citas, no quedan páginas y no hay error. Dos citas seguidas que no se solapan siguen siendo válidas (RN-08).
  - Historial (`71:567`): tarjetas compactas con `"Reservar de nuevo"` en `COMPLETADA` y `CANCELADA` (no en `AUSENTE`) y, si `puedeResenar` es `true`, botón `"Califica tu visita"` (con una estrella pequeña) que abre `(cliente)/citas/[id]/resenar` (D-120, D-121). En `COMPLETADA` la línea del servicio termina con el precio (`precioReserva`); en `CANCELADA`, `AUSENTE` y Próximas no. La etiqueta de estado solo se ve con el filtro `Todas`, pero la etiqueta accesible siempre lo dice. El indicador de deslizar para actualizar solo aparece cuando la persona desliza, no en las recargas de fondo.
  - Insignia: `"Hoy"`, `"Mañana"` o `"En N días"` por días de calendario en la `zonaHoraria` de la barbería (una cita a las 00:30 locales de mañana es `"Mañana"` aunque falten menos de 24 h).
  - Detalle de cita (`72:590`): tarjeta de la barbería con botones circulares `"Cómo llegar"` (abre Google Maps con `latitud,longitud` o `direccion`), contacto y, con la cita activa, calendario. `"Cambiar cita"` (botón relleno en tinta, D-119) agrupa reprogramar y cambiar servicio (D-83) sin cambiar sus condiciones; `"Cancelar cita"` es texto neutro y su hoja conserva el botón de peligro en rojo.
  - Pago en el ticket del detalle (D-119): `CONFIRMADA` sin `anticipoPagado` muestra `"Pagas en la barbería"` con `precioReserva`; con `anticipoPagado`, `"Anticipo pagado"` con el monto y `"Pagas en la barbería"` con `precioReserva - anticipoPagado` calculado en centavos enteros, o `"Pagado con tu anticipo"` si el resto es 0 o menos. `PENDIENTE`, `COMPLETADA`, `CANCELADA` y `AUSENTE` muestran `"Precio"`. Si `anticipoPagado` no viene en la cita guardada en la app (distinto de `null`, que significa sin anticipo), se muestra `"Precio"`, nunca el precio completo como pago en la barbería.
  - Foto de referencia (RN-31): la miniatura abre la foto completa en un visor propio (solo caché en memoria, sin descargar ni compartir). Como la URL vence a los 10 minutos, si falla al abrirse se vuelve a pedir `GET /citas/:id` una sola vez; si sigue fallando se muestra un error con `"Reintentar"`. El contacto es WhatsApp (`wa.me`) si `telefono` es un celular ecuatoriano y `"Llamar"` (`tel:`) en otro caso; con `telefono` vacío no se muestra (D-101). Fuera de plazo, la barra inferior conserva `"Llamar"` cuando la tarjeta muestra WhatsApp.
  - Plazo: si `puedeCancelar`, línea `"Puedes cancelar hasta el mar 1 dic a las 08:30."` con `cancelableHastaEn` en la zona de la barbería; si la cita sigue activa y `puedeCancelar` es falso, el estado "fuera de plazo" existente (`72:696`), nunca una hora límite pasada.
  - `"Agregar al calendario"`: pantalla del sistema de `expo-calendar` (sin acceso de lectura; dependencia nueva justificada en E4B.H); evento `"Cita en <barbería>"`, inicio y fin reales (`iniciaEn`, `terminaEn`), ubicación = `direccion`, notas con servicio y barbero; si el módulo no está disponible, aviso amable.
  - `"Reservar de nuevo"`: abre `Reserva 3 Fecha y hora` con barbería, servicio y barbero preseleccionados, sin fecha. Barbería no visible: mensaje. Servicio inactivo: paso servicio con aviso. Barbero inactivo o que ya no ofrece el servicio: paso barbero con `"Ese barbero ya no está disponible, elige otro"`. Error de red: aviso de red normal. El botón muestra carga y no admite doble toque.
  - Desde el detalle de la barbería con servicio y barbero marcados (D-123): abre `Reserva 3 Fecha y hora` con ambos y sin paso Servicio; Atrás vuelve al detalle. Con solo el barbero abre el paso Servicio con sus servicios (D-109). El próximo turno de la pestaña Barberos (`/barberos/proximos-turnos`) es informativo y no reserva. En la pestaña Horario (D-124), con servicio marcado y turno conocido, «Reservar ese turno» abre Fecha y hora con servicio, barbero marcado (o Cualquiera disponible), `sinPasoServicio`, `fecha`, `iniciaEn` y `desdeTurno: '1'`; Atrás vuelve al detalle con todo marcado. Solo con `desdeTurno` Fecha y hora comprueba esa hora con la disponibilidad real (`considerarMisCitas`, D-112) antes de permitir «Continuar»: si ya no está libre o choca con una cita del cliente, abre ese día sin hora elegida y con el aviso que ya existe; si la comprobación falla, usa el estado de error con reintento; una vez resuelta no se repite ni borra lo que el cliente elija después. Quien llega con `iniciaEn` desde el Resumen, reprogramar, reservar de nuevo o un aviso no cambia. La disponibilidad y las reglas siguen validándose en `POST /citas`.
  - Desde una reseña (D-125): «Reservar este corte», visible en cada reseña con servicio activo y barbería no pausada, abre `Reserva 3 Fecha y hora` con el servicio y el barbero de la reseña y sin paso Servicio (`desdeResena`); si el barbero ya no ofrece el servicio o no está, abre con «Cualquiera disponible» y el aviso existente. La reseña ya no se marca ni cambia la barra del detalle (sustituye al modo de selección de T10.87).
  - `"Califica tu visita"` (si `puedeResenar`) o vista/edición de la reseña propia si `resena` no es nulo.
- Auditar creación y cancelación (CU-07, RN-17). El orden de validación de §8.5 da el código ante varios fallos.

## API
| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| GET | /barberias/:id/disponibilidad | Pub | 200 |
| GET | /barberias/:id/disponibilidad/dias | Pub | 200 |
| POST | /citas | Pub (cualquier usuario autenticado, D-31) | 201 |
| GET | /citas/mias | C | 200 |
| GET | /citas/:id | C (B, P: etapa 4) | 200 |
| PATCH | /citas/:id/cancelar | C (B, P: etapa 4) | 200 |
| PATCH | /citas/:id/reprogramar | C | 200 |

## Errores
DATOS_INVALIDOS, AUTENTICACION_REQUERIDA, NO_ENCONTRADO, RECURSO_INACTIVO, SERVICIO_NO_OFRECIDO, HORARIO_PASADO, ANTICIPACION_INSUFICIENTE, FECHA_DEMASIADO_LEJANA, FUERA_DE_HORARIO, BARBERO_NO_DISPONIBLE, HORARIO_OCUPADO, CRUCE_DEL_CLIENTE, LIMITE_DE_CITAS, CANCELACION_TARDIA, TRANSICION_INVALIDA, TELEFONO_REQUERIDO (D-116). Ver docs/errores.md.

## Pantallas
Tomadas de docs/pantallas.md. Las variantes son estados de la misma ruta.

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Reserva 1 Servicio (fila única con el detalle de la barbería, D-122) | 69:261 | (cliente)/barberias/[id]/reserva/servicio |
| Reserva 2 Barbero | 69:341 | (cliente)/barberias/[id]/reserva/barbero |
| Reserva 3 Fecha y hora (horario ocupado 69:432) | 57:109 | (cliente)/barberias/[id]/reserva/fecha-hora |
| Reserva 4 Resumen | 70:410 | (cliente)/barberias/[id]/reserva/resumen |
| Reserva exitosa | 70:556 | (cliente)/barberias/[id]/reserva/exito |
| Mis citas Próximas (sin citas 71:657) / Historial | 71:509 / 71:567 | (cliente)/(pestanas)/citas |
| Detalle de cita (hoja de cancelar 72:641, fuera de plazo 72:696, cancelada 72:751; mejoras E4B.H) | 72:590 | (cliente)/citas/[id] |

## Criterios de aceptación
Cada criterio debe poder escribirse como una prueba, con valores concretos.
- PO-01 (HU-RES-01): Dado un servicio de 30 min y el barbero libre mañana 10:00 local, cuando POST /citas con ese `iniciaEn`, entonces 201 CONFIRMADA, `terminaEn` 10:30, `precioReserva` y `duracionReserva` copiados.
- PO-02, RN-11: Dada una cita 10:00–10:30 del barbero, cuando otro cliente reserva 10:15 (o 10:00), entonces HORARIO_OCUPADO 409 y queda una sola cita.
- PO-03, RN-04: Dada una cita que termina a las 10:00, cuando se reserva a las 10:00, entonces 201, y GET /disponibilidad ofrece las 10:00.
- PO-04: Dado el pasado, un inicio fuera del horario y un día con Bloqueo, cuando se reserva, entonces HORARIO_PASADO, FUERA_DE_HORARIO y BARBERO_NO_DISPONIBLE; con inicio en ahora + 29 min, ANTICIPACION_INSUFICIENTE; a ahora + 30 min, 201; a 31 días, FECHA_DEMASIADO_LEJANA.
- PO-05: Dadas 20 solicitudes simultáneas al mismo barbero y horario, cuando se procesan, entonces una devuelve 201, 19 HORARIO_OCUPADO y hay una sola cita.
- RES-06: Dado `claveIdempotencia` repetida por el mismo cliente, cuando reintenta, entonces recibe la misma cita y no se crea otra.
- RN-08, RN-09: Dado un cliente con una cita 10:00–10:30 en otra barbería, cuando reserva 10:15, entonces CRUCE_DEL_CLIENTE; con 3 citas futuras activas en la barbería, la cuarta es LIMITE_DE_CITAS; con `maxCitasActivas` 2, la tercera.
- CU-07 A3: Dados dos barberos libres y uno con más citas ese día, cuando reserva sin `barberoId`, entonces se asigna el de menos citas (empate: menor `id`) y la respuesta trae su `barbero`.
- SEG-02: Dado un `servicioId` o `barberoId` de otra barbería o inexistente, cuando GET /disponibilidad o POST /citas, entonces NO_ENCONTRADO 404 (no SERVICIO_NO_OFRECIDO); una barbería inactiva o no publicada también da NO_ENCONTRADO, incluso a sus miembros.
- RES-02, RES-06 (D-33): Dado un barbero con membresía ACTIVO y Usuario inactivo, cuando GET /disponibilidad o POST /citas con su `barberoId`, entonces NO_ENCONTRADO 404; sin `barberoId` (Cualquiera disponible) sus horarios no cuentan ni se le asigna; sus citas existentes siguen igual.
- RN-23, RN-26: Dado un barbero de la barbería sin ese servicio, entonces SERVICIO_NO_OFRECIDO; con un Bloqueo de toda la barbería, no hay horarios y `dias` marca `disponible` falso.
- RN-34: Dada una PENDIENTE con `anticipoVenceEn` pasado, cuando se consulta la disponibilidad o se reserva ese horario, entonces está libre. La disponibilidad solo lee y la muestra libre, sin cancelar nada; la PENDIENTE vencida pasa a CANCELADA ("Anticipo vencido", canceladaPorId nulo) en POST /citas (dentro de la transacción, skill `reservas-concurrencia`) y en el proceso programado.
- RES-07, RES-08: Dado un cliente con citas CONFIRMADA, CANCELADA y COMPLETADA, cuando pide `estado=PENDIENTE,CONFIRMADA`, entonces solo ve las activas por fecha ascendente; nunca citas ajenas.
- PO-08, RN-13: Dado `minutosMinCancelacion` 120, cuando cancela con inicio en 2 h exactas, entonces 200 CANCELADA con motivo, quién y cuándo, y el horario se puede reservar; con 119 min, CANCELACION_TARDIA y sigue CONFIRMADA.
- PO-09, RN-16: Dada una cita CANCELADA, cuando se cancela de nuevo, entonces TRANSICION_INVALIDA.
- PO-06: Dada la cita de otro cliente o de otra barbería, cuando GET o PATCH cancelar, entonces NO_ENCONTRADO; sin token, AUTENTICACION_REQUERIDA.
- RES-09: Dada una cita cancelada, cuando GET /citas/:id, entonces trae `motivoCancelacion` y `canceladaEn`.
- E4B.H (D-59): Dada una cita `CONFIRMADA` futura en una barbería con portada, coordenadas y `minutosMinCancelacion: 120`, cuando `GET /citas/mias` y `GET /citas/:id`, entonces `urlPortada` y `zonaHoraria` vienen en ambos, y el detalle incluye `latitud`, `longitud`, `cancelableHastaEn` exactamente 2 h antes de `iniciaEn` y `anticipoPagado` (`null` sin anticipo); dada una cita `COMPLETADA` hace 3 días sin reseña, `puedeResenar` es `true` y tras crearla pasa a `false` con `tieneResena: true` y `resena` poblada en el detalle.
- E4B.H API (D-59): Dado `minutosMinCancelacion` 120 y una CONFIRMADA con `iniciaEn` 2026-12-10T15:00Z, cuando GET /citas/:id, entonces `cancelableHastaEn` es 2026-12-10T13:00:00Z y `puedeCancelar` es `true` con ahora = 13:00:00Z exactos y `false` a las 13:00:01Z. Dada una CANCELADA, COMPLETADA o AUSENTE, `cancelableHastaEn` es `null`.
- E4B.H anticipo: Dada una cita con `Pago` ANTICIPO APROBADO de "5000.00", `anticipoPagado` es `"5000.00"`; sin pago, o con el ANTICIPO no APROBADO, es `null`. `GET /citas/mias` no hace una consulta por cita.
- E4B.H reseña: Dada una COMPLETADA con reseña, GET /citas/:id trae `resena` con todos los campos de `esquemaResena`, no solo `{ id, calificacion, comentario, editableHastaEn }`.
- E4B.H app: Dada una cita a las 00:30 de mañana en la zona de la barbería (distinta a la del teléfono), la insignia dice `"Mañana"`; con `puedeCancelar` falso y cita activa se ve `72:696` sin hora límite; sin `telefono` no hay botón de llamar.
- E4B.H reservar de nuevo: con barbería no visible, mensaje; con servicio inactivo, paso servicio con aviso; con barbero inactivo o sin ese servicio, paso barbero con `"Ese barbero ya no está disponible, elige otro"`; un doble toque abre una sola navegación.

## Pruebas
- Casos PO: PO-01 a PO-05, PO-06 (citas), PO-08, PO-09; más reintento con la misma clave, horario cancelado que se vuelve a tomar y PENDIENTE vencida (§12.2). RNF-01 en disponibilidad.
- Por regla: casos límite de la skill `disponibilidad-horarios`; una prueba por código del orden de §8.5; zona horaria (cita 20:00 locales cuenta en su fecha local).

## Fuera de alcance
- Acciones de barbero y propietario (cancelar con motivo, agenda, estado, reasignar, cita manual RES-16): etapa 4. Foto de referencia (RES-14), asesor (RES-13) y cobro del anticipo (RES-15, etapa 5). Recordatorios (NOT).

- D-116: Dado un cliente sin teléfono, cuando POST /citas con una clave nueva, entonces 409 `TELEFONO_REQUERIDO` y no se crea la cita; con teléfono guardado, 201; con una clave ya usada, 200 con la cita existente aunque ya no tenga teléfono; el personal registra citas sin esa exigencia.

## Dudas
Menores (Decidido, se anota en el PR):
- D1: forma de GET /disponibilidad (no definida en el DERCAS): la propuesta del contrato arriba.
- D2: respuesta ante una `claveIdempotencia` (UUID) repetida: 200 con la cita existente, aunque el cuerpo difiera; ver el contrato de POST /citas.
- D3: orden y filtros de Mis citas no definidos: lo propuesto arriba.
- D4: `puedeCancelar` (inicio − ahora ≥ minutosMinCancelacion y estado activo) y el teléfono de la barbería los necesitan las pantallas 72:696 y 72:641; no están en §10.
- D5: `diaSemana` 0 = domingo (Luxon `weekday` % 7); bloques de 15 min en horas de reloj (:00, :15, :30, :45); `diasMaxAnticipacion` por fecha local (hoy local + N días).
- D6: inicio fuera del bloque de 15 minutos: DATOS_INVALIDOS (ya en docs/reglas.md Dudas 1). BARBERO_NO_DISPONIBLE también cubre el cierre de toda la barbería.
- D7: reservar o consultar disponibilidad de una barbería inactiva o no publicada: NO_ENCONTRADO para todos, miembros incluidos (la excepción de D-32 es solo para ver el detalle). La cita nace PENDIENTE si corresponde anticipo según D-62, D-65 y D-87.
Ninguna abierta. Decidido (para el PR):
- N1 (D-31): un barbero sin HorarioAtencion propio ese día no trabaja ese día (RN-05); no hereda el horario general.
- N2 (D-31): un barbero o propietario puede reservar como cliente en su misma barbería, sin restricción adicional.
- N3 (menor): con `barberoId` explícito: membresía INVITADO de la misma barbería, Usuario inactivo (D-33) o barbero ajeno: NO_ENCONTRADO (el INVITADO no es público); membresía INACTIVO: RECURSO_INACTIVO. Orden: NO_ENCONTRADO, RECURSO_INACTIVO, SERVICIO_NO_OFRECIDO.
- N4 (menor): una PENDIENTE ocupa el horario hasta el instante anterior a `anticipoVenceEn` (D-89); POST /citas usa el mismo límite que la disponibilidad.

## E4B.L: cancelación tardía de la barbería (D-80)
- Tardía = la cancela el personal (`canceladaPorId` ni nulo ni el cliente) con menos de 2 horas (120 min, fijo) entre `canceladaEn` e `iniciaEn`.
- Aviso al cliente: título "La barbería canceló tu cita", cuerpo "Te avisamos con poco tiempo: <servicio>, <fecha local>. Elige otra hora." y `datos` `{ tipo: "CITA_CANCELADA", citaId, tardia: true }`. Al barbero (si canceló el propietario) le llega el aviso de siempre.
- `<cita>` suma `cancelacionTardia` (booleano; falso si no está cancelada). El detalle de la cita del cliente muestra que la barbería canceló con poco aviso y el botón principal "Elegir otra hora", que reserva de nuevo el mismo servicio y barbero (una cita cancelada no se reprograma, D-71).
- Criterios: cancela el barbero a 1 h 59 min del inicio → aviso tardío y `cancelacionTardia` verdadero; a 2 h exactas → aviso de siempre y falso; cancela el cliente a 30 min → falso; vence el anticipo (sistema) → falso.

## E4D.H (D-83): barbería pausada (O4) y cambiar servicio (O6)
- **O4 (barbería pausada):** `GET /barberias/:id/disponibilidad`, `GET /barberias/:id/disponibilidad/dias`, `POST /citas`, `PATCH /citas/:id/reprogramar` y `POST /barberias/:id/citas` comprueban `barberiaAceptaReservas`: si la barbería está `activo && publicada && !visibleParaClientes`, responden `BARBERIA_PAUSADA` (409) con `detalles: { fechaRegresoEn }` (si `!activo || !publicada`, siguen respondiendo `NO_ENCONTRADO` 404). Las citas existentes siguen operables (ver, cancelar, completar, marcar ausente, cambiar servicio por personal y reseñar).
- **O6 (`PATCH /citas/:id/servicio`):** cuerpo estricto `{ servicioId: uuid }` → `200 { datos: <cita> }`.
  - **Estado obligatorio:** solo `CONFIRMADA` (tanto cliente como personal). En `PENDIENTE` (anticipo en pago, RN-34) o estados finales (`COMPLETADA`, `CANCELADA`, `AUSENTE`) → `TRANSICION_INVALIDA` (409).
  - **Permisos y plazo:** cliente dueño solo dentro del plazo RN-13 (`ahora <= iniciaEn - minutosMinCancelacion`, límite exacto permitido; pasado → `CANCELACION_TARDIA` 409 con `{ telefono }` en `detalles`); personal (`PROPIETARIO` activo o `BARBERO` asignado) mientras esté `CONFIRMADA` y `ahora < terminaEn` (incluso fuera de plazo o ya iniciada); desde `terminaEn` (límite exacto ya rechazado) → `TRANSICION_INVALIDA` 409 con «La cita ya terminó. Registra el servicio realizado al completarla.» (D-105, el servicio realizado se registra al completar: `agenda.md` y `pagos.md`). Barbero no asignado, otra barbería o usuario ajeno → `NO_ENCONTRADO` 404.
  - **Concurrencia (`reservas-concurrencia`):** transacción `READ COMMITTED` con reintentos (`esReintentable`); bloqueos en orden `perfiles_barbero` `FOR UPDATE` → `cancelarVencidas` → `usuarios` `FOR UPDATE` (si `clienteId` no nulo) → `citas` `FOR UPDATE`. Respaldo `ex_citas_barbero_sin_cruce` (`HORARIO_OCUPADO` 409).
  - **Validaciones:** mismo `servicioId` actual → `DATOS_INVALIDOS` 422; servicio inexistente o de otra barbería → `NO_ENCONTRADO` 404; servicio inactivo → `RECURSO_INACTIVO` 409; barbero asignado no ofrece el servicio → `SERVICIO_NO_OFRECIDO` 422 (RN-23).
  - **Anticipo (RN-36):** suma `Pago` `ANTICIPO` `APROBADO` en `Decimal`; si `anticipoPagado > servicioNuevo.precio` → `ANTICIPO_SUPERA_PRECIO` (409) con `detalles: { anticipoPagado, precioNuevo }`; si es `<=`, se permite sin cobrar otro anticipo y el pago final sigue descontándolo.
  - **Duración y horario:** `nuevoTerminaEn = iniciaEn + servicioNuevo.duracionMinutos`. Si `nuevoTerminaEn > actual.terminaEn`, valida horario general y del barbero (`FUERA_DE_HORARIO` 422), bloqueos (`BARBERO_NO_DISPONIBLE` 409), cruce del barbero excluyendo la propia cita (`HORARIO_OCUPADO` 409) y cruce del cliente excluyendo la propia cita si tiene `clienteId` (`CRUCE_DEL_CLIENTE` 409). Si `nuevoTerminaEn <= actual.terminaEn`, siempre cabe.
  - **Efectos:** congela `servicioId`, `precioReserva`, `duracionReserva` y `terminaEn` (RN-02, RN-03); conserva `iniciaEn`, `perfilBarberoId`, notas, foto de referencia y pagos; audita `CITA_SERVICIO_CAMBIADO` (§11.7) con servicio, precio, duración y `terminaEn` anterior y nuevo; si `nuevoTerminaEn < actual.terminaEn`, dispara la cola de `ofrecerHorariosLiberados` tras el commit; envía aviso `CITA_SERVICIO_CAMBIADO` al barbero (si actúa cliente o propietario) y al cliente (si actúa barbero o propietario y `clienteId` no nulo; nunca al actor).
- **Criterios de aceptación (O6):**
  - Plazo exacto RN-13: con `minutosMinCancelacion = 120`, cliente a 120 min exactos → `200`; a 119 min 59 s → `CANCELACION_TARDIA` 409 con `{ telefono }`.
  - Servicio que el barbero no ofrece → `SERVICIO_NO_OFRECIDO` 422; servicio de otra barbería → `NO_ENCONTRADO` 404; servicio inactivo → `RECURSO_INACTIVO` 409.
  - Choque y concurrencia: alargar servicio chocando con otra cita del barbero → `HORARIO_OCUPADO` 409; dos cambios/reservas simultáneos al mismo tramo → solo uno gana y el otro `HORARIO_OCUPADO` 409.
  - Anticipo > nuevo precio → `ANTICIPO_SUPERA_PRECIO` 409 con `{ anticipoPagado, precioNuevo }`; anticipo <= nuevo precio → `200` sin nuevo anticipo y `montoSugerido = nuevoPrecio - anticipo`.
  - Personal fuera de plazo (o ya iniciada, aún `CONFIRMADA` y antes de `terminaEn`) → `200`; personal con `ahora = terminaEn` → `TRANSICION_INVALIDA` 409 y a `terminaEn - 1 ms` → `200` (D-105); el cliente no se ve afectado; cita en `PENDIENTE`, `COMPLETADA`, `CANCELADA` o `AUSENTE` (cliente o personal) → `TRANSICION_INVALIDA` 409; otra barbería o barbero no asignado → `NO_ENCONTRADO` 404.
  - Acortar duración libera el tramo y `ofrecerHorariosLiberados()` avisa a inscritos de la lista de espera; foto de referencia y notas intactas; auditoría `CITA_SERVICIO_CAMBIADO` y avisos correctos.

## E4D.AB: Reserva Premium (pasos 3 y 4, D-110)

### Reglas transversales
- **`EncabezadoPaso` y la barra de progreso no cambian** (conservan su animación y `progresoPaso`, incluido el flujo desde el enlace del barbero de D-109).
- No se usa `CorteDiagonal` en estas pantallas (identidad visual §6).
- Solo tokens del tema (`useTema`, `espacios`, `radios`, `tipografia`, `movimiento`, `coloresDeSeleccion`, `conAlfa`), contraste AA en claro y oscuro, áreas táctiles ≥ 48 dp y respeto a «reducir movimiento».

### Paso 3 · Fecha y hora (`(cliente)/barberias/[id]/reserva/fecha-hora`)
1. Encabezado y barra de pasos actuales; título «¿Cuándo te / *esperamos?*».
2. **Tarjeta «tu reserva»** (`colorSuperficie`, borde 1 px, `radioOpcion`): avatar con inicial del barbero en latón suave (o su foto si tiene), servicio y duración en `cuerpoFuerte`, «con <barbero> · <barbería>» en `detalle` secundario (con Cualquiera disponible: «con quien esté disponible») y precio a la derecha en Fraunces 600 18 tabular.
3. **Tarjeta «Lo más pronto»** (borde latón al 45 %, fondo latón al 7–8 %, ícono rayo en `colorAcentoTexto`): etiqueta `bloque` en latón «LO MÁS PRONTO», debajo «Hoy, HH:mm» / «Mañana, HH:mm» / «Mié 23, HH:mm» en Fraunces 20 y botón píldora de contorno «Elegir» (pasa a «Elegida» si coincide con la selección actual) que selecciona ese día y esa hora. Sale del primer día con `libres > 0` y su `primerInicio`; si ningún día tiene huecos, la tarjeta no se muestra.
4. Cabecera del calendario: mes del día visible en `bloque` secundario a la izquierda y, a la derecha con ícono de reloj, «Horas de la barbería» (`ayuda`).
5. **Tira horizontal de días** (`DiaCalendario` extendido, 64×88, `radioTarjeta`): día corto arriba («HOY», «LUN»…), número en `numeroDia` e indicador inferior según `libres` y `cerrado`:
   - `libres ≥ 8`: 3 puntos.
   - `3 ≤ libres ≤ 7`: 2 puntos.
   - `1 ≤ libres ≤ 2`: 1 punto en latón (`colorAcento`).
   - `libres === 0` y `cerrado === false`: texto «Lleno» a opacidad 0,6; seleccionable para mostrar la tarjeta de lista de espera.
   - `cerrado === true`: texto «Cerrado» a opacidad 0,4; no seleccionable.
   - Día seleccionado: `coloresDeSeleccion` (los puntos toman el color del contenido). Etiqueta accesible descriptiva («martes 22, 12 horas libres» / «lunes 21, sin horas libres» / «viernes 25, cerrado»). Debajo, leyenda «● Muchos libres» (tinta) y «● Quedan pocos» (latón).
6. **Bloques horarios del día elegido**: Mañana (antes de 12:00), Tarde (12:00 a 18:00) y Noche (desde 18:00), cada uno con ícono lineal en latón (amanecer, sol, luna), nombre en `bloque`, contador «N libres» / «1 libre» en `detalle` secundario y rejilla de 4 columnas de `ChipHora` (alto 48, `radioHora`, `hora` tabular) con `coloresDeSeleccion`. Solo se muestran los bloques que tienen horas.
7. **Día lleno** (`cerrado === false && libres === 0`): tarjeta con borde discontinuo, «Este día está lleno» (`tituloEstado`), «{barbero} no tiene horas libres el <día>.» y botón de contorno «Avísame si se libera un horario» (lista de espera existente, confirmación y estado «Ya estás en la lista de espera» en `colorExito`). No se muestra en días `cerrado: true` (incluye hoy sin jornada restante).
8. **Barra inferior** (`BarraInferior`): «TU CITA» (`bloque` secundario) y debajo fecha y hora en Fraunces 600 20 tabular (o «Elige una hora»), más botón primario «Continuar →» deshabilitado sin hora.
- Al cambiar de día se borra la hora elegida. Se conservan la preselección por `fecha` (`HORARIO_LIBERADO`), el aviso `HORARIO_OCUPADO` al volver del Resumen, el modo sin conexión, el modo reprogramar y los estados de carga (esqueletos), error y vacío.

### Paso 4 · Resumen (`(cliente)/barberias/[id]/reserva/resumen`)
1. Encabezado y barra de pasos actuales; título «Revisa tu *cita.*».
2. **Ticket** (`colorSuperficie`, borde 1 px, `radioTicket`):
   - Cabecera: cuadro de 40 con inicial de la barbería en latón suave (o logo/portada si existe), nombre en `tituloTarjeta` y dirección en `detalle` secundario; debajo fecha larga en `bloque` latón («MARTES 22 DE DICIEMBRE»), hora en Fraunces 600 56/60 tabular, «hasta HH:mm» en `cuerpoMedio` secundario y enlace «Cambiar» a la derecha (tinta subrayada, regla de contraste §2).
   - `Perforado` con dos muescas semicirculares de 24 en los bordes (color de fondo y borde 1 px).
   - Filas separadas por divisor de 1 px: «Servicio» (`ayuda` secundario) con «<servicio> · <duración>» (`cuerpoFuerte`) y «Cambiar»; «Te atiende» con avatar de 36, «<barbero> ★ <promedio> (<total>)» (o «Te asignamos uno al confirmar» con Cualquiera disponible) y «Cambiar».
   - Pie: «Total» y precio en Fraunces 600 26 tabular.
3. **Avisos sin tarjeta** sobre el fondo con ícono lineal en latón: plazo de cancelación (`puedesCancelar*`) y forma de pago (`pagoEnBarberia` o `pagoPorConfirmar` según el anticipo).
4. **«Para tu barbero»** (`tituloSeccion`) con «Opcional. {barbero} lo verá antes de tu cita.»: campo «Notas» de 96 de alto con contador `0/200` alineado a la derecha, y debajo foto de referencia como botón de borde discontinuo («Agregar foto de referencia» / «Un corte que te guste o tu Pruébatelo»); con foto adjunta muestra miniatura de 56, «Foto adjunta · Se sube al confirmar» y «Quitar». Conserva preselección de Pruébatelo (D-72) y subida tras crear la cita (CU-07 A6).
5. **Barra inferior**: «TOTAL» (`bloque`) y precio en Fraunces 600 24 a la izquierda, y «Confirmar cita» primario ocupando el resto. Conserva idempotencia (D2), regreso a paso 3 ante `HORARIO_OCUPADO` y demás rechazos.

### Navegación «Cambiar» desde el Resumen
- **Cambiar hora:** vuelve al paso 3 conservando la fecha y la hora seleccionadas.
- **Cambiar servicio:** vuelve al paso 1 conservando barbero y fecha; como la duración puede cambiar, la hora se limpia y se vuelve a elegir en el paso 3 con la misma fecha preseleccionada.
- **Cambiar barbero:** vuelve al paso 2 y después al paso 3 con la fecha preseleccionada; la hora se conserva solo si sigue libre para el barbero elegido. Si la reserva vino del enlace del barbero (D-109), «Cambiar» barbero no se muestra.

### Criterios de aceptación (E4D.AB)
- **API día con horas:** `GET /barberias/:id/disponibilidad/dias` devuelve `disponible: true`, `cerrado: false`, `libres` igual al total de `GET /disponibilidad` para esa fecha y `primerInicio` igual al primer `iniciaEn` en ISO UTC, sin consultas adicionales por día.
- **API día lleno:** dado un día con jornada pendiente pero todas las horas ocupadas por citas, devuelve `disponible: false`, `cerrado: false`, `libres: 0`, `primerInicio: null`.
- **API día cerrado por horario o bloqueo:** dado un día sin horario de atención (barbería o barbero) o cubierto totalmente por un cierre/bloqueo de día completo, devuelve `disponible: false`, `cerrado: true`, `libres: 0`, `primerInicio: null`.
- **API hoy con horas ya pasadas:** cuando ya pasaron todas las horas útiles de hoy (considerando `minutosMinAnticipacion` y duración del servicio), hoy devuelve `disponible: false`, `cerrado: true`, `libres: 0`, `primerInicio: null`, de modo que la app no ofrece lista de espera para un día ya terminado.
- **API Cualquiera disponible:** sin `barberoId`, `libres` cuenta la unión sin duplicados de inicios libres de todos los candidatos activos que ofrecen el servicio, `primerInicio` es el menor inicio de esa unión y `cerrado` es `false` si al menos un candidato tiene jornada restante ese día.
- **App paso 3:** los umbrales de puntos (`≥ 8`, `3–7`, `1–2`), «Lleno» (muestra tarjeta de lista de espera) y «Cerrado» (deshabilitado) coinciden con el contrato; «Lo más pronto» aparece solo cuando hay algún día con `libres > 0`, selecciona ese día y esa hora y pasa a «Elegida»; cambiar de día borra la hora elegida.
- **App paso 4 y flujos:** los tres «Cambiar» cumplen las reglas anteriores (sin «Cambiar» barbero desde enlace del barbero); notas muestra contador `0/200`; foto muestra miniatura y «Quitar»; se conservan `HORARIO_OCUPADO`, Pruébatelo y «Quiero este corte».

## E4D.AD: Cruces propios del cliente en Fecha y hora (D-112)

### Comportamiento en la API
- `considerarMisCitas=true` es opt-in en `GET /barberias/:id/disponibilidad` y `GET /barberias/:id/disponibilidad/dias`. Sin él, ambos endpoints no consultan citas del cliente ni devuelven `cruzaConTuCita` / `soloCruzaConTusCitas` (Registrar cita del barbero y el panel web no lo envían).
- Con `considerarMisCitas=true`, se cargan las citas activas del usuario autenticado (`clienteId = usuarioId`, en cualquier barbería, `CONFIRMADA` o `PENDIENTE` vigente según RN-34, excluyendo `excluirCitaId` solo si es propia según PO-06) en **una sola consulta** por rango, en paralelo con `cargarRango` (sin N+1).
- Un inicio `t` con servicio de duración `D` tiene `cruzaConTuCita: true` cuando existe una cita activa del cliente `[cInicio, cFin)` tal que `cInicio < t + D && cFin > t` (misma regla que RN-08; citas adyacentes exactas no cruzan).
- En `/disponibilidad/dias` con `considerarMisCitas=true`:
  - `libres` cuenta solo inicios sin cruce del cliente; `disponible = libres > 0`; `primerInicio` es el primer inicio sin cruce (o `null`).
  - `soloCruzaConTusCitas` es `true` únicamente cuando el barbero tiene al menos un inicio libre ese día pero todos cruzan con citas del cliente (`iniciosBarberia.length > 0 && libres === 0`).

### Comportamiento en la app cliente
- La reserva del cliente y reprogramar envían `considerarMisCitas=true` en ambos endpoints.
- **Tarjeta del día (`DiaCalendario`):** si `soloCruzaConTusCitas` es `true`, muestra «Tu cita» en lugar de «Lleno» (etiqueta accesible descriptiva) y al tocarlo se muestran los chips marcados como «Tu cita» sin ofrecer lista de espera.
- **Horarios (`ChipHora` estado `'tu-cita'`):** las horas con `cruzaConTuCita: true` se muestran deshabilitadas con la marca «Tu cita» y etiqueta accesible «HH:mm, ya tienes una cita a esa hora», con el mismo estilo visual y altura uniforme que «Actual». Los contadores por bloque cuentan solo horas seleccionables.
- **«Lo más pronto»:** sale de `primerInicio` de `/dias`, por lo que nunca sugiere una hora con cruce propio.
- **Revalidación al cambiar barbero o recargar:** si la hora preseleccionada aparece ahora con `cruzaConTuCita: true`, se borra la selección y Continuar queda deshabilitado.
- **Carrera al confirmar o reprogramar (`CRUCE_DEL_CLIENTE`):** vuelve con `router.dismissTo` a la pantalla `fecha-hora` existente (sin duplicar pila) mostrando un aviso claro e invalidando disponibilidad; las notas y la foto de referencia guardadas en el borrador se conservan intactas.
- **Caché persistida (D-73):** `VERSION_ESQUEMA_CACHE` sube de 2 a 3 para descartar respuestas previas sin `cruzaConTuCita` / `soloCruzaConTusCitas`.

### Criterios de aceptación (E4D.AD)
- **Sin `considerarMisCitas`:** `/disponibilidad` y `/disponibilidad/dias` omiten `cruzaConTuCita` y `soloCruzaConTusCitas` y mantienen exactamente los mismos `libres`, `disponible` y `primerInicio` de D-110 incluso si el usuario tiene citas propias en ese rango.
- **Cruce en misma u otra barbería:** con `considerarMisCitas=true`, una cita activa del cliente (en la misma u otra barbería) marca `cruzaConTuCita: true` en todos los inicios que se solapan parcialmente o por completo con la duración del servicio y `false` en horarios adyacentes exactos; citas `CANCELADA`, `COMPLETADA`, `AUSENTE`, `PENDIENTE` vencidas o de otros clientes no marcan cruce.
- **`excluirCitaId` al reprogramar:** con `considerarMisCitas=true` y `excluirCitaId` propio, esa cita no produce cruce (otra cita activa del cliente sí); un `excluirCitaId` ajeno se ignora (PO-06).
- **`/dias` con `considerarMisCitas=true`:** `libres`, `disponible` y `primerInicio` excluyen los inicios con cruce; cuando todos los inicios libres del día cruzan con el cliente, `cerrado: false`, `libres: 0`, `disponible: false`, `primerInicio: null` y `soloCruzaConTusCitas: true`; sin N+1 (RNF-01).
- **App cliente:** chip «Tu cita» deshabilitado con etiqueta accesible correcta y misma altura que la fila; tarjeta del día muestra «Tu cita» y no ofrece lista de espera cuando `soloCruzaConTusCitas: true`; carrera `CRUCE_DEL_CLIENTE` vuelve a la misma Fecha y hora con aviso conservando notas y foto; cambiar de barbero desde el Resumen hacia una hora con cruce limpia la selección y deshabilita Continuar.

## Referencias
DERCAS §3.3, §4.1, §4.2, §4.7, §4.8, §8.5, §8.6, §9.2, §10.1, §10.2, §12.2, CU-07, CU-09; decisiones D-09, D-19, D-31, D-33, D-71, D-72, D-73, D-109, D-110, D-112.
