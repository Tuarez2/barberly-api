// GET /api/v1/almacen/* (§8.7, skill almacen-archivos): sirve los archivos del AlmacenLocal solo con
// ALMACEN_TIPO=local (se revisa en cada peticion; con otro tipo sigue al 404 NO_ENCONTRADO). Las
// claves privadas (citas/ y usuarios/) exigen la firma y el vencimiento de urlTemporal; sin ellos,
// vencidos o alterados: el mismo 404 (con el CORP same-origin de helmet), sin revelar si el archivo
// existe. Solo en el 200 (publicas o privadas con firma vigente) se agrega CORP cross-origin para
// que el panel web en otro origen pueda mostrar portadas, fotos de barberos y fotos de referencia.
import { Router } from 'express';

import { AlmacenLocal, almacenArchivos, esClavePrivada, firmaVigente } from './almacen-archivos';
import { configuracion } from './configuracion';
import { ErrorNegocio } from './errores';

const TIPOS: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };

export const rutasAlmacen = Router();

rutasAlmacen.get('/*ruta', async (req, res, next) => {
  const almacen = configuracion.ALMACEN_TIPO === 'local' ? almacenArchivos() : null;
  if (!(almacen instanceof AlmacenLocal)) {
    next();
    return;
  }
  const noEncontrado = new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese archivo');
  const segmentos: unknown = req.params.ruta;
  const clave = Array.isArray(segmentos) ? segmentos.join('/') : '';
  const extension = clave.split('.').at(-1)?.toLowerCase() ?? '';
  const tipo = TIPOS[extension];
  if (!tipo) throw noEncontrado;
  const privada = esClavePrivada(clave);
  if (privada && !firmaVigente(clave, req.query.vence, req.query.firma)) throw noEncontrado;

  const contenido = await almacen.leer(clave);
  if (contenido === null) throw noEncontrado;
  res
    .status(200)
    .set('Cache-Control', privada ? 'private, no-store' : 'public, max-age=300')
    .set('Cross-Origin-Resource-Policy', 'cross-origin')
    .type(tipo)
    .send(contenido);
});
