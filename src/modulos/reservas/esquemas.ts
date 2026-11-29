// Esquemas de reservas: T3.2 (disponibilidad, RES-03, RES-04), T3.3 (POST /citas, RES-06) y T3.4
// (GET /citas/mias y GET /citas/:id, RES-07 a RES-09).
// La validacion vive en el contrato comun (la app usa los mismos).
import {
  esquemaCrearCita,
  esquemaRespuestaCita,
  esquemaRespuestaDiasDisponibles,
  esquemaRespuestaDisponibilidad,
  esquemaRespuestaMisCitas,
} from '../../compartido/contrato';

export {
  esquemaConsultaDiasDisponibles,
  esquemaConsultaDisponibilidad,
  esquemaConsultaMisCitas,
  esquemaCrearCita,
} from '../../compartido/contrato';
export type {
  Cita,
  CitaResumida,
  ConsultaMisCitas,
  ConsultaDiasDisponibles,
  ConsultaDisponibilidad,
  DiaDisponible,
  Disponibilidad,
  EntradaCrearCita,
  HorarioDisponible,
  RespuestaCita,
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
export const esquemaRespuestaMisCitasDoc = esquemaRespuestaMisCitas.meta({
  id: 'RespuestaMisCitas',
});
