// Esquemas de agenda: T4.2 (GET /barberias/:id/agenda, AGE-01 a AGE-03, AGE-11), T4.4 (bloqueos,
// AGE-08, AGE-09), T4.3 (PATCH /citas/:id/estado, AGE-05, AGE-13, PAG-01) y la ficha de estilo
// (GET /citas/:id/ficha-estilo, AGE-12, D-38). La validacion vive en el contrato comun (la app y el
// panel usan los mismos).
import {
  esquemaCambiarEstadoCita,
  esquemaRespuestaAgenda,
  esquemaRespuestaBloqueo,
  esquemaRespuestaBloqueos,
  esquemaRespuestaCitaPersonal,
  esquemaRespuestaFichaEstilo,
} from '../../compartido/contrato';

export {
  esquemaCambiarEstadoCita,
  esquemaConsultaAgenda,
  esquemaConsultaBloqueos,
  esquemaCrearBloqueo,
  esquemaEditarBloqueo,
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
  EditarBloqueo,
  EntradaCambiarEstadoCita,
  FichaEstilo,
  HuecoAgenda,
  JornadaAgenda,
  RespuestaAgenda,
  RespuestaBloqueo,
  RespuestaBloqueos,
  RespuestaCitaPersonal,
  RespuestaFichaEstilo,
  UltimoServicio,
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
export const esquemaRespuestaFichaEstiloDoc = esquemaRespuestaFichaEstilo.meta({
  id: 'RespuestaFichaEstilo',
});
