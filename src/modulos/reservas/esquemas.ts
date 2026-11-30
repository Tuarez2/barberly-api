// Esquemas de reservas: T3.2 (disponibilidad, RES-03, RES-04), T3.3 (POST /citas, RES-06) y T3.4
// (GET /citas/mias y GET /citas/:id, RES-07 a RES-09) y T3.5 (PATCH /citas/:id/cancelar, RES-10).
// La validacion vive en el contrato comun (la app usa los mismos).
import {
  esquemaCancelarCita,
  esquemaCrearCita,
  esquemaRespuestaCita,
  esquemaRespuestaDetalleCita,
  esquemaRespuestaDiasDisponibles,
  esquemaRespuestaDisponibilidad,
  esquemaRespuestaMisCitas,
} from '../../compartido/contrato';

export {
  esquemaCancelarCita,
  esquemaConsultaDiasDisponibles,
  esquemaConsultaDisponibilidad,
  esquemaConsultaMisCitas,
  esquemaCrearCita,
} from '../../compartido/contrato';
export type {
  Cita,
  CitaPersonal,
  CitaResumida,
  ClienteCita,
  ConsultaMisCitas,
  ConsultaDiasDisponibles,
  ConsultaDisponibilidad,
  DetalleCita,
  DiaDisponible,
  Disponibilidad,
  EntradaCancelarCita,
  EntradaCrearCita,
  HorarioDisponible,
  RespuestaCita,
  RespuestaDetalleCita,
  RespuestaDiasDisponibles,
  RespuestaDisponibilidad,
  RespuestaMisCitas,
} from '../../compartido/contrato';

// Solo para la documentacion OpenAPI.
export const esquemaRespuestaDisponibilidadDoc = esquemaRespuestaDisponibilidad.meta({
  id: 'RespuestaDisponibilidad',
});
export const esquemaRespuestaDiasDisponiblesDoc = esquemaRespuestaDiasDisponibles.meta({
  id: 'RespuestaDiasDisponibles',
});
export const esquemaCrearCitaDoc = esquemaCrearCita.meta({ id: 'EntradaCrearCita' });
export const esquemaRespuestaCitaDoc = esquemaRespuestaCita.meta({ id: 'RespuestaCita' });
export const esquemaRespuestaDetalleCitaDoc = esquemaRespuestaDetalleCita.meta({
  id: 'RespuestaDetalleCita',
});
export const esquemaRespuestaMisCitasDoc = esquemaRespuestaMisCitas.meta({
  id: 'RespuestaMisCitas',
});
export const esquemaCancelarCitaDoc = esquemaCancelarCita.meta({ id: 'EntradaCancelarCita' });
