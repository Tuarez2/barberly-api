// Limites de tasa de autenticacion (SEG-09, D-15, D-40). Los del registro, el inicio de sesion y la
// clave propia (D-03, D-14, D-16, AUT-06, AUT-07) se retiraron con D-40; queda el del canje.
// Almacen en memoria: la API corre en una instancia. La IP del cliente sale de PROXIES_CONFIABLES (D-15).
import { MemoryStore, rateLimit } from 'express-rate-limit';

import { configuracion } from './configuracion';
import { ErrorNegocio } from './errores';

const UNA_HORA_MS = 60 * 60 * 1000;

const almacenCanjeFirebasePorIp = new MemoryStore();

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

// Solo para pruebas: cada caso empieza sin intentos acumulados.
export function reiniciarLimites(): void {
  void almacenCanjeFirebasePorIp.resetAll();
}
