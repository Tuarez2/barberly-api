// Esquemas de agenda: T4.2 (GET /barberias/:id/agenda, AGE-01 a AGE-03, AGE-11) y T4.4 (bloqueos,
// AGE-08, AGE-09). La validacion vive en el contrato comun (la app y el panel usan los mismos).
import {
  esquemaRespuestaAgenda,
  esquemaRespuestaBloqueo,
  esquemaRespuestaBloqueos,
} from '../../compartido/contrato';

export {
  esquemaConsultaAgenda,
  esquemaConsultaBloqueos,
  esquemaCrearBloqueo,
} from '../../compartido/contrato';
export type {
  Agenda,
  Bloqueo,
  CitaAgenda,
  ConsultaAgenda,
  ConsultaBloqueos,
  CrearBloqueo,
  DiaAgenda,
  HuecoAgenda,
  RespuestaAgenda,
  RespuestaBloqueo,
  RespuestaBloqueos,
} from '../../compartido/contrato';

// Solo para la documentacion OpenAPI.
export const esquemaRespuestaAgendaDoc = esquemaRespuestaAgenda.meta({ id: 'RespuestaAgenda' });
export const esquemaRespuestaBloqueoDoc = esquemaRespuestaBloqueo.meta({ id: 'RespuestaBloqueo' });
export const esquemaRespuestaBloqueosDoc = esquemaRespuestaBloqueos.meta({
  id: 'RespuestaBloqueos',
});
