# Módulo asesor

Asesor de estilo por IA (T5.1, D-23). Especificación: `docs/especificaciones/asesor.md`.

## Endpoints

| Método | Ruta                                  | Rol | Éxito | Errores                                                             | Tarea |
| ------ | ------------------------------------- | --- | ----- | ------------------------------------------------------------------- | ----- |
| PUT    | /api/v1/usuarios/yo/consentimiento-ia | Pub | 200   | DATOS_INVALIDOS 422, AUTENTICACION_REQUERIDA 401, TOKEN_VENCIDO 401 | T5.2  |

Las rutas viven en `rutas.ts` de este módulo y se montan en `/usuarios` junto a las de `autenticacion` y `notificaciones` (no se pisan).

### PUT /usuarios/yo/consentimiento-ia (IA-01, RN-28)

Cuerpo sin campos extra: `{ "consentimiento": true }`. Cualquier usuario autenticado (D-31).

- `true` guarda `consentimientoIaEn` con la hora de ahora; si ya había fecha, la conserva.
- `false` pone `consentimientoIaEn` en null (también si no lo había dado).
- Respuesta: `200 { "datos": { "consentimientoIaEn": "2026-11-26T15:00:00.000Z" } }` o con `null`. `GET /usuarios/yo` devuelve el mismo valor.
- Auditoría: cada cambio crea un `RegistroAuditoria` sin barbería, con `tipoEntidad` `Usuario`, `actorId` y `entidadId` del usuario, `antes` y `despues` con `consentimientoIaEn`, y `accion` `CONSENTIMIENTO_IA_DADO` o `CONSENTIMIENTO_IA_RETIRADO`. Repetir el mismo valor no cambia nada ni se audita.
- Se hace en una transacción que bloquea la fila del usuario, para que dos peticiones a la vez no auditen dos veces.
