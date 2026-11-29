// Esquemas del asesor de estilo (T5.2, IA-01, RN-28). Pendiente: mover la entrada y
// DatosConsentimientoIa a src/compartido/contrato.ts para que la app use los mismos (el especialista
// del asesor no puede cambiar el contrato).
import { z } from 'zod';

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
