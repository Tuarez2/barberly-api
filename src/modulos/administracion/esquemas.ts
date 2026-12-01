// Esquemas de administracion (T2.2, ADM-01). La validacion vive en el contrato comun.
import { z } from 'zod';

import { ESTADOS_MEMBRESIA, ROLES_MEMBRESIA } from '../../compartido/contrato';

export { esquemaEdicionBarberia } from '../../compartido/contrato';
export type {
  BarberiaEditada,
  EntradaEdicionBarberia,
  FotoBarbero,
  PortadaBarberia,
  RespuestaExito,
} from '../../compartido/contrato';

// Solo para la documentacion OpenAPI: el cuerpo sin el refine (zod-to-openapi lo muestra igual).
export const esquemaEdicionBarberiaDoc = z
  .strictObject({
    nombre: z.string().min(3).max(80).optional(),
    descripcion: z
      .string()
      .max(500)
      .optional()
      .meta({ description: 'Texto vacío la deja en null' }),
    direccion: z.string().min(3).max(200).optional(),
    telefono: z
      .string()
      .optional()
      .meta({ description: '7 a 15 dígitos; 09XXXXXXXX se guarda como +5939XXXXXXXX (D-14)' }),
  })
  .meta({ id: 'EntradaEdicionBarberia', description: 'Al menos un campo' });

export const esquemaRespuestaBarberiaEditadaDoc = z
  .object({
    datos: z.object({
      id: z.uuid(),
      nombre: z.string(),
      descripcion: z.string().nullable(),
      direccion: z.string(),
      telefono: z.string().meta({ example: '+593991234567' }),
      publicada: z.boolean().meta({ description: 'Valor guardado; esta ruta no lo recalcula' }),
      activo: z.boolean(),
      membresia: z.object({
        id: z.uuid(),
        rol: z.enum(ROLES_MEMBRESIA),
        estado: z.enum(ESTADOS_MEMBRESIA),
      }),
      urlPortada: z.string().nullable().meta({ description: 'URL pública; null sin portada' }),
    }),
  })
  .meta({ id: 'RespuestaBarberiaEditada' });

const descripcionImagen =
  'JPEG o PNG por contenido, hasta 5 MB. Se guarda como JPEG de 1024 px en el lado mayor, calidad 80 y sin metadatos.';

export const esquemaEntradaImagenDoc = z
  .strictObject({
    imagen: z.string().meta({ format: 'binary', description: descripcionImagen }),
  })
  .meta({ id: 'EntradaImagen' });

export const esquemaRespuestaPortadaDoc = z
  .object({ datos: z.object({ urlPortada: z.string() }) })
  .meta({ id: 'RespuestaPortadaBarberia' });

export const esquemaRespuestaFotoBarberoDoc = z
  .object({ datos: z.object({ urlFoto: z.string() }) })
  .meta({ id: 'RespuestaFotoBarbero' });
