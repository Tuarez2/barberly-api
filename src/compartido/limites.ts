// Limites de tasa (SEG-09, D-15, D-40, RN-ADM-D). Los del registro, el inicio de sesion y la
// clave propia (D-03, D-14, D-16, AUT-06, AUT-07) se retiraron con D-40; queda el del canje.
// Almacen en memoria: la API corre en una instancia. La IP del cliente sale de PROXIES_CONFIABLES (D-15).
import { ipKeyGenerator, MemoryStore, rateLimit } from 'express-rate-limit';

import { configuracion } from './configuracion';
import { ErrorNegocio } from './errores';
import { ahora } from './reloj';

const UN_MINUTO_MS = 60 * 1000;
const UNA_HORA_MS = 60 * 60 * 1000;

const almacenCanjeFirebasePorIp = new MemoryStore();
const almacenCerrarSesionesPorIp = new MemoryStore();
const almacenCorreoCuentaPorIp = new MemoryStore();
const almacenInvitacionesPorBarberia = new MemoryStore();
const almacenLibreHoyPorUsuario = new MemoryStore();
const almacenClientesPorUsuario = new MemoryStore();
const almacenAnticipoPrevistoPorUsuario = new MemoryStore();
const almacenCuentaPorUsuario = new MemoryStore();
const almacenLecturaPublicaPorIp = new MemoryStore();

// D-81: limite por usuario (verificacion) o correo normalizado (recuperacion): 1/min y 5/hora.
// Usa reloj.ahora() para pruebas deterministicas y acota el numero maximo de claves en memoria.
export const LIMITE_CORREO_POR_MINUTO = 1;
export const LIMITE_CORREO_POR_HORA = 5;
const MAX_CLAVES_HISTORIAL_CORREO = 10_000;
const historialEnviosCorreo = new Map<string, number[]>();

const demasiadasSolicitudes = () =>
  new ErrorNegocio('DEMASIADAS_SOLICITUDES', 429, 'Demasiados intentos. Espera un momento.');

// D-40, D-15: va antes de validar y cuenta todos los canjes de la IP, tambien los rechazados (422,
// 401, 403, 409): asi nadie prueba idToken sin limite.
export const limitarCanjeFirebasePorIp = rateLimit({
  windowMs: UNA_HORA_MS,
  limit: configuracion.FIREBASE_CANJE_LIMITE_POR_IP,
  store: almacenCanjeFirebasePorIp,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  identifier: 'canje-firebase-ip',
  handler: (_req, _res, next) => {
    next(demasiadasSolicitudes());
  },
});

// RN-ADM-D, D-15: invitaciones de personal por barberia por hora, no por IP ni por usuario. Va
// despues de contextoBarberia, exigirRol y validar: solo cuentan las invitaciones validas de un
// propietario de esa barberia, con o sin cuenta (la respuesta es la misma).
export const limitarInvitacionesPorBarberia = rateLimit({
  windowMs: UNA_HORA_MS,
  limit: configuracion.INVITACIONES_LIMITE_POR_HORA,
  store: almacenInvitacionesPorBarberia,
  standardHeaders: false,
  legacyHeaders: false,
  identifier: 'invitaciones-barberia',
  keyGenerator: (req) => req.contextoBarberia?.barberiaId ?? 'sin-barberia',
  handler: (_req, _res, next) => {
    next(demasiadasSolicitudes());
  },
});

// D-115: la clave del invitado usa req.ip (que respeta `trust proxy`, PROXIES_CONFIABLES) y agrupa
// IPv6 por subred con ipKeyGenerator para que cambiar de direccion no evada el limite. La llamada
// va escrita dentro de cada keyGenerator: express-rate-limit lee el texto de la funcion y, si ve
// `req.ip` sin `ipKeyGenerator`, avisa con ERR_ERL_KEY_GEN_IPV6 aunque la clave sea correcta.
// D-115: lectura publica sin sesion (GET de barberias, servicios, barberos, portafolio y resenas):
// 120 por minuto por IP sumando todas esas rutas. Solo cuenta a los invitados; con sesion se salta y
// siguen los limites de siempre. Va despues de autenticarOpcional.
export const LIMITE_LECTURA_PUBLICA_POR_MINUTO = 120;
export const limitarLecturaPublicaPorIp = rateLimit({
  windowMs: UN_MINUTO_MS,
  limit: LIMITE_LECTURA_PUBLICA_POR_MINUTO,
  store: almacenLecturaPublicaPorIp,
  standardHeaders: false,
  legacyHeaders: false,
  identifier: 'lectura-publica-ip',
  skip: (req) => req.usuario !== undefined,
  keyGenerator: (req) => `ip:${ipKeyGenerator(req.ip ?? 'desconocida')}`,
  handler: (_req, _res, next) => {
    next(demasiadasSolicitudes());
  },
});

// T8.18, D-58, D-115: libreHoy=true calcula disponibilidad de hasta 100 barberias; se limita por
// usuario (30 por minuto) y, sin sesion, por IP. Solo cuenta las peticiones con libreHoy=true y va
// despues de autenticarOpcional. Sin cache de resultados (RN-BUS-A: con lat/lng no se guarda nada).
export const LIMITE_LIBRE_HOY_POR_MINUTO = 30;
export const limitarLibreHoyPorUsuario = rateLimit({
  windowMs: 60 * 1000,
  limit: LIMITE_LIBRE_HOY_POR_MINUTO,
  store: almacenLibreHoyPorUsuario,
  standardHeaders: false,
  legacyHeaders: false,
  identifier: 'libre-hoy-usuario',
  // D-144: libreManana cuesta lo mismo y comparte el contador.
  skip: (req) => req.query.libreHoy !== 'true' && req.query.libreManana !== 'true',
  keyGenerator: (req) => req.usuario?.id ?? `ip:${ipKeyGenerator(req.ip ?? 'desconocida')}`,
  handler: (_req, _res, next) => {
    next(demasiadasSolicitudes());
  },
});

// D-66, SEG-04: GET /barberias/:id/clientes?telefono confirma si un telefono tiene citas aqui; se
// limita por usuario (30 por minuto) para que nadie recorra numeros. Va despues de autenticar y de
// contextoBarberia, y antes de validar: cuentan tambien las consultas con telefono invalido.
export const LIMITE_CLIENTES_POR_MINUTO = 30;
export const limitarClientesPorUsuario = rateLimit({
  windowMs: 60 * 1000,
  limit: LIMITE_CLIENTES_POR_MINUTO,
  store: almacenClientesPorUsuario,
  standardHeaders: false,
  legacyHeaders: false,
  identifier: 'clientes-usuario',
  keyGenerator: (req) => req.usuario?.id ?? 'anonimo',
  handler: (_req, _res, next) => {
    next(demasiadasSolicitudes());
  },
});

// T10.323, D-146: la consulta del anticipo calcula el riesgo del cliente; 30 por minuto y usuario.
export const LIMITE_ANTICIPO_PREVISTO_POR_MINUTO = 30;
export const limitarAnticipoPrevistoPorUsuario = rateLimit({
  windowMs: 60 * 1000,
  limit: LIMITE_ANTICIPO_PREVISTO_POR_MINUTO,
  store: almacenAnticipoPrevistoPorUsuario,
  standardHeaders: false,
  legacyHeaders: false,
  identifier: 'anticipo-previsto-usuario',
  keyGenerator: (req) => req.usuario?.id ?? 'anonimo',
  handler: (_req, _res, next) => {
    next(demasiadasSolicitudes());
  },
});

// D-149: limite por IP para POST /autenticacion/cerrar-sesiones (publico).
export const limitarCerrarSesionesPorIp = rateLimit({
  windowMs: UNA_HORA_MS,
  limit: configuracion.FIREBASE_CANJE_LIMITE_POR_IP,
  store: almacenCerrarSesionesPorIp,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  identifier: 'cerrar-sesiones-ip',
  keyGenerator: (req) => `ip:${ipKeyGenerator(req.ip ?? 'desconocida')}`,
  handler: (_req, _res, next) => {
    next(demasiadasSolicitudes());
  },
});

// D-81, D-15: limite por IP para POST /autenticacion/correo-verificacion y /recuperar-clave.
export const limitarCorreoCuentaPorIp = rateLimit({
  windowMs: UNA_HORA_MS,
  limit: configuracion.FIREBASE_CANJE_LIMITE_POR_IP,
  store: almacenCorreoCuentaPorIp,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  identifier: 'correo-cuenta-ip',
  handler: (_req, _res, next) => {
    next(demasiadasSolicitudes());
  },
});

function podarHistorialEnviosCorreo(haceUnaHora: number): void {
  for (const [claveExistente, marcas] of historialEnviosCorreo) {
    const ultima = marcas[marcas.length - 1] ?? 0;
    if (ultima <= haceUnaHora) historialEnviosCorreo.delete(claveExistente);
  }
  while (historialEnviosCorreo.size >= MAX_CLAVES_HISTORIAL_CORREO) {
    const masAntigua = historialEnviosCorreo.keys().next().value;
    if (masAntigua === undefined) break;
    historialEnviosCorreo.delete(masAntigua);
  }
}

// D-81: exige como maximo 1 envio por minuto y 5 por hora para la clave (uid o correo normalizado).
export function exigirCupoEnvioCorreo(clave: string): void {
  const instante = ahora().getTime();
  const haceUnaHora = instante - UNA_HORA_MS;
  const haceUnMinuto = instante - UN_MINUTO_MS;

  if (
    !historialEnviosCorreo.has(clave) &&
    historialEnviosCorreo.size >= MAX_CLAVES_HISTORIAL_CORREO
  ) {
    podarHistorialEnviosCorreo(haceUnaHora);
  }

  const recientes = (historialEnviosCorreo.get(clave) ?? []).filter((marca) => marca > haceUnaHora);

  const enUltimoMinuto = recientes.filter((marca) => marca > haceUnMinuto).length;
  if (enUltimoMinuto >= LIMITE_CORREO_POR_MINUTO || recientes.length >= LIMITE_CORREO_POR_HORA) {
    historialEnviosCorreo.delete(clave);
    if (recientes.length > 0) historialEnviosCorreo.set(clave, recientes);
    throw demasiadasSolicitudes();
  }

  recientes.push(instante);
  historialEnviosCorreo.delete(clave);
  historialEnviosCorreo.set(clave, recientes);
}

// D-129: cancelar un analisis no descuenta, asi que tambien se limitan los intentos que llegan a
// llamar al proveedor, por usuario y compartidos entre los dos flujos. En memoria: vale para una
// sola instancia, como los demas limites.
export const LIMITE_INTENTOS_ASESOR_POR_HORA = 10;
export const LIMITE_INTENTOS_ASESOR_POR_DIA = 20;
const MAX_CLAVES_INTENTOS = 10_000;
const historialIntentosAsesor = new Map<string, number[]>();

function podarIntentosAsesor(desde: number): void {
  for (const [usuarioId, marcas] of historialIntentosAsesor) {
    if ((marcas[marcas.length - 1] ?? 0) < desde) historialIntentosAsesor.delete(usuarioId);
  }
  while (historialIntentosAsesor.size >= MAX_CLAVES_INTENTOS) {
    const masAntigua = historialIntentosAsesor.keys().next().value;
    if (masAntigua === undefined) break;
    historialIntentosAsesor.delete(masAntigua);
  }
}

// `dia` es el dia local del tope de analisis. Cuenta el intento o lanza DEMASIADAS_SOLICITUDES con
// detalles.renuevaEn (cuando vuelve a haber cupo). Ningun tope frena antes que
// IA_LIMITE_ANALISIS_DIARIO: si se configura mas alto, manda ese.
export function exigirCupoIntentoAsesor(
  usuarioId: string,
  dia: { inicio: Date; renuevaEn: Date },
): void {
  const instante = ahora().getTime();
  const haceUnaHora = instante - UNA_HORA_MS;
  const inicioDia = dia.inicio.getTime();
  const porHora = Math.max(
    LIMITE_INTENTOS_ASESOR_POR_HORA,
    configuracion.IA_LIMITE_ANALISIS_DIARIO,
  );
  const porDia = Math.max(LIMITE_INTENTOS_ASESOR_POR_DIA, configuracion.IA_LIMITE_ANALISIS_DIARIO);

  if (
    !historialIntentosAsesor.has(usuarioId) &&
    historialIntentosAsesor.size >= MAX_CLAVES_INTENTOS
  ) {
    podarIntentosAsesor(Math.min(haceUnaHora, inicioDia));
  }

  const marcas = (historialIntentosAsesor.get(usuarioId) ?? []).filter(
    (marca) => marca > haceUnaHora || marca >= inicioDia,
  );
  // Se reinserta para que al llenarse el mapa salga quien lleva mas sin pedir.
  historialIntentosAsesor.delete(usuarioId);
  historialIntentosAsesor.set(usuarioId, marcas);
  const ultimaHora = marcas.filter((marca) => marca > haceUnaHora);
  const delDia = marcas.filter((marca) => marca >= inicioDia);

  let renuevaEn = 0;
  const libera = ultimaHora[ultimaHora.length - porHora];
  if (libera !== undefined) renuevaEn = libera + UNA_HORA_MS;
  if (delDia.length >= porDia) renuevaEn = Math.max(renuevaEn, dia.renuevaEn.getTime());
  if (renuevaEn > 0) {
    throw new ErrorNegocio(
      'DEMASIADAS_SOLICITUDES',
      429,
      'Demasiados intentos. Espera un momento.',
      {
        renuevaEn: new Date(renuevaEn).toISOString(),
      },
    );
  }
  marcas.push(instante);
}

// D-139: las rutas de la cuenta consultan Firebase; 30 por minuto y usuario.
export const limitarCuentaPorUsuario = rateLimit({
  windowMs: UN_MINUTO_MS,
  limit: 30,
  store: almacenCuentaPorUsuario,
  standardHeaders: false,
  legacyHeaders: false,
  identifier: 'cuenta-usuario',
  keyGenerator: (req) => req.usuario?.id ?? 'anonimo',
  handler: (_req, _res, next) => {
    next(demasiadasSolicitudes());
  },
});

// Solo para pruebas: cada caso empieza sin intentos acumulados.
export function reiniciarLimites(): void {
  void almacenCuentaPorUsuario.resetAll();
  void almacenCanjeFirebasePorIp.resetAll();
  void almacenCerrarSesionesPorIp.resetAll();
  void almacenCorreoCuentaPorIp.resetAll();
  void almacenInvitacionesPorBarberia.resetAll();
  void almacenLibreHoyPorUsuario.resetAll();
  void almacenClientesPorUsuario.resetAll();
  void almacenAnticipoPrevistoPorUsuario.resetAll();
  void almacenLecturaPublicaPorIp.resetAll();
  historialEnviosCorreo.clear();
  historialIntentosAsesor.clear();
}
