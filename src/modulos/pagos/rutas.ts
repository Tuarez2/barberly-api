import { Router, urlencoded } from 'express';

import { autenticar, contextoBarberia, exigirRol, validar } from '../../compartido/middleware';
import * as controlador from './controlador';
import {
  esquemaAceptarAnticipo,
  esquemaEntradaCuentaPagos,
  esquemaPagina,
  esquemaRetorno,
} from './esquemas';

export const rutasPagos = Router();
const propietario = [autenticar, contextoBarberia, exigirRol('PROPIETARIO')];
rutasPagos.get('/barberias/:id/cuenta-pagos', ...propietario, controlador.cuenta);
rutasPagos.put(
  '/barberias/:id/cuenta-pagos',
  ...propietario,
  validar(esquemaEntradaCuentaPagos),
  controlador.conectar,
);
rutasPagos.post(
  '/citas/:id/anticipo',
  autenticar,
  validar(esquemaAceptarAnticipo),
  controlador.anticipo,
);
rutasPagos.post('/pagos/webhook', controlador.webhook);
rutasPagos.get('/pagos/retorno', validar(esquemaRetorno, 'query'), controlador.retorno);
rutasPagos.get('/pagos/prueba', validar(esquemaPagina, 'query'), controlador.prueba);
rutasPagos.post(
  '/pagos/prueba',
  urlencoded({ extended: false, limit: '1kb' }),
  validar(esquemaPagina, 'query'),
  controlador.decidir,
);

rutasPagos.get('/pagos/abrir', validar(esquemaPagina, 'query'), controlador.abrir);
