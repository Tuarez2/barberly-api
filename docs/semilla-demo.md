# Semilla de demostración (D-132)

Deja tu base local lista para probar todo el sistema: 9 barberías, unas 1.200 citas entre la semana anterior, la actual y la siguiente, y una cuenta para cada caso. **Borra todo lo que haya en la base y en la carpeta `almacen`.**

Las fechas se calculan desde el día en que la ejecutas (zona `America/Guayaquil`): ejecútala el mismo día en que vayas a probar. El mismo día da los mismos datos.

## Antes de la primera vez

En tu `.env`:

| Variable                                                                                    | Para qué                                                  | Si falta                  |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------- |
| `PAGOS_CLAVE_CIFRADO`                                                                       | Cifra la cuenta de la pasarela de prueba                  | `openssl rand -base64 32` |
| `PAGOS_SECRETO_WEBHOOK`                                                                     | Firma los avisos de la pasarela de prueba                 | `openssl rand -hex 32`    |
| `PASARELA_PAGOS`                                                                            | Sin definir o `simulada`                                  | —                         |
| `ALMACEN_TIPO`                                                                              | `local`                                                   | —                         |
| `SEMILLA_CORREOS_PROPIETARIOS`, `SEMILLA_CORREOS_BARBEROS`, `SEMILLA_CORREOS_CLIENTES`      | Tus correos reales, separados por comas (opcional)        | —                         |
| `BANDERAS_ACTIVAS=pruebatelo`                                                               | Probar «Pruébatelo» y su límite mensual                   | La función no aparece     |
| `PAGOS_URL_PUBLICA`                                                                         | Para pagar un anticipo desde el teléfono: la IP de tu PC  | Solo se paga desde la PC  |

El asesor usa el proveedor de IA que ya tengas configurado (`IA_PROVEEDOR`).

## Orden de comandos

Todos desde `api/`.

**1.** Detén la API (Ctrl+C en la terminal donde corre).

**2.** Copia la base y la carpeta `almacen`. Si tu `DATABASE_URL` es distinta de la de abajo, usa la tuya, sin la parte `?schema=...`. El `mkdir` falla si ya hay una copia en `antes/`, para no pisarla.

```bash
mkdir -p ~/respaldos-barberly && mkdir ~/respaldos-barberly/antes
```

```bash
pg_dump "postgresql://barberly:clave_local@localhost:5432/barberly" -Fc -f ~/respaldos-barberly/antes/barberly.dump
```

```bash
cp -a almacen ~/respaldos-barberly/antes/almacen
```

**3.** Borra de Firebase las cuentas `@barberly.test` anteriores (pide escribir `BORRAR`):

```bash
export GOOGLE_APPLICATION_CREDENTIALS="$HOME/.config/barberly/firebase-sa.json"
```

```bash
npm run semilla:firebase -- --borrar
```

**4.** Siembra:

```bash
npm run semilla:demo
```

Al terminar imprime las cuentas, tus correos vinculados, los conteos, qué cita cancelar para la lista de espera y los avisos (por ejemplo, un correo que no se pudo vincular porque el plan ya no tiene cupo).

**5.** Crea las cuentas en Firebase:

```bash
npm run semilla:firebase
```

**6.** Enciende la API:

```bash
npm run dev
```

**Antes de entrar con las cuentas nuevas, cierra sesión en el teléfono y en el panel.**

### Volver a como estabas

Con la API detenida:

```bash
pg_restore --clean --if-exists --no-owner -d "postgresql://barberly:clave_local@localhost:5432/barberly" ~/respaldos-barberly/antes/barberly.dump
```

```bash
mv almacen almacen-de-la-semilla && cp -a ~/respaldos-barberly/antes/almacen almacen
```

### Tus correos

Cada correo de tus listas entra con su cuenta real de Firebase (verificada); no usa la contraseña demo.

- El primer propietario es dueño de **Fades del Malecón** (los siguientes, de otras barberías en orden).
- Los barberos trabajan en **Fades del Malecón**, con agenda hoy y toda la semana, portafolio y reseñas. Caben 5 (el plan Pro admite 10); al que no quepa, la semilla lo avisa.
- Los clientes tienen citas próximas, historial, reseñas, favoritos y avisos, y les queda cupo para reservar.
- Ninguno ha gastado nada del asesor.

## Barberías

| Barbería                             | Ciudad     | Coordenadas            | Caso                                                                |
| ------------------------------------ | ---------- | ---------------------- | ------------------------------------------------------------------- |
| Fades del Malecón                    | Manta      | -0.944500, -80.729000  | Alta demanda, Pro, anticipo fijo de $3 (60 min para pagar)          |
| Tijera & Navaja Costera              | Manta      | -0.940500, -80.756000  | Prueba por vencer, anticipo 30 % solo con ausencias, aprueba bloqueos |
| El Faro Barber Studio                | Guayaquil  | -2.183000, -79.877000  | Pausada con fecha de regreso y citas ya reservadas                  |
| La Mariscal Barber Club              | Quito      | -0.202900, -78.491200  | Un día cerrado; devoluciones de anticipo en todos sus estados       |
| Barbería Señorío Añejo… y Compañía   | Cuenca     | -2.907000, -79.008000  | Sin cortes marcados, en período de gracia                           |
| Raíces & Corona Barbershop           | Portoviejo | -1.054600, -80.454500  | Plan Básico, horarios parciales                                     |
| Navaja Norte                         | Quito      | -0.180700, -78.483700  | Suscripción suspendida, con historial                               |
| Estudio Quilla                       | Guayaquil  | -2.167600, -79.913000  | Recién publicada, sin reseñas ni portafolio                         |
| Taller del Tomebamba                 | Cuenca     | -2.900600, -79.004500  | Sin publicar, a medio configurar                                    |

## Qué probar

Cuentas `@barberly.test`, contraseña común `Barberly2026`. **App** = teléfono; **panel** = web del propietario.

| Qué quiero probar                  | Cuenta                 | Dónde          | Qué debería pasar                                                                                      |
| ---------------------------------- | ---------------------- | -------------- | ------------------------------------------------------------------------------------------------------ |
| Panel con mucho contenido          | `dueno.demanda`        | Panel          | Agenda llena (viernes, sábado y pasado mañana casi sin huecos), estadísticas, resumen semanal          |
| Cerrar citas olvidadas             | `dueno.demanda`        | Panel          | Hay dos citas pasadas sin cerrar: márcalas como completada o ausente                                   |
| Moderar reseñas                    | `dueno.demanda`        | Panel          | Una reportada pendiente, una oculta y una con el reporte descartado                                    |
| Aprobar bloqueos                   | `dueno.media`          | Panel          | Dos bloqueos pendientes de Luis Alcívar                                                                |
| Prueba por vencer                  | `dueno.media`          | Panel          | Quedan 6 días; avisa a los 3 y a 1                                                                     |
| Período de gracia                  | `dueno.sincortes`      | Panel          | Aviso de gracia (unos 5 días); sigue recibiendo reservas                                               |
| Barbería sin cortes marcados       | `cliente.activo`       | App            | No sale en «Dónde hacértelo» del asesor                                                                |
| Suscripción suspendida             | `dueno.suspendida`     | Panel y app    | El panel pide activar un plan; los clientes no pueden reservar                                         |
| Barbería pausada                   | `dueno.dos`            | Panel y app    | El Faro: conserva sus citas y no admite reservas nuevas hasta que la reactives                      |
| Día cerrado                        | `dueno.dos`            | Panel y app    | La Mariscal tiene un bloqueo general: ese día no hay horarios                                          |
| Devoluciones (propietario)         | `dueno.dos`            | Panel          | En reverso (pasa a pendiente en el primer minuto), por vencer, vencida, marcada, recibida y reclamada. Con una vencida o reclamada, no pide anticipos |
| Devoluciones (cliente)             | `cliente.devolucion`   | App            | En la marcada puedes responder si recibiste el dinero                                                  |
| Límite del plan Básico             | `dueno.basico`         | Panel          | Reactivar a Kevin Zamora se rechaza: Básico admite 3 barberos                                          |
| Barbería sin actividad             | `dueno.nueva`          | Panel          | Pocas citas, sin reseñas, portafolio vacío                                                             |
| Configurar desde cero              | `dueno.alta`           | Panel          | Falta el equipo: invita a un barbero, que acepte, y asígnale un servicio para publicarla                               |
| Día completo                       | `barbero.lleno`        | App            | Sin huecos hoy, con una cita en curso si es horario de atención                                        |
| Agenda vacía                       | `barbero.sincitas`     | App            | Sin citas                                                                                              |
| Barbero en dos barberías           | `barbero.dosbarberias` | App            | Cambia entre Tijera & Navaja (lun, mié, vie, sáb) y Raíces & Corona (mar, jue)                         |
| Barbero que también es cliente     | `barbero.cliente`      | App            | Tiene agenda propia y citas como cliente                                                               |
| Permisos de horario                | `barbero.permiso`      | App            | Edita su horario; sus bloqueos quedan por aprobar; tiene un aviso de rechazo                           |
| Sin permiso de horario             | `barbero.sinpermiso`   | App            | No puede editar su horario                                                                             |
| Invitación                         | `barbero.invitado`     | App            | Ve la invitación y puede aceptarla o rechazarla                                                        |
| Acceso retirado                    | `barbero.inactivo`     | App            | Ya no entra a la barbería                                                                              |
| Cliente con historial              | `cliente.activo`       | App            | Historial, próximas, favoritos, avisos de varios tipos; la última completada admite reseña             |
| Cliente nuevo                      | `cliente.nuevo`        | App            | Pantallas vacías                                                                                       |
| Cliente sin teléfono               | `cliente.sintelefono`  | App            | Pide el teléfono al confirmar la primera cita                                                          |
| Ausencias repetidas                | `cliente.ausente`      | App            | Al reservar en Tijera & Navaja se le pide anticipo                                                     |
| Límite de citas activas            | `cliente.maximo`       | App            | Una cuarta cita en Fades del Malecón se rechaza                                                        |
| Nombres largos                     | `cliente.largo`        | App y panel    | Nombre, barbería y servicio largos, con tildes y ñ, sin cortarse mal                                   |
| Anticipos                          | `cliente.anticipo`     | App            | Uno por pagar (60 min), pagados, uno vencido, uno rechazado y uno reembolsado                          |
| Bandeja con muchas páginas         | `cliente.avisos`       | App            | Más de 50 avisos, leídos y sin leer                                                                    |
| Límite diario del asesor           | `cliente.analisis`     | App            | Un análisis más se rechaza hasta medianoche                                                            |
| Límite mensual de simulaciones     | `cliente.simulaciones` | App            | «Pruébatelo» se rechaza hasta el día 1 (requiere la bandera `pruebatelo`)                              |
| Aviso «ya te toca»                 | `cliente.volver`       | App            | Tiene el aviso en la bandeja                                                                           |
| Distancia y «Dónde hacértelo»      | cualquier cliente      | App            | Tres barberías en Manabí (dos en Manta), con cortes en común a precios distintos                       |
| «Dónde hacértelo» en Manabí | cualquier cliente | App | Cerca: «Buzz cut». Cerca y lejos: «Fade medio». Una sola y lejos: «Rizado con fade» (Quito). Sin fotos: «French crop», en Estudio Quilla. Con simulación: asesor con «Pruébatelo» en `cliente.activo` |

### Lista de espera

`cliente.espera` espera un horario en Tijera & Navaja con Pedro Bailón: ese día está lleno.

1. Entra como `cliente.activo` y cancela su cita con Pedro Bailón. La semilla imprime la fecha y la hora exactas (pasado mañana o el siguiente día abierto, a las 15:00).
2. En un minuto como mucho, `cliente.espera` recibe «Se liberó un horario», una sola vez.

Hazlo al menos dos horas antes de esa cita: después, el cliente ya no puede cancelarla.

## Lo que cambia con el paso del tiempo

- **Anticipo por pagar:** vence a los 60 minutos de sembrar; llega el aviso de cancelación.
- **Devolución en reverso:** pasa a pendiente en el primer minuto y el propietario recibe un aviso.
- **Devolución por vencer:** vence en uno o dos días hábiles y avisa. La marcada pasa sola a recibida a los 7 días.
- **Límite de análisis:** se renueva a medianoche. **Simulaciones:** el día 1.
- **Prueba:** 6 días. **Gracia:** 5 días, después se suspende. **Pausa:** la fecha de regreso llega en 10 días y entonces avisa al propietario.
- **Al día siguiente a las 09:00:** aviso «Citas sin cerrar de ayer» por las citas de hoy que nadie cerró.
- **Recordatorios:** las cuentas con citas los reciben 24 h y 1 h antes, como siempre.
- **El lunes desde las 07:00** se genera, con tu proveedor de IA, un resumen semanal por cada barbería con plan Pro, sin suspender y con citas. La semana anterior al día en que siembras ya viene resumida y no llama a la IA.

Encender la API justo después de sembrar no envía avisos en cadena ni llama a Gemini ni a ninguna pasarela real.

## Casos que la semilla no crea

La API no los permite:

- Una cancelación tardía hecha por el cliente (solo la barbería puede cancelar tarde).
- Una cita pendiente sin anticipo, o con más de 60 minutos para pagar.
- Un cliente sin teléfono con citas: es una cuenta sin nada.

La reseña oculta representa una moderación manual: la API no tiene un endpoint para ocultar.

## Imágenes

Las fotos opcionales van en `prisma/semilla-imagenes/` (no se versionan): ver su [README](../prisma/semilla-imagenes/README.md). Sin ellas, las portadas y los retratos se generan y los portafolios quedan vacíos.
