// Esquemas del asesor de estilo (T5.2, T5.3, T5.7, T5.11). Las respuestas de la consulta,
// "Donde hacertelo" y "Pruebatelo" viven en src/compartido/contrato.ts.
import { z } from 'zod';

import {
  type ConsultaBarberiasPorEstilo,
  esquemaCodigoEstiloCorte,
  esquemaConsultaBarberiasPorEstilo,
} from '../../compartido/contrato';

export { type ConsultaBarberiasPorEstilo, esquemaConsultaBarberiasPorEstilo };

export const esquemaConsentimientoIa = z.strictObject(
  {
    consentimiento: z.boolean({ error: 'El consentimiento debe ser verdadero o falso' }),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía el consentimiento',
  },
);

export type EntradaConsentimientoIa = z.infer<typeof esquemaConsentimientoIa>;

// RN-28: lo devuelve PUT /usuarios/yo/consentimiento-ia. Fecha en ISO 8601 UTC o null si no hay.
export interface DatosConsentimientoIa {
  consentimientoIaEn: string | null;
}

// Solo para la documentacion OpenAPI.
export const esquemaRespuestaConsentimientoIa = z
  .object({
    datos: z.object({
      consentimientoIaEn: z.iso
        .datetime()
        .nullable()
        .meta({ description: 'Fecha del consentimiento del asesor o null si no hay (RN-28)' }),
    }),
  })
  .meta({ id: 'RespuestaConsentimientoIa' });

// Solo para la documentacion OpenAPI.
// D-76: de 1 a 3 fotos en una sola consulta; solo estos tres archivos, cada uno una vez.
export const esquemaEntradaConsultaEstilo = z
  .strictObject({
    frente: z.string().meta({
      format: 'binary',
      description:
        'Foto de frente (obligatoria), JPEG o PNG por contenido, hasta 5 MB. No se guarda (RN-27).',
    }),
    perfil: z.string().optional().meta({
      format: 'binary',
      description: 'Foto de perfil (recomendada), mismas reglas. No se guarda (RN-27).',
    }),
    nuca: z.string().optional().meta({
      format: 'binary',
      description: 'Foto de la nuca (opcional), mismas reglas. No se guarda (RN-27).',
    }),
  })
  .meta({ id: 'EntradaConsultaEstilo' });

// IA-10 (D-36, D-50): campos de texto del multipart de POST /asesor-estilo/pruebatelo. El
// archivo `imagen` lo revisa leerFormularioPruebatelo (imagen.ts).
export const esquemaCamposPruebatelo = z.strictObject(
  {
    estilo: esquemaCodigoEstiloCorte,
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Elige un estilo',
  },
);

// Solo para la documentacion OpenAPI.
export const esquemaEntradaPruebatelo = z
  .strictObject({
    estilo: esquemaCodigoEstiloCorte.meta({
      description: 'Código de estilo de corte de la lista fija ESTILOS_CORTE (D-49)',
    }),
    imagen: z.string().meta({
      format: 'binary',
      description:
        'Foto del rostro, JPEG o PNG por contenido, hasta 5 MB. No se guarda (RN-27, RN-IA-B).',
    }),
  })
  .meta({ id: 'EntradaPruebatelo' });
