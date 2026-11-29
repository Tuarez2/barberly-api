// Esquemas del token push (NOT-03, D-30). Pendiente: moverlos a src/compartido/contrato.ts para que
// la app use los mismos (el especialista de la API no puede cambiar el contrato).
import { z } from 'zod';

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
