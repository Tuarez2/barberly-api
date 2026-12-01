// URL publica de una imagen (portada de barberia, foto del barbero; §8.7, skill almacen-archivos):
// la genera el AlmacenArchivos al leer. Nunca se expone la clave sola.
import { almacenArchivos } from './almacen-archivos';

export function urlPublicaArchivo(clave: string | null): string | null {
  return clave === null ? null : almacenArchivos().urlPublica(clave);
}
