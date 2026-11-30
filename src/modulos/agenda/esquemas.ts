// Esquemas de agenda: T4.2 (GET /barberias/:id/agenda, AGE-01 a AGE-03, AGE-11). La validacion vive
// en el contrato comun (la app y el panel usan los mismos).
import { esquemaRespuestaAgenda } from '../../compartido/contrato';

export { esquemaConsultaAgenda } from '../../compartido/contrato';
export type {
  Agenda,
  Bloqueo,
  CitaAgenda,
  ConsultaAgenda,
  DiaAgenda,
  HuecoAgenda,
  RespuestaAgenda,
} from '../../compartido/contrato';

// Solo para la documentacion OpenAPI.
export const esquemaRespuestaAgendaDoc = esquemaRespuestaAgenda.meta({ id: 'RespuestaAgenda' });
