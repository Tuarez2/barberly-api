# Suscripción de barberías

D-94 a D-98 sustituyen la definición anterior de planes y pasarela de suscripción en D-24 y D-28.

- La base guarda vencimientos UTC y evalúa el estado efectivo tanto en los accesos como en la tarea periódica. La tarea audita transiciones y emite avisos a propietarios activos en la misma transacción.
- `GET /barberias/:id/suscripcion` devuelve el plan, estado, vencimientos, funcionalidades, precios y perfiles que cuentan para el límite. `POST /barberias/:id/suscripcion/pago` prepara una operación simulada con plan y selección opcional de perfiles. Ambas requieren al propietario de la barbería.
- La página firmada `GET/POST /suscripcion/prueba` confirma el pago de prueba asociado a una orden con vencimiento. El POST revalida modo, orden, titular y selección en la transacción. Una orden confirmada se procesa una sola vez.
- `PLAN_PRO_REQUERIDO` (403) indica el acceso a una función exclusiva. `LIMITE_BARBEROS` (409) indica que una nueva activación excede el límite. Una selección inválida devuelve `DATOS_INVALIDOS` (422).
- Estadísticas básicas usa el mes actual con solo citas e ingresos. Los informes, comparaciones, filtros avanzados y demás agregados quedan en Pro.
- SUSPENDIDA mantiene la apariencia del cierre D-83 y conserva la consulta y operación de citas existentes, las devoluciones y la activación. Las citas existentes siguen recibiendo sus recordatorios.
- El aviso de descenso con anticipo por riesgo se emite al cambiar de Pro a Básico y se muestra en Reglas y anticipo mientras siga configurado ese alcance.
- Cuando el cobro está desactivado, el propietario puede compartir los IDs de su selección de barberos con el administrador para el cambio manual.
- El comando de servidor exige motivo e identidad del operador. La fecha `--hasta YYYY-MM-DD` incluye el día completo en la zona horaria de la barbería. Un período pagado vigente se conserva al cambiar el plan por comando.

La página del simulador usa la misma plantilla visual que el anticipo de prueba.
