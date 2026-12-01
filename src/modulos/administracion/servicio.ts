// Logica de administracion (T2.2: ADM-01, PO-06, PO-07, D-18, D-41). La barberia y el rol llegan ya
// verificados por contextoBarberia (membresia ACTIVO en una barberia activa) y exigirRol.
// No recalcula `publicada`: editar datos, portada o foto no cambia la regla (D-07, RN-ADM-B).
import { randomUUID } from 'node:crypto';

import sharp from 'sharp';

import { almacenArchivos } from '../../compartido/almacen-archivos';
import { baseDatos } from '../../compartido/base-datos';
import { esquemaUuid, type RolMembresia } from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { registro } from '../../compartido/registro';
import { urlPublicaArchivo } from '../../compartido/urls-archivos';
import { Prisma } from '../../generado/prisma/client';
import type {
  BarberiaEditada,
  EntradaEdicionBarberia,
  FotoBarbero,
  PortadaBarberia,
} from './esquemas';

export interface ContextoAdministracion {
  usuarioId: string;
  barberiaId: string;
  rol: RolMembresia;
}

const noEncontrado = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso');

const OPCIONES_TRANSACCION = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 10_000,
  timeout: 10_000,
};

// ---------------------------------------------------------------------------------------------
// PATCH /barberias/:id (ADM-01)

const SELECCION_BARBERIA = {
  id: true,
  nombre: true,
  descripcion: true,
  direccion: true,
  telefono: true,
  publicada: true,
  activo: true,
  archivoPortada: true,
} satisfies Prisma.BarberiaSelect;

type CampoEditable = 'nombre' | 'descripcion' | 'direccion' | 'telefono';
const CAMPOS_EDITABLES: CampoEditable[] = ['nombre', 'descripcion', 'direccion', 'telefono'];

// Cambia solo los campos enviados y audita antes/despues de esos campos, en una transaccion.
export async function editarBarberia(
  contexto: ContextoAdministracion,
  entrada: EntradaEdicionBarberia,
): Promise<BarberiaEditada> {
  const cambios: Prisma.BarberiaUpdateInput = {
    ...(entrada.nombre !== undefined && { nombre: entrada.nombre }),
    ...(entrada.descripcion !== undefined && { descripcion: entrada.descripcion }),
    ...(entrada.direccion !== undefined && { direccion: entrada.direccion }),
    ...(entrada.telefono !== undefined && { telefono: entrada.telefono }),
  };

  return baseDatos.$transaction(async (tx) => {
    const antes = await tx.barberia.findFirst({
      where: { id: contexto.barberiaId, activo: true },
      select: SELECCION_BARBERIA,
    });
    if (!antes) throw noEncontrado();
    const membresia = await tx.membresia.findFirst({
      where: { usuarioId: contexto.usuarioId, barberiaId: contexto.barberiaId, estado: 'ACTIVO' },
      select: { id: true, rol: true, estado: true },
    });
    if (!membresia) throw noEncontrado();

    const fila = await tx.barberia.update({
      where: { id: antes.id },
      data: cambios,
      select: SELECCION_BARBERIA,
    });
    const campos = CAMPOS_EDITABLES.filter((campo) => campo in cambios);
    await tx.registroAuditoria.create({
      data: {
        barberiaId: contexto.barberiaId,
        actorId: contexto.usuarioId,
        accion: 'BARBERIA_EDITADA',
        tipoEntidad: 'Barberia',
        entidadId: fila.id,
        antes: Object.fromEntries(campos.map((campo) => [campo, antes[campo]])),
        despues: Object.fromEntries(campos.map((campo) => [campo, fila[campo]])),
      },
    });

    const { archivoPortada, ...datos } = fila;
    return { ...datos, membresia, urlPortada: urlPublicaArchivo(archivoPortada) };
  }, OPCIONES_TRANSACCION);
}

// ---------------------------------------------------------------------------------------------
// Imagenes publicas (§8.7, skill almacen-archivos): portada y foto del barbero.

// §8.7: 1024 px en el lado mayor (sin agrandar), JPEG calidad 80 y sin metadatos (sharp no copia
// EXIF ni XMP salvo que se pida; rotate() aplica antes la orientacion). SEG-14: limitInputPixels
// corta las bombas de descompresion; una imagen mayor sale como invalida.
const PIXELES_MAXIMOS = 40_000_000;

async function procesarImagen(imagen: Buffer): Promise<Buffer> {
  try {
    return await sharp(imagen, { failOn: 'none', limitInputPixels: PIXELES_MAXIMOS })
      .rotate()
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
  } catch {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa la foto enviada', [
      { campo: 'imagen', mensaje: 'No pudimos leer la foto' },
    ]);
  }
}

function codigoDeError(error: unknown): string {
  if (!(error instanceof Error)) return 'desconocido';
  const codigo: unknown = (error as Error & { code?: unknown }).code;
  return typeof codigo === 'string' ? codigo : error.name;
}

// Tras el commit: borra los archivos sin bloquear la respuesta. Si falla, solo una advertencia con el
// id de la entidad y el codigo del error (ni la clave ni el mensaje, que puede traer rutas de disco).
function eliminarArchivos(claves: (string | null)[], entidadId: string): void {
  for (const clave of claves) {
    if (clave === null) continue;
    Promise.resolve()
      .then(() => almacenArchivos().eliminar(clave))
      .catch((error: unknown) => {
        registro.warn(
          { entidadId, error: codigoDeError(error) },
          'No se pudo eliminar una imagen reemplazada o quitada',
        );
      });
  }
}

interface Reemplazo {
  // Clave nueva (o null para quitar) y su auditoria.
  clave: string | null;
  accion: string;
}

// Lee la clave actual con la fila bloqueada, la cambia y audita; devuelve la anterior.
type Cambiar = (tx: Prisma.TransactionClient, reemplazo: Reemplazo) => Promise<string | null>;

// Sube primero el archivo procesado; si la transaccion falla, borra el nuevo y la imagen anterior
// queda. La anterior se borra tras el commit.
async function reemplazarImagen(
  imagen: Buffer,
  clave: string,
  accion: string,
  entidadId: string,
  cambiar: Cambiar,
): Promise<string> {
  const procesada = await procesarImagen(imagen);
  await almacenArchivos().guardar(clave, procesada, 'image/jpeg');
  let anterior: string | null;
  try {
    anterior = await baseDatos.$transaction(
      (tx) => cambiar(tx, { clave, accion }),
      OPCIONES_TRANSACCION,
    );
  } catch (error) {
    eliminarArchivos([clave], entidadId);
    throw error;
  }
  if (anterior !== clave) eliminarArchivos([anterior], entidadId);
  return almacenArchivos().urlPublica(clave);
}

// Quitar: 204 tambien sin imagen (y entonces no audita). El archivo se borra tras el commit.
async function quitarImagen(accion: string, entidadId: string, cambiar: Cambiar): Promise<void> {
  const anterior = await baseDatos.$transaction(
    (tx) => cambiar(tx, { clave: null, accion }),
    OPCIONES_TRANSACCION,
  );
  eliminarArchivos([anterior], entidadId);
}

// ---------------------------------------------------------------------------------------------
// PUT y DELETE /barberias/:id/portada (ADM-01, rol P)

function cambiarPortada(contexto: ContextoAdministracion): Cambiar {
  return async (tx, { clave, accion }) => {
    await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${contexto.barberiaId}::uuid FOR UPDATE`;
    const actual = await tx.barberia.findFirst({
      where: { id: contexto.barberiaId, activo: true },
      select: { archivoPortada: true },
    });
    if (!actual) throw noEncontrado();
    const anterior = actual.archivoPortada;
    if (anterior === clave) return anterior;
    await tx.barberia.update({
      where: { id: contexto.barberiaId },
      data: { archivoPortada: clave },
    });
    await tx.registroAuditoria.create({
      data: {
        barberiaId: contexto.barberiaId,
        actorId: contexto.usuarioId,
        accion,
        tipoEntidad: 'Barberia',
        entidadId: contexto.barberiaId,
        antes: { archivoPortada: anterior },
        despues: { archivoPortada: clave },
      },
    });
    return anterior;
  };
}

export async function ponerPortada(
  contexto: ContextoAdministracion,
  imagen: Buffer,
): Promise<PortadaBarberia> {
  const clave = `barberias/${contexto.barberiaId}/portada-${randomUUID()}.jpg`;
  const urlPortada = await reemplazarImagen(
    imagen,
    clave,
    'PORTADA_CAMBIADA',
    contexto.barberiaId,
    cambiarPortada(contexto),
  );
  return { urlPortada };
}

export async function quitarPortada(contexto: ContextoAdministracion): Promise<void> {
  await quitarImagen('PORTADA_ELIMINADA', contexto.barberiaId, cambiarPortada(contexto));
}

// ---------------------------------------------------------------------------------------------
// PUT y DELETE /barberias/:id/barberos/:barberoId/foto (ADM-01, B propia o P, D-41)

// P: cualquier PerfilBarbero de su barberia. B: solo el suyo; el de un companero, de otra barberia,
// inexistente o un id que no es UUID: NO_ENCONTRADO (D-41, PO-06).
export async function perfilConFotoEditable(
  contexto: ContextoAdministracion,
  barberoId: string,
): Promise<string> {
  const id = esquemaUuid.safeParse(barberoId);
  if (!id.success) throw noEncontrado();
  const perfil = await baseDatos.perfilBarbero.findFirst({
    where: {
      id: id.data.toLowerCase(),
      barberiaId: contexto.barberiaId,
      ...(contexto.rol === 'PROPIETARIO' ? {} : { membresia: { usuarioId: contexto.usuarioId } }),
    },
    select: { id: true },
  });
  if (!perfil) throw noEncontrado();
  return perfil.id;
}

function cambiarFoto(contexto: ContextoAdministracion, perfilId: string): Cambiar {
  return async (tx, { clave, accion }) => {
    await tx.$queryRaw`SELECT id FROM perfiles_barbero WHERE id = ${perfilId}::uuid FOR UPDATE`;
    const actual = await tx.perfilBarbero.findFirst({
      where: { id: perfilId, barberiaId: contexto.barberiaId },
      select: { archivoFoto: true },
    });
    if (!actual) throw noEncontrado();
    const anterior = actual.archivoFoto;
    if (anterior === clave) return anterior;
    await tx.perfilBarbero.update({ where: { id: perfilId }, data: { archivoFoto: clave } });
    await tx.registroAuditoria.create({
      data: {
        barberiaId: contexto.barberiaId,
        actorId: contexto.usuarioId,
        accion,
        tipoEntidad: 'PerfilBarbero',
        entidadId: perfilId,
        antes: { archivoFoto: anterior },
        despues: { archivoFoto: clave },
      },
    });
    return anterior;
  };
}

export async function ponerFotoBarbero(
  contexto: ContextoAdministracion,
  perfilId: string,
  imagen: Buffer,
): Promise<FotoBarbero> {
  const clave = `barberos/${perfilId}/foto-${randomUUID()}.jpg`;
  const urlFoto = await reemplazarImagen(
    imagen,
    clave,
    'FOTO_BARBERO_CAMBIADA',
    perfilId,
    cambiarFoto(contexto, perfilId),
  );
  return { urlFoto };
}

export async function quitarFotoBarbero(
  contexto: ContextoAdministracion,
  perfilId: string,
): Promise<void> {
  await quitarImagen('FOTO_BARBERO_ELIMINADA', perfilId, cambiarFoto(contexto, perfilId));
}
