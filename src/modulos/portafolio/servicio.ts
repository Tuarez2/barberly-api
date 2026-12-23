// Portafolio de trabajos por perfil de barbero (E4D.F, D-74).
// Reglas:
// - Hasta 30 fotos por PerfilBarbero, contado en transaccion con FOR UPDATE del perfil.
// - Solo sube el barbero dueno ACTIVO; borran el barbero dueno o el propietario ACTIVO.
// - Imagen publica JPEG/PNG <= 5 MB recomprimida a JPEG 80 max. 1024 px sin EXIF/XMP.
// - Visibilidad: publico solo si barberia activa y publicada y membresia del barbero ACTIVO;
//   el propietario ACTIVO y el barbero dueno ven su barberia aunque no este publicada.
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';

import { almacenArchivos } from '../../compartido/almacen-archivos';
import { baseDatos } from '../../compartido/base-datos';
import { codigoDeError } from '../../compartido/claves-archivos';
import {
  esCodigoEstiloCorte,
  esquemaUuid,
  ESTILOS_CORTE,
  MAXIMO_FOTOS_PORTAFOLIO,
  type AnalisisFotoPortafolio,
  type CodigoEstiloCorte,
  type ConsultaPortafolio,
  type FotoPortafolio,
  type RespuestaPortafolio,
  type RolMembresia,
} from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import {
  fallaIaAsistida,
  llamarProveedorIaAsistida,
  puedeUsarSugerenciasIa,
  registrarUsoIaAsistida,
  verificarLimiteMensualBarberia,
} from '../../compartido/ia-asistida';
import type { TipoImagen } from '../../compartido/imagen-subida';
import { perfilDePortafolioPublico } from '../../compartido/portafolio-publico';
import { proveedorIaAsistida } from '../../compartido/proveedores-ia/ia-asistida';
import {
  esquemaSalidaAnalisisPortafolio,
  limpiarTextoPlanoIa,
  MAXIMO_DESCRIPCION_PORTAFOLIO,
} from '../../compartido/proveedores-ia/salida-asistida';
import { registro } from '../../compartido/registro';
import { redesDisponibles } from '../../compartido/redes-sociales';
import { ahora } from '../../compartido/reloj';
import { Prisma } from '../../generado/prisma/client';
import type { EntradaEditarFotoPortafolio, EntradaSubidaPortafolio } from './esquemas';

export interface ContextoPortafolio {
  usuarioId: string;
  barberiaId: string;
  rol: RolMembresia;
}

const OPCIONES_TRANSACCION = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 10_000,
  timeout: 10_000,
} as const;

const PIXELES_MAXIMOS = 40_000_000;

const noEncontrado = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso');

const limiteAlcanzado = () =>
  new ErrorNegocio(
    'LIMITE_PORTAFOLIO',
    409,
    `Ya alcanzaste el límite de ${MAXIMO_FOTOS_PORTAFOLIO} fotos en tu portafolio`,
  );

// §8.7, SEG-14: misma compresion que la foto de barbero (1024 px lado mayor, JPEG 80, sin EXIF/XMP).
async function procesarImagenPortafolio(imagen: Buffer): Promise<Buffer> {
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

// D-74: al fallar el borrado en AlmacenArchivos tras el commit, registra un aviso con la clave
// (sin datos personales) y no falla la peticion.
export async function eliminarArchivoPortafolio(clave: string): Promise<void> {
  try {
    await almacenArchivos().eliminar(clave);
  } catch (error: unknown) {
    registro.warn(
      { modulo: 'portafolio', clave, error: codigoDeError(error) },
      'No se pudo eliminar una foto de portafolio del almacen',
    );
  }
}

function normalizarUuid(valor: string): string {
  const resultado = esquemaUuid.safeParse(valor);
  if (!resultado.success) throw noEncontrado();
  return resultado.data.toLowerCase();
}

export function codificarCursorPortafolio(creadaEn: Date, id: string): string {
  return `${creadaEn.toISOString()}|${id}`;
}

function decodificarCursorPortafolio(cursor: string): { creadaEn: Date; id: string } {
  const partes = cursor.split('|');
  if (partes.length !== 2 || !partes[0] || !partes[1]) {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
      { campo: 'cursor', mensaje: 'El cursor no es válido' },
    ]);
  }
  const fecha = new Date(partes[0]);
  const idValido = esquemaUuid.safeParse(partes[1]);
  if (Number.isNaN(fecha.getTime()) || !idValido.success) {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
      { campo: 'cursor', mensaje: 'El cursor no es válido' },
    ]);
  }
  return { creadaEn: fecha, id: idValido.data.toLowerCase() };
}

function estiloSeguro(estilo: string): CodigoEstiloCorte {
  if (!esCodigoEstiloCorte(estilo)) {
    throw new ErrorNegocio('INTERNO', 500, 'Estilo de portafolio inesperado');
  }
  return estilo;
}

const seleccionFotoConConsentimiento = {
  id: true,
  perfilBarberoId: true,
  barberiaId: true,
  clave: true,
  estilo: true,
  descripcion: true,
  consentimientoEn: true,
  creadaEn: true,
  usuarioConsentimiento: { select: { nombre: true } },
} satisfies Prisma.FotoPortafolioSelect;

type FotoConConsentimiento = Prisma.FotoPortafolioGetPayload<{
  select: typeof seleccionFotoConConsentimiento;
}>;

function serializarFotoConConsentimiento(foto: FotoConConsentimiento): FotoPortafolio {
  return {
    id: foto.id,
    perfilBarberoId: foto.perfilBarberoId,
    barberiaId: foto.barberiaId,
    url: almacenArchivos().urlPublica(foto.clave),
    estilo: estiloSeguro(foto.estilo),
    descripcion: foto.descripcion,
    creadaEn: foto.creadaEn.toISOString(),
    consentimiento: {
      confirmadoPorNombre: foto.usuarioConsentimiento.nombre,
      confirmadoEn: foto.consentimientoEn.toISOString(),
    },
  };
}

// Verifica que el perfilId corresponde al barbero dueno ACTIVO en esta barberia (404 si no).
export async function perfilPropioDeBarbero(
  contexto: ContextoPortafolio,
  perfilIdRuta: string,
): Promise<string> {
  const perfilId = normalizarUuid(perfilIdRuta);
  const perfil = await baseDatos.perfilBarbero.findFirst({
    where: {
      id: perfilId,
      barberiaId: contexto.barberiaId,
      membresia: {
        usuarioId: contexto.usuarioId,
        barberiaId: contexto.barberiaId,
        rol: 'BARBERO',
        estado: 'ACTIVO',
      },
    },
    select: { id: true },
  });
  if (!perfil) throw noEncontrado();
  return perfil.id;
}

// D-77: autoriza el analisis en memoria solo al barbero dueno ACTIVO de ese perfil o al
// propietario ACTIVO de la barberia; cualquier otro perfil o barberia responde 404.
export async function perfilAutorizadoParaAnalisis(
  contexto: ContextoPortafolio,
  perfilIdRuta: string,
): Promise<string> {
  const perfilId = normalizarUuid(perfilIdRuta);
  const perfil = await baseDatos.perfilBarbero.findFirst({
    where: {
      id: perfilId,
      barberiaId: contexto.barberiaId,
      barberia: { activo: true },
      ...(contexto.rol === 'BARBERO'
        ? {
            membresia: {
              usuarioId: contexto.usuarioId,
              barberiaId: contexto.barberiaId,
              rol: 'BARBERO',
              estado: 'ACTIVO',
              usuario: { activo: true },
            },
          }
        : {}),
    },
    select: { id: true },
  });
  if (!perfil) throw noEncontrado();
  return perfil.id;
}

// POST /barberias/:id/barberos/:perfilId/portafolio/analizar (D-77, I1, S2, RN-27, RN-IA-A).
// Procesa la imagen solo en memoria (nunca se guarda ni se registra en logs), aplica limite mensual
// por barberia y devuelve estilo/descripcion sugeridos (si confianza no es baja y el plan permite)
// junto con rostroFrontal (en todos los planes).
export async function analizarFotoPortafolio(
  contexto: ContextoPortafolio,
  imagen: Buffer,
  tipoMime: TipoImagen,
): Promise<AnalisisFotoPortafolio> {
  const instante = ahora();
  await verificarLimiteMensualBarberia(contexto.barberiaId, instante);

  const salidaCruda = await llamarProveedorIaAsistida('analizarPortafolio', () =>
    proveedorIaAsistida().analizarPortafolio({
      imagen,
      tipoMime,
      estilos: ESTILOS_CORTE,
    }),
  );
  const validada = esquemaSalidaAnalisisPortafolio.safeParse(salidaCruda);
  if (!validada.success) throw fallaIaAsistida('salida', 'analizarPortafolio');

  await registrarUsoIaAsistida(contexto.barberiaId, 'PORTAFOLIO', instante);

  const permitirSugerencias = await puedeUsarSugerenciasIa(contexto.barberiaId);
  if (!permitirSugerencias || validada.data.confianza === 'baja') {
    return {
      estilo: null,
      descripcion: null,
      rostroFrontal: validada.data.rostroFrontal,
    };
  }

  const estilo =
    validada.data.estilo && esCodigoEstiloCorte(validada.data.estilo) ? validada.data.estilo : null;
  const descripcion = validada.data.descripcion
    ? limpiarTextoPlanoIa(validada.data.descripcion, MAXIMO_DESCRIPCION_PORTAFOLIO)
    : null;

  return {
    estilo,
    descripcion,
    rostroFrontal: validada.data.rostroFrontal,
  };
}

// POST /barberias/:id/barberos/:perfilId/portafolio (D-74, solo barbero dueno ACTIVO).
export async function subirFoto(
  contexto: ContextoPortafolio,
  perfilId: string,
  entrada: EntradaSubidaPortafolio,
  imagen: Buffer,
): Promise<FotoPortafolio> {
  const procesada = await procesarImagenPortafolio(imagen);
  const clave = `barberos/${perfilId}/portafolio-${randomUUID()}.jpg`;
  const almacen = almacenArchivos();
  await almacen.guardar(clave, procesada, 'image/jpeg');

  try {
    const creada = await baseDatos.$transaction(async (tx) => {
      // Bloquea el PerfilBarbero para serializar subidas concurrentes y no superar 30 fotos.
      await tx.$queryRaw`
        SELECT id FROM perfiles_barbero
        WHERE id = ${perfilId}::uuid AND "barberiaId" = ${contexto.barberiaId}::uuid
        FOR UPDATE`;

      const perfil = await tx.perfilBarbero.findFirst({
        where: {
          id: perfilId,
          barberiaId: contexto.barberiaId,
          barberia: { activo: true },
          membresia: {
            usuarioId: contexto.usuarioId,
            barberiaId: contexto.barberiaId,
            rol: 'BARBERO',
            estado: 'ACTIVO',
            usuario: { activo: true },
          },
        },
        select: { id: true, nombreVisible: true },
      });
      if (!perfil) throw noEncontrado();

      const totalActual = await tx.fotoPortafolio.count({
        where: { perfilBarberoId: perfilId },
      });
      if (totalActual >= MAXIMO_FOTOS_PORTAFOLIO) {
        throw limiteAlcanzado();
      }

      const instante = ahora();
      const foto = await tx.fotoPortafolio.create({
        data: {
          perfilBarberoId: perfilId,
          barberiaId: contexto.barberiaId,
          clave,
          estilo: entrada.estilo,
          descripcion: entrada.descripcion ?? null,
          consentimientoPor: contexto.usuarioId,
          consentimientoEn: instante,
          creadaEn: instante,
        },
        select: seleccionFotoConConsentimiento,
      });

      await tx.registroAuditoria.create({
        data: {
          barberiaId: contexto.barberiaId,
          actorId: contexto.usuarioId,
          accion: 'PORTAFOLIO_FOTO_SUBIDA',
          tipoEntidad: 'FotoPortafolio',
          entidadId: foto.id,
          antes: Prisma.JsonNull,
          despues: {
            perfilBarberoId: foto.perfilBarberoId,
            estilo: foto.estilo,
            clave: foto.clave,
            consentimientoEn: foto.consentimientoEn.toISOString(),
          },
        },
      });

      return foto;
    }, OPCIONES_TRANSACCION);

    return serializarFotoConConsentimiento(creada);
  } catch (error) {
    await eliminarArchivoPortafolio(clave);
    throw error;
  }
}

// Los codigos validos, en el orden de la lista.
function enOrdenDeLista(estilos: string[]): CodigoEstiloCorte[] {
  const presentes = new Set(estilos);
  return ESTILOS_CORTE.map((estilo) => estilo.codigo).filter((codigo) => presentes.has(codigo));
}

// GET /barberias/:id/barberos/:perfilId/portafolio (D-74).
// Publico si la barberia esta activa y publicada y la membresia del barbero esta ACTIVO (con
// usuario activo). El propietario ACTIVO y el barbero dueno ACTIVO ven el portafolio de su barberia
// aunque no este publicada (y el propietario tambien si el barbero esta inactivo) con respaldo de
// consentimiento.
export async function listarPortafolio(
  barberiaIdRuta: string,
  perfilIdRuta: string,
  usuarioId: string | null,
  consulta: ConsultaPortafolio,
): Promise<RespuestaPortafolio> {
  const barberiaId = normalizarUuid(barberiaIdRuta);
  const perfilId = normalizarUuid(perfilIdRuta);

  // D-115: un invitado nunca tiene membresia. Con usuarioId undefined Prisma ignoraria el filtro y
  // devolveria la de cualquiera, por eso ni se consulta.
  const membresia =
    usuarioId === null
      ? null
      : await baseDatos.membresia.findFirst({
          where: {
            usuarioId,
            barberiaId,
            estado: 'ACTIVO',
            barberia: { activo: true },
          },
          select: {
            rol: true,
            perfilBarbero: { select: { id: true } },
          },
        });

  const esPropietario = membresia?.rol === 'PROPIETARIO';
  const esBarberoDueno = membresia?.rol === 'BARBERO' && membresia.perfilBarbero?.id === perfilId;
  const incluirConsentimiento = esPropietario || esBarberoDueno;

  const perfilVisible = await baseDatos.perfilBarbero.findFirst({
    where: {
      id: perfilId,
      ...(incluirConsentimiento
        ? {
            barberiaId,
            barberia: { activo: true },
            ...(esPropietario
              ? {}
              : { membresia: { estado: 'ACTIVO', usuario: { activo: true } } }),
          }
        : perfilDePortafolioPublico(barberiaId)),
    },
    select: {
      redesSociales: true,
      membresia: { select: { estado: true, usuario: { select: { activo: true } } } },
    },
  });
  if (!perfilVisible) throw noEncontrado();
  const redesSociales =
    perfilVisible.membresia.estado === 'ACTIVO' && perfilVisible.membresia.usuario.activo
      ? redesDisponibles(perfilVisible.redesSociales)
      : undefined;

  const filtroVisible: Prisma.FotoPortafolioWhereInput = {
    perfilBarberoId: perfilId,
    barberiaId,
    ...(incluirConsentimiento ? {} : { perfilBarbero: perfilDePortafolioPublico(barberiaId) }),
  };
  const filtroBase: Prisma.FotoPortafolioWhereInput = {
    ...filtroVisible,
    ...(consulta.estilo !== undefined ? { estilo: consulta.estilo } : {}),
  };

  const cursor = consulta.cursor ? decodificarCursorPortafolio(consulta.cursor) : null;
  const filtroPagina: Prisma.FotoPortafolioWhereInput = cursor
    ? {
        ...filtroBase,
        OR: [
          { creadaEn: { lt: cursor.creadaEn } },
          { creadaEn: cursor.creadaEn, id: { lt: cursor.id } },
        ],
      }
    : filtroBase;

  const [total, conFotos, filas] = await Promise.all([
    baseDatos.fotoPortafolio.count({ where: filtroBase }),
    // D-131: para que los filtros solo muestren estilos con fotos, sin aplicar el filtro pedido.
    baseDatos.fotoPortafolio.groupBy({ by: ['estilo'], where: filtroVisible }),
    baseDatos.fotoPortafolio.findMany({
      where: filtroPagina,
      orderBy: [{ creadaEn: 'desc' }, { id: 'desc' }],
      take: consulta.limite + 1,
      select: {
        id: true,
        perfilBarberoId: true,
        barberiaId: true,
        clave: true,
        estilo: true,
        descripcion: true,
        creadaEn: true,
        consentimientoEn: true,
        usuarioConsentimiento: { select: { nombre: true } },
      },
    }),
  ]);

  const hayMas = filas.length > consulta.limite;
  const pagina = hayMas ? filas.slice(0, consulta.limite) : filas;
  const almacen = almacenArchivos();
  const ultima = pagina.at(-1);

  return {
    datos: pagina.map((fila) => ({
      id: fila.id,
      perfilBarberoId: fila.perfilBarberoId,
      barberiaId: fila.barberiaId,
      url: almacen.urlPublica(fila.clave),
      estilo: estiloSeguro(fila.estilo),
      descripcion: fila.descripcion,
      creadaEn: fila.creadaEn.toISOString(),
      ...(incluirConsentimiento
        ? {
            consentimiento: {
              confirmadoPorNombre: fila.usuarioConsentimiento.nombre,
              confirmadoEn: fila.consentimientoEn.toISOString(),
            },
          }
        : {}),
    })),
    meta: {
      total,
      ...(redesSociales ? { redesSociales } : {}),
      estilosConFotos: enOrdenDeLista(conFotos.map((fila) => fila.estilo)),
      siguienteCursor:
        hayMas && ultima ? codificarCursorPortafolio(ultima.creadaEn, ultima.id) : null,
    },
  };
}

type FotoBloqueada = Pick<
  FotoConConsentimiento,
  'id' | 'perfilBarberoId' | 'clave' | 'estilo' | 'descripcion'
>;

async function bloquearFotos(
  tx: Prisma.TransactionClient,
  contexto: ContextoPortafolio,
  ids: readonly string[],
  operacion: 'editar' | 'eliminar',
): Promise<FotoBloqueada[]> {
  // Todas las mutaciones bloquean las fotos en el mismo orden. La auditoría lee el estado
  // que realmente cambia y un lote concurrente que pierde una foto se revierte por completo.
  const fotos = await tx.$queryRaw<FotoBloqueada[]>`
    SELECT foto.id, foto."perfilBarberoId", foto.clave, foto.estilo, foto.descripcion
    FROM fotos_portafolio AS foto
    JOIN perfiles_barbero AS perfil
      ON perfil.id = foto."perfilBarberoId" AND perfil."barberiaId" = foto."barberiaId"
    JOIN membresias AS actor
      ON actor."barberiaId" = foto."barberiaId" AND actor."usuarioId" = ${contexto.usuarioId}::uuid
    WHERE foto."barberiaId" = ${contexto.barberiaId}::uuid
      AND foto.id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
      AND actor.estado = 'ACTIVO'
      AND (
        (actor.rol = 'BARBERO' AND actor.id = perfil."membresiaId")
        OR (actor.rol = 'PROPIETARIO' AND ${operacion === 'eliminar'})
      )
    ORDER BY foto.id
    FOR UPDATE OF foto`;
  if (fotos.length !== ids.length) throw noEncontrado();
  return fotos;
}

// D-106: el barbero dueño modifica solo los metadatos que envió.
export async function editarFoto(
  contexto: ContextoPortafolio,
  fotoIdRuta: string,
  entrada: EntradaEditarFotoPortafolio,
): Promise<FotoPortafolio> {
  const fotoId = normalizarUuid(fotoIdRuta);
  const actualizada = await baseDatos.$transaction(async (tx) => {
    const [foto] = await bloquearFotos(tx, contexto, [fotoId], 'editar');
    if (!foto) throw noEncontrado();

    const actualizada = await tx.fotoPortafolio.update({
      where: { id: foto.id, barberiaId: contexto.barberiaId },
      data: {
        estilo: entrada.estilo,
        descripcion: entrada.descripcion === '' ? null : entrada.descripcion,
      },
      select: seleccionFotoConConsentimiento,
    });
    await tx.registroAuditoria.create({
      data: {
        barberiaId: contexto.barberiaId,
        actorId: contexto.usuarioId,
        accion: 'PORTAFOLIO_FOTO_EDITADA',
        tipoEntidad: 'FotoPortafolio',
        entidadId: foto.id,
        antes: { estilo: foto.estilo, descripcion: foto.descripcion },
        despues: { estilo: actualizada.estilo, descripcion: actualizada.descripcion },
      },
    });
    return actualizada;
  }, OPCIONES_TRANSACCION);
  return serializarFotoConConsentimiento(actualizada);
}

// D-74, D-106: permisos y auditoría compartidos por DELETE y borrado múltiple.
export async function eliminarFotos(
  contexto: ContextoPortafolio,
  ids: readonly string[],
): Promise<void> {
  const eliminadas = await baseDatos.$transaction(async (tx) => {
    const fotos = await bloquearFotos(tx, contexto, ids, 'eliminar');
    await tx.fotoPortafolio.deleteMany({
      where: { id: { in: fotos.map(({ id }) => id) }, barberiaId: contexto.barberiaId },
    });
    await tx.registroAuditoria.createMany({
      data: fotos.map((foto) => ({
        barberiaId: contexto.barberiaId,
        actorId: contexto.usuarioId,
        accion: 'PORTAFOLIO_FOTO_ELIMINADA',
        tipoEntidad: 'FotoPortafolio',
        entidadId: foto.id,
        antes: { perfilBarberoId: foto.perfilBarberoId, estilo: foto.estilo, clave: foto.clave },
        despues: Prisma.JsonNull,
      })),
    });
    return fotos;
  }, OPCIONES_TRANSACCION);

  await Promise.all(eliminadas.map(({ clave }) => eliminarArchivoPortafolio(clave)));
}

export async function eliminarFoto(
  contexto: ContextoPortafolio,
  fotoIdRuta: string,
): Promise<void> {
  await eliminarFotos(contexto, [normalizarUuid(fotoIdRuta)]);
}
