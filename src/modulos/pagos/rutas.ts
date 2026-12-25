import { Router, urlencoded } from 'express';

import {
  esquemaConsultaDevoluciones,
  esquemaMarcarDevolucion,
  esquemaResponderDevolucion,
} from '../../compartido/contrato';
import { limitarAnticipoPrevistoPorUsuario } from '../../compartido/limites';
import { autenticar, contextoBarberia, exigirRol, validar } from '../../compartido/middleware';
import * as controlador from './controlador';
import {
  esquemaAceptarAnticipo,
  esquemaConsultaAnticipoPrevisto,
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
rutasPagos.get(
  '/barberias/:id/anticipo-previsto',
  autenticar,
  limitarAnticipoPrevistoPorUsuario,
  validar(esquemaConsultaAnticipoPrevisto, 'query'),
  controlador.anticipoPrevisto,
);
rutasPagos.post(
  '/citas/:id/anticipo',
  autenticar,
  validar(esquemaAceptarAnticipo),
  controlador.anticipo,
);
rutasPagos.get(
  '/barberias/:id/devoluciones',
  ...propietario,
  validar(esquemaConsultaDevoluciones, 'query'),
  controlador.devoluciones,
);
rutasPagos.patch(
  '/barberias/:id/devoluciones/:pagoId',
  ...propietario,
  validar(esquemaMarcarDevolucion),
  controlador.marcarDevolucion,
);
rutasPagos.get('/citas/:id/devolucion', autenticar, controlador.devolucion);
rutasPagos.patch(
  '/citas/:id/devolucion',
  autenticar,
  validar(esquemaResponderDevolucion),
  controlador.responderDevolucion,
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
