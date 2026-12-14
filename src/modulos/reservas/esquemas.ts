// Esquemas de reservas: T3.2 (disponibilidad, RES-03, RES-04), T3.3 (POST /citas, RES-06) y T3.4
// (GET /citas/mias y GET /citas/:id, RES-07 a RES-09) y T3.5 (PATCH /citas/:id/cancelar, RES-10).
// La validacion vive en el contrato comun (la app usa los mismos). T4.11: foto de referencia.
import { z } from 'zod';

import {
  esquemaCambiarServicioCita,
  esquemaCancelarCita,
  esquemaCrearCita,
  esquemaReprogramarCita,
  esquemaRespuestaCita,
  esquemaRespuestaCitaConFoto,
  esquemaRespuestaDetalleCita,
  esquemaRespuestaDiasDisponibles,
  esquemaRespuestaDisponibilidad,
  esquemaRespuestaMisCitas,
} from '../../compartido/contrato';

export {
  esquemaCambiarServicioCita,
  esquemaCancelarCita,
  esquemaConsultaDiasDisponibles,
  esquemaConsultaDisponibilidad,
  esquemaConsultaMisCitas,
  esquemaCrearCita,
  esquemaReprogramarCita,
} from '../../compartido/contrato';
export type {
  Cita,
  CitaConFoto,
  CitaPersonal,
  CitaResumida,
  ClienteCita,
  ConsultaMisCitas,
  ConsultaDiasDisponibles,
  ConsultaDisponibilidad,
  DetalleCita,
  DiaDisponible,
  Disponibilidad,
  EntradaCambiarServicioCita,
  EntradaCancelarCita,
  EntradaCrearCita,
  EntradaReprogramarCita,
  HorarioDisponible,
  RespuestaCita,
  RespuestaCitaConFoto,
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
export const esquemaRespuestaCitaConFotoDoc = esquemaRespuestaCitaConFoto.meta({
  id: 'RespuestaCitaConFoto',
});
export const esquemaRespuestaDetalleCitaDoc = esquemaRespuestaDetalleCita.meta({
  id: 'RespuestaDetalleCita',
});
export const esquemaRespuestaMisCitasDoc = esquemaRespuestaMisCitas.meta({
  id: 'RespuestaMisCitas',
});
export const esquemaCancelarCitaDoc = esquemaCancelarCita.meta({ id: 'EntradaCancelarCita' });
export const esquemaReprogramarCitaDoc = esquemaReprogramarCita.meta({
  id: 'EntradaReprogramarCita',
});
export const esquemaCambiarServicioCitaDoc = esquemaCambiarServicioCita.meta({
  id: 'EntradaCambiarServicioCita',
});

// PUT /citas/{id}/foto-referencia (T4.11): multipart con un solo archivo `imagen`.
export const esquemaEntradaFotoReferencia = z
  .strictObject({
    imagen: z.string().meta({
      format: 'binary',
      description:
        'Foto de referencia del corte, JPEG o PNG por contenido, hasta 5 MB. Se guarda como JPEG de 1024 px en el lado mayor, calidad 80 y sin metadatos.',
    }),
  })
  .meta({ id: 'EntradaFotoReferencia' });
