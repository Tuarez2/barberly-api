// Rutas de agenda para OpenAPI (§10.7). T4.2: GET /barberias/{id}/agenda (AGE-01 a AGE-03, AGE-11).
import { z } from 'zod';

import type { RegistrarDocumentacion } from '../../compartido/documentacion';
import { respuestaError, SEGURIDAD_BEARER } from '../../compartido/documentacion';
import { esquemaConsultaAgenda, esquemaRespuestaAgendaDoc } from './esquemas';

const parametrosBarberia = z.object({
  id: z.string().meta({ description: 'Id de la barbería (UUID); otro texto responde 404' }),
});

export const registrarAgenda: RegistrarDocumentacion = (registro) => {
  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/agenda',
    tags: ['agenda'],
    summary: 'Agenda diaria o de un rango (AGE-01 a AGE-03, AGE-11)',
    description:
      'Barbero y propietario con membresía ACTIVO en la barbería (D-18). `fecha`, o `desde` y `hasta` (fechas locales AAAA-MM-DD de la `zonaHoraria` de la barbería, inclusivas, máximo 31 días). Propietario: cualquier barbero de su barbería con `barberoId`, sin él todos. Barbero: solo su propia agenda; sin `barberoId` se toma la suya (con huecos) y otro `barberoId` responde NO_ENCONTRADO (D-41). Un día por fecha: `citas` en todos los estados por `iniciaEn` ascendente (`totalCitas` no cuenta CANCELADA), `bloqueos` que tocan el día (también los de toda la barbería, `barberoId` nulo) y `huecos`, solo con un barbero consultado (si no, nulo): su jornada menos pausas, citas activas y bloqueos. `<citaAgenda>`: `{ id, estado, iniciaEn, terminaEn, pendienteDeCierre, cliente: { nombre, telefono }, servicio, barbero }`; `pendienteDeCierre` = CONFIRMADA y `terminaEn` + 24 h ≤ ahora (RN-20; el estado no cambia). Solo lee.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBarberia, query: esquemaConsultaAgenda },
    responses: {
      200: {
        description: 'Un día por fecha del rango',
        content: { 'application/json': { schema: esquemaRespuestaAgendaDoc } },
      },
      401: respuestaError(
        'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)',
      ),
      404: respuestaError(
        'NO_ENCONTRADO: barbería inexistente, id que no es UUID o sin membresía ACTIVO del usuario (también un cliente con citas en ella, D-18); `barberoId` de otra barbería o inexistente; para el barbero, `barberoId` de un compañero (D-41)',
      ),
      422: respuestaError(
        'DATOS_INVALIDOS: ni `fecha` ni rango, `fecha` junto con `desde` o `hasta`, solo uno de `desde` y `hasta`, `hasta` anterior a `desde`, más de 31 días, fechas que no son AAAA-MM-DD o no existen, `barberoId` que no es UUID o parámetro desconocido',
      ),
    },
  });
};
