import { z } from 'zod';

import { exigirClaveGemini, variablesAsesorEstilo } from './proveedores-ia/variables';

export const esquemaConfiguracion = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    SUSCRIPCION_DIAS_PRUEBA: z.coerce.number().int().min(1).max(3650).default(30),
    SUSCRIPCION_DIAS_GRACIA: z.coerce.number().int().min(1).max(365).default(5),
    SUSCRIPCION_PRECIO_BASICO: z
      .string()
      .regex(/^\d{1,8}\.\d{2}$/)
      .optional(),
    SUSCRIPCION_PRECIO_PRO: z
      .string()
      .regex(/^\d{1,8}\.\d{2}$/)
      .optional(),
    PASARELA_PAGOS: z.enum(['desactivada', 'simulada', 'memoria', 'payphone']).optional(),
    PAGOS_URL_PUBLICA: z
      .url({ protocol: /^https?$/ })
      .default('http://localhost:3000')
      .transform((url) => url.replace(/\/+$/, '')),
    PAGOS_CLAVE_CIFRADO: z
      .string()
      .regex(/^[A-Za-z0-9+/]{43}=$/)
      .optional(),
    PAGOS_VERSION_CLAVE: z.coerce.number().int().positive().default(1),
    PAGOS_SECRETO_WEBHOOK: z.string().min(32).optional(),
    PUERTO: z.coerce.number().int().min(1).max(65535).default(3000),
    // D-19: PostgreSQL. Se aceptan los dos esquemas que usan los proveedores.
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//),
    JWT_SECRETO: z.string().min(32),
    // D-82: secreto propio para HMAC-SHA256 de claves opacas de clientes sin cuenta (t:<hmac>).
    // Nunca reutiliza JWT_SECRETO. Obligatorio (>= 32 caracteres) en produccion; en desarrollo y
    // pruebas usa un valor fijo si no se define para no romper entornos locales.
    SECRETO_CLAVE_CLIENTE: z
      .string()
      .trim()
      .optional()
      .transform((valor) => (valor && valor.length > 0 ? valor : undefined)),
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
    // Sesiones (D-03, D-149). Los limites de clave propia se retiraron con D-40.
    TOKEN_ACCESO_MINUTOS: z.coerce.number().int().min(1).max(60).default(15),
    TOKEN_RENOVACION_DIAS: z.coerce.number().int().min(1).max(90).default(30),
    TOKEN_PANEL_INACTIVIDAD_HORAS: z.coerce.number().int().min(1).max(168).default(12),
    TOKEN_PANEL_MAXIMO_DIAS: z.coerce.number().int().min(1).max(90).default(7),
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
    // D-01, D-81: envio propio de correos de cuenta (verificacion y recuperacion de clave).
    // Por defecto: smtp en produccion o si CORREO_SMTP_HOST viene definido; memoria en local/pruebas.
    ENVIO_CORREO: z.preprocess(
      (valor) => {
        if (valor !== undefined && valor !== '') return valor;
        if (process.env.NODE_ENV === 'production') return 'smtp';
        return process.env.CORREO_SMTP_HOST?.trim() ? 'smtp' : 'memoria';
      },
      z.enum(['memoria', 'smtp']),
    ),
    CORREO_SMTP_HOST: z.string().trim().min(1).optional(),
    CORREO_SMTP_PUERTO: z.coerce.number().int().min(1).max(65535).default(587),
    CORREO_SMTP_USUARIO: z.string().trim().min(1).optional(),
    CORREO_SMTP_CLAVE: z.string().min(1).optional(),
    CORREO_REMITENTE: z.string().trim().min(1).default('Barlis <no-responder@barlis.local>'),
    // D-81: URL publica del panel web (sin barra final) para enlaces a /accion-cuenta.
    // Nunca sale de Host ni Origin de la peticion.
    URL_PANEL: z
      .url({ protocol: /^https?$/ })
      .default('http://localhost:5173')
      .transform((valor) => valor.replace(/\/+$/, '')),
    // D-81: contenido JSON (raw o base64) de la cuenta de servicio de Firebase Admin para entornos
    // sin ADC ni archivos montados (p. ej. Railway). Opcional si se usa GOOGLE_APPLICATION_CREDENTIALS o ADC.
    FIREBASE_CUENTA_SERVICIO_JSON: z.string().trim().min(1).optional(),
  })
  .superRefine(exigirClaveGemini)
  .superRefine((datos, contexto) => {
    if (datos.ENVIO_CORREO === 'smtp') {
      const obligatorias: (keyof typeof datos)[] = [
        'CORREO_SMTP_HOST',
        'CORREO_SMTP_USUARIO',
        'CORREO_SMTP_CLAVE',
      ];
      for (const campo of obligatorias) {
        if (!datos[campo]) {
          contexto.addIssue({
            code: 'custom',
            path: [campo],
            message: `${campo} es obligatorio cuando ENVIO_CORREO=smtp`,
          });
        }
      }
      if (datos.NODE_ENV === 'production' && datos.CORREO_REMITENTE.endsWith('@barlis.local>')) {
        contexto.addIssue({
          code: 'custom',
          path: ['CORREO_REMITENTE'],
          message: 'CORREO_REMITENTE es obligatorio en produccion',
        });
      }
    }
    if (datos.NODE_ENV === 'production' && !datos.URL_PANEL.startsWith('https://')) {
      contexto.addIssue({
        code: 'custom',
        path: ['URL_PANEL'],
        message: 'URL_PANEL debe usar https:// en produccion',
      });
    }
    if (datos.SECRETO_CLAVE_CLIENTE !== undefined && datos.SECRETO_CLAVE_CLIENTE.length < 32) {
      contexto.addIssue({
        code: 'custom',
        path: ['SECRETO_CLAVE_CLIENTE'],
        message: 'SECRETO_CLAVE_CLIENTE debe tener al menos 32 caracteres',
      });
    }
    if (datos.NODE_ENV === 'production' && !datos.SECRETO_CLAVE_CLIENTE) {
      contexto.addIssue({
        code: 'custom',
        path: ['SECRETO_CLAVE_CLIENTE'],
        message: 'SECRETO_CLAVE_CLIENTE es obligatorio en produccion',
      });
    }
    if (
      datos.NODE_ENV === 'production' &&
      datos.SECRETO_CLAVE_CLIENTE !== undefined &&
      datos.SECRETO_CLAVE_CLIENTE === datos.JWT_SECRETO
    ) {
      contexto.addIssue({
        code: 'custom',
        path: ['SECRETO_CLAVE_CLIENTE'],
        message: 'SECRETO_CLAVE_CLIENTE no puede reutilizar JWT_SECRETO',
      });
    }
  })
  .transform((datos) => ({
    ...datos,
    PASARELA_PAGOS:
      datos.PASARELA_PAGOS ??
      (datos.NODE_ENV === 'production'
        ? 'desactivada'
        : datos.NODE_ENV === 'test'
          ? 'memoria'
          : 'simulada'),
    SECRETO_CLAVE_CLIENTE:
      datos.SECRETO_CLAVE_CLIENTE ?? 'barberly-dev-secreto-clave-cliente-no-usar-en-produccion-32',
  }));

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
