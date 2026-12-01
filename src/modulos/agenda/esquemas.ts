// Esquemas de agenda: T4.2 (GET /barberias/:id/agenda, AGE-01 a AGE-03, AGE-11), T4.4 (bloqueos,
// AGE-08, AGE-09) y T4.3 (PATCH /citas/:id/estado, AGE-05, AGE-13, PAG-01). La validacion vive en
// el contrato comun (la app y el panel usan los mismos).
import {
  esquemaCambiarEstadoCita,
  esquemaRespuestaAgenda,
  esquemaRespuestaBloqueo,
  esquemaRespuestaBloqueos,
  esquemaRespuestaCitaPersonal,
} from '../../compartido/contrato';

export {
  esquemaCambiarEstadoCita,
  esquemaConsultaAgenda,
  esquemaConsultaBloqueos,
  esquemaCrearBloqueo,
} from '../../compartido/contrato';
export type {
  Agenda,
  Bloqueo,
  CitaAgenda,
  CitaPersonal,
  ConsultaAgenda,
  ConsultaBloqueos,
  CrearBloqueo,
  DiaAgenda,
  EntradaCambiarEstadoCita,
  HuecoAgenda,
  RespuestaAgenda,
  RespuestaBloqueo,
  RespuestaBloqueos,
  RespuestaCitaPersonal,
} from '../../compartido/contrato';

// Solo para la documentacion OpenAPI.
export const esquemaRespuestaAgendaDoc = esquemaRespuestaAgenda.meta({ id: 'RespuestaAgenda' });
export const esquemaRespuestaBloqueoDoc = esquemaRespuestaBloqueo.meta({ id: 'RespuestaBloqueo' });
export const esquemaRespuestaBloqueosDoc = esquemaRespuestaBloqueos.meta({
  id: 'RespuestaBloqueos',
});
export const esquemaCambiarEstadoCitaDoc = esquemaCambiarEstadoCita.meta({
  id: 'EntradaCambiarEstadoCita',
});
export const esquemaRespuestaCitaPersonalDoc = esquemaRespuestaCitaPersonal.meta({
  id: 'RespuestaCitaPersonal',
});
