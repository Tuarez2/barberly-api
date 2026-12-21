# Módulo agenda

Agenda del personal (rebanadas T4.2 y T4.4, bloqueos). Especificación: `docs/especificaciones/agenda.md`. El detalle de la cita para el personal (GET /citas/:id ampliado) vive en `reservas` (ver su README).

## Endpoints

| Método | Ruta                                               | Rol           | Éxito | Errores                                                                                                                         | Tarea |
| ------ | -------------------------------------------------- | ------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------- | ----- |
| GET    | /api/v1/barberias/:id/agenda                       | B, P          | 200   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401                                          | T4.2  |
| POST   | /api/v1/barberias/:id/bloqueos                     | B, P          | 201   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, HORARIO_OCUPADO 409, BLOQUEO_REPETIDO 409, DATOS_INVALIDOS 422, HORARIO_PASADO 422, 401 | T4.4  |
| GET    | /api/v1/barberias/:id/bloqueos                     | B, P          | 200   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, 401                                                                                     | T4.4  |
| DELETE | /api/v1/barberias/:id/bloqueos/:bloqueoId          | B (propio), P | 204   | NO_ENCONTRADO 404, 401                                                                                                          | T4.4  |
| PATCH  | /api/v1/barberias/:id/bloqueos/:bloqueoId          | P             | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, HORARIO_OCUPADO 409, DATOS_INVALIDOS 422, HORARIO_PASADO 422, 401                       | T8.41 |
| POST   | /api/v1/barberias/:id/bloqueos/:bloqueoId/aprobar  | P             | 200   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, TRANSICION_INVALIDA 409, 401                                                            | T8.40 |
| POST   | /api/v1/barberias/:id/bloqueos/:bloqueoId/rechazar | P             | 204   | ACCESO_DENEGADO 403, NO_ENCONTRADO 404, TRANSICION_INVALIDA 409, 401                                                            | T8.40 |

`rutasAgenda` se monta en `/barberias` junto a `rutasBarberias`, `rutasDisponibilidad` y `rutasAsesorEstilo` (no se pisan). Orden por solicitud: `autenticar` (401) → `contextoBarberia`: membresía ACTIVO en `:id` (404, D-18) → `exigirRol('PROPIETARIO', 'BARBERO')` (403) → consulta (422) → barbero consultado en el servicio (404, D-41).

### Consulta

`esquemaConsultaAgenda` de `src/compartido/contrato.ts` (estricto).

| Parámetro   | Regla                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------ |
| `fecha`     | Fecha local `AAAA-MM-DD` de la barbería que exista. Excluye `desde` y `hasta`              |
| `desde`     | Como `fecha`; va con `hasta`                                                               |
| `hasta`     | Como `fecha`, no anterior a `desde`, rango de 1 a 31 días inclusive (`MAXIMO_DIAS_AGENDA`) |
| `barberoId` | UUID del PerfilBarbero, opcional                                                           |

Ni `fecha` ni rango, ambos, o solo uno de `desde` y `hasta`: DATOS_INVALIDOS con `detalles`.

### Quién ve qué (§2.4, RN-18, D-41)

- Propietario: con `barberoId`, la agenda de ese barbero de su barbería (de otra barbería o inexistente: NO_ENCONTRADO); sin él, la de todos con `huecos` nulo.
- Barbero: solo la suya. Sin `barberoId` se toma su PerfilBarbero (con huecos); con el suyo, igual; con el de un compañero, de otra barbería o inexistente: NO_ENCONTRADO.
- Sin membresía ACTIVO en la barbería (cliente con citas en ella, otra barbería, INACTIVO, inexistente o id que no es UUID): NO_ENCONTRADO (D-18).

### Respuesta

`{ "datos": { "desde", "hasta", "dias": [<día>] } }`, un día por fecha del rango en orden:

- `citas`: las que empiezan ese día local (`Barberia.zonaHoraria`), en todos los estados, por `iniciaEn` ascendente (empate por id). `<citaAgenda>` = `{ id, estado, iniciaEn, terminaEn, pendienteDeCierre, cliente: { nombre, telefono }, servicio: { id, nombre }, barbero: { id, nombreVisible } }`; cita manual: `cliente` con `nombreCliente` y `telefonoCliente`. Sin correo ni id del cliente (RNF-17).
- `totalCitas`: citas del día sin las CANCELADA.
- `pendienteDeCierre` (AGE-11, RN-20): CONFIRMADA y `terminaEn` + 24 h ≤ ahora (límite incluido); el estado no cambia. Citas sin cerrar: la app pide los últimos 31 días y filtra.
- `bloqueos`: los que tocan el día (`iniciaEn` < fin del día y `terminaEn` > su inicio), también uno que empezó la víspera; del barbero consultado más los de toda la barbería (`barberoId` nulo); sin barbero, todos los de la barbería.
- `huecos`: solo con un barbero consultado; si no, nulo. Tramos `{ iniciaEn, terminaEn }` de su jornada (horario propio recortado al general, RN-05, D-31) menos pausas, bloqueos suyos y de toda la barbería (RN-26) y citas activas (CONFIRMADA o PENDIENTE con anticipo vigente, RN-04, RN-34). Día sin jornada: lista vacía. Usa `huecosDeBarbero` de `reservas/servicio.ts`, el mismo cálculo de la disponibilidad, sin bloques de 15 minutos, sin anticipación mínima y sin ventana de días.
- `jornada`: solo con un barbero consultado; si no, nula. `{ inicio, fin }` en `"HH:mm"` locales de `Barberia.zonaHoraria` (horario propio dentro del general, RN-05, D-31); `null` si ese día no trabaja o si un cierre de toda la barbería (feriado) o un bloqueo de día completo del barbero cubre toda su jornada.

### Rendimiento (RNF-01)

Barbería y barbero consultado en paralelo; luego citas, bloqueos y (con barbero) horarios, bloqueos y citas activas para los huecos, todo en paralelo. El reparto por día se hace en memoria, sin una consulta por día.

### Decisiones (para el PR)

- El barbero sin `barberoId` consulta su propia agenda y recibe `huecos` en lista (decisión del orquestador).
- Los huecos no se recortan con la hora actual: muestran el día completo.
- Una cita pertenece al día local de su `iniciaEn`.
- Zona horaria inválida en la base: 500 INTERNO (dato corrupto).

## Bloqueos (T4.4, AGE-08, AGE-09, RN-26, D-41, D-42)

Misma cadena que la agenda; el cuerpo usa `esquemaCrearBloqueo` y la consulta `esquemaConsultaBloqueos` (contrato, estrictos).

- POST `{ barberoId?, iniciaEn, terminaEn, motivo? }`: extremos ISO 8601 con zona en bloques de 15 min (RN-10), fin posterior al inicio, `motivo` recortado de hasta 200 (vacío = null). Barbero: `barberoId` omitido o el suyo (otro: NO_ENCONTRADO, D-41). Propietario: un barbero de su barbería, u omitido = cierre de toda la barbería (`barberoId` nulo, ADM-07). Día libre = ambos extremos en medianoche local de `Barberia.zonaHoraria` (D-42); el barbero sin `puedeEditarHorario` recibe ACCESO_DENEGADO (CU-14 A2, D-113) tanto en días completos como en cualquier rango que toque más de una fecha local (comparando `iniciaEn` con `terminaEn - 1 ms`; terminar en la medianoche siguiente cuenta como la misma fecha); el propietario no lo necesita.
- Concurrencia (skill `reservas-concurrencia`, RN-11, RN-26, RN-AGE-C): una transacción READ COMMITTED que primero toma `FOR SHARE` sobre la barbería y `FOR UPDATE` del PerfilBarbero (cierre: todos los de la barbería por `id`); después toma la hora (HORARIO_PASADO si empieza antes de ahora), busca citas activas que se solapan (`[iniciaEn, terminaEn)`, RN-04; PENDIENTE con anticipo vencido no cuenta) y, si hay, responde HORARIO_OCUPADO 409 con `detalles` = `[{ id, iniciaEn, terminaEn }]`; luego comprueba si la unión de bloqueos existentes (`APROBADO` y `PENDIENTE`; para barbero los suyos y los de toda la barbería; para cierre solo otros cierres de toda la barbería) ya cubre todo el rango y, si es así, responde BLOQUEO_REPETIDO 409; si no, inserta y audita BLOQUEO_CREADO. POST /citas relee los bloqueos tras su propio `FOR UPDATE` (`cargarRango` con `tx`): cita y bloqueo simultáneos nunca coexisten. Reintenta hasta 2 veces con `esReintentable`.
- GET `?desde&hasta&barberoId&pagina&limite`: `desde`/`hasta` opcionales, fechas locales AAAA-MM-DD inclusivas (como la agenda), bloqueos que tocan el rango; por `iniciaEn` (empate por id); `{ datos, meta }`. Barbero: los suyos y los de toda la barbería; Propietario: todos, o con `barberoId` los de ese barbero más los cierres.
- DELETE: borra la fila y audita BLOQUEO_ELIMINADO; 204 sin cuerpo. Barbero: solo el suyo (de un compañero, un cierre de toda la barbería, de otra barbería, inexistente o id que no es UUID: NO_ENCONTRADO). Propietario: cualquiera de su barbería.
- Se permite el solape parcial entre bloqueos (no así cubrir por completo un rango ya bloqueado: `BLOQUEO_REPETIDO`); fuera del horario de atención también se permite.

### Aprobación de bloqueos (O1, D-80, T8.40)

- `Barberia.modoBloqueos` (AVISAR por defecto o APROBAR) se cambia en PATCH /barberias/:id/reglas (módulo administracion). `Bloqueo.estado`: APROBADO por defecto o PENDIENTE; un PENDIENTE ocupa el horario igual que uno APROBADO, así que la disponibilidad, la agenda y POST /citas no cambian.
- POST de un barbero: con APROBAR nace PENDIENTE y avisa BLOQUEO_POR_APROBAR a los propietarios ACTIVO; con AVISAR nace APROBADO y avisa BLOQUEO_CREADO. El del propietario nace APROBADO y no avisa. Los avisos van tras el commit, sin esperar (`avisarBloqueo` en notificaciones), con datos `{ tipo, barberiaId, bloqueoId }`; no se apagan en NOT-07.
- aprobar: UPDATE condicionado a PENDIENTE (si no, TRANSICION_INVALIDA), audita BLOQUEO_APROBADO, no avisa. rechazar: DELETE condicionado a PENDIENTE, audita BLOQUEO_RECHAZADO con la fila en `antes` y avisa BLOQUEO_RECHAZADO al barbero. Barbero: ACCESO_DENEGADO; bloqueo ajeno o inexistente: NO_ENCONTRADO.
- PATCH (T8.41, solo P): `{ iniciaEn?, terminaEn?, motivo? }` (al menos uno; `motivo` null o vacío lo borra). Bloquea la fila y luego los perfiles (`ocuparRangoBloqueo`, compartido con crear): fin posterior al inicio, HORARIO_PASADO si cambia el inicio y ya pasó o si el fin nuevo ya pasó, y RN-AGE-B en el rango nuevo sin contar las citas que el rango anterior ya tapaba. Si solo cambia el motivo no revisa citas. Conserva barbero y estado; audita BLOQUEO_EDITADO.
- Volver de APROBAR a AVISAR aprueba todos los PENDIENTE en la misma transacción de las reglas, con una auditoría BLOQUEO_APROBADO por cada uno.

## Cerrar una cita (AGE-05, AGE-13, PAG-01, RN-CS-C, D-105)

PATCH /citas/:id/estado (`servicio.ts`, `cerrarEnTransaccion`): con `COMPLETADA` acepta `servicioId` opcional, el servicio realizado (RN-CS-C, D-105). `validarServicioRealizado` aplica las reglas de cambiar servicio sin disponibilidad (activo, de la barbería, ofrecido por el barbero, distinto del actual y anticipo `APROBADO` no mayor que su precio); la cita queda con ese servicio y su precio, sin tocar `iniciaEn`, `terminaEn` ni `duracionReserva`, y el sugerido y el ajuste usan ese precio. `CITA_COMPLETADA` guarda el servicio reservado en `antes` y el realizado en `despues`; no se envía aviso.

## Ficha de estilo (AGE-12, IA-06, HU-IA-03, D-38, D-43)

GET /citas/:id/ficha-estilo, montada en `reservas/rutas.ts`; la barbería sale de la cita. Acceso con `accesoPersonal` y el mismo orden que PATCH /estado: inexistente, ajena, id que no es UUID o membresía INACTIVO: NO_ENCONTRADO; cliente dueño: ACCESO_DENEGADO (PO-07); barbero no asignado: NO_ENCONTRADO (D-41).

- `{ datos: { citaId, notas, urlFotoReferencia, ultimoServicio } }` (`esquemaRespuestaFichaEstilo` del contrato). `urlFotoReferencia`: `urlTemporal` de 10 min pedida solo tras el acceso; nula sin foto o en estado final.
- `ultimoServicio`: la COMPLETADA más reciente del mismo `clienteId` en la misma barbería con `iniciaEn` anterior (empate por id), `{ iniciaEn, servicio: { id, nombre }, barbero: { id, nombreVisible } }`; nulo si no hay o si la cita es manual (sin `clienteId`).
- No lee la `ConsultaEstilo` vinculada: nada de rasgos ni recomendaciones (D-43, RN-27).

## Pruebas

`agenda.prueba.ts`: HU-AGE-01 (forma exacta, huecos con citas, bloqueo y pausa), día sin citas, todos los estados y `totalCitas`, cita manual, bloqueos que tocan el día, zona horaria (20:00 locales y Europe/Madrid), AGE-02 (semana, 31 días, validación), huecos por rol, RN-20 en el límite, D-41, D-18, SEG-05 y sesión. `bloqueos.prueba.ts`: AGE-08, AGE-09, HU-AGE-03, D-42, RN-10, HORARIO_PASADO, cierre, aislamiento, GET y DELETE. `bloqueos-concurrencia.prueba.ts`: RN-26 y RN-11 con POST /citas simultáneo. `bloqueos-aprobacion.prueba.ts`: D-80 (modo, estados, aprobar, rechazar, avisos, aprobación automática, concurrencia, aislamiento). `bloqueos-edicion.prueba.ts`: D-80 PATCH (rango, motivo, RN-AGE-B, cierre, HORARIO_PASADO, RN-10, aislamiento). `ficha-estilo.prueba.ts`: AGE-12, D-38, RN-31, D-43, PO-06, PO-07, D-41, D-18 y SEG-05. Bruno: `bruno/agenda/` (sesión del barbero o el propietario de la Barbería Centro).
