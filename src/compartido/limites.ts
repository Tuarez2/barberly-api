// Limites de tasa (SEG-09, D-15, D-40, RN-ADM-D). Los del registro, el inicio de sesion y la
// clave propia (D-03, D-14, D-16, AUT-06, AUT-07) se retiraron con D-40; queda el del canje.
// Almacen en memoria: la API corre en una instancia. La IP del cliente sale de PROXIES_CONFIABLES (D-15).
import { MemoryStore, rateLimit } from 'express-rate-limit';

import { configuracion } from './configuracion';
import { ErrorNegocio } from './errores';

const UNA_HORA_MS = 60 * 60 * 1000;

const almacenCanjeFirebasePorIp = new MemoryStore();
const almacenInvitacionesPorBarberia = new MemoryStore();
const almacenLibreHoyPorUsuario = new MemoryStore();
const almacenClientesPorUsuario = new MemoryStore();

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

// T8.18, D-58: libreHoy=true calcula disponibilidad de hasta 100 barberias; se limita por usuario
// (30 por minuto). Solo cuenta las peticiones con libreHoy=true y va despues de autenticar. Sin cache
// de resultados (RN-BUS-A: con lat/lng no se guarda nada).
export const LIMITE_LIBRE_HOY_POR_MINUTO = 30;
export const limitarLibreHoyPorUsuario = rateLimit({
  windowMs: 60 * 1000,
  limit: LIMITE_LIBRE_HOY_POR_MINUTO,
  store: almacenLibreHoyPorUsuario,
  standardHeaders: false,
  legacyHeaders: false,
  identifier: 'libre-hoy-usuario',
  skip: (req) => req.query.libreHoy !== 'true',
  keyGenerator: (req) => req.usuario?.id ?? 'anonimo',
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

// Solo para pruebas: cada caso empieza sin intentos acumulados.
export function reiniciarLimites(): void {
  void almacenCanjeFirebasePorIp.resetAll();
  void almacenInvitacionesPorBarberia.resetAll();
  void almacenLibreHoyPorUsuario.resetAll();
  void almacenClientesPorUsuario.resetAll();
}
