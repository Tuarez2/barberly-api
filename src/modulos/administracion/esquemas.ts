// Esquemas de administracion (T2.2, ADM-01; T2.3, ADM-02, ADM-14, D-49). La validacion vive en el
// contrato comun.
import { z } from 'zod';

import {
  ESTADOS_MEMBRESIA,
  ESTILOS_CORTE,
  esquemaRespuestaServicioGestion,
  ROLES_MEMBRESIA,
} from '../../compartido/contrato';

export {
  esquemaConsultaServiciosGestion,
  esquemaEdicionBarberia,
  esquemaEdicionServicio,
  esquemaEntradaServicio,
} from '../../compartido/contrato';
export type {
  BarberiaEditada,
  ConsultaServiciosGestion,
  EntradaEdicionBarberia,
  EntradaEdicionServicio,
  EntradaServicio,
  FotoBarbero,
  PortadaBarberia,
  RespuestaExito,
  RespuestaServiciosGestion,
  ServicioGestion,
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

// ---------------------------------------------------------------------------------------------
// Servicios (T2.3). Solo para la documentacion OpenAPI: los cuerpos sin transform ni refine. El GET
// con incluirInactivos se documenta en barberias (misma ruta y metodo que el listado publico).

const codigosEstilos = ESTILOS_CORTE.map((estilo) => estilo.codigo);
const descripcionEtiquetas = `Códigos de ESTILOS_CORTE sin repetir (D-49): ${codigosEstilos.join(', ')}`;

const camposServicioDoc = {
  nombre: z.string().min(1).max(80).meta({ description: 'Único en la barbería' }),
  descripcion: z.string().max(300).optional().meta({ description: 'Texto vacío la deja en null' }),
  etiquetasEstilo: z
    .array(z.enum(codigosEstilos as [string, ...string[]]))
    .optional()
    .meta({ description: descripcionEtiquetas }),
  precio: z
    .string()
    .meta({ example: '25.00', description: 'Mayor que 0, con 2 decimales (RN-22)' }),
  duracionMinutos: z
    .number()
    .int()
    .min(15)
    .max(240)
    .meta({ description: 'Múltiplo de 15 (RN-22)' }),
};

export const esquemaEntradaServicioDoc = z
  .strictObject(camposServicioDoc)
  .meta({ id: 'EntradaServicio', description: 'etiquetasEstilo omitido: []' });

export const esquemaEdicionServicioDoc = z
  .strictObject({
    ...camposServicioDoc,
    activo: z.boolean().meta({ description: 'Falso lo desactiva; nunca se elimina (RN-21)' }),
  })
  .partial()
  .meta({
    id: 'EntradaEdicionServicio',
    description: 'Al menos un campo; etiquetasEstilo reemplaza el conjunto ([] lo vacía)',
  });

export const esquemaRespuestaServicioGestionDoc = esquemaRespuestaServicioGestion.meta({
  id: 'RespuestaServicioGestion',
});
