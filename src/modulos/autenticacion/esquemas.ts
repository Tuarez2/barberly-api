// Esquemas de entrada y salida de autenticacion (§11.4, D-14, D-16, D-17, D-18, D-40). La validacion vive en el contrato comun.
import { z } from 'zod';

import {
  esquemaCambioClave,
  esquemaCanjeFirebase,
  esquemaEdicionPerfil,
  esquemaInicioSesion,
  esquemaRecuperarClave,
  esquemaRegistro,
  esquemaRestablecerClave,
  esquemaTokenSesion,
  ROLES_MEMBRESIA,
} from '../../compartido/contrato';

export {
  esquemaCambioClave,
  esquemaCanjeFirebase,
  esquemaEdicionPerfil,
  esquemaInicioSesion,
  esquemaRecuperarClave,
  esquemaRegistro,
  esquemaRestablecerClave,
  esquemaTokenSesion,
};
export type {
  DatosRecuperarClave,
  DatosRenovacion,
  DatosSesion,
  DatosSesionFirebase,
  EntradaCambioClave,
  EntradaCanjeFirebase,
  EntradaEdicionPerfil,
  EntradaInicioSesion,
  EntradaRecuperarClave,
  EntradaRegistro,
  EntradaRestablecerClave,
  EntradaTokenSesion,
  PerfilUsuario,
  UsuarioFirebase,
  UsuarioSesion,
} from '../../compartido/contrato';

// Solo para la documentacion OpenAPI.
export const esquemaRespuestaRecuperarClave = z
  .object({
    datos: z.object({
      mensaje: z.string().meta({ description: 'El mismo texto exista o no el correo (AUT-07)' }),
    }),
  })
  .meta({ id: 'RespuestaRecuperarClave' });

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

export const esquemaRespuestaSesionFirebase = z
  .object({
    datos: z.object({
      usuario: esquemaUsuarioSesion.extend({ perfilCompleto: esquemaPerfilCompleto }),
      tokenAcceso: z
        .string()
        .meta({ description: 'JWT; dura TOKEN_ACCESO_MINUTOS, 15 por defecto (D-03)' }),
      tokenRenovacion: z
        .string()
        .meta({ description: 'Token opaco; dura TOKEN_RENOVACION_DIAS, 30 por defecto (D-03)' }),
    }),
  })
  .meta({ id: 'RespuestaSesionFirebase' });

export const esquemaRespuestaSesion = z
  .object({
    datos: z.object({
      usuario: esquemaUsuarioSesion,
      tokenAcceso: z
        .string()
        .meta({ description: 'JWT; dura TOKEN_ACCESO_MINUTOS, 15 por defecto (D-03)' }),
      tokenRenovacion: z
        .string()
        .meta({ description: 'Token opaco; dura TOKEN_RENOVACION_DIAS, 30 por defecto (D-03)' }),
    }),
  })
  .meta({ id: 'RespuestaSesion' });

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

export const esquemaRespuestaPerfil = z
  .object({
    datos: z.object({
      id: z.uuid(),
      nombre: z.string(),
      correo: z.email(),
      telefono: z.string().nullable(),
      perfilCompleto: esquemaPerfilCompleto,
      consentimientoIaEn: z.iso
        .datetime()
        .nullable()
        .meta({ description: 'Consentimiento del asesor (RN-28)' }),
      membresias: z
        .array(
          z.object({
            id: z.uuid(),
            rol: z.enum(ROLES_MEMBRESIA),
            barberoId: z
              .uuid()
              .nullable()
              .meta({ description: 'PerfilBarbero; solo si rol es BARBERO' }),
            barberia: z.object({ id: z.uuid(), nombre: z.string() }),
          }),
        )
        .meta({ description: 'Solo ACTIVO de barberías activas, por nombre de barbería (D-18)' }),
      consultasIaRestantes: z.number().int().min(0).meta({
        description:
          'Consultas al asesor que quedan hoy: IA_LIMITE_DIARIO menos las de hoy en todas las barberías, sin bajar de 0 (D-35, RN-29)',
      }),
      renuevaEn: z.iso.datetime().meta({
        description: 'Próxima medianoche de America/Guayaquil en UTC (D-34)',
      }),
    }),
  })
  .meta({ id: 'RespuestaPerfil' });

export const esquemaRespuestaEdicionPerfil = z
  .object({ datos: esquemaUsuarioSesion })
  .meta({ id: 'RespuestaEdicionPerfil' });
