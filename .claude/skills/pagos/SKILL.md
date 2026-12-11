---
name: pagos
description: "Reglas de pagos y anticipos en la API: interfaz PasarelaPagos, modo de prueba, webhooks idempotentes y reembolsos. Usar al tocar src/modulos/pagos/ o src/compartido/pasarelas/. No usar para el pago registrado en el local sin pasarela si no toca la pasarela."
user-invocable: false
---

# Pagos (D-24)

- Interfaz `PasarelaPagos` en `src/compartido/pasarelas/`, con las implementaciones que fije la versión vigente de D-24 en `docs/decisiones.md` y una `PasarelaSimulada` para las pruebas y la demo.
- Solo modo de prueba: nunca credenciales de producción ni cobros reales. Nunca pasan datos de tarjeta por Barberly.
- Webhooks: verifica la firma, registra el pago una sola vez por `referenciaPasarela` y recién entonces confirma la cita (SEG-16). Prueba el webhook repetido.
- Dinero con `Decimal` y dos decimales (RN-PAG-A); completar la cita y guardar su pago en la misma transacción (RN-PAG-B).
- Credenciales de cada barbería cifradas y nunca devueltas completas; claves en variables de entorno validadas en `configuracion.ts` (nunca leas `.env`).
- Antes del push, revisión de `revisor-seguridad`.
