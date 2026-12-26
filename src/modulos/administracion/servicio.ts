import { errorPlanPro, verificarCupoBarbero } from '../../compartido/plan';
// Logica de administracion (T2.2: ADM-01, PO-06, PO-07, D-18, D-41; T2.3: ADM-02, ADM-14, RN-21,
// RN-22, D-49; T2.4: ADM-05, ADM-06, RN-05, RN-10, RN-24, D-31, D-44; T2.5: ADM-04, ADM-12, RN-25,
// RN-ADM-D, D-06, D-08, D-45; T2.6: ADM-03, RN-23; T2.7: ADM-13, D-07, RN-ADM-B). La barberia y el
// rol llegan ya verificados por contextoBarberia (membresia ACTIVO en una barberia activa) y exigirRol.
// `publicada` se recalcula dentro de la transaccion solo en las mutaciones de D-07 (crear o editar
// `activo` de servicio, horario general, `estado` o `serviciosIds` del personal); editar datos,
// portada, foto, horario del barbero o invitar no la recalculan.
import { randomUUID } from 'node:crypto';

import { DateTime } from 'luxon';
import sharp from 'sharp';

import { almacenArchivos } from '../../compartido/almacen-archivos';
import { baseDatos } from '../../compartido/base-datos';
import {
  calcularMarcaCliente,
  claveSinCuenta,
  claveUsuario,
  clavesIgualesSeguro,
  enriquecerCitasConMarcas,
} from '../../compartido/clientes-barberia';
import {
  type AvisoResumen,
  type ConfiguracionBarberia,
  type Cita,
  type ConsultaCitasBarberia,
  type ConsultaResumen,
  type CitaListada,
  esCodigoEstiloCorte,
  esquemaClaveCliente,
  esquemaUuid,
  ESTILOS_CORTE,
  type EstiloCorte,
  type FichaCliente,
  type PasoConfiguracion,
  type ResumenDia,
  type RolMembresia,
  type SugerenciaDescripcion,
} from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { esCruceDeCitas, esDuplicado, esReintentable } from '../../compartido/errores-base-datos';
import {
  fallaIaAsistida,
  llamarProveedorIaAsistida,
  puedeUsarSugerenciasIa,
  registrarUsoIaAsistida,
  verificarLimiteMensualBarberia,
} from '../../compartido/ia-asistida';
import { ingresosPorDia } from '../../compartido/ingresos';
import { instanteLocal, minutosLaborables } from '../../compartido/ocupacion';
import { proveedorIaAsistida } from '../../compartido/proveedores-ia/ia-asistida';
import {
  esquemaSalidaSugerenciaTexto,
  limpiarTextoPlanoIa,
  MAXIMO_DESCRIPCION_BARBERIA,
  MAXIMO_DESCRIPCION_SERVICIO,
} from '../../compartido/proveedores-ia/salida-asistida';
import {
  evaluarPublicacion,
  filtroBarberoActivo,
  recalcularPublicada,
} from '../../compartido/publicacion';
import { registro } from '../../compartido/registro';
import { redesDisponibles } from '../../compartido/redes-sociales';
import { ahora } from '../../compartido/reloj';
import {
  barberoHabitualDe,
  calcularIntervaloDias,
  diasSinVenir,
  MAX_CITAS_INTERVALO,
  umbralInactivoDias,
} from '../../compartido/retencion';
import { urlPublicaArchivo } from '../../compartido/urls-archivos';
import { Prisma } from '../../generado/prisma/client';
import {
  aCitaAgenda,
  barberoConsultado,
  SELECCION_CITA_AGENDA,
  zonaValida,
} from '../agenda/servicio';
import {
  enviarAvisoAUsuario,
  avisarCita,
  fechaLocal,
  rastrearAvisoSegundoPlano,
  retirarAvisosDeCita,
} from '../notificaciones/servicio';
import {
  aCita,
  cargarRango,
  diaLocal,
  elegirBarbero,
  ERRORES_BARBERO,
  eliminarFotosReferencia,
  MAXIMO_REINTENTOS,
  preparar,
  SELECCION_CITA,
  validarCliente,
  type Vencidas,
  cancelarVencidas,
} from '../reservas/servicio';
import type {
  BarberiaEditada,
  CitaAfectada,
  ClienteInactivo,
  ConsultaClientes,
  ConsultaClientesInactivos,
  EntradaRegistrarCita,
  EntradaReasignarCita,
  ConsultaHorarios,
  ConsultaPersonal,
  ElementoPersonal,
  EntradaEdicionBarberia,
  EntradaVisibilidadBarberia,
  VisibilidadBarberia,
  EntradaEdicionPersonal,
  EntradaInvitacionPersonal,
  EntradaEdicionReglas,
  EntradaEdicionServicio,
  EntradaHorarios,
  EntradaServicio,
  FotoBarbero,
  HorarioAtencion,
  HorariosActualizados,
  InvitacionEnviada,
  PortadaBarberia,
  ReglasBarberia,
  RespuestaPersonal,
  RespuestaServiciosGestion,
  ServicioGestion,
} from './esquemas';
import { anticipoDisponible, reglasCompletas, reglasGuardadas, SELECCION_REGLAS } from './reglas';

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
  redesSociales: true,
  publicada: true,
  activo: true,
  archivoPortada: true,
  latitud: true,
  longitud: true,
} satisfies Prisma.BarberiaSelect;

type CampoEditable =
  'nombre' | 'descripcion' | 'direccion' | 'telefono' | 'latitud' | 'longitud' | 'redesSociales';
const CAMPOS_EDITABLES: CampoEditable[] = [
  'nombre',
  'descripcion',
  'direccion',
  'telefono',
  'latitud',
  'longitud',
  'redesSociales',
];
// D-58: el pin es del negocio (no coordenadas del cliente): se audita como Decimal convertido a numero.
const valorAuditado = (valor: Prisma.JsonValue | Prisma.Decimal) =>
  valor instanceof Prisma.Decimal ? valor.toNumber() : valor;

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
    ...(entrada.redesSociales !== undefined && {
      redesSociales: redesDisponibles(entrada.redesSociales) ?? {},
    }),
    // D-58: el esquema garantiza que latitud y longitud llegan juntas (numeros o ambas null).
    ...(entrada.latitud !== undefined && { latitud: entrada.latitud }),
    ...(entrada.longitud !== undefined && { longitud: entrada.longitud }),
  };

  return baseDatos.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${contexto.barberiaId}::uuid FOR NO KEY UPDATE`;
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

    if (
      antes.publicada &&
      antes.latitud !== null &&
      antes.longitud !== null &&
      entrada.latitud === null
    ) {
      throw new ErrorNegocio(
        'UBICACION_REQUERIDA',
        409,
        'Puedes mover el pin de una barbería publicada',
      );
    }

    const fila = await tx.barberia.update({
      where: { id: antes.id },
      data: cambios,
      select: SELECCION_BARBERIA,
    });
    const cambioPin =
      valorAuditado(antes.latitud) !== valorAuditado(fila.latitud) ||
      valorAuditado(antes.longitud) !== valorAuditado(fila.longitud);
    const publicada = cambioPin
      ? await recalcularPublicada(tx, contexto.barberiaId)
      : fila.publicada;
    const campos = CAMPOS_EDITABLES.filter((campo) => campo in cambios);
    await tx.registroAuditoria.create({
      data: {
        barberiaId: contexto.barberiaId,
        actorId: contexto.usuarioId,
        accion: 'BARBERIA_EDITADA',
        tipoEntidad: 'Barberia',
        entidadId: fila.id,
        antes: Object.fromEntries(campos.map((campo) => [campo, valorAuditado(antes[campo])])),
        despues: Object.fromEntries(campos.map((campo) => [campo, valorAuditado(fila[campo])])),
      },
    });

    const { archivoPortada, latitud, longitud, redesSociales, ...datos } = fila;
    return {
      ...datos,
      publicada,
      ...(entrada.redesSociales !== undefined
        ? { redesSociales: redesDisponibles(redesSociales) ?? {} }
        : {}),
      latitud: latitud === null ? null : latitud.toNumber(),
      longitud: longitud === null ? null : longitud.toNumber(),
      membresia,
      urlPortada: urlPublicaArchivo(archivoPortada),
    };
  }, OPCIONES_TRANSACCION);
}

// ---------------------------------------------------------------------------------------------
// PATCH /barberias/:id/visibilidad (O4, D-83, RN-PAU-A, RN-PAU-B): solo PROPIETARIO.
// Pausa o reactiva la barberia sin alterar `publicada` (D-07) ni cancelar citas existentes.
export async function actualizarVisibilidad(
  contexto: ContextoAdministracion,
  entrada: EntradaVisibilidadBarberia,
): Promise<VisibilidadBarberia> {
  const instante = ahora();
  const nuevaFechaRegreso = entrada.visibleParaClientes
    ? null
    : entrada.fechaRegresoEn
      ? new Date(entrada.fechaRegresoEn)
      : null;

  if (nuevaFechaRegreso !== null && nuevaFechaRegreso.getTime() <= instante.getTime()) {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
      { campo: 'fechaRegresoEn', mensaje: 'La fecha de regreso debe ser posterior a ahora' },
    ]);
  }

  return baseDatos.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${contexto.barberiaId}::uuid FOR NO KEY UPDATE`;
    const antes = await tx.barberia.findFirst({
      where: { id: contexto.barberiaId, activo: true },
      select: { id: true, publicada: true, visibleParaClientes: true, fechaRegresoEn: true },
    });
    if (!antes) throw noEncontrado();

    const fila = await tx.barberia.update({
      where: { id: antes.id },
      data: {
        visibleParaClientes: entrada.visibleParaClientes,
        fechaRegresoEn: nuevaFechaRegreso,
      },
      select: { id: true, publicada: true, visibleParaClientes: true, fechaRegresoEn: true },
    });

    await tx.registroAuditoria.create({
      data: {
        barberiaId: contexto.barberiaId,
        actorId: contexto.usuarioId,
        accion: 'BARBERIA_VISIBILIDAD_CAMBIADA',
        tipoEntidad: 'Barberia',
        entidadId: fila.id,
        antes: {
          visibleParaClientes: antes.visibleParaClientes,
          fechaRegresoEn: antes.fechaRegresoEn ? antes.fechaRegresoEn.toISOString() : null,
        },
        despues: {
          visibleParaClientes: fila.visibleParaClientes,
          fechaRegresoEn: fila.fechaRegresoEn ? fila.fechaRegresoEn.toISOString() : null,
        },
      },
    });

    return {
      id: fila.id,
      publicada: fila.publicada,
      visibleParaClientes: fila.visibleParaClientes,
      fechaRegresoEn: fila.fechaRegresoEn ? fila.fechaRegresoEn.toISOString() : null,
    };
  }, OPCIONES_TRANSACCION);
}

// ---------------------------------------------------------------------------------------------
// Imagenes publicas (§8.7, skill almacen-archivos): portada y foto del barbero.

// §8.7: 1024 px en el lado mayor (sin agrandar), JPEG calidad 80 y sin metadatos (sharp no copia
// EXIF ni XMP salvo que se pida; rotate() aplica antes la orientacion). SEG-14: limitInputPixels
// corta las bombas de descompresion; una imagen mayor sale como invalida. Un PNG con transparencia
// se aplana sobre blanco antes del JPEG (si no, el fondo transparente sale negro).
const PIXELES_MAXIMOS = 40_000_000;

async function procesarImagen(imagen: Buffer): Promise<Buffer> {
  try {
    return await sharp(imagen, { failOn: 'none', limitInputPixels: PIXELES_MAXIMOS })
      .rotate()
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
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

// ---------------------------------------------------------------------------------------------
// Servicios: POST, PATCH y GET ?incluirInactivos=true (ADM-02, ADM-14, RN-21, RN-22, D-49, rol P)

const SELECCION_SERVICIO = {
  id: true,
  nombre: true,
  descripcion: true,
  etiquetasEstilo: true,
  precio: true,
  duracionMinutos: true,
  activo: true,
  sinAnticipo: true,
} satisfies Prisma.ServicioSelect;

type FilaServicio = Prisma.ServicioGetPayload<{ select: typeof SELECCION_SERVICIO }>;

// Precio como texto con 2 decimales. Las etiquetas se filtran por la lista fija: un codigo que ya no
// este en ESTILOS_CORTE no sale (la entrada solo guarda codigos de la lista).
function servicioGestion(fila: FilaServicio): ServicioGestion {
  return {
    id: fila.id,
    nombre: fila.nombre,
    descripcion: fila.descripcion,
    duracionMinutos: fila.duracionMinutos,
    activo: fila.activo,
    sinAnticipo: fila.sinAnticipo,
    etiquetasEstilo: fila.etiquetasEstilo.filter(esCodigoEstiloCorte),
    precio: fila.precio.toFixed(2),
  };
}

// Lo que se audita del servicio: el precio como texto (cambios de precio, §2.5).
function auditableServicio(fila: FilaServicio): Prisma.InputJsonObject {
  return { ...fila, precio: fila.precio.toFixed(2) };
}

// HU-ADM-01: el nombre es unico en la barberia, tambien frente a los inactivos (indice unico
// barberiaId + nombre). El choque llega como P2002 al guardar.
function nombreRepetido(): ErrorNegocio {
  return new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
    { campo: 'nombre', mensaje: 'Ya tienes un servicio con ese nombre' },
  ]);
}

async function conNombreUnico<T>(operacion: () => Promise<T>): Promise<T> {
  try {
    return await operacion();
  } catch (error) {
    if (esDuplicado(error)) throw nombreRepetido();
    throw error;
  }
}

// ADM-02, D-07: crea el servicio activo, recalcula `publicada` y audita SERVICIO_CREADO en la misma transaccion.
export async function crearServicio(
  contexto: ContextoAdministracion,
  entrada: EntradaServicio,
): Promise<ServicioGestion> {
  return conNombreUnico(() =>
    baseDatos.$transaction(async (tx) => {
      await bloquearBarberia(tx, contexto.barberiaId);
      const fila = await tx.servicio.create({
        data: {
          barberiaId: contexto.barberiaId,
          nombre: entrada.nombre,
          descripcion: entrada.descripcion ?? null,
          etiquetasEstilo: entrada.etiquetasEstilo,
          precio: new Prisma.Decimal(entrada.precio),
          duracionMinutos: entrada.duracionMinutos,
        },
        select: SELECCION_SERVICIO,
      });
      await recalcularPublicada(tx, contexto.barberiaId);
      await tx.registroAuditoria.create({
        data: {
          barberiaId: contexto.barberiaId,
          actorId: contexto.usuarioId,
          accion: 'SERVICIO_CREADO',
          tipoEntidad: 'Servicio',
          entidadId: fila.id,
          despues: auditableServicio(fila),
        },
      });
      return servicioGestion(fila);
    }, OPCIONES_TRANSACCION),
  );
}

type CampoServicio = keyof EntradaEdicionServicio;
const CAMPOS_SERVICIO: CampoServicio[] = [
  'nombre',
  'descripcion',
  'etiquetasEstilo',
  'precio',
  'duracionMinutos',
  'activo',
  'sinAnticipo',
];

// ADM-02, ADM-14, RN-21: cambia solo los campos enviados; desactivar nunca elimina y las citas
// conservan su precio y duracion de reserva (RN-02, RN-03). Servicio de otra barberia, inexistente o
// id que no es UUID: NO_ENCONTRADO (PO-06). Audita SERVICIO_EDITADO con antes y despues de los
// campos enviados.
export async function editarServicio(
  contexto: ContextoAdministracion,
  servicioId: string,
  entrada: EntradaEdicionServicio,
): Promise<ServicioGestion> {
  const id = esquemaUuid.safeParse(servicioId);
  if (!id.success) throw noEncontrado();
  const cambios: Prisma.ServicioUpdateInput = {
    ...(entrada.nombre !== undefined && { nombre: entrada.nombre }),
    ...(entrada.descripcion !== undefined && { descripcion: entrada.descripcion }),
    ...(entrada.etiquetasEstilo !== undefined && { etiquetasEstilo: entrada.etiquetasEstilo }),
    ...(entrada.precio !== undefined && { precio: new Prisma.Decimal(entrada.precio) }),
    ...(entrada.duracionMinutos !== undefined && { duracionMinutos: entrada.duracionMinutos }),
    ...(entrada.activo !== undefined && { activo: entrada.activo }),
    ...(entrada.sinAnticipo !== undefined && { sinAnticipo: entrada.sinAnticipo }),
  };
  const campos = CAMPOS_SERVICIO.filter((campo) => campo in cambios);

  return conNombreUnico(() =>
    baseDatos.$transaction(async (tx) => {
      if (entrada.activo !== undefined) await bloquearBarberia(tx, contexto.barberiaId);
      const antes = await tx.servicio.findFirst({
        where: { id: id.data.toLowerCase(), barberiaId: contexto.barberiaId },
        select: SELECCION_SERVICIO,
      });
      if (!antes) throw noEncontrado();

      const fila = await tx.servicio.update({
        where: { id: antes.id },
        data: cambios,
        select: SELECCION_SERVICIO,
      });
      if (entrada.activo !== undefined) await recalcularPublicada(tx, contexto.barberiaId);
      const auditableAntes = auditableServicio(antes);
      const auditableDespues = auditableServicio(fila);
      await tx.registroAuditoria.create({
        data: {
          barberiaId: contexto.barberiaId,
          actorId: contexto.usuarioId,
          accion: 'SERVICIO_EDITADO',
          tipoEntidad: 'Servicio',
          entidadId: fila.id,
          antes: Object.fromEntries(campos.map((campo) => [campo, auditableAntes[campo]])),
          despues: Object.fromEntries(campos.map((campo) => [campo, auditableDespues[campo]])),
        },
      });
      return servicioGestion(fila);
    }, OPCIONES_TRANSACCION),
  );
}

// Hueco 3: activos e inactivos de la barberia, por nombre y sin paginar (como el listado publico).
export async function listarServiciosGestion(
  contexto: ContextoAdministracion,
): Promise<RespuestaServiciosGestion> {
  const filas = await baseDatos.servicio.findMany({
    where: { barberiaId: contexto.barberiaId },
    orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
    select: SELECCION_SERVICIO,
  });
  const datos = filas.map(servicioGestion);
  return { datos, meta: { total: datos.length } };
}

// ---------------------------------------------------------------------------------------------
// Horarios: PUT y GET /barberias/:id/horarios (ADM-05, ADM-06, RN-05, RN-10, RN-24, D-31, D-44)

const accesoDenegado = () =>
  new ErrorNegocio('ACCESO_DENEGADO', 403, 'No tienes permiso para esta acción');

const SELECCION_HORARIO = {
  perfilBarberoId: true,
  diaSemana: true,
  horaApertura: true,
  horaCierre: true,
  inicioPausa: true,
  finPausa: true,
} satisfies Prisma.HorarioAtencionSelect;

type FilaHorario = Prisma.HorarioAtencionGetPayload<{ select: typeof SELECCION_HORARIO }>;

const ORDEN_HORARIOS = [
  { perfilBarberoId: { sort: 'asc', nulls: 'first' } },
  { diaSemana: 'asc' },
] satisfies Prisma.HorarioAtencionOrderByWithRelationInput[];

function horarioAtencion({ perfilBarberoId, ...resto }: FilaHorario): HorarioAtencion {
  return { barberoId: perfilBarberoId, ...resto };
}

type ClienteBaseDatos = typeof baseDatos | Prisma.TransactionClient;

// D-44: P cualquier PerfilBarbero de su barberia; B solo el suyo. El de un companero, de otra
// barberia o inexistente: null (el llamador responde NO_ENCONTRADO).
function perfilDeHorario(cliente: ClienteBaseDatos, contexto: ContextoAdministracion, id: string) {
  return cliente.perfilBarbero.findFirst({
    where: {
      id: id.toLowerCase(),
      barberiaId: contexto.barberiaId,
      ...(contexto.rol === 'PROPIETARIO' ? {} : { membresia: { usuarioId: contexto.usuarioId } }),
    },
    select: { id: true, puedeEditarHorario: true },
  });
}

// RN-05: cada dia del barbero dentro del general de ese dia; un dia en que la barberia no abre
// tambien queda fuera. Las horas HH:mm se comparan como texto.
function verificarDentroDelGeneral(
  horarios: EntradaHorarios['horarios'],
  general: FilaHorario[],
): void {
  const porDia = new Map(general.map((fila) => [fila.diaSemana, fila]));
  const fuera = horarios.flatMap((dia, indice) => {
    const delGeneral = porDia.get(dia.diaSemana);
    const dentro =
      delGeneral !== undefined &&
      dia.horaApertura >= delGeneral.horaApertura &&
      dia.horaCierre <= delGeneral.horaCierre;
    return dentro
      ? []
      : [{ campo: `horarios.${indice}`, mensaje: 'Queda fuera del horario de la barbería' }];
  });
  if (fuera.length > 0) {
    throw new ErrorNegocio(
      'FUERA_DE_HORARIO',
      422,
      'El horario del barbero debe estar dentro del de la barbería',
      fuera,
    );
  }
}

// Instante (ms UTC) de una hora local HH:mm en el dia local de `dia`.
// La cita cabe si su dia local tiene horario general y propio (D-31), queda dentro de los dos
// (RN-05) y no toca ninguna de sus pausas: el mismo calculo de jornada de la disponibilidad.
function citaCabe(
  cita: { iniciaEn: Date; terminaEn: Date },
  general: FilaHorario | undefined,
  propio: FilaHorario | undefined,
  zonaHoraria: string,
): boolean {
  if (!general || !propio) return false;
  const dia = DateTime.fromJSDate(cita.iniciaEn, { zone: zonaHoraria });
  const inicio = cita.iniciaEn.getTime();
  const fin = cita.terminaEn.getTime();
  const apertura = Math.max(
    instanteLocal(dia, general.horaApertura),
    instanteLocal(dia, propio.horaApertura),
  );
  const cierre = Math.min(
    instanteLocal(dia, general.horaCierre),
    instanteLocal(dia, propio.horaCierre),
  );
  if (inicio < apertura || fin > cierre) return false;
  return [general, propio].every(
    ({ inicioPausa, finPausa }) =>
      inicioPausa === null ||
      finPausa === null ||
      fin <= instanteLocal(dia, inicioPausa) ||
      inicio >= instanteLocal(dia, finPausa),
  );
}

// RN-24: PENDIENTE (con anticipo vigente) o CONFIRMADA futuras de la barberia, o solo del barbero,
// que no caben con los horarios ya guardados. Dos lecturas: citas y horarios de sus barberos.
async function citasAfectadas(
  tx: Prisma.TransactionClient,
  barberiaId: string,
  zonaHoraria: string,
  barberoId: string | null,
): Promise<CitaAfectada[]> {
  const momento = ahora();
  const citas = await tx.cita.findMany({
    where: {
      barberiaId,
      ...(barberoId !== null && { perfilBarberoId: barberoId }),
      iniciaEn: { gt: momento },
      OR: [
        { estado: 'CONFIRMADA' },
        {
          estado: 'PENDIENTE',
          // Mismo criterio que filtroCitaActiva de reservas: ocupa hasta el instante anterior a anticipoVenceEn.
          OR: [{ anticipoVenceEn: null }, { anticipoVenceEn: { gt: momento } }],
        },
      ],
    },
    orderBy: [{ iniciaEn: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      iniciaEn: true,
      terminaEn: true,
      perfilBarbero: { select: { id: true, nombreVisible: true } },
      servicio: { select: { id: true, nombre: true } },
    },
  });
  if (citas.length === 0) return [];

  const barberos = [...new Set(citas.map((cita) => cita.perfilBarbero.id))];
  const horarios = await tx.horarioAtencion.findMany({
    where: {
      barberiaId,
      OR: [{ perfilBarberoId: null }, { perfilBarberoId: { in: barberos } }],
    },
    select: SELECCION_HORARIO,
  });
  const general = new Map<number, FilaHorario>();
  const propios = new Map<string, Map<number, FilaHorario>>();
  for (const fila of horarios) {
    if (fila.perfilBarberoId === null) {
      general.set(fila.diaSemana, fila);
    } else {
      const propio = propios.get(fila.perfilBarberoId) ?? new Map<number, FilaHorario>();
      propio.set(fila.diaSemana, fila);
      propios.set(fila.perfilBarberoId, propio);
    }
  }

  return citas
    .filter((cita) => {
      // D5: 0 = domingo (Luxon: 1 lunes a 7 domingo).
      const diaSemana = DateTime.fromJSDate(cita.iniciaEn, { zone: zonaHoraria }).weekday % 7;
      return !citaCabe(
        cita,
        general.get(diaSemana),
        propios.get(cita.perfilBarbero.id)?.get(diaSemana),
        zonaHoraria,
      );
    })
    .map((cita) => ({
      id: cita.id,
      iniciaEn: cita.iniciaEn.toISOString(),
      terminaEn: cita.terminaEn.toISOString(),
      barbero: cita.perfilBarbero,
      servicio: cita.servicio,
    }));
}

// skill reservas-concurrencia: P2028, P2034 y 40P01 repiten la transaccion completa.
const MAXIMO_REINTENTOS_HORARIOS = 2;

// T9.15: con `simular` se hace el mismo reemplazo dentro de la transaccion y se lanza esto para
// revertirla (ROLLBACK libera todos los bloqueos); nada queda guardado.
class SimulacionRevertida extends Error {
  constructor(readonly resultado: HorariosActualizados) {
    super('Simulacion revertida');
  }
}

// ADM-05, ADM-06, D-44, D-07: reemplaza todo el horario general (sin barberoId, solo P) o el de un
// barbero (P, o B el suyo con puedeEditarHorario) en una transaccion con la barberia bloqueada,
// para que dos PUT no se crucen. Barbero fuera del general: FUERA_DE_HORARIO (RN-05). Reducir el
// general no toca los horarios de los barberos: la disponibilidad usa la interseccion. RN-24: lista
// las citas que ya no caben y no cancela nada. Recalcula `publicada` solo en el horario general.
// Audita HORARIO_ACTUALIZADO.
export async function ponerHorarios(
  contexto: ContextoAdministracion,
  entrada: EntradaHorarios,
  simular = false,
): Promise<HorariosActualizados> {
  if (entrada.barberoId === undefined && contexto.rol !== 'PROPIETARIO') throw accesoDenegado();

  for (let intento = 0; ; intento += 1) {
    try {
      return await baseDatos.$transaction(
        (tx) => ponerHorariosEnTransaccion(tx, contexto, entrada, simular),
        OPCIONES_TRANSACCION,
      );
    } catch (error) {
      // T9.15: la transaccion se revirtio a proposito; el resultado viaja en el error.
      if (error instanceof SimulacionRevertida) return error.resultado;
      // Tiempo agotado, conflicto o interbloqueo: se repite completa con lecturas nuevas.
      if (esReintentable(error) && intento < MAXIMO_REINTENTOS_HORARIOS) continue;
      throw error;
    }
  }
}

// RN-24, RN-05: tras la barberia se bloquean los PerfilBarbero que toma POST /citas (el del
// barberoId, o en el general todos los de la barberia por id ascendente, como CU-07 A3). Asi una
// reserva simultanea o termina antes (y sale en citasAfectadas) o espera y ve el horario nuevo.
// La barberia va con FOR NO KEY UPDATE: serializa los PUT (y choca con el FOR UPDATE de la portada)
// sin chocar con el FOR KEY SHARE que toma la clave foranea al insertar la cita o el bloqueo; con
// FOR UPDATE, una reserva que ya tiene al barbero y el PUT que lo espera se interbloquearian.
async function ponerHorariosEnTransaccion(
  tx: Prisma.TransactionClient,
  contexto: ContextoAdministracion,
  entrada: EntradaHorarios,
  simular: boolean,
): Promise<HorariosActualizados> {
  await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${contexto.barberiaId}::uuid FOR NO KEY UPDATE`;
  const barberia = await tx.barberia.findFirst({
    where: { id: contexto.barberiaId, activo: true },
    select: { zonaHoraria: true },
  });
  if (!barberia) throw noEncontrado();

  let barberoId: string | null = null;
  if (entrada.barberoId !== undefined) {
    const encontrado = await perfilDeHorario(tx, contexto, entrada.barberoId);
    if (!encontrado) throw noEncontrado();
    await tx.$queryRaw`SELECT id FROM perfiles_barbero WHERE id = ${encontrado.id}::uuid FOR UPDATE`;
    // D-44: puedeEditarHorario releido con el perfil ya bloqueado.
    const perfil = await perfilDeHorario(tx, contexto, encontrado.id);
    if (!perfil) throw noEncontrado();
    if (contexto.rol !== 'PROPIETARIO' && !perfil.puedeEditarHorario) throw accesoDenegado();
    barberoId = perfil.id;
    const general = await tx.horarioAtencion.findMany({
      where: { barberiaId: contexto.barberiaId, perfilBarberoId: null },
      select: SELECCION_HORARIO,
    });
    verificarDentroDelGeneral(entrada.horarios, general);
  } else {
    // FOR UPDATE con ORDER BY bloquea las filas en ese orden (el mismo que reservas y cierres).
    await tx.$queryRaw`SELECT id FROM perfiles_barbero WHERE "barberiaId" = ${contexto.barberiaId}::uuid ORDER BY id FOR UPDATE`;
  }

  const filtro = { barberiaId: contexto.barberiaId, perfilBarberoId: barberoId };
  const antes = await tx.horarioAtencion.findMany({
    where: filtro,
    orderBy: ORDEN_HORARIOS,
    select: SELECCION_HORARIO,
  });
  await tx.horarioAtencion.deleteMany({ where: filtro });
  await tx.horarioAtencion.createMany({
    data: entrada.horarios.map((dia) => ({
      ...filtro,
      diaSemana: dia.diaSemana,
      horaApertura: dia.horaApertura,
      horaCierre: dia.horaCierre,
      inicioPausa: dia.inicioPausa ?? null,
      finPausa: dia.finPausa ?? null,
    })),
  });
  const despues = await tx.horarioAtencion.findMany({
    where: filtro,
    orderBy: ORDEN_HORARIOS,
    select: SELECCION_HORARIO,
  });
  const afectadas = await citasAfectadas(tx, contexto.barberiaId, barberia.zonaHoraria, barberoId);
  if (simular) {
    throw new SimulacionRevertida({
      horarios: despues.map(horarioAtencion),
      citasAfectadas: afectadas,
    });
  }
  await recalcularPublicada(tx, contexto.barberiaId);

  const auditable = (filas: FilaHorario[]) => filas.map(({ perfilBarberoId: _id, ...dia }) => dia);
  await tx.registroAuditoria.create({
    data: {
      barberiaId: contexto.barberiaId,
      actorId: contexto.usuarioId,
      accion: 'HORARIO_ACTUALIZADO',
      tipoEntidad: barberoId === null ? 'Barberia' : 'PerfilBarbero',
      entidadId: barberoId ?? contexto.barberiaId,
      antes: { horarios: auditable(antes) },
      despues: {
        horarios: auditable(despues),
        citasAfectadas: afectadas.map((cita) => cita.id),
      },
    },
  });

  return { horarios: despues.map(horarioAtencion), citasAfectadas: afectadas };
}

// D-44: P todos (general y de cada barbero) o los de un barbero; B el general y el suyo, o solo el
// suyo con barberoId (aunque no tenga puedeEditarHorario). barberoId ajeno: NO_ENCONTRADO.
export async function listarHorarios(
  contexto: ContextoAdministracion,
  consulta: ConsultaHorarios,
): Promise<HorarioAtencion[]> {
  let where: Prisma.HorarioAtencionWhereInput;
  if (consulta.barberoId !== undefined) {
    const perfil = await perfilDeHorario(baseDatos, contexto, consulta.barberoId);
    if (!perfil) throw noEncontrado();
    where = { barberiaId: contexto.barberiaId, perfilBarberoId: perfil.id };
  } else if (contexto.rol === 'PROPIETARIO') {
    where = { barberiaId: contexto.barberiaId };
  } else {
    const propio = await baseDatos.perfilBarbero.findFirst({
      where: { barberiaId: contexto.barberiaId, membresia: { usuarioId: contexto.usuarioId } },
      select: { id: true },
    });
    where = {
      barberiaId: contexto.barberiaId,
      OR: [{ perfilBarberoId: null }, ...(propio ? [{ perfilBarberoId: propio.id }] : [])],
    };
  }
  const filas = await baseDatos.horarioAtencion.findMany({
    where,
    orderBy: ORDEN_HORARIOS,
    select: SELECCION_HORARIO,
  });
  return filas.map(horarioAtencion);
}

// ---------------------------------------------------------------------------------------------
// Personal: GET, POST invitaciones y PATCH (ADM-04, ADM-12, RN-25, RN-ADM-D, D-06, D-08, D-45)

const SELECCION_PERSONAL = {
  id: true,
  usuarioId: true,
  rol: true,
  estado: true,
  usuario: { select: { nombre: true, correo: true } },
  perfilBarbero: {
    select: {
      id: true,
      nombreVisible: true,
      archivoFoto: true,
      puedeEditarHorario: true,
      atiende: true,
      servicios: { select: { servicioId: true }, orderBy: { servicioId: 'asc' } },
    },
  },
} satisfies Prisma.MembresiaSelect;

type FilaPersonal = Prisma.MembresiaGetPayload<{ select: typeof SELECCION_PERSONAL }>;

// RN-25: citas futuras que impiden desactivar y que cuenta citasFuturas: CONFIRMADA, o PENDIENTE con
// anticipo vigente (mismo criterio que filtroCitaActiva de reservas y citasAfectadas), con iniciaEn
// posterior a ahora.
function filtroCitasFuturas(momento: Date): Prisma.CitaWhereInput {
  return {
    iniciaEn: { gt: momento },
    OR: [
      { estado: 'CONFIRMADA' },
      {
        estado: 'PENDIENTE',
        OR: [{ anticipoVenceEn: null }, { anticipoVenceEn: { gt: momento } }],
      },
    ],
  };
}

// El PerfilBarbero que se muestra: ninguno en INVITADO (aunque un ex barbero reinvitado lo conserve)
// ni en un PROPIETARIO que no atiende (D-150).
function perfilVisible(fila: FilaPersonal): FilaPersonal['perfilBarbero'] {
  if (fila.estado === 'INVITADO') return null;
  if (fila.rol === 'PROPIETARIO' && !fila.perfilBarbero?.atiende) return null;
  return fila.perfilBarbero;
}

async function contarCitasFuturas(
  cliente: ClienteBaseDatos,
  filas: FilaPersonal[],
): Promise<Map<string, number>> {
  const perfiles = filas.flatMap((fila) => {
    const perfil = perfilVisible(fila);
    return perfil ? [perfil.id] : [];
  });
  if (perfiles.length === 0) return new Map();
  const grupos = await cliente.cita.groupBy({
    by: ['perfilBarberoId'],
    where: { perfilBarberoId: { in: perfiles }, ...filtroCitasFuturas(ahora()) },
    _count: { _all: true },
  });
  return new Map(grupos.map((grupo) => [grupo.perfilBarberoId, grupo._count._all]));
}

// RNF-17: del usuario solo nombre y correo (el propietario invito por correo); nunca su id.
function elementoPersonal(fila: FilaPersonal, citasFuturas: Map<string, number>): ElementoPersonal {
  const perfil = perfilVisible(fila);
  return {
    membresiaId: fila.id,
    rol: fila.rol,
    estado: fila.estado,
    usuario: { nombre: fila.usuario.nombre, correo: fila.usuario.correo },
    barbero: perfil && {
      id: perfil.id,
      nombreVisible: perfil.nombreVisible,
      urlFoto: urlPublicaArchivo(perfil.archivoFoto),
      puedeEditarHorario: perfil.puedeEditarHorario,
      servicios: perfil.servicios.map((servicio) => servicio.servicioId),
    },
    citasFuturas: perfil ? (citasFuturas.get(perfil.id) ?? 0) : 0,
  };
}

// ADM-04: todo el personal de la barberia (INVITADO, ACTIVO e INACTIVO) por nombre del usuario.
export async function listarPersonal(
  contexto: ContextoAdministracion,
  consulta: ConsultaPersonal,
): Promise<RespuestaPersonal> {
  const where = { barberiaId: contexto.barberiaId } satisfies Prisma.MembresiaWhereInput;
  const [total, filas] = await Promise.all([
    baseDatos.membresia.count({ where }),
    baseDatos.membresia.findMany({
      where,
      orderBy: [{ usuario: { nombre: 'asc' } }, { id: 'asc' }],
      skip: (consulta.pagina - 1) * consulta.limite,
      take: consulta.limite,
      select: SELECCION_PERSONAL,
    }),
  ]);
  const citasFuturas = await contarCitasFuturas(baseDatos, filas);
  return {
    datos: filas.map((fila) => elementoPersonal(fila, citasFuturas)),
    meta: { pagina: consulta.pagina, limite: consulta.limite, total },
  };
}

// Dentro de la transaccion y con la barberia ya bloqueada: quien actua sigue siendo propietario
// ACTIVO (otro propietario pudo desactivarlo mientras esperaba). Si no, NO_ENCONTRADO (D-18).
async function verificarPropietario(
  tx: Prisma.TransactionClient,
  contexto: ContextoAdministracion,
): Promise<void> {
  const propia = await tx.membresia.findFirst({
    where: {
      usuarioId: contexto.usuarioId,
      barberiaId: contexto.barberiaId,
      rol: 'PROPIETARIO',
      estado: 'ACTIVO',
      barberia: { activo: true },
    },
    select: { id: true },
  });
  if (!propia) throw noEncontrado();
}

// La barberia va con FOR NO KEY UPDATE, como en ponerHorarios: serializa las mutaciones de personal
// de la barberia (D-08 entre dos propietarios, invitaciones repetidas) sin chocar con el FOR KEY
// SHARE de las claves foraneas al reservar.
async function bloquearBarberia(tx: Prisma.TransactionClient, barberiaId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${barberiaId}::uuid FOR NO KEY UPDATE`;
}

// HU-ADM-03, RN-ADM-D, D-06, D-40, D-45: la misma respuesta exista o no la cuenta y sea o no miembro.
// Con cuenta activa y sin membresia: INVITADO con rol BARBERO; INACTIVO vuelve a INVITADO en la
// misma fila; ACTIVO o INVITADO, sin cambios. Sin cuenta no se crea nada ni se avisa. Audita
// PERSONAL_INVITADO solo cuando cambia una membresia. El limite por barberia va en la ruta (D-15).
export async function invitarPersonal(
  contexto: ContextoAdministracion,
  entrada: EntradaInvitacionPersonal,
): Promise<InvitacionEnviada> {
  try {
    await baseDatos.$transaction(async (tx) => {
      await bloquearBarberia(tx, contexto.barberiaId);
      await verificarPropietario(tx, contexto);
      const usuario = await tx.usuario.findFirst({
        where: { correo: entrada.correo, activo: true },
        select: { id: true },
      });
      if (!usuario) return;

      const actual = await tx.membresia.findUnique({
        where: { usuarioId_barberiaId: { usuarioId: usuario.id, barberiaId: contexto.barberiaId } },
        select: { id: true, rol: true, estado: true },
      });
      if (actual && actual.estado !== 'INACTIVO') return;

      const fila = actual
        ? await tx.membresia.update({
            where: { id: actual.id },
            data: { estado: 'INVITADO' },
            select: { id: true, rol: true, estado: true },
          })
        : await tx.membresia.create({
            data: {
              usuarioId: usuario.id,
              barberiaId: contexto.barberiaId,
              rol: 'BARBERO',
              estado: 'INVITADO',
            },
            select: { id: true, rol: true, estado: true },
          });
      await tx.registroAuditoria.create({
        data: {
          barberiaId: contexto.barberiaId,
          actorId: contexto.usuarioId,
          accion: 'PERSONAL_INVITADO',
          tipoEntidad: 'Membresia',
          entidadId: fila.id,
          ...(actual && { antes: { rol: actual.rol, estado: actual.estado } }),
          despues: { rol: fila.rol, estado: fila.estado },
        },
      });
    }, OPCIONES_TRANSACCION);
  } catch (error) {
    // Otra invitacion simultanea ya creo la membresia: para quien invita es lo mismo.
    if (!esDuplicado(error)) throw error;
  }
  return { correo: entrada.correo };
}

function personalInvalido(campo: string, mensaje: string): ErrorNegocio {
  return new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
    { campo, mensaje },
  ]);
}

const MAXIMO_REINTENTOS_PERSONAL = 2;

// ADM-03, ADM-04, ADM-12, RN-23, RN-25, PO-10, D-07, D-08: cambia estado, serviciosIds,
// puedeEditarHorario y nombreVisible de una membresia de la barberia. Membresia de otra barberia,
// inexistente o id que no es UUID: NO_ENCONTRADO (PO-06). Un servicio ajeno o inexistente en
// serviciosIds tambien da NO_ENCONTRADO. Si alguna regla falla no se aplica ningun campo. Recalcula
// `publicada` si cambia `estado` o `serviciosIds`. Audita PERSONAL_EDITADO.
export async function editarPersonal(
  contexto: ContextoAdministracion,
  membresiaId: string,
  entrada: EntradaEdicionPersonal,
): Promise<ElementoPersonal> {
  const id = esquemaUuid.safeParse(membresiaId);
  if (!id.success) throw noEncontrado();

  for (let intento = 0; ; intento += 1) {
    try {
      return await baseDatos.$transaction(
        (tx) => editarPersonalEnTransaccion(tx, contexto, id.data.toLowerCase(), entrada),
        OPCIONES_TRANSACCION,
      );
    } catch (error) {
      if (esReintentable(error) && intento < MAXIMO_REINTENTOS_PERSONAL) continue;
      throw error;
    }
  }
}

async function verificarSinCitasFuturas(
  tx: Prisma.TransactionClient,
  perfilBarberoId: string,
): Promise<void> {
  const citas = await tx.cita.findMany({
    where: { perfilBarberoId, ...filtroCitasFuturas(ahora()) },
    orderBy: [{ iniciaEn: 'asc' }, { id: 'asc' }],
    select: { id: true, iniciaEn: true },
  });
  if (citas.length > 0) {
    throw new ErrorNegocio(
      'BARBERO_CON_CITAS',
      409,
      'El barbero tiene citas futuras: cancélalas antes de desactivarlo',
      citas.map((cita) => ({ id: cita.id, iniciaEn: cita.iniciaEn.toISOString() })),
    );
  }
}

// RN-25: desactivar a un barbero ACTIVO con citas futuras; D-08: al ultimo propietario ACTIVO.
async function verificarDesactivacion(
  tx: Prisma.TransactionClient,
  antes: FilaPersonal,
  barberiaId: string,
): Promise<void> {
  if (antes.rol === 'PROPIETARIO') {
    const otros = await tx.membresia.count({
      where: { barberiaId, rol: 'PROPIETARIO', estado: 'ACTIVO', id: { not: antes.id } },
    });
    if (otros === 0) {
      throw new ErrorNegocio(
        'ULTIMO_PROPIETARIO',
        409,
        'La barbería necesita al menos un propietario activo',
      );
    }
  }
  if (antes.perfilBarbero) {
    await verificarSinCitasFuturas(tx, antes.perfilBarbero.id);
  }
}

function auditablePersonal(fila: FilaPersonal): Record<string, string | boolean | string[] | null> {
  return {
    estado: fila.estado,
    atiende: fila.perfilBarbero?.atiende ?? false,
    puedeEditarHorario: fila.perfilBarbero?.puedeEditarHorario ?? null,
    nombreVisible: fila.perfilBarbero?.nombreVisible ?? null,
    serviciosIds: fila.perfilBarbero
      ? fila.perfilBarbero.servicios.map((servicio) => servicio.servicioId)
      : null,
  };
}

// Orden de bloqueo: barberia (FOR NO KEY UPDATE), PerfilBarbero y Membresia (FOR UPDATE). POST /citas
// toma primero el FOR UPDATE del PerfilBarbero y despues lee la membresia: una reserva simultanea o
// termina antes (y su cita sale en BARBERO_CON_CITAS) o espera y ve al barbero INACTIVO (RN-25) o
// los servicios nuevos (RN-23).
async function editarPersonalEnTransaccion(
  tx: Prisma.TransactionClient,
  contexto: ContextoAdministracion,
  membresiaId: string,
  entrada: EntradaEdicionPersonal,
): Promise<ElementoPersonal> {
  await bloquearBarberia(tx, contexto.barberiaId);
  await verificarPropietario(tx, contexto);
  const donde = { id: membresiaId, barberiaId: contexto.barberiaId };
  const previa = await tx.membresia.findFirst({
    where: donde,
    select: { perfilBarbero: { select: { id: true } } },
  });
  if (!previa) throw noEncontrado();
  if (previa.perfilBarbero) {
    await tx.$queryRaw`SELECT id FROM perfiles_barbero WHERE id = ${previa.perfilBarbero.id}::uuid FOR UPDATE`;
  }
  await tx.$queryRaw`SELECT id FROM membresias WHERE id = ${membresiaId}::uuid FOR UPDATE`;
  const antes = await tx.membresia.findFirst({ where: donde, select: SELECCION_PERSONAL });
  if (!antes) throw noEncontrado();
  const perfil = perfilVisible(antes);

  // D-150 (T10.336): `atiende` solo aplica a la membresia PROPIETARIO propia de quien pide.
  if (entrada.atiende !== undefined) {
    if (antes.rol !== 'PROPIETARIO') {
      throw personalInvalido('atiende', 'Solo aplica a un propietario');
    }
    if (antes.usuarioId !== contexto.usuarioId) {
      throw new ErrorNegocio(
        'ACCESO_DENEGADO',
        403,
        'Solo puedes activar o desactivar tu propio perfil de barbero',
      );
    }
    if (entrada.atiende === true && entrada.estado === 'INACTIVO') {
      throw personalInvalido('atiende', 'No puedes activar el perfil al desactivar la membresía');
    }
  }

  const duenoAtendera =
    antes.rol === 'PROPIETARIO' &&
    (entrada.atiende === true ||
      (entrada.atiende === undefined && antes.perfilBarbero?.atiende === true));

  const actualizaDatosPerfil =
    entrada.puedeEditarHorario !== undefined || entrada.nombreVisible !== undefined;
  const tocaPerfil = actualizaDatosPerfil || entrada.serviciosIds !== undefined;
  if (tocaPerfil) {
    const campo =
      entrada.serviciosIds !== undefined
        ? 'serviciosIds'
        : entrada.puedeEditarHorario !== undefined
          ? 'puedeEditarHorario'
          : 'nombreVisible';
    if (antes.rol === 'PROPIETARIO') {
      if (entrada.puedeEditarHorario !== undefined) {
        throw personalInvalido('puedeEditarHorario', 'No aplica a un propietario');
      }
      if (!duenoAtendera) throw personalInvalido(campo, 'No aplica a un propietario');
    } else if (!perfil) {
      throw personalInvalido(campo, 'Todavía no tiene perfil de barbero');
    }
  }
  if (entrada.estado === 'ACTIVO' && (antes.estado !== 'INACTIVO' || !antes.perfilBarbero)) {
    throw personalInvalido(
      'estado',
      'Solo se reactiva a quien ya fue barbero aquí; a los demás invítalos de nuevo',
    );
  }
  if (entrada.estado === 'ACTIVO' && antes.perfilBarbero) {
    // D-150: reactivar a un PROPIETARIO conserva su `atiende` y pide cupo solo si ya atendia.
    if (antes.rol === 'BARBERO') {
      await verificarCupoBarbero(tx, contexto.barberiaId);
      await tx.perfilBarbero.update({
        where: { id: antes.perfilBarbero.id },
        data: { atiende: true },
      });
    } else if (antes.perfilBarbero.atiende) {
      await verificarCupoBarbero(tx, contexto.barberiaId);
    }
  }
  if (entrada.estado === 'INACTIVO' && antes.estado === 'ACTIVO') {
    await verificarDesactivacion(tx, antes, contexto.barberiaId);
  }

  // ADM-03, RN-23: todos los servicios deben ser de esta barberia (activos o inactivos); si no, 404.
  const serviciosIds = entrada.serviciosIds?.map((id) => id.toLowerCase());
  if (serviciosIds && serviciosIds.length > 0) {
    const existentes = await tx.servicio.findMany({
      where: { barberiaId: contexto.barberiaId, id: { in: serviciosIds } },
      select: { id: true },
    });
    if (existentes.length !== serviciosIds.length) throw noEncontrado();
  }

  let perfilObjetivoId: string | null = perfil?.id ?? null;
  let perfilCreadoEnEstaPeticion = false;

  if (entrada.atiende === true) {
    if (antes.perfilBarbero?.atiende === true) {
      perfilObjetivoId = antes.perfilBarbero.id;
      if (!antes.perfilBarbero.puedeEditarHorario) {
        await tx.perfilBarbero.update({
          where: { id: antes.perfilBarbero.id },
          data: { puedeEditarHorario: true },
        });
      }
    } else if (antes.perfilBarbero) {
      await verificarCupoBarbero(tx, contexto.barberiaId);
      await tx.perfilBarbero.update({
        where: { id: antes.perfilBarbero.id },
        data: { atiende: true, puedeEditarHorario: true },
      });
      perfilObjetivoId = antes.perfilBarbero.id;
    } else {
      await verificarCupoBarbero(tx, contexto.barberiaId);
      const creado = await tx.perfilBarbero.create({
        data: {
          membresiaId: antes.id,
          barberiaId: contexto.barberiaId,
          nombreVisible: entrada.nombreVisible ?? antes.usuario.nombre,
          puedeEditarHorario: true,
          atiende: true,
        },
        select: { id: true },
      });
      perfilObjetivoId = creado.id;
      perfilCreadoEnEstaPeticion = true;
    }
  } else if (entrada.atiende === false) {
    if (antes.perfilBarbero?.atiende === true) {
      await verificarSinCitasFuturas(tx, antes.perfilBarbero.id);
      await tx.perfilBarbero.update({
        where: { id: antes.perfilBarbero.id },
        data: { atiende: false },
      });
    }
    perfilObjetivoId = null;
  }

  if (entrada.estado !== undefined && entrada.estado !== antes.estado) {
    await tx.membresia.update({ where: { id: antes.id }, data: { estado: entrada.estado } });
  }
  if (actualizaDatosPerfil && perfilObjetivoId && !perfilCreadoEnEstaPeticion) {
    await tx.perfilBarbero.update({
      where: { id: perfilObjetivoId },
      data: {
        ...(entrada.puedeEditarHorario !== undefined && {
          puedeEditarHorario: entrada.puedeEditarHorario,
        }),
        ...(entrada.nombreVisible !== undefined && { nombreVisible: entrada.nombreVisible }),
      },
    });
  }
  if (serviciosIds !== undefined && perfilObjetivoId) {
    await tx.servicioBarbero.deleteMany({
      where: { perfilBarberoId: perfilObjetivoId, barberiaId: contexto.barberiaId },
    });
    if (serviciosIds.length > 0) {
      await tx.servicioBarbero.createMany({
        data: serviciosIds.map((servicioId) => ({
          perfilBarberoId: perfilObjetivoId,
          servicioId,
          barberiaId: contexto.barberiaId,
        })),
      });
    }
  }

  if (
    entrada.estado !== undefined ||
    entrada.serviciosIds !== undefined ||
    entrada.atiende !== undefined
  ) {
    await recalcularPublicada(tx, contexto.barberiaId);
  }

  const despues = await tx.membresia.findFirst({ where: donde, select: SELECCION_PERSONAL });
  if (!despues) throw noEncontrado();
  const campos = (
    ['estado', 'atiende', 'puedeEditarHorario', 'nombreVisible', 'serviciosIds'] as const
  ).filter((campo) => entrada[campo] !== undefined);
  const valoresAntes = auditablePersonal(antes);
  const valoresDespues = auditablePersonal(despues);
  await tx.registroAuditoria.create({
    data: {
      barberiaId: contexto.barberiaId,
      actorId: contexto.usuarioId,
      accion: 'PERSONAL_EDITADO',
      tipoEntidad: 'Membresia',
      entidadId: antes.id,
      antes: Object.fromEntries(campos.map((campo) => [campo, valoresAntes[campo]])),
      despues: Object.fromEntries(campos.map((campo) => [campo, valoresDespues[campo]])),
    },
  });

  return elementoPersonal(despues, await contarCitasFuturas(tx, [despues]));
}

// ---------------------------------------------------------------------------------------------
// GET /barberias/:id/configuracion (PNL-03, ADM-13, D-07, RN-ADM-B, D-31, D-58).

export async function obtenerConfiguracion(
  contexto: ContextoAdministracion,
): Promise<ConfiguracionBarberia> {
  const evaluacion = await baseDatos.$transaction(
    (tx) => evaluarPublicacion(tx, contexto.barberiaId),
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
  if (!evaluacion) throw noEncontrado();

  const { barberia } = evaluacion;
  const pasos: PasoConfiguracion[] = [
    { codigo: 'DATOS', requerido: true, completo: evaluacion.datos },
    {
      codigo: 'UBICACION',
      requerido: !barberia.publicada || evaluacion.ubicacion,
      completo: evaluacion.ubicacion,
    },
    { codigo: 'SERVICIOS', requerido: true, completo: evaluacion.servicios },
    { codigo: 'HORARIO', requerido: true, completo: evaluacion.horario },
    {
      codigo: 'EQUIPO',
      requerido: true,
      completo: evaluacion.equipo,
      ...(evaluacion.membresiaEquipo && { membresiaId: evaluacion.membresiaEquipo }),
    },
    {
      codigo: 'HORARIO_BARBEROS',
      requerido: !barberia.publicada || evaluacion.horarioBarberos,
      completo: evaluacion.horarioBarberos,
      cantidad: evaluacion.cantidadSinHorario,
      ...(evaluacion.membresiaHorario && { membresiaId: evaluacion.membresiaHorario }),
    },
    { codigo: 'PORTADA', requerido: false, completo: barberia.archivoPortada !== null },
  ];
  const requeridos = pasos.filter((paso) => paso.requerido);
  return {
    publicada: barberia.publicada,
    visibleParaClientes: barberia.visibleParaClientes,
    fechaRegresoEn: barberia.fechaRegresoEn ? barberia.fechaRegresoEn.toISOString() : null,
    activo: barberia.activo,
    progreso: {
      completos: requeridos.filter((paso) => paso.completo).length,
      total: requeridos.length,
    },
    pasos,
  };
}

// ---------------------------------------------------------------------------------------------
// GET /barberias/:id/resumen (PNL-02, RN-37, RN-38, RN-20, RN-05, D-31).

const MINUTO_MS = 60_000;
const MAXIMO_PROXIMAS = 5;
const MS_CIERRE_CITA = 24 * 60 * MINUTO_MS; // RN-20: misma ventana que pendienteDeCierre

const DIAS_SERIE_SEMANAL = 7;
const DIAS_VENTANA_COMPARACION = DIAS_SERIE_SEMANAL * 2;

export async function obtenerResumen(
  contexto: ContextoAdministracion,
  consulta: ConsultaResumen,
): Promise<ResumenDia> {
  const { barberiaId } = contexto;
  const barberia = await baseDatos.barberia.findFirst({
    where: { id: barberiaId },
    select: { id: true, zonaHoraria: true },
  });
  if (!barberia) throw noEncontrado();
  const zona = zonaValida(barberia);
  const instante = ahora();
  // RN-38: el dia y las ventanas semanales son locales de la barberia, nunca UTC.
  const fecha = consulta.fecha ?? DateTime.fromJSDate(instante, { zone: zona }).toISODate() ?? '';
  const dia = DateTime.fromISO(fecha, { zone: zona }).startOf('day');
  const inicio = dia.toJSDate();
  const fin = dia.plus({ days: 1 }).startOf('day').toJSDate();
  const inicioVentana14 = dia
    .minus({ days: DIAS_VENTANA_COMPARACION - 1 })
    .startOf('day')
    .toJSDate();

  const vencida: Prisma.CitaWhereInput = {
    estado: 'PENDIENTE',
    anticipoVenceEn: { lte: instante },
  };
  const [
    porEstado,
    vencidas,
    pendientesConfirmadasDia,
    ingresos14,
    proximas,
    barberos,
    bloqueos14,
    citas14,
  ] = await Promise.all([
    baseDatos.cita.groupBy({
      by: ['estado'],
      where: { barberiaId, iniciaEn: { gte: inicio, lt: fin } },
      _count: { _all: true },
    }),
    baseDatos.cita.count({
      where: { barberiaId, iniciaEn: { gte: inicio, lt: fin }, ...vencida },
    }),
    baseDatos.cita.aggregate({
      where: {
        barberiaId,
        estado: { in: ['PENDIENTE', 'CONFIRMADA'] },
        NOT: vencida,
        iniciaEn: { gte: inicio, lt: fin },
      },
      _sum: { precioReserva: true },
    }),
    ingresosPorDia(baseDatos, barberiaId, inicioVentana14, fin, zona),
    baseDatos.cita.findMany({
      where: {
        barberiaId,
        estado: { in: ['PENDIENTE', 'CONFIRMADA'] },
        NOT: vencida,
        iniciaEn: { gte: instante },
      },
      orderBy: [{ iniciaEn: 'asc' }, { id: 'asc' }],
      take: MAXIMO_PROXIMAS,
      select: SELECCION_CITA_AGENDA,
    }),
    baseDatos.perfilBarbero.findMany({
      where: filtroBarberoActivo(barberiaId),
      orderBy: [{ nombreVisible: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        nombreVisible: true,
        horariosAtencion: {
          where: { barberiaId },
          select: {
            diaSemana: true,
            horaApertura: true,
            horaCierre: true,
            inicioPausa: true,
            finPausa: true,
          },
        },
      },
    }),
    baseDatos.bloqueo.findMany({
      where: { barberiaId, iniciaEn: { lt: fin }, terminaEn: { gt: inicioVentana14 } },
      select: { perfilBarberoId: true, iniciaEn: true, terminaEn: true },
    }),
    baseDatos.cita.findMany({
      where: {
        barberiaId,
        estado: { in: ['PENDIENTE', 'CONFIRMADA', 'COMPLETADA', 'AUSENTE'] },
        NOT: vencida,
        iniciaEn: { gte: inicioVentana14, lt: fin },
      },
      select: { perfilBarberoId: true, estado: true, iniciaEn: true, terminaEn: true },
    }),
  ]);

  const contar = (...estados: string[]) =>
    porEstado
      .filter((fila) => estados.includes(fila.estado))
      .reduce((suma, fila) => suma + fila._count._all, 0);
  const citas = {
    total: porEstado.reduce((suma, fila) => suma + fila._count._all, 0),
    completadas: contar('COMPLETADA'),
    porAtender: contar('PENDIENTE', 'CONFIRMADA') - vencidas, // RN-34: el anticipo vencido no ocupa
    canceladas: contar('CANCELADA'),
    ausentes: contar('AUSENTE'),
  };

  // Agrupamos citas de 14 dias por fecha local de la barberia (RN-38).
  const citasPorFecha = new Map<string, typeof citas14>();
  for (const cita of citas14) {
    const clave = DateTime.fromJSDate(cita.iniciaEn, { zone: zona }).toISODate();
    if (!clave) continue;
    const lista = citasPorFecha.get(clave);
    if (lista) lista.push(cita);
    else citasPorFecha.set(clave, [cita]);
  }

  const idsActivos = new Set(barberos.map((barbero) => barbero.id));
  const metricasDias: {
    fecha: string;
    citas: number;
    ingresos: Prisma.Decimal;
    ocupados: number;
    laborables: number;
    ocupacion: number;
  }[] = [];

  for (let offset = DIAS_VENTANA_COMPARACION - 1; offset >= 0; offset -= 1) {
    const diaActual = dia.minus({ days: offset }).startOf('day');
    const clave = diaActual.toISODate()!;
    const inicioDiaMs = diaActual.toMillis();
    const finDiaMs = diaActual.plus({ days: 1 }).startOf('day').toMillis();
    const diaSemana = diaActual.weekday % 7; // D5: 0 = domingo

    let laborables = 0;
    for (const barbero of barberos) {
      const horario = barbero.horariosAtencion.find((fila) => fila.diaSemana === diaSemana);
      if (!horario) continue;
      const propios = bloqueos14.filter(
        (bloqueo) =>
          (bloqueo.perfilBarberoId === null || bloqueo.perfilBarberoId === barbero.id) &&
          bloqueo.iniciaEn.getTime() < finDiaMs &&
          bloqueo.terminaEn.getTime() > inicioDiaMs,
      );
      laborables += minutosLaborables(diaActual, horario, propios);
    }

    const citasDelDia = citasPorFecha.get(clave) ?? [];
    const ocupados = citasDelDia
      .filter((cita) => cita.estado !== 'AUSENTE' && idsActivos.has(cita.perfilBarberoId))
      .reduce(
        (suma, cita) => suma + (cita.terminaEn.getTime() - cita.iniciaEn.getTime()) / MINUTO_MS,
        0,
      );
    const ocupacionDia =
      laborables > 0 ? Math.min(100, Math.round((ocupados / laborables) * 100)) : 0;

    metricasDias.push({
      fecha: clave,
      citas: citasDelDia.length,
      ingresos: ingresos14.porDia.get(clave) ?? new Prisma.Decimal(0),
      ocupados,
      laborables,
      ocupacion: ocupacionDia,
    });
  }

  const semanaAnterior = metricasDias.slice(0, DIAS_SERIE_SEMANAL);
  const semanaActual = metricasDias.slice(DIAS_SERIE_SEMANAL);
  const hoyMetrica = semanaActual[DIAS_SERIE_SEMANAL - 1]!;

  const agregarPeriodo = (diasPeriodo: typeof metricasDias) => {
    let totalCitas = 0;
    let totalIngresos = new Prisma.Decimal(0);
    let totalOcupados = 0;
    let totalLaborables = 0;
    for (const d of diasPeriodo) {
      totalCitas += d.citas;
      totalIngresos = totalIngresos.plus(d.ingresos);
      totalOcupados += d.ocupados;
      totalLaborables += d.laborables;
    }
    const ocupacionPeriodo =
      totalLaborables > 0 ? Math.min(100, Math.round((totalOcupados / totalLaborables) * 100)) : 0;
    return {
      citas: totalCitas,
      ingresos: totalIngresos.toFixed(2),
      ocupacion: ocupacionPeriodo,
    };
  };

  const actual = agregarPeriodo(semanaActual);
  const anterior = agregarPeriodo(semanaAnterior);

  const ingresosDia = hoyMetrica.ingresos;
  const ingresosEsperados = ingresosDia.plus(
    pendientesConfirmadasDia._sum.precioReserva ?? new Prisma.Decimal(0),
  );

  const [marcasProximas, avisos] = await Promise.all([
    enriquecerCitasConMarcas(contexto.barberiaId, zona, proximas),
    avisosDelResumen(contexto, zona, instante, barberos),
  ]);

  return {
    fecha,
    citas,
    ingresos: ingresosDia.toFixed(2),
    ingresosEsperados: ingresosEsperados.toFixed(2),
    ocupacion: hoyMetrica.ocupacion,
    serieSemanal: semanaActual.map((d) => ({
      fecha: d.fecha,
      citas: d.citas,
      ingresos: d.ingresos.toFixed(2),
      ocupacion: d.ocupacion,
    })),
    comparacionSemanaAnterior: {
      citasActual: actual.citas,
      citasAnterior: anterior.citas,
      ingresosActual: actual.ingresos,
      ingresosAnterior: anterior.ingresos,
      ocupacionActual: actual.ocupacion,
      ocupacionAnterior: anterior.ocupacion,
    },
    proximas: proximas.map((cita) => aCitaAgenda(cita, instante, marcasProximas.get(cita.id))),
    avisos,
  };
}

// Avisos accionables: cada tipo abre una pantalla del panel.
async function avisosDelResumen(
  contexto: ContextoAdministracion,
  zona: string,
  instante: Date,
  barberos: { id: string; nombreVisible: string; horariosAtencion: unknown[] }[],
): Promise<AvisoResumen[]> {
  const { barberiaId } = contexto;
  const [fuera, sinCerrar, invitaciones, inactivos, visibilidad] = await Promise.all([
    citasAfectadas(baseDatos, barberiaId, zona, null), // RN-05, RN-24
    baseDatos.cita.groupBy({
      by: ['perfilBarberoId'],
      // RN-20: mismo limite que pendienteDeCierre (fin + 24 h <= ahora).
      where: {
        barberiaId,
        estado: 'CONFIRMADA',
        terminaEn: { lte: new Date(instante.getTime() - MS_CIERRE_CITA) },
      },
      _count: { _all: true },
    }),
    baseDatos.membresia.findMany({
      where: { barberiaId, estado: 'INVITADO' },
      orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
      select: { id: true },
    }),
    calcularClientesInactivos(barberiaId, zona, instante),
    baseDatos.barberia.findUnique({
      where: { id: barberiaId },
      select: { visibleParaClientes: true, fechaRegresoEn: true },
    }),
  ]);

  const avisos: AvisoResumen[] = [];
  // O4 (D-83, RN-PAU-B): fechaRegresoEn es informativa; si paso y sigue pausada, avisa al propietario.
  if (
    visibilidad &&
    !visibilidad.visibleParaClientes &&
    visibilidad.fechaRegresoEn !== null &&
    instante.getTime() >= visibilidad.fechaRegresoEn.getTime()
  ) {
    avisos.push({ tipo: 'BARBERIA_PAUSADA', cantidad: 1 });
  }
  if (fuera.length > 0) avisos.push({ tipo: 'CITAS_FUERA_DE_HORARIO', cantidad: fuera.length });
  for (const barbero of barberos) {
    const fila = sinCerrar.find((grupo) => grupo.perfilBarberoId === barbero.id);
    if (fila) {
      avisos.push({
        tipo: 'CITAS_SIN_CERRAR',
        cantidad: fila._count._all,
        barberoId: barbero.id,
        nombre: barbero.nombreVisible,
      });
    }
  }
  for (const invitacion of invitaciones) {
    avisos.push({ tipo: 'INVITACION_PENDIENTE', cantidad: 1, membresiaId: invitacion.id });
  }
  for (const barbero of barberos) {
    if (barbero.horariosAtencion.length === 0) {
      avisos.push({
        tipo: 'BARBERO_SIN_HORARIO',
        cantidad: 1,
        barberoId: barbero.id,
        nombre: barbero.nombreVisible,
      });
    }
  }
  if (inactivos.length > 0) {
    avisos.push({ tipo: 'CLIENTES_INACTIVOS', cantidad: inactivos.length });
  }
  return avisos;
}

// Escapa \\, % y _ para que q sea texto literal dentro de ILIKE ... ESCAPE '\\'.
function patronContiene(texto: string): string {
  return `%${texto.replace(/[\\%_]/g, '\\$&')}%`;
}

// ADM-08, RN-38, D-41. Un barbero ve solo las suyas (barberoId ajeno: NO_ENCONTRADO); el propietario
// todas o las de un barbero de su barberia. desde y hasta son fechas locales de la barberia
// (zonaHoraria de la barberia, nunca la del servidor). Con q, una consulta etiquetada (Prisma.sql)
// obtiene los ids por nombre o telefono sin tildes (unaccent en ambos lados, con barberiaId siempre);
// despues Prisma cuenta y pagina. q no se escribe en logs.
export async function listarCitas(
  contexto: ContextoAdministracion,
  consulta: ConsultaCitasBarberia,
): Promise<{ datos: CitaListada[]; meta: { pagina: number; limite: number; total: number } }> {
  const { barberiaId } = contexto;
  const [barberia, perfilId] = await Promise.all([
    baseDatos.barberia.findFirst({
      where: { id: barberiaId },
      select: { id: true, zonaHoraria: true },
    }),
    barberoConsultado(contexto, consulta.barberoId),
  ]);
  if (!barberia) throw noEncontrado();
  const zona = zonaValida(barberia);
  const inicio = DateTime.fromISO(consulta.desde, { zone: zona }).startOf('day').toJSDate();
  const fin = DateTime.fromISO(consulta.hasta, { zone: zona })
    .plus({ days: 1 })
    .startOf('day')
    .toJSDate();

  const donde: Prisma.CitaWhereInput = {
    barberiaId,
    ...(perfilId === null ? {} : { perfilBarberoId: perfilId }),
    ...(consulta.estado === undefined ? {} : { estado: { in: consulta.estado } }),
    iniciaEn: { gte: inicio, lt: fin },
  };
  const { pagina, limite } = consulta;
  const instante = ahora();
  const seleccion = { ...SELECCION_CITA_AGENDA, precioReserva: true };
  let total: number;
  let filas: Array<Prisma.CitaGetPayload<{ select: typeof seleccion }>>;
  if (consulta.q === undefined) {
    [total, filas] = await Promise.all([
      baseDatos.cita.count({ where: donde }),
      baseDatos.cita.findMany({
        where: donde,
        orderBy: [{ iniciaEn: 'desc' }, { id: 'desc' }],
        skip: (pagina - 1) * limite,
        take: limite,
        select: seleccion,
      }),
    ]);
  } else {
    // Filtros, conteo y pagina en SQL: nunca hay una lista de ids sin tope. Todo parametrizado.
    const patron = patronContiene(consulta.q);
    const condiciones: Prisma.Sql[] = [
      Prisma.sql`c."barberiaId" = ${barberiaId}::uuid`,
      Prisma.sql`c."iniciaEn" >= ${inicio.toISOString()}::timestamptz`,
      Prisma.sql`c."iniciaEn" < ${fin.toISOString()}::timestamptz`,
      Prisma.sql`(
        unaccent(COALESCE(c."nombreCliente", '')) ILIKE unaccent(${patron}) ESCAPE '\\'
        OR unaccent(COALESCE(c."telefonoCliente", '')) ILIKE unaccent(${patron}) ESCAPE '\\'
        OR unaccent(COALESCE(u."nombre", '')) ILIKE unaccent(${patron}) ESCAPE '\\'
        OR unaccent(COALESCE(u."telefono", '')) ILIKE unaccent(${patron}) ESCAPE '\\'
      )`,
    ];
    if (perfilId !== null) condiciones.push(Prisma.sql`c."perfilBarberoId" = ${perfilId}::uuid`);
    if (consulta.estado !== undefined) {
      condiciones.push(Prisma.sql`c."estado"::text = ANY(${consulta.estado}::text[])`);
    }
    const clausula = Prisma.join(condiciones, ' AND ');
    const desdeCitas = Prisma.sql`FROM "citas" c LEFT JOIN "usuarios" u ON u."id" = c."clienteId"`;
    const [conteo, idsPagina] = await Promise.all([
      baseDatos.$queryRaw<Array<{ total: number }>>(
        Prisma.sql`SELECT COUNT(*)::int AS "total" ${desdeCitas} WHERE ${clausula}`,
      ),
      baseDatos.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT c."id"::text AS "id" ${desdeCitas} WHERE ${clausula}
        ORDER BY c."iniciaEn" DESC, c."id" DESC
        LIMIT ${limite} OFFSET ${(pagina - 1) * limite}
      `),
    ]);
    total = conteo[0]?.total ?? 0;
    const orden = idsPagina.map((fila) => fila.id);
    const encontradas = await baseDatos.cita.findMany({
      where: { id: { in: orden }, barberiaId },
      select: seleccion,
    });
    const porId = new Map(encontradas.map((fila) => [fila.id, fila]));
    filas = orden.flatMap((id) => porId.get(id) ?? []);
  }
  const marcas = await enriquecerCitasConMarcas(barberiaId, zona, filas);
  const datos = filas.map((fila) => ({
    ...aCitaAgenda(fila, instante, marcas.get(fila.id)),
    precioReserva: fila.precioReserva.toFixed(2),
  }));
  return { datos, meta: { pagina, limite, total } };
}

// ---------------------------------------------------------------------------------------------
// Registrar cita por el personal (T9.7, RES-16, D-66, D-67, RN-PNL-C, D2, SEG-04, NOT-02).
// Privacidad: nombreCliente y telefonoCliente (y el telefono consultado) nunca van a logs ni a la
// auditoria: solo ids.

// D-66, SEG-04: solo un Usuario activo con ese telefono y al menos una cita en esta barberia; si no,
// [] (nunca revela si el telefono tiene cuenta).
export async function buscarClientes(
  contexto: ContextoAdministracion,
  consulta: ConsultaClientes,
): Promise<{ id: string; nombre: string }[]> {
  const usuario = await baseDatos.usuario.findFirst({
    where: {
      telefono: consulta.telefono,
      activo: true,
      citas: { some: { barberiaId: contexto.barberiaId } },
    },
    select: { id: true, nombre: true },
  });
  return usuario ? [usuario] : [];
}

interface ClienteInactivoConExceso {
  item: ClienteInactivo;
  excesoDias: number;
}

// E4D.B, D-69, D-82, SEG-04: clientes de esta barberia sin cita COMPLETADA desde hace al menos
// max(30, round(1.5 * intervalo)) dias y sin cita futura activa. Incluye clientes sin cuenta
// agrupados por telefono con clave opaca HMAC-SHA256 (y fusionados con cuenta activa si coincide el
// telefono en esta barberia). El telefono nunca se escribe en logs ni auditoria.
async function calcularClientesInactivos(
  barberiaId: string,
  zona: string,
  instante: Date,
): Promise<ClienteInactivoConExceso[]> {
  const [completadas, futuras] = await Promise.all([
    baseDatos.cita.findMany({
      where: {
        barberiaId,
        estado: 'COMPLETADA',
        OR: [{ cliente: { activo: true } }, { clienteId: null, telefonoCliente: { not: null } }],
      },
      orderBy: [{ iniciaEn: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        iniciaEn: true,
        clienteId: true,
        nombreCliente: true,
        telefonoCliente: true,
        cliente: { select: { id: true, nombre: true, telefono: true } },
        servicio: { select: { id: true, nombre: true } },
        perfilBarbero: { select: { id: true, nombreVisible: true } },
      },
    }),
    baseDatos.cita.findMany({
      where: {
        barberiaId,
        estado: { in: ['PENDIENTE', 'CONFIRMADA'] },
        NOT: { estado: 'PENDIENTE', anticipoVenceEn: { lte: instante } },
        iniciaEn: { gte: instante },
      },
      select: {
        clienteId: true,
        telefonoCliente: true,
        cliente: { select: { telefono: true } },
      },
    }),
  ]);

  // Si un cliente sin cuenta luego creo cuenta con el mismo telefono en esta barberia, se fusiona.
  const usuarioPorTelefono = new Map<string, { id: string; nombre: string; telefono: string }>();
  for (const cita of completadas) {
    if (cita.cliente?.telefono) {
      usuarioPorTelefono.set(cita.cliente.telefono, {
        id: cita.cliente.id,
        nombre: cita.cliente.nombre,
        telefono: cita.cliente.telefono,
      });
    }
  }

  const usuariosConFutura = new Set<string>();
  const telefonosConFutura = new Set<string>();
  for (const cita of futuras) {
    if (cita.clienteId) usuariosConFutura.add(cita.clienteId);
    const tel = cita.cliente?.telefono ?? cita.telefonoCliente;
    if (tel) {
      telefonosConFutura.add(tel);
      const vinculado = usuarioPorTelefono.get(tel);
      if (vinculado) usuariosConFutura.add(vinculado.id);
    }
  }

  type FilaCompletada = (typeof completadas)[number];
  interface GrupoCliente {
    clave: string;
    usuarioId: string | null;
    nombre: string;
    telefono: string | null;
    citas: FilaCompletada[];
  }
  const grupos = new Map<string, GrupoCliente>();

  for (const cita of completadas) {
    let clave: string;
    let usuarioId: string | null = null;
    let nombre: string;
    let telefono: string | null;

    if (cita.cliente) {
      usuarioId = cita.cliente.id;
      clave = `u:${cita.cliente.id}`;
      nombre = cita.cliente.nombre;
      telefono = cita.cliente.telefono;
    } else if (cita.telefonoCliente) {
      const vinculado = usuarioPorTelefono.get(cita.telefonoCliente);
      if (vinculado) {
        usuarioId = vinculado.id;
        clave = `u:${vinculado.id}`;
        nombre = vinculado.nombre;
        telefono = vinculado.telefono;
      } else {
        clave = claveSinCuenta(cita.telefonoCliente);
        nombre = cita.nombreCliente?.trim() || 'Cliente';
        telefono = cita.telefonoCliente;
      }
    } else {
      continue;
    }

    const existente = grupos.get(clave);
    if (!existente) {
      grupos.set(clave, { clave, usuarioId, nombre, telefono, citas: [cita] });
    } else if (existente.citas.length < MAX_CITAS_INTERVALO) {
      existente.citas.push(cita);
    }
  }

  const inactivos: ClienteInactivoConExceso[] = [];
  for (const grupo of grupos.values()) {
    if (grupo.usuarioId && usuariosConFutura.has(grupo.usuarioId)) continue;
    if (grupo.telefono && telefonosConFutura.has(grupo.telefono)) continue;

    const ultima = grupo.citas[0];
    if (!ultima) continue;

    const intervaloDias = calcularIntervaloDias(
      grupo.citas.map((c) => c.iniciaEn),
      zona,
    );
    const dias = diasSinVenir(ultima.iniciaEn, instante, zona);
    const umbral = umbralInactivoDias(intervaloDias);
    if (dias < umbral) continue;

    inactivos.push({
      excesoDias: dias - umbral,
      item: {
        clave: grupo.clave,
        nombre: grupo.nombre,
        telefono: grupo.telefono,
        ultimoCorte: {
          fecha: ultima.iniciaEn.toISOString(),
          servicio: ultima.servicio,
          barbero: ultima.perfilBarbero,
        },
        barberoHabitual: barberoHabitualDe(grupo.citas.map((c) => c.perfilBarbero)),
        intervaloDias,
        diasSinVenir: dias,
      },
    });
  }

  return inactivos;
}

// GET /barberias/:id/clientes/inactivos (solo PROPIETARIO, paginado; D-69).
export async function listarClientesInactivos(
  contexto: ContextoAdministracion,
  consulta: ConsultaClientesInactivos,
): Promise<{
  datos: ClienteInactivo[];
  meta: { pagina: number; limite: number; total: number };
}> {
  const barberia = await baseDatos.barberia.findFirst({
    where: { id: contexto.barberiaId },
    select: { id: true, zonaHoraria: true },
  });
  if (!barberia) throw noEncontrado();
  const zona = zonaValida(barberia);
  const instante = ahora();

  const todos = await calcularClientesInactivos(contexto.barberiaId, zona, instante);

  todos.sort((a, b) => {
    if (consulta.orden === 'mas_dias') {
      return (
        b.item.diasSinVenir - a.item.diasSinVenir ||
        a.item.nombre.localeCompare(b.item.nombre, 'es')
      );
    }
    // Por defecto ('recientes'): recien vencidos primero (menor exceso sobre su umbral).
    return (
      a.excesoDias - b.excesoDias ||
      a.item.diasSinVenir - b.item.diasSinVenir ||
      a.item.nombre.localeCompare(b.item.nombre, 'es')
    );
  });

  const inicio = (consulta.pagina - 1) * consulta.limite;
  const datos = todos.slice(inicio, inicio + consulta.limite).map((entrada) => entrada.item);
  return {
    datos,
    meta: { pagina: consulta.pagina, limite: consulta.limite, total: todos.length },
  };
}

// E4D.G, T10.28, D-82, ADM-11, PNL-02, SEG-04: ficha del cliente en esta barberia (solo PROPIETARIO).
// Cliente sin historial en esta barberia -> 404 NO_ENCONTRADO. Nunca expone correo.
// gastoTotal y gastoPromedio suman unicamente Pago APROBADO (los REEMBOLSADO no cuentan, RN-37).
export async function obtenerFichaCliente(
  contexto: ContextoAdministracion,
  claveBruta: string,
): Promise<FichaCliente> {
  const validacion = esquemaClaveCliente.safeParse(claveBruta);
  if (!validacion.success) throw noEncontrado();
  const claveNormalizada = validacion.data.toLowerCase();

  const barberia = await baseDatos.barberia.findFirst({
    where: { id: contexto.barberiaId },
    select: { id: true, zonaHoraria: true },
  });
  if (!barberia) throw noEncontrado();
  const zona = zonaValida(barberia);
  const instante = ahora();

  const seleccionFicha = {
    id: true,
    estado: true,
    iniciaEn: true,
    anticipoVenceEn: true,
    clienteId: true,
    nombreCliente: true,
    telefonoCliente: true,
    cliente: { select: { id: true, nombre: true, telefono: true } },
    servicio: { select: { id: true, nombre: true } },
    perfilBarbero: { select: { id: true, nombreVisible: true } },
    pagos: {
      where: { estado: 'APROBADO' as const },
      select: { monto: true },
    },
  } satisfies Prisma.CitaSelect;

  type FilaFicha = Prisma.CitaGetPayload<{ select: typeof seleccionFicha }>;

  let citas: FilaFicha[] = [];
  let claveFinal = claveNormalizada;
  let nombre = 'Cliente';
  let telefono: string | null = null;

  if (claveNormalizada.startsWith('u:')) {
    const usuarioId = claveNormalizada.slice(2);
    const usuario = await baseDatos.usuario.findFirst({
      where: { id: usuarioId },
      select: { id: true, nombre: true, telefono: true },
    });
    if (!usuario) throw noEncontrado();

    const condiciones: Prisma.CitaWhereInput[] = [{ clienteId: usuario.id }];
    if (usuario.telefono) {
      condiciones.push({ clienteId: null, telefonoCliente: usuario.telefono });
    }
    citas = await baseDatos.cita.findMany({
      where: { barberiaId: barberia.id, OR: condiciones },
      orderBy: [{ iniciaEn: 'desc' }, { id: 'desc' }],
      select: seleccionFicha,
    });
    if (citas.length === 0) throw noEncontrado();
    claveFinal = claveUsuario(usuario.id);
    nombre = usuario.nombre;
    telefono = usuario.telefono;
  } else {
    const distintos = await baseDatos.cita.findMany({
      where: {
        barberiaId: barberia.id,
        clienteId: null,
        telefonoCliente: { not: null },
      },
      distinct: ['telefonoCliente'],
      select: { telefonoCliente: true },
    });
    let telefonoEncontrado: string | null = null;
    for (const fila of distintos) {
      if (
        fila.telefonoCliente &&
        clavesIgualesSeguro(claveSinCuenta(fila.telefonoCliente), claveNormalizada)
      ) {
        telefonoEncontrado = fila.telefonoCliente;
        break;
      }
    }
    if (!telefonoEncontrado) throw noEncontrado();

    const usuarioVinculado = await baseDatos.usuario.findFirst({
      where: {
        telefono: telefonoEncontrado,
        citas: { some: { barberiaId: barberia.id } },
      },
      select: { id: true, nombre: true, telefono: true },
    });

    const condiciones: Prisma.CitaWhereInput[] = [
      { clienteId: null, telefonoCliente: telefonoEncontrado },
    ];
    if (usuarioVinculado) condiciones.push({ clienteId: usuarioVinculado.id });

    citas = await baseDatos.cita.findMany({
      where: { barberiaId: barberia.id, OR: condiciones },
      orderBy: [{ iniciaEn: 'desc' }, { id: 'desc' }],
      select: seleccionFicha,
    });
    if (citas.length === 0) throw noEncontrado();

    if (usuarioVinculado) {
      claveFinal = claveUsuario(usuarioVinculado.id);
      nombre = usuarioVinculado.nombre;
      telefono = usuarioVinculado.telefono;
    } else {
      claveFinal = claveSinCuenta(telefonoEncontrado);
      const conNombre = citas.find((c) => c.nombreCliente?.trim());
      nombre = conNombre?.nombreCliente?.trim() || 'Cliente';
      telefono = telefonoEncontrado;
    }
  }

  let visitasCompletadas = 0;
  let cancelaciones = 0;
  let ausencias = 0;
  let gastoTotal = new Prisma.Decimal(0);
  const completadasDesc: FilaFicha[] = [];

  for (const cita of citas) {
    if (cita.estado === 'COMPLETADA') {
      visitasCompletadas += 1;
      completadasDesc.push(cita);
    } else if (cita.estado === 'CANCELADA') {
      cancelaciones += 1;
    } else if (cita.estado === 'AUSENTE') {
      ausencias += 1;
    }
    for (const pago of cita.pagos) {
      gastoTotal = gastoTotal.plus(pago.monto);
    }
  }

  const gastoPromedio =
    visitasCompletadas > 0 ? gastoTotal.div(visitasCompletadas).toFixed(2) : '0.00';

  const ultimaCompletada = completadasDesc[0] ?? null;
  const intervaloDias =
    completadasDesc.length >= 1
      ? calcularIntervaloDias(
          completadasDesc.map((c) => c.iniciaEn),
          zona,
        )
      : null;

  const futurasActivas = citas
    .filter(
      (c) =>
        (c.estado === 'CONFIRMADA' ||
          (c.estado === 'PENDIENTE' &&
            (c.anticipoVenceEn === null || c.anticipoVenceEn.getTime() > instante.getTime()))) &&
        c.iniciaEn.getTime() >= instante.getTime(),
    )
    .sort((a, b) => a.iniciaEn.getTime() - b.iniciaEn.getTime());

  const proxima = futurasActivas[0] ?? null;
  const fechaRefMarca = proxima ? proxima.iniciaEn : instante;
  const historialPrevio = citas.filter(
    (c) =>
      (c.estado === 'COMPLETADA' || c.estado === 'AUSENTE') &&
      c.iniciaEn.getTime() < fechaRefMarca.getTime(),
  );
  const marcaCliente = calcularMarcaCliente(fechaRefMarca, historialPrevio, zona);

  return {
    clave: claveFinal,
    nombre,
    telefono,
    marcaCliente,
    visitasCompletadas,
    cancelaciones,
    ausencias,
    gastoTotal: gastoTotal.toFixed(2),
    gastoPromedio,
    ultimaVisita: ultimaCompletada
      ? {
          fecha: ultimaCompletada.iniciaEn.toISOString(),
          servicio: ultimaCompletada.servicio,
          barbero: ultimaCompletada.perfilBarbero,
        }
      : null,
    intervaloDias,
    proximaCita: proxima
      ? {
          id: proxima.id,
          iniciaEn: proxima.iniciaEn.toISOString(),
          estado: proxima.estado,
          servicio: proxima.servicio,
          barbero: proxima.perfilBarbero,
        }
      : null,
    ultimoServicio: ultimaCompletada ? ultimaCompletada.servicio : null,
  };
}

interface ResultadoRegistro {
  fila: Prisma.CitaGetPayload<{ select: typeof SELECCION_CITA }>;
  creada: boolean;
  vencidas: Vencidas;
  instante: Date;
}

// D2: por (barberiaId, claveIdempotencia). B solo ve las de su agenda (D-41).
function buscarCitaPorClave(
  cliente: Prisma.TransactionClient | typeof baseDatos,
  barberiaId: string,
  clave: string,
  perfilPropio: string | null,
) {
  return cliente.cita.findFirst({
    where: {
      barberiaId,
      claveIdempotencia: clave,
      ...(perfilPropio === null ? {} : { perfilBarberoId: perfilPropio }),
    },
    orderBy: { creadoEn: 'asc' },
    select: SELECCION_CITA,
  });
}

export async function registrarCita(
  contexto: ContextoAdministracion,
  entrada: EntradaRegistrarCita,
): Promise<{ cita: Cita; creada: boolean }> {
  const { barberiaId, usuarioId } = contexto;
  const clave = entrada.claveIdempotencia.toLowerCase();
  const barberoId = entrada.barberoId.toLowerCase();
  const servicioId = entrada.servicioId.toLowerCase();
  const clienteId = entrada.clienteId?.toLowerCase() ?? null;

  // D-41: B solo registra en su propia agenda; un barberoId ajeno es NO_ENCONTRADO.
  let perfilPropio: string | null = null;
  if (contexto.rol === 'BARBERO') {
    const perfil = await baseDatos.perfilBarbero.findFirst({
      where: { barberiaId, membresia: { usuarioId, barberiaId } },
      select: { id: true },
    });
    if (!perfil || perfil.id !== barberoId) throw noEncontrado();
    perfilPropio = perfil.id;
  }

  // D2: la clave ya usada responde 200 con esa cita, sin revalidar.
  const existente = await buscarCitaPorClave(baseDatos, barberiaId, clave, perfilPropio);
  if (existente) return { cita: aCita(existente, ahora()), creada: false };

  // Barberia, servicio y barbero de esta barberia (404), activos (409) y que lo ofrezcan (422). El
  // personal registra aunque la barberia no este publicada.
  await preparar(baseDatos, barberiaId, { servicioId, barberoId }, false);
  if (clienteId !== null) {
    // D-66: misma condicion que GET clientes.
    const cliente = await baseDatos.usuario.findFirst({
      where: { id: clienteId, activo: true, citas: { some: { barberiaId } } },
      select: { id: true },
    });
    if (!cliente) throw noEncontrado();
  }
  const inicio = new Date(entrada.iniciaEn);
  const notas = entrada.notas === undefined || entrada.notas === '' ? null : entrada.notas;

  const registrar = async (tx: Prisma.TransactionClient): Promise<ResultadoRegistro> => {
    // 1. Bloquear al barbero: primera instruccion.
    await tx.$queryRaw`SELECT id FROM perfiles_barbero WHERE id = ${barberoId}::uuid FOR UPDATE`;
    const instante = ahora();
    // 2. Cancelar sus PENDIENTE vencidas (RN-34): siguen ocupando la restriccion de exclusion.
    const vencidas = await cancelarVencidas(tx, instante, [barberoId]);
    // 3. Bloquear al cliente con cuenta, siempre despues del barbero.
    if (clienteId !== null) {
      await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${clienteId}::uuid FOR UPDATE`;
    }
    const repetida = await buscarCitaPorClave(tx, barberiaId, clave, perfilPropio);
    if (repetida) return { fila: repetida, creada: false, vencidas, instante };

    // 4. Revalidar con lecturas actuales. RN-PNL-C: solo no estar en el pasado; sin
    // minutosMinAnticipacion, diasMaxAnticipacion ni maxCitasActivas.
    const preparacion = await preparar(tx, barberiaId, { servicioId, barberoId }, false);
    const { barberia, duracionMs } = preparacion;
    if (inicio.getTime() < instante.getTime()) {
      throw new ErrorNegocio('HORARIO_PASADO', 422, 'Ese horario ya pasó');
    }
    const cita = { inicio: inicio.getTime(), fin: inicio.getTime() + duracionMs };
    const local = diaLocal(
      DateTime.fromJSDate(inicio, { zone: barberia.zonaHoraria }).startOf('day'),
    );
    const finDia = local.dia.plus({ days: 1 }).startOf('day');
    const datos = await cargarRango(
      tx,
      barberia.id,
      [barberoId],
      local.dia.toJSDate(),
      finDia.toJSDate(),
      instante,
    );
    elegirBarbero([barberoId], local, finDia.toMillis(), datos, cita);
    const terminaEn = new Date(cita.fin);
    // RN-08 solo con cuenta; el limite RN-09 no aplica al personal.
    if (clienteId !== null) {
      await validarCliente(
        tx,
        { ...barberia, maxCitasActivas: Number.MAX_SAFE_INTEGER },
        clienteId,
        { iniciaEn: inicio, terminaEn },
        instante,
      );
    }

    // 5. Insertar CONFIRMADA, sin anticipo, copiando precio y duracion (RN-02, RN-03).
    const fila = await tx.cita.create({
      data: {
        barberiaId,
        clienteId,
        nombreCliente: entrada.nombreCliente ?? null,
        telefonoCliente: entrada.telefonoCliente ?? null,
        perfilBarberoId: barberoId,
        servicioId: preparacion.servicioId,
        iniciaEn: inicio,
        terminaEn,
        precioReserva: preparacion.precio,
        duracionReserva: preparacion.duracionMinutos,
        estado: 'CONFIRMADA',
        notas,
        claveIdempotencia: clave,
        anticipoVenceEn: null,
      },
      select: SELECCION_CITA,
    });
    // Solo ids: ni nombre, ni telefono ni notas.
    await tx.registroAuditoria.create({
      data: {
        barberiaId,
        actorId: usuarioId,
        accion: 'CITA_REGISTRADA_POR_PERSONAL',
        tipoEntidad: 'Cita',
        entidadId: fila.id,
        despues: {
          estado: 'CONFIRMADA',
          clienteId,
          perfilBarberoId: barberoId,
          servicioId: preparacion.servicioId,
          iniciaEn: fila.iniciaEn.toISOString(),
          terminaEn: fila.terminaEn.toISOString(),
          precioReserva: fila.precioReserva.toFixed(2),
          duracionReserva: fila.duracionReserva,
        },
      },
    });
    return { fila, creada: true, vencidas, instante };
  };

  for (let intento = 0; ; intento += 1) {
    try {
      const resultado = await baseDatos.$transaction(registrar, OPCIONES_TRANSACCION);
      eliminarFotosReferencia(resultado.vencidas.fotos);
      for (const vencidaId of resultado.vencidas.ids) avisarCita('CITA_CANCELADA', vencidaId);
      // RN-NOT-A, RN-NOT-B, D-126: el barbero asignado recibe «Nueva cita» y el cliente con cuenta
      // «Cita confirmada»; nunca quien registra. La cita del personal nace CONFIRMADA.
      if (resultado.creada)
        avisarCita('CITA_CREADA', resultado.fila.id, false, { actorId: usuarioId });
      return { cita: aCita(resultado.fila, resultado.instante), creada: resultado.creada };
    } catch (error) {
      // D-19: la restriccion de respaldo vio un cruce.
      if (esCruceDeCitas(error)) throw ERRORES_BARBERO.HORARIO_OCUPADO();
      // D2: otra solicitud con la misma clave inserto primero (cualquiera de los dos indices).
      if (esDuplicado(error)) {
        const repetida = await buscarCitaPorClave(baseDatos, barberiaId, clave, perfilPropio);
        if (repetida) return { cita: aCita(repetida, ahora()), creada: false };
        throw noEncontrado();
      }
      if (esReintentable(error) && intento < MAXIMO_REINTENTOS) continue;
      throw error;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// PATCH /citas/:id/reasignar (T9.7, ADM-09, RN-PNL-B, D-64, NOT-02)

interface ResultadoReasignacion {
  fila: Prisma.CitaGetPayload<{ select: typeof SELECCION_CITA }>;
  instante: Date;
  vencidas: Vencidas;
  avisos: { anteriorUsuarioId: string; nuevoUsuarioId: string; clienteId: string | null };
}

// Barbero destino de esta barberia: inexistente, de otra barberia, INVITADO o con Usuario inactivo
// es NO_ENCONTRADO (como en POST /citas); el resto de reglas va en validarDestino.
function leerDestino(
  cliente: Prisma.TransactionClient | typeof baseDatos,
  barberiaId: string,
  barberoId: string,
  servicioId: string,
) {
  return cliente.perfilBarbero.findFirst({
    where: {
      id: barberoId,
      barberiaId,
      membresia: { barberiaId, estado: { not: 'INVITADO' }, usuario: { activo: true } },
    },
    select: {
      id: true,
      atiende: true,
      nombreVisible: true,
      membresia: { select: { estado: true, usuarioId: true } },
      servicios: { where: { servicioId }, select: { servicioId: true } },
    },
  });
}

type Destino = NonNullable<Awaited<ReturnType<typeof leerDestino>>>;

function validarDestino(destino: Destino): void {
  if (!destino.atiende || destino.membresia.estado !== 'ACTIVO') {
    throw new ErrorNegocio('RECURSO_INACTIVO', 409, 'Ese barbero ya no está disponible');
  }
  if (destino.servicios.length === 0) {
    throw new ErrorNegocio('SERVICIO_NO_OFRECIDO', 422, 'Ese barbero no ofrece el servicio');
  }
}

const transicionInvalida = () =>
  new ErrorNegocio('TRANSICION_INVALIDA', 409, 'Esa cita ya no se puede reasignar');

// Tras el commit y sin esperar (RN-NOT-A, RN-NOT-B). Nunca al actor ni a un cliente sin cuenta.
function avisarReasignacion(
  actorId: string,
  datos: {
    citaId: string;
    texto: string;
    nuevoNombre: string;
    zona: string;
    iniciaEn: Date;
    barberiaNombre: string;
    // D-126: una cita PENDIENTE por anticipo no avisa a nadie al reasignarse.
    confirmada: boolean;
    avisos: ResultadoReasignacion['avisos'];
  },
): void {
  const { citaId, texto, nuevoNombre, zona, iniciaEn, barberiaNombre, confirmada, avisos } = datos;
  // RN-NOT-B, D-126: quien reasigna no recibe aviso y pierde los anteriores de esa cita.
  rastrearAvisoSegundoPlano(retirarAvisosDeCita(actorId, citaId));
  if (!confirmada) return;
  const cuando = fechaLocal(iniciaEn, zona);
  const detalle = `${texto}, ${cuando}`;
  const envios: Array<
    [
      string,
      {
        titulo: string;
        cuerpo: string;
        datos: { tipo: 'CITA_CREADA' | 'CITA_CANCELADA'; citaId: string };
      },
    ]
  > = [
    [
      avisos.anteriorUsuarioId,
      {
        titulo: 'Cita reasignada',
        cuerpo: `${nuevoNombre} atenderá ${detalle}.`,
        datos: { tipo: 'CITA_CANCELADA', citaId },
      },
    ],
    [
      avisos.nuevoUsuarioId,
      {
        titulo: 'Nueva cita',
        cuerpo: detalle,
        datos: { tipo: 'CITA_CREADA', citaId },
      },
    ],
  ];
  if (avisos.clienteId !== null) {
    envios.push([
      avisos.clienteId,
      {
        titulo: 'Tu cita cambió de barbero',
        cuerpo: `${nuevoNombre} te atenderá · ${texto} en ${barberiaNombre} · ${cuando}.`,
        datos: { tipo: 'CITA_CREADA', citaId },
      },
    ]);
  }
  for (const [usuarioId, aviso] of envios) {
    if (usuarioId === actorId) continue;
    rastrearAvisoSegundoPlano(
      enviarAvisoAUsuario(usuarioId, aviso, { iniciaEn }).catch((error: unknown) =>
        registro.error(
          {
            tipo: aviso.datos.tipo,
            citaId,
            error: error instanceof Error ? error.message : 'desconocido',
          },
          'No se pudo enviar el aviso push de la cita',
        ),
      ),
    );
  }
}

export async function reasignarCita(
  usuarioId: string,
  id: string,
  entrada: EntradaReasignarCita,
): Promise<Cita> {
  const resultadoId = esquemaUuid.safeParse(id);
  if (!resultadoId.success) throw noEncontrado();
  const citaId = resultadoId.data.toLowerCase();
  const nuevoId = entrada.barberoId.toLowerCase();
  const motivo = entrada.motivo === undefined || entrada.motivo === '' ? null : entrada.motivo;

  for (let intento = 0; ; intento += 1) {
    // Cita y permisos antes de bloquear: ajena o de otra barberia es NO_ENCONTRADO; B, ACCESO_DENEGADO.
    const previa = await baseDatos.cita.findFirst({
      where: { id: citaId },
      select: { barberiaId: true, servicioId: true, perfilBarberoId: true, clienteId: true },
    });
    if (!previa) throw noEncontrado();
    const membresia = await baseDatos.membresia.findFirst({
      where: {
        usuarioId,
        barberiaId: previa.barberiaId,
        estado: 'ACTIVO',
        barberia: { activo: true },
      },
      select: { rol: true },
    });
    // El cliente duenio de la cita recibe 403; otra barberia u otra persona, 404.
    if (!membresia) {
      if (previa.clienteId === usuarioId) {
        throw new ErrorNegocio('ACCESO_DENEGADO', 403, 'No tienes permiso para reasignar citas');
      }
      throw noEncontrado();
    }
    if (membresia.rol !== 'PROPIETARIO') {
      throw new ErrorNegocio('ACCESO_DENEGADO', 403, 'No tienes permiso para reasignar citas');
    }
    if (!(await leerDestino(baseDatos, previa.barberiaId, nuevoId, previa.servicioId))) {
      throw noEncontrado();
    }

    // Bloqueo de los dos barberos en orden de id: sin interbloqueos entre reasignaciones cruzadas.
    const bloqueados = [...new Set([previa.perfilBarberoId, nuevoId])].sort();
    const reasignar = async (
      tx: Prisma.TransactionClient,
    ): Promise<ResultadoReasignacion | null> => {
      for (const perfilId of bloqueados) {
        await tx.$queryRaw`SELECT id FROM perfiles_barbero WHERE id = ${perfilId}::uuid FOR UPDATE`;
      }
      const instante = ahora();
      await tx.$queryRaw`SELECT id FROM citas WHERE id = ${citaId}::uuid FOR UPDATE`;
      const actual = await tx.cita.findFirst({
        where: { id: citaId },
        select: {
          barberiaId: true,
          servicioId: true,
          clienteId: true,
          estado: true,
          anticipoVenceEn: true,
          iniciaEn: true,
          terminaEn: true,
          perfilBarberoId: true,
          perfilBarbero: { select: { membresia: { select: { usuarioId: true } } } },
        },
      });
      if (!actual) throw noEncontrado();
      // Otra reasignacion la movio mientras esperabamos: se vuelve a empezar con el barbero actual.
      if (actual.perfilBarberoId !== previa.perfilBarberoId) return null;
      // PATCH personal: quien actua sigue siendo propietario ACTIVO de la barberia.
      const vigente = await tx.membresia.findFirst({
        where: {
          usuarioId,
          barberiaId: actual.barberiaId,
          rol: 'PROPIETARIO',
          estado: 'ACTIVO',
          barberia: { activo: true },
        },
        select: { id: true },
      });
      if (!vigente) throw noEncontrado();

      if (!['PENDIENTE', 'CONFIRMADA'].includes(actual.estado)) throw transicionInvalida();
      if (actual.iniciaEn.getTime() <= instante.getTime()) throw transicionInvalida();
      // RN-34: una PENDIENTE con el anticipo vencido ya no esta viva.
      if (
        actual.estado === 'PENDIENTE' &&
        actual.anticipoVenceEn !== null &&
        actual.anticipoVenceEn.getTime() <= instante.getTime()
      ) {
        throw transicionInvalida();
      }
      if (actual.perfilBarberoId === nuevoId) {
        throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
          { campo: 'barberoId', mensaje: 'La cita ya es de ese barbero' },
        ]);
      }
      const destino = await leerDestino(tx, actual.barberiaId, nuevoId, actual.servicioId);
      if (!destino) throw noEncontrado();
      validarDestino(destino);

      // RN-34: sus PENDIENTE vencidas siguen ocupando la restriccion de exclusion.
      const vencidas = await cancelarVencidas(tx, instante, [nuevoId]);
      const barberia = await tx.barberia.findFirstOrThrow({
        where: { id: actual.barberiaId },
        select: { zonaHoraria: true },
      });
      const cita = { inicio: actual.iniciaEn.getTime(), fin: actual.terminaEn.getTime() };
      const local = diaLocal(
        DateTime.fromJSDate(actual.iniciaEn, { zone: barberia.zonaHoraria }).startOf('day'),
      );
      const finDia = local.dia.plus({ days: 1 }).startOf('day');
      const datos = await cargarRango(
        tx,
        actual.barberiaId,
        [nuevoId],
        local.dia.toJSDate(),
        finDia.toJSDate(),
        instante,
      );
      // FUERA_DE_HORARIO, BARBERO_NO_DISPONIBLE, HORARIO_OCUPADO con el barbero nuevo.
      elegirBarbero([nuevoId], local, finDia.toMillis(), datos, cita);

      // D-64: solo cambia el barbero; precio, duracion, notas, foto, anticipo y recordatorios quedan.
      const fila = await tx.cita.update({
        where: { id: citaId },
        data: { perfilBarberoId: nuevoId },
        select: SELECCION_CITA,
      });
      // Solo ids y motivo: ni nombre ni telefono del cliente.
      await tx.registroAuditoria.create({
        data: {
          barberiaId: actual.barberiaId,
          actorId: usuarioId,
          accion: 'CITA_REASIGNADA',
          tipoEntidad: 'Cita',
          entidadId: citaId,
          antes: { perfilBarberoId: actual.perfilBarberoId },
          despues: { perfilBarberoId: nuevoId, motivo },
        },
      });
      return {
        fila,
        instante,
        vencidas,
        avisos: {
          anteriorUsuarioId: actual.perfilBarbero.membresia.usuarioId,
          nuevoUsuarioId: destino.membresia.usuarioId,
          clienteId: actual.clienteId,
        },
      };
    };

    try {
      const resultado = await baseDatos.$transaction(reasignar, OPCIONES_TRANSACCION);
      if (resultado === null) {
        if (intento < MAXIMO_REINTENTOS) continue;
        throw transicionInvalida();
      }
      eliminarFotosReferencia(resultado.vencidas.fotos);
      for (const vencidaId of resultado.vencidas.ids) avisarCita('CITA_CANCELADA', vencidaId);
      avisarReasignacion(usuarioId, {
        citaId,
        texto: resultado.fila.servicio.nombre,
        nuevoNombre: resultado.fila.perfilBarbero.nombreVisible,
        zona: resultado.fila.barberia.zonaHoraria,
        iniciaEn: resultado.fila.iniciaEn,
        barberiaNombre: resultado.fila.barberia.nombre,
        confirmada: resultado.fila.estado === 'CONFIRMADA',
        avisos: resultado.avisos,
      });
      return aCita(resultado.fila, resultado.instante);
    } catch (error) {
      // D-19: la restriccion de respaldo vio un cruce.
      if (esCruceDeCitas(error)) throw ERRORES_BARBERO.HORARIO_OCUPADO();
      if (esReintentable(error) && intento < MAXIMO_REINTENTOS) continue;
      throw error;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Reglas y anticipo: PATCH /barberias/:id/reglas (ADM-10, ADM-15, D-61 a D-65, RN-PNL-A)

const CAMPOS_REGLAS = [
  'minutosMinCancelacion',
  'minutosMinAnticipacion',
  'diasMaxAnticipacion',
  'maxCitasActivas',
  'anticipoActivo',
  'tipoAnticipo',
  'montoAnticipo',
  'porcentajeAnticipo',
  'minutosPagoAnticipo',
  'alcanceAnticipo',
  'modoBloqueos',
] as const;

const datosInvalidosReglas = (campo: string, mensaje: string) =>
  new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [{ campo, mensaje }]);

async function idsSinAnticipo(tx: Prisma.TransactionClient, barberiaId: string): Promise<string[]> {
  const filas = await tx.servicio.findMany({
    where: { barberiaId, sinAnticipo: true },
    orderBy: { id: 'asc' },
    select: { id: true },
  });
  return filas.map((fila) => fila.id);
}

// Cambia solo los campos enviados en una transaccion: valida sobre el estado resultante, reemplaza
// el conjunto serviciosSinAnticipo y audita REGLAS_ACTUALIZADAS. No toca ninguna cita (RN-13, RN-09).
export async function actualizarReglas(
  contexto: ContextoAdministracion,
  entrada: EntradaEdicionReglas,
): Promise<ReglasBarberia> {
  return baseDatos.$transaction(async (tx) => {
    await bloquearBarberia(tx, contexto.barberiaId);
    const filaAntes = await tx.barberia.findFirst({
      where: { id: contexto.barberiaId, activo: true },
      select: SELECCION_REGLAS,
    });
    if (!filaAntes) throw noEncontrado();
    // RN-PNL-A: sin pasarela no se puede activar el anticipo; no cambia nada.
    if (entrada.anticipoActivo === true && !anticipoDisponible(filaAntes)) {
      throw new ErrorNegocio(
        'ANTICIPO_NO_DISPONIBLE',
        409,
        'Conecta una cuenta de prueba para activar el anticipo',
      );
    }

    const antes = reglasGuardadas(filaAntes, await idsSinAnticipo(tx, contexto.barberiaId));

    const cambios: Record<string, unknown> = {};
    for (const campo of CAMPOS_REGLAS) {
      const valor = entrada[campo];
      if (valor === undefined) continue;
      cambios[campo] = campo === 'montoAnticipo' ? new Prisma.Decimal(valor as string) : valor;
    }

    // D-61: validacion cruzada sobre el estado resultante.
    const activo = entrada.anticipoActivo ?? filaAntes.anticipoActivo;
    const tipo = entrada.tipoAnticipo ?? filaAntes.tipoAnticipo;
    if (activo && tipo === 'FIJO' && (entrada.montoAnticipo ?? antes.montoAnticipo) == null) {
      throw datosInvalidosReglas('montoAnticipo', 'Define el monto del anticipo');
    }
    if (
      activo &&
      tipo === 'PORCENTAJE' &&
      (entrada.porcentajeAnticipo ?? filaAntes.porcentajeAnticipo) == null
    ) {
      throw datosInvalidosReglas('porcentajeAnticipo', 'Define el porcentaje del anticipo');
    }

    const porcentaje = entrada.porcentajeAnticipo ?? filaAntes.porcentajeAnticipo;
    if (
      activo &&
      tipo === 'PORCENTAJE' &&
      porcentaje !== null &&
      (porcentaje < 10 || porcentaje > 50)
    ) {
      throw datosInvalidosReglas('porcentajeAnticipo', 'Usa un porcentaje entre 10 y 50');
    }
    // D-62: el conjunto se reemplaza; todo id debe ser de esta barberia (PO-06).
    if (entrada.serviciosSinAnticipo !== undefined) {
      const ids = [...new Set(entrada.serviciosSinAnticipo.map((id) => id.toLowerCase()))];
      const propios = await tx.servicio.count({
        where: { id: { in: ids }, barberiaId: contexto.barberiaId },
      });
      if (propios !== ids.length) throw noEncontrado();
      await tx.servicio.updateMany({
        where: { barberiaId: contexto.barberiaId, sinAnticipo: true, id: { notIn: ids } },
        data: { sinAnticipo: false },
      });
      await tx.servicio.updateMany({
        where: { barberiaId: contexto.barberiaId, sinAnticipo: false, id: { in: ids } },
        data: { sinAnticipo: true },
      });
    }

    const filaDespues = Object.keys(cambios).length
      ? await tx.barberia.update({
          where: { id: contexto.barberiaId },
          data: cambios as Prisma.BarberiaUpdateInput,
          select: SELECCION_REGLAS,
        })
      : filaAntes;
    const idsDespues = await idsSinAnticipo(tx, contexto.barberiaId);

    // D-80: al volver a "Avisarme" los bloqueos que esperaban aprobacion se aprueban solos, con
    // una auditoria por cada uno, para que no queden colgados.
    if (filaAntes.modoBloqueos === 'APROBAR' && filaDespues.modoBloqueos === 'AVISAR') {
      // Solo se auditan los que este UPDATE paso de PENDIENTE a APROBADO: un aprobar o rechazar
      // simultaneo (condicionados al estado) no deja auditorias duplicadas ni de filas borradas.
      const pendientes = await tx.bloqueo.updateManyAndReturn({
        where: { barberiaId: contexto.barberiaId, estado: 'PENDIENTE' },
        data: { estado: 'APROBADO' },
        select: { id: true },
      });
      if (pendientes.length > 0) {
        await tx.registroAuditoria.createMany({
          data: pendientes.map((bloqueo) => ({
            barberiaId: contexto.barberiaId,
            actorId: contexto.usuarioId,
            accion: 'BLOQUEO_APROBADO',
            tipoEntidad: 'Bloqueo',
            entidadId: bloqueo.id,
            antes: { estado: 'PENDIENTE' },
            despues: { estado: 'APROBADO', motivo: 'Cambio a modo Avisarme' },
          })),
        });
      }
    }

    await tx.registroAuditoria.create({
      data: {
        barberiaId: contexto.barberiaId,
        actorId: contexto.usuarioId,
        accion: 'REGLAS_ACTUALIZADAS',
        tipoEntidad: 'Barberia',
        entidadId: contexto.barberiaId,
        antes,
        despues: reglasGuardadas(filaDespues, idsDespues),
      },
    });
    return reglasCompletas(filaDespues, idsDespues);
  }, OPCIONES_TRANSACCION);
}

const ESTILOS_POR_CODIGO_ADM = new Map<string, EstiloCorte>(
  ESTILOS_CORTE.map((estilo) => [estilo.codigo, estilo]),
);

// POST /barberias/:id/servicios/sugerir-descripcion (D-77, I1, S2, RN-IA-A).
// Solo PROPIETARIO. Propone texto plano <= 300 chars sin HTML ni enlaces; nunca guarda el servicio.
export async function sugerirDescripcionServicio(
  contexto: ContextoAdministracion,
  entrada: {
    nombre: string;
    duracionMinutos?: number | undefined;
    precio?: string | undefined;
    etiquetasEstilo: readonly string[];
  },
): Promise<SugerenciaDescripcion> {
  if (!(await puedeUsarSugerenciasIa(contexto.barberiaId))) throw errorPlanPro();
  const instante = ahora();
  await verificarLimiteMensualBarberia(contexto.barberiaId, instante);

  const estilos = entrada.etiquetasEstilo
    .map((codigo) => ESTILOS_POR_CODIGO_ADM.get(codigo))
    .filter((estilo): estilo is EstiloCorte => estilo !== undefined)
    // Los mas pedidos primero: son los que caben en el pedido (D-131).
    .sort((a, b) => Number(b.popular) - Number(a.popular));

  const salidaCruda = await llamarProveedorIaAsistida('sugerirDescripcionServicio', () =>
    proveedorIaAsistida().sugerirDescripcionServicio({
      nombre: entrada.nombre,
      ...(entrada.duracionMinutos !== undefined
        ? { duracionMinutos: entrada.duracionMinutos }
        : {}),
      ...(entrada.precio !== undefined ? { precio: entrada.precio } : {}),
      estilos,
    }),
  );
  const validada = esquemaSalidaSugerenciaTexto.safeParse(salidaCruda);
  if (!validada.success) throw fallaIaAsistida('salida', 'sugerirDescripcionServicio');

  const descripcion = limpiarTextoPlanoIa(validada.data.descripcion, MAXIMO_DESCRIPCION_SERVICIO);
  if (!descripcion) throw fallaIaAsistida('salida', 'sugerirDescripcionServicio');

  await registrarUsoIaAsistida(contexto.barberiaId, 'SERVICIO', instante);
  return { descripcion };
}

// POST /barberias/:id/sugerir-descripcion (D-77, I1, S2, RN-IA-A).
// Solo PROPIETARIO. Propone texto plano <= 500 chars sin HTML ni enlaces; nunca guarda la barberia.
export async function sugerirDescripcionBarberia(
  contexto: ContextoAdministracion,
  entrada: { nombre?: string | undefined; direccion?: string | undefined },
): Promise<SugerenciaDescripcion> {
  if (!(await puedeUsarSugerenciasIa(contexto.barberiaId))) throw errorPlanPro();
  const instante = ahora();
  await verificarLimiteMensualBarberia(contexto.barberiaId, instante);

  const barberia = await baseDatos.barberia.findFirst({
    where: { id: contexto.barberiaId, activo: true },
    select: {
      nombre: true,
      direccion: true,
      servicios: {
        where: { activo: true },
        select: { nombre: true },
        orderBy: { nombre: 'asc' },
        take: 15,
      },
    },
  });
  if (!barberia) throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa barbería');

  const salidaCruda = await llamarProveedorIaAsistida('sugerirDescripcionBarberia', () =>
    proveedorIaAsistida().sugerirDescripcionBarberia({
      nombre: entrada.nombre ?? barberia.nombre,
      direccion: entrada.direccion ?? barberia.direccion,
      servicios: barberia.servicios.map((servicio) => servicio.nombre),
    }),
  );
  const validada = esquemaSalidaSugerenciaTexto.safeParse(salidaCruda);
  if (!validada.success) throw fallaIaAsistida('salida', 'sugerirDescripcionBarberia');

  const descripcion = limpiarTextoPlanoIa(validada.data.descripcion, MAXIMO_DESCRIPCION_BARBERIA);
  if (!descripcion) throw fallaIaAsistida('salida', 'sugerirDescripcionBarberia');

  await registrarUsoIaAsistida(contexto.barberiaId, 'BARBERIA', instante);
  return { descripcion };
}
