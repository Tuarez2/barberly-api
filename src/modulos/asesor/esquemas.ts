// Esquemas del asesor de estilo (T5.2, T5.3, T5.7). Las respuestas de la consulta y de
// "Pruebatelo" viven en src/compartido/contrato.ts. Pendiente: mover la entrada del consentimiento
// y DatosConsentimientoIa al contrato para que la app use los mismos.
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

// Solo para la documentacion OpenAPI.
export const esquemaEntradaConsultaEstilo = z
  .strictObject({
    imagen: z.string().meta({
      format: 'binary',
      description: 'Foto del rostro, JPEG o PNG por contenido, hasta 5 MB. No se guarda (RN-27).',
    }),
  })
  .meta({ id: 'EntradaConsultaEstilo' });

// IA-10 (D-36): campos de texto del multipart de POST /barberias/:id/asesor-estilo/pruebatelo. El
// archivo `imagen` lo revisa leerFormularioPruebatelo (imagen.ts).
export const esquemaCamposPruebatelo = z.strictObject(
  {
    servicioId: z.uuid({ error: 'Elige un servicio válido' }),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Elige un servicio',
  },
);

// Solo para la documentacion OpenAPI.
export const esquemaEntradaPruebatelo = z
  .strictObject({
    servicioId: z.uuid().meta({ description: 'Servicio activo de esa barbería' }),
    imagen: z.string().meta({
      format: 'binary',
      description:
        'Foto del rostro, JPEG o PNG por contenido, hasta 5 MB. No se guarda (RN-27, RN-IA-B).',
    }),
  })
  .meta({ id: 'EntradaPruebatelo' });
