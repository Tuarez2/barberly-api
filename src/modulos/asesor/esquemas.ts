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

// IA-03, IA-04, IA-07: lo devuelve POST /barberias/:id/asesor-estilo. Precio en texto con 2
// decimales; fechas en ISO 8601 UTC. Pendiente de mover a contrato.ts (como el consentimiento).
export interface RasgosConsultaEstilo {
  formaRostro: string;
  tipoCabello: string;
  largoCabello: string;
  notas: string | null;
}

export interface RecomendacionEstilo {
  servicio: {
    id: string;
    nombre: string;
    descripcion: string | null;
    precio: string;
    duracionMinutos: number;
  };
  motivo: string;
  barberos: { id: string; nombreVisible: string; urlFoto: string | null }[];
}

export interface DatosConsultaEstilo {
  consultaId: string;
  rasgos: RasgosConsultaEstilo;
  sinCoincidencias: boolean;
  recomendaciones: RecomendacionEstilo[];
  consultasRestantes: number;
  renuevaEn: string;
}

// Solo para la documentacion OpenAPI.
export const esquemaEntradaConsultaEstilo = z
  .strictObject({
    imagen: z.string().meta({
      format: 'binary',
      description: 'Foto del rostro, JPEG o PNG por contenido, hasta 5 MB. No se guarda (RN-27).',
    }),
  })
  .meta({ id: 'EntradaConsultaEstilo' });

export const esquemaRespuestaConsultaEstilo = z
  .object({
    datos: z.object({
      consultaId: z.uuid(),
      rasgos: z.object({
        formaRostro: z.string(),
        tipoCabello: z.string(),
        largoCabello: z.string(),
        notas: z.string().nullable(),
      }),
      sinCoincidencias: z.boolean().meta({
        description: 'true si ningún servicio activo de la barbería encaja; la lista va vacía',
      }),
      recomendaciones: z
        .array(
          z.object({
            servicio: z.object({
              id: z.uuid(),
              nombre: z.string(),
              descripcion: z.string().nullable(),
              precio: z.string().meta({ example: '8.00' }),
              duracionMinutos: z.number().int(),
            }),
            motivo: z.string().max(200),
            barberos: z.array(
              z.object({
                id: z.uuid(),
                nombreVisible: z.string(),
                urlFoto: z.string().nullable(),
              }),
            ),
          }),
        )
        .max(3),
      consultasRestantes: z.number().int().min(0),
      renuevaEn: z.iso
        .datetime()
        .meta({ description: 'Próxima medianoche de America/Guayaquil, en UTC (D-34)' }),
    }),
  })
  .meta({ id: 'RespuestaConsultaEstilo' });
