import { rutasPagos } from './modulos/pagos/rutas';
import { Router } from 'express';

import { configuracion } from './compartido/configuracion';
import { generarDocumentacion } from './compartido/documentacion';
import { rutasAlmacen } from './compartido/rutas-almacen';
import { rutasAdministracion, rutasCitasAdministracion } from './modulos/administracion/rutas';
import { rutasAgenda } from './modulos/agenda/rutas';
import {
  rutasAsesorEstilo,
  rutasAsesorEstiloApp,
  rutasConsentimientoIa,
} from './modulos/asesor/rutas';
import {
  rutasAutenticacion,
  rutasInvitaciones,
  rutasUsuarios,
} from './modulos/autenticacion/rutas';
import { rutasBarberias } from './modulos/barberias/rutas';
import { rutasEstadisticas } from './modulos/estadisticas/rutas';
import {
  rutasListaEspera,
  rutasListaEsperaBarberia,
  rutasNotificaciones,
  rutasNotificacionesBarberia,
  rutasTokenPush,
} from './modulos/notificaciones/rutas';
import { rutasPortafolio } from './modulos/portafolio/rutas';
import { rutasResenas, rutasResenasBarberia, rutasResenasCita } from './modulos/resenas/rutas';
import { rutasCitas, rutasDisponibilidad } from './modulos/reservas/rutas';

import { rutasSuscripcion } from './modulos/suscripcion/rutas';

export const rutas = Router();

rutas.get('/salud', (_req, res) => {
  res.status(200).json({ datos: { estado: 'ok' } });
});

// §10.7: solo fuera de produccion. Se revisa en cada peticion; en produccion sigue al 404 NO_ENCONTRADO.
let documentacion: ReturnType<typeof generarDocumentacion> | undefined;
rutas.get('/documentacion', (_req, res, next) => {
  if (configuracion.NODE_ENV === 'production') {
    next();
    return;
  }
  documentacion ??= generarDocumentacion();
  res.status(200).json(documentacion);
});

// Cada modulo se registra aqui.
rutas.use(rutasPagos);
rutas.use(rutasSuscripcion);
rutas.use('/autenticacion', rutasAutenticacion);
rutas.use('/usuarios', rutasUsuarios);
rutas.use('/usuarios', rutasTokenPush);
rutas.use('/usuarios', rutasConsentimientoIa);
rutas.use('/invitaciones', rutasInvitaciones);
rutas.use('/barberias', rutasBarberias);
rutas.use('/barberias', rutasDisponibilidad);
rutas.use('/barberias', rutasAsesorEstilo);
rutas.use('/asesor-estilo', rutasAsesorEstiloApp);
rutas.use('/barberias', rutasAgenda);
rutas.use('/barberias', rutasAdministracion);
rutas.use('/barberias', rutasPortafolio);
rutas.use('/barberias', rutasListaEsperaBarberia);
rutas.use('/barberias', rutasNotificacionesBarberia);
rutas.use('/barberias', rutasResenasBarberia);
rutas.use('/barberias', rutasEstadisticas);
rutas.use('/lista-espera', rutasListaEspera);
rutas.use('/notificaciones', rutasNotificaciones);
rutas.use('/citas', rutasCitas);
rutas.use('/citas', rutasCitasAdministracion);
rutas.use('/citas', rutasResenasCita);
rutas.use('/resenas', rutasResenas);
// §8.7: archivos del AlmacenLocal, solo con ALMACEN_TIPO=local (si no, 404).
rutas.use('/almacen', rutasAlmacen);
