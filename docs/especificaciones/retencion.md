# Especificación: retención ("Ya te toca cortarte" y clientes que no vuelven)

## Propósito

Recordar al cliente cuando se cumple su frecuencia habitual de corte (con consentimiento previo LOPDP) y mostrar al propietario qué clientes dejaron de volver para contactarlos por WhatsApp.

## Funcionalidades

| Código | Qué debe hacer | Prioridad |
| --- | --- | --- |
| NOT-07 | Preferencia `volver` con consentimiento explícito y seguimiento en servidor (máx. 2 ocasiones sin respuesta) | Debe |
| NOT-07 | Trabajo periódico `recordar-volver` y push `TOCA_VOLVER` que abre "Reservar de nuevo" | Debe |
| ADM-11 | Listado paginado de clientes que no vuelven (`GET /barberias/:id/clientes/inactivos`) con cuenta y sin cuenta | Debe |
| PNL-02 | Aviso con contador en Resumen, página propia en el panel y mensaje editable de WhatsApp (`wa.me`) | Debe |

## Reglas aplicables

- **RN-NOT-D**: toda categoría opcional respeta `PreferenciaNotificacion`; para `TOCA_VOLVER` exige consentimiento explícito `volver === true` (`null` y `false` bloquean push y bandeja).
- **RN-NOT-C**: todo aviso emitido se guarda en `Notificacion` antes de enviar por Expo Push.
- **SEG-04**: aislamiento estricto por `barberiaId`; ningún teléfono aparece en logs ni auditoría.
- Ver `docs/reglas.md` y decisiones `D-68`, `D-69` y `D-70` en `docs/decisiones.md`.

## Modelo

Referencia: DERCAS §9.2 y decisiones `D-68` a `D-70`.

- `PreferenciaNotificacion` (ampliación):
  - `volver`: `Boolean?` (`null` = no respondido, `true` = aceptado, `false` = rechazado).
  - `volverPreguntadoVeces`: `Int` (`0` por defecto; máximo `2`).
  - `volverPreguntadoCitaId`: `Uuid?` (última cita completada registrada al cerrar la hoja sin responder).
- `RecordatorioVolver` (`recordatorios_volver`):
  - `id` (`Uuid`), `usuarioId` (`Uuid`), `barberiaId` (`Uuid`), `ultimaCitaId` (`Uuid`), `enviadoEn` (`Timestamptz(3)`), `creadoEn`, `actualizadoEn`.
  - Índice único `(usuarioId, barberiaId)` para reclamo atómico por ciclo.

## Reglas de cálculo

1. **Intervalo habitual por cliente y barbería**:
   - Se toman hasta las 5 citas `COMPLETADA` más recientes del cliente en esa barbería (ordenadas por `iniciaEn` descendente).
   - Con 1 sola cita completada: **28 días**.
   - Con 2 a 5 citas completadas: promedio redondeado de días entre visitas consecutivas, acotado entre **7 y 90 días**.
2. **Días sin venir**:
   - Diferencia en días calendario locales en la `zonaHoraria` de la barbería entre la fecha actual y `iniciaEn` de la última cita `COMPLETADA`.
3. **Elegibilidad para aviso `TOCA_VOLVER`**:
   - Barbería activa y publicada cuya hora local cumpla `9 <= hora < 20` (09:00 a 19:59; no incluye las 20:00).
   - Cliente con cuenta activa (`activo = true`) y `PreferenciaNotificacion.volver = true`.
   - `diasSinVenir >= intervaloDias`.
   - Sin cita futura activa (`PENDIENTE` no vencida o `CONFIRMADA` con `iniciaEn >= ahora`) en esa barbería.
   - Sin aviso previo para ese mismo ciclo (`ultimaCitaId`), garantizado con reclamo atómico en `recordatorios_volver`.
4. **Cliente que no vuelve (panel)**:
   - `diasSinVenir >= max(30, round(1.5 * intervaloDias))`.
   - Sin cita futura activa (no vencida) en esa barbería.
   - Incluye clientes con cuenta activa (agrupados por `clienteId`) y clientes sin cuenta con `telefonoCliente` (agrupados por `telefonoCliente`; fusionados con la cuenta si coincide el teléfono dentro de esa barbería).
   - **Barbero habitual**: el barbero con más citas entre las últimas 5 completadas (en empate, el del último corte).

## API

| Método | Ruta | Rol | Éxito |
| --- | --- | --- | --- |
| GET | `/api/v1/usuarios/yo/preferencias-notificaciones` | Autenticado | 200 |
| PATCH | `/api/v1/usuarios/yo/preferencias-notificaciones` | Autenticado | 200 |
| GET | `/api/v1/barberias/:id/clientes/inactivos` | Propietario | 200 |
| GET | `/api/v1/barberias/:id/resumen` | Propietario | 200 |

Detalles clave:
- `PATCH /usuarios/yo/preferencias-notificaciones` acepta `volver?: boolean` y `omitirVolverCitaId?: uuid` (idempotente por cita: 1.ª omisión deja `volver = null`, `volverPreguntadoVeces = 1`; 2.ª omisión con otra cita completada guarda `volver = false`, `volverPreguntadoVeces = 2`).
- `GET /barberias/:id/clientes/inactivos?pagina=1&limite=20&orden=recientes|mas_dias`:
  - `orden=recientes` (defecto): ordena por menor `diasSinVenir - umbralInactivoDias` (recién vencidos primero).
  - `orden=mas_dias`: ordena por mayor `diasSinVenir`.
- `GET /barberias/:id/resumen`: incluye el aviso `{ tipo: 'CLIENTES_INACTIVOS', cantidad }` cuando `cantidad > 0`.

## Errores

`NO_AUTENTICADO` (401), `ACCESO_DENEGADO` (403), `NO_ENCONTRADO` (404), `DATOS_INVALIDOS` (422). Ver `docs/errores.md`.

## Pantallas

| Pantalla | Nodo de Figma | Ruta |
| --- | --- | --- |
| Hoja de consentimiento "Ya te toca" | — (usa `HojaInferior`) | `(cliente)/(pestanas)` |
| Preferencias de notificaciones | — | `(cliente)/perfil/notificaciones` |
| Resumen del panel (aviso con contador) | — | `/resumen` |
| Clientes que no vuelven (panel) | — | `/clientes-inactivos` |

## Criterios de aceptación

- **HU-RET-01**: Dado un cliente que completa su primera cita con `volver = null`, cuando abre la app, entonces ve la hoja "¿Te avisamos cuando te toque volver?" con "Sí, avísame" y "Ahora no"; si la cierra sin responder, `volver` sigue en `null` (`volverPreguntadoVeces = 1`) y solo vuelve a mostrarse tras completar una segunda cita; si vuelve a cerrarla sin responder, se guarda `volver = false` y no vuelve a mostrarse.
- **HU-RET-02**: Dado un cliente activo con `volver = true` cuyo intervalo se cumplió sin cita futura activa y en horario `09:00–19:59` local de la barbería, cuando corre `recordar-volver` (incluso dos veces en paralelo), entonces recibe exactamente una notificación `TOCA_VOLVER` con `{ barberiaId, barberoId, servicioId }`; al tocarla, se abre "Reservar de nuevo" (D-59).
- **HU-RET-03**: Dado un propietario en el panel con clientes inactivos (con y sin cuenta), cuando entra a Resumen ve el aviso con contador y al abrir `/clientes-inactivos` ve la lista ordenada por recién vencidos primero (con opción de ordenar por más días sin venir) y puede editar el mensaje antes de abrir WhatsApp (`wa.me`).

## Pruebas

- **Por regla**:
  - Consentimiento `null` y `false` bloquean `recordar-volver`; `true` habilita.
  - Tres caminos de la hoja de consentimiento: "Sí, avísame", "Ahora no", y cierre sin responder (1.ª ocasión mantiene `null`, 2.ª ocasión tras nueva cita guarda `false`).
  - Intervalo con 1 cita (28 d), varias citas, y límites 7 y 90 d.
  - Ventana horaria `9 <= hora < 20` en zonas horarias distintas (`America/Guayaquil`, `Europe/Madrid`); 08:59 y 20:00 no envían.
  - Reclamo atómico concurrente (`Promise.all`) envía 1 sola vez; nueva cita completada habilita el siguiente ciclo.
  - Clientes inactivos: cuenta + sin cuenta agrupados por teléfono, exclusión con cita futura activa, orden `recientes` vs `mas_dias`, aislamiento entre barberías, rol barbero 403 y cero teléfonos en logs.

## Fuera de alcance

- Envío automático de WhatsApp desde el servidor (el propietario siempre revisa y abre `wa.me`).
- Reprogramación de citas (corresponde a `E4D.C`).

## Referencias

DERCAS §9.2, §11.3, §11.6, D-21, D-22, D-54, D-55, D-59, D-66 a D-70.
