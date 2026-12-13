// Esquemas del modulo de resenas (E4B.F, D-57, RN-RES-A a RN-RES-C).
import { z } from 'zod';

import {
  esquemaCrearResena,
  esquemaEditarResena,
  esquemaReportarResena,
  esquemaRespuestaReporteResena,
  esquemaRespuestaResena,
  esquemaRespuestaResenas,
  LIMITE_RESENAS_DEFECTO,
  LIMITE_RESENAS_MAXIMO,
} from '../../compartido/contrato';

export { esquemaCrearResena, esquemaEditarResena, esquemaReportarResena };
export type {
  EntradaCrearResena,
  EntradaEditarResena,
  EntradaReportarResena,
  ReporteResena,
  Resena,
  RespuestaReporteResena,
  RespuestaResena,
  RespuestaResenas,
} from '../../compartido/contrato';

const enteroPositivo = (campo: string, defecto: number, maximo?: number) =>
  z.preprocess(
    (valor) => (valor === undefined || valor === '' ? defecto : valor),
    z
      .union([z.number(), z.string().regex(/^\d+$/, `${campo} debe ser un entero positivo`)], {
        error: `${campo} debe ser un entero positivo`,
      })
      .transform((valor) => Number(valor))
      .pipe(
        maximo === undefined
          ? z.number().int().min(1, `${campo} debe ser al menos 1`)
          : z
              .number()
              .int()
              .min(1, `${campo} debe ser al menos 1`)
              .max(maximo, `${campo} no puede ser mayor que ${maximo}`),
      ),
  );

const calificacionOpcional = z.preprocess(
  (valor) => (valor === undefined || valor === '' ? undefined : valor),
  z
    .union([z.number(), z.string().regex(/^\d+$/, 'calificacion debe ser un entero entre 1 y 5')], {
      error: 'calificacion debe ser un entero entre 1 y 5',
    })
    .transform((valor) => Number(valor))
    .pipe(
      z
        .number()
        .int('calificacion debe ser un entero entre 1 y 5')
        .min(1, 'calificacion debe estar entre 1 y 5')
        .max(5, 'calificacion debe estar entre 1 y 5'),
    )
    .optional(),
);

const barberoIdOpcional = z.preprocess(
  (valor) => (valor === undefined || valor === '' ? undefined : valor),
  z.uuid({ error: 'barberoId debe ser un identificador válido' }).optional(),
);

export const esquemaConsultaResenas = z.strictObject(
  {
    pagina: enteroPositivo('pagina', 1),
    limite: enteroPositivo('limite', LIMITE_RESENAS_DEFECTO, LIMITE_RESENAS_MAXIMO),
    barberoId: barberoIdOpcional,
    calificacion: calificacionOpcional,
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los parámetros de la consulta',
  },
);

export type ConsultaResenas = z.infer<typeof esquemaConsultaResenas>;

// Solo para documentacion OpenAPI.
export const esquemaCrearResenaDoc = esquemaCrearResena.meta({ id: 'EntradaCrearResena' });
export const esquemaEditarResenaDoc = esquemaEditarResena.meta({ id: 'EntradaEditarResena' });
export const esquemaReportarResenaDoc = esquemaReportarResena.meta({ id: 'EntradaReportarResena' });
export const esquemaRespuestaResenaDoc = esquemaRespuestaResena.meta({ id: 'RespuestaResena' });
export const esquemaRespuestaResenasDoc = esquemaRespuestaResenas.meta({ id: 'RespuestaResenas' });
export const esquemaRespuestaReporteResenaDoc = esquemaRespuestaReporteResena.meta({
  id: 'RespuestaReporteResena',
});
