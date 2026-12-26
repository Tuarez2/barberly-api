# Identidad visual de Barlis

Documento de referencia para diseño e interfaz. Los tokens van en camelCase, igual que las variables de Figma.

## 1. Concepto

**Barbería clásica, versión moderna.** Hueso, tinta y rojo barbero, con un detalle de latón. Se siente artesanal y confiable, pero con tipografía y espacios actuales para un público joven urbano.

**Elemento firma: "el corte".** Una diagonal fina de 9° que parte la palabra, como el corte de una navaja. Es lo único que se repite en toda la marca (ver sección 6). Todo lo demás se mantiene sobrio para que esta diagonal destaque.

## 2. Colores

Sigue al sistema por defecto (claro u oscuro); la persona puede elegir Claro, Oscuro o Sistema en Perfil → Apariencia (guardado en el teléfono con la clave `barberly.tema`, C3, E4B.N). Contrastes calculados con la fórmula WCAG.

| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| `colorFondo` | `#F4EFE6` | `#161512` | Fondo de pantalla |
| `colorSuperficie` | `#FBF8F2` | `#211F1B` | Tarjetas, hojas, campos |
| `colorTinta` | `#1B1A17` | `#F4EFE6` | Texto principal |
| `colorTextoSecundario` | `#5C574E` | `#B5AE9F` | Texto de apoyo |
| `colorBorde` | `#DDD5C6` | `#34312B` | Bordes de 1 px |
| `colorBordeSecundario` | `#A89F8E` | `#5C574E` | Borde de 1 px de todos los botones secundarios (D-115); `peligro` conserva `colorError` |
| `colorPrimario` | `#9E2A2B` | `#B3262E` | Botón principal, el corte |
| `colorPrimarioPresionado` | `#7F1F20` | `#8F1F25` | Estado presionado |
| `colorSobrePrimario` | `#F4EFE6` | `#F4EFE6` | Texto sobre el botón primario |
| `colorTextoPrimario` | `#9E2A2B` | `#D9544F` | Enlaces y texto rojo sobre el fondo |
| `colorAcento` | `#B08D57` | `#C9A56B` | Detalles decorativos (latón) |
| `colorAcentoTexto` | `#7A5E2E` | `#C9A56B` | Texto o ícono en latón |
| `colorExito` | `#2F6B3F` | `#5DB27A` | Cita confirmada |
| `colorError` | `#B3261E` | `#F0716A` | Errores |
| `colorSobreError` | `#F4EFE6` | `#161512` | Texto sobre botón o superficie `colorError` |
| `colorAviso` | `#7A5E2E` | `#C9A56B` | Avisos (reutiliza el latón de texto) |
| `colorVelo` | `#1B1A17` | `#000000` | Velo bajo la hoja inferior, al 50 % |
| `colorCalor1` | `#F2D7D4` | `#442321` | Mapa de calor: demanda más baja |
| `colorCalor2` | `#E8ADA7` | `#773733` | Mapa de calor |
| `colorCalor3` | `#D47C76` | `#AD4B47` | Mapa de calor |
| `colorCalor4` | `#B24743` | `#D66F69` | Mapa de calor |
| `colorCalor5` | `#7F2021` | `#F19E97` | Mapa de calor: demanda más alta |

**Contrastes clave (claro):** tinta sobre fondo 15.2, texto secundario 6.3, botón primario con su texto 6.5, éxito 5.6, error 5.7.
**Contrastes clave (oscuro):** texto sobre fondo 15.9, texto secundario 8.3, botón primario con su texto 5.7.

**Reglas de uso**
- `colorAcento` en claro (2.7) NO sirve para texto. Es solo decoración: filetes, íconos grandes, el detalle del ícono de la app. Para texto en latón se usa `colorAcentoTexto`.
- En oscuro, `colorTextoPrimario` sobre `colorSuperficie` da 4.2: solo para texto grande o íconos. Sobre `colorFondo` da 4.6 y sirve para texto normal. Por eso, sobre tarjetas y barras, el enlace va en tinta subrayada con el ícono en rojo, y en la pestaña activa solo el ícono es rojo.
- `colorCalor*` es una rampa de un solo tono, solo para el mapa de calor. En oscuro va al revés: a más demanda, más claro.
- Proporción orientativa: 70 % fondo y superficies, 20 % tinta, 8 % rojo, 2 a 3 % latón. El rojo aparece poco, por eso se nota.
- **El latón marca lo especial (D-137, app):** un solo punto dorado por pantalla, además de las estrellas de calificación; Explorar admite dos (la tarjeta del asesor y la cuenta regresiva de la próxima cita). Nunca en rellenos grandes ni en texto corrido. En la app, íconos, textos y bordes usan `colorAcentoTexto`. Los puntos son: «Mejor opción» de Tu corte ideal (etiqueta, borde e íconos de cuidados de esa tarjeta), la fecha del Resumen, la tarjeta «Lo más pronto» de Fecha y hora, el borde de «Tu última visita» del Perfil del cliente (D-138), el borde de la tarjeta del asesor, la cuenta regresiva (Explorar y Detalle de cita) y el borde del ticket de «Cita lista» (alfa 0,6). Lo demás es neutro: ícono en `colorTextoSecundario`; inicial con fondo `colorFondo`, borde `colorBorde` y texto `colorTinta`.
- `colorAviso` comparte tono con el latón: nunca se usa latón para decir «éxito» ni como borde de una cita (el borde del ticket de «Cita lista» es de celebración, no de estado).
- **Detalle de barbería (D-122, D-137):** el latón queda solo en las estrellas de calificación y en la tarjeta del asesor (ícono y borde); el pin de la dirección va en `colorTextoSecundario` y el día actual del horario en `colorTinta`. La fila de servicio es una sola para el detalle, el paso Servicio y «Nueva cita»: miniatura de 72 con `radioBoton` (sin columna si ningún servicio tiene foto), nombre, descripción y duración al centro, precio en negrita y `colorTinta` a la derecha, relleno `espacio3`, alto mínimo 96 y sin flecha; en reposo, borde de 1 en `colorBorde`; seleccionada, borde de 2 en `colorTinta` y fondo `colorSuperficie`, con el relleno compensado (1 más en reposo) para que la fila mida lo mismo.
- **Fila de barbero (D-123):** misma tarjeta de `FilaServicio` (fondo `colorSuperficie`, borde 1 en `colorBorde` y 2 en `colorTinta` al elegirla, relleno compensado). Foto redonda de 72 alineada arriba con el nombre, o la inicial del mismo tamaño. Línea de especialidad en `colorTextoSecundario`; punto de próximo turno en `colorExito` (gris `colorTextoSecundario` sin turnos) y esqueleto pequeño mientras carga. «Trabajos (N)» en `colorTextoSecundario` con ícono, sin píldora ni rojo. Calificación del barbero: «Nuevo», «1 reseña», «2 reseñas» o estrella `colorAcentoTexto` con promedio y total (desde 3). Con un servicio marcado, el barbero que no lo ofrece va atenuado.
- **Un solo acento en Explorar (D-118, D-137):** el rojo es el acento de acción y el latón marca dos cosas: la tarjeta del asesor (ícono y borde en `colorAcentoTexto` con alfa 0,45; sin conexión, borde neutro) y la cuenta regresiva de la próxima cita. «PRÓXIMA CITA» y las líneas del ticket, el fondo y la flecha de la tarjeta del asesor, «Ver todas» (`colorTextoSecundario` en negrita) y el ícono de filtros (`colorTinta`, sin círculo, con punto rojo si hay filtros activos) son neutros. El `Chip` ya no tiene variante `acento`: el elegido lleva borde y texto en `colorTinta`, como los del historial de Mis citas.
- **Temas de la app (D-100):** tarjetas, tickets y controles de portada usan los tokens del tema elegido. Las excepciones oscuras son la cámara del Asesor (sin menú inferior, D-127) y el aviso breve: el resto del Asesor y sus recomendaciones siguen el tema. En claro, los bordes y puntos de estado en latón usan `colorAcentoTexto`, que da contraste suficiente. El aviso breve usa fondo oscuro y texto claro en ambos temas para destacar mientras aparece. Los velos translúcidos de fotos y modales protegen el contraste o distinguen el plano modal. Las casillas e interruptores conservan la tinta temática como indicador de estado.

## 3. Tipografía

| Rol | Fuente | Notas |
|---|---|---|
| Títulos y logo | **Fraunces** 600 / 700 | Serif con carácter. Gratis en Google Fonts |
| Cuerpo e interfaz | **DM Sans** 400 / 500 / 600 | Limpia y legible. Usar números tabulares en horas y precios |

| Estilo | Fuente | Tamaño / interlineado |
|---|---|---|
| `tituloGrande` | Fraunces 700 | 32 / 38 |
| `titulo` | Fraunces 700 | 24 / 30 |
| `subtitulo` | Fraunces 600 | 18 / 24 |
| `cuerpo` | DM Sans 400 | 16 / 24 |
| `cuerpoFuerte` | DM Sans 600 | 16 / 24 |
| `textoChico` | DM Sans 400 | 14 / 20 |
| `etiqueta` | DM Sans 600, mayúsculas, espaciado +0.08 em | 12 / 16 |
| `cifra` | DM Sans 600 | 24 / 30 |

Fraunces solo para títulos cortos y momentos de marca. Nunca en párrafos, botones ni cifras de datos.

**App 2.0** (Figma, página "App 2.0", nodo 51:2179). Suma estos estilos a los de arriba:

| Estilo | Fuente | Tamaño / interlineado |
|---|---|---|
| `tituloPantalla` | Fraunces 600, espaciado −0.64 px; la palabra destacada en Fraunces 600 cursiva | 32 / 34 |
| `tituloDetalle` | Fraunces 600, espaciado −0.64 px (nombre en el detalle de barbería) | 32 / 36 |
| `tituloSeccion` | Fraunces 600, espaciado −0.2 px | 20 / 26 |
| `tituloEstado` | Fraunces 600, espaciado −0.22 px, números tabulares (estados vacíos y totales) | 22 / 28 |
| `tituloTarjeta` | Fraunces 600 | 18 / 24 |
| `cuerpoMedio` | DM Sans 400 | 15 / 20 |
| `textoChicoMedio` | DM Sans 500 | 14 / 20 |
| `textoChicoFuerte` | DM Sans 600 | 14 / 20 |
| `bloque` | DM Sans 700, mayúsculas, espaciado 1.32 px | 11 / 14 |
| `numeroDia` | Fraunces 600, números tabulares | 22 / 28 |
| `tituloTicket` | Fraunces 600, espaciado −0.26 px, números tabulares | 26 / 32 |
| `tituloCelebracion` | Fraunces 600, espaciado −0.8 px (Cita lista) | 40 / 48 |
| `horaTicket` | Fraunces 600, cifras tabulares | 72 / 83 |
| `nombrePortada` | Fraunces 600, espaciado −1 px, hasta dos líneas con ajuste automático | 50 / 53 |
| `cifraAgenda` | Fraunces 600, cifras tabulares | 37 / 44 |
| `horaRango` | Fraunces 600, espaciado −0.8 px, cifras tabulares (`ParHoras` en Bloquear y Editar mi día, D-113) | 40 / 46 |
| `enlace` | DM Sans 700 | 15 / 20 |
| `inicial` | Fraunces 600 (inicial del avatar) | 20 / 26 |
| `opcion` | DM Sans 700 | 16 / 21 |
| `hora` | DM Sans 600, números tabulares | 16 / 21 |
| `pestana` | DM Sans 600 | 14 / 18 |
| `pestanaBarbero` | DM Sans 600 | 15 / 20 |
| `detalle` | DM Sans 400 | 13 / 17 |
| `detalleFuerte` | DM Sans 600 | 13 / 17 |
| `ayuda` | DM Sans 500 | 12 / 16 |
| `ayudaFuerte` | DM Sans 600 | 12 / 16 |

En la App 2.0 el precio de una opción y los totales de la barra inferior van en Fraunces 600 con números tabulares: son momentos de marca, no cifras de tablas.

**Contadores (D-143):** DM Sans no trae cifras de ancho fijo (`tnum`; el «1» mide la mitad que el «0»), así que `tabular-nums` no tiene efecto con ella. Todo contador que cambia cada segundo usa `TextoConReloj`: cada cifra centrada en una celda del ancho de la más ancha, los dos puntos aparte, el sitio de la primera cifra conservado al perderla y la frase completa como un solo texto para el lector de pantalla, sin anunciarla cada segundo.

## 4. Forma y espacio

- **Espaciado** (base 4): `espacio1` 4 · `espacio2` 8 · `espacio3` 12 · `espacio4` 16 · `espacio5` 24 · `espacio6` 32 · `espacio7` 48.
- **Radios:** `radioChico` 8 (campos, chips) · `radioBoton` 12 · `radioTarjeta` 16 · `radioTotal` 999 (avatares, etiquetas).
- **Espacios de la App 2.0:** `espacioIcono` 6 (entre icono y texto, y entre etiqueta y campo) · `espacioCompacto` 10 (dentro del buscador, del campo y de la barra inferior) · `espacioOpcion` 14 (dentro de opciones y avisos).
- **Radios de la App 2.0:** los campos usan `radioTarjeta` 16 · `radioHora` 14 (chips de hora) · `radioOpcion` 20 (opciones y tarjetas de barbería) · `radioTicket` 22 (resumen y ticket) · `radioPestana` 24 y `radioNav` 32 (navegación del barbero).
- **Sombras.** Los bordes finos y el contraste entre fondo y superficie separan las piezas. La hoja inferior usa `sombraHoja`, negro al 12 %, desplazada −4 px en vertical, con 16 px de desenfoque. El menú compartido usa una sombra tenue en claro y conserva `sombraNav` en oscuro, con opacidad del 28 %, desplazamiento de 12 px y desenfoque de 14 px.
- **Íconos:** set lineal (Lucide o Phosphor), trazo de 1.75 px, esquinas redondeadas. Sin emojis como íconos. **Regla de uso (D-126):** solo ícono en los universales (atrás, buscar, campana, corazón, compartir, tuerca, flecha); ícono con texto en las acciones que no lo son; sin ícono en el botón principal ni en los enlaces que se repiten en una lista; una sola familia de línea, de 18 a 20. La regla rige lo nuevo: no se cambian otras pantallas por ella.
- **Fotos:** cortes y barberías reales, con luz natural. Nada de fotos de stock con modelos posando.
- **Control segmentado único (`Segmentado`):** barra en `colorSuperficie` con borde de 1 px (`colorBorde`) y relleno interno `espacio1`. El segmento, día, hora, «Lo más pronto» o chip de duración elegidos usan `coloresDeSeleccion` en los dos modos (D-137, ajusta D-100): fondo y borde `colorTinta`, contenido `colorFondo`. La banda intermedia de `CalendarioRango` es tinta suave (0,08 en claro; 0,14 en oscuro). Los segmentos inactivos van transparentes con `colorTextoSecundario`, y admite opciones deshabilitadas (D-113).
- **Franja del día (`FranjaDia`, D-113):** barra horizontal decorativa (oculta al lector de pantalla; la fila que la contiene lleva la descripción accesible) que representa tramos de un día sobre un eje de minutos `[inicio, fin]`. Pista en `colorFondo` con borde de 1 px en `colorBorde`. Tipos de tramo cerrados: `cita` (`colorAcentoTexto`), `bloqueoNuevo` y marca `ahora` (`colorPrimario`), `horario` (`colorTinta`), `noDisponible` (pausa o bloqueo) y `citaPasada` con `conAlfa(colorTextoSecundario, …)` (alfas de referencia: `0.40` y `0.70` en oscuro; `0.33` y `0.53` en claro). Altos: `10` en Semana, `16` en Bloquear y Editar mi día, `8` en Mi disponibilidad.
- **Menú flotante compartido (D-100):** cliente y barbero usan las mismas medidas, velo y píldora roja activa. En claro, fondo `colorSuperficie`, borde `colorBorde` y sombra tenue. En oscuro, fondo `colorFondo` y el tratamiento de la barra de Explorar. Los íconos inactivos usan `colorTextoSecundario`. D-118: en oscuro, la etiqueta de la pestaña activa va en `colorTinta`, como en claro; la píldora roja no cambia (cliente y barbero). El espacio inferior de las pantallas sigue la altura medida del menú, incluidos los cambios por escala de letra, y respeta la zona segura.
- **Bienvenida (D-100, D-115):** la portada ocupa el espacio disponible con un mínimo de 260 puntos. Se funde hacia `colorFondo` bajo el logo, el lema y la descripción; el logo (106×43, corte rojo) queda a `espacio5` del título. Las acciones siguen al pie y forman parte del desplazamiento en pantallas pequeñas, con un solo botón rojo («Iniciar sesión»), un secundario con borde `colorBordeSecundario` y dos enlaces de 44 puntos (la pregunta «¿No tienes cuenta?» en `colorTextoSecundario` y «Crear cuenta» en `colorTextoPrimario` y negrita; «Explorar sin cuenta» en `colorTextoSecundario`). La barra de estado lleva un degradado oscuro suave fijo (`colorVelo`, inset superior + `espacio5`) con íconos claros en ambos temas solo mientras la pantalla está enfocada.
- **Interruptores (`Interruptor`, D-141):** propios, de 52×32. Encendido: pista en `colorTinta` y círculo en `colorFondo` a la derecha, con un ✓ pequeño. Apagado: pista sin relleno, con borde de 2 en `colorBordeSecundario`, y círculo en `colorTextoSecundario` a la izquierda. Deshabilitado, en `colorBorde`. El círculo se desliza en `duracionRapida` sin salirse de la pista; con «reducir movimiento» cambia al instante. Nunca se encienden en rojo (`colorPrimario`): el rojo queda reservado al botón principal y el corte.
- **Botón apagado (D-141):** primario, tinta y peligro deshabilitados van con fondo `colorBorde` y texto `colorTextoSecundario`, sin rojo ni opacidad. En espera conservan su color.
- **Opción elegida (`OpcionTarjeta`, D-141):** borde de 2 en `colorTinta` y círculo relleno en tinta con ✓; sin elegir, círculo con borde `colorBordeSecundario`.
- **Formato de teléfono local:** en la base y la API el teléfono se guarda en formato internacional (`+593…`), pero en pantalla se formatea para lectura local: fijos de Ecuador `+59342510101` → `04 251 0101` y celulares `+593981000101` → `098 100 0101`. Los números fuera de Ecuador se muestran tal cual. En campos de edición móvil se usa prefijo `+593` fijo.

### Registro, casilla de términos y enlace de dos tonos (D-116)

- **Registro:** `PantallaFormulario` (siempre con `EncabezadoPantalla`; D-117 eliminó la variante clásica); sin Google ni separador (Google solo en Bienvenida, Iniciar sesión y la hoja del invitado): campos, requisitos de contraseña, casilla y un único botón rojo. Sin botón fijo sobre el teclado: el campo enfocado siempre queda visible.
- **Requisitos de contraseña (`RequisitosClave`):** lista bajo el campo, visible desde el inicio; cada requisito cumplido pasa a `colorExito` con marca (✓) y los pendientes quedan en `colorTextoSecundario` con círculo vacío, así que el estado no depende solo del color; anuncia el cambio de cada requisito al lector de pantalla. Se comparte con Cambiar contraseña.
- **Casilla de términos (`CasillaTerminos`):** una sola frase «Acepto los Términos de uso y la Política de privacidad» con los enlaces dentro del texto, en `colorTinta` y subrayados (nunca en rojo). Tocar cualquier parte de la fila marca la casilla, salvo los enlaces, que abren su documento sin marcarla; alto mínimo de 44 puntos; el borde del cuadro sin marcar usa `colorBordeSecundario`. La casilla y cada enlace se usan por separado con el lector de pantalla. Se comparte con Aceptar términos y Completa tu perfil.
- **Enlace de dos tonos (`EnlaceDosTonos`):** la pregunta en `colorTextoSecundario` y la acción en `colorTextoPrimario` y negrita, de 44 puntos como mínimo. Se usa en Bienvenida, Registro, Iniciar sesión y al pie de `HojaPedirCuenta`.
- **Enlaces del acceso (D-117):**
  - Para cambiar entre Registro e Iniciar sesión (y en la Bienvenida y la hoja del invitado) va el enlace de dos tonos: pregunta en `colorTextoSecundario` y acción en `colorTextoPrimario` (rojo) y negrita.
  - Dentro de un formulario («¿Olvidaste tu contraseña?», «Olvidé mi contraseña») va `EnlaceFormulario`: `colorTinta`, subrayado, a la derecha del campo y con 44 puntos de área táctil como mínimo.
- **`HojaPedirCuenta` (D-116):** `HojaInferior` con título destacado, texto, «Crear cuenta» como único botón primario, «Continuar con Google» secundario con borde `colorBordeSecundario` e `IconoGoogle`, y el enlace de dos tonos; sin «Ahora no». El aviso de Google, si lo hay, va sobre los botones.

### Hoja con pie y desvanecido (D-144)

- **`HojaInferior` con `pie`:** lo que va en `pie` queda fijo bajo el contenido, sobre el margen inferior seguro; solo el contenido se desplaza. Con poco contenido la hoja sigue siendo baja. Se usa cuando la acción de la hoja no puede quedar fuera de la vista: «Ver N barberías» en la hoja de filtros.
- **`DesplazamientoDesvanecido`:** mientras quede contenido por debajo, los últimos 40 puntos se desvanecen hacia `colorFondo`. Lo usan la hoja con pie y la lista de servicios del barbero.
- **Hoja de filtros de Explorar:** «Calificación» y «Favoritas» van juntas en «Solo mostrar», con «★ 4 o más» y «Mis favoritas»; en la fila rápida el chip es «★ 4+». El lector de pantalla sigue diciendo «Calificación 4 o más».

### Reserva sin dudas (D-145)

- **Día de la tira de reserva:** sin puntos ni leyenda. Con 1 a 4 horas libres, «N libres» en `colorAviso` (en el día elegido, el color de su texto); con más, nada. «Lleno», «Tu cita», «Cerrado» y «No está» ocupan la misma línea. La variante con `nota` de Bloquear horario no cambia.
- **Tarjeta «tu reserva»:** servicio; «30 min · con quien te atiende», con espacio que no parte en la duración; y la barbería en otra línea.
- **Plazo vencido en el Resumen:** `Aviso` de tipo `espera` (ámbar, con reloj).

### Reglas de pantalla

- Un título principal y un solo botón primario por pantalla; el resto, secundario gris o texto.
- **Tipos de botón de tinta (D-119):** `tinta` (fondo `colorTinta`, texto e íconos `colorFondo`, sin borde) es la acción principal que no es reservar ni confirmar, como «Cambiar cita»; `textoNeutro` (texto en `colorTextoSecundario`) es la salida discreta, como «Cancelar cita» o «Quitar»; `textoTinta` (texto en `colorTinta`, sin fondo ni borde) es una acción de texto que debe leerse, como «Cambiar» la foto. Los tipos `primario` (rojo), `secundario`, `peligro`, `texto` y `textoPeligro` no cambian.
- **Estados de una cita (D-120):** una sola tabla, la de `tonoEstadoCita`, para la etiqueta, la tarjeta destacada, la fila, el sello del ticket del detalle y el detalle del barbero. El estado siempre lleva texto, nunca solo color. El sello RESERVADO de «Cita lista» no es un estado: conserva el rojo de marca (borde `colorPrimario`, texto `colorTextoPrimario`). El ticket del detalle no lleva resplandor de latón.

  | Estado | Tono | Color |
  | ------ | ---- | ----- |
  | `CONFIRMADA` | `exito` | `colorExito` (verde) |
  | `PENDIENTE` | `aviso` | `colorAviso` (ámbar) |
  | `CANCELADA` | `error` | `colorError` (rojo) |
  | `COMPLETADA` | `neutro` | `colorTextoSecundario` |
  | `AUSENTE` | `neutro` | `colorTextoSecundario` |

  Para el cliente, `PENDIENTE` se lee «Falta pagar» (D-143); el barbero ve «Pendiente».

- **Horario del detalle (D-124):** tabla en una tarjeta con `colorSuperficie`, borde `colorBorde` y separadores; la fila de hoy va en negrita con la línea izquierda en `colorTinta` y sin fondo propio; sin latón ni rojo. «Primer turno» usa un punto `colorExito` (turno) o `colorTextoSecundario` (sin turnos) con el texto en `colorTinta`. Horas «09:00 a 20:00» con cifras tabulares. En la tarjeta de barbero, toda la superficie elige al barbero; «Trabajos» queda como botón propio en `colorTextoSecundario`.
- **Reseñas del detalle (D-125):** tarjeta de resumen con la estrella y «4.8 · 8 reseñas» en `colorTinta`, y filas 5 a 1 con barra `colorAcentoTexto` sobre `colorBorde` (alto 6, proporcional al total) y cantidad en cifras tabulares; con letra grande las barras bajan. «Todas son de citas completadas en Barlis» en `colorTextoSecundario` con check. Filtro con el `Chip` de siempre. Fila de reseña: círculo de 40 (`colorSuperficie`, borde `colorBorde`) con la inicial en `colorTinta` o el ícono `usuario`; fecha a la derecha en `colorTextoSecundario`; estrellas `colorAcentoTexto`; «Tu reseña» en `colorTextoSecundario` con borde `colorBordeSecundario`; «Reservar este corte →» en `colorTinta` negrita (área táctil de 44) y botón de tres puntos de 44 con la hoja de opciones («Eliminar reseña» en `colorError`).
- **Etiqueta de días en Mis citas (D-120):** roja (`colorPrimario`) solo para «Hoy» y «Mañana»; «En N días» con fondo `colorSuperficie`, texto `colorTinta` y borde `colorBorde`. En las filas, el mes del bloque de fecha va en `colorTextoSecundario`.
- **Enlaces del Historial (D-120, D-121):** «Reservar de nuevo» en `colorTinta` negrita, a la izquierda; «Califica tu visita» y «Ver tu reseña» en `colorTextoSecundario` negrita, a la derecha (si no caben, en otra línea a la izquierda); 44 de alto y separación mínima de `espacio4`. «Califica tu visita» lleva antes una estrella pequeña y rellena en `colorAcentoTexto`, igual que las demás estrellas de calificación, oculta al lector de pantalla; «Ver tu reseña» no lleva estrella.
- **Latón en el Historial (D-121):** se permite en la estrella de calificación y nunca como color de texto en las tarjetas de Historial. La línea del servicio de una cita completada termina con el precio en `colorTextoSecundario`, y la etiqueta de estado solo se ve con el filtro «Todas».
- **Acciones destructivas:** no van en rojo mientras comparten pantalla con otra acción; el rojo aparece en el botón de peligro de su hoja de confirmación.
- Espacios, radios, colores y textos solo con tokens. Márgenes izquierdo y derecho iguales.
- Latón solo para lo especial: un punto por pantalla además de las estrellas; Explorar, dos (D-137).
- Carga con esqueleto; vacío con ilustración, texto y acción; error con qué pasó y qué hacer; éxito con confirmación y vibración corta.
- Animaciones funcionales de 150 a 250 ms, salvo las excepciones de marca de la sección 6.1.
- Textos de acción cortos: «Reservar», no frases largas.

Estas reglas no reducen la escala tipográfica ni los radios existentes.

### Perfil y Bandeja Premium (D-114)

- `EncabezadoPantalla` usa botón atrás circular de 44, `tituloDetalle` (32/36), último tramo en cursiva y tinta del tema. Admite subtítulo, acción derecha y respaldo de navegación (solo se usa si no hay pantalla anterior) y, en el acceso, `ocultarVolver` para las pantallas a las que no se vuelve (D-117). `PantallaFormulario` (única variante desde D-117) mantiene 24 puntos de margen lateral y 28 puntos entre encabezado y contenido.
- Perfil (D-138) usa una cabecera abierta con avatar de 64 neutro (iniciales en `colorTinta` sobre `colorSuperficie` con borde `colorBorde`, sin rojo) y botones redondos de 44; en el cliente, el borde de «Tu última visita» es el único latón y la tarjeta de rol va neutra; en el barbero, la tarjeta de rol sigue en latón suave con la acción «Cambiar». La cuadrícula de accesos lleva el icono en `colorTextoSecundario` (D-137; también el acceso al panel web, Ayuda y los ajustes de avisos). La cuadrícula se convierte en filas si el texto ampliado o el ancho disponible impiden mostrar dos columnas.
- Bandeja (D-114, ajustada por D-126): todas las filas iguales, sin tarjeta, con separador y las mismas medidas. No leída: punto `colorPrimario` y título en negrita; leída: título normal, sin que nada se mueva al marcar. Barra superior siempre que haya avisos: «2 sin leer» en `colorTextoSecundario` y, a la derecha, ícono de doble check con «Marcar leídas» en `colorTinta`, sin subrayado (etiqueta accesible «Marcar todas como leídas»); con todo leído dice «Todo leído», sin botón y con el mismo alto. Ajustes con el ícono de tuerca (el ícono `ajustes` queda para los filtros). Íconos de los avisos en `colorTextoSecundario`; rojo solo en cancelada y bloqueo rechazado; latón solo en la estrella de calificar; la campana del estado vacío y la flecha de las acciones en gris. Hora de la derecha: hoy «17:00», ayer «Ayer», antes «15 dic» (con año solo si es otro). Avisos conserva los interruptores en tinta y presenta el permiso del teléfono solo cuando corresponde.
- Lista de espera usa un bloque de fecha con cifras Fraunces, separador punteado y dos acciones independientes del texto que anuncia el lector. Favoritas y Ver todas comparten la portada rectangular.
- Contraseña presenta requisitos en vivo con marca de cumplimiento y anuncio accesible cuando cambia cada requisito. Ayuda usa una lista abierta, con una única respuesta expandida y controles de al menos 52 puntos.

## 5. Logo

Archivos en `assets/marca/`:
- `logo-barberly-claro.svg` (tinta sobre fondo claro, corte rojo)
- `logo-barberly-oscuro.svg` (hueso sobre fondo oscuro, corte `#D9544F`)
- `icono-barberly.svg` (ícono de la app: "B" hueso sobre rojo, corte en latón)

Al crear la app (Fase 0, hoy en `barberly-movil`) se exportan desde aquí los PNG del ícono y del splash.

El texto está convertido a trazos, así que no depende de tener Fraunces instalada.

**Wordmark Barlis (D-79):** Fraunces 700 a 160 px, sin kerning, con los colores de arriba. El corte de 9° va entre "Bar" y "lis", y "lis" sube 7 px, como hacía "ly" en el wordmark anterior. Los archivos conservan su nombre (`logo-barberly-*.svg`) porque los nombres internos no cambian. En la app: `logo-claro|oscuro(@2x,@3x).png` (106 × 43 a 1x, recortado desde la B) y `splash-claro|oscuro.png` (800 × 216, centrado). El ícono de la B no cambia.

**Uso**
- Área libre alrededor: igual a la altura de la "B".
- Ancho mínimo del wordmark: 96 px. Por debajo de eso, usar el ícono.
- No cambiar el ángulo, el color ni el espacio del corte, y no agregar sombras ni degradados.
- El ícono es un borrador listo para probar. Para publicar en Play Store hay que adaptarlo al formato adaptativo de Android (primer plano y fondo por separado).

## 6. El corte en la app (máximo tres usos)

1. **Portada del detalle de barbería** (App 2.0, 56:192): el filo rojo sobre el corte de 9° de la portada. Antes iba bajo el saludo de Explorar, que en la App 2.0 ya no lo lleva.
2. **Confirmación de cita:** el corte se dibuja sobre el ticket de «Cita lista».
3. **Carga:** una línea diagonal que atraviesa el espacio mientras se espera.

**Variante para tarjetas con portada baja** (la cita destacada de Mis citas, portada de 120): en lugar del corte de 9°, un remate de unos 3° (18 de alto) al pie de la foto, del color de la superficie, sin filo rojo, para que la foto se vea casi completa. No cuenta entre los tres usos. El corte de 9° sigue siendo la firma en el resto.

La cámara del Asesor no usa el corte (D-127): su guía es un trazo claro que pasa a `colorExito`, y su único dorado es la barrita del paso activo.

«Analizando tu estilo» tampoco usa el corte (D-129): el latón (`colorAcento`) va solo en la línea que recorre la foto, los puntos del rostro y el paso en curso; el borde del óvalo es `colorBorde` y los pasos terminados llevan check en tinta. Sin brillos, halos, resplandor ni rojo. Con «reducir movimiento», la línea queda quieta.

Si se repite en más lugares pierde el efecto. Por eso no se colocan líneas decorativas rojas ni de latón bajo títulos, logos ni en esquinas de tarjetas (Bienvenida, Iniciar sesión, Editar perfil, Perfil ni acceso del panel).

## 6.1 Movimiento (D-26)

El movimiento es parte de la marca: rápido, preciso y con peso, como una navaja. Los valores viven en `src/tema/movimiento.ts` de la app.

| Token | Valor | Uso |
| --- | --- | --- |
| `duracionRapida` | 150 ms | Presionar, cambiar de estado un chip |
| `duracionBase` | 250 ms | Aparecer y desaparecer elementos, cambiar de paso |
| `duracionLenta` | 400 ms | Entrada de pantalla, expansión de la foto y dibujo del corte |
| `resorteSuave` | amortiguación 18, rigidez 180 | Hojas inferiores y tarjetas |
| `resorteFirme` | amortiguación 20, rigidez 320 | Botones y chips al presionar |
| `escalonado` | 40 ms entre elementos | Listas que entran en cascada |
| `pasosCascada` | 4 | Pasos como máximo de una cascada (D-142) |
| `opacidadAtenuada` | 0,45 | Lista anterior mientras llega la nueva (D-142) |
| `escalaPresionado`, `opacidadPresionado` | 0,97 · 0,10 | Tacto en Boton, Tarjeta, FilaOpcion y Chip |
| `perspectivaTicket`, `giroTicket` | 1000 · 75° | Posición inicial del ticket |
| `giroSello`, `escalaEntradaSello` | −8° · 1,4 | Sello RESERVADO |
| `escalaEntradaPortada` | 0,96 | Escala inicial del fundido alternativo |
| `duracionCifras` | 600 ms | Conteo ascendente de las tres cifras de Hoy |
| `duracionGiro` | 900 ms | Una vuelta del indicador de un botón en espera (D-140) |

- El corte de 9° se dibuja de izquierda a derecha en los tres usos de la sección 6.
- El ticket sube y gira de 75° a 0° con perspectiva 1000 y `resorteSuave`. Sigue el dibujo del corte durante `duracionLenta`. El sello RESERVADO cae de escala 1,4 a 1 en `duracionRapida`, girado −8°, con háptica de éxito al hacer contacto. El resplandor de latón es radial y estático.
- La portada de Explorar se expande desde la posición de la foto de origen. Al desplazar el detalle, la foto se mueve al 50 % de la velocidad del scroll y se estira al tirar hacia abajo. La cabecera compacta entra con un fundido. La opción `entradaPortada.modo` permite usar un fundido de escala 0,96 a 1.
- Boton, Tarjeta, FilaOpcion y Chip pasan a escala 0,97 y cambian de tono en `duracionRapida`. Conservan la respuesta háptica al pulsar.
- Las cifras de Hoy cuentan desde cero durante `duracionCifras`. Una cita elegible vibra al cruzar 72 puntos hacia cualquier lado y ejecuta la acción al soltarla.
- Las entradas generales desvanecen y suben 8 px. Reanimated mueve y funde las superficies mediante transformaciones y opacidad.
- **Carga de pantallas:** esqueletos con un brillo suave en lugar de spinners.
- **Cascada (D-142):** solo en la primera carga de una lista y con `pasosCascada` pasos como máximo; los demás entran con el último. Al deslizar o filtrar, las tarjetas aparecen sin retraso.
- **Lista que se actualiza (D-142):** al filtrar o buscar, la anterior queda con `opacidadAtenuada` y sin poder tocarse hasta que llega la nueva, que empieza arriba.
- **Entre pantallas del cliente (D-142):** un solo movimiento, `slide_from_right`. El detalle de barbería usa su fundido: entra en 240 ms y sale en `duracionRapida`.
- **Sin destellos entre pantallas (D-142, T10.318):** la navegación usa los tokens de la app (`ThemeProvider` con fondo `colorFondo`, tarjeta `colorSuperficie`, texto `colorTinta`, borde `colorBorde`, primario `colorPrimario` y aviso `colorAviso`) y la ventana de Android, `colorFondo`; los dos cambian al cambiar de modo. En las pestañas, la que sale queda opaca y la que entra aparece encima en `duracionRapida`; con reducir movimiento el cambio es directo. Un modal no transparente fija su `backdropColor`.
- **Cerrar una hoja (D-142):** se arrastra hacia abajo desde la zona del asa, de 44 puntos de alto. La hoja sigue al dedo, se cierra al pasar 100 puntos o con un tirón, y vuelve con `resorteSuave` si se suelta antes. Mientras guarda no se cierra. Con reducir movimiento vuelve sin rebote.
- **Botón en espera (D-140):** al instante muestra un indicador giratorio pequeño del color del texto y la acción en curso («Guardando…», «Reservando…»), sin pulso de opacidad y sin cambiar de ancho ni de alto. Sin un texto propio conserva el suyo con el indicador. Con reducir movimiento el indicador queda quieto. El lector de pantalla lo anuncia una vez.
- **Área táctil (D-140):** fija y sobre todo el botón; la escala de `escalaPresionado` se aplica solo a lo que se ve.
- **Accesibilidad.** Con reducir movimiento activo, se muestra directamente el estado final. El tono al tocar cambia de inmediato y las vibraciones se mantienen.

## 7. Voz y textos

Tuteo, frases cortas, tono cercano y sin exceso de confianza.
- Acciones: "Reservar cita", "Elige tu barbero", "Confirmar cita". "Reserva tu corte" queda como lema de la Bienvenida.
- Estados vacíos: "Aún no tienes citas. Reserva la primera."
- Errores: "No pudimos guardar tu cita. Intenta de nuevo."
- Evitar: signos de exclamación seguidos, jerga forzada, mayúsculas sostenidas en títulos.
- Hasta definir el nombre del asesor con IA, llamarlo "Asesor de estilo".

## 8. Qué evitar (para que no se vea genérica)

- Degradados morados o azul-violeta, y tarjetas todas iguales con sombra.
- Tijera y peine cruzados como logo o como ícono.
- Más de un color de acento fuerte por pantalla.
- Pantallas llenas de cuadros: alternar tarjetas con zonas abiertas sobre el fondo.
- Texto en latón claro sobre fondo claro.

## 9. Diseño en Figma

Las pantallas viven en [Barberly App Móvil](https://www.figma.com/design/r8GKmXYO7AVhJBvdBqq992). Ahí están estos tokens como variables, con modos Claro y Oscuro, y los estilos de texto. Si cambia un valor, se cambia en este documento y en Figma.

- Filas del lienzo: Cliente y Acceso, Barbero, Propietario.
- Marco "Componentes": piezas reutilizables, con nombres en español.
- La estructura de las pantallas sale de `docs/DERCAS.md` §10.5. Si difiere de este documento, gana el DERCAS.

Se descartó Stitch: no ofrece Fraunces y reescribe los colores al generar.

## 10. Panel web

El panel del propietario (D-10) usa los mismos tokens, fuentes y voz que la app, como variables CSS. Sus pantallas se diseñan para escritorio (menú lateral, tablas y gráficos) en una fila nueva del lienzo de Figma, "Panel web"; mientras no exista, los nodos de la fila Propietario son la referencia de contenido (ver Huecos en `docs/pantallas.md`).

- **Acceso del panel (D-147, E4D.BN; ampliado en D-151, E4D.BS):** Iniciar sesión, Crear cuenta, Verificar correo y Registrar barbería comparten `MarcoAcceso` dividido (formulario a la izquierda y `foto-portada.webp` a la derecha desde 1024 px, fija al desplazar en `100dvh`; por debajo, franja superior baja sin texto y sin desplazamiento horizontal a 360 px; en Registrar barbería se marca el paso 2 de los 4). Las demás pantallas de `MarcoAcceso` conservan el marco simple sin cambios. En el modo dividido, la tarjeta y el botón de Google usan `colorBordeSecundario` (`#A89F8E` en claro, `#5C574E` en oscuro) y `CasillaTerminos` sin marcar usa borde `colorTextoSecundario` (conservando error y foco); el velo sobre la foto garantiza contraste ≥ 4,5 para el texto editorial (sin repetir logo ni subtítulo); solo la imagen y el velo llevan `aria-hidden` y la versión no visible del contenido editorial usa `display: none`. La tarjeta sube 8 px y aparece en `duracionLenta` con `curvaSalida` mientras la foto se funde (con reducir movimiento, solo fundido en `duracionRapida`). El botón en espera usa indicador pequeño del color del texto (quieto con reducir movimiento) y conserva tamaño y color (D-140, D-141). Prohibidos degradados en el botón rojo, doble marco, brillos y latón fuera del rótulo «Panel para barberías».
- **Campos base, avisos y correos (D-151, E4D.BS):** los campos base del panel (`Input`, `Textarea`, `Select`) usan borde `colorBordeSecundario`, foco en tinta (`colorTinta`, nunca rojo; el rojo queda exclusivamente para errores `aria-invalid`) y autocompletado del navegador en `colorSuperficie` y `colorTinta` en claro y oscuro. `AvisoExito` usa `colorExito` (verde) y los avisos de espera (`429`) usan `colorAviso`. Los ejemplos de teléfono en panel y app usan `09XXXXXXXX`. En Equipo, «Yo también atiendo clientes» lleva borde `colorBordeSecundario`. Los correos de cuenta comparten la paleta (`#F4EFE6`, `#FBF8F2`, `#1B1A17`, `#9E2A2B`, `#B08D57`), ancho máximo 520 px legible a 320 px, franja superior de barbería y logo PNG 2× adjunto en línea (`cid:logo-barlis`).
