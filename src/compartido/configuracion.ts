import { z } from 'zod';

import { exigirClaveGemini, variablesAsesorEstilo } from './proveedores-ia/variables';

const esquemaConfiguracion = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PUERTO: z.coerce.number().int().min(1).max(65535).default(3000),
    // D-19: PostgreSQL. Se aceptan los dos esquemas que usan los proveedores.
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//),
    JWT_SECRETO: z.string().min(32),
    ORIGENES_CORS: z
      .string()
      .default('')
      .transform((valor) =>
        valor
          .split(',')
          .map((origen) => origen.trim())
          .filter(Boolean),
      ),
    ALMACEN_TIPO: z.enum(['local', 'memoria', 's3']),
    // Sesiones (D-03). Los limites de clave propia se retiraron con D-40.
    TOKEN_ACCESO_MINUTOS: z.coerce.number().int().min(1).max(60).default(15),
    TOKEN_RENOVACION_DIAS: z.coerce.number().int().min(1).max(90).default(30),
    // D-40: proyecto de Firebase Authentication. verifyIdToken solo necesita el projectId (es
    // publico, va en la app): sin cuenta de servicio ni credenciales.
    FIREBASE_PROYECTO_ID: z
      .string()
      .regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/)
      .default('barberly-f9a2b'),
    // D-40, D-15: canjes de POST /autenticacion/firebase por IP por hora, tambien los rechazados.
    FIREBASE_CANJE_LIMITE_POR_IP: z.coerce.number().int().min(1).default(20),
    // RN-ADM-D, D-15: invitaciones de personal por barberia por hora (POST .../personal/invitaciones).
    INVITACIONES_LIMITE_POR_HORA: z.coerce.number().int().min(1).default(20),
    // D-15: proxies propios delante de la API (0 en desarrollo; 1 en Railway, Render o un VPS con Nginx).
    PROXIES_CONFIABLES: z.coerce.number().int().min(0).max(5).default(0),
    // D-21: proveedor de avisos push (src/compartido/envio-notificaciones.ts). Fuera de produccion
    // usa memoria por defecto; en produccion usa expo. Con ENVIO_PUSH=expo envia avisos reales a
    // Expo Push Service tambien en desarrollo.
    ENVIO_PUSH: z.preprocess(
      (valor) => valor ?? (process.env.NODE_ENV === 'production' ? 'expo' : 'memoria'),
      z.enum(['memoria', 'expo']),
    ),
    // D-21: token opcional de Expo Push Service. Si existe, se envia en Authorization; si no, se
    // envia sin esa cabecera (Expo solo lo exige cuando la seguridad reforzada de push esta activa).
    EXPO_ACCESS_TOKEN: z.string().optional(),
    // Asesor de estilo (T5.3, D-23, D-39): proveedor, limite diario, tiempo maximo y Gemini.
    ...variablesAsesorEstilo,
    // D-36, D-25: banderas (src/compartido/banderas.ts). Con POSTHOG_API_KEY y en produccion se
    // consultan en PostHog; si no, BANDERAS_ACTIVAS dice cuales estan encendidas para todos.
    POSTHOG_API_KEY: z.string().min(1).optional(),
    POSTHOG_HOST: z.url({ protocol: /^https?$/ }).optional(),
    BANDERAS_ACTIVAS: z
      .string()
      .default('')
      .transform((valor) =>
        valor
          .split(',')
          .map((bandera) => bandera.trim())
          .filter(Boolean),
      ),
  })
  .superRefine(exigirClaveGemini);

export type Configuracion = z.infer<typeof esquemaConfiguracion>;

function cargarConfiguracion(): Configuracion {
  const resultado = esquemaConfiguracion.safeParse(process.env);
  if (!resultado.success) {
    // Solo los nombres: los valores pueden ser secretos.
    const variables = resultado.error.issues.map((problema) => problema.path.join('.'));
    throw new Error(`Variables de entorno invalidas: ${variables.join(', ')}`);
  }
  return resultado.data;
}

export const configuracion = cargarConfiguracion();
