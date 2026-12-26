// Contrato comun con barberly-movil y barberly-panel (D-11): cada uno guarda una copia de este archivo.
// Si cambia, se copia en la misma funcionalidad. Sin logica de negocio.
import { z } from 'zod';

export const esquemaUuid = z.uuid();

// DERCAS §10.1: por defecto 1 y 10, maximo 50.
export const esquemaPaginacion = z
  .object({
    pagina: z.coerce.number().int().min(1).default(1),
    limite: z.coerce.number().int().min(1).max(50).default(10),
  })
  .strict();

export type Paginacion = z.infer<typeof esquemaPaginacion>;

export const ROLES_MEMBRESIA = ['PROPIETARIO', 'BARBERO'] as const;
export type RolMembresia = (typeof ROLES_MEMBRESIA)[number];

export const ESTADOS_MEMBRESIA = ['INVITADO', 'ACTIVO', 'INACTIVO'] as const;
export type EstadoMembresia = (typeof ESTADOS_MEMBRESIA)[number];

// Autenticacion: validaciones de perfil (§11.4, D-14, D-40). Mensajes en español: la app los muestra junto al campo.
const BYTES_MAXIMOS_CLAVE = 72; // limite de bcrypt

// D-139: celular de Ecuador. Una sola limpieza para escribir, pegar y validar: quita lo que no es
// digito y el prefijo del pais (593 o 00593, con o sin el 0) y agrega el 0 al completar 9 digitos
// que empiezan en 9. Lo escrito a medias no cambia. Primero se limpia y despues se corta a 10.
export function limpiarCelular(texto: string): string {
  const digitos = texto.replace(/\D/g, '').replace(/^(?:00)?593(?=0?9)/, '');
  return /^9\d{8}$/.test(digitos) ? `0${digitos}` : digitos.slice(0, 10);
}

// El celular guardado (+5939XXXXXXXX) como se muestra: 09XXXXXXXX. Lo demas queda igual.
export function mostrarCelular(telefono: string): string {
  return /^\+5939\d{8}$/.test(telefono) ? `0${telefono.slice(4)}` : telefono;
}

// Solo convierte un celular de Ecuador en alguna de sus formas; fijos y numeros de otros paises
// quedan igual.
export function normalizarTelefono(telefono: string): string {
  const sinSeparadores = telefono.replace(/[\s\-.()]/g, '');
  if (!/^(?:\+?593|00593)?0?9\d{8}$/.test(sinSeparadores)) return telefono;
  return `+593${limpiarCelular(sinSeparadores).slice(1)}`;
}

// D-75: validacion compartida de nombre de persona (registro, Completa tu perfil, Editar perfil
// y cliente sin cuenta D-66). Normaliza a NFC, convierte el apostrofo tipografico (U+2019) a ',
// reduce espacios repetidos a uno; 2 a 50 caracteres; cada palabra de hasta 20; solo letras
// (con tildes y ñ), espacios, apostrofo y guion.
export const NOMBRE_MINIMO = 2;
export const NOMBRE_MAXIMO = 50;
export const PALABRA_NOMBRE_MAXIMO = 20;
const CARACTERES_NOMBRE = /^[\p{L}' -]+$/u;

export const esquemaNombre = z
  .string({ error: 'El nombre es obligatorio' })
  .transform((valor) =>
    valor
      .normalize('NFC')
      .replace(/\u2019/g, "'")
      .trim()
      .replace(/ {2,}/g, ' '),
  )
  .pipe(
    z
      .string()
      .refine((valor) => {
        const largo = Array.from(valor).length;
        return largo >= NOMBRE_MINIMO && largo <= NOMBRE_MAXIMO;
      }, 'Usa entre 2 y 50 caracteres')
      .regex(CARACTERES_NOMBRE, 'Solo letras, espacios, apóstrofo o guion')
      .regex(/\p{L}/u, 'Solo letras, espacios, apóstrofo o guion')
      .refine(
        (valor) =>
          valor.split(' ').every((palabra) => Array.from(palabra).length <= PALABRA_NOMBRE_MAXIMO),
        'Cada palabra puede tener hasta 20 caracteres',
      ),
  );

export const esquemaCorreo = z
  .string({ error: 'El correo es obligatorio' })
  .trim()
  .toLowerCase()
  .max(120, 'El correo debe tener como máximo 120 caracteres')
  .pipe(z.email('Escribe un correo válido'));

export const esquemaTelefono = z
  .string({ error: 'El teléfono es obligatorio' })
  .transform((telefono) => telefono.replace(/[\s\-.()]/g, ''))
  .pipe(z.string().regex(/^\+?\d{7,15}$/, 'El teléfono debe tener de 7 a 15 dígitos'))
  .transform(normalizarTelefono);

export const esquemaClave = z
  .string({ error: 'La contraseña es obligatoria' })
  .min(8, 'La contraseña debe tener al menos 8 caracteres')
  .max(72, 'La contraseña debe tener como máximo 72 caracteres')
  .regex(/\p{L}/u, 'La contraseña debe tener al menos una letra')
  .regex(/\d/, 'La contraseña debe tener al menos un número')
  .refine(
    (clave) => new TextEncoder().encode(clave).length <= BYTES_MAXIMOS_CLAVE,
    'La contraseña es demasiado larga',
  );

export const esquemaDispositivo = z
  .string()
  .trim()
  .min(1, 'El dispositivo no puede estar vacío')
  .max(100, 'El dispositivo debe tener como máximo 100 caracteres')
  .regex(/^\P{Cc}*$/u, 'El dispositivo no puede tener caracteres de control');

// D-40, D-81: POST /autenticacion/recuperar-clave (202 neutro; nunca revela si existe la cuenta).
export const esquemaRecuperarClave = z.strictObject(
  { correo: esquemaCorreo },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía tu correo',
  },
);

export type EntradaRecuperarClave = z.infer<typeof esquemaRecuperarClave>;

export interface DatosRecuperacionSolicitada {
  enviado: true;
}

// D-81: POST /autenticacion/correo-verificacion (204). Acepta ID tokens de Firebase con correo sin
// verificar; el destinatario y el nombre salen exclusivamente del token, nunca del cuerpo.
export const esquemaCorreoVerificacion = z.strictObject(
  {
    idToken: z
      .string({ error: 'El ID token es obligatorio' })
      .min(1, 'El ID token es obligatorio')
      .max(4096, 'El ID token no es válido'),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía el ID token de Firebase',
  },
);

export type EntradaCorreoVerificacion = z.infer<typeof esquemaCorreoVerificacion>;

// AUT-05: nombre y telefono con las reglas de §11.4; el correo se cambia aparte (D-139).
export const esquemaEdicionPerfil = z
  .strictObject(
    {
      nombre: esquemaNombre.optional(),
      telefono: esquemaTelefono.optional(),
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Campos no permitidos: ${problema.keys.join(', ')}`
          : 'Envía el nombre o el teléfono',
    },
  )
  .refine(
    (perfil) => perfil.nombre !== undefined || perfil.telefono !== undefined,
    'Envía el nombre o el teléfono',
  );

export type EntradaEdicionPerfil = z.infer<typeof esquemaEdicionPerfil>;

// D-139: como entra la cuenta (GET /usuarios/yo/metodos-acceso). La consulta no escribe nada.
export interface MetodosAcceso {
  correo: boolean;
  google: boolean;
  // Firebase ya tiene otro correo verificado: falta POST /usuarios/yo/correo/confirmar.
  correoPorConfirmar: boolean;
}

// D-139: POST /usuarios/yo/correo (202 neutro; nunca revela si el correo ya esta en uso). El
// idToken es de una autenticacion de hace 5 minutos o menos.
export const esquemaCambioCorreo = z.strictObject(
  {
    idToken: z
      .string({ error: 'El ID token es obligatorio' })
      .min(1, 'El ID token es obligatorio')
      .max(4096, 'El ID token no es válido'),
    correoNuevo: esquemaCorreo,
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía el correo nuevo',
  },
);

export type EntradaCambioCorreo = z.infer<typeof esquemaCambioCorreo>;

export interface DatosCambioCorreoSolicitado {
  enviado: true;
}

export type ResultadoCambioCorreo = 'CAMBIADO' | 'SIN_CAMBIO' | 'OCUPADO';

// D-139: POST /usuarios/yo/correo/confirmar. `correo` es el que queda en la cuenta.
export interface DatosCorreoConfirmado {
  correo: string;
  resultado: ResultadoCambioCorreo;
}

// D-17: renovar y cerrar sesion reciben solo el token de renovacion (43 caracteres en base64url).
export const esquemaTokenSesion = z.strictObject(
  {
    tokenRenovacion: z
      .string({ error: 'El token de renovación es obligatorio' })
      .min(1, 'El token de renovación es obligatorio')
      .max(128, 'El token de renovación no es válido'),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía el token de renovación',
  },
);

export type EntradaTokenSesion = z.infer<typeof esquemaTokenSesion>;

// D-40: el telefono es nulo mientras un usuario creado por Firebase no completa su perfil.
export interface UsuarioSesion {
  id: string;
  nombre: string;
  correo: string;
  telefono: string | null;
}

// D-53, RN-CTA-A: version vigente de Terminos y Politica de privacidad (LOPDP).
export const VERSION_TERMINOS_VIGENTE = '2026-12';

// D-40, D-53: canje del ID token de Firebase por la sesion de la API. El idToken es un JWT; 4096 de sobra.
export const esquemaCanjeFirebase = z.strictObject(
  {
    idToken: z
      .string({ error: 'El ID token es obligatorio' })
      .min(1, 'El ID token es obligatorio')
      .max(4096, 'El ID token no es válido'),
    dispositivo: esquemaDispositivo.optional(),
    aceptarTerminos: z.boolean({ error: 'aceptarTerminos debe ser verdadero o falso' }).optional(),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía el ID token de Firebase',
  },
);

export type EntradaCanjeFirebase = z.infer<typeof esquemaCanjeFirebase>;

// D-53, RN-CTA-A: POST /usuarios/yo/aceptar-terminos.
export const esquemaAceptarTerminos = z.strictObject(
  {
    version: z
      .string({ error: 'La versión de términos es obligatoria' })
      .refine((v) => v === VERSION_TERMINOS_VIGENTE, 'La versión de términos no es la vigente'),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía la versión vigente de los términos',
  },
);

export type EntradaAceptarTerminos = z.infer<typeof esquemaAceptarTerminos>;

export interface DatosTerminosAceptados {
  terminosAceptadosEn: string;
  versionTerminos: string;
  terminosVigentes: boolean;
}

// D-40, D-53, D-56: perfilCompleto es verdadero cuando el telefono no es nulo; terminosVigentes
// cuando acepto VERSION_TERMINOS_VIGENTE; urlFoto es una URL temporal privada (o null).
export interface UsuarioFirebase extends UsuarioSesion {
  urlFoto: string | null;
  perfilCompleto: boolean;
  terminosVigentes: boolean;
  versionTerminosVigente: string;
}

// D-40: lo devuelve POST /autenticacion/firebase; los mismos tokens de DatosSesion.
export interface DatosSesionFirebase {
  usuario: UsuarioFirebase;
  tokenAcceso: string;
  tokenRenovacion: string;
  // D-139: el correo nuevo ya era de otra cuenta; se sigue con el anterior.
  correoOcupado?: true;
}

// D-149: lo devuelve POST /autenticacion/panel/firebase; el token de renovacion viaja solo en cookie.
export interface DatosSesionPanel {
  usuario: UsuarioFirebase;
  tokenAcceso: string;
  correoOcupado?: true;
}

// D-149: lo devuelve POST /autenticacion/panel/renovar; la cookie se rota o se conserva en cabecera.
export interface DatosRenovacionPanel {
  tokenAcceso: string;
}

// D-149: POST /usuarios/yo/sesiones/cerrar-otras y POST /autenticacion/cerrar-sesiones.
export const esquemaCerrarSesiones = z.strictObject(
  {
    idToken: z
      .string({ error: 'El ID token es obligatorio' })
      .min(1, 'El ID token es obligatorio')
      .max(4096, 'El ID token no es válido'),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía el ID token de Firebase',
  },
);

export type EntradaCerrarSesiones = z.infer<typeof esquemaCerrarSesiones>;

// D-14, D-40: la forma de la sesion que guardan la app y el panel.
export interface DatosSesion {
  usuario: UsuarioSesion;
  tokenAcceso: string;
  tokenRenovacion: string;
}

// D-18: lo devuelve GET /usuarios/yo. Fechas en ISO 8601 UTC.
export interface MembresiaUsuario {
  id: string;
  rol: RolMembresia;
  barberoId: string | null; // PerfilBarbero activo (BARBERO o PROPIETARIO que atiende); null si no atiende (§10.1, D-18, D-150)
  // D-44, ADM-12, D-150: el del PerfilBarbero activo; null si no atiende. Se lee en cada peticion.
  puedeEditarHorario: boolean | null;
  barberia: { id: string; nombre: string };
}

// Invitaciones del usuario autenticado (ADM-04, CU-20, D-06): GET /invitaciones/mias y
// PATCH /invitaciones/:id. `id` es el de la Membresia.
export const RESPUESTAS_INVITACION = ['ACEPTAR', 'RECHAZAR'] as const;
export type RespuestaInvitacion = (typeof RESPUESTAS_INVITACION)[number];

export const esquemaRespuestaInvitacion = z.strictObject(
  {
    respuesta: z.enum(RESPUESTAS_INVITACION, { error: 'La respuesta debe ser ACEPTAR o RECHAZAR' }),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía la respuesta a la invitación',
  },
);

export type EntradaRespuestaInvitacion = z.infer<typeof esquemaRespuestaInvitacion>;

export const esquemaParametroInvitacion = z.object({
  id: z.uuid({ error: 'id debe ser un identificador válido' }),
});

export const esquemaInvitacion = z.object({
  id: z.uuid(),
  rol: z.enum(ROLES_MEMBRESIA),
  estado: z.enum(ESTADOS_MEMBRESIA),
  barberia: z.object({ id: z.uuid(), nombre: z.string() }),
});

export type Invitacion = z.infer<typeof esquemaInvitacion>;

export const esquemaRespuestaInvitaciones = z.object({ datos: z.array(esquemaInvitacion) });

export type RespuestaInvitaciones = z.infer<typeof esquemaRespuestaInvitaciones>;

// barberoId: el PerfilBarbero al aceptar (creado o reutilizado, D-06); null al rechazar.
export const esquemaInvitacionRespondida = esquemaInvitacion.extend({
  barberoId: z.uuid().nullable(),
});

export type InvitacionRespondida = z.infer<typeof esquemaInvitacionRespondida>;

export const esquemaRespuestaInvitacionRespondida = z.object({
  datos: esquemaInvitacionRespondida,
});

export type RespuestaInvitacionRespondida = z.infer<typeof esquemaRespuestaInvitacionRespondida>;

export interface LimitesIa {
  analisisDiarios: number;
  simulacionesMensuales: number;
}

export interface PerfilUsuario extends UsuarioFirebase {
  consentimientoIaEn: string | null;
  membresias: MembresiaUsuario[];
  // IA-07, D-76, D-102: simulaciones de "Pruebatelo" que le quedan este mes (sin bajar de 0) y el
  // inicio del mes siguiente en America/Guayaquil, en ISO UTC. El analisis no tiene contador.
  pruebasIaRestantes: number;
  renuevaEn: string;
  // D-128: limites configurados, para que la app no los escriba a mano. Opcional porque un perfil
  // guardado sin conexion puede no traerlos.
  limitesIa?: LimitesIa;
  // D-54, RN-NOT-C: cantidad de notificaciones propias con leidaEn nulo.
  notificacionesNoLeidas: number;
}

// D-17: lo devuelve renovar.
export interface DatosRenovacion {
  tokenAcceso: string;
  tokenRenovacion: string;
}

// Registrar barberia, POST /barberias (AUT-10, D-13, D-150, D-151). Reglas y zona horaria quedan por defecto.
// Misma regla que el nombre de Usuario: sin caracteres de control ni de formato (U+202E, U+200B...).
const SIN_CONTROL = /^[^\p{Cc}\p{Cf}]*$/u;

const esquemaLatitud = z
  .number({ error: 'La latitud debe ser un número' })
  .min(-90, 'La latitud debe estar entre -90 y 90')
  .max(90, 'La latitud debe estar entre -90 y 90');

const esquemaLongitud = z
  .number({ error: 'La longitud debe ser un número' })
  .min(-180, 'La longitud debe estar entre -180 y 180')
  .max(180, 'La longitud debe estar entre -180 y 180');

// D-151: celular personal opcional del propietario al registrar su barbería (solo celular Ecuador).
const esquemaCelularPropietario = z
  .string({ error: 'Escribe un celular válido' })
  .transform(limpiarCelular)
  .pipe(z.string().regex(/^09\d{8}$/, 'Escribe un celular válido (09XXXXXXXX)'))
  .transform(normalizarTelefono);

const esquemaBaseRegistroBarberia = z.strictObject(
  {
    nombre: z
      .string({ error: 'El nombre es obligatorio' })
      .trim()
      .min(3, 'El nombre debe tener al menos 3 caracteres')
      .max(80, 'El nombre debe tener como máximo 80 caracteres')
      .regex(SIN_CONTROL, 'El nombre no puede tener caracteres de control'),
    direccion: z
      .string({ error: 'La dirección es obligatoria' })
      .trim()
      .min(3, 'La dirección debe tener al menos 3 caracteres')
      .max(200, 'La dirección debe tener como máximo 200 caracteres')
      .regex(SIN_CONTROL, 'La dirección no puede tener caracteres de control'),
    telefono: esquemaTelefono,
    descripcion: z
      .string({ error: 'La descripción debe ser texto' })
      .trim()
      .max(500, 'La descripción debe tener como máximo 500 caracteres')
      .regex(SIN_CONTROL, 'La descripción no puede tener caracteres de control')
      .transform((descripcion) => (descripcion === '' ? null : descripcion))
      .optional(),
    // D-150: si es true, crea tambien el PerfilBarbero del propietario en la misma transaccion.
    tambienAtiende: z.boolean({ error: 'tambienAtiende debe ser verdadero o falso' }).optional(),
    // D-151: pin opcional en el mapa (juntas) y celular personal opcional (solo si no tenía).
    latitud: esquemaLatitud.optional(),
    longitud: esquemaLongitud.optional(),
    telefonoPropietario: esquemaCelularPropietario.optional(),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía los datos de la barbería',
  },
);

export const esquemaRegistroBarberia = esquemaBaseRegistroBarberia.refine(
  (barberia) => (barberia.latitud === undefined) === (barberia.longitud === undefined),
  { message: 'Envía latitud y longitud juntas', path: ['latitud'] },
);

export type EntradaRegistroBarberia = z.infer<typeof esquemaRegistroBarberia>;

// Lo devuelve POST /barberias: la barberia nace sin publicar (D-07) con su membresia PROPIETARIO.
export interface BarberiaRegistrada {
  id: string;
  nombre: string;
  descripcion: string | null;
  direccion: string;
  telefono: string;
  publicada: boolean;
  activo: boolean;
  membresia: { id: string; rol: RolMembresia; estado: EstadoMembresia };
}

// Editar la barberia, PATCH /barberias/:id (ADM-01): los campos de POST /barberias, todos opcionales
// pero al menos uno, con las mismas reglas. Estricto: un campo extra es DATOS_INVALIDOS.
// D-58: latitud y longitud (pin del mapa) viajan juntas: ambas numeros en rango o ambas null (quita el pin).
export const REDES_SOCIALES = [
  {
    id: 'instagram',
    nombre: 'Instagram',
    dominio: 'instagram.com',
    ejemplo: 'https://instagram.com/tu.perfil',
  },
  {
    id: 'facebook',
    nombre: 'Facebook',
    dominio: 'facebook.com',
    ejemplo: 'https://facebook.com/tu.perfil',
  },
  {
    id: 'tiktok',
    nombre: 'TikTok',
    dominio: 'tiktok.com',
    ejemplo: 'https://tiktok.com/@tu.perfil',
  },
  {
    id: 'youtube',
    nombre: 'YouTube',
    dominio: 'youtube.com',
    ejemplo: 'https://youtube.com/@tu-canal',
  },
] as const;

export type RedSocial = (typeof REDES_SOCIALES)[number]['id'];
export const URL_RED_SOCIAL_MAXIMO = 500;

const rutasPerfilRed: Record<RedSocial, RegExp> = {
  instagram: /^\/[a-z\d._]+\/?$/i,
  facebook: /^\/[a-z\d._-]+\/?$/i,
  tiktok: /^\/@[a-z\d._]+\/?$/i,
  youtube: /^\/(?:@[^/\s]+|(?:channel|c|user)\/[a-z\d_-]+)\/?$/i,
};

function esEnlaceRedSocial(valor: string, id: RedSocial): boolean {
  if (!SIN_CONTROL.test(valor) || valor.includes('\\')) return false;
  // Autoridad sin credenciales ni puertos. La misma comprobación funciona en web y React Native.
  const partes = /^https:\/\/([a-z\d.-]+)(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/i.exec(valor);
  if (!partes) return false;
  const [, dominio = '', camino = '', consulta = ''] = partes;
  const red = REDES_SOCIALES.find((red) => red.id === id);
  if (dominio.toLowerCase().replace(/^(?:www\.|m\.)/, '') !== red?.dominio) return false;
  try {
    const ruta = decodeURIComponent(camino);
    if (!SIN_CONTROL.test(ruta) || ruta.includes('\\')) return false;
    if (!rutasPerfilRed[id].test(ruta)) return false;
    if (id === 'facebook' && /^\/profile\.php$/i.test(ruta)) {
      return /^\d+$/.test(new URLSearchParams(consulta).get('id') ?? '');
    }
    if (id === 'facebook' && /\.php\/?$/i.test(ruta)) return false;
    return id !== 'instagram' || !/^\/(?:accounts|oauth|redirect|linkshim)\/?$/i.test(ruta);
  } catch {
    return false;
  }
}

const enlaceRedSocial = (red: RedSocial) =>
  z
    .string()
    .trim()
    .max(URL_RED_SOCIAL_MAXIMO)
    .refine(
      (valor) => valor === '' || esEnlaceRedSocial(valor, red),
      'Ingresa un enlace HTTPS de perfil válido',
    )
    .optional();

export type RedesSociales = Partial<Record<RedSocial, string>>;

export const esquemaRedesSociales = z
  .strictObject({
    instagram: enlaceRedSocial('instagram'),
    facebook: enlaceRedSocial('facebook'),
    tiktok: enlaceRedSocial('tiktok'),
    youtube: enlaceRedSocial('youtube'),
  })
  .transform((redes): RedesSociales =>
    Object.fromEntries(Object.entries(redes).filter(([, enlace]) => enlace)),
  );

export const camposRedesSocialesVacios: Readonly<Required<RedesSociales>> = {
  instagram: '',
  facebook: '',
  tiktok: '',
  youtube: '',
};

export const esquemaMisRedes = z.strictObject({
  enlaces: esquemaRedesSociales,
  publicar: z.boolean(),
});

export type MisRedes = z.infer<typeof esquemaMisRedes>;
export const esquemaRespuestaMisRedes = z.object({ datos: esquemaMisRedes });

export const PERFILES_MIS_REDES = ['propietario', 'barbero'] as const;
export type PerfilMisRedes = (typeof PERFILES_MIS_REDES)[number];

// D-150: permite al propietario que atiende leer/editar las redes de su perfil de barbero
// (?perfil=barbero) sin pisar las de propietario (?perfil=propietario o sin parametro).
export const esquemaConsultaMisRedes = z.strictObject(
  {
    perfil: z
      .enum(PERFILES_MIS_REDES, { error: 'El perfil debe ser propietario o barbero' })
      .optional(),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los parámetros de la consulta',
  },
);

export type ConsultaMisRedes = z.infer<typeof esquemaConsultaMisRedes>;

export const esquemaEdicionBarberia = esquemaBaseRegistroBarberia
  .omit({ tambienAtiende: true, telefonoPropietario: true, latitud: true, longitud: true })
  .partial()
  .extend({
    redesSociales: esquemaRedesSociales.optional(),
    latitud: esquemaLatitud.nullable().optional(),
    longitud: esquemaLongitud.nullable().optional(),
  })
  .refine(
    (barberia) => Object.values(barberia).some((valor) => valor !== undefined),
    'Envía al menos un dato de la barbería',
  )
  .refine(
    (barberia) =>
      (barberia.latitud === undefined) === (barberia.longitud === undefined) &&
      (barberia.latitud === null) === (barberia.longitud === null),
    { message: 'Envía latitud y longitud juntas (o ambas null)', path: ['latitud'] },
  );

export type EntradaEdicionBarberia = z.infer<typeof esquemaEdicionBarberia>;

// Lo devuelve PATCH /barberias/:id: la forma de POST /barberias mas la URL publica de la portada.
export interface BarberiaEditada extends BarberiaRegistrada {
  urlPortada: string | null;
  redesSociales?: RedesSociales;
  // D-58: pin del mapa; null sin coordenadas.
  latitud: number | null;
  longitud: number | null;
}

// PUT /barberias/:id/portada y PUT /barberias/:id/barberos/:barberoId/foto (ADM-01): URL publica.
export interface PortadaBarberia {
  urlPortada: string;
}

export interface FotoBarbero {
  urlFoto: string;
}

export interface MetaPaginacion {
  pagina: number;
  limite: number;
  total: number;
}

export interface RespuestaExito<T> {
  datos: T;
  meta?: MetaPaginacion;
}

export interface RespuestaError {
  error: {
    codigo: string;
    mensaje: string;
    detalles?: unknown;
  };
}

// Listado publico, GET /barberias (BUS-01 a BUS-04, D-07). q y servicio: 1 a 80 caracteres tras
// recortar; la API los busca sin tildes ni mayusculas y con % y _ literales.
const esquemaTextoBusqueda = (campo: string) =>
  z
    .string({ error: `${campo} debe ser texto` })
    .trim()
    .min(1, `${campo} no puede estar vacío`)
    .max(80, `${campo} debe tener como máximo 80 caracteres`)
    .regex(SIN_CONTROL, `${campo} no puede tener caracteres de control`);

// Boolean de query ("true" | "false"), como abierta.
const esquemaBanderaConsulta = (campo: string) =>
  z
    .enum(['true', 'false'], { error: `${campo} debe ser true o false` })
    .transform((valor) => valor === 'true')
    .optional();

// lat y lng (D-58, RN-BUS-A): numeros finitos en rango. Los mensajes nunca repiten el valor recibido.
const esquemaCoordenadaConsulta = (campo: string, maximo: number) =>
  z
    .string({ error: `${campo} debe ser un número` })
    .regex(/^-?\d{1,3}(\.\d{1,12})?$/, `${campo} debe ser un número`)
    .transform(Number)
    .refine((valor) => Math.abs(valor) <= maximo, `${campo} está fuera de rango`)
    .optional();

// lat y lng siempre juntos (D-58). Sin repetir los valores recibidos.
function exigirCoordenadasJuntas(
  consulta: { lat?: number | undefined; lng?: number | undefined },
  contexto: z.RefinementCtx,
): void {
  if ((consulta.lat === undefined) === (consulta.lng === undefined)) return;
  contexto.addIssue({
    code: 'custom',
    path: [consulta.lat === undefined ? 'lat' : 'lng'],
    message: 'lat y lng deben enviarse juntos',
  });
}

export const esquemaConsultaBarberias = z
  .strictObject(
    {
      q: esquemaTextoBusqueda('La búsqueda').optional(),
      servicio: esquemaTextoBusqueda('El servicio').optional(),
      // true: solo las abiertas ahora; false o ausente: todas.
      abierta: esquemaBanderaConsulta('abierta'),
      // true: solo con un horario libre hoy (T8.18, tope de 100 candidatas, ver busqueda.md).
      libreHoy: esquemaBanderaConsulta('libreHoy'),
      // D-144: lo mismo para manana (dia local de cada barberia). No va junto con libreHoy.
      libreManana: esquemaBanderaConsulta('libreManana'),
      // D-144: solo hasta esta distancia; exige lat y lng.
      radioKm: z
        .string({ error: 'radioKm debe ser un número entero' })
        .regex(/^\d{1,3}$/, 'radioKm debe ser un número entero')
        .transform(Number)
        .refine((valor) => valor >= 1 && valor <= 100, 'radioKm debe estar entre 1 y 100')
        .optional(),
      // D-144: promedio (redondeado a un decimal) con 3 resenas o mas.
      calificacionMinima: z
        .string({ error: 'calificacionMinima debe ser un número' })
        .regex(/^\d(\.\d)?$/, 'calificacionMinima debe ser un número con un decimal')
        .transform(Number)
        .refine((valor) => valor >= 1 && valor <= 5, 'calificacionMinima debe estar entre 1 y 5')
        .optional(),
      // true: solo las favoritas del usuario (publicadas y activas).
      favoritas: esquemaBanderaConsulta('favoritas'),
      orden: z
        .enum(['nombre', 'recomendado', 'cercania', 'valoracion'], {
          error: 'El orden debe ser nombre, recomendado, cercania o valoracion',
        })
        .default('nombre'),
      lat: esquemaCoordenadaConsulta('lat', 90),
      lng: esquemaCoordenadaConsulta('lng', 180),
      ...esquemaPaginacion.shape,
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa los filtros de la búsqueda',
    },
  )
  .superRefine((consulta, contexto) => {
    // lat y lng siempre juntos; cercania exige ambos (D-58).
    exigirCoordenadasJuntas(consulta, contexto);
    if (consulta.orden === 'cercania' && consulta.lat === undefined && consulta.lng === undefined) {
      contexto.addIssue({
        code: 'custom',
        path: ['lat'],
        message: 'El orden por cercanía requiere lat y lng',
      });
    }
    if (
      consulta.radioKm !== undefined &&
      consulta.lat === undefined &&
      consulta.lng === undefined
    ) {
      contexto.addIssue({
        code: 'custom',
        path: ['radioKm'],
        message: 'radioKm requiere lat y lng',
      });
    }
    if (consulta.libreHoy === true && consulta.libreManana === true) {
      contexto.addIssue({
        code: 'custom',
        path: ['libreManana'],
        message: 'Elige libreHoy o libreManana, no ambos',
      });
    }
  });

export type ConsultaBarberias = z.infer<typeof esquemaConsultaBarberias>;

// Fila del listado (BUS-01, BUS-09, D-58): tambien la usa GET /asesor-estilo/barberias.
export const esquemaBarberiaListada = z.object({
  id: z.uuid(),
  nombre: z.string(),
  direccion: z.string(),
  urlPortada: z.string().nullable(),
  // Zona IANA de la barberia: la app muestra proximoHorarioHoy en ella.
  zonaHoraria: z.string(),
  abierta: z.boolean(),
  // Adelanto de T8.18 (D-57, T8.15): decimal con 2 decimales ("0.00".."5.00") y conteo visible.
  calificacionPromedio: z.string().regex(/^\d+\.\d{2}$/),
  totalResenas: z.number().int().min(0),
  esFavorita: z.boolean(),
  // Km con 1 decimal; null sin lat/lng o sin coordenadas de la barberia.
  distanciaKm: z.number().nullable(),
  // Primer hueco libre de hoy (hora local de la barberia) en ISO UTC; null si no hay.
  proximoHorarioHoy: z.iso.datetime().nullable(),
  // D-144: primer hueco de manana, solo con libreManana=true. Opcional: una API anterior no lo envia.
  proximoHorarioManana: z.iso.datetime().nullable().optional(),
  // D-118: proxima apertura (ISO UTC) de una barberia cerrada y visible; null si esta abierta,
  // pausada o no abre en los proximos 7 dias.
  abreEn: z.iso.datetime().nullable(),
  // Servicio activo mas economico, texto con 2 decimales.
  precioDesde: z.string().regex(/^\d+\.\d{2}$/),
  // O4 (D-83): siempre true en Explorar/busqueda; puede ser false en favoritas=true.
  visibleParaClientes: z.boolean(),
  fechaRegresoEn: z.iso.datetime().nullable(),
});

export type BarberiaListada = z.infer<typeof esquemaBarberiaListada>;

export const esquemaRespuestaListadoBarberias = z.object({
  datos: z.array(esquemaBarberiaListada),
  meta: z.object({
    pagina: z.number().int(),
    limite: z.number().int(),
    total: z.number().int(),
  }),
});

export type RespuestaListadoBarberias = z.infer<typeof esquemaRespuestaListadoBarberias>;

// Detalle publico, GET /barberias/:id (BUS-05, BUS-08, D-32). Horas locales "HH:mm" de la barberia;
// diaSemana 0 = domingo a 6 = sabado; los dias sin fila no atienden. Instantes en ISO 8601 UTC.
const esquemaHoraLocal = z.string().regex(/^\d{2}:\d{2}$/);

export const esquemaHorarioBarberia = z.object({
  diaSemana: z.number().int().min(0).max(6),
  horaApertura: esquemaHoraLocal,
  horaCierre: esquemaHoraLocal,
  inicioPausa: esquemaHoraLocal.nullable(),
  finPausa: esquemaHoraLocal.nullable(),
});

export type HorarioBarberia = z.infer<typeof esquemaHorarioBarberia>;

// Bloqueo de toda la barberia que aun no termina y empieza dentro de diasMaxAnticipacion; sin motivo.
export const esquemaCierreBarberia = z.object({
  iniciaEn: z.iso.datetime(),
  terminaEn: z.iso.datetime(),
});

export type CierreBarberia = z.infer<typeof esquemaCierreBarberia>;

// ---------------------------------------------------------------------------------------------
// Reglas y anticipo (T9.11, ADM-10, ADM-15, D-61 a D-65, RN-PNL-A, RN-PAG-A)

export const TIPOS_ANTICIPO = ['FIJO', 'PORCENTAJE'] as const;
export const ALCANCES_ANTICIPO = ['TODOS', 'CON_AUSENCIAS'] as const;
export const MINUTOS_PAGO_ANTICIPO = [15, 30, 60] as const;
// D-80 (O1): AVISAR = el bloqueo del barbero se aplica y avisa; APROBAR = espera al propietario.
export const MODOS_BLOQUEOS = ['AVISAR', 'APROBAR'] as const;

export type ModoBloqueos = (typeof MODOS_BLOQUEOS)[number];

export type TipoAnticipo = (typeof TIPOS_ANTICIPO)[number];

// Las 4 reglas que ve cualquier usuario (RN-13).
export const esquemaReglasPublicas = z.object({
  minutosMinCancelacion: z.number().int(),
  minutosMinAnticipacion: z.number().int(),
  diasMaxAnticipacion: z.number().int(),
  maxCitasActivas: z.number().int(),
});

export type ReglasPublicas = z.infer<typeof esquemaReglasPublicas>;

// <reglas> completo: para el personal ACTIVO y la respuesta de PATCH /barberias/:id/reglas.
export const esquemaReglasBarberia = esquemaReglasPublicas.extend({
  anticipoActivo: z.boolean(),
  tipoAnticipo: z.enum(TIPOS_ANTICIPO),
  montoAnticipo: z
    .string()
    .regex(/^\d+\.\d{2}$/)
    .nullable(),
  porcentajeAnticipo: z.number().int().nullable(),
  minutosPagoAnticipo: z.number().int(),
  alcanceAnticipo: z.enum(ALCANCES_ANTICIPO),
  serviciosSinAnticipo: z.array(z.uuid()),
  anticipoDisponible: z.boolean(),
  modoBloqueos: z.enum(MODOS_BLOQUEOS),
});

export type ReglasBarberia = z.infer<typeof esquemaReglasBarberia>;

export const esquemaRespuestaReglas = z.object({ datos: esquemaReglasBarberia });

export type RespuestaReglas = z.infer<typeof esquemaRespuestaReglas>;

// Cuerpo de PATCH /barberias/:id/reglas: al menos un campo, estricto. La validacion cruzada sobre
// el estado resultante (anticipo activo con FIJO sin monto o PORCENTAJE sin porcentaje) la hace el servicio.
const entero = (campo: string, min: number, max: number) =>
  z
    .number({ error: `${campo} debe ser un número entero` })
    .int(`${campo} debe ser un número entero`)
    .min(min, `${campo} debe estar entre ${min} y ${max}`)
    .max(max, `${campo} debe estar entre ${min} y ${max}`);

const multiploDe15 = (campo: string, max: number) =>
  entero(campo, 0, max).multipleOf(15, `${campo} debe ser múltiplo de 15`);

export const esquemaEdicionReglas = z
  .strictObject(
    {
      minutosMinCancelacion: multiploDe15('minutosMinCancelacion', 2880),
      minutosMinAnticipacion: multiploDe15('minutosMinAnticipacion', 1440),
      diasMaxAnticipacion: entero('diasMaxAnticipacion', 1, 90),
      maxCitasActivas: entero('maxCitasActivas', 1, 10),
      anticipoActivo: z.boolean({ error: 'anticipoActivo debe ser verdadero o falso' }),
      tipoAnticipo: z.enum(TIPOS_ANTICIPO, { error: 'tipoAnticipo debe ser FIJO o PORCENTAJE' }),
      montoAnticipo: z
        .string({ error: 'El monto debe ser un texto, por ejemplo "2.00"' })
        .regex(/^\d{1,3}\.\d{2}$/, 'El monto debe tener 2 decimales, por ejemplo "2.00"')
        .refine(
          (monto) => BigInt(monto.replace('.', '')) >= 100n,
          'El monto debe estar entre 1.00 y 999.99',
        ),
      porcentajeAnticipo: entero('porcentajeAnticipo', 10, 50),
      minutosPagoAnticipo: z
        .number({ error: 'minutosPagoAnticipo debe ser 15, 30 o 60' })
        .refine(
          (minutos) => (MINUTOS_PAGO_ANTICIPO as readonly number[]).includes(minutos),
          'minutosPagoAnticipo debe ser 15, 30 o 60',
        ),
      alcanceAnticipo: z.enum(ALCANCES_ANTICIPO, {
        error: 'alcanceAnticipo debe ser TODOS o CON_AUSENCIAS',
      }),
      modoBloqueos: z.enum(MODOS_BLOQUEOS, {
        error: 'modoBloqueos debe ser AVISAR o APROBAR',
      }),
      serviciosSinAnticipo: z
        .array(z.uuid('Cada servicio debe ser un identificador válido'), {
          error: 'serviciosSinAnticipo debe ser una lista de identificadores',
        })
        .refine(
          (ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length,
          'Los servicios no se pueden repetir',
        ),
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Campos no permitidos: ${problema.keys.join(', ')}`
          : 'Envía las reglas de la barbería',
    },
  )
  .partial()
  .refine(
    (reglas) => Object.values(reglas).some((valor) => valor !== undefined),
    'Envía al menos una regla',
  );

export type EntradaEdicionReglas = z.infer<typeof esquemaEdicionReglas>;

// Texto decimal no negativo ("8.3", "10", "8.30") a centavos enteros, sin punto flotante.
function aCentavos(texto: string): bigint {
  const partes = /^(\d+)(?:\.(\d{1,2}))?$/.exec(texto);
  if (!partes) throw new RangeError(`Importe inválido: ${texto}`);
  return BigInt(partes[1]!) * 100n + BigInt((partes[2] ?? '').padEnd(2, '0'));
}

function deCentavos(centavos: bigint): string {
  return `${centavos / 100n}.${(centavos % 100n).toString().padStart(2, '0')}`;
}

// D-61, RN-PAG-A, ADM-15: monto del anticipo para un precio. Pura; centavos enteros (BigInt), la
// mitad redondea hacia arriba. FIJO usa montoAnticipo; PORCENTAJE, precio x porcentaje / 100. El
// resultado es como minimo 1.00 y nunca mayor que el precio. Devuelve texto con 2 decimales.
export function calcularMontoAnticipo(
  precio: string,
  configuracion: {
    tipoAnticipo: TipoAnticipo;
    montoAnticipo?: string | null;
    porcentajeAnticipo?: number | null;
  },
): string {
  const precioCentavos = aCentavos(precio);
  let bruto: bigint;
  if (configuracion.tipoAnticipo === 'FIJO') {
    if (configuracion.montoAnticipo == null) throw new RangeError('Falta montoAnticipo');
    const fijo = aCentavos(configuracion.montoAnticipo);
    const tope = precioCentavos / 2n;
    bruto = fijo > tope ? tope : fijo;
  } else {
    const porcentaje = configuracion.porcentajeAnticipo;
    if (porcentaje == null || !Number.isInteger(porcentaje) || porcentaje < 10 || porcentaje > 50) {
      throw new RangeError('porcentajeAnticipo debe ser un entero de 10 a 50');
    }
    bruto = (precioCentavos * BigInt(porcentaje) + 50n) / 100n;
  }
  const conMinimo = bruto < 100n ? 100n : bruto;
  return deCentavos(conMinimo > precioCentavos ? precioCentavos : conMinimo);
}

export const esquemaDetalleBarberia = z.object({
  listaEsperaDisponible: z.boolean().optional(),
  anticipoPosible: z.boolean().optional(),
  id: z.uuid(),
  nombre: z.string(),
  descripcion: z.string().nullable(),
  direccion: z.string(),
  telefono: z.string(),
  redesSociales: esquemaRedesSociales.optional(),
  redesPropietarios: z.array(esquemaRedesSociales).optional(),
  urlPortada: z.string().nullable(),
  abierta: z.boolean(),
  // "HH:mm" local en que termina el tramo actual (inicio de la pausa o cierre); null si esta cerrada.
  cierraA: esquemaHoraLocal.nullable(),
  calificacionPromedio: z.string().regex(/^\d+\.\d{2}$/),
  totalResenas: z.number().int().min(0),
  esFavorita: z.boolean(),
  precioDesde: z.string().regex(/^\d+\.\d{2}$/),
  // Pin del mapa (D-58): null sin coordenadas.
  latitud: z.number().min(-90).max(90).nullable(),
  longitud: z.number().min(-180).max(180).nullable(),
  horarios: z.array(esquemaHorarioBarberia),
  cierres: z.array(esquemaCierreBarberia),
  // Zona IANA de la barberia (T3.2): la app muestra en ella las horas de la disponibilidad.
  zonaHoraria: z.string(),
  // ADM-10: las 4 reglas publicas para cualquier usuario; un miembro ACTIVO recibe el <reglas> completo.
  reglas: z.union([esquemaReglasBarberia, esquemaReglasPublicas]),
  // O4 (D-83): estado de visibilidad temporal (200 "Cerrada temporalmente" por enlace o QR).
  visibleParaClientes: z.boolean(),
  fechaRegresoEn: z.iso.datetime().nullable(),
  // Solo para miembros ACTIVO de la barberia (D-32); nunca para el resto.
  publicada: z.boolean().optional(),
  activo: z.boolean().optional(),
});

export type DetalleBarberia = z.infer<typeof esquemaDetalleBarberia>;

export const esquemaRespuestaDetalleBarberia = z.object({ datos: esquemaDetalleBarberia });

export type RespuestaDetalleBarberia = z.infer<typeof esquemaRespuestaDetalleBarberia>;

const esquemaMetaTotal = z.object({ total: z.number().int() });

// Servicios activos, GET /barberias/:id/servicios (BUS-06, HU-BUS-02, RN-21). Sin paginar.
export const esquemaServicioBarberia = z.object({
  id: z.uuid(),
  nombre: z.string(),
  descripcion: z.string().nullable(),
  precio: z.string().regex(/^\d+\.\d{2}$/), // dinero como texto con 2 decimales ("25.00")
  duracionMinutos: z.number().int(),
  urlMiniatura: z.string().optional(),
});

export type ServicioBarberia = z.infer<typeof esquemaServicioBarberia>;

export const esquemaRespuestaServiciosBarberia = z.object({
  datos: z.array(esquemaServicioBarberia),
  meta: esquemaMetaTotal,
});

export type RespuestaServiciosBarberia = z.infer<typeof esquemaRespuestaServiciosBarberia>;

// Estilos de corte (D-49, D-131): lista unica para las etiquetas de los servicios, el portafolio y
// el asesor. Sale del diccionario de cortes (una prueba de la API comprueba que coinciden): `nombre`,
// `otrosNombres`, `familia`, `vista` y `descripcion` (su `debeVerse`) son los suyos. Las respuestas
// de la API solo llevan codigos: la lista va compilada en la app y en el panel.
export const FAMILIAS_CORTE = [
  'Degradados',
  'Taper y clásicos',
  'Rapados',
  'Cortos con textura',
  'Medios',
  'Mullet y crestas',
  'Largos',
  'Rizados y afro',
  'Trenzas y locs',
  'Tratamientos',
] as const;
export type FamiliaCorte = (typeof FAMILIAS_CORTE)[number];

export interface EstiloCorte {
  codigo: string;
  nombre: string;
  descripcion: string;
  // Apodos con los que tambien se busca el corte.
  otrosNombres: readonly string[];
  familia: FamiliaCorte;
  // Que foto usa la simulacion; sin foto de perfil, siempre la de frente.
  vista: 'frente' | 'perfil';
  // false: de catalogo. El propietario lo puede marcar, pero el asesor no lo sugiere ni lo simula.
  recomendable: boolean;
  popular: boolean;
}

export const ESTILOS_CORTE = [
  {
    codigo: 'fade',
    nombre: 'Fade medio',
    descripcion:
      'Transición suave de muy corto junto a la oreja a largo arriba, iniciada a media altura del lateral',
    otrosNombres: ['degradado medio', 'mid fade', 'difuminado', 'fade clásico'],
    familia: 'Degradados',
    vista: 'perfil',
    recomendable: true,
    popular: true,
  },
  {
    codigo: 'fade-bajo',
    nombre: 'Fade bajo',
    descripcion:
      'Franja corta y difuminada pegada a la oreja que continúa por la nuca, con el lateral superior todavía poblado',
    otrosNombres: ['low fade', 'degradado bajo'],
    familia: 'Degradados',
    vista: 'perfil',
    recomendable: true,
    popular: true,
  },
  {
    codigo: 'fade-alto',
    nombre: 'Fade alto',
    descripcion: 'Gran parte del lateral muy corta y transición alta hacia el cabello superior',
    otrosNombres: ['high fade', 'degradado alto'],
    familia: 'Degradados',
    vista: 'perfil',
    recomendable: true,
    popular: true,
  },
  {
    codigo: 'fade-piel',
    nombre: 'Fade a piel',
    descripcion: 'Piel visible junto a la oreja y la nuca que se oscurece poco a poco hacia arriba',
    otrosNombres: ['skin fade', 'bald fade', 'degradado a cero'],
    familia: 'Degradados',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'drop-fade',
    nombre: 'Drop fade',
    descripcion:
      'Degradado claramente visible, casi a piel abajo, con la línea curva que baja detrás de la oreja hacia la nuca',
    otrosNombres: ['degradado caído', 'degradado en caída'],
    familia: 'Degradados',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'burst-fade',
    nombre: 'Burst fade',
    descripcion:
      'Medio círculo casi a piel que rodea toda la oreja, con cabello arriba y en el centro de la nuca',
    otrosNombres: ['degradado en ráfaga', 'degradado redondo'],
    familia: 'Degradados',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'siete',
    nombre: 'Corte siete',
    descripcion:
      'Ángulo característico en lateral; conservar pelo detrás; la forma concreta debe coincidir con foto de referencia',
    otrosNombres: ['el siete', 'corte paisa', 'corte 7'],
    familia: 'Degradados',
    vista: 'perfil',
    recomendable: true,
    popular: true,
  },
  {
    codigo: 'temp-fade',
    nombre: 'Temp fade',
    descripcion:
      'Sien y patilla claramente difuminadas, casi a piel en el borde, y el resto del lateral con volumen',
    otrosNombres: [
      'degradado de sien',
      'brooklyn fade',
      'temple fade',
      'barbería local puede usar taper',
    ],
    familia: 'Degradados',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'fade-sombra',
    nombre: 'Fade sombra',
    descripcion: 'Laterales cortos con sombra uniforme de cabello en la base',
    otrosNombres: ['shadow fade', 'degradado suave', 'degradado con sombra'],
    familia: 'Degradados',
    vista: 'perfil',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'degradado-tijera',
    nombre: 'Degradado a tijera',
    descripcion: 'Laterales con largo visible que se reduce poco a poco hacia la oreja',
    otrosNombres: ['scissor fade', 'corte a tijera', 'tijera sobre peine'],
    familia: 'Degradados',
    vista: 'perfil',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'taper',
    nombre: 'Taper',
    descripcion: 'Lateral poblado y dos zonas pequeñas de transición cerca de patillas y nuca',
    otrosNombres: ['rebajado', 'conicado', 'taper fade', 'rebajado de patillas y nuca'],
    familia: 'Taper y clásicos',
    vista: 'perfil',
    recomendable: true,
    popular: true,
  },
  {
    codigo: 'taper-bajo',
    nombre: 'Taper bajo',
    descripcion: 'Lateral completo y poblado, con un difuminado pequeño en patilla y cuello',
    otrosNombres: ['low taper', 'taper fade bajo'],
    familia: 'Taper y clásicos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'taper-alto',
    nombre: 'Taper alto',
    descripcion:
      'Patilla y nuca claramente difuminadas desde arriba, casi a piel en el borde, con el lateral superior poblado',
    otrosNombres: ['high taper', 'taper fade alto'],
    familia: 'Taper y clásicos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'blowout',
    nombre: 'Blowout taper',
    descripcion: 'Cabello levantado y abierto con volumen parejo y bordes cortos y limpios',
    otrosNombres: ['taper blowout', 'corte soplado', 'blowout'],
    familia: 'Taper y clásicos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'clasico-corto',
    nombre: 'Clásico corto',
    descripcion: 'Silueta ordenada con laterales cortos y parte superior peinada',
    otrosNombres: ['corte de caballero', 'corte tradicional', 'short back and sides'],
    familia: 'Taper y clásicos',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'ejecutivo',
    nombre: 'Ejecutivo largo',
    descripcion: 'Cabello de largo medio peinado con caída suave y laterales a tijera',
    otrosNombres: ['corte old money', 'clásico largo', 'gentleman'],
    familia: 'Taper y clásicos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'side-part',
    nombre: 'Side part',
    descripcion: 'Raya lateral visible y cabello peinado hacia un solo lado',
    otrosNombres: ['raya al lado', 'corte de abogado'],
    familia: 'Taper y clásicos',
    vista: 'frente',
    recomendable: true,
    popular: true,
  },
  {
    codigo: 'raya-marcada',
    nombre: 'Raya marcada',
    descripcion: 'Línea fina afeitada que separa el lateral de la parte superior',
    otrosNombres: ['hard part', 'raya a navaja'],
    familia: 'Taper y clásicos',
    vista: 'perfil',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'slick-back',
    nombre: 'Slick back',
    descripcion: 'Cabello peinado hacia atrás desde la frente, con la frente despejada',
    otrosNombres: ['peinado hacia atrás', 'engominado', 'slicked back'],
    familia: 'Taper y clásicos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'comb-over',
    nombre: 'Comb over',
    descripcion: 'Cabello superior llevado hacia un lado con volumen sobre laterales degradados',
    otrosNombres: [
      'peinado lateral con fade',
      'peinado lateral',
      'comb over fade si lleva degradado',
    ],
    familia: 'Taper y clásicos',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'undercut',
    nombre: 'Undercut',
    descripcion: 'Escalón claro entre lados cortos uniformes y cabello largo arriba',
    otrosNombres: [
      'corte desconectado',
      'corte abajo',
      'corte inferior',
      'disconnected undercut si hay corte abrupto',
    ],
    familia: 'Taper y clásicos',
    vista: 'perfil',
    recomendable: true,
    popular: true,
  },
  {
    codigo: 'pompadour',
    nombre: 'Pompadour',
    descripcion: 'Copete alto y redondeado hacia atrás con frente despejada',
    otrosNombres: ['tupé', 'copete clásico'],
    familia: 'Taper y clásicos',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'quiff',
    nombre: 'Quiff',
    descripcion: 'Frente levantada con volumen y textura, sin quedar pegada hacia atrás',
    otrosNombres: ['copete', 'tupé desordenado'],
    familia: 'Taper y clásicos',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'buzz-cut',
    nombre: 'Buzz cut',
    descripcion:
      'Cabello muy corto y uniforme en toda la cabeza, con cuero cabelludo apenas visible',
    otrosNombres: ['rapado parejo', 'corte a máquina'],
    familia: 'Rapados',
    vista: 'frente',
    recomendable: true,
    popular: true,
  },
  {
    codigo: 'rapado-cero',
    nombre: 'Rapado al cero',
    descripcion: 'Sombra mínima de cabello en toda la cabeza',
    otrosNombres: ['al ras', 'corte coco', 'induction cut', 'no es afeitado a piel'],
    familia: 'Rapados',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'afeitado',
    nombre: 'Afeitado a navaja',
    descripcion: 'Piel lisa en toda la cabeza, sin cabello, con brillo natural',
    otrosNombres: ['calvo', 'cabeza afeitada'],
    familia: 'Rapados',
    vista: 'frente',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'buzz-fade',
    nombre: 'Buzz cut con fade',
    descripcion: 'Parte superior rapada con sombra más oscura que los laterales difuminados',
    otrosNombres: ['rapado degradado'],
    familia: 'Rapados',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'militar',
    nombre: 'Corte militar',
    descripcion: 'Laterales rapados hasta muy arriba y una franja corta encima',
    otrosNombres: ['high and tight', 'corte de cadete', 'corte de cadete por confirmar'],
    familia: 'Rapados',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'cepillo',
    nombre: 'Corte cepillo',
    descripcion: 'Cabello superior corto y erguido con altura uniforme',
    otrosNombres: ['brush cut', 'cepillado'],
    familia: 'Rapados',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'crew-cut',
    nombre: 'Crew cut',
    descripcion: 'Parte superior corta que aumenta ligeramente hacia la frente',
    otrosNombres: ['corte cadete suave', 'corte deportivo'],
    familia: 'Rapados',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'ivy-league',
    nombre: 'Ivy League',
    descripcion: 'Cabello corto con raya lateral suave y laterales rebajados',
    otrosNombres: ['corte universitario', 'princeton'],
    familia: 'Cortos con textura',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'cesar',
    nombre: 'César',
    descripcion: 'Cabello corto dirigido hacia adelante con borde frontal horizontal',
    otrosNombres: ['corte romano', 'caesar'],
    familia: 'Cortos con textura',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'french-crop',
    nombre: 'French crop',
    descripcion: 'Parte superior corta con textura y flequillo definido; laterales más cortos',
    otrosNombres: ['crop francés', 'corte crop'],
    familia: 'Cortos con textura',
    vista: 'frente',
    recomendable: true,
    popular: true,
  },
  {
    codigo: 'crop-texturizado',
    nombre: 'Crop texturizado',
    descripcion: 'Mechones cortos separados y flequillo irregular con acabado mate',
    otrosNombres: ['textured crop', 'crop desmechado'],
    familia: 'Cortos con textura',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'edgar',
    nombre: 'Edgar',
    descripcion:
      'Línea frontal recta y definida con una masa compacta de cabello arriba y laterales cortos',
    otrosNombres: ['takuache', 'corte cuh'],
    familia: 'Cortos con textura',
    vista: 'frente',
    recomendable: true,
    popular: true,
  },
  {
    codigo: 'flat-top',
    nombre: 'Flat top',
    descripcion: 'Superficie superior plana y horizontal con esquinas definidas',
    otrosNombres: ['corte plano', 'mesa'],
    familia: 'Cortos con textura',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'puntas',
    nombre: 'Cabello en puntas',
    descripcion: 'Mechones separados que apuntan hacia arriba',
    otrosNombres: ['spiky', 'parado con gel'],
    familia: 'Cortos con textura',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'faux-hawk',
    nombre: 'Falsa cresta',
    descripcion: 'Cabello reunido hacia el centro con altura suave y laterales con sombra',
    otrosNombres: ['faux hawk', 'fohawk'],
    familia: 'Cortos con textura',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'texturizado',
    nombre: 'Texturizado',
    descripcion: 'Mechones con movimiento y separación visible, acabado mate',
    otrosNombres: ['corte en capas cortas', 'desmechado'],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'flequillo-texturizado',
    nombre: 'Flequillo texturizado',
    descripcion: 'Flequillo con mechones irregulares que cubre parte de la frente',
    otrosNombres: [
      'textured fringe',
      'flequillo desmechado',
      'broccoli o alpaca si tiene volumen rizado',
    ],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'flequillo-lateral',
    nombre: 'Flequillo lateral',
    descripcion: 'Flequillo diagonal que cruza la frente hacia un lado',
    otrosNombres: ['side fringe', 'side swept'],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'cortinas',
    nombre: 'Cortinas',
    descripcion:
      'Raya central con dos mechones ligeros que enmarcan la frente, con puntas desmechadas',
    otrosNombres: ['curtains', 'corte librito', 'raya al medio'],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'coma',
    nombre: 'Peinado en coma',
    descripcion: 'Flequillo curvado en forma de coma que deja ver parte de la frente',
    otrosNombres: ['comma hair', 'flequillo coreano'],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'two-block',
    nombre: 'Two block',
    descripcion: 'Largo superior que cae sobre laterales cortos, con dos niveles diferenciados',
    otrosNombres: ['dos bloques', 'corte coreano'],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'hongo',
    nombre: 'Hongo',
    descripcion: 'Contorno redondo y continuo como un tazón, con puntas ligeras y sueltas',
    otrosNombres: ['bowl cut', 'corte tazón', 'corte champiñón'],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'mop-top',
    nombre: 'Mop top',
    descripcion: 'Mechones sueltos con movimiento que caen sobre la frente y rozan las orejas',
    otrosNombres: ['corte beatle', 'mod cut', 'mod cut relacionado', 'no sinónimo fijo'],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'shag',
    nombre: 'Shag',
    descripcion: 'Capas visibles y despeinadas con volumen en la coronilla',
    otrosNombres: ['shaggy', 'corte despeinado en capas'],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'wolf-cut',
    nombre: 'Wolf cut',
    descripcion: 'Volumen en la coronilla que se afina hacia una nuca larga y desmechada',
    otrosNombres: ['corte lobo'],
    familia: 'Medios',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'bro-flow',
    nombre: 'Bro flow',
    descripcion: 'Melena media que fluye hacia atrás y detrás de las orejas',
    otrosNombres: ['melena natural', 'flow'],
    familia: 'Medios',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'medio-capas',
    nombre: 'Medio en capas',
    descripcion: 'Cabello medio con capas suaves y puntas ligeras',
    otrosNombres: ['melena media', 'corte medio natural'],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'mullet',
    nombre: 'Mullet',
    descripcion: 'Frente y lados cortos y nuca claramente más larga',
    otrosNombres: ['corte ochentero', 'chocopanda'],
    familia: 'Mullet y crestas',
    vista: 'perfil',
    recomendable: true,
    popular: true,
  },
  {
    codigo: 'mullet-moderno',
    nombre: 'Mullet moderno',
    descripcion:
      'Transición gradual entre una parte superior texturizada y una nuca algo más larga',
    otrosNombres: ['mullet suave', 'mullet texturizado'],
    familia: 'Mullet y crestas',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'mullet-burst',
    nombre: 'Mullet con burst fade',
    descripcion: 'Semicírculo muy corto en la oreja y nuca larga que baja al cuello',
    otrosNombres: ['mullet degradado', 'mullet urbano'],
    familia: 'Mullet y crestas',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'mullet-rizado',
    nombre: 'Mullet rizado',
    descripcion: 'Rizos definidos arriba y en una nuca más larga',
    otrosNombres: ['mullet con rulos'],
    familia: 'Mullet y crestas',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'mohicano',
    nombre: 'Mohicano',
    descripcion: 'Franja central continua de la frente a la nuca con lados rapados',
    otrosNombres: ['cresta', 'mohawk'],
    familia: 'Mullet y crestas',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'mohicano-burst',
    nombre: 'Mohicano con burst fade',
    descripcion: 'Cresta ancha con laterales curvos difuminados alrededor de la oreja',
    otrosNombres: ['burst fade mohawk', 'cresta degradada'],
    familia: 'Mullet y crestas',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'colita',
    nombre: 'Colita',
    descripcion: 'Mechón fino y largo en el centro de la nuca con el resto corto',
    otrosNombres: ['rat tail', 'cola de rata'],
    familia: 'Mullet y crestas',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'largo-capas',
    nombre: 'Largo en capas',
    descripcion: 'Cabello largo con capas y movimiento que cae hacia los hombros',
    otrosNombres: ['melena en capas'],
    familia: 'Largos',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'largo-recto',
    nombre: 'Largo parejo',
    descripcion: 'Cabello largo con puntas al mismo nivel',
    otrosNombres: ['melena recta', 'un solo largo'],
    familia: 'Largos',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'melena-hombros',
    nombre: 'Melena a los hombros',
    descripcion: 'Melena suelta de borde limpio que llega como máximo a los hombros',
    otrosNombres: ['shoulder length'],
    familia: 'Largos',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'largo-ondulado',
    nombre: 'Largo ondulado',
    descripcion: 'Ondas naturales sueltas en cabello largo',
    otrosNombres: ['estilo surfista', 'surfer'],
    familia: 'Largos',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'largo-atras',
    nombre: 'Largo hacia atrás',
    descripcion: 'Cabello largo peinado hacia atrás con la frente despejada',
    otrosNombres: ['long slick back'],
    familia: 'Largos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'man-bun',
    nombre: 'Man bun',
    descripcion: 'Todo el cabello recogido en un moño en la parte alta de atrás',
    otrosNombres: ['moño', 'chongo'],
    familia: 'Largos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'top-knot',
    nombre: 'Top knot con undercut',
    descripcion: 'Moño alto con laterales y nuca muy cortos a la vista',
    otrosNombres: ['moño con lados rapados', 'samurái'],
    familia: 'Largos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'media-cola',
    nombre: 'Media cola',
    descripcion: 'Parte superior recogida y parte inferior suelta',
    otrosNombres: ['half up', 'medio recogido'],
    familia: 'Largos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'undercut-largo',
    nombre: 'Undercut largo',
    descripcion: 'Cabello largo que cae sobre laterales muy cortos',
    otrosNombres: ['largo desconectado'],
    familia: 'Largos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'rizado-fade',
    nombre: 'Rizado con fade',
    descripcion:
      'Laterales y nuca claramente degradados, casi a piel abajo, en contraste con los rizos definidos de arriba',
    otrosNombres: ['rulos con degradado', 'curly fade'],
    familia: 'Rizados y afro',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'rizado-taper',
    nombre: 'Rizado con taper',
    descripcion: 'Patilla y cuello claramente difuminados, con el volumen de rizos completo',
    otrosNombres: ['rulos con taper bajo'],
    familia: 'Rizados y afro',
    vista: 'perfil',
    recomendable: true,
    popular: true,
  },
  {
    codigo: 'rizado-flequillo',
    nombre: 'Rizado con flequillo',
    descripcion: 'Rizos definidos que caen sobre la frente',
    otrosNombres: ['curly fringe', 'rulos al frente'],
    familia: 'Rizados y afro',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'rizos-largos',
    nombre: 'Rizos largos',
    descripcion: 'Rizos largos y definidos con volumen redondeado',
    otrosNombres: ['melena rizada'],
    familia: 'Rizados y afro',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'afro-natural',
    nombre: 'Afro natural',
    descripcion: 'Silueta redonda y pareja de cabello afro con volumen',
    otrosNombres: ['afro', 'afro redondo'],
    familia: 'Rizados y afro',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'afro-corto',
    nombre: 'Afro corto',
    descripcion: 'Cabello afro corto, denso y parejo',
    otrosNombres: ['afro bajo', 'mini afro'],
    familia: 'Rizados y afro',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'afro-fade',
    nombre: 'Afro con fade',
    descripcion: 'Afro con volumen arriba y laterales difuminados',
    otrosNombres: ['afro degradado'],
    familia: 'Rizados y afro',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'high-top',
    nombre: 'High top fade',
    descripcion: 'Columna alta de cabello afro con superficie pareja y laterales muy cortos',
    otrosNombres: ['afro alto', 'corte alto'],
    familia: 'Rizados y afro',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'waves',
    nombre: 'Ondas de cepillado',
    descripcion: 'Patrón de ondas concéntricas en cabello muy corto',
    otrosNombres: ['waves', '360 waves', '180 waves si solo en zona superior'],
    familia: 'Rizados y afro',
    vista: 'frente',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'sponge-curls',
    nombre: 'Rizos con esponja',
    descripcion: 'Rizos pequeños y separados en la parte superior',
    otrosNombres: ['sponge twist', 'curl sponge'],
    familia: 'Rizados y afro',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'frohawk',
    nombre: 'Frohawk',
    descripcion: 'Franja central de afro con volumen y laterales cortos',
    otrosNombres: ['cresta afro'],
    familia: 'Rizados y afro',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'permanente',
    nombre: 'Permanente rizado',
    descripcion: 'Rizos uniformes de tamaño medio en la parte superior',
    otrosNombres: ['perm', 'rizado permanente'],
    familia: 'Rizados y afro',
    vista: 'frente',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'cornrows',
    nombre: 'Trenzas pegadas',
    descripcion: 'Hileras de trenzas pegadas de la frente a la nuca con divisiones limpias',
    otrosNombres: ['cornrows', 'trenzas africanas'],
    familia: 'Trenzas y locs',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'trenzas-fade',
    nombre: 'Trenzas con fade',
    descripcion: 'Trenzas en la parte superior y laterales difuminados',
    otrosNombres: ['braids fade'],
    familia: 'Trenzas y locs',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'box-braids',
    nombre: 'Box braids',
    descripcion: 'Trenzas individuales sueltas con divisiones cuadradas',
    otrosNombres: ['trenzas sueltas', 'trenzas en cuadros'],
    familia: 'Trenzas y locs',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'twists',
    nombre: 'Twists',
    descripcion: 'Mechones torcidos en espiral, separados y parejos',
    otrosNombres: ['torcidos', 'two strand twists'],
    familia: 'Trenzas y locs',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'locs-cortas',
    nombre: 'Locs cortas',
    descripcion: 'Locs cortas y separadas en la parte superior',
    otrosNombres: ['rastas cortas', 'dreadlocks cortos'],
    familia: 'Trenzas y locs',
    vista: 'perfil',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'locs-largas',
    nombre: 'Locs largas',
    descripcion: 'Locs largas y definidas que caen hacia los hombros',
    otrosNombres: ['rastas', 'dreadlocks'],
    familia: 'Trenzas y locs',
    vista: 'perfil',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'trenza-vikinga',
    nombre: 'Trenza vikinga',
    descripcion: 'Trenza gruesa central de la frente hacia atrás con lados rapados',
    otrosNombres: ['viking braid', 'trenza central'],
    familia: 'Trenzas y locs',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'taper-medio',
    nombre: 'Taper medio',
    descripcion:
      'Patilla y nuca claramente difuminadas, casi a piel en el borde, con el lateral superior poblado',
    otrosNombres: ['mid taper', 'taper fade medio'],
    familia: 'Taper y clásicos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'taper-piel',
    nombre: 'Taper a piel',
    descripcion:
      'Dos zonas pequeñas de piel, en patilla y borde de nuca, con el lateral lleno de cabello',
    otrosNombres: ['skin taper', 'bald taper'],
    familia: 'Taper y clásicos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'burr-cut',
    nombre: 'Burr cut',
    descripcion: 'Sombra de cabello uniforme, más visible que un rapado al cero',
    otrosNombres: ['rapado muy corto uniforme'],
    familia: 'Rapados',
    vista: 'frente',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'butch-cut',
    nombre: 'Butch cut',
    descripcion:
      'Cabello corto, parejo y denso en toda la cabeza, con una cobertura uniforme de frente a nuca',
    otrosNombres: ['buzz más largo', 'rapado parejo con cuerpo'],
    familia: 'Rapados',
    vista: 'frente',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'high-tight-recon',
    nombre: 'High and tight recon',
    descripcion: 'Parche superior estrecho, lados y espalda muy cortos',
    otrosNombres: ['recon', 'militar extremo'],
    familia: 'Rapados',
    vista: 'perfil',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'brush-up',
    nombre: 'Brush up',
    descripcion: 'Mechones con textura levantados hacia arriba y adelante en la zona del frente',
    otrosNombres: ['peinado hacia arriba', 'cepillado frontal'],
    familia: 'Cortos con textura',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'cesar-fade',
    nombre: 'César con fade',
    descripcion: 'Flequillo muy corto recto y transición lateral visible',
    otrosNombres: ['caesar fade'],
    familia: 'Cortos con textura',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'french-crop-taper',
    nombre: 'French crop con taper',
    descripcion: 'Flequillo corto, textura y laterales conservados salvo bordes',
    otrosNombres: ['crop francés con taper fade'],
    familia: 'Cortos con textura',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'edgar-texturizado',
    nombre: 'Edgar texturizado',
    descripcion: 'Bloque frontal recto y parte superior de textura marcada',
    otrosNombres: ['fluffy Edgar', 'Edgar desmechado'],
    familia: 'Cortos con textura',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'mod-cut',
    nombre: 'Mod cut moderno',
    descripcion: 'Capas livianas con puntas separadas en todo el contorno, flequillo suelto',
    otrosNombres: ['modern mod', 'corte mod'],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'flequillo-angular',
    nombre: 'Flequillo angular',
    descripcion: 'Borde del flequillo en diagonal, más largo hacia un lado de la frente',
    otrosNombres: ['angular fringe', 'flequillo diagonal'],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'dandy-cut',
    nombre: 'Dandy cut',
    descripcion: 'Contorno suave con mechones sueltos, transición discreta y flequillo ligero',
    otrosNombres: ['corte dandy coreano', 'dandy hair'],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'brush-back',
    nombre: 'Brush back texturizado',
    descripcion: 'Textura y mechones separados dirigidos atrás, acabado natural',
    otrosNombres: ['peinado atrás natural', 'brushed back'],
    familia: 'Medios',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'cortinas-onduladas',
    nombre: 'Cortinas onduladas',
    descripcion: 'Apertura central, ondas simétricas aproximadas, movimiento natural',
    otrosNombres: ['wavy curtains', 'raya al medio ondulada'],
    familia: 'Medios',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'south-of-france',
    nombre: 'South of France',
    descripcion: 'Semicírculo corto junto a orejas y banda ancha de rizo que continúa atrás',
    otrosNombres: ['south of france fade', 'cresta afro baja'],
    familia: 'Mullet y crestas',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'coleta-completa',
    nombre: 'Coleta completa',
    descripcion:
      'Una sola cola de caballo visible atrás, con los laterales largos peinados hacia ella',
    otrosNombres: ['ponytail', 'cola de caballo'],
    familia: 'Largos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'coleta-undercut',
    nombre: 'Coleta con undercut',
    descripcion: 'Laterales muy cortos y el largo de arriba recogido atrás en una coleta',
    otrosNombres: ['undercut ponytail'],
    familia: 'Largos',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'finger-coils',
    nombre: 'Finger coils',
    descripcion: 'Espirales pequeñas, sueltas y ordenadas en toda la parte de arriba',
    otrosNombres: ['rizos con dedos', 'bobinas'],
    familia: 'Rizados y afro',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'bantu-knots',
    nombre: 'Bantu knots',
    descripcion: 'Pequeños nudos elevados, separados por líneas de sección limpias',
    otrosNombres: ['nudos bantú', 'moñitos seccionados'],
    familia: 'Rizados y afro',
    vista: 'frente',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'stitch-braids',
    nombre: 'Stitch braids',
    descripcion: 'Líneas pequeñas repetidas a ambos lados de cada trenza; hileras visibles',
    otrosNombres: ['trenzas stitch', 'cornrows con secciones marcadas'],
    familia: 'Trenzas y locs',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'dos-cornrows',
    nombre: 'Dos trenzas pegadas',
    descripcion: 'Dos hileras principales simétricas y raya central visible',
    otrosNombres: ['two cornrows', 'dos trenzas holandesas'],
    familia: 'Trenzas y locs',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'cornrows-zigzag',
    nombre: 'Cornrows en zigzag',
    descripcion: 'Diseño geométrico visible en las divisiones entre trenzas',
    otrosNombres: ['zig zag braids', 'trenzas con dibujo'],
    familia: 'Trenzas y locs',
    vista: 'perfil',
    recomendable: true,
    popular: false,
  },
  {
    codigo: 'starter-locs',
    nombre: 'Starter locs',
    descripcion: 'Mechones pequeños, sueltos y separados en toda la cabeza',
    otrosNombres: ['locs iniciales', 'inicio de locs'],
    familia: 'Trenzas y locs',
    vista: 'frente',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'freeform-locs',
    nombre: 'Freeform locs',
    descripcion: 'Locs de grosor irregular con distribución natural',
    otrosNombres: ['locs de forma libre', 'locs naturales'],
    familia: 'Trenzas y locs',
    vista: 'perfil',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'barrel-twists',
    nombre: 'Barrel twists de locs',
    descripcion: 'Rollos elevados y longitudinales formados con varias locs',
    otrosNombres: ['barrel twists', 'locs en rollos'],
    familia: 'Trenzas y locs',
    vista: 'perfil',
    recomendable: false,
    popular: false,
  },
  {
    codigo: 'down-perm',
    nombre: 'Down perm',
    descripcion: 'Laterales con cabello, pegados a la cabeza y con poco volumen',
    otrosNombres: ['permanente de control lateral', 'downperm'],
    familia: 'Tratamientos',
    vista: 'perfil',
    recomendable: false,
    popular: false,
  },
] as const satisfies readonly EstiloCorte[];

export type CodigoEstiloCorte = (typeof ESTILOS_CORTE)[number]['codigo'];

// «Los mas pedidos», en orden. Solo ordena: no recomienda.
export const ESTILOS_POPULARES: readonly CodigoEstiloCorte[] = [
  'fade-bajo',
  'fade',
  'taper',
  'fade-alto',
  'french-crop',
  'edgar',
  'buzz-cut',
  'siete',
  'mullet',
  'side-part',
  'rizado-taper',
  'undercut',
];

function sinTildes(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// Buscador de la app y del panel: por nombre y otros nombres, sin tildes ni mayusculas. Sin texto,
// devuelve la lista entera.
export function buscarEstilos(texto: string): (typeof ESTILOS_CORTE)[number][] {
  const pedido = sinTildes(texto).trim();
  return ESTILOS_CORTE.filter((estilo) =>
    [estilo.nombre, ...estilo.otrosNombres].some((nombre) => sinTildes(nombre).includes(pedido)),
  );
}

const CODIGOS_ESTILOS_CORTE = ESTILOS_CORTE.map((estilo) => estilo.codigo) as [
  CodigoEstiloCorte,
  ...CodigoEstiloCorte[],
];

export function esCodigoEstiloCorte(codigo: string): codigo is CodigoEstiloCorte {
  return (CODIGOS_ESTILOS_CORTE as readonly string[]).includes(codigo);
}

export const esquemaCodigoEstiloCorte = z.enum(CODIGOS_ESTILOS_CORTE, {
  error: 'Usa un código de la lista de estilos',
});

// Miniatura publica de portafolio (E4D.F, D-74): usada en barberos y en "Donde hacertelo".
export const esquemaMiniaturaPortafolio = z.object({
  id: z.uuid(),
  url: z.string(),
  estilo: esquemaCodigoEstiloCorte,
});

export type MiniaturaPortafolio = z.infer<typeof esquemaMiniaturaPortafolio>;

// GET /barberias/:id/barberos (BUS-07, D-74): estilo filtra las miniaturas y prioriza los perfiles.
// servicioId prioriza las miniaturas por las etiquetas del servicio cuando no hay un estilo explícito.
export const esquemaConsultaBarberosBarberia = z.strictObject(
  {
    estilo: esquemaCodigoEstiloCorte.optional(),
    servicioId: esquemaUuid.optional(),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los parámetros enviados',
  },
);

export type ConsultaBarberosBarberia = z.infer<typeof esquemaConsultaBarberosBarberia>;

// Barberos, GET /barberias/:id/barberos (BUS-07, E4D.A/T10.2, E4D.F/D-74). id es el PerfilBarbero;
// servicios son ids de servicios activos; calificacionPromedio y totalResenas se calculan con resenas
// visibles (oculta = false). totalTrabajos y hasta 3 miniaturasPortafolio (del estilo si vino ?estilo=).
// cantidadTrabajosEstilo solo se incluye cuando vino ?estilo=. Sin datos de contacto. Sin paginar.
export const esquemaBarberoBarberia = z.object({
  id: z.uuid(),
  nombreVisible: z.string(),
  urlFoto: z.string().nullable(),
  redesSociales: esquemaRedesSociales.optional(),
  servicios: z.array(z.uuid()),
  calificacionPromedio: z.string().regex(/^\d+\.\d{2}$/),
  totalResenas: z.number().int().min(0),
  totalTrabajos: z.number().int().min(0),
  miniaturasPortafolio: z.array(esquemaMiniaturaPortafolio),
  cantidadTrabajosEstilo: z.number().int().min(0).optional(),
  // D-123: hasta 2 estilos más repetidos en su portafolio público (vacío con menos de 3 trabajos).
  // Opcional en el contrato: la API siempre lo envía y la app trata su ausencia como vacío.
  estilosFrecuentes: z.array(esquemaCodigoEstiloCorte).max(2).optional(),
});

export type BarberoBarberia = z.infer<typeof esquemaBarberoBarberia>;

export const esquemaRespuestaBarberosBarberia = z.object({
  datos: z.array(esquemaBarberoBarberia),
  meta: esquemaMetaTotal,
});

export type RespuestaBarberosBarberia = z.infer<typeof esquemaRespuestaBarberosBarberia>;

// GET /barberias/:id/barberos/proximos-turnos (BUS-07, D-123): primer inicio libre de cada barbero del
// listado público en hoy y los 6 días siguientes (zona de la barbería), ISO 8601 UTC o null. Con
// servicioId usa su duración y los barberos que no lo ofrecen devuelven null. Solo estos dos campos.
export const esquemaConsultaProximosTurnos = z.strictObject(
  { servicioId: esquemaUuid.optional() },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los parámetros enviados',
  },
);

export type ConsultaProximosTurnos = z.infer<typeof esquemaConsultaProximosTurnos>;

export const esquemaProximoTurnoBarbero = z.strictObject({
  barberoId: z.uuid(),
  proximoTurno: z.iso.datetime().nullable(),
});

export type ProximoTurnoBarbero = z.infer<typeof esquemaProximoTurnoBarbero>;

export const esquemaRespuestaProximosTurnos = z.object({
  datos: z.array(esquemaProximoTurnoBarbero),
  meta: esquemaMetaTotal,
});

export type RespuestaProximosTurnos = z.infer<typeof esquemaRespuestaProximosTurnos>;

// D-109: detalle para reservar con un perfil concreto, aunque no tenga servicios activos.
export const esquemaPerfilBarberoReserva = esquemaBarberoBarberia
  .pick({ nombreVisible: true, urlFoto: true })
  .extend({
    barberia: esquemaDetalleBarberia.pick({ id: true, nombre: true }),
    servicios: z.array(esquemaServicioBarberia.pick({ id: true, nombre: true })),
    aceptaReservas: z.boolean(),
  });

export type PerfilBarberoReserva = z.infer<typeof esquemaPerfilBarberoReserva>;

export const esquemaRespuestaPerfilBarberoReserva = z.object({
  datos: esquemaPerfilBarberoReserva,
});

export type RespuestaPerfilBarberoReserva = z.infer<typeof esquemaRespuestaPerfilBarberoReserva>;

// Servicios de la barberia en Gestion (ADM-02, ADM-14, RN-21, RN-22, D-49): rol P.
// - POST /barberias/:id/servicios: nombre 1 a 80 (unico en la barberia; lo revisa la API),
//   descripcion hasta 300 (vacia: null), etiquetasEstilo codigos de ESTILOS_CORTE sin repetir
//   (por defecto []), precio > 0 con 2 decimales y duracionMinutos multiplo de 15 de 15 a 240.
// - PATCH /barberias/:id/servicios/:servicioId: los mismos y `activo`, al menos uno; etiquetasEstilo
//   reemplaza el conjunto. Nunca se elimina (RN-21).
const esquemaEtiquetasEstilo = z
  .array(esquemaCodigoEstiloCorte, {
    error: 'Las etiquetas deben ser una lista de códigos de estilo',
  })
  .refine(
    (codigos) => new Set(codigos).size === codigos.length,
    'Las etiquetas no se pueden repetir',
  );

const camposServicio = {
  nombre: z
    .string({ error: 'El nombre es obligatorio' })
    .trim()
    .min(1, 'El nombre es obligatorio')
    .max(80, 'El nombre debe tener como máximo 80 caracteres')
    .regex(SIN_CONTROL, 'El nombre no puede tener caracteres de control'),
  descripcion: z
    .string({ error: 'La descripción debe ser texto' })
    .trim()
    .max(300, 'La descripción debe tener como máximo 300 caracteres')
    .regex(SIN_CONTROL, 'La descripción no puede tener caracteres de control')
    .transform((descripcion) => (descripcion === '' ? null : descripcion)),
  // Decimal(8,2): hasta 999999.99.
  precio: z
    .string({ error: 'El precio es obligatorio, como texto (por ejemplo "25.00")' })
    .regex(/^\d{1,6}\.\d{2}$/, 'El precio debe tener 2 decimales, por ejemplo "25.00"')
    .refine((precio) => Number(precio) > 0, 'El precio debe ser mayor que 0'),
  duracionMinutos: z
    .number({ error: 'La duración es obligatoria, en minutos' })
    .int('La duración debe ser un número entero de minutos')
    .min(15, 'La duración mínima es 15 minutos')
    .max(240, 'La duración máxima es 240 minutos')
    .multipleOf(15, 'La duración debe ser múltiplo de 15 minutos'),
};

const errorCuerpoServicio = (problema: { code: string; keys?: string[] }) =>
  problema.code === 'unrecognized_keys'
    ? `Campos no permitidos: ${(problema.keys ?? []).join(', ')}`
    : 'Envía los datos del servicio';

export const esquemaEntradaServicio = z.strictObject(
  {
    ...camposServicio,
    descripcion: camposServicio.descripcion.optional(),
    etiquetasEstilo: esquemaEtiquetasEstilo.default([]),
  },
  { error: errorCuerpoServicio },
);

export type EntradaServicio = z.infer<typeof esquemaEntradaServicio>;

export const esquemaEdicionServicio = z
  .strictObject(
    {
      ...camposServicio,
      etiquetasEstilo: esquemaEtiquetasEstilo,
      activo: z.boolean({ error: 'activo debe ser verdadero o falso' }),
      // D-62: el servicio no pide anticipo aunque la barberia lo active.
      sinAnticipo: z.boolean({ error: 'sinAnticipo debe ser verdadero o falso' }),
    },
    { error: errorCuerpoServicio },
  )
  .partial()
  .refine(
    (servicio) => Object.values(servicio).some((valor) => valor !== undefined),
    'Envía al menos un dato del servicio',
  );

export type EntradaEdicionServicio = z.infer<typeof esquemaEdicionServicio>;

// GET /barberias/:id/servicios?incluirInactivos=true (Hueco 3): solo P. Sin el parametro es el
// listado publico (esquemaServicioBarberia).
export const esquemaConsultaServiciosGestion = z.strictObject(
  {
    incluirInactivos: z.literal('true', { error: 'incluirInactivos solo acepta true' }),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los parámetros de la consulta',
  },
);

export type ConsultaServiciosGestion = z.infer<typeof esquemaConsultaServiciosGestion>;

// <servicio> de Gestion: con etiquetasEstilo y activo (el publico no los trae).
export const esquemaServicioGestion = z.object({
  id: z.uuid(),
  nombre: z.string(),
  descripcion: z.string().nullable(),
  etiquetasEstilo: z.array(z.enum(CODIGOS_ESTILOS_CORTE)),
  precio: z.string().regex(/^\d+\.\d{2}$/), // dinero como texto con 2 decimales ("25.00")
  duracionMinutos: z.number().int(),
  activo: z.boolean(),
  // D-62: no pide anticipo aunque la barberia lo active (solo Gestion; el publico no lo expone).
  sinAnticipo: z.boolean(),
});

export type ServicioGestion = z.infer<typeof esquemaServicioGestion>;

export const esquemaRespuestaServicioGestion = z.object({ datos: esquemaServicioGestion });

export type RespuestaServicioGestion = z.infer<typeof esquemaRespuestaServicioGestion>;

export const esquemaRespuestaServiciosGestion = z.object({
  datos: z.array(esquemaServicioGestion),
  meta: esquemaMetaTotal,
});

export type RespuestaServiciosGestion = z.infer<typeof esquemaRespuestaServiciosGestion>;

// Horarios de la barberia y de cada barbero (ADM-05, ADM-06, RN-05, RN-10, RN-24, D-31, D-44).
// - PUT /barberias/:id/horarios `{ barberoId?, horarios }`: reemplaza todo el horario general (sin
//   barberoId) o el del barbero (id del PerfilBarbero); un dia sin fila queda cerrado (D-31). Horas
//   locales HH:mm en bloques de 15 minutos (RN-10), diaSemana 0 (domingo) a 6 sin repetir, cierre
//   posterior a la apertura y pausa completa (las dos horas o ninguna) dentro del horario.
//   El horario de un barbero fuera del general responde FUERA_DE_HORARIO (RN-05; lo revisa la API).
// - GET /barberias/:id/horarios ?barberoId: barberoId nulo en la respuesta = horario general.
const esquemaHoraBloque = (campo: string) =>
  z
    .string({ error: `${campo} debe ser una hora HH:mm` })
    .regex(
      /^([01]\d|2[0-3]):(00|15|30|45)$/,
      `${campo} debe ser una hora HH:mm en bloques de 15 minutos`,
    );

export const esquemaDiaHorario = z
  .strictObject(
    {
      diaSemana: z
        .number({ error: 'diaSemana debe ser un número de 0 (domingo) a 6 (sábado)' })
        .int('diaSemana debe ser un número entero de 0 a 6')
        .min(0, 'diaSemana debe estar entre 0 y 6')
        .max(6, 'diaSemana debe estar entre 0 y 6'),
      horaApertura: esquemaHoraBloque('horaApertura'),
      horaCierre: esquemaHoraBloque('horaCierre'),
      inicioPausa: esquemaHoraBloque('inicioPausa').nullable().optional(),
      finPausa: esquemaHoraBloque('finPausa').nullable().optional(),
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Campos no permitidos: ${problema.keys.join(', ')}`
          : 'Envía cada día con diaSemana, horaApertura y horaCierre',
    },
  )
  .superRefine((dia, contexto) => {
    // Las horas HH:mm ya validadas se comparan como texto.
    if (dia.horaCierre <= dia.horaApertura) {
      contexto.addIssue({
        code: 'custom',
        path: ['horaCierre'],
        message: 'La hora de cierre debe ser posterior a la de apertura',
      });
    }
    const inicio = dia.inicioPausa ?? null;
    const fin = dia.finPausa ?? null;
    if (inicio === null && fin === null) return;
    if (inicio === null || fin === null) {
      contexto.addIssue({
        code: 'custom',
        path: [inicio === null ? 'inicioPausa' : 'finPausa'],
        message: 'La pausa necesita inicioPausa y finPausa',
      });
      return;
    }
    if (fin <= inicio) {
      contexto.addIssue({
        code: 'custom',
        path: ['finPausa'],
        message: 'El fin de la pausa debe ser posterior a su inicio',
      });
    }
    if (inicio < dia.horaApertura || fin > dia.horaCierre) {
      contexto.addIssue({
        code: 'custom',
        path: [inicio < dia.horaApertura ? 'inicioPausa' : 'finPausa'],
        message: 'La pausa debe estar dentro del horario',
      });
    }
  });

export type DiaHorario = z.infer<typeof esquemaDiaHorario>;

export const esquemaEntradaHorarios = z.strictObject(
  {
    barberoId: z.uuid({ error: 'barberoId debe ser un identificador válido' }).optional(),
    horarios: z
      .array(esquemaDiaHorario, { error: 'horarios debe ser una lista de días' })
      .max(7, 'Un horario tiene como máximo 7 días')
      .superRefine((dias, contexto) => {
        const vistos = new Set<number>();
        dias.forEach((dia, indice) => {
          if (vistos.has(dia.diaSemana)) {
            contexto.addIssue({
              code: 'custom',
              path: [indice, 'diaSemana'],
              message: 'Cada día de la semana puede ir una sola vez',
            });
          }
          vistos.add(dia.diaSemana);
        });
      }),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía la lista de horarios',
  },
);

export type EntradaHorarios = z.infer<typeof esquemaEntradaHorarios>;

export const esquemaConsultaHorarios = z.strictObject(
  {
    barberoId: z.uuid({ error: 'barberoId debe ser un identificador válido' }).optional(),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los parámetros de la consulta',
  },
);

export type ConsultaHorarios = z.infer<typeof esquemaConsultaHorarios>;

// Una fila de HorarioAtencion; barberoId nulo = horario general de la barberia.
export const esquemaHorarioAtencion = z.object({
  barberoId: z.uuid().nullable(),
  diaSemana: z.number().int().min(0).max(6),
  horaApertura: esquemaHoraLocal,
  horaCierre: esquemaHoraLocal,
  inicioPausa: esquemaHoraLocal.nullable(),
  finPausa: esquemaHoraLocal.nullable(),
});

export type HorarioAtencion = z.infer<typeof esquemaHorarioAtencion>;

export const esquemaRespuestaHorarios = z.object({ datos: z.array(esquemaHorarioAtencion) });

export type RespuestaHorarios = z.infer<typeof esquemaRespuestaHorarios>;

// RN-24: cita PENDIENTE (vigente) o CONFIRMADA futura que ya no cabe en el horario nuevo. No se
// cancela: el propietario decide qué hacer con ella.
export const esquemaCitaAfectada = z.object({
  id: z.uuid(),
  iniciaEn: z.iso.datetime(),
  terminaEn: z.iso.datetime(),
  barbero: z.object({ id: z.uuid(), nombreVisible: z.string() }),
  servicio: z.object({ id: z.uuid(), nombre: z.string() }),
});

export type CitaAfectada = z.infer<typeof esquemaCitaAfectada>;

export const esquemaHorariosActualizados = z.object({
  horarios: z.array(esquemaHorarioAtencion),
  citasAfectadas: z.array(esquemaCitaAfectada),
});

export type HorariosActualizados = z.infer<typeof esquemaHorariosActualizados>;

export const esquemaRespuestaHorariosActualizados = z.object({
  datos: esquemaHorariosActualizados,
});

export type RespuestaHorariosActualizados = z.infer<typeof esquemaRespuestaHorariosActualizados>;

// Personal de la barberia (ADM-03, ADM-04, ADM-12, RN-23, RN-25, RN-ADM-D, D-06, D-08, D-15, D-45; rol P).
// - GET /barberias/:id/personal ?pagina&limite (maximo 50): por nombre del usuario. barbero es null
//   en INVITADO o sin PerfilBarbero; citasFuturas = PENDIENTE (vigente) y CONFIRMADA futuras.
// - POST /barberias/:id/personal/invitaciones { correo }: 201 { datos: { correo } } identico exista
//   o no la cuenta (RN-ADM-D). Limite por barberia: INVITACIONES_LIMITE_POR_HORA (D-15).
// - PATCH /barberias/:id/personal/:membresiaId: al menos un campo. estado ACTIVO solo desde
//   INACTIVO con PerfilBarbero; INACTIVO tambien cancela una invitacion. serviciosIds reemplaza el
//   conjunto de servicios del barbero (de la barberia, activos o no; si no, NO_ENCONTRADO).
//   serviciosIds, puedeEditarHorario y nombreVisible solo para barberos con PerfilBarbero.
//   BARBERO_CON_CITAS (RN-25), ULTIMO_PROPIETARIO (D-08).
export const ESTADOS_EDICION_PERSONAL = ['ACTIVO', 'INACTIVO'] as const;

export const esquemaConsultaPersonal = z.strictObject(esquemaPaginacion.shape, {
  error: (problema) =>
    problema.code === 'unrecognized_keys'
      ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
      : 'Revisa los parámetros de la consulta',
});

export type ConsultaPersonal = z.infer<typeof esquemaConsultaPersonal>;

export const esquemaInvitacionPersonal = z.strictObject(
  { correo: esquemaCorreo },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía el correo de la persona que invitas',
  },
);

export type EntradaInvitacionPersonal = z.infer<typeof esquemaInvitacionPersonal>;

export const esquemaNombreVisible = z
  .string({ error: 'El nombre visible debe ser texto' })
  .trim()
  .min(1, 'El nombre visible no puede estar vacío')
  .max(80, 'El nombre visible debe tener como máximo 80 caracteres')
  .regex(SIN_CONTROL, 'El nombre visible no puede tener caracteres de control');

const esquemaServiciosIds = z
  .array(z.uuid('Cada servicio debe ser un identificador válido'), {
    error: 'serviciosIds debe ser una lista de identificadores',
  })
  .refine(
    (ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length,
    'Los servicios no se pueden repetir',
  );

export const esquemaEdicionPersonal = z
  .strictObject(
    {
      estado: z.enum(ESTADOS_EDICION_PERSONAL, { error: 'El estado debe ser ACTIVO o INACTIVO' }),
      atiende: z.boolean({ error: 'atiende debe ser verdadero o falso' }),
      serviciosIds: esquemaServiciosIds,
      puedeEditarHorario: z.boolean({ error: 'puedeEditarHorario debe ser verdadero o falso' }),
      nombreVisible: esquemaNombreVisible,
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Campos no permitidos: ${problema.keys.join(', ')}`
          : 'Envía los cambios del personal',
    },
  )
  .partial()
  .refine(
    (cambios) => Object.values(cambios).some((valor) => valor !== undefined),
    'Envía al menos un cambio',
  );

export type EntradaEdicionPersonal = z.infer<typeof esquemaEdicionPersonal>;

export const esquemaElementoPersonal = z.object({
  membresiaId: z.uuid(),
  rol: z.enum(ROLES_MEMBRESIA),
  estado: z.enum(ESTADOS_MEMBRESIA),
  usuario: z.object({ nombre: z.string(), correo: z.string() }),
  barbero: z
    .object({
      id: z.uuid(),
      nombreVisible: z.string(),
      urlFoto: z.string().nullable(),
      puedeEditarHorario: z.boolean(),
      servicios: z.array(z.uuid()),
    })
    .nullable(),
  citasFuturas: z.number().int().min(0),
});

export type ElementoPersonal = z.infer<typeof esquemaElementoPersonal>;

export const esquemaRespuestaPersonal = z.object({
  datos: z.array(esquemaElementoPersonal),
  meta: z.object({
    pagina: z.number().int(),
    limite: z.number().int(),
    total: z.number().int(),
  }),
});

export type RespuestaPersonal = z.infer<typeof esquemaRespuestaPersonal>;

export const esquemaRespuestaElementoPersonal = z.object({ datos: esquemaElementoPersonal });

export type RespuestaElementoPersonal = z.infer<typeof esquemaRespuestaElementoPersonal>;

export const esquemaInvitacionEnviada = z.object({ correo: z.string() });

export type InvitacionEnviada = z.infer<typeof esquemaInvitacionEnviada>;

export const esquemaRespuestaInvitacionEnviada = z.object({ datos: esquemaInvitacionEnviada });

export type RespuestaInvitacionEnviada = z.infer<typeof esquemaRespuestaInvitacionEnviada>;

// Disponibilidad, GET /barberias/:id/disponibilidad y /disponibilidad/dias (RES-03, RES-04, D1, D5).
// Fechas locales AAAA-MM-DD de la barberia (su zonaHoraria); instantes en ISO 8601 UTC.
const FORMATO_FECHA_LOCAL = /^\d{4}-\d{2}-\d{2}$/;

// Dias desde el 1970-01-01 de una fecha AAAA-MM-DD ya validada (calendario gregoriano, sin zona).
function diasDesdeEpoca(fecha: string): number {
  const [anio, mes, dia] = fecha.split('-').map(Number) as [number, number, number];
  return Date.UTC(anio, mes - 1, dia) / 86_400_000;
}

// Rechaza fechas inexistentes (2026-02-30) comprobando que el dia calculado vuelve a la misma fecha.
function esFechaExistente(fecha: string): boolean {
  const [anio, mes, dia] = fecha.split('-').map(Number) as [number, number, number];
  const calculada = new Date(Date.UTC(anio, mes - 1, dia));
  return (
    calculada.getUTCFullYear() === anio &&
    calculada.getUTCMonth() === mes - 1 &&
    calculada.getUTCDate() === dia
  );
}

const esquemaFechaLocal = (campo: string) =>
  z
    .string({ error: `${campo} es obligatoria` })
    .regex(FORMATO_FECHA_LOCAL, `${campo} debe tener el formato AAAA-MM-DD`)
    .refine(esFechaExistente, `${campo} no existe en el calendario`);

const esquemaIdConsulta = (campo: string) =>
  z.uuid({ error: `${campo} debe ser un identificador válido` });

// Maximo de dias (inclusive) de /disponibilidad/dias (RES-03).
export const MAXIMO_DIAS_DISPONIBILIDAD = 31;

// Sin barberoId = Cualquiera disponible (RES-02). barberoId es el id del PerfilBarbero.
// excluirCitaId (E4D.C, D-71): opcional al reprogramar; la API la ignora si no es del cliente autenticado.
// considerarMisCitas (E4D.AD, D-112): opt-in; marca cruces propios del cliente autenticado (RN-08).
export const esquemaConsultaDisponibilidad = z.strictObject(
  {
    servicioId: esquemaIdConsulta('servicioId'),
    barberoId: esquemaIdConsulta('barberoId').optional(),
    fecha: esquemaFechaLocal('La fecha'),
    excluirCitaId: esquemaIdConsulta('excluirCitaId').optional(),
    considerarMisCitas: esquemaBanderaConsulta('considerarMisCitas'),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa la consulta de disponibilidad',
  },
);

export type ConsultaDisponibilidad = z.infer<typeof esquemaConsultaDisponibilidad>;

export const esquemaConsultaDiasDisponibles = z
  .strictObject(
    {
      servicioId: esquemaIdConsulta('servicioId'),
      barberoId: esquemaIdConsulta('barberoId').optional(),
      desde: esquemaFechaLocal('La fecha desde'),
      hasta: esquemaFechaLocal('La fecha hasta'),
      excluirCitaId: esquemaIdConsulta('excluirCitaId').optional(),
      considerarMisCitas: esquemaBanderaConsulta('considerarMisCitas'),
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa la consulta de disponibilidad',
    },
  )
  .superRefine((consulta, contexto) => {
    const dias = diasDesdeEpoca(consulta.hasta) - diasDesdeEpoca(consulta.desde) + 1;
    if (dias < 1) {
      contexto.addIssue({
        code: 'custom',
        path: ['hasta'],
        message: 'hasta no puede ser anterior a desde',
      });
    } else if (dias > MAXIMO_DIAS_DISPONIBILIDAD) {
      contexto.addIssue({
        code: 'custom',
        path: ['hasta'],
        message: `El rango es de máximo ${MAXIMO_DIAS_DISPONIBILIDAD} días`,
      });
    }
  });

export type ConsultaDiasDisponibles = z.infer<typeof esquemaConsultaDiasDisponibles>;

// Inicios libres de una fecha, ascendentes y sin repetir; nunca indica barbero (D1).
// D-112: cruzaConTuCita se incluye solo cuando se pide considerarMisCitas=true.
export const esquemaHorarioDisponible = z.object({
  iniciaEn: z.iso.datetime(),
  cruzaConTuCita: z.boolean().optional(),
});

export type HorarioDisponible = z.infer<typeof esquemaHorarioDisponible>;

export const esquemaDisponibilidad = z.object({
  fecha: z.string().regex(FORMATO_FECHA_LOCAL),
  horarios: z.array(esquemaHorarioDisponible),
});

export type Disponibilidad = z.infer<typeof esquemaDisponibilidad>;

export const esquemaRespuestaDisponibilidad = z.object({ datos: esquemaDisponibilidad });

export type RespuestaDisponibilidad = z.infer<typeof esquemaRespuestaDisponibilidad>;

// Un elemento por dia del rango pedido, en orden; disponible si conserva al menos un inicio (CU-07).
// D-110: libres (inicios libres), cerrado (sin jornada restante utilizable) y primerInicio (ISO UTC o null).
// D-112: soloCruzaConTusCitas se incluye solo cuando se pide considerarMisCitas=true.
export const esquemaDiaDisponible = z.object({
  fecha: z.string().regex(FORMATO_FECHA_LOCAL),
  disponible: z.boolean(),
  libres: z.number().int().min(0),
  cerrado: z.boolean(),
  primerInicio: z.iso.datetime().nullable(),
  soloCruzaConTusCitas: z.boolean().optional(),
});

export type DiaDisponible = z.infer<typeof esquemaDiaDisponible>;

export const esquemaRespuestaDiasDisponibles = z.object({ datos: z.array(esquemaDiaDisponible) });

export type RespuestaDiasDisponibles = z.infer<typeof esquemaRespuestaDiasDisponibles>;

// Crear cita, POST /citas (RES-06, RN-01, RN-10, RES-12, D2, D6). barberoId es el PerfilBarbero;
// sin el = Cualquiera disponible (CU-07 A3). iniciaEn: ISO 8601 con Z o cualquier desfase; la API
// lo normaliza a UTC. Debe caer en un bloque de 15 minutos exacto, sin segundos (D6): comprobarlo
// en UTC equivale a hacerlo en la hora local porque los desfases son multiplos de 15 minutos.
export const MINUTOS_BLOQUE_CITA = 15;
export const MAXIMO_NOTAS_CITA = 200;

function enBloqueDeCita(valor: string): boolean {
  const instante = new Date(valor);
  return (
    !Number.isNaN(instante.getTime()) &&
    instante.getUTCMinutes() % MINUTOS_BLOQUE_CITA === 0 &&
    instante.getUTCSeconds() === 0 &&
    instante.getUTCMilliseconds() === 0
  );
}

export const esquemaCrearCita = z.strictObject(
  {
    barberiaId: z.uuid({ error: 'barberiaId debe ser un identificador válido' }),
    servicioId: z.uuid({ error: 'servicioId debe ser un identificador válido' }),
    barberoId: z.uuid({ error: 'barberoId debe ser un identificador válido' }).optional(),
    iniciaEn: z.iso
      .datetime({ offset: true, error: 'iniciaEn debe ser fecha y hora ISO 8601 con zona' })
      .refine(enBloqueDeCita, 'iniciaEn debe caer en un bloque de 15 minutos (:00, :15, :30, :45)'),
    // RES-12: se recorta; vacia = sin notas.
    notas: z
      .string({ error: 'Las notas deben ser texto' })
      .trim()
      .max(MAXIMO_NOTAS_CITA, `Las notas deben tener como máximo ${MAXIMO_NOTAS_CITA} caracteres`)
      .regex(SIN_CONTROL, 'Las notas no pueden tener caracteres de control')
      .optional(),
    claveIdempotencia: z.uuid({ error: 'claveIdempotencia debe ser un UUID' }),
    // IA-05, RES-13, D-37: consulta del asesor que origino la reserva (del mismo cliente y barberia).
    consultaEstiloId: z.uuid({ error: 'consultaEstiloId debe ser un UUID' }).optional(),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los datos de la reserva',
  },
);

export type EntradaCrearCita = z.infer<typeof esquemaCrearCita>;

// Anticipo antes de reservar, GET /barberias/:id/anticipo-previsto (T10.323, D-146): lo que se le
// pedirá a quien consulta. No dice el motivo; al crear la cita decide el servidor.
export const esquemaConsultaAnticipoPrevisto = z.strictObject({
  servicioId: z.uuid({ error: 'servicioId debe ser un identificador válido' }),
  iniciaEn: z.iso
    .datetime({ offset: true, error: 'iniciaEn debe ser fecha y hora ISO 8601 con zona' })
    .refine(enBloqueDeCita, 'iniciaEn debe caer en un bloque de 15 minutos (:00, :15, :30, :45)'),
});
export type EntradaConsultaAnticipoPrevisto = z.infer<typeof esquemaConsultaAnticipoPrevisto>;

export const esquemaAnticipoPrevisto = z.discriminatedUnion('requiereAnticipo', [
  z.object({ requiereAnticipo: z.literal(false) }),
  z.object({
    requiereAnticipo: z.literal(true),
    monto: z.string().regex(/^\d+\.\d{2}$/),
    saldo: z.string().regex(/^\d+\.\d{2}$/),
    minutosParaPagar: z.number().int().positive(),
    devolucionHastaEn: z.iso.datetime(),
  }),
]);
export type AnticipoPrevisto = z.infer<typeof esquemaAnticipoPrevisto>;

// Reprogramar cita, PATCH /citas/:id/reprogramar (RES-11, E4D.C, D-71). Solo el cliente duenio,
// dentro del plazo de cancelacion, cambiando fecha/hora y opcionalmente barbero. Con servicioId
// (D-146) cambia tambien el servicio de una cita CONFIRMADA, todo o nada.
export const esquemaReprogramarCita = z.strictObject(
  {
    iniciaEn: z.iso
      .datetime({ offset: true, error: 'iniciaEn debe ser fecha y hora ISO 8601 con zona' })
      .refine(enBloqueDeCita, 'iniciaEn debe caer en un bloque de 15 minutos (:00, :15, :30, :45)'),
    barberoId: z.uuid({ error: 'barberoId debe ser un identificador válido' }).optional(),
    servicioId: z.uuid({ error: 'servicioId debe ser un identificador válido' }).optional(),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los datos para reprogramar la cita',
  },
);

export type EntradaReprogramarCita = z.infer<typeof esquemaReprogramarCita>;

// Cambiar servicio de cita, PATCH /citas/:id/servicio (O6, E4D.H, D-83). Solo citas CONFIRMADA:
// cliente duenio dentro del plazo RN-13, o personal (propietario/barbero asignado) antes de cerrar.
export const esquemaCambiarServicioCita = z.strictObject(
  {
    servicioId: z.uuid({ error: 'servicioId debe ser un identificador válido' }),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los datos para cambiar el servicio',
  },
);

export type EntradaCambiarServicioCita = z.infer<typeof esquemaCambiarServicioCita>;

export const ESTADOS_CITA = [
  'PENDIENTE',
  'CONFIRMADA',
  'COMPLETADA',
  'CANCELADA',
  'AUSENTE',
] as const;
export type EstadoCita = (typeof ESTADOS_CITA)[number];

// <cita> (D4): dinero como texto con 2 decimales; instantes en ISO 8601 UTC. puedeCancelar: estado
// PENDIENTE o CONFIRMADA y faltan al menos minutosMinCancelacion para el inicio (RN-13).
export const esquemaPlanSuscripcion = z.enum(['BASICO', 'PRO']);
export const esquemaEstadoSuscripcion = z.enum(['PRUEBA', 'ACTIVA', 'GRACIA', 'SUSPENDIDA']);
export const FUNCIONALIDADES_PLAN = [
  'ESTADISTICAS_AVANZADAS',
  'REPORTES',
  'RESUMEN_IA',
  'SUGERENCIAS_IA',
  'RIESGO_AUSENCIA',
  'LISTA_ESPERA',
] as const;
export type FuncionalidadPlan = (typeof FUNCIONALIDADES_PLAN)[number];
export const esquemaSeleccionBarberos = z
  .array(esquemaUuid)
  .min(1)
  .max(10)
  .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length);
export const esquemaPagoSuscripcion = z.strictObject({
  plan: esquemaPlanSuscripcion,
  perfilesActivos: esquemaSeleccionBarberos.optional(),
});
export type EntradaPagoSuscripcion = z.infer<typeof esquemaPagoSuscripcion>;
export const esquemaSuscripcion = z.object({
  plan: esquemaPlanSuscripcion,
  estado: esquemaEstadoSuscripcion,
  venceEn: z.iso.datetime().nullable(),
  graciaVenceEn: z.iso.datetime(),
  diasRestantes: z.number().int().nonnegative(),
  funcionalidades: z.array(z.enum(FUNCIONALIDADES_PLAN)),
  limiteBarberos: z.number().int(),
  barberos: z.array(
    z.object({
      id: esquemaUuid,
      nombre: z.string(),
      propietario: z.boolean(),
      citasFuturas: z.number().int().nonnegative(),
    }),
  ),
  precios: z.object({ BASICO: z.string().nullable(), PRO: z.string().nullable() }),
  pagoSimulado: z.boolean(),
});
export type Suscripcion = z.infer<typeof esquemaSuscripcion>;
export const esquemaEstadisticasBasicas = z.object({
  citas: z.number().int(),
  ingresos: z.string(),
});
export type EstadisticasBasicas = z.infer<typeof esquemaEstadisticasBasicas>;

export const esquemaCuentaPagos = z.object({
  proveedor: z.enum(['desactivada', 'simulada', 'memoria', 'payphone']),
  ultimosCuatro: z.string().length(4).nullable(),
  permitePayphone: z.boolean(),
  terminacionPayphone: z.string().length(4).nullable(),
});
export type CuentaPagos = z.infer<typeof esquemaCuentaPagos>;
export const esquemaEntradaCuentaPagos = z.discriminatedUnion('proveedor', [
  z.strictObject({ proveedor: z.literal('simulada') }),
  z.strictObject({
    proveedor: z.literal('payphone'),
    token: z.string().regex(/^[!-~]{8,4096}$/),
    tienda: z.string().regex(/^[A-Za-z0-9_-]{5,120}$/),
    pruebas: z.literal(true),
  }),
]);
export type EntradaCuentaPagos = z.infer<typeof esquemaEntradaCuentaPagos>;
export const esquemaAceptarAnticipo = z.strictObject({ acepto: z.literal(true) });
export const esquemaInicioAnticipo = z.object({ url: z.url() });
export const esquemaPoliticaAnticipo = z.object({
  monto: z.string().regex(/^\d+\.\d{2}$/),
  venceEn: z.iso.datetime(),
  devolucionHastaEn: z.iso.datetime(),
  zonaHoraria: z.string(),
  condiciones: z.string(),
  minutosMinCancelacion: z.number().int(),
});
export const ESTADOS_DEVOLUCION = [
  'EN_REVERSO',
  'PENDIENTE',
  'MARCADA',
  'RECIBIDA',
  'RECLAMADA',
  'REVERTIDA',
  'VENCIDA',
] as const;
export const esquemaEstadoDevolucion = z.enum(ESTADOS_DEVOLUCION);
export const esquemaEventoDevolucion = z.object({
  estado: esquemaEstadoDevolucion,
  version: z.number().int().positive(),
  fecha: z.iso.datetime(),
  comprobante: z.string().optional(),
  cierreAutomatico: z.boolean().optional(),
});
export const esquemaDevolucion = z.object({
  id: esquemaUuid,
  citaId: esquemaUuid,
  iniciaEn: z.iso.datetime(),
  canceladaEn: z.iso.datetime().nullable(),
  monto: z.string().regex(/^\d+\.\d{2}$/),
  estado: esquemaEstadoDevolucion,
  version: z.number().int().nonnegative(),
  cobradoEn: z.iso.datetime().nullable(),
  venceEn: z.iso.datetime().nullable(),
  responderHastaEn: z.iso.datetime().nullable(),
  politica: esquemaPoliticaAnticipo.nullable(),
  aceptadaEn: z.iso.datetime().nullable(),
  historial: z.array(esquemaEventoDevolucion),
});
export type Devolucion = z.infer<typeof esquemaDevolucion>;
export const esquemaRespuestaDevolucion = z.object({ datos: esquemaDevolucion.nullable() });
export const esquemaListaDevoluciones = z.object({
  datos: z.object({ casos: z.array(esquemaDevolucion), anticipoPausado: z.boolean() }),
  meta: z.object({ total: z.number().int().nonnegative() }),
});
export const esquemaConsultaDevoluciones = z.strictObject({
  pagina: z.coerce.number().int().min(1).max(10000).default(1),
  limite: z.coerce.number().int().min(1).max(50).default(20),
  abiertas: z.enum(['true', 'false']).default('true'),
});
export const esquemaMarcarDevolucion = z.strictObject({
  comprobante: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u),
  version: z.number().int().nonnegative(),
});
export const esquemaResponderDevolucion = z.strictObject({
  recibido: z.boolean(),
  version: z.number().int().nonnegative(),
});
export type ConsultaDevoluciones = z.output<typeof esquemaConsultaDevoluciones>;
export type EntradaMarcarDevolucion = z.infer<typeof esquemaMarcarDevolucion>;
export type EntradaResponderDevolucion = z.infer<typeof esquemaResponderDevolucion>;

export const esquemaCita = z.object({
  politicaAnticipo: esquemaPoliticaAnticipo.optional(),
  anticipoAceptadoEn: z.iso.datetime().nullable().optional(),
  id: z.uuid(),
  estado: z.enum(ESTADOS_CITA),
  iniciaEn: z.iso.datetime(),
  terminaEn: z.iso.datetime(),
  duracionReserva: z.number().int(),
  precioReserva: z.string().regex(/^\d+\.\d{2}$/),
  notas: z.string().nullable(),
  anticipoVenceEn: z.iso.datetime().nullable(),
  barberia: z.object({
    id: z.uuid(),
    nombre: z.string(),
    direccion: z.string(),
    telefono: z.string(),
  }),
  servicio: z.object({ id: z.uuid(), nombre: z.string() }),
  barbero: z.object({ id: z.uuid(), nombreVisible: z.string(), urlFoto: z.string().nullable() }),
  canceladaEn: z.iso.datetime().nullable(),
  motivoCancelacion: z.string().nullable(),
  // E4B.L, D-80: la barberia la cancelo con menos de 2 horas de aviso; falso si no esta cancelada.
  cancelacionTardia: z.boolean(),
  puedeCancelar: z.boolean(),
});

export type Cita = z.infer<typeof esquemaCita>;

// Reseñas de citas completadas (E4B.F, D-57, RN-RES-A a RN-RES-C).
export const MAXIMO_COMENTARIO_RESENA = 500;
export const MINIMO_MOTIVO_REPORTE_RESENA = 5;
export const MAXIMO_MOTIVO_REPORTE_RESENA = 300;
export const LIMITE_RESENAS_DEFECTO = 10;
export const LIMITE_RESENAS_MAXIMO = 50;
export const ESTADOS_REPORTE_RESENA = ['PENDIENTE', 'REVISADO', 'DESCARTADO'] as const;
export type EstadoReporteResena = (typeof ESTADOS_REPORTE_RESENA)[number];

// Rechaza http://, https://, www. y patrones <texto>.<tld> de resenas.md (.com, .ec, .net, .org,
// .io, .me, .ly, .gl). No rechaza "Me cobraron 5.50", "Sr. Vera" ni "Excelente corte. Me gustó".
// Nota: "bien.me gustó" si se rechaza porque "bien.me" coincide con <etiqueta>.me.
const PATRON_ENLACE_RESENA =
  /(?:https?:\/\/|www\.|(?:^|[\s([{"'¡¿,;:])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|ec|net|org|io|me|ly|gl)(?=$|[\s)\]}"'.,;:!?/#]))/i;

export function contieneEnlaceResena(texto: string): boolean {
  return PATRON_ENLACE_RESENA.test(texto);
}

const esquemaCalificacionResena = z
  .number({ error: 'La calificación debe ser un número entero entre 1 y 5' })
  .int('La calificación debe ser un número entero entre 1 y 5')
  .min(1, 'La calificación debe estar entre 1 y 5')
  .max(5, 'La calificación debe estar entre 1 y 5');

const esquemaComentarioResena = z
  .string({ error: 'El comentario debe ser texto' })
  .trim()
  .max(
    MAXIMO_COMENTARIO_RESENA,
    `El comentario debe tener como máximo ${MAXIMO_COMENTARIO_RESENA} caracteres`,
  )
  .regex(SIN_CONTROL, 'El comentario no puede tener caracteres de control')
  .refine((valor) => !contieneEnlaceResena(valor), 'No se permiten enlaces en el comentario');

export const esquemaCrearResena = z.strictObject(
  {
    calificacion: esquemaCalificacionResena,
    comentario: esquemaComentarioResena.nullable().optional(),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los datos de la reseña',
  },
);

export type EntradaCrearResena = z.infer<typeof esquemaCrearResena>;

export const esquemaEditarResena = z
  .strictObject(
    {
      calificacion: esquemaCalificacionResena.optional(),
      comentario: esquemaComentarioResena.nullable().optional(),
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Campos no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa los datos de la reseña',
    },
  )
  .refine((datos) => datos.calificacion !== undefined || datos.comentario !== undefined, {
    message: 'Envía al menos la calificación o el comentario para actualizar',
  });

export type EntradaEditarResena = z.infer<typeof esquemaEditarResena>;

export const esquemaResena = z.object({
  id: z.uuid(),
  citaId: z.uuid(),
  calificacion: z.number().int().min(1).max(5),
  comentario: z.string().nullable(),
  autor: z.string(),
  barbero: z.object({ id: z.uuid(), nombreVisible: z.string() }),
  servicio: z.object({ id: z.uuid(), nombre: z.string() }),
  esPropia: z.boolean(),
  editableHastaEn: z.iso.datetime().nullable(),
  creadoEn: z.iso.datetime(),
  actualizadoEn: z.iso.datetime(),
});

export type Resena = z.infer<typeof esquemaResena>;

export const esquemaRespuestaResena = z.object({ datos: esquemaResena });
export type RespuestaResena = z.infer<typeof esquemaRespuestaResena>;

export const esquemaDistribucionResenas = z.object({
  '1': z.number().int().min(0),
  '2': z.number().int().min(0),
  '3': z.number().int().min(0),
  '4': z.number().int().min(0),
  '5': z.number().int().min(0),
});

export type DistribucionResenas = z.infer<typeof esquemaDistribucionResenas>;

export const esquemaPromedioBarberoResenas = z.object({
  barberoId: z.uuid(),
  nombreVisible: z.string(),
  promedio: z.string().regex(/^\d+\.\d{2}$/),
  total: z.number().int().min(0),
});

export type PromedioBarberoResenas = z.infer<typeof esquemaPromedioBarberoResenas>;

export const esquemaMetaResenas = z.object({
  pagina: z.number().int(),
  limite: z.number().int(),
  total: z.number().int(),
  promedio: z.string().regex(/^\d+\.\d{2}$/),
  totalResenas: z.number().int().min(0),
  distribucion: esquemaDistribucionResenas,
  porBarbero: z.array(esquemaPromedioBarberoResenas),
});

export type MetaResenas = z.infer<typeof esquemaMetaResenas>;

export const esquemaRespuestaResenas = z.object({
  datos: z.array(esquemaResena),
  meta: esquemaMetaResenas,
});

export type RespuestaResenas = z.infer<typeof esquemaRespuestaResenas>;

export const esquemaReportarResena = z.strictObject(
  {
    motivo: z
      .string({ error: 'Escribe el motivo del reporte' })
      .trim()
      .min(
        MINIMO_MOTIVO_REPORTE_RESENA,
        `El motivo debe tener al menos ${MINIMO_MOTIVO_REPORTE_RESENA} caracteres`,
      )
      .max(
        MAXIMO_MOTIVO_REPORTE_RESENA,
        `El motivo debe tener como máximo ${MAXIMO_MOTIVO_REPORTE_RESENA} caracteres`,
      )
      .regex(SIN_CONTROL, 'El motivo no puede tener caracteres de control'),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa el motivo del reporte',
  },
);

export type EntradaReportarResena = z.infer<typeof esquemaReportarResena>;

export const esquemaReporteResena = z.object({
  id: z.uuid(),
  resenaId: z.uuid(),
  motivo: z.string(),
  estado: z.enum(ESTADOS_REPORTE_RESENA),
  creadoEn: z.iso.datetime(),
});

export type ReporteResena = z.infer<typeof esquemaReporteResena>;

export const esquemaRespuestaReporteResena = z.object({ datos: esquemaReporteResena });
export type RespuestaReporteResena = z.infer<typeof esquemaRespuestaReporteResena>;

// <cita> con la foto de referencia (T4.11, RES-14, RN-31, D-38) y estado de reseña (adelanto de
// D-59 en T8.15): GET /citas/:id y PUT /citas/:id/foto-referencia. urlFotoReferencia: URL temporal
// de 10 minutos; nula sin foto o en estado final. La clave del almacen nunca se expone.
export const esquemaCitaConFoto = esquemaCita.extend({
  // D-59: portada, zona horaria y coordenadas de la barberia (null si no las tiene).
  barberia: esquemaCita.shape.barberia.extend({
    urlPortada: z.string().nullable(),
    zonaHoraria: z.string(),
    latitud: z.number().nullable(),
    longitud: z.number().nullable(),
  }),
  // D-59: iniciaEn - minutosMinCancelacion (ISO UTC) solo en PENDIENTE/CONFIRMADA; si no, null.
  cancelableHastaEn: z.iso.datetime().nullable(),
  // D-59: monto del Pago ANTICIPO APROBADO como texto decimal, o null.
  anticipoPagado: z
    .string()
    .regex(/^\d+\.\d{2}$/)
    .nullable(),
  urlFotoReferencia: z.string().nullable(),
  tieneResena: z.boolean(),
  puedeResenar: z.boolean(),
  resena: esquemaResena.nullable(),
});

export type CitaConFoto = z.infer<typeof esquemaCitaConFoto>;

export const esquemaRespuestaCitaConFoto = z.object({ datos: esquemaCitaConFoto });

export type RespuestaCitaConFoto = z.infer<typeof esquemaRespuestaCitaConFoto>;

export const esquemaRespuestaCita = z.object({ datos: esquemaCita });

export type RespuestaCita = z.infer<typeof esquemaRespuestaCita>;

// Marcas del cliente en la agenda y clave opaca HMAC-SHA256 (E4D.G, D-82, SEG-04).
// Prioridad: AUSENCIAS > VOLVIO > PRIMERA_VISITA > FRECUENTE. Independiente de IA-11/T6.7.
export const MARCAS_CLIENTE = ['AUSENCIAS', 'VOLVIO', 'PRIMERA_VISITA', 'FRECUENTE'] as const;
export type MarcaCliente = (typeof MARCAS_CLIENTE)[number];
export const esquemaMarcaCliente = z.enum(MARCAS_CLIENTE);

// Clave opaca por barberia: u:<uuid> para clientes con cuenta o t:<hmac-sha256-32hex> sin cuenta.
export const FORMATO_CLAVE_CLIENTE =
  /^(?:u:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|t:[0-9a-f]{32})$/i;
export const esquemaClaveCliente = z
  .string({ error: 'La clave del cliente debe ser texto' })
  .regex(FORMATO_CLAVE_CLIENTE, 'La clave del cliente no es válida');

// D-57, D-82: nombre corto sin exponer apellido completo ("Mateo Vera" -> "Mateo V.", "Ana" -> "Ana",
// vacio o cuenta inactiva -> "Cliente de Barlis"). Reutilizado en resenas y tablero TV.
export function formatearNombreCorto(nombre: string | null | undefined, activo = true): string {
  if (!activo || !nombre) return 'Cliente de Barlis';
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  const primero = partes[0];
  if (!primero) return 'Cliente de Barlis';
  const segundo = partes[1];
  if (!segundo) return primero;
  return `${primero} ${segundo.charAt(0).toUpperCase()}.`;
}

// Cliente de una cita para el personal (AGE-04, AGE-07, RNF-17, D-82): solo nombre, telefono y clave
// opaca (u:<uuid> o t:<hmac>), sin correo. Cita manual: nombreCliente y telefonoCliente.
export const esquemaClienteCita = z.object({
  clave: esquemaClaveCliente.nullable().optional(),
  nombre: z.string().nullable(),
  telefono: z.string().nullable(),
});

export type ClienteCita = z.infer<typeof esquemaClienteCita>;

// Pagos de una cita (T4.3, AGE-13, PAG-01, RN-32, RN-33, D-46). Dinero en texto con 2 decimales.
// TARJETA es solo del anticipo en la pasarela; el Pago FINAL usa EFECTIVO, TRANSFERENCIA o DEUNA.
export const TIPOS_PAGO = ['ANTICIPO', 'FINAL'] as const;
export type TipoPago = (typeof TIPOS_PAGO)[number];

export const METODOS_PAGO = ['EFECTIVO', 'TRANSFERENCIA', 'DEUNA', 'TARJETA'] as const;
export type MetodoPago = (typeof METODOS_PAGO)[number];

export const METODOS_PAGO_FINAL = ['EFECTIVO', 'TRANSFERENCIA', 'DEUNA'] as const;
export type MetodoPagoFinal = (typeof METODOS_PAGO_FINAL)[number];

const DINERO_RESPUESTA = /^\d+\.\d{2}$/;

// registradoEn: fecha del pago (D-46).
export const esquemaPagoCita = z.object({
  id: z.uuid(),
  tipo: z.enum(TIPOS_PAGO),
  metodo: z.enum(METODOS_PAGO),
  monto: z.string().regex(DINERO_RESPUESTA),
  motivoAjuste: z.string().nullable(),
  registradoEn: z.iso.datetime(),
});

export type PagoCita = z.infer<typeof esquemaPagoCita>;

// GET /citas/:id para el barbero asignado y el propietario (T4.2, AGE-04, AGE-07, AGE-11): <cita>
// mas cliente y pendienteDeCierre (RN-20: CONFIRMADA y terminaEn + 24 h <= ahora; el estado no
// cambia). Para el personal puedeCancelar = PENDIENTE o CONFIRMADA e iniciaEn > ahora (RN-14, D-41).
// T4.3 (D-46, RN-32, RN-36): montoSugerido = precioReserva menos los ANTICIPO APROBADO, minimo
// "0.00", solo en CONFIRMADA (si no, nulo); pago = el FINAL APROBADO de la cita o nulo.
export const esquemaCitaPersonal = esquemaCitaConFoto.extend({
  cliente: esquemaClienteCita,
  marcaCliente: esquemaMarcaCliente.nullable().optional(),
  pendienteDeCierre: z.boolean(),
  montoSugerido: z.string().regex(DINERO_RESPUESTA).nullable(),
  pago: esquemaPagoCita.nullable(),
});

export type CitaPersonal = z.infer<typeof esquemaCitaPersonal>;

export const esquemaRespuestaCitaPersonal = z.object({ datos: esquemaCitaPersonal });

export type RespuestaCitaPersonal = z.infer<typeof esquemaRespuestaCitaPersonal>;

// GET /citas/:id: el cliente duenio recibe <cita>; el personal, <cita> con cliente (se distingue con
// 'cliente' in datos). Si el usuario es personal con acceso y ademas el cliente, recibe la del personal.
export const esquemaDetalleCita = z.union([esquemaCitaPersonal, esquemaCitaConFoto]);

export type DetalleCita = z.infer<typeof esquemaDetalleCita>;

export const esquemaRespuestaDetalleCita = z.object({ datos: esquemaDetalleCita });

export type RespuestaDetalleCita = z.infer<typeof esquemaRespuestaDetalleCita>;

// Cancelar cita, PATCH /citas/:id/cancelar (RES-10, RN-13, RN-17). motivo opcional: se recorta,
// maximo 200, sin caracteres de control ni de formato; vacio = sin motivo (null). Sin cuerpo = {}.
export const MAXIMO_MOTIVO_CANCELACION = 200;

export const esquemaCancelarCita = z
  .strictObject(
    {
      motivo: z
        .string({ error: 'El motivo debe ser texto' })
        .trim()
        .max(
          MAXIMO_MOTIVO_CANCELACION,
          `El motivo debe tener como máximo ${MAXIMO_MOTIVO_CANCELACION} caracteres`,
        )
        .regex(SIN_CONTROL, 'El motivo no puede tener caracteres de control')
        .optional(),
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Campos no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa el motivo de la cancelación',
    },
  )
  .default({});

export type EntradaCancelarCita = z.infer<typeof esquemaCancelarCita>;

// Cerrar una cita, PATCH /citas/:id/estado (T4.3, AGE-05, AGE-13, PAG-01, RN-32, RN-33, D-46).
// AUSENTE: sin mas campos. COMPLETADA: metodo y monto juntos (o ninguno si el anticipo cubrio el
// precio, D-46) y motivoAjuste solo con monto. monto: texto decimal de hasta 8 enteros y 2
// decimales, mayor que 0. Lo que depende del monto sugerido (motivo que falta o sobra, metodo y
// monto que sobran o faltan) lo decide la API tras comprobar estado e inicio. servicioId opcional
// (solo COMPLETADA): el servicio realizado, que reemplaza al reservado (RN-CS-C, D-105).
export const MAXIMO_MOTIVO_AJUSTE = 200;

export const esquemaMontoPago = z
  .string({ error: 'El monto debe ser texto decimal, por ejemplo "25.00"' })
  .regex(/^\d{1,8}(\.\d{1,2})?$/, 'El monto debe tener hasta 8 enteros y 2 decimales')
  .refine((valor) => /[1-9]/.test(valor), 'El monto debe ser mayor que 0');

const errorCierre = (problema: { code: string; keys?: string[] }) =>
  problema.code === 'unrecognized_keys'
    ? `Campos no permitidos: ${(problema.keys ?? []).join(', ')}`
    : 'Revisa los datos del cierre de la cita';

export const esquemaCambiarEstadoCita = z.discriminatedUnion(
  'estado',
  [
    z.strictObject({ estado: z.literal('AUSENTE') }, { error: errorCierre }),
    z
      .strictObject(
        {
          estado: z.literal('COMPLETADA'),
          metodo: z
            .enum(METODOS_PAGO_FINAL, {
              error: 'El método debe ser EFECTIVO, TRANSFERENCIA o DEUNA',
            })
            .optional(),
          monto: esquemaMontoPago.optional(),
          motivoAjuste: z
            .string({ error: 'El motivo del ajuste debe ser texto' })
            .trim()
            .min(1, 'El motivo del ajuste no puede estar vacío')
            .max(
              MAXIMO_MOTIVO_AJUSTE,
              `El motivo del ajuste debe tener como máximo ${MAXIMO_MOTIVO_AJUSTE} caracteres`,
            )
            .regex(SIN_CONTROL, 'El motivo del ajuste no puede tener caracteres de control')
            .optional(),
          // Servicio realizado (RN-CS-C, D-105): si difiere del reservado, la cita queda con ese
          // servicio y el sugerido se calcula con su precio.
          servicioId: z.uuid({ error: 'servicioId debe ser un identificador válido' }).optional(),
        },
        { error: errorCierre },
      )
      .superRefine((cuerpo, contexto) => {
        if ((cuerpo.metodo === undefined) !== (cuerpo.monto === undefined)) {
          contexto.addIssue({
            code: 'custom',
            path: [cuerpo.metodo === undefined ? 'metodo' : 'monto'],
            message: 'Indica el método y el monto del pago',
          });
        }
        if (cuerpo.motivoAjuste !== undefined && cuerpo.monto === undefined) {
          contexto.addIssue({
            code: 'custom',
            path: ['motivoAjuste'],
            message: 'El motivo del ajuste solo acompaña a un monto',
          });
        }
      }),
  ],
  { error: 'El estado debe ser COMPLETADA o AUSENTE' },
);

export type EntradaCambiarEstadoCita = z.infer<typeof esquemaCambiarEstadoCita>;

// <cita resumida> de GET /citas/mias (RES-07, RES-08): <cita> sin notas, sin direccion de la
// barberia ni datos de cancelacion.
export const esquemaCitaResumida = esquemaCita
  .omit({ notas: true, canceladaEn: true, motivoCancelacion: true, cancelacionTardia: true })
  .extend({
    barberia: z.object({
      id: z.uuid(),
      nombre: z.string(),
      telefono: z.string(),
      urlPortada: z.string().nullable(),
      zonaHoraria: z.string(),
    }),
    // Adelanto de D-59 en T8.15: calculados en el servidor con el reloj de la API.
    tieneResena: z.boolean(),
    puedeResenar: z.boolean(),
  });

export type CitaResumida = z.infer<typeof esquemaCitaResumida>;

// Mis citas, GET /citas/mias (RES-07, RES-08, D3). estado: uno o varios de ESTADOS_CITA separados
// por coma, en mayusculas; desde y hasta filtran iniciaEn (ISO 8601 con zona, inclusive). Orden:
// iniciaEn ascendente si todos los estados pedidos son PENDIENTE o CONFIRMADA; si no (o sin
// estado), descendente. Proximas = estado=PENDIENTE,CONFIRMADA&desde=<ahora>; historial =
// estado=COMPLETADA,CANCELADA,AUSENTE.
const ALTERNATIVAS_ESTADO_CITA = ESTADOS_CITA.join('|');
const FORMATO_ESTADOS_CITA = new RegExp(
  `^(${ALTERNATIVAS_ESTADO_CITA})(,(${ALTERNATIVAS_ESTADO_CITA}))*$`,
);

const esquemaInstanteConsulta = (campo: string) =>
  z.iso.datetime({ offset: true, error: `${campo} debe ser fecha y hora ISO 8601 con zona` });

export const esquemaConsultaMisCitas = z.strictObject(
  {
    estado: z
      .string({ error: 'estado debe ser texto' })
      .regex(
        FORMATO_ESTADOS_CITA,
        `estado admite uno o varios de ${ESTADOS_CITA.join(', ')} separados por coma`,
      )
      .transform((valor) => [...new Set(valor.split(','))] as EstadoCita[])
      .optional(),
    desde: esquemaInstanteConsulta('desde').optional(),
    hasta: esquemaInstanteConsulta('hasta').optional(),
    ...esquemaPaginacion.shape,
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los filtros de tus citas',
  },
);

export type ConsultaMisCitas = z.infer<typeof esquemaConsultaMisCitas>;

export const esquemaRespuestaMisCitas = z.object({
  datos: z.array(esquemaCitaResumida),
  meta: z.object({
    pagina: z.number().int(),
    limite: z.number().int(),
    total: z.number().int(),
  }),
});

export type RespuestaMisCitas = z.infer<typeof esquemaRespuestaMisCitas>;

// Asesor de estilo, POST /barberias/:id/asesor-estilo (IA-03, IA-04, IA-07, IA-10). Precio en
// texto con 2 decimales; renuevaEn = inicio del mes siguiente en America/Guayaquil en ISO UTC (D-76).
// pruebateloDisponible: valor de la bandera pruebatelo para ese usuario (D-36).
export const TIPOS_MIME_IMAGEN_ASESOR = ['image/jpeg', 'image/png'] as const;
export type TipoMimeImagenAsesor = (typeof TIPOS_MIME_IMAGEN_ASESOR)[number];

export const esquemaRasgosConsultaEstilo = z.object({
  formaRostro: z.string(),
  tipoCabello: z.string(),
  largoCabello: z.string(),
  notas: z.string().nullable(),
});

export type RasgosConsultaEstilo = z.infer<typeof esquemaRasgosConsultaEstilo>;

// D-128: que pedirle al barbero; la API nunca la entrega con medidas ni mas larga.
export const MAXIMO_INDICACION_BARBERO = 160;

// Asesor de la app sin barberia, POST /asesor-estilo (D-48, D-49): hasta 3 estilos de ESTILOS_CORTE.
export const esquemaEstiloRecomendado = z.object({
  codigo: esquemaCodigoEstiloCorte,
  nombre: z.string(),
  descripcion: z.string(),
});

export const esquemaRecomendacionEstilo = z.object({
  servicio: z.object({
    id: z.uuid(),
    nombre: z.string(),
    descripcion: z.string().nullable(),
    precio: z.string().regex(/^\d+\.\d{2}$/),
    duracionMinutos: z.number().int(),
    etiquetasEstilo: z.array(esquemaCodigoEstiloCorte),
  }),
  // D-131: el corte recomendado; null si la barberia no ofrece ninguno marcado y se recomiendan
  // servicios.
  estilo: esquemaEstiloRecomendado.nullable(),
  motivo: z.string().max(200),
  // D-128: salen de la ficha del corte; sin corte, de la primera etiqueta recomendable del
  // servicio, y sin ella son nulos (la indicacion es entonces la de la IA, o nula si no sirve).
  indicacionBarbero: z.string().max(MAXIMO_INDICACION_BARBERO).nullable(),
  semanasMantenimiento: z.number().int().positive().nullable(),
  minutosPeinado: z.number().int().positive().nullable(),
  barberos: z.array(
    z.object({ id: z.uuid(), nombreVisible: z.string(), urlFoto: z.string().nullable() }),
  ),
});

export type RecomendacionEstilo = z.infer<typeof esquemaRecomendacionEstilo>;

export const esquemaDatosConsultaEstilo = z.object({
  consultaId: z.uuid(),
  rasgos: esquemaRasgosConsultaEstilo,
  sinCoincidencias: z.boolean(),
  recomendaciones: z.array(esquemaRecomendacionEstilo).max(3),
  // IA-07, D-102: simulaciones que le quedan este mes; el analisis no tiene contador visible.
  pruebasRestantes: z.number().int().min(0),
  renuevaEn: z.iso.datetime(),
  pruebateloDisponible: z.boolean(),
});

export type DatosConsultaEstilo = z.infer<typeof esquemaDatosConsultaEstilo>;

export const esquemaRespuestaConsultaEstilo = z.object({ datos: esquemaDatosConsultaEstilo });

export type RespuestaConsultaEstilo = z.infer<typeof esquemaRespuestaConsultaEstilo>;

export type EstiloRecomendado = z.infer<typeof esquemaEstiloRecomendado>;

export const esquemaRecomendacionEstiloApp = z.object({
  estilo: esquemaEstiloRecomendado,
  motivo: z.string().max(200),
  // D-128: la indicacion es la de la IA o la base de la ficha; las otras dos salen de la ficha.
  indicacionBarbero: z.string().max(MAXIMO_INDICACION_BARBERO),
  semanasMantenimiento: z.number().int().positive(),
  minutosPeinado: z.number().int().positive(),
});

export type RecomendacionEstiloApp = z.infer<typeof esquemaRecomendacionEstiloApp>;

export const esquemaDatosConsultaEstiloApp = z.object({
  consultaId: z.uuid(),
  rasgos: esquemaRasgosConsultaEstilo,
  sinCoincidencias: z.boolean(),
  recomendaciones: z.array(esquemaRecomendacionEstiloApp).max(3),
  // IA-07, D-102: simulaciones que le quedan este mes; el analisis no tiene contador visible.
  pruebasRestantes: z.number().int().min(0),
  renuevaEn: z.iso.datetime(),
  pruebateloDisponible: z.boolean(),
});

export type DatosConsultaEstiloApp = z.infer<typeof esquemaDatosConsultaEstiloApp>;

export const esquemaRespuestaConsultaEstiloApp = z.object({
  datos: esquemaDatosConsultaEstiloApp,
});

export type RespuestaConsultaEstiloApp = z.infer<typeof esquemaRespuestaConsultaEstiloApp>;

// Donde hacertelo, GET /asesor-estilo/barberias?estilo=&pagina=&limite=&lat=&lng= (D-48, D-49,
// D-135): barberias publicadas y activas con al menos un servicio activo de ese estilo ofrecido por
// barbero activo. Sin lat ni lng, ordenadas por precioDesde y nombre; con ellas, por cercania (sin
// coordenadas al final; empate por precio, nombre e id) y con barberia.distanciaKm.
// GET /asesor-estilo/cortes-disponibles (D-131): si alguna barberia ofrece un corte recomendable.
export const esquemaDatosCortesDisponibles = z.object({ hayCortes: z.boolean() });
export type DatosCortesDisponibles = z.infer<typeof esquemaDatosCortesDisponibles>;
export const esquemaRespuestaCortesDisponibles = z.object({ datos: esquemaDatosCortesDisponibles });

export const esquemaConsultaBarberiasPorEstilo = z
  .strictObject(
    {
      estilo: esquemaCodigoEstiloCorte,
      // RN-BUS-A: solo viven durante la consulta.
      lat: esquemaCoordenadaConsulta('lat', 90),
      lng: esquemaCoordenadaConsulta('lng', 180),
      ...esquemaPaginacion.shape,
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa los parámetros de búsqueda',
    },
  )
  .superRefine(exigirCoordenadasJuntas);

export type ConsultaBarberiasPorEstilo = z.infer<typeof esquemaConsultaBarberiasPorEstilo>;

export const esquemaBarberiaPorEstilo = z.object({
  barberia: esquemaBarberiaListada,
  servicio: esquemaServicioBarberia,
  precioDesde: z.string().regex(/^\d+\.\d{2}$/),
  duracionMinutos: z.number().int(),
  // D-74: hasta 3 fotos recientes de portafolio de ese estilo (barberos activos de la barberia).
  fotosPortafolio: z.array(esquemaMiniaturaPortafolio),
});

export type BarberiaPorEstilo = z.infer<typeof esquemaBarberiaPorEstilo>;

export const esquemaRespuestaBarberiasPorEstilo = z.object({
  datos: z.array(esquemaBarberiaPorEstilo),
  meta: z.object({
    pagina: z.number().int(),
    limite: z.number().int(),
    total: z.number().int(),
  }),
});

export type RespuestaBarberiasPorEstilo = z.infer<typeof esquemaRespuestaBarberiasPorEstilo>;

// Pruebatelo, POST /asesor-estilo/pruebatelo (IA-10, D-36, D-50): imagen simulada en base64 a
// partir de un estilo de ESTILOS_CORTE, solo en memoria (RN-27); la app muestra el aviso
// "simulación". Limite propio de 2 al dia.
export const esquemaDatosPruebatelo = z.object({
  imagen: z.base64(),
  tipoMime: z.enum(TIPOS_MIME_IMAGEN_ASESOR),
  pruebasRestantes: z.number().int().min(0),
  renuevaEn: z.iso.datetime(),
});

export type DatosPruebatelo = z.infer<typeof esquemaDatosPruebatelo>;

export const esquemaRespuestaPruebatelo = z.object({ datos: esquemaDatosPruebatelo });

export type RespuestaPruebatelo = z.infer<typeof esquemaRespuestaPruebatelo>;

// Agenda del personal, GET /barberias/:id/agenda (T4.2, AGE-01 a AGE-03, AGE-11, HU-AGE-01, D-41).
// fecha (un dia) o desde y hasta (inclusivos, maximo 31 dias), fechas locales AAAA-MM-DD de la
// barberia; nunca ambos modos ni ninguno. barberoId: id del PerfilBarbero (B: solo el suyo).
export const MAXIMO_DIAS_AGENDA = 31;

export const esquemaConsultaAgenda = z
  .strictObject(
    {
      fecha: esquemaFechaLocal('La fecha').optional(),
      desde: esquemaFechaLocal('La fecha desde').optional(),
      hasta: esquemaFechaLocal('La fecha hasta').optional(),
      barberoId: esquemaIdConsulta('barberoId').optional(),
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa la consulta de la agenda',
    },
  )
  .superRefine((consulta, contexto) => {
    const { fecha, desde, hasta } = consulta;
    if (fecha !== undefined) {
      if (desde !== undefined || hasta !== undefined) {
        contexto.addIssue({
          code: 'custom',
          path: ['fecha'],
          message: 'Usa fecha o desde y hasta, no ambos',
        });
      }
      return;
    }
    if (desde === undefined && hasta === undefined) {
      contexto.addIssue({
        code: 'custom',
        path: ['fecha'],
        message: 'Indica fecha o desde y hasta',
      });
      return;
    }
    if (desde === undefined || hasta === undefined) {
      contexto.addIssue({
        code: 'custom',
        path: [desde === undefined ? 'desde' : 'hasta'],
        message: 'desde y hasta van juntos',
      });
      return;
    }
    const dias = diasDesdeEpoca(hasta) - diasDesdeEpoca(desde) + 1;
    if (dias < 1) {
      contexto.addIssue({
        code: 'custom',
        path: ['hasta'],
        message: 'hasta no puede ser anterior a desde',
      });
    } else if (dias > MAXIMO_DIAS_AGENDA) {
      contexto.addIssue({
        code: 'custom',
        path: ['hasta'],
        message: `El rango es de máximo ${MAXIMO_DIAS_AGENDA} días`,
      });
    }
  });

export type ConsultaAgenda = z.infer<typeof esquemaConsultaAgenda>;

// <citaAgenda>: todos los estados; pendienteDeCierre como en CitaPersonal (RN-20, AGE-11).
export const esquemaCitaAgenda = z.object({
  id: z.uuid(),
  estado: z.enum(ESTADOS_CITA),
  iniciaEn: z.iso.datetime(),
  terminaEn: z.iso.datetime(),
  pendienteDeCierre: z.boolean(),
  cliente: esquemaClienteCita,
  marcaCliente: esquemaMarcaCliente.nullable().optional(),
  servicio: z.object({ id: z.uuid(), nombre: z.string() }),
  barbero: z.object({ id: z.uuid(), nombreVisible: z.string() }),
});

export type CitaAgenda = z.infer<typeof esquemaCitaAgenda>;

// GET /barberias/:id/citas (ADM-08, RN-38, D-41): desde y hasta AAAA-MM-DD locales de la barberia
// (inclusivos, sin tope de dias); estado: varios separados por coma; q: nombre o telefono del
// cliente (2 a 40 caracteres, sin tildes); barberoId: PerfilBarbero (B: solo el suyo).
export const esquemaConsultaCitasBarberia = z
  .strictObject(
    {
      desde: esquemaFechaLocal('La fecha desde'),
      hasta: esquemaFechaLocal('La fecha hasta'),
      barberoId: esquemaIdConsulta('barberoId').optional(),
      estado: z
        .string({ error: 'estado debe ser texto' })
        .regex(
          FORMATO_ESTADOS_CITA,
          `estado admite uno o varios de ${ESTADOS_CITA.join(', ')} separados por coma`,
        )
        .transform((valor) => [...new Set(valor.split(','))] as EstadoCita[])
        .optional(),
      q: z
        .string({ error: 'q debe ser texto' })
        .trim()
        .min(2, 'q debe tener de 2 a 40 caracteres')
        .max(40, 'q debe tener de 2 a 40 caracteres')
        .optional(),
      ...esquemaPaginacion.shape,
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa los filtros de las citas',
    },
  )
  .superRefine((consulta, contexto) => {
    if (diasDesdeEpoca(consulta.hasta) < diasDesdeEpoca(consulta.desde)) {
      contexto.addIssue({
        code: 'custom',
        path: ['hasta'],
        message: 'hasta no puede ser anterior a desde',
      });
    }
  });

export type ConsultaCitasBarberia = z.infer<typeof esquemaConsultaCitasBarberia>;

// <citaAgenda> + precioReserva (texto con 2 decimales).
export const esquemaCitaListada = esquemaCitaAgenda.extend({ precioReserva: z.string() });

export type CitaListada = z.infer<typeof esquemaCitaListada>;

export const esquemaRespuestaCitasBarberia = z.object({
  datos: z.array(esquemaCitaListada),
  meta: z.object({
    pagina: z.number().int(),
    limite: z.number().int(),
    total: z.number().int(),
  }),
});

export type RespuestaCitasBarberia = z.infer<typeof esquemaRespuestaCitasBarberia>;

// T9.7, RES-16, D-66: telefono ecuatoriano normalizado a +593 y 9 digitos (como el registro, que
// acepta 09xxxxxxxx), mas estricto que esquemaTelefono para no aceptar numeros de otro pais.
const esquemaTelefonoEcuador = esquemaTelefono.pipe(
  z.string().regex(/^\+593\d{9}$/, 'El teléfono debe ser un número de Ecuador (+593)'),
);

// GET /barberias/:id/clientes?telefono (D-66, SEG-04).
export const esquemaConsultaClientes = z.strictObject(
  { telefono: esquemaTelefonoEcuador },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa el teléfono',
  },
);

export type ConsultaClientes = z.infer<typeof esquemaConsultaClientes>;

export const esquemaRespuestaClientes = z.object({
  datos: z.array(z.object({ id: z.uuid(), nombre: z.string() })).max(1),
});

export type RespuestaClientes = z.infer<typeof esquemaRespuestaClientes>;

// GET /barberias/:id/clientes/inactivos (E4D.B, T10.8, D-69, ADM-11, PNL-02): solo PROPIETARIO.
export const ORDENES_CLIENTES_INACTIVOS = ['recientes', 'mas_dias'] as const;
export type OrdenClientesInactivos = (typeof ORDENES_CLIENTES_INACTIVOS)[number];

export const LIMITE_CLIENTES_INACTIVOS_DEFECTO = 20;
export const LIMITE_CLIENTES_INACTIVOS_MAXIMO = 50;

export const esquemaConsultaClientesInactivos = z.strictObject(
  {
    pagina: z.coerce
      .number({ error: 'La página debe ser un entero mayor o igual a 1' })
      .int('La página debe ser un entero mayor o igual a 1')
      .min(1, 'La página debe ser un entero mayor o igual a 1')
      .default(1),
    limite: z.coerce
      .number({ error: 'El límite debe ser un entero entre 1 y 50' })
      .int('El límite debe ser un entero entre 1 y 50')
      .min(1, 'El límite debe ser al menos 1')
      .max(LIMITE_CLIENTES_INACTIVOS_MAXIMO, 'El límite máximo es 50')
      .default(LIMITE_CLIENTES_INACTIVOS_DEFECTO),
    orden: z
      .enum(ORDENES_CLIENTES_INACTIVOS, {
        error: 'El orden debe ser recientes o mas_dias',
      })
      .default('recientes'),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los parámetros de consulta',
  },
);

export type ConsultaClientesInactivos = z.infer<typeof esquemaConsultaClientesInactivos>;

export const esquemaClienteInactivo = z.object({
  clave: z.string(),
  nombre: z.string(),
  telefono: z.string().nullable(),
  ultimoCorte: z.object({
    fecha: z.iso.datetime(),
    servicio: z.object({ id: z.uuid(), nombre: z.string() }),
    barbero: z.object({ id: z.uuid(), nombreVisible: z.string() }),
  }),
  barberoHabitual: z.object({ id: z.uuid(), nombreVisible: z.string() }),
  intervaloDias: z.number().int().min(7).max(90),
  diasSinVenir: z.number().int().min(30),
});

export type ClienteInactivo = z.infer<typeof esquemaClienteInactivo>;

export const esquemaRespuestaClientesInactivos = z.object({
  datos: z.array(esquemaClienteInactivo),
  meta: z.object({
    pagina: z.number().int(),
    limite: z.number().int(),
    total: z.number().int(),
  }),
});

export type RespuestaClientesInactivos = z.infer<typeof esquemaRespuestaClientesInactivos>;

// GET /barberias/:id/clientes/:clave (E4D.G, T10.28, D-82, ADM-11, PNL-02, SEG-04): ficha del
// cliente en esta barberia. Solo PROPIETARIO; cliente sin historial en la barberia -> 404.
// Nunca expone correo; gastoTotal y gastoPromedio cuentan unicamente Pago APROBADO (RN-37).
export const esquemaFichaCliente = z.object({
  clave: esquemaClaveCliente,
  nombre: z.string(),
  telefono: z.string().nullable(),
  marcaCliente: esquemaMarcaCliente.nullable(),
  visitasCompletadas: z.number().int().min(0),
  cancelaciones: z.number().int().min(0),
  ausencias: z.number().int().min(0),
  gastoTotal: z.string().regex(DINERO_RESPUESTA),
  gastoPromedio: z.string().regex(DINERO_RESPUESTA),
  ultimaVisita: z
    .object({
      fecha: z.iso.datetime(),
      servicio: z.object({ id: z.uuid(), nombre: z.string() }),
      barbero: z.object({ id: z.uuid(), nombreVisible: z.string() }),
    })
    .nullable(),
  intervaloDias: z.number().int().min(7).max(90).nullable(),
  proximaCita: z
    .object({
      id: z.uuid(),
      iniciaEn: z.iso.datetime(),
      estado: z.enum(ESTADOS_CITA),
      servicio: z.object({ id: z.uuid(), nombre: z.string() }),
      barbero: z.object({ id: z.uuid(), nombreVisible: z.string() }),
    })
    .nullable(),
  ultimoServicio: z.object({ id: z.uuid(), nombre: z.string() }).nullable(),
});

export type FichaCliente = z.infer<typeof esquemaFichaCliente>;

export const esquemaRespuestaFichaCliente = z.object({ datos: esquemaFichaCliente });

export type RespuestaFichaCliente = z.infer<typeof esquemaRespuestaFichaCliente>;

// POST /barberias/:id/citas (RES-16, D-66, D-67): clienteId (de GET clientes) o nombreCliente mas
// telefonoCliente, nunca ambos ni ninguno. claveIdempotencia (UUID) obligatoria (D2).
export const esquemaRegistrarCita = z
  .strictObject(
    {
      servicioId: z.uuid({ error: 'servicioId debe ser un identificador válido' }),
      barberoId: z.uuid({ error: 'barberoId debe ser un identificador válido' }),
      iniciaEn: z.iso
        .datetime({ offset: true, error: 'iniciaEn debe ser fecha y hora ISO 8601 con zona' })
        .refine(
          enBloqueDeCita,
          'iniciaEn debe caer en un bloque de 15 minutos (:00, :15, :30, :45)',
        ),
      claveIdempotencia: z.uuid({ error: 'claveIdempotencia debe ser un UUID' }),
      clienteId: z.uuid({ error: 'clienteId debe ser un identificador válido' }).optional(),
      nombreCliente: esquemaNombre.optional(),
      telefonoCliente: esquemaTelefonoEcuador.optional(),
      notas: z
        .string({ error: 'Las notas deben ser texto' })
        .trim()
        .max(MAXIMO_NOTAS_CITA, `Las notas deben tener como máximo ${MAXIMO_NOTAS_CITA} caracteres`)
        .regex(SIN_CONTROL, 'Las notas no pueden tener caracteres de control')
        .optional(),
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Campos no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa los datos de la cita',
    },
  )
  .superRefine((entrada, contexto) => {
    const vinculada = entrada.clienteId !== undefined;
    const manual = entrada.nombreCliente !== undefined && entrada.telefonoCliente !== undefined;
    const algunoManual =
      entrada.nombreCliente !== undefined || entrada.telefonoCliente !== undefined;
    if (vinculada ? algunoManual : !manual) {
      contexto.addIssue({
        code: 'custom',
        path: ['clienteId'],
        message: 'Indica clienteId, o bien nombreCliente y telefonoCliente (no ambos)',
      });
    }
  });

export type EntradaRegistrarCita = z.infer<typeof esquemaRegistrarCita>;

// Reasignar una cita, PATCH /citas/:id/reasignar (T9.7, ADM-09, RN-PNL-B, D-64). Solo P. motivo
// opcional (hasta 200, solo para la auditoria); la respuesta es <cita> (RespuestaCita).
export const MAXIMO_MOTIVO_REASIGNACION = 200;

export const esquemaReasignarCita = z.strictObject(
  {
    barberoId: z.uuid({ error: 'barberoId debe ser un identificador válido' }),
    motivo: z
      .string({ error: 'El motivo debe ser texto' })
      .trim()
      .max(
        MAXIMO_MOTIVO_REASIGNACION,
        `El motivo debe tener como máximo ${MAXIMO_MOTIVO_REASIGNACION} caracteres`,
      )
      .regex(SIN_CONTROL, 'El motivo no puede tener caracteres de control')
      .optional(),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los datos de la reasignación',
  },
);

export type EntradaReasignarCita = z.infer<typeof esquemaReasignarCita>;

// D-80: un PENDIENTE ocupa el horario igual que uno APROBADO; el rechazado se borra.
export const ESTADOS_BLOQUEO = ['APROBADO', 'PENDIENTE'] as const;

export type EstadoBloqueo = (typeof ESTADOS_BLOQUEO)[number];

// <bloqueo>: barberoId nulo = toda la barberia (cierre, ADM-07).
export const esquemaBloqueo = z.object({
  id: z.uuid(),
  barberoId: z.uuid().nullable(),
  iniciaEn: z.iso.datetime(),
  terminaEn: z.iso.datetime(),
  motivo: z.string().nullable(),
  estado: z.enum(ESTADOS_BLOQUEO),
});

export type Bloqueo = z.infer<typeof esquemaBloqueo>;

// Crear bloqueo, POST /barberias/:id/bloqueos (T4.4, AGE-08, AGE-09, RN-10, D-42). barberoId: id del
// PerfilBarbero (B: omitido o el suyo; P: omitido = cierre de toda la barberia). Extremos ISO 8601
// con zona, en bloques de 15 minutos sin segundos; terminaEn posterior a iniciaEn. Dia libre =
// ambos extremos en medianoche local de la barberia (sin campo nuevo, D-42).
export const MAXIMO_MOTIVO_BLOQUEO = 200;

const esquemaInstanteBloqueo = (campo: string) =>
  z.iso
    .datetime({ offset: true, error: `${campo} debe ser fecha y hora ISO 8601 con zona` })
    .refine(enBloqueDeCita, `${campo} debe caer en un bloque de 15 minutos (:00, :15, :30, :45)`);

// Se recorta; vacio = sin motivo (null).
const esquemaMotivoBloqueo = z
  .string({ error: 'El motivo debe ser texto' })
  .trim()
  .max(
    MAXIMO_MOTIVO_BLOQUEO,
    `El motivo debe tener como máximo ${MAXIMO_MOTIVO_BLOQUEO} caracteres`,
  )
  .regex(SIN_CONTROL, 'El motivo no puede tener caracteres de control');

export const esquemaCrearBloqueo = z
  .strictObject(
    {
      barberoId: z.uuid({ error: 'barberoId debe ser un identificador válido' }).optional(),
      iniciaEn: esquemaInstanteBloqueo('iniciaEn'),
      terminaEn: esquemaInstanteBloqueo('terminaEn'),
      motivo: esquemaMotivoBloqueo.optional(),
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Campos no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa los datos del bloqueo',
    },
  )
  .superRefine((cuerpo, contexto) => {
    const inicio = Date.parse(cuerpo.iniciaEn);
    const fin = Date.parse(cuerpo.terminaEn);
    if (Number.isNaN(inicio) || Number.isNaN(fin)) return;
    if (fin <= inicio) {
      contexto.addIssue({
        code: 'custom',
        path: ['terminaEn'],
        message: 'terminaEn debe ser posterior a iniciaEn',
      });
    }
  });

export type CrearBloqueo = z.infer<typeof esquemaCrearBloqueo>;

// Editar bloqueo, PATCH /barberias/:id/bloqueos/:bloqueoId (D-80, solo P): al menos un campo; el
// extremo que falta se toma del guardado y la API valida el rango resultante. motivo null o vacio
// lo borra. No cambia barbero ni estado.
export const esquemaEditarBloqueo = z
  .strictObject(
    {
      iniciaEn: esquemaInstanteBloqueo('iniciaEn').optional(),
      terminaEn: esquemaInstanteBloqueo('terminaEn').optional(),
      motivo: esquemaMotivoBloqueo.nullable().optional(),
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Campos no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa los datos del bloqueo',
    },
  )
  .refine((cuerpo) => Object.values(cuerpo).some((valor) => valor !== undefined), {
    message: 'Envía al menos un campo',
  })
  .superRefine((cuerpo, contexto) => {
    if (cuerpo.iniciaEn === undefined || cuerpo.terminaEn === undefined) return;
    const inicio = Date.parse(cuerpo.iniciaEn);
    const fin = Date.parse(cuerpo.terminaEn);
    if (!Number.isNaN(inicio) && !Number.isNaN(fin) && fin <= inicio) {
      contexto.addIssue({
        code: 'custom',
        path: ['terminaEn'],
        message: 'terminaEn debe ser posterior a iniciaEn',
      });
    }
  });

export type EditarBloqueo = z.infer<typeof esquemaEditarBloqueo>;

export const esquemaRespuestaBloqueo = z.object({ datos: esquemaBloqueo });

export type RespuestaBloqueo = z.infer<typeof esquemaRespuestaBloqueo>;

// GET /barberias/:id/bloqueos: desde y hasta opcionales (fechas locales AAAA-MM-DD de la barberia,
// inclusivas, como la agenda): bloqueos que tocan ese rango. barberoId: id del PerfilBarbero.
// estado (D-80): el panel cuenta los PENDIENTE con meta.total.
export const esquemaConsultaBloqueos = z
  .strictObject(
    {
      desde: esquemaFechaLocal('La fecha desde').optional(),
      hasta: esquemaFechaLocal('La fecha hasta').optional(),
      barberoId: esquemaIdConsulta('barberoId').optional(),
      estado: z.enum(ESTADOS_BLOQUEO, { error: 'estado debe ser APROBADO o PENDIENTE' }).optional(),
      ...esquemaPaginacion.shape,
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa la consulta de bloqueos',
    },
  )
  .superRefine(({ desde, hasta }, contexto) => {
    if (desde !== undefined && hasta !== undefined && hasta < desde) {
      contexto.addIssue({
        code: 'custom',
        path: ['hasta'],
        message: 'hasta no puede ser anterior a desde',
      });
    }
  });

export type ConsultaBloqueos = z.infer<typeof esquemaConsultaBloqueos>;

export const esquemaRespuestaBloqueos = z.object({
  datos: z.array(esquemaBloqueo),
  meta: z.object({
    pagina: z.number().int(),
    limite: z.number().int(),
    total: z.number().int(),
  }),
});

export type RespuestaBloqueos = z.infer<typeof esquemaRespuestaBloqueos>;

// Tramo libre de la jornada de un barbero: horario menos pausas, citas activas y bloqueos.
export const esquemaHuecoAgenda = z.object({
  iniciaEn: z.iso.datetime(),
  terminaEn: z.iso.datetime(),
});

export type HuecoAgenda = z.infer<typeof esquemaHuecoAgenda>;

// Jornada efectiva del barbero en el dia (RN-05, D-31): horario propio dentro del general en
// zonaHoraria de la barberia; null si no trabaja, hay cierre o bloqueo de dia completo, o sin
// barbero consultado.
export const esquemaJornadaAgenda = z.object({
  inicio: esquemaHoraLocal,
  fin: esquemaHoraLocal,
});

export type JornadaAgenda = z.infer<typeof esquemaJornadaAgenda>;

// Un dia local: citas por iniciaEn ascendente; totalCitas sin CANCELADA; bloqueos que tocan el dia
// (tambien los de toda la barberia); huecos, jornada, completadas e ingresos (RN-37) solo al
// consultar un barbero, si no nulos.
export const esquemaDiaAgenda = z.object({
  fecha: z.string().regex(FORMATO_FECHA_LOCAL),
  totalCitas: z.number().int(),
  completadas: z.number().int().nullable(),
  ingresos: z
    .string()
    .regex(/^\d+\.\d{2}$/)
    .nullable(),
  citas: z.array(esquemaCitaAgenda),
  bloqueos: z.array(esquemaBloqueo),
  huecos: z.array(esquemaHuecoAgenda).nullable(),
  jornada: esquemaJornadaAgenda.nullable(),
});

export type DiaAgenda = z.infer<typeof esquemaDiaAgenda>;

export const esquemaAgenda = z.object({
  desde: z.string().regex(FORMATO_FECHA_LOCAL),
  hasta: z.string().regex(FORMATO_FECHA_LOCAL),
  completadas: z.number().int().nullable(),
  ingresos: z
    .string()
    .regex(/^\d+\.\d{2}$/)
    .nullable(),
  dias: z.array(esquemaDiaAgenda),
});

export type Agenda = z.infer<typeof esquemaAgenda>;

export const esquemaRespuestaAgenda = z.object({ datos: esquemaAgenda });

export type RespuestaAgenda = z.infer<typeof esquemaRespuestaAgenda>;

// Ficha de estilo para el personal, GET /citas/:id/ficha-estilo (AGE-12, IA-06, HU-IA-03, D-38,
// D-43). urlFotoReferencia: URL temporal de 10 minutos; nula sin foto o en estado final.
// ultimoServicio: la COMPLETADA mas reciente del mismo cliente en esta barberia con iniciaEn
// anterior; nulo si no hay o si la cita es manual. Nunca rasgos ni recomendaciones del asesor.
export const esquemaUltimoServicio = z.object({
  iniciaEn: z.iso.datetime(),
  servicio: z.object({ id: z.uuid(), nombre: z.string() }),
  barbero: z.object({ id: z.uuid(), nombreVisible: z.string() }),
});

export type UltimoServicio = z.infer<typeof esquemaUltimoServicio>;

export const esquemaFichaEstilo = z.object({
  citaId: z.uuid(),
  notas: z.string().nullable(),
  urlFotoReferencia: z.string().nullable(),
  ultimoServicio: esquemaUltimoServicio.nullable(),
});

export type FichaEstilo = z.infer<typeof esquemaFichaEstilo>;

export const esquemaRespuestaFichaEstilo = z.object({ datos: esquemaFichaEstilo });

export type RespuestaFichaEstilo = z.infer<typeof esquemaRespuestaFichaEstilo>;

// Lista de espera (NOT-04, D-52):
// - POST /barberias/:id/lista-espera `{ servicioId, barberoId?, fecha }` → 201 (o 200 idempotente).
//   barberoId es el PerfilBarbero (omitido = Cualquiera disponible); fecha AAAA-MM-DD local.
// - GET /lista-espera/mias → 200 `{ datos: [<inscripcion>] }` (solo vigentes: fecha >= hoy local).
// - DELETE /lista-espera/:id → 204.
export const MAXIMO_LISTA_ESPERA = 5;

export const esquemaCrearListaEspera = z.strictObject(
  {
    servicioId: z.uuid({ error: 'servicioId debe ser un identificador válido' }),
    barberoId: z.uuid({ error: 'barberoId debe ser un identificador válido' }).optional(),
    fecha: esquemaFechaLocal('La fecha'),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los datos de la lista de espera',
  },
);

export type EntradaCrearListaEspera = z.infer<typeof esquemaCrearListaEspera>;

export const esquemaInscripcionEspera = z.object({
  id: z.uuid(),
  fecha: z.string().regex(FORMATO_FECHA_LOCAL),
  barberia: z.object({ id: z.uuid(), nombre: z.string() }),
  servicio: z.object({ id: z.uuid(), nombre: z.string() }),
  barbero: z.object({ id: z.uuid(), nombreVisible: z.string() }).nullable(),
  creadoEn: z.iso.datetime(),
});

export type InscripcionEspera = z.infer<typeof esquemaInscripcionEspera>;

export const esquemaRespuestaInscripcionEspera = z.object({ datos: esquemaInscripcionEspera });

export type RespuestaInscripcionEspera = z.infer<typeof esquemaRespuestaInscripcionEspera>;

export const esquemaRespuestaListaEspera = z.object({ datos: z.array(esquemaInscripcionEspera) });

export type RespuestaListaEspera = z.infer<typeof esquemaRespuestaListaEspera>;

// Bandeja de notificaciones (E4B.D, D-54, RN-NOT-C; bandeja del panel E4D.I, O3, D-84, RN-NOT-E):
// - App (barberiaId nulo): GET /notificaciones, PATCH /notificaciones/:id/leida, PATCH /notificaciones/leidas.
// - Panel (solo PROPIETARIO de :id, barberiaId = :id): GET /barberias/:id/notificaciones,
//   PATCH /barberias/:id/notificaciones/:notificacionId/leida, PATCH /barberias/:id/notificaciones/leidas.
//   Cursor `antesDe` = `<creadoEn ISO>|<id UUID>` de la ultima recibida; orden `creadoEn DESC, id DESC`.
//   `noLeidas` se devuelve solo en la primera pagina (sin `antesDe`).
export const LIMITE_NOTIFICACIONES_DEFECTO = 20;
export const LIMITE_NOTIFICACIONES_MAXIMO = 50;
export const TIPOS_NOTIFICACION_PANEL = [
  'BLOQUEO_POR_APROBAR',
  'BLOQUEO_CREADO',
  'CITA_CANCELADA',
  'CITA_SERVICIO_CAMBIADO',
  'NUEVA_RESENA',
  'RESENA_REPORTADA',
  'CITAS_SIN_CERRAR',
  'BARBERIA_PAUSADA',
  'RESUMEN_SEMANAL', // D-85: solo bandeja del panel
  'DEVOLUCION_ANTICIPO', // D-92: solo bandeja del panel
  'SUSCRIPCION', // D-94 a D-98: solo bandeja del panel
] as const;
export type TipoNotificacionPanel = (typeof TIPOS_NOTIFICACION_PANEL)[number];

export const TIPOS_NOTIFICACION = [
  'CITA_CREADA',
  'CITA_CANCELADA',
  'CITA_SERVICIO_CAMBIADO',
  'RECORDATORIO_CITA',
  'HORARIO_LIBERADO',
  'RESENA_SOLICITADA',
  'TOCA_VOLVER',
  'BLOQUEO_CREADO',
  'BLOQUEO_POR_APROBAR',
  'BLOQUEO_RECHAZADO',
  'NUEVA_RESENA',
  'RESENA_REPORTADA',
  'CITAS_SIN_CERRAR',
  'BARBERIA_PAUSADA',
  'RESUMEN_SEMANAL', // D-85: solo bandeja del panel
  'DEVOLUCION_ANTICIPO', // D-92: solo bandeja del panel
  'SUSCRIPCION', // D-94 a D-98: solo bandeja del panel
] as const;
export type TipoNotificacion = (typeof TIPOS_NOTIFICACION)[number];

export const esquemaNotificacion = z.object({
  id: z.uuid(),
  tipo: z.string(),
  titulo: z.string(),
  cuerpo: z.string(),
  datos: z.record(z.string(), z.unknown()),
  leidaEn: z.iso.datetime().nullable(),
  creadoEn: z.iso.datetime(),
});

export type NotificacionUsuario = z.infer<typeof esquemaNotificacion>;

export const esquemaMetaNotificaciones = z.object({
  limite: z.number().int().min(1).max(LIMITE_NOTIFICACIONES_MAXIMO),
  siguienteCursor: z.string().nullable(),
  noLeidas: z.number().int().min(0).optional(),
});

export type MetaNotificaciones = z.infer<typeof esquemaMetaNotificaciones>;

export const esquemaRespuestaNotificaciones = z.object({
  datos: z.array(esquemaNotificacion),
  meta: esquemaMetaNotificaciones,
});

export type RespuestaNotificaciones = z.infer<typeof esquemaRespuestaNotificaciones>;

export const esquemaRespuestaNotificacion = z.object({
  datos: esquemaNotificacion,
});

export type RespuestaNotificacion = z.infer<typeof esquemaRespuestaNotificacion>;

// Foto de perfil del usuario (E4B.E, D-56): privada con URL temporal firmada.
// - PUT /usuarios/yo/foto → 200 `{ datos: { urlFoto } }`
// - DELETE /usuarios/yo/foto → 204
export const esquemaFotoPerfil = z.object({
  urlFoto: z.string().min(1),
});

export type FotoPerfil = z.infer<typeof esquemaFotoPerfil>;

export const esquemaRespuestaFotoPerfil = z.object({
  datos: esquemaFotoPerfil,
});

export type RespuestaFotoPerfil = z.infer<typeof esquemaRespuestaFotoPerfil>;

// Preferencias de notificaciones opcionales (NOT-07, E4B.E, D-55, D-68, RN-NOT-D):
// - GET /usuarios/yo/preferencias-notificaciones → 200 `{ datos: { recordatorios, listaEspera, resenas, volver, volverPreguntadoVeces, volverPreguntadoCitaId } }`
// - PATCH /usuarios/yo/preferencias-notificaciones → 200 `{ datos: <preferencias> }`
export const esquemaPreferenciasNotificaciones = z.object({
  recordatorios: z.boolean(),
  listaEspera: z.boolean(),
  resenas: z.boolean(),
  volver: z.boolean().nullable(),
  volverPreguntadoVeces: z.number().int().min(0).max(2),
  volverPreguntadoCitaId: z.uuid().nullable(),
});

export type PreferenciasNotificaciones = z.infer<typeof esquemaPreferenciasNotificaciones>;

export const esquemaRespuestaPreferenciasNotificaciones = z.object({
  datos: esquemaPreferenciasNotificaciones,
});

export type RespuestaPreferenciasNotificaciones = z.infer<
  typeof esquemaRespuestaPreferenciasNotificaciones
>;

export const esquemaActualizarPreferenciasNotificaciones = z
  .strictObject(
    {
      recordatorios: z.boolean({ error: 'recordatorios debe ser verdadero o falso' }).optional(),
      listaEspera: z.boolean({ error: 'listaEspera debe ser verdadero o falso' }).optional(),
      resenas: z.boolean({ error: 'resenas debe ser verdadero o falso' }).optional(),
      volver: z.boolean({ error: 'volver debe ser verdadero o falso' }).optional(),
      omitirVolverCitaId: esquemaUuid.optional(),
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Campos no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa las preferencias enviadas',
    },
  )
  .refine(
    (datos) =>
      datos.recordatorios !== undefined ||
      datos.listaEspera !== undefined ||
      datos.resenas !== undefined ||
      datos.volver !== undefined ||
      datos.omitirVolverCitaId !== undefined,
    { message: 'Envía al menos una preferencia para actualizar' },
  )
  .refine((datos) => !(datos.volver !== undefined && datos.omitirVolverCitaId !== undefined), {
    message: 'No puedes responder y omitir la preferencia volver al mismo tiempo',
  });

export type EntradaActualizarPreferenciasNotificaciones = z.infer<
  typeof esquemaActualizarPreferenciasNotificaciones
>;

// Eliminar cuenta (E4B.E, D-56, RNF-22, RN-CTA-B, RN-CTA-C):
// - DELETE /usuarios/yo → 204; exige confirmacion literal "ELIMINAR" e idToken reciente de Firebase.
export const CONFIRMACION_ELIMINAR_CUENTA = 'ELIMINAR' as const;

export const esquemaEliminarCuenta = z.strictObject(
  {
    idToken: z
      .string({ error: 'Debes confirmar tu identidad para eliminar tu cuenta' })
      .trim()
      .min(1, 'Debes confirmar tu identidad para eliminar tu cuenta')
      .max(4096, 'El token de confirmación no es válido'),
    confirmacion: z.literal(CONFIRMACION_ELIMINAR_CUENTA, {
      error: 'Escribe ELIMINAR para confirmar',
    }),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los datos para eliminar tu cuenta',
  },
);

export type EntradaEliminarCuenta = z.infer<typeof esquemaEliminarCuenta>;

// ---------------------------------------------------------------------------------------------
// Panel 2 (T9.3, PNL-02, PNL-03, ADM-13, D-07, RN-ADM-B, RN-37, RN-38).

// GET /barberias/:id/configuracion: los 4 primeros pasos son la regla D-07; `progreso` cuenta solo
// los requeridos. `cantidad` es opcional (por ejemplo, los barberos sin horario propio).
export const CODIGOS_PASO_CONFIGURACION = [
  'DATOS',
  'SERVICIOS',
  'HORARIO',
  'EQUIPO',
  'HORARIO_BARBEROS',
  'PORTADA',
  'UBICACION',
] as const;

export const esquemaPasoConfiguracion = z.object({
  codigo: z.enum(CODIGOS_PASO_CONFIGURACION),
  requerido: z.boolean(),
  completo: z.boolean(),
  cantidad: z.number().int().nonnegative().optional(),
});

export const esquemaConfiguracionBarberia = z.object({
  publicada: z.boolean(),
  visibleParaClientes: z.boolean(),
  fechaRegresoEn: z.iso.datetime().nullable(),
  activo: z.boolean(),
  progreso: z.object({
    completos: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  }),
  pasos: z.array(esquemaPasoConfiguracion),
});

// O4 (D-83): PATCH /barberias/:id/visibilidad (solo P).
export const esquemaEntradaVisibilidadBarberia = z
  .strictObject(
    {
      visibleParaClientes: z.boolean({ error: 'Indica si la barbería es visible para clientes' }),
      fechaRegresoEn: z.iso
        .datetime({ offset: true, error: 'Indica una fecha de regreso válida' })
        .nullable()
        .optional(),
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Campos no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa los datos enviados',
    },
  )
  .superRefine((datos, ctx) => {
    if (datos.visibleParaClientes && datos.fechaRegresoEn) {
      ctx.addIssue({
        code: 'custom',
        path: ['fechaRegresoEn'],
        message: 'No indiques fecha de regreso al reactivar la barbería',
      });
    }
  });

export type EntradaVisibilidadBarberia = z.infer<typeof esquemaEntradaVisibilidadBarberia>;

export const esquemaVisibilidadBarberia = z.object({
  id: z.uuid(),
  publicada: z.boolean(),
  visibleParaClientes: z.boolean(),
  fechaRegresoEn: z.iso.datetime().nullable(),
});

export type VisibilidadBarberia = z.infer<typeof esquemaVisibilidadBarberia>;

export const esquemaRespuestaVisibilidadBarberia = z.object({
  datos: esquemaVisibilidadBarberia,
});

export type RespuestaVisibilidadBarberia = z.infer<typeof esquemaRespuestaVisibilidadBarberia>;

export const esquemaRespuestaConfiguracion = z.object({ datos: esquemaConfiguracionBarberia });

export type PasoConfiguracion = z.infer<typeof esquemaPasoConfiguracion>;
export type ConfiguracionBarberia = z.infer<typeof esquemaConfiguracionBarberia>;
export type RespuestaConfiguracion = z.infer<typeof esquemaRespuestaConfiguracion>;

// GET /barberias/:id/resumen?fecha?: AAAA-MM-DD local; sin fecha, hoy en zonaHoraria (RN-38).
export const esquemaConsultaResumen = z.strictObject(
  { fecha: esquemaFechaLocal('La fecha').optional() },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa la consulta del resumen',
  },
);

export type ConsultaResumen = z.infer<typeof esquemaConsultaResumen>;

export const TIPOS_AVISO_RESUMEN = [
  'CITAS_FUERA_DE_HORARIO',
  'CITAS_SIN_CERRAR',
  'INVITACION_PENDIENTE',
  'BARBERO_SIN_HORARIO',
  'CLIENTES_INACTIVOS',
  'BARBERIA_PAUSADA',
] as const;

export const esquemaAvisoResumen = z.object({
  tipo: z.enum(TIPOS_AVISO_RESUMEN),
  cantidad: z.number().int().nonnegative(),
  barberoId: z.uuid().optional(), // id del PerfilBarbero
  nombre: z.string().optional(),
  membresiaId: z.uuid().optional(),
});

export const esquemaPuntoSerieSemanal = z.object({
  fecha: z.string().regex(FORMATO_FECHA_LOCAL),
  citas: z.number().int().nonnegative(),
  ingresos: z.string().regex(/^\d+\.\d{2}$/),
  ocupacion: z.number().int().min(0).max(100),
});

export type PuntoSerieSemanal = z.infer<typeof esquemaPuntoSerieSemanal>;

export const esquemaComparacionSemanaAnterior = z.object({
  citasActual: z.number().int().nonnegative(),
  citasAnterior: z.number().int().nonnegative(),
  ingresosActual: z.string().regex(/^\d+\.\d{2}$/),
  ingresosAnterior: z.string().regex(/^\d+\.\d{2}$/),
  ocupacionActual: z.number().int().min(0).max(100),
  ocupacionAnterior: z.number().int().min(0).max(100),
});

export type ComparacionSemanaAnterior = z.infer<typeof esquemaComparacionSemanaAnterior>;

export const esquemaResumenDia = z.object({
  fecha: z.string().regex(FORMATO_FECHA_LOCAL),
  citas: z.object({
    total: z.number().int().nonnegative(),
    completadas: z.number().int().nonnegative(),
    porAtender: z.number().int().nonnegative(),
    canceladas: z.number().int().nonnegative(),
    ausentes: z.number().int().nonnegative(),
  }),
  ingresos: z.string().regex(/^\d+\.\d{2}$/), // RN-37
  ingresosEsperados: z.string().regex(/^\d+\.\d{2}$/), // cobrado + PENDIENTE vigente y CONFIRMADA del dia
  ocupacion: z.number().int().min(0).max(100),
  serieSemanal: z.array(esquemaPuntoSerieSemanal).length(7),
  comparacionSemanaAnterior: esquemaComparacionSemanaAnterior,
  proximas: z.array(esquemaCitaAgenda),
  avisos: z.array(esquemaAvisoResumen),
});

export const esquemaRespuestaResumen = z.object({ datos: esquemaResumenDia });

export type AvisoResumen = z.infer<typeof esquemaAvisoResumen>;
export type ResumenDia = z.infer<typeof esquemaResumenDia>;
export type RespuestaResumen = z.infer<typeof esquemaRespuestaResumen>;

// ---------------------------------------------------------------------------------------------
// Portafolio por barbero (E4D.F, D-74).

export const MAXIMO_FOTOS_PORTAFOLIO = 30;
export const LIMITE_PORTAFOLIO_DEFECTO = 20;
export const LIMITE_PORTAFOLIO_MAXIMO = 50;

export const esquemaDescripcionPortafolio = z
  .string({ error: 'La descripción debe ser texto' })
  .trim()
  .max(120, 'La descripción debe tener como máximo 120 caracteres')
  .regex(SIN_CONTROL, 'La descripción no puede tener caracteres de control');

export const esquemaEditarFotoPortafolio = z
  .strictObject({
    estilo: esquemaCodigoEstiloCorte.optional(),
    descripcion: esquemaDescripcionPortafolio.nullable().optional(),
  })
  .refine(({ estilo, descripcion }) => estilo !== undefined || descripcion !== undefined, {
    error: 'Envía el estilo o la descripción',
  });

export type EntradaEditarFotoPortafolio = z.infer<typeof esquemaEditarFotoPortafolio>;

export const esquemaEliminarFotosPortafolio = z.strictObject({
  ids: z
    .array(esquemaUuid)
    .min(1, 'Selecciona al menos una foto')
    .max(MAXIMO_FOTOS_PORTAFOLIO, `Selecciona hasta ${MAXIMO_FOTOS_PORTAFOLIO} fotos`)
    .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, {
      error: 'Los identificadores de foto no pueden repetirse',
    })
    .meta({ uniqueItems: true }),
});

export type EntradaEliminarFotosPortafolio = z.infer<typeof esquemaEliminarFotosPortafolio>;

// Respaldo de consentimiento: solo incluido para el propietario ACTIVO o el barbero dueno (D-74).
export const esquemaConsentimientoPortafolio = z.object({
  confirmadoPorNombre: z.string(),
  confirmadoEn: z.iso.datetime(),
});

export type ConsentimientoPortafolio = z.infer<typeof esquemaConsentimientoPortafolio>;

export const esquemaFotoPortafolio = z.object({
  id: z.uuid(),
  perfilBarberoId: z.uuid(),
  barberiaId: z.uuid(),
  url: z.string(),
  estilo: esquemaCodigoEstiloCorte,
  descripcion: z.string().nullable(),
  creadaEn: z.iso.datetime(),
  consentimiento: esquemaConsentimientoPortafolio.optional(),
});

export type FotoPortafolio = z.infer<typeof esquemaFotoPortafolio>;

export const esquemaRespuestaFotoPortafolio = z.object({
  datos: esquemaFotoPortafolio,
});

export type RespuestaFotoPortafolio = z.infer<typeof esquemaRespuestaFotoPortafolio>;

export const esquemaConsultaPortafolio = z.strictObject(
  {
    estilo: esquemaCodigoEstiloCorte.optional(),
    cursor: z
      .string({ error: 'El cursor no es válido' })
      .trim()
      .min(1, 'El cursor no es válido')
      .max(120, 'El cursor no es válido')
      .optional(),
    limite: z.coerce
      .number({ error: 'El límite debe ser un entero entre 1 y 50' })
      .int('El límite debe ser un entero entre 1 y 50')
      .min(1, 'El límite debe ser al menos 1')
      .max(LIMITE_PORTAFOLIO_MAXIMO, 'El límite máximo es 50')
      .default(LIMITE_PORTAFOLIO_DEFECTO),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
        : 'Revisa los filtros del portafolio',
  },
);

export type ConsultaPortafolio = z.infer<typeof esquemaConsultaPortafolio>;

export const esquemaRespuestaPortafolio = z.object({
  datos: z.array(esquemaFotoPortafolio),
  meta: z.object({
    redesSociales: esquemaRedesSociales.optional(),
    total: z.number().int().min(0),
    // D-131: estilos con al menos una foto visible, sin el filtro `estilo`: los que se ofrecen
    // en los filtros.
    estilosConFotos: z.array(esquemaCodigoEstiloCorte),
    siguienteCursor: z.string().nullable(),
  }),
});

export type RespuestaPortafolio = z.infer<typeof esquemaRespuestaPortafolio>;

// D-77: analisis de foto de portafolio en memoria antes de subirla (I1, S2).
export const esquemaAnalisisFotoPortafolio = z.object({
  estilo: esquemaCodigoEstiloCorte.nullable(),
  descripcion: z.string().max(120).nullable(),
  rostroFrontal: z.boolean(),
});

export type AnalisisFotoPortafolio = z.infer<typeof esquemaAnalisisFotoPortafolio>;

export const esquemaRespuestaAnalisisFotoPortafolio = z.object({
  datos: esquemaAnalisisFotoPortafolio,
});

export type RespuestaAnalisisFotoPortafolio = z.infer<
  typeof esquemaRespuestaAnalisisFotoPortafolio
>;

// D-77: sugerencia opcional de descripcion en el panel (servicio y barberia). Nunca guarda nada.
export const esquemaEntradaSugerirDescripcionServicio = z.strictObject(
  {
    nombre: camposServicio.nombre,
    duracionMinutos: camposServicio.duracionMinutos.optional(),
    precio: camposServicio.precio.optional(),
    etiquetasEstilo: esquemaEtiquetasEstilo.default([]),
  },
  { error: errorCuerpoServicio },
);

export type EntradaSugerirDescripcionServicio = z.infer<
  typeof esquemaEntradaSugerirDescripcionServicio
>;

export const esquemaEntradaSugerirDescripcionBarberia = z.strictObject(
  {
    nombre: z
      .string({ error: 'El nombre debe ser texto' })
      .trim()
      .min(3, 'El nombre debe tener al menos 3 caracteres')
      .max(80, 'El nombre debe tener como máximo 80 caracteres')
      .regex(SIN_CONTROL, 'El nombre no puede tener caracteres de control')
      .optional(),
    direccion: z
      .string({ error: 'La dirección debe ser texto' })
      .trim()
      .min(3, 'La dirección debe tener al menos 3 caracteres')
      .max(200, 'La dirección debe tener como máximo 200 caracteres')
      .regex(SIN_CONTROL, 'La dirección no puede tener caracteres de control')
      .optional(),
  },
  {
    error: (problema) =>
      problema.code === 'unrecognized_keys'
        ? `Campos no permitidos: ${problema.keys.join(', ')}`
        : 'Envía los datos de la barbería',
  },
);

export type EntradaSugerirDescripcionBarberia = z.infer<
  typeof esquemaEntradaSugerirDescripcionBarberia
>;

export const esquemaSugerenciaDescripcion = z.object({
  descripcion: z.string(),
});

export type SugerenciaDescripcion = z.infer<typeof esquemaSugerenciaDescripcion>;

export const esquemaRespuestaSugerenciaDescripcion = z.object({
  datos: esquemaSugerenciaDescripcion,
});

export type RespuestaSugerenciaDescripcion = z.infer<typeof esquemaRespuestaSugerenciaDescripcion>;

// ---------------------------------------------------------------------------------------------
// E5.C (EST-01 a EST-08, RN-37, RN-38, RN-EST-A, D-85): estadisticas del propietario.

export const PERIODOS_ESTADISTICAS = ['hoy', 'semana', 'mes', 'rango'] as const;
export type PeriodoEstadisticas = (typeof PERIODOS_ESTADISTICAS)[number];

// RN-EST-A: un rango personalizado abarca como maximo 366 dias (ambos extremos incluidos).
export const MAXIMO_DIAS_ESTADISTICAS = 366;

// GET /barberias/:id/estadisticas[/demanda|/exportar]: periodo (por defecto mes), desde y hasta solo
// con rango, barberoId opcional (id del PerfilBarbero de esa barberia).
export const esquemaConsultaEstadisticas = z
  .strictObject(
    {
      periodo: z
        .enum(PERIODOS_ESTADISTICAS, { error: 'El periodo debe ser hoy, semana, mes o rango' })
        .default('mes'),
      desde: esquemaFechaLocal('La fecha desde').optional(),
      hasta: esquemaFechaLocal('La fecha hasta').optional(),
      barberoId: esquemaIdConsulta('El barbero').optional(),
    },
    {
      error: (problema) =>
        problema.code === 'unrecognized_keys'
          ? `Parámetros no permitidos: ${problema.keys.join(', ')}`
          : 'Revisa la consulta de estadísticas',
    },
  )
  .superRefine((consulta, contexto) => {
    if (consulta.periodo !== 'rango') {
      if (consulta.desde !== undefined || consulta.hasta !== undefined) {
        contexto.addIssue({
          code: 'custom',
          path: [consulta.desde !== undefined ? 'desde' : 'hasta'],
          message: 'Solo el periodo rango usa desde y hasta',
        });
      }
      return;
    }
    if (consulta.desde === undefined || consulta.hasta === undefined) {
      contexto.addIssue({
        code: 'custom',
        path: [consulta.desde === undefined ? 'desde' : 'hasta'],
        message: 'El rango necesita las fechas desde y hasta',
      });
      return;
    }
    const dias = diasDesdeEpoca(consulta.hasta) - diasDesdeEpoca(consulta.desde) + 1;
    if (dias < 1) {
      contexto.addIssue({
        code: 'custom',
        path: ['hasta'],
        message: 'La fecha hasta no puede ser anterior a desde',
      });
    } else if (dias > MAXIMO_DIAS_ESTADISTICAS) {
      contexto.addIssue({
        code: 'custom',
        path: ['hasta'],
        message: `El rango puede abarcar como máximo ${MAXIMO_DIAS_ESTADISTICAS} días`,
      });
    }
  });

export type ConsultaEstadisticas = z.infer<typeof esquemaConsultaEstadisticas>;

const esquemaDineroEstadisticas = z.string().regex(DINERO_RESPUESTA);
const esquemaFechaEstadisticas = z.string().regex(FORMATO_FECHA_LOCAL);
// (actual - anterior) / anterior * 100 con 1 decimal; null si el anterior es 0 (RN-EST-A).
const esquemaVariacion = z.number().nullable();

export const esquemaPeriodoEstadisticas = z.object({
  periodo: z.enum(PERIODOS_ESTADISTICAS),
  desde: esquemaFechaEstadisticas,
  hasta: esquemaFechaEstadisticas,
  anteriorDesde: esquemaFechaEstadisticas,
  anteriorHasta: esquemaFechaEstadisticas,
  zonaHoraria: z.string(),
  barberoId: z.uuid().nullable(),
});

export type PeriodoEstadisticasRespuesta = z.infer<typeof esquemaPeriodoEstadisticas>;

export const esquemaIndicadorDinero = z.object({
  actual: esquemaDineroEstadisticas,
  anterior: esquemaDineroEstadisticas,
  variacion: esquemaVariacion,
});

export const esquemaIndicadorConteo = z.object({
  actual: z.number().int().nonnegative(),
  anterior: z.number().int().nonnegative(),
  variacion: esquemaVariacion,
});

// Ocupacion en porcentaje con 1 decimal, tope 100 (RN-EST-B).
export const esquemaIndicadorPorcentaje = z.object({
  actual: z.number().min(0).max(100),
  anterior: z.number().min(0).max(100),
  variacion: esquemaVariacion,
});

export const esquemaEstadisticas = z.object({
  periodo: esquemaPeriodoEstadisticas,
  tarjetas: z.object({
    ingresos: esquemaIndicadorDinero, // RN-37
    citas: esquemaIndicadorConteo, // citas COMPLETADA
    ocupacion: esquemaIndicadorPorcentaje,
    ticketPromedio: esquemaIndicadorDinero, // ingresos de COMPLETADA / COMPLETADA
  }),
  ingresos: z.object({
    total: esquemaDineroEstadisticas,
    porBarbero: z.array(
      z.object({
        barberoId: z.uuid(), // id del PerfilBarbero
        nombreVisible: z.string(),
        total: esquemaDineroEstadisticas,
      }),
    ),
    // Un punto por dia local del periodo, con ceros.
    porDia: z.array(
      z.object({ fecha: esquemaFechaEstadisticas, total: esquemaDineroEstadisticas }),
    ),
    // Los cuatro metodos, con ceros.
    porMetodo: z.array(
      z.object({ metodo: z.enum(METODOS_PAGO), total: esquemaDineroEstadisticas }),
    ),
  }),
});

export type Estadisticas = z.infer<typeof esquemaEstadisticas>;

export const esquemaRespuestaEstadisticas = z.object({ datos: esquemaEstadisticas });

export type RespuestaEstadisticas = z.infer<typeof esquemaRespuestaEstadisticas>;

// GET /barberias/:id/estadisticas/demanda (EST-04 a EST-06, HU-EST-02, RN-EST-B, D-85).
export const esquemaOcupacionBarbero = z.object({
  barberoId: z.uuid(), // id del PerfilBarbero
  nombreVisible: z.string(),
  ocupacion: z.number().min(0).max(100),
  minutosReservados: z.number().int().nonnegative(),
  minutosDisponibles: z.number().int().nonnegative(),
});

// Citas reservadas por dia ISO (1 = lunes … 7 = domingo) y hora local de inicio; solo celdas con citas.
export const esquemaCeldaMapaCalor = z.object({
  diaSemana: z.number().int().min(1).max(7),
  hora: z.number().int().min(0).max(23),
  citas: z.number().int().positive(),
});

export const esquemaDemandaEstadisticas = z.object({
  periodo: esquemaPeriodoEstadisticas,
  ocupacion: z.object({
    total: z.number().min(0).max(100),
    porBarbero: z.array(esquemaOcupacionBarbero),
  }),
  mapaCalor: z.array(esquemaCeldaMapaCalor),
  cancelaciones: z.object({
    total: z.number().int().nonnegative(),
    porCliente: z.number().int().nonnegative(),
    porPersonal: z.number().int().nonnegative(),
    porSistema: z.number().int().nonnegative(), // anticipo vencido
  }),
  ausencias: z.number().int().nonnegative(),
  servicios: z.object({
    // Top 5 por citas COMPLETADA y top 5 por ingresos RN-37.
    masSolicitados: z.array(
      z.object({ servicioId: z.uuid(), nombre: z.string(), citas: z.number().int().positive() }),
    ),
    masIngresos: z.array(
      z.object({ servicioId: z.uuid(), nombre: z.string(), total: esquemaDineroEstadisticas }),
    ),
  }),
  // Sin filtro por barbero: las consultas no tienen barbero (D-85).
  asesor: z.object({
    consultas: z.number().int().nonnegative(),
    conReserva: z.number().int().nonnegative(),
    conversion: z.number().min(0).max(100),
    cortesMasRecomendados: z.array(
      z.object({ servicioId: z.uuid(), nombre: z.string(), veces: z.number().int().positive() }),
    ),
  }),
  // EST-07, RN-EST-C: clientes con al menos 1 COMPLETADA en el periodo (total = nuevos + frecuentes
  // + recurrentes). sinVisitas45 es un umbral fijo a hoy, distinto de "Por recuperar" (D-69).
  clientes: z.object({
    total: z.number().int().nonnegative(),
    nuevos: z.number().int().nonnegative(),
    frecuentes: z.number().int().nonnegative(),
    recurrentes: z.number().int().nonnegative(),
    sinVisitas45: z.number().int().nonnegative(),
  }),
});

export type DemandaEstadisticas = z.infer<typeof esquemaDemandaEstadisticas>;

export const esquemaRespuestaDemandaEstadisticas = z.object({ datos: esquemaDemandaEstadisticas });

export type RespuestaDemandaEstadisticas = z.infer<typeof esquemaRespuestaDemandaEstadisticas>;

// GET /barberias/:id/estadisticas/resumen-semanal (IA-12, RN-EST-E, D-85): el ultimo resumen LISTO
// de la barberia, o null si aun no hay ninguno.
export const ORIGENES_RESUMEN_SEMANAL = ['IA', 'PLANTILLA'] as const;
export const MAXIMO_TEXTO_RESUMEN_SEMANAL = 600;
export const MAXIMO_RECOMENDACION_RESUMEN_SEMANAL = 200;

export const esquemaResumenSemanal = z.object({
  semanaInicio: z.string().regex(FORMATO_FECHA_LOCAL), // lunes local
  semanaFin: z.string().regex(FORMATO_FECHA_LOCAL), // domingo local
  origen: z.enum(ORIGENES_RESUMEN_SEMANAL),
  texto: z.string().max(MAXIMO_TEXTO_RESUMEN_SEMANAL),
  recomendacion: z.string().max(MAXIMO_RECOMENDACION_RESUMEN_SEMANAL),
  generadoEn: z.iso.datetime(),
});

export type ResumenSemanal = z.infer<typeof esquemaResumenSemanal>;

export const esquemaRespuestaResumenSemanal = z.object({
  datos: esquemaResumenSemanal.nullable(),
});

export type RespuestaResumenSemanal = z.infer<typeof esquemaRespuestaResumenSemanal>;
