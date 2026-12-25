// Esquemas de entrada y salida de autenticacion (§11.4, D-17, D-18, D-40). La validacion vive en el contrato comun.
import { z } from 'zod';

import {
  esquemaAceptarTerminos,
  esquemaCambioCorreo,
  esquemaCanjeFirebase,
  esquemaCerrarSesiones,
  esquemaCorreoVerificacion,
  esquemaEdicionPerfil,
  esquemaEliminarCuenta,
  esquemaParametroInvitacion,
  esquemaRecuperarClave,
  esquemaRespuestaFotoPerfil,
  esquemaRespuestaInvitacion,
  esquemaRespuestaInvitacionRespondida,
  esquemaRespuestaInvitaciones,
  esquemaTokenSesion,
  ROLES_MEMBRESIA,
} from '../../compartido/contrato';

export {
  esquemaAceptarTerminos,
  esquemaCambioCorreo,
  esquemaCanjeFirebase,
  esquemaCerrarSesiones,
  esquemaCorreoVerificacion,
  esquemaEdicionPerfil,
  esquemaEliminarCuenta,
  esquemaParametroInvitacion,
  esquemaRecuperarClave,
  esquemaRespuestaFotoPerfil,
  esquemaRespuestaInvitacion,
  esquemaTokenSesion,
};
export type {
  DatosCambioCorreoSolicitado,
  DatosCorreoConfirmado,
  EntradaCambioCorreo,
  MetodosAcceso,
  DatosRecuperacionSolicitada,
  DatosRenovacion,
  DatosRenovacionPanel,
  DatosSesionFirebase,
  DatosSesionPanel,
  DatosTerminosAceptados,
  EntradaAceptarTerminos,
  EntradaCanjeFirebase,
  EntradaCerrarSesiones,
  EntradaCorreoVerificacion,
  EntradaEdicionPerfil,
  EntradaEliminarCuenta,
  EntradaRecuperarClave,
  EntradaRespuestaInvitacion,
  EntradaTokenSesion,
  FotoPerfil,
  Invitacion,
  InvitacionRespondida,
  PerfilUsuario,
  UsuarioFirebase,
  UsuarioSesion,
} from '../../compartido/contrato';

// Solo para la documentacion OpenAPI.
const esquemaUsuarioSesion = z.object({
  id: z.uuid(),
  nombre: z.string(),
  correo: z.email(),
  telefono: z
    .string()
    .nullable()
    .meta({ example: '+593991234567', description: 'Nulo si aún no completa su perfil (D-40)' }),
});

const esquemaPerfilCompleto = z
  .boolean()
  .meta({ description: 'Verdadero si el teléfono no es nulo; si no, "Completa tu perfil" (D-40)' });

const esquemaTerminosVigentes = z.boolean().meta({
  description: 'Verdadero si el usuario aceptó la versión vigente de Términos y privacidad (D-53)',
});

const esquemaVersionTerminosVigente = z.string().meta({
  example: '2026-12',
  description: 'Versión vigente de Términos y Política de privacidad (D-53)',
});

const esquemaUrlFoto = z.string().nullable().meta({
  description:
    'URL temporal firmada de la foto de perfil del usuario (dato personal, D-56), o null',
});

export const esquemaRespuestaSesionFirebase = z
  .object({
    datos: z.object({
      usuario: esquemaUsuarioSesion.extend({
        urlFoto: esquemaUrlFoto,
        perfilCompleto: esquemaPerfilCompleto,
        terminosVigentes: esquemaTerminosVigentes,
        versionTerminosVigente: esquemaVersionTerminosVigente,
      }),
      tokenAcceso: z
        .string()
        .meta({ description: 'JWT; dura TOKEN_ACCESO_MINUTOS, 15 por defecto (D-03)' }),
      tokenRenovacion: z
        .string()
        .meta({ description: 'Token opaco; dura TOKEN_RENOVACION_DIAS, 30 por defecto (D-03)' }),
      correoOcupado: z
        .literal(true)
        .optional()
        .meta({ description: 'El correo nuevo ya es de otra cuenta; sigue el anterior (D-139)' }),
    }),
  })
  .meta({ id: 'RespuestaSesionFirebase' });

export const esquemaRespuestaMetodosAcceso = z
  .object({
    datos: z.object({
      correo: z.boolean(),
      google: z.boolean(),
      correoPorConfirmar: z.boolean(),
    }),
  })
  .meta({ id: 'RespuestaMetodosAcceso' });

export const esquemaRespuestaCambioCorreo = z
  .object({ datos: z.object({ enviado: z.literal(true) }) })
  .meta({ id: 'RespuestaCambioCorreo' });

export const esquemaRespuestaCorreoConfirmado = z
  .object({
    datos: z.object({
      correo: z.email(),
      resultado: z.enum(['CAMBIADO', 'SIN_CAMBIO', 'OCUPADO']),
    }),
  })
  .meta({ id: 'RespuestaCorreoConfirmado' });

export const esquemaRespuestaAceptarTerminos = z
  .object({
    datos: z.object({
      terminosAceptadosEn: z.iso.datetime(),
      versionTerminos: z.string().meta({ example: '2026-12' }),
      terminosVigentes: z.literal(true),
    }),
  })
  .meta({ id: 'RespuestaAceptarTerminos' });

export const esquemaRespuestaRenovacion = z
  .object({
    datos: z.object({
      tokenAcceso: z.string().meta({ description: 'JWT nuevo (D-03)' }),
      tokenRenovacion: z
        .string()
        .meta({ description: 'Reemplaza al enviado, que queda revocado (D-03, D-17)' }),
    }),
  })
  .meta({ id: 'RespuestaRenovacion' });

export const esquemaRespuestaSesionPanel = z
  .object({
    datos: z.object({
      usuario: esquemaUsuarioSesion.extend({
        urlFoto: esquemaUrlFoto,
        perfilCompleto: esquemaPerfilCompleto,
        terminosVigentes: esquemaTerminosVigentes,
        versionTerminosVigente: esquemaVersionTerminosVigente,
      }),
      tokenAcceso: z
        .string()
        .meta({ description: 'JWT con sid; dura TOKEN_ACCESO_MINUTOS (D-03, D-149)' }),
      correoOcupado: z
        .literal(true)
        .optional()
        .meta({ description: 'El correo nuevo ya es de otra cuenta; sigue el anterior (D-139)' }),
    }),
  })
  .meta({ id: 'RespuestaSesionPanel' });

export const esquemaRespuestaRenovacionPanel = z
  .object({
    datos: z.object({
      tokenAcceso: z.string().meta({ description: 'JWT nuevo con sid (D-149)' }),
    }),
  })
  .meta({ id: 'RespuestaRenovacionPanel' });

export const esquemaRespuestaPerfil = z
  .object({
    datos: z.object({
      id: z.uuid(),
      nombre: z.string(),
      correo: z.email(),
      telefono: z.string().nullable(),
      urlFoto: esquemaUrlFoto,
      perfilCompleto: esquemaPerfilCompleto,
      terminosVigentes: esquemaTerminosVigentes,
      versionTerminosVigente: esquemaVersionTerminosVigente,
      consentimientoIaEn: z.iso.datetime().nullable().meta({
        description:
          'Consentimiento del asesor (RN-28); null si falta o es anterior a IA_CONSENTIMIENTO_VIGENTE_DESDE (D-102)',
      }),
      membresias: z
        .array(
          z.object({
            id: z.uuid(),
            rol: z.enum(ROLES_MEMBRESIA),
            barberoId: z
              .uuid()
              .nullable()
              .meta({ description: 'PerfilBarbero; solo si rol es BARBERO' }),
            puedeEditarHorario: z.boolean().nullable().meta({
              description:
                'Del PerfilBarbero si rol es BARBERO (ADM-12, D-44); null si no. Se lee en cada petición',
            }),
            barberia: z.object({ id: z.uuid(), nombre: z.string() }),
          }),
        )
        .meta({ description: 'Solo ACTIVO de barberías activas, por nombre de barbería (D-18)' }),
      pruebasIaRestantes: z.number().int().min(0).meta({
        description:
          'Simulaciones de "Pruébatelo" que quedan este mes: IA_LIMITE_PRUEBATELO_MENSUAL (6) menos las del mes, sin bajar de 0 (D-36, D-76, D-102)',
      }),
      renuevaEn: z.iso.datetime().meta({
        description: 'Día 1 del mes siguiente a las 00:00 de America/Guayaquil, en UTC (D-76)',
      }),
      limitesIa: z
        .object({
          analisisDiarios: z.number().int().min(1),
          simulacionesMensuales: z.number().int().min(1),
        })
        .meta({ description: 'Límites del asesor configurados en el servidor (D-128)' }),
      notificacionesNoLeidas: z.number().int().min(0).meta({
        description: 'Cantidad de notificaciones sin leer en la bandeja del usuario (D-54)',
      }),
    }),
  })
  .meta({ id: 'RespuestaPerfil' });

export const esquemaRespuestaEdicionPerfil = z
  .object({ datos: esquemaUsuarioSesion })
  .meta({ id: 'RespuestaEdicionPerfil' });

// Invitaciones (ADM-04, CU-20). Solo para la documentacion OpenAPI.
export const esquemaRespuestaInvitacionesDoc = esquemaRespuestaInvitaciones.meta({
  id: 'RespuestaInvitaciones',
});

export const esquemaRespuestaInvitacionRespondidaDoc = esquemaRespuestaInvitacionRespondida.meta({
  id: 'RespuestaInvitacionRespondida',
});

export const esquemaRespuestaFotoPerfilDoc = esquemaRespuestaFotoPerfil.meta({
  id: 'RespuestaFotoPerfil',
});

export const esquemaRespuestaRecuperacionDoc = z
  .object({ datos: z.object({ enviado: z.literal(true) }) })
  .meta({ id: 'RespuestaRecuperacionSolicitada' });
