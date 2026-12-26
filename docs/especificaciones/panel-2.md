# Especificación: panel-2 (panel del propietario 2.0)

## Propósito
Rehacer el panel web (`barberly-panel`, D-10) para que el propietario configure **todo** lo de su barbería y opere su día (agenda, citas, cierres, reglas y anticipo) con poco texto, controles guiados y una lista de pasos que le dice qué falta para publicar. Se entrega en la Etapa 4C (`docs/hoja-de-ruta.md`) antes de los pagos en línea (E5.B) y las estadísticas (E5.C), que se montan sobre esta estructura.

## Auditoría del panel actual (2026-12-05)
Revisión del código de `web/` (subagente `disenador-ui`). El panel levantó en local, pero sin una sesión de propietario no se pudo pasar del inicio de sesión. Problemas concretos:

**Navegación**
- El menú tiene 3 ítems (Inicio, Gestión y Perfil) y Gestión es un cajón de sastre (`marco-panel.tsx:20-24`). `/gestion` es una página de enlaces que obliga a dar dos clics.
- Inicio (`inicio.tsx`) queda fuera de `MarcoPanel` (`rutas.ts:75`), con su propio encabezado y sin menú.
- Editar perfil, Elegir barbería y Registrar barbería usan `MarcoAcceso`: al entrar se pierde el menú.
- No hay migas. El enlace "‹ Volver" se repite en 8 pantallas y en una se escribe a mano ("←").
- El horario se edita en 7 pantallas, una por día. El de cada barbero vive en otra ruta, a la que se llega desde Personal → detalle → día.
- Cambiar de barbería es un enlace pequeño.
- Una ruta desconocida redirige a `/` sin avisar.
- En el móvil, el menú hace `flex-wrap` y empuja el contenido.

**Texto**
- Hay un subtítulo bajo cada h1 y bajo cada ítem de Gestión, y un `FormDescription` en casi todos los campos.
- El estado de publicación es un título con un párrafo, sin la causa (falta ADM-13).
- Hay botones con etiquetas largas y relleno como "Pronto verás…".

**Controles**
- Las horas y la duración se eligen con `<select>` nativo, y "abierto" y "con pausa" son checkboxes nativos.
- El precio es texto libre y "activo" es un botón con un párrafo.
- No hay confirmación en acciones destructivas: desactivar barbero, cancelar invitación, quitar portada o foto.
- El aviso de éxito queda en línea, puede quedar fuera de la vista y se pierde al recargar.
- No hay detección de cambios sin guardar: "Guardar" siempre está activo.

**Estados**
- La carga es un `<p>` que dice "Cargando…".
- Hay 4 copias del bloque de error con "Reintentar".
- Los vacíos son solo texto, sin ícono ni acción.

**Ancho y diseño**
- Todo está en `max-w-3xl` y solo se usan los cortes `sm:` y `md:`.
- Las listas no son tablas y esconden el precio, la duración y el estado.
- Los formularios van en una columna y los botones quedan lejos del título.

**Accesibilidad**
- El diálogo de reportar reseña es un `div` propio, sin trampa de foco ni Escape.
- Los enlaces "Volver", los chips de estilo y el botón `size="sm"` miden menos de 44 px.
- La descripción de los estilos va en `title`, que no funciona con teclado ni en pantallas táctiles.
- El ítem activo del menú se distingue solo por el color.

**Inventario reutilizable**
- `lucide-react` 1.82 (con `strokeWidth` 1.75), `radix-ui` 1.8.1 (paquete unificado, hoy solo se usa `Slot`), react-hook-form + zod, TanStack Query y `leaflet`.
- Componentes shadcn: `alert`, `button`, `card`, `form`, `input`, `label` y `textarea`.
- Componentes propios: `AvisoError`, `AvisoExito`, `CampoTexto`, `CampoAreaTexto`, `SelectorUbicacion`, `MarcoPanel` y `MarcoAcceso`.
- Faltan `select`, `switch`, `dialog`, `alert-dialog`, `tooltip`, `tabs`, `badge`, `skeleton`, `table`, `popover` y `sheet`. Salen de `radix-ui` sin dependencias nuevas. Los avisos al guardar necesitan `sonner`, que es la única dependencia nueva y se justifica en el PR de T9.2.

## Funcionalidades
| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| ADM-08 | Ver las citas de la barbería con filtros | Debe |
| ADM-09 | Cancelar o reasignar una cita a otro barbero disponible | Debería |
| ADM-10 | Configurar el tiempo mínimo de cancelación y la anticipación mínima y máxima | Debería |
| ADM-13 | Mostrar si la barbería es visible y qué le falta para publicarse | Debería |
| ADM-15 | Activar el anticipo y definir su monto (D-61 a D-65) | Podría |
| ADM-07 | Feriados y cierres de toda la barbería | Debería |
| AGE-01 a AGE-05, AGE-11 | Agenda de la barbería, detalle, completar, ausencia y citas sin cerrar, desde el panel | Debe |
| RES-16 | Registrar una cita a nombre de un cliente sin cuenta (D-66, D-67) | Debería |
| PNL-01 | Menú lateral con íconos en dos grupos, conmutador de barbería y migas | Debe |
| PNL-02 | Resumen del día (17:990) con indicadores y avisos accionables | Debe |
| PNL-03 | "Configura tu barbería": pasos con progreso y causa de "no publicada" | Debe |

`PNL-xx` son códigos de esta especificación (el DERCAS no cubre el diseño de escritorio, Hueco 6 de `pantallas.md`).

## Reglas aplicables
D-07 (publicación), RN-05 a RN-13, RN-14, RN-17, RN-20, RN-25, RN-26, RN-34 a RN-36 (con D-61 a D-65), RN-37 y RN-38, RN-NOT-A y RN-NOT-B, y D-41 (aislamiento entre compañeros). Ver `docs/reglas.md`. Reglas nuevas:

| Código | Regla | Error |
| --- | --- | --- |
| RN-PNL-A | `anticipoActivo` no puede pasar a verdadero mientras la pasarela de pagos no esté disponible (E5.B). Hasta entonces el panel muestra el interruptor bloqueado (D-65). | ANTICIPO_NO_DISPONIBLE |
| RN-PNL-B | Reasignar solo cambia el barbero de una cita PENDIENTE o CONFIRMADA futura. Conserva hora, servicio, precio, notas, foto y anticipo, y valida al barbero nuevo como una reserva (RN-04, RN-05, RN-11 y RN-26) con el mismo bloqueo de concurrencia (D-64). | TRANSICION_INVALIDA, SERVICIO_NO_OFRECIDO, FUERA_DE_HORARIO, BARBERO_NO_DISPONIBLE, HORARIO_OCUPADO |
| RN-PNL-C | La cita que registra el personal nace CONFIRMADA, nunca exige anticipo y no aplica `minutosMinAnticipacion`, `diasMaxAnticipacion` ni `maxCitasActivas` (son reglas del cliente). Sí aplica RN-04, RN-05, RN-06 (no en el pasado), RN-10, RN-11 y RN-26 (D-67). | HORARIO_PASADO y los de RN-PNL-B |

## Arquitectura de información
Menú lateral fijo de 240 px en escritorio, colapsable a solo íconos en tablet y en hoja lateral (`Sheet`) en móvil. Cada ítem lleva su ícono de lucide-react. El ítem activo lleva fondo, barra lateral y `aria-current`. Los grupos Negocio y Configuración recuerdan si están plegados. Perfil y Cerrar sesión quedan al pie. La separación y altura de los enlaces se adaptan para mostrar ambos grupos abiertos a 1366 × 768.

| Grupo | Ítem | Ícono | Ruta | Llega en |
| --- | --- | --- | --- | --- |
| — | Conmutador de barbería (arriba) | `Store` + `ChevronsUpDown` | — (reemplaza `/elegir-barberia` cuando hay sesión) | E4C.B |
| Negocio | Resumen | `LayoutDashboard` | `/resumen` (inicio) | E4C.B |
| Negocio | Agenda | `CalendarDays` | `/agenda` | E4C.C |
| Negocio | Pagos | `Wallet` | `/pagos` | E5.C |
| Negocio | Estadísticas | `ChartColumn` | `/estadisticas` | E5.C |
| Negocio | Reseñas | `Star` | `/resenas` | E4C.B (pantalla existente) |
| Configuración | Barbería | `Store` | `/barberia` | E4C.B (pantalla existente) |
| Configuración | Servicios | `Scissors` | `/servicios` | E4C.B (pantalla existente) |
| Configuración | Horarios y cierres | `Clock` | `/horarios` | E4C.D |
| Configuración | Equipo | `Users` | `/equipo` | E4C.B (pantalla existente) |
| Configuración | Reglas y anticipo | `SlidersHorizontal` | `/reglas` | E4C.E |
| Pie | Perfil y cerrar sesión | `CircleUser`, `LogOut` | `/perfil` | E4C.B |

- Un ítem aparece en el menú cuando se entrega su funcionalidad. Pagos y Estadísticas no se muestran antes de la E5.C, para no dejar pantallas vacías sin salida.
- Las rutas `/gestion/*` redirigen con `replace` a las nuevas y `/` redirige a `/resumen`. La ruta desconocida muestra una página 404 con ícono y botón "Ir al Resumen".
- Las migas (`Breadcrumb`) reemplazan los "Volver". Ejemplo: Equipo › Luis › Citas futuras.
- Mientras la barbería no esté publicada, Configuración lleva una insignia con el número de pasos requeridos pendientes.

## Configura tu barbería (PNL-03, ADM-13)
La lista se comparte entre `/configurar` y el inicio de una barbería sin publicar y sin citas. Si ya tiene citas, el Resumen muestra la tarjeta de pasos arriba. Cuando la actividad no aparece en el Resumen, el panel consulta el listado histórico con una fila para confirmar si ya tuvo citas. Si falla el Resumen, una barbería sin publicar muestra la configuración disponible y una publicada muestra el error con «Reintentar». Solo el primer paso requerido pendiente tiene acción roja. Los pasos completos muestran una marca verde y «Editar».

| Orden | Código | Completo cuando | Lleva a |
| --- | --- | --- | --- |
| 1 | `DATOS` | nombre, dirección y teléfono | `/barberia#datos` |
| 2 | `UBICACION` | hay latitud y longitud | `/barberia#ubicacion` |
| 3 | `SERVICIOS` | al menos un servicio activo | Servicios |
| 4 | `HORARIO` | al menos un día de horario general | `/horarios` |
| 5 | `EQUIPO` | al menos un barbero activo atiende y ofrece un servicio activo | Detalle de equipo o invitación |
| 6 | `HORARIO_BARBEROS` | el mismo barbero cumple Equipo y tiene horario propio | Horario del barbero en su detalle |
| 7 | `PORTADA` | hay portada | `/barberia#portada` |

La portada es recomendada. Ubicación y horario del barbero son requeridos para publicar; si faltan en una ya publicada, se recomiendan y se excluyen del progreso. Tras completar un paso, el aviso ofrece continuar sin cambiar de pantalla. El navegador celebra la primera publicación que observa por barbería, con un mensaje específico si está en pausa o suspendida.

## Principios de UI
1. **Controles guiados en vez de texto libre:**
   - interruptor (`Switch`) para todo sí/no: abierto, pausa, activo, anticipo y excluir servicio;
   - selector de hora con intervalos de 15 min (RN-10), que se puede escribir o elegir de una lista;
   - campo numérico con − y + y su unidad (min, días, citas, %, $), con mínimo y máximo visibles y pasos de 15 min o 1;
   - chips o segmentos para opciones cortas (15 / 30 / 60 min; Fijo / Porcentaje);
   - precio con prefijo `$` y 2 decimales.
2. **Poco texto:** un h1 por página, sin subtítulo. La ayuda va en un ícono ⓘ (`Info`) con `Tooltip` en escritorio y `Popover` en táctil, que se puede abrir con el teclado. Las etiquetas tienen como máximo 3 palabras.
3. **Guardado claro:**
   - botón "Guardar" deshabilitado sin cambios (`isDirty`);
   - barra fija inferior "Cambios sin guardar · Descartar · Guardar" mientras haya cambios;
   - `useBlocker` pide confirmar al salir con cambios;
   - aviso breve (`sonner`, 3 s, `CircleCheck`) al guardar;
   - los errores de la API van en el campo afectado y, si son generales, en un aviso con `CircleAlert`.
4. **Acciones destructivas con `AlertDialog`:** dicen el impacto ("3 citas futuras", "Se avisará al cliente") y el botón rojo repite el verbo ("Cancelar cita").
5. **Estados:**
   - la carga usa esqueletos con la forma del contenido;
   - el error usa el componente único `EstadoError` (`CloudOff` + "Reintentar" con `RotateCw`);
   - el vacío usa `EstadoVacio` con ícono, una línea y una acción primaria (por ejemplo, Servicios vacío → `Scissors` "Aún no hay servicios" + "Agregar servicio");
   - los tres estados globales de Figma (80:1309, 80:1331, 80:1344) son la referencia.
6. **Ancho según el tipo de página:**
   - Agenda, Pagos, Estadísticas y las tablas usan todo el ancho, hasta `max-w-7xl`;
   - las listas usan tablas en escritorio y tarjetas en móvil, con acciones rápidas por fila;
   - los formularios llegan hasta `max-w-5xl`, en 2 columnas desde `lg:`, con la vista previa "Así te ven los clientes" en la columna derecha;
   - las acciones principales van en la cabecera de la página y quedan fijas al desplazar.
7. **Accesibilidad:**
   - áreas de clic de 44 px como mínimo;
   - foco visible con `--color-ring`;
   - el estado no depende solo del color (siempre ícono y texto);
   - los diálogos de radix tienen trampa de foco y Escape;
   - enlace "Saltar al contenido" y contraste WCAG AA, con los tokens de `docs/identidad-visual.md`.
8. **Íconos:** solo lucide-react, con `strokeWidth` 1.75, `aria-hidden` cuando acompañan a un texto y `aria-label` cuando van solos.

## Modelo
Referencia: DERCAS §9.2. Los cambios son de la E4C.E (T9.11):
- Barberia:
  - `tipoAnticipo` (`FIJO` o `PORCENTAJE`, por defecto `FIJO`, D-61);
  - `porcentajeAnticipo` (Int nulo, 10 a 50 para nuevas configuraciones);
  - `minutosPagoAnticipo` (Int, 15, 30 o 60, por defecto 15, D-89);
  - `alcanceAnticipo` (`TODOS` o `CON_AUSENCIAS`, por defecto `TODOS`, D-65);
  - `montoAnticipo` ya existe.
- Servicio: `sinAnticipo` (Boolean, por defecto `false`, D-62).
- Cita: no cambia. RES-16 usa `clienteId` nulo, `nombreCliente` y `telefonoCliente`, que ya existen.
- Restricciones CHECK:
  - `porcentajeAnticipo` entre 1 y 100 o nulo en la base para conservar valores anteriores. La API exige 10 a 50 en nuevas escrituras (D-88);
  - `minutosPagoAnticipo` en (15, 30, 60);
  - `montoAnticipo` entre 1.00 y 999.99 o nulo;
  - con `tipoAnticipo` `FIJO` y `anticipoActivo`, `montoAnticipo` no nulo;
  - con `PORCENTAJE` y `anticipoActivo`, `porcentajeAnticipo` no nulo.

## API
Prefijo `/api/v1`. "P" = propietario con membresía ACTIVO y "B" = barbero. Sin membresía: NO_ENCONTRADO (D-18).

| Método | Ruta | Rol | Éxito | Estado |
| --- | --- | --- | --- | --- |
| GET | /barberias/:id/configuracion | P | 200 | Nueva (T9.3) |
| GET | /barberias/:id/resumen | P | 200 | Nueva (T9.3) |
| GET | /barberias/:id/citas | P (B: las suyas) | 200 | Especificada en `administracion.md`, sin código; pasa de T4.5 a T9.6 |
| GET | /barberias/:id/clientes | P, B | 200 | Nueva (T9.7) |
| POST | /barberias/:id/citas | P, B | 201 | Nueva (T9.7) |
| PATCH | /citas/:id/reasignar | P | 200 | Nueva (T9.7) |
| PATCH | /barberias/:id/reglas | P | 200 | Nueva (T9.11) |
| GET | /barberias/:id/agenda, /citas/:id, /citas/:id/ficha-estilo | P, B | 200 | Existe (T4.2) |
| PATCH | /citas/:id/estado, /citas/:id/cancelar | P, B asignado | 200 | Existe (T4.3) |
| GET, POST, DELETE | /barberias/:id/bloqueos | P, B | 200, 201, 204 | Existe (T4.4) |
| GET, PUT | /barberias/:id/horarios | P | 200 | Existe (T2.4, D-44); `PUT ?simular=true` (T9.15): el panel lo llama primero, sin guardar; si hay `citasAfectadas` abre el diálogo 18:1424 y al confirmar hace el PUT real |
| GET | /barberias/:id/disponibilidad | Pub | 200 | Existe (reservas); el panel la usa en Registrar y Reasignar |

### GET /barberias/:id/configuracion (ADM-13, PNL-03)
- Responde 200 `{ datos: { publicada, activo, progreso: { completos, total }, pasos: [{ codigo, requerido, completo, cantidad?, membresiaId? }] } }`, en el orden de la tabla de "Configura tu barbería".
- `progreso` cuenta solo los pasos requeridos.
- `cantidad` en `HORARIO_BARBEROS` cuenta los barberos activos sin horario propio. `membresiaId` orienta Equipo y Horario al barbero que puede completar el paso.
- Lee la misma regla que recalcula `publicada` (RN-ADM-B), extraída a una sola función para que nunca discrepen.

### GET /barberias/:id/resumen `?fecha?` (PNL-02, T8.65)
- `fecha` es AAAA-MM-DD local y por defecto es hoy en `zonaHoraria` (RN-38).
- Responde 200 `{ datos: { fecha, citas: { total, completadas, porAtender, canceladas, ausentes }, ingresos, ingresosEsperados, ocupacion, serieSemanal: [{ fecha, citas, ingresos, ocupacion }], comparacionSemanaAnterior: { citasActual, citasAnterior, ingresosActual, ingresosAnterior, ocupacionActual, ocupacionAnterior }, proximas: [<citaAgenda>], avisos: [<aviso>] } }`.
- `ingresos` (texto decimal): suma de los Pago APROBADO (FINAL y ANTICIPO conservados) de las citas del día (RN-37). Se usa la misma función que usará EST-01 (T6.2).
- `ingresosEsperados` (texto decimal): `ingresos` del día más la suma de `precioReserva` de las citas `PENDIENTE` (vigentes, no vencidas según RN-34) y `CONFIRMADA` del día, calculado con `Decimal`.
- `ocupacion` (entero en %): minutos de citas activas y completadas del día entre los minutos laborables de los barberos ACTIVOS (su horario menos la pausa y los bloqueos). Es 0 si no hay minutos laborables.
- `serieSemanal`: 7 puntos diarios consecutivos terminando en `fecha` (`fecha - 6 días` hasta `fecha`, orden ascendente) en `zonaHoraria` de la barbería (RN-38). En cada día: `citas` (citas no canceladas ni vencidas), `ingresos` (texto decimal según RN-37) y `ocupacion` (entero 0 a 100 con la misma regla diaria).
- `comparacionSemanaAnterior`: agregados de los 7 días de `serieSemanal` (`*Actual`) frente a los 7 días inmediatamente anteriores (`fecha - 13 días` hasta `fecha - 7 días`, `*Anterior`): citas no canceladas ni vencidas, suma de ingresos en `Decimal` (texto con 2 decimales) y ocupación ponderada del periodo (0 a 100).
- `proximas`: como mucho 5 citas activas desde ahora.
- `<aviso>` = `{ tipo, cantidad, barberoId?, nombre?, membresiaId? }`. Cada tipo abre una pantalla:
  - `CITAS_FUERA_DE_HORARIO`: citas futuras activas que ya no caen dentro del horario vigente (RN-05). Abre la Agenda filtrada.
  - `CITAS_SIN_CERRAR`: por barbero, con `pendienteDeCierre` (RN-20, AGE-11). Abre la Agenda filtrada por barbero.
  - `INVITACION_PENDIENTE`: por membresía INVITADO. Abre Equipo.
  - `BARBERO_SIN_HORARIO`: por barbero. Abre Horarios.

### GET /barberias/:id/citas (ADM-08)
- Contrato de `administracion.md` (`?desde&hasta&barberoId?&estado?&pagina&limite`, máximo 50), sin cambios.
- Suma `?q=` (nombre o teléfono del cliente, de 2 a 40 caracteres, sin distinguir tildes) para buscar desde la Agenda.
- B ve solo las suyas; un `barberoId` ajeno da NO_ENCONTRADO (D-41).
- Lo usan la lista de Agenda y Citas futuras del barbero (23:2168), con `estado=PENDIENTE,CONFIRMADA` y `desde=hoy`.

### GET /barberias/:id/clientes `?telefono` (D-66)
- `telefono` se normaliza a `+593` como en el registro. Si no es válido: DATOS_INVALIDOS.
- Responde 200 `{ datos: [{ id, nombre }] }` con 0 o 1 elemento.
- Solo devuelve un `Usuario` activo con ese teléfono si tiene al menos una cita en esta barbería. Si no la tiene, la respuesta es `[]`: nunca revela si el teléfono tiene cuenta en la app (SEG-04).
- Límite de 30 solicitudes por minuto por usuario (DEMASIADAS_SOLICITUDES).

### POST /barberias/:id/citas (RES-16, D-66, D-67)
- Cuerpo: `{ servicioId, barberoId, iniciaEn, claveIdempotencia, clienteId? , nombreCliente?, telefonoCliente?, notas? }`.
  - `claveIdempotencia` (UUID) es obligatoria: si falta o no es UUID, DATOS_INVALIDOS. `POST /citas` del cliente no cambia.
  - Va `clienteId` (que debe venir de GET clientes y cumplir la misma condición) **o** `nombreCliente` (2 a 80) más `telefonoCliente` (`+593`). Si vienen los dos o ninguno: DATOS_INVALIDOS.
  - `notas` es opcional, de hasta 200 caracteres.
  - B solo puede crear en su propia agenda: un `barberoId` ajeno da NO_ENCONTRADO.
- Usa el patrón obligatorio de `reservas-concurrencia` (transacción, `FOR UPDATE` y respaldo EXCLUDE) con las validaciones de RN-PNL-C.
- Con `clienteId` aplica también RN-08 (CRUCE_DEL_CLIENTE). Sin `clienteId` no se valida cruce del cliente.
- Idempotencia (misma semántica que D2 de `reservas.md`): primero se busca por (`barberiaId`, `claveIdempotencia`); si existe y quien llama puede verla, responde 200 con esa cita sin revalidar, aunque el cuerpo cambie. Si el insert falla con P2002 de un índice de idempotencia, se relee la cita y se responde 200 (distinto de `ex_citas_barbero_sin_cruce`, que da HORARIO_OCUPADO).
  - Índice único parcial (`barberiaId`, `claveIdempotencia`) WHERE `clienteId` IS NULL. Con `clienteId`, el índice existente (`clienteId`, `claveIdempotencia`) ya cubre el caso.
  - El panel y la app del barbero generan una clave por intento y la reutilizan en los reintentos.
- Responde 201 `{ datos: <cita> }` (CONFIRMADA). Audita `CITA_REGISTRADA_POR_PERSONAL`.
- Privacidad: `telefonoCliente` y `nombreCliente` nunca van a logs ni a `RegistroAuditoria` (solo ids); lo mismo el teléfono de `GET /clientes`.
- Avisos: ver "Avisos" más abajo.

### PATCH /citas/:id/reasignar (ADM-09, RN-PNL-B)
- Cuerpo: `{ barberoId, motivo? }` (`motivo` de hasta 200 caracteres, solo para la auditoría). Solo P. B o el cliente reciben ACCESO_DENEGADO, y una cita ajena, NO_ENCONTRADO.
- Si la cita no es PENDIENTE o CONFIRMADA, o `iniciaEn` ≤ ahora: TRANSICION_INVALIDA. Si `barberoId` es el mismo: DATOS_INVALIDOS. Si el barbero nuevo no es ACTIVO: RECURSO_INACTIVO.
- En una transacción toma `FOR UPDATE` sobre los dos PerfilBarbero en orden de id (para evitar bloqueos cruzados) y valida con el barbero nuevo: SERVICIO_NO_OFRECIDO, FUERA_DE_HORARIO, BARBERO_NO_DISPONIBLE y HORARIO_OCUPADO (respaldo `ex_citas_barbero_sin_cruce`).
- Actualiza solo `perfilBarberoId`. Precio, duración, notas, foto y Pago ANTICIPO se conservan (D-64).
- Responde 200 `{ datos: <cita> }`. Audita `CITA_REASIGNADA` con el barbero anterior y el nuevo.
- `GET /barberias/:id/barberos` (BUS-07, existente: barberos ACTIVOS con sus servicios) alimenta la lista. El panel marca como deshabilitados a los que no ofrecen el servicio o no están libres a esa hora, según `GET /barberias/:id/disponibilidad` con `servicioId`, `barberoId` y la fecha.

### PATCH /barberias/:id/reglas (ADM-10, ADM-15, D-61 a D-65)
- Cuerpo, con al menos un campo:

  | Campo | Valores |
  | --- | --- |
  | `minutosMinCancelacion` | 0 a 2880, múltiplo de 15 |
  | `minutosMinAnticipacion` | 0 a 1440, múltiplo de 15 |
  | `diasMaxAnticipacion` | 1 a 90 |
  | `maxCitasActivas` | 1 a 10 (D-09) |
  | `anticipoActivo` | booleano |
  | `tipoAnticipo` | `FIJO` o `PORCENTAJE` |
  | `montoAnticipo` | 1.00 a 999.99, con 2 decimales |
  | `porcentajeAnticipo` | 10 a 50 |
  | `minutosPagoAnticipo` | 15, 30 o 60 |
  | `alcanceAnticipo` | `TODOS` o `CON_AUSENCIAS` |
  | `serviciosSinAnticipo` | arreglo de `servicioId` de la barbería, que reemplaza el conjunto |

- Validación cruzada: si queda `anticipoActivo` con `FIJO` sin monto, o con `PORCENTAJE` sin porcentaje, da DATOS_INVALIDOS.
- Pasar `anticipoActivo` a `true` mientras `PasarelaPagos` no esté configurada da ANTICIPO_NO_DISPONIBLE 409 (RN-PNL-A). La pasarela de prueba debe tener una cuenta conectada para esa barbería (D-87).
- Los demás campos del anticipo se pueden guardar aunque el interruptor esté apagado, para dejarlo listo.
- Responde 200 `{ datos: <reglas> }`. `<reglas>` es el conjunto completo de campos de la tabla (con `serviciosSinAnticipo`), más `anticipoDisponible` (booleano).
- `GET /barberias/:id` expone las reglas según quién llama:
  - cualquier usuario: solo `minutosMinCancelacion`, `minutosMinAnticipacion`, `diasMaxAnticipacion` y `maxCitasActivas`;
  - miembros ACTIVO de la barbería: el `<reglas>` completo, con la configuración del anticipo y `anticipoDisponible`.
- Audita `REGLAS_ACTUALIZADAS` con `antes` y `despues`.
- Los cambios no modifican ni cancelan las citas existentes. El plazo de cancelación se evalúa con el valor vigente al cancelar (RN-13), y bajar `maxCitasActivas` no quita citas a nadie (solo limita reservas nuevas).
- Pasado el límite (inicio − ahora < `minutosMinCancelacion`), el cliente no puede cancelar desde la app: CANCELACION_TARDIA (RN-13). La mención de la devolución del anticipo llega con la E5.B (RN-35).

### `calcularMontoAnticipo` (D-61, RN-PAG-A)
- Función compartida en `src/compartido/contrato.ts` (copias en app y panel). La usa la vista previa "Así lo verá el cliente" y el cobro de la E5.B (T6.5).
- Entrada: el precio como texto decimal y la configuración (`tipoAnticipo`, `montoAnticipo`, `porcentajeAnticipo`). Salida: texto con 2 decimales.
- Calcula en centavos enteros, sin punto flotante, y redondea la mitad hacia arriba. `FIJO` usa `montoAnticipo` con tope de la mitad del precio en centavos enteros; `PORCENTAJE` usa precio × porcentaje / 100.
- El resultado es como mínimo "1.00" y nunca mayor que el precio.
- `PATCH /barberias/:id/servicios/:servicioId` acepta también `sinAnticipo`.

### Avisos de las acciones del panel
Solo se reutilizan los tipos existentes, `CITA_CREADA` y `CITA_CANCELADA` (siempre se envían y se guardan, RN-NOT-D, D-55), con `datos = { tipo, citaId }`. Nunca se avisa a quien actúa (RN-NOT-B) y nunca a un cliente sin cuenta.

| Acción | Cliente con cuenta | Barbero anterior o asignado | Barbero nuevo |
| --- | --- | --- | --- |
| Cancelar (P) | `CITA_CANCELADA` "Cita cancelada: <servicio>, <fecha>" | `CITA_CANCELADA` | — |
| Reasignar (P) | `CITA_CREADA` "Tu cita ahora es con <barbero>: <servicio>, <fecha>" | `CITA_CANCELADA` "Cita reasignada a <barbero>: …" | `CITA_CREADA` "Nueva cita: …" |
| Registrar cita (P o B) | `CITA_CREADA` si va vinculada a su cuenta (D-66) | `CITA_CREADA` al barbero asignado si no es quien la crea | — |

- Se envían tras el commit, sin esperar el resultado, igual que hoy (`notificaciones.md`).
- Los recordatorios (`recordarCitas`) y `solicitar-resenas` ignoran las citas con `clienteId` nulo (D-67). La reasignación conserva `recordatorio24hEnviadoEn` y `recordatorio1hEnviadoEn`.

## Errores
Se reutilizan DATOS_INVALIDOS, NO_ENCONTRADO, ACCESO_DENEGADO, TRANSICION_INVALIDA, HORARIO_PASADO, HORARIO_OCUPADO, FUERA_DE_HORARIO, BARBERO_NO_DISPONIBLE, SERVICIO_NO_OFRECIDO, RECURSO_INACTIVO, CRUCE_DEL_CLIENTE y DEMASIADAS_SOLICITUDES. Hay uno nuevo: **ANTICIPO_NO_DISPONIBLE** (409, D-65). Ver `docs/errores.md`.

## Pantallas
Las tomé de `docs/pantallas.md`. Los nodos son del diseño móvil y sirven de referencia de contenido. El escritorio sigue los Principios de UI (Hueco 6).

| Pantalla | Nodo | Ruta nueva | Endpoints existentes | Endpoints nuevos | Func. |
| --- | --- | --- | --- | --- | --- |
| Marco: menú, conmutador y migas | — | todas | `GET /usuarios/yo` | — | E4C.B |
| Resumen | 17:990 | `/resumen` | `GET /barberias/:id/agenda` | `GET /barberias/:id/resumen`, `GET /barberias/:id/configuracion` | E4C.B |
| Configura tu barbería | — | `/configurar` | — | `GET /barberias/:id/configuracion` | E4C.B |
| Gestión no publicada (se reemplaza por los pasos) | 23:2147 | `/configurar` | — | `GET /barberias/:id/configuracion` | E4C.B |
| Barbería (datos, portada y ubicación) | 17:1333 | `/barberia` | `PATCH /barberias/:id`, `PUT`/`DELETE` portada | — | E4C.B |
| Servicios, Agregar y Editar | 17:1367, 23:2107, 18:1233 | `/servicios`, `/servicios/nuevo`, `/servicios/:servicioId` | `GET`/`POST`/`PATCH` servicios | — (`sinAnticipo` en E4C.E) | E4C.B |
| Equipo, Detalle e Invitar | 18:1273, 18:1315, 18:1347 | `/equipo`, `/equipo/:membresiaId`, `/equipo/invitar` | personal, invitaciones y foto | — | E4C.B |
| Reseñas | — | `/resenas` | `GET` reseñas y reportar | — | E4C.B |
| Perfil y Editar perfil | 19:1482, 75:831 | `/perfil` | `GET`/`PATCH /usuarios/yo` | — | E4C.B |
| Agenda (día con columnas por barbero, semana y lista) | 17:1068 | `/agenda` | `GET /barberias/:id/agenda` | `GET /barberias/:id/citas` | E4C.C |
| Detalle de cita (panel lateral sobre la Agenda) | 17:1190 | `/agenda/citas/:id` | `GET /citas/:id`, ficha-estilo, `PATCH /citas/:id/estado` | — | E4C.C |
| Cancelar cita (`AlertDialog` con motivo) | 25:2060 | `/agenda/citas/:id` | `PATCH /citas/:id/cancelar` | — | E4C.C |
| Reasignar cita | 23:1951 | `/agenda/citas/:id/reasignar` | `GET /barberias/:id/barberos`, disponibilidad | `PATCH /citas/:id/reasignar` | E4C.C |
| Registrar cita | 23:1981 | `/agenda/citas/nueva` | `GET /barberias/:id/disponibilidad` | `POST /barberias/:id/citas`, `GET /barberias/:id/clientes` | E4C.C |
| Citas futuras del barbero | 23:2168 | `/equipo/:membresiaId/citas` | — | `GET /barberias/:id/citas`, `PATCH /citas/:id/reasignar` | E4C.C |
| Horarios (grilla semanal: pestaña Barbería y una por barbero) | 18:1365, 23:2025 | `/horarios` | `GET`/`PUT /barberias/:id/horarios` | — | E4C.D |
| Horario con citas afectadas | 18:1424 | `/horarios` (diálogo) | `PUT /barberias/:id/horarios` | — | E4C.D |
| Feriados y cierres, Agregar cierre | 23:2063, 23:2085 | `/horarios/cierres`, `/horarios/cierres/nuevo` | `GET`/`POST`/`DELETE /barberias/:id/bloqueos` | — | E4C.D |
| Bloqueo o día libre de un barbero (Hueco 7) | — | `/horarios/cierres/nuevo?barbero=<id>` | `POST /barberias/:id/bloqueos` con `barberoId` | — | E4C.D |
| Reglas y anticipo | 18:1450, 19:1459 | `/reglas` | `GET /barberias/:id` | `PATCH /barberias/:id/reglas` | E4C.E |
| Pagos y Corregir pago | 19:1366, 19:1426 | `/pagos`, `/pagos/:id` | — | `GET /barberias/:id/pagos` (T4.5), `PATCH /pagos/:id` (D-47) | E5.C |
| Estadísticas | 19:1581 | `/estadisticas` | — | estadísticas (T6.2, T6.3) | E5.C |
| Ficha del cliente | — | `/clientes/:clave` | — | `GET /barberias/:id/clientes/:clave` (D-82) | E4D.G |
| Enlace público del QR | — | `/b/:barberiaId` | — (pública sin API, DERCAS) | — | E4D.G |
| Tablero para TV | — | `/tablero` | `GET /barberias/:id/agenda` | — | E4D.G |
| Notificaciones (O3, D-84) | — | `/notificaciones` | — | `GET` y `PATCH /barberias/:id/notificaciones` | E4D.I |

### Detalles por pantalla
- **Resumen (17:990):**
  - fila de 4 tarjetas: Citas hoy, Ingresos hoy, Ocupación y Por atender;
  - "Avisos" como lista de filas con ícono y `ChevronRight`;
  - "Próximas" con 5 citas.
  En escritorio se ve en 2 columnas.
- **Agenda (17:1068):**
  - selector Día / Semana / Lista y flechas de fecha con "Hoy";
  - filtros por barbero (chips con foto) y por estado (segmentado);
  - en Día, una columna por barbero con línea de tiempo cada 15 min, bloqueos en gris y una franja "ahora";
  - clic en un hueco → Registrar cita con barbero y hora precargados;
  - clic en una cita → Detalle en panel lateral (`Sheet`) sin salir de la Agenda;
  - botón "Registrar cita" (`Plus`) en la cabecera.
- **Detalle de cita:**
  - estado con insignia, cliente (nombre y teléfono con `Phone`), servicio, barbero, notas, ficha de estilo (D-38) y foto si la hay;
  - acciones según el estado: Completar (con el pago de `pagos.md`), Ausente, Reasignar y Cancelar.
- **Zona horaria:** la agenda, el detalle y el formulario de Registrar cita usan la `zonaHoraria` de la barbería, no la del navegador ni la del teléfono.
- **Registrar cita (23:1981):** pasos en una sola página: servicio → barbero → fecha y hora (horarios de la disponibilidad como chips) → cliente (teléfono primero; si GET clientes coincide, aparece el chip "Usar <nombre>"; si no, el campo nombre) → notas.
- **Reasignar (23:1951):** lista de barberos que ofrecen el servicio; los no disponibles a esa hora aparecen deshabilitados con su motivo en ⓘ.
- **Horarios:**
  - una grilla de 7 filas con `Switch` "Abierto", apertura y cierre con selector de hora, `Switch` "Pausa" con su rango, y la acción "Copiar a todos";
  - un solo "Guardar" con la barra de cambios;
  - al guardar, el panel llama primero `PUT ?simular=true`; si hay `citasAfectadas` abre el diálogo con la lista y enlaces a Reasignar o Cancelar (18:1424), y al confirmar hace el PUT real; sin citas afectadas guarda directo;
  - pestañas: Barbería y un barbero por pestaña (D-44); en las de barbero se muestra el horario de la barbería como fondo.
- **Feriados y cierres (23:2063):** lista por fecha con íconos `CalendarOff` (toda la barbería) o `UserX` (un barbero), y quitar con `AlertDialog`.
- **Agregar cierre (23:2085):** "Todo el día" (`Switch`), rango de fechas y horas y el motivo. Un HORARIO_OCUPADO muestra las citas (enriquecidas con `GET /citas/:id`) y ofrece "Cancelar estas N citas": se cancelan una por una con `PATCH /citas/:id/cancelar` (pide motivo y confirmación), se informan los fallos parciales y, si se cancelaron todas, se reintenta el cierre (T9.15).
- **Reglas y anticipo:**
  - bloque Reservas con 4 campos − / +: Cancelar hasta (`minutosMinCancelacion`, mostrado en h y min; el ⓘ dice "El cliente puede cancelar desde la app hasta <plazo> antes de la cita"), Anticipación mínima, Reservar hasta (días) y Citas activas por cliente, cada uno con ⓘ;
  - bloque Anticipo con:
    - el `Switch` "Pedir anticipo", bloqueado con `Lock` y la insignia "Con pagos en línea" mientras `anticipoDisponible` sea falso (RN-PNL-A);
    - el segmentado Fijo / Porcentaje con su campo;
    - los chips "Plazo para pagar" 15 / 30 / 60;
    - el segmentado "A quién" (Todos / Solo quien faltó);
    - la lista de servicios con `Switch` (todos encendidos; apagar excluye, D-62);
    - la tarjeta "Así lo verá el cliente" con el monto de ejemplo del servicio más caro y más barato;
  - al pie, "Modo de prueba: no se hace ningún cobro real" (D-24).
- **Conoce a tu cliente (E4D.G, D-82):**
  - **Agenda y Detalle de cita:** cada cita muestra opcionalmente un chip pequeño con `marcaCliente` (`Primera visita`, `Frecuente`, `Volvió`, `Ausencias` en tono advertencia — nunca el rojo del botón principal) y el detalle ofrece acceso a la ficha del cliente cuando `cliente.clave` está presente.
  - **Ficha del cliente (`/clientes/:clave`):** abierta desde Detalle de cita o `/clientes-inactivos`; muestra nombre, teléfono, marca, visitas completadas, cancelaciones, ausencias, gasto total y promedio (solo pagos `APROBADO`), última visita, intervalo habitual (D-69), próxima cita y último servicio. Sin correo ni exportar CSV.
  - **Barbería (`/barberia`) — tarjeta "Comparte tu barbería":** código QR (`qrcode`), botón "Copiar enlace" (`/b/:barberiaId`) y "Descargar QR (PNG)" listo para imprimir.
  - **Página pública del QR (`/b/:barberiaId`):** sin sesión y sin datos de la barbería (DERCAS); muestra marca Barlis, "Abrir en la app" (`barlis://barberias/:barberiaId`) y botón a Google Play (`VITE_URL_GOOGLE_PLAY`).
  - **Tablero para TV (`/tablero`):** solo propietario con barbería activa, fuera de `MarcoPanel`, pantalla completa, siempre tema oscuro, sin enlaces al resto del panel (solo "Salir del modo TV" → `/agenda`). Reutiliza `GET /barberias/:id/agenda?fecha=<hoy>`, muestra solo citas activas de hoy (`CONFIRMADA` y `PENDIENTE` vigentes) por barbero con hora, nombre corto formato D-57 (`"Mateo V."`), servicio y estado (`En curso` / `Siguiente` / `Más tarde`), sin teléfonos, notas ni `marcaCliente`. Refresca cada 30 s, tolera cortes de red sin borrar los datos visibles y pide Wake Lock.

## Cambios en la app (`frontend/`)
- **E4C.C (T9.9), barbero:**
  - Registrar cita desde su agenda (Hueco 4: reutiliza 23:1981 en `(barbero)/agenda/citas/nueva` con `POST /barberias/:id/citas` y su propio `barberoId`);
  - la agenda y el detalle muestran `nombreCliente` y `telefonoCliente` en las citas sin cuenta;
  - el aviso `CITA_CANCELADA` de una reasignación abre el detalle en modo solo lectura (la cita ya no es suya: NO_ENCONTRADO → pantalla "Esta cita ya no está en tu agenda").
- **E4C.E (T9.13), cliente:** mensajes con los valores de la barbería en lugar de textos genéricos:
  - `LIMITE_DE_CITAS`: "Ya tienes 3 citas activas en <barbería>". Para mostrarlo, `GET /barberias/:id` expone las reglas públicas `maxCitasActivas`, `minutosMinCancelacion`, `minutosMinAnticipacion` y `diasMaxAnticipacion`.
  - `ANTICIPACION_INSUFICIENTE`: "Reserva con al menos 30 min".
  - `FECHA_DEMASIADO_LEJANA`: el calendario ya no ofrece días más allá de `diasMaxAnticipacion`.
  - En Confirmar reserva, la línea "Puedes cancelar hasta las <hora>" (hora de inicio − `minutosMinCancelacion`, RN-13). Pasado el límite la app no deja cancelar (CANCELACION_TARDIA). No menciona la devolución del anticipo: llega con la E5.B (RN-35).
  - Los textos del anticipo (plazo variable D-63 y devolución D-64) quedan para la E5.B, junto con la pantalla de pago (70:488).

## Criterios de aceptación
**Configuración y Resumen**
- PNL-03, ADM-13: Dada una barbería con 1 servicio activo y horario pero sin barberos, `GET /configuracion` responde `publicada` false, `progreso { completos: 3, total: 6 }` y `EQUIPO` con `completo` false. Se publica cuando el barbero acepta, tiene asignado el servicio y horario propio, y el local tiene pin.
- PNL-02, RN-37: Dado un día con 2 citas COMPLETADAS con Pago FINAL de "10.00" y "15.00" y 1 CONFIRMADA de "20.00", `GET /resumen?fecha=` da `ingresos` "25.00" y `citas.completadas` 2. La CONFIRMADA no suma.
- PNL-02: Dado un barbero ACTIVO con horario 09:00–13:00 (240 min) y citas por 60 min ese día, `ocupacion` es 25.

**Registrar cita**
- RES-16, D-66: Dado un teléfono de un usuario con una cita previa en esta barbería, `GET /clientes?telefono=` devuelve `[{ id, nombre }]`. Con el teléfono de un usuario sin citas aquí devuelve `[]`, aunque tenga cuenta. Con el teléfono de un usuario de otra barbería, también `[]`.
- RES-16, D-67, RN-PNL-C: Dado P y un horario libre dentro del horario de Luis, `POST /barberias/:id/citas` con `nombreCliente` y `telefonoCliente` responde 201 CONFIRMADA con `clienteId` nulo, aun con `anticipoActivo`, a 10 minutos del inicio (sin aplicar `minutosMinAnticipacion`). Luis recibe `CITA_CREADA` y no se envía ningún otro aviso. En el pasado da HORARIO_PASADO, y en un bloqueo, BARBERO_NO_DISPONIBLE.
- RES-16: Dados 2 POST simultáneos al mismo horario y barbero, uno da 201 y el otro HORARIO_OCUPADO (PO-05 con el personal).
- RES-16: Dado B que hace POST con el `barberoId` de un compañero, responde NO_ENCONTRADO (D-41).
- RES-16, idempotencia: Dado un POST repetido con la misma `claveIdempotencia`, responde 200 con la misma cita y no crea otra, aunque cambie el cuerpo. Sin la clave o con una que no es UUID: DATOS_INVALIDOS.
- RES-16, idempotencia concurrente: Dados 2 POST en paralelo con la misma clave, con `clienteId` y sin `clienteId`, se crea una sola cita: uno responde 201 y el otro 200 con la misma cita.
- RES-16, SEG-04, privacidad: Dado un POST con `nombreCliente` "Ana Pérez" y `telefonoCliente` "+593991234567", ni los logs ni el `RegistroAuditoria` de `CITA_REGISTRADA_POR_PERSONAL` contienen ese nombre ni ese teléfono (solo ids); tampoco el teléfono consultado en `GET /clientes`.
- Panel, zona horaria: Dada una cita a las 23:50 locales de la barbería (`zonaHoraria` "America/Guayaquil") y un navegador en otra zona (por ejemplo "Asia/Tokyo"), la agenda y el detalle la muestran en el día y la hora correctos de la barbería, y el formulario de Registrar cita interpreta fecha y hora en esa zona.

**Reasignar**
- ADM-09, RN-PNL-B: Dada una CONFIRMADA de Luis con foto y anticipo APROBADO, cuando P la reasigna a Diego (libre y con el servicio), responde 200 con `barbero.id` = Diego y conserva precio, foto y anticipo. Luis recibe `CITA_CANCELADA`, Diego y el cliente reciben `CITA_CREADA`, y queda un RegistroAuditoria `CITA_REASIGNADA`.
- ADM-09: Con Diego ocupado responde HORARIO_OCUPADO, y si no ofrece el servicio, SERVICIO_NO_OFRECIDO. En los dos casos la cita sigue con Luis. Una cita ya iniciada da TRANSICION_INVALIDA. Si la pide B, ACCESO_DENEGADO.
- ADM-09, concurrencia: Dadas dos reasignaciones simultáneas de citas distintas al mismo horario de Diego, solo una tiene éxito.

**Reglas y anticipo**
- ADM-10: `PATCH /reglas { minutosMinCancelacion: 180 }` responde 200 y audita. Con 170 (no es múltiplo de 15) da DATOS_INVALIDOS, y `maxCitasActivas: 11` también.
- RN-PNL-A, D-65: Sin pasarela configurada, `PATCH /reglas { anticipoActivo: true, tipoAnticipo: "FIJO", montoAnticipo: "2.00" }` da ANTICIPO_NO_DISPONIBLE y nada cambia. `{ tipoAnticipo: "PORCENTAJE", porcentajeAnticipo: 20, minutosPagoAnticipo: 30 }` responde 200 con `anticipoActivo` false.
- ADM-10, D-61: `PATCH /reglas { montoAnticipo: "0.50" }` y `{ montoAnticipo: "1000.00" }` dan DATOS_INVALIDOS; "1.00" y "999.99" son válidos.
- ADM-15, D-61, RN-PAG-A: `calcularMontoAnticipo` devuelve:
  - 15% de "8.30" → "1.25" (124,5 centavos redondea a 125);
  - 33% de "10.00" → "3.30";
  - 100% de "5.00" → "5.00";
  - 1% de "5.00" → "1.00" por el mínimo;
  - fijo "12.00" sobre "10.00" → "10.00" (nunca mayor que el precio).
- ADM-10, RN-13: Dada una barbería con las 4 reglas públicas y el anticipo configurado, `GET /barberias/:id` de un cliente trae solo `minutosMinCancelacion`, `minutosMinAnticipacion`, `diasMaxAnticipacion` y `maxCitasActivas`, sin `anticipoActivo`, `tipoAnticipo`, `montoAnticipo`, `porcentajeAnticipo`, `minutosPagoAnticipo`, `alcanceAnticipo`, `serviciosSinAnticipo` ni `anticipoDisponible`. El mismo GET de un miembro ACTIVO los trae todos.
- ADM-10, RN-13, RN-09: Dado un cliente con 3 citas activas, cuando P cambia `minutosMinCancelacion` o baja `maxCitasActivas` a 1, las 3 citas siguen con el mismo estado y no se cancela ninguna; solo cambian las reservas nuevas.
- D-62: `PATCH /reglas { serviciosSinAnticipo: [<barba>] }` deja `sinAnticipo` true solo en ese servicio. Un id de otra barbería da NO_ENCONTRADO.

**Panel**
- Panel, PNL-01: Dada la URL vieja `/gestion/servicios`, el panel redirige a `/servicios`. Una ruta inexistente muestra la página 404 con "Ir al Resumen".
- Panel, guardado: Dado el formulario de Barbería sin cambios, "Guardar" está deshabilitado. Al editar el nombre aparece la barra "Cambios sin guardar", y al salir con cambios se pide confirmar.

## Pruebas
- API:
  - cada endpoint nuevo, también con otra barbería (NO_ENCONTRADO) y con el rol equivocado;
  - concurrencia en POST citas y reasignar (skill `reservas-concurrencia`);
  - la misma función de publicación para `configuracion` y `publicada`;
  - avisos con `EnvioNotificaciones` simulado.
- Panel: Vitest y Testing Library por pantalla (estados de carga, vacío y error; `isDirty`; `AlertDialog`; redirecciones). Las pruebas de navegador quedan para la T7.7.
- App: jest-expo para Registrar cita del barbero y los mensajes de reglas.

## Fuera de alcance
- Cobro del anticipo, webhook, vencimiento, devolución y desbloquear el interruptor: E5.B (T6.5), con D-61 a D-65 ya decididas.
- Pagos y Corregir pago del panel, estadísticas y resumen con IA: E5.C.
- Riesgo de ausencia por reglas (IA-11): T6.7 aplica D-93 a `alcanceAnticipo` sin cambiar el campo. El panel muestra la pausa por devoluciones (D-92) con enlace a los casos abiertos.
- Ver la agenda de los compañeros desde la app (ADM-12), reprogramar (RES-11) y responder reseñas.
- Diseño de escritorio en Figma: se construye con los tokens y estos principios. Si el usuario lo pide, `disenador-ui` lo lleva a Figma aparte.

## Decisiones menores (se anotan en el PR)
1. Ruta propia `PATCH /barberias/:id/reglas`, en vez de ampliar `PATCH /barberias/:id`: separa la validación cruzada y la auditoría, y `pantallas.md` se actualiza.
2. Rangos de las reglas: cancelación de 0 a 48 h y anticipación mínima de 0 a 24 h, en pasos de 15 min (RN-10); máximo de 1 a 90 días.
3. `GET /barberias/:id/citas` sale de T4.5 y pasa a T9.6. T4.5 queda solo con los pagos.
4. Pagos y Estadísticas no aparecen en el menú hasta la E5.C.
5. Ocupación del Resumen: minutos ocupados entre minutos laborables de los barberos ACTIVOS. La E5.C (EST-04) la reutiliza.
6. Índice único parcial (`barberiaId`, `claveIdempotencia`) WHERE `clienteId` IS NULL para la idempotencia de las citas sin cuenta; con `clienteId` basta el índice (`clienteId`, `claveIdempotencia`).
7. Las pruebas de navegador (`qa-e2e`) quedan para la T7.7; el panel se cubre con Testing Library.
8. D-61 solo dice "mínimo $1.00 y nunca mayor que `precioReserva`" al hablar del cálculo. Se aplica a los dos tipos: el monto fijo también se limita a [1.00, precio] (fijo "12.00" sobre "10.00" → "10.00"). Por eso `montoAnticipo` va de 1.00 a 999.99. Si el usuario prefiere otra lectura, se aclara D-61 con `/decidir`.

## E4D.H (D-83): O4 Visible para clientes y O6 Cambiar servicio
- **O4 en `/barberia`:** tarjeta «Visible para clientes» con interruptor `Switch`, estado claro (visible o pausada con fecha de regreso si existe) y botón para cambiar/quitar fecha de regreso. Al apagar el interruptor se abre un `AlertDialog` con campo opcional de fecha de regreso (`SelectorFecha`, enviada como medianoche local en ISO UTC `fechaRegresoEn`, igual que `/horarios/cierres`), consulta `GET /barberias/:id/citas` (`estado=PENDIENTE,CONFIRMADA`, `limite=1`) desde hoy hasta la fecha de regreso (o los próximos 30 días si no se elige fecha) para mostrar cuántas citas activas hay en ese periodo, y aclara explícitamente que **no se cancelan** y que las reservas nuevas quedan pausadas.
- **O4 en `/resumen`:** si la barbería está pausada y `fechaRegresoEn` ya pasó (`aviso.tipo === "BARBERIA_PAUSADA"` de `GET /barberias/:id/resumen`), muestra una tarjeta/aviso claro **«Tu barbería sigue pausada»** con botón directo para reactivar (`PATCH /barberias/:id/visibilidad { visibleParaClientes: true }`); si está pausada con fecha futura o sin fecha, muestra un aviso informativo compacto con enlace a `/barberia`.
- **O6 en Detalle de cita (`/agenda/citas/:id`):** cuando la cita está `CONFIRMADA` y aún no llegó su `terminaEn` (D-105; después la acción se oculta y un `TRANSICION_INVALIDA` se traduce a «La cita ya terminó. Registra el servicio realizado al completarla.»; el panel no ofrece servicio realizado), ofrece la acción **«Cambiar servicio»** (ruta `/agenda/citas/:id/cambiar-servicio` en `CitaPanel`, igual que Reasignar), listando los servicios activos que ofrece el barbero asignado (con precio y duración), bloqueando el servicio actual y mostrando errores claros ante `HORARIO_OCUPADO`, `FUERA_DE_HORARIO`, `BARBERO_NO_DISPONIBLE`, `CRUCE_DEL_CLIENTE` o `ANTICIPO_SUPERA_PRECIO`.

## E4D.I (D-84): Notificaciones del panel (O3)
- **Acciones del encabezado de Resumen:** la campana abre `/notificaciones` y muestra una insignia con las no leídas (`99+` si supera 99). A su lado, Apariencia permite elegir Claro, Oscuro o Sistema. La preferencia se guarda en el navegador y se aplica al panel.
- **Página `/notificaciones`:** muestra únicamente los avisos de la barbería activa (AUT-09); al cambiar de barbería desde el conmutador, la campana y la lista se actualizan a la nueva barbería. Agrupa en **Hoy**, **Esta semana** y **Anteriores** en la `zonaHoraria` de la barbería, ofrece «Marcar todas como leídas», marcar individualmente y paginación con «Cargar más». Al tocar un aviso, lo marca leído y abre su pantalla relacionada (O3): `/horarios/cierres` (`BLOQUEO_POR_APROBAR`, `BLOQUEO_CREADO`), `/agenda/citas/:citaId` (`CITA_CANCELADA`, `CITA_SERVICIO_CAMBIADO`), `/resenas` (`NUEVA_RESENA`, `RESENA_REPORTADA`), `/agenda?vista=lista&fecha=<ayer>&estado=CONFIRMADA` (`CITAS_SIN_CERRAR`) y `/barberia` (`BARBERIA_PAUSADA`).
- **Actualización periódica:** consulta cada **60 s** solo cuando la pestaña está visible (`document.visibilityState === 'visible'`, `refetchIntervalInBackground: false`) y refresca al volver a la pestaña (`visibilitychange` / foco), sin WebSockets ni dependencias nuevas.

## Referencias
DERCAS §3.5 (ADM), §3.8 (PAG), §4.3 y §4.6, §9.2 y §10.2. `docs/especificaciones/administracion.md`, `agenda.md`, `pagos.md`, `notificaciones.md`, `reservas.md`. D-07, D-09, D-24, D-31, D-38, D-41, D-44, D-47, D-55, D-58, D-60 a D-67 y D-80 a D-84.
