import { Router } from 'express';
import { z } from 'zod';

import { esquemaPagoSuscripcion } from '../../compartido/contrato';
import { autenticar, contextoBarberia, exigirRol, validar } from '../../compartido/middleware';
import * as controlador from './controlador';

export const esquemaEnlaceSuscripcion = z.strictObject({
  referencia: z.uuid(),
  firma: z.string().regex(/^[a-f0-9]{64}$/),
});
export const rutasSuscripcion = Router();
const propietario = [autenticar, contextoBarberia, exigirRol('PROPIETARIO')];

rutasSuscripcion.get('/barberias/:id/suscripcion', ...propietario, controlador.consultar);
rutasSuscripcion.post(
  '/barberias/:id/suscripcion/pago',
  ...propietario,
  validar(esquemaPagoSuscripcion),
  controlador.prepararPago,
);
rutasSuscripcion.get(
  '/suscripcion/prueba',
  validar(esquemaEnlaceSuscripcion, 'query'),
  controlador.paginaPrueba,
);
rutasSuscripcion.post(
  '/suscripcion/prueba',
  validar(esquemaEnlaceSuscripcion, 'query'),
  controlador.confirmarPrueba,
);
