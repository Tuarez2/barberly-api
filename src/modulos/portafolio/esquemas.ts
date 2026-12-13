import { z } from 'zod';

import {
  esquemaAnalisisFotoPortafolio,
  esquemaCodigoEstiloCorte,
  esquemaConsultaPortafolio,
  esquemaFotoPortafolio,
  esquemaRespuestaAnalisisFotoPortafolio,
  esquemaRespuestaFotoPortafolio,
  esquemaRespuestaPortafolio,
} from '../../compartido/contrato';

export {
  esquemaAnalisisFotoPortafolio,
  esquemaConsultaPortafolio,
  esquemaFotoPortafolio,
  esquemaRespuestaAnalisisFotoPortafolio,
  esquemaRespuestaFotoPortafolio,
  esquemaRespuestaPortafolio,
  LIMITE_PORTAFOLIO_DEFECTO,
  LIMITE_PORTAFOLIO_MAXIMO,
  MAXIMO_FOTOS_PORTAFOLIO,
  type AnalisisFotoPortafolio,
  type ConsultaPortafolio,
  type FotoPortafolio,
  type RespuestaAnalisisFotoPortafolio,
  type RespuestaFotoPortafolio,
  type RespuestaPortafolio,
} from '../../compartido/contrato';

const SIN_CONTROL = /^[^\p{Cc}\p{Cf}]*$/u;

// Campos del multipart de POST /barberias/:id/barberos/:perfilId/portafolio (D-74).
// consentimiento solo admite el texto exacto "true" (sin espacios ni mayusculas).
export const esquemaSubidaPortafolio = z.strictObject(
  {
    estilo: esquemaCodigoEstiloCorte,
    descripcion: z
      .string({ error: 'La descripción debe ser texto' })
      .trim()
      .max(120, 'La descripción debe tener como máximo 120 caracteres')
      .regex(SIN_CONTROL, 'La descripción no puede tener caracteres de control')
      .transform((texto) => (texto === '' ? null : texto))
      .optional(),
    consentimiento: z.literal('true', {
      error: 'Debes confirmar el permiso de la persona para publicar esta foto',
    }),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los datos enviados',
  },
);

export type EntradaSubidaPortafolio = z.infer<typeof esquemaSubidaPortafolio>;

export const esquemaConsultaPortafolioDoc = esquemaConsultaPortafolio.meta({
  id: 'ConsultaPortafolio',
});
export const esquemaFotoPortafolioDoc = esquemaFotoPortafolio.meta({
  id: 'FotoPortafolio',
});
export const esquemaRespuestaFotoPortafolioDoc = esquemaRespuestaFotoPortafolio.meta({
  id: 'RespuestaFotoPortafolio',
});
export const esquemaRespuestaPortafolioDoc = esquemaRespuestaPortafolio.meta({
  id: 'RespuestaPortafolio',
});
export const esquemaAnalisisFotoPortafolioDoc = esquemaAnalisisFotoPortafolio.meta({
  id: 'AnalisisFotoPortafolio',
});
export const esquemaRespuestaAnalisisFotoPortafolioDoc =
  esquemaRespuestaAnalisisFotoPortafolio.meta({
    id: 'RespuestaAnalisisFotoPortafolio',
  });
