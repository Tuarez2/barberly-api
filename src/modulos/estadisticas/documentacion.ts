// Rutas de estadisticas para OpenAPI (§10.7, E5.C, D-85).
import { z } from 'zod';

import {
  esquemaConsultaEstadisticas,
  esquemaRespuestaDemandaEstadisticas,
  esquemaRespuestaEstadisticas,
} from '../../compartido/contrato';
import type { RegistrarDocumentacion } from '../../compartido/documentacion';
import { respuestaError, SEGURIDAD_BEARER } from '../../compartido/documentacion';

const parametroId = z.object({ id: z.uuid() });

// Funcion (no constante): documentacion.ts importa este modulo antes de definir respuestaError.
const erroresComunes = () => ({
  401: respuestaError('AUTENTICACION_REQUERIDA o TOKEN_VENCIDO'),
  403: respuestaError('ACCESO_DENEGADO: solo el propietario de la barbería'),
  404: respuestaError('NO_ENCONTRADO: barbería inexistente o ajena, o barberoId de otra barbería'),
  422: respuestaError(
    'DATOS_INVALIDOS: periodo desconocido, rango sin desde/hasta, hasta antes de desde, más de 366 días o parámetro extra',
  ),
});

export const registrarEstadisticas: RegistrarDocumentacion = (registro) => {
  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/estadisticas',
    tags: ['estadisticas'],
    summary: 'Tarjetas e ingresos del periodo (EST-01 a EST-03, HU-EST-01, D-85)',
    description:
      'Solo PROPIETARIO. Periodo en la zona horaria de la barbería (RN-38): hoy, semana (desde el lunes), mes (desde el día 1) o rango (desde/hasta, máximo 366 días), comparado con el periodo anterior (RN-EST-A). Ingresos según RN-37 (pagos APROBADO: FINAL siempre; ANTICIPO solo de citas COMPLETADA, CANCELADA o AUSENTE), por barbero, por día local y por método; citas = COMPLETADA; ticket = ingresos de COMPLETADA / COMPLETADA; ocupación = minutos reservados / disponibles (RN-EST-B). `barberoId` filtra todo.',
    security: SEGURIDAD_BEARER,
    request: { params: parametroId, query: esquemaConsultaEstadisticas },
    responses: {
      200: {
        description: 'Estadísticas del periodo y del periodo anterior',
        content: { 'application/json': { schema: esquemaRespuestaEstadisticas } },
      },
      ...erroresComunes(),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/estadisticas/demanda',
    tags: ['estadisticas'],
    summary:
      'Ocupación, mapa de calor, cancelaciones, servicios y asesor (EST-04 a EST-06, HU-EST-02, D-85)',
    description:
      'Solo PROPIETARIO; funcionalidad ESTADISTICAS_AVANZADAS (hoy siempre disponible). Ocupación total y por barbero (RN-EST-B); mapa de calor de citas reservadas por día ISO (1 = lunes) y hora local; cancelaciones por cliente, personal o sistema (anticipo vencido) y ausencias; top 5 de servicios por citas COMPLETADA y por ingresos (RN-37); consultas del asesor de la barbería o que terminaron en una cita suya, con reserva (cita no cancelada) y top 5 de cortes recomendados. `barberoId` filtra todo salvo el asesor.',
    security: SEGURIDAD_BEARER,
    request: { params: parametroId, query: esquemaConsultaEstadisticas },
    responses: {
      200: {
        description: 'Demanda del periodo',
        content: { 'application/json': { schema: esquemaRespuestaDemandaEstadisticas } },
      },
      ...erroresComunes(),
    },
  });

  registro.registerPath({
    method: 'get',
    path: '/barberias/{id}/estadisticas/exportar',
    tags: ['estadisticas'],
    summary: 'Reporte CSV del periodo (EST-08, HU-EST-03, RN-EST-D, D-85)',
    description:
      'Solo PROPIETARIO; funcionalidad REPORTES (hoy siempre disponible). `text/csv; charset=utf-8` con BOM UTF-8, CRLF y columnas `seccion,concepto,valor`, con los mismos valores que /estadisticas y /demanda. Solo agregados: nombres de barberos y servicios, nunca de clientes ni teléfonos. Toda celda de texto que empiece con =, +, -, @, tabulación o retorno de carro lleva un apóstrofo delante; los números y el dinero no. Descarga `estadisticas-<desde>-<hasta>.csv`, sin caché.',
    security: SEGURIDAD_BEARER,
    request: { params: parametroId, query: esquemaConsultaEstadisticas },
    responses: {
      200: {
        description: 'CSV del periodo',
        content: { 'text/csv': { schema: z.string() } },
      },
      ...erroresComunes(),
    },
  });
};
