// Esquemas de administracion (T2.2, ADM-01; T2.3, ADM-02, ADM-14, D-49; T2.5, ADM-04; T2.6, ADM-03). La validacion vive en el
// contrato comun.
import { z } from 'zod';

import {
  ESTADOS_EDICION_PERSONAL,
  ESTADOS_MEMBRESIA,
  ESTILOS_CORTE,
  esquemaRespuestaConfiguracion,
  esquemaRedesSociales,
  esquemaRespuestaVisibilidadBarberia,
  esquemaRespuestaElementoPersonal,
  esquemaRespuestaResumen,
  esquemaRespuestaHorarios,
  esquemaRespuestaHorariosActualizados,
  esquemaRespuestaInvitacionEnviada,
  esquemaRegistrarCita,
  esquemaReasignarCita,
  esquemaRespuestaCitasBarberia,
  esquemaRespuestaClientes,
  esquemaRespuestaClientesInactivos,
  esquemaRespuestaFichaCliente,
  esquemaRespuestaPersonal,
  esquemaEdicionReglas,
  esquemaEntradaSugerirDescripcionBarberia,
  esquemaEntradaSugerirDescripcionServicio,
  esquemaRespuestaReglas,
  esquemaRespuestaServicioGestion,
  esquemaRespuestaSugerenciaDescripcion,
  ROLES_MEMBRESIA,
} from '../../compartido/contrato';

export {
  esquemaEdicionReglas,
  esquemaEntradaSugerirDescripcionBarberia,
  esquemaEntradaSugerirDescripcionServicio,
  esquemaRespuestaReglas,
  esquemaRespuestaSugerenciaDescripcion,
  esquemaConsultaClientes,
  esquemaConsultaClientesInactivos,
  esquemaRegistrarCita,
  esquemaReasignarCita,
  esquemaRespuestaClientes,
  esquemaRespuestaClientesInactivos,
  esquemaRespuestaFichaCliente,
  esquemaConsultaCitasBarberia,
  esquemaRespuestaCitasBarberia,
  esquemaConsultaHorarios,
  esquemaConsultaResumen,
  esquemaConsultaPersonal,
  esquemaEdicionPersonal,
  esquemaInvitacionPersonal,
  esquemaConsultaServiciosGestion,
  esquemaEdicionBarberia,
  esquemaEntradaVisibilidadBarberia,
  esquemaEdicionServicio,
  esquemaEntradaHorarios,
  esquemaEntradaServicio,
} from '../../compartido/contrato';
export type {
  EntradaEdicionReglas,
  ReglasBarberia,
  ConsultaClientes,
  ConsultaClientesInactivos,
  ClienteInactivo,
  EntradaRegistrarCita,
  EntradaReasignarCita,
  RespuestaClientes,
  RespuestaClientesInactivos,
  BarberiaEditada,
  ConsultaCitasBarberia,
  RespuestaCitasBarberia,
  ConfiguracionBarberia,
  ConsultaResumen,
  ResumenDia,
  CitaAfectada,
  ConsultaHorarios,
  ConsultaPersonal,
  ElementoPersonal,
  EntradaEdicionPersonal,
  EntradaInvitacionPersonal,
  InvitacionEnviada,
  RespuestaPersonal,
  ConsultaServiciosGestion,
  EntradaEdicionBarberia,
  EntradaVisibilidadBarberia,
  VisibilidadBarberia,
  EntradaEdicionServicio,
  EntradaHorarios,
  EntradaServicio,
  FotoBarbero,
  HorarioAtencion,
  HorariosActualizados,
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
    latitud: z
      .number()
      .min(-90)
      .max(90)
      .nullable()
      .optional()
      .meta({ description: 'Pin del mapa (D-58): junto con longitud; ambas null quitan el pin' }),
    longitud: z.number().min(-180).max(180).nullable().optional(),
    redesSociales: esquemaRedesSociales.optional(),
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
      latitud: z.number().nullable(),
      longitud: z.number().nullable(),
      redesSociales: esquemaRedesSociales.optional(),
    }),
  })
  .meta({ id: 'RespuestaBarberiaEditada' });

// O4 (D-83): PATCH /barberias/:id/visibilidad (solo P).
export const esquemaEntradaVisibilidadBarberiaDoc = z
  .strictObject({
    visibleParaClientes: z.boolean().meta({
      description: 'true = visible y acepta reservas; false = cerrada temporalmente (pausada)',
    }),
    fechaRegresoEn: z.iso.datetime({ offset: true }).nullable().optional().meta({
      description:
        'Solo cuando visibleParaClientes es false: instante ISO UTC (> ahora, ej. medianoche local de regreso). Con true se limpia a null.',
    }),
  })
  .meta({ id: 'EntradaVisibilidadBarberia' });

export const esquemaRespuestaVisibilidadBarberiaDoc = esquemaRespuestaVisibilidadBarberia.meta({
  id: 'RespuestaVisibilidadBarberia',
});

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
const descripcionEtiquetas = 'Códigos de ESTILOS_CORTE sin repetir (D-49, D-131)';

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

// ---------------------------------------------------------------------------------------------
// Horarios (T2.4). Solo para la documentacion OpenAPI: el cuerpo sin los refine.

const horaDoc = (descripcion: string) =>
  z
    .string()
    .meta({ example: '09:00', description: `${descripcion}; HH:mm en bloques de 15 (RN-10)` });

// T9.15: `?simular=` de PUT horarios. Estricto: solo las cadenas `true` o `false`; otro valor o
// parametro extra es DATOS_INVALIDOS.
export const esquemaConsultaSimularHorarios = z.strictObject(
  {
    simular: z
      .enum(['true', 'false'], { error: 'simular solo acepta true o false' })
      .transform((valor) => valor === 'true')
      .optional()
      .meta({ description: 'true: calcula el resultado sin guardar nada (T9.15)' }),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los parámetros de la consulta',
  },
);

export type ConsultaSimularHorarios = z.infer<typeof esquemaConsultaSimularHorarios>;

export const esquemaEntradaHorariosDoc = z
  .strictObject({
    barberoId: z.uuid().optional().meta({
      description: 'Id del PerfilBarbero; sin él se reemplaza el horario general (D-44)',
    }),
    horarios: z
      .array(
        z.strictObject({
          diaSemana: z
            .number()
            .int()
            .min(0)
            .max(6)
            .meta({ description: '0 = domingo, sin repetir' }),
          horaApertura: horaDoc('Hora local de apertura'),
          horaCierre: horaDoc('Posterior a la apertura'),
          inicioPausa: horaDoc('Con finPausa, dentro del horario').nullable().optional(),
          finPausa: horaDoc('Posterior a inicioPausa, dentro del horario').nullable().optional(),
        }),
      )
      .max(7)
      .meta({ description: 'Reemplaza todo el horario; un día sin fila queda cerrado (D-31)' }),
  })
  .meta({ id: 'EntradaHorarios' });

export const esquemaRespuestaConfiguracionDoc = esquemaRespuestaConfiguracion.meta({
  id: 'RespuestaConfiguracion',
});

export const esquemaRespuestaResumenDoc = esquemaRespuestaResumen.meta({
  id: 'RespuestaResumen',
});

export const esquemaRespuestaHorariosDoc = esquemaRespuestaHorarios.meta({
  id: 'RespuestaHorarios',
});

export const esquemaRespuestaHorariosActualizadosDoc = esquemaRespuestaHorariosActualizados.meta({
  id: 'RespuestaHorariosActualizados',
});

// ---------------------------------------------------------------------------------------------
// Personal (T2.5). Solo para la documentacion OpenAPI: los cuerpos sin transform ni refine.

export const esquemaInvitacionPersonalDoc = z
  .strictObject({
    correo: z.email().max(120).meta({ description: 'Se busca en minúsculas (CU-20, D-40)' }),
  })
  .meta({ id: 'EntradaInvitacionPersonal' });

export const esquemaEdicionPersonalDoc = z
  .strictObject({
    estado: z.enum(ESTADOS_EDICION_PERSONAL).meta({
      description:
        'ACTIVO solo desde INACTIVO con PerfilBarbero; INACTIVO también cancela una invitación',
    }),
    atiende: z.boolean().meta({
      description:
        'Solo sobre la propia membresía PROPIETARIO (D-150): true crea o reactiva el PerfilBarbero con cupo; false lo apaga si no tiene citas futuras',
    }),
    serviciosIds: z.array(z.uuid()).meta({
      description:
        'Barberos con PerfilBarbero o propietario que atiende; reemplaza el conjunto ([] lo vacía). Servicios de la barbería, activos o no (ADM-03, RN-23, D-150)',
    }),
    puedeEditarHorario: z
      .boolean()
      .meta({ description: 'Solo barberos con PerfilBarbero (ADM-12, D-44)' }),
    nombreVisible: z
      .string()
      .min(1)
      .max(80)
      .meta({ description: 'Barberos con PerfilBarbero o propietario que atiende; se recorta' }),
  })
  .partial()
  .meta({ id: 'EntradaEdicionPersonal', description: 'Al menos un campo' });

export const esquemaRespuestaCitasBarberiaDoc = esquemaRespuestaCitasBarberia.meta({
  id: 'RespuestaCitasBarberia',
});

export const esquemaRegistrarCitaDoc = esquemaRegistrarCita.meta({ id: 'EntradaRegistrarCita' });
export const esquemaReasignarCitaDoc = esquemaReasignarCita.meta({ id: 'EntradaReasignarCita' });
export const esquemaRespuestaClientesDoc = esquemaRespuestaClientes.meta({
  id: 'RespuestaClientes',
});

export const esquemaRespuestaPersonalDoc = esquemaRespuestaPersonal.meta({
  id: 'RespuestaPersonal',
});

export const esquemaRespuestaElementoPersonalDoc = esquemaRespuestaElementoPersonal.meta({
  id: 'RespuestaElementoPersonal',
});

export const esquemaRespuestaInvitacionEnviadaDoc = esquemaRespuestaInvitacionEnviada.meta({
  id: 'RespuestaInvitacionEnviada',
});

export const esquemaEdicionReglasDoc = esquemaEdicionReglas.meta({
  id: 'EntradaEdicionReglas',
  description: 'Al menos un campo; serviciosSinAnticipo reemplaza el conjunto ([] lo vacía)',
});

export const esquemaRespuestaReglasDoc = esquemaRespuestaReglas.meta({ id: 'RespuestaReglas' });

export const esquemaRespuestaClientesInactivosDoc = esquemaRespuestaClientesInactivos.meta({
  id: 'RespuestaClientesInactivos',
});

export const esquemaRespuestaFichaClienteDoc = esquemaRespuestaFichaCliente.meta({
  id: 'RespuestaFichaCliente',
});

export const esquemaEntradaSugerirDescripcionServicioDoc =
  esquemaEntradaSugerirDescripcionServicio.meta({
    id: 'EntradaSugerirDescripcionServicio',
  });

export const esquemaEntradaSugerirDescripcionBarberiaDoc =
  esquemaEntradaSugerirDescripcionBarberia.meta({
    id: 'EntradaSugerirDescripcionBarberia',
  });

export const esquemaRespuestaSugerenciaDescripcionDoc = esquemaRespuestaSugerenciaDescripcion.meta({
  id: 'RespuestaSugerenciaDescripcion',
});

export type {
  EntradaSugerirDescripcionBarberia,
  EntradaSugerirDescripcionServicio,
  FichaCliente,
  RespuestaFichaCliente,
  SugerenciaDescripcion,
} from '../../compartido/contrato';
