import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';

import { configuracion } from './compartido/configuracion';
import { ErrorNegocio } from './compartido/errores';
import { manejarErrores } from './compartido/middleware';
import { registro } from './compartido/registro';
import { rutas } from './rutas';

export const app = express();

// D-15: la IP del cliente (limites de tasa) sale de X-Forwarded-For saltando solo los proxies propios.
// Nunca true: permitiria inventar la IP. Se lee en cada peticion para que las pruebas puedan cambiarla.
app.set(
  'trust proxy',
  (_direccion: string, salto: number) => salto < configuracion.PROXIES_CONFIABLES,
);
app.use(helmet());
// D-149: credenciales solo para los origenes exactos de ORIGENES_CORS, nunca comodin.
app.use(
  cors({
    origin: (origen, responder) => {
      if (!origen || origen === '*') {
        responder(null, false);
        return;
      }
      responder(null, configuracion.ORIGENES_CORS.includes(origen));
    },
    credentials: true,
  }),
);
app.use(
  rateLimit({
    windowMs: 60_000,
    // Valor provisional: DERCAS solo fija limites de inicio de sesion y registro (SEG-09).
    limit: 300,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new ErrorNegocio('DEMASIADAS_SOLICITUDES', 429, 'Demasiados intentos'));
    },
  }),
);
app.use((req, res, next) => {
  const inicio = performance.now();
  res.on('finish', () => {
    // req.path y no la URL completa: la consulta puede llevar datos sensibles.
    registro.info({
      metodo: req.method,
      ruta: req.path,
      estado: res.statusCode,
      duracionMs: Math.round(performance.now() - inicio),
    });
  });
  res.on('close', () => {
    if (res.writableEnded) return;
    registro.warn({
      metodo: req.method,
      ruta: req.path,
      cerradaSinRespuesta: true,
      duracionMs: Math.round(performance.now() - inicio),
    });
  });
  next();
});
app.post(
  '/api/v1/pagos/webhook',
  express.raw({ type: 'application/json', limit: '32kb', inflate: false }),
);
app.use(express.json());

app.use('/api/v1', rutas);

app.use((_req, _res, next) => {
  next(new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso'));
});
app.use(manejarErrores);
