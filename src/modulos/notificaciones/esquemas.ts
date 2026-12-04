// Esquemas del token push (NOT-03, D-30). Pendiente: moverlos a src/compartido/contrato.ts para que
// la app use los mismos (el especialista de la API no puede cambiar el contrato).
import { z } from 'zod';

import {
  LIMITE_NOTIFICACIONES_DEFECTO,
  LIMITE_NOTIFICACIONES_MAXIMO,
} from '../../compartido/contrato';

export const PLATAFORMAS_PUSH = ['ANDROID', 'IOS'] as const;
export type PlataformaPush = (typeof PLATAFORMAS_PUSH)[number];

export const MAXIMO_TOKEN_PUSH = 200;
// ExponentPushToken[...] o ExpoPushToken[...], con al menos un caracter entre corchetes.
const FORMATO_TOKEN_PUSH = /^(ExponentPushToken|ExpoPushToken)\[[^[\]\s]+\]$/;

export const esquemaTokenPush = z
  .string({ error: 'El token de notificaciones es obligatorio' })
  .max(MAXIMO_TOKEN_PUSH, 'El token de notificaciones no es válido')
  .regex(FORMATO_TOKEN_PUSH, 'El token de notificaciones no es válido')
  .meta({ example: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]' });

export const esquemaRegistroTokenPush = z.strictObject(
  {
    token: esquemaTokenPush,
    plataforma: z.enum(PLATAFORMAS_PUSH, { error: 'La plataforma debe ser ANDROID o IOS' }),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía el token de notificaciones y la plataforma',
  },
);

export type EntradaRegistroTokenPush = z.infer<typeof esquemaRegistroTokenPush>;

export const esquemaBorrarTokenPush = z.strictObject(
  { token: esquemaTokenPush },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía el token de notificaciones',
  },
);

export type EntradaBorrarTokenPush = z.infer<typeof esquemaBorrarTokenPush>;

// Bandeja de notificaciones (E4B.D, D-54): paginacion por cursor (`antesDe` = `<creadoEn ISO>|<id UUID>`).
export const esquemaConsultaNotificaciones = z.strictObject(
  {
    limite: z.coerce
      .number({ error: 'El límite debe ser un entero entre 1 y 50' })
      .int('El límite debe ser un entero entre 1 y 50')
      .min(1, 'El límite debe ser al menos 1')
      .max(LIMITE_NOTIFICACIONES_MAXIMO, 'El límite máximo es 50')
      .default(LIMITE_NOTIFICACIONES_DEFECTO),
    antesDe: z
      .string({ error: 'El cursor no es válido' })
      .trim()
      .min(1, 'El cursor no es válido')
      .max(120, 'El cursor no es válido')
      .optional(),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los parámetros de consulta',
  },
);

export type EntradaConsultaNotificaciones = z.infer<typeof esquemaConsultaNotificaciones>;
