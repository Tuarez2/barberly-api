# Módulo agenda

Agenda del personal (rebanada T4.2). Especificación: `docs/especificaciones/agenda.md`. El detalle de la cita para el personal (GET /citas/:id ampliado) vive en `reservas` (ver su README).

## Endpoints

| Método | Ruta                         | Rol  | Éxito | Errores                                                                                | Tarea |
| ------ | ---------------------------- | ---- | ----- | -------------------------------------------------------------------------------------- | ----- |
| GET    | /api/v1/barberias/:id/agenda | B, P | 200   | NO_ENCONTRADO 404, DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401 | T4.2  |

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

### Rendimiento (RNF-01)

Barbería y barbero consultado en paralelo; luego citas, bloqueos y (con barbero) horarios, bloqueos y citas activas para los huecos, todo en paralelo. El reparto por día se hace en memoria, sin una consulta por día.

### Decisiones (para el PR)

- El barbero sin `barberoId` consulta su propia agenda y recibe `huecos` en lista (decisión del orquestador).
- Los huecos no se recortan con la hora actual: muestran el día completo.
- Una cita pertenece al día local de su `iniciaEn`.
- Zona horaria inválida en la base: 500 INTERNO (dato corrupto).

## Pruebas

`agenda.prueba.ts`: HU-AGE-01 (forma exacta, huecos con citas, bloqueo y pausa), día sin citas, todos los estados y `totalCitas`, cita manual, bloqueos que tocan el día, zona horaria (20:00 locales y Europe/Madrid), AGE-02 (semana, 31 días, validación), huecos por rol, RN-20 en el límite, D-41, D-18, SEG-05 y sesión. Bruno: `bruno/agenda/` (sesión del barbero o el propietario de la Barbería Centro).
