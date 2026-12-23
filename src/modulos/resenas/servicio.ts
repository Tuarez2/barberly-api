// Logica de resenas y reportes (E4B.F, T8.15, D-57, RN-RES-A a RN-RES-C).
// Reglas clave:
// - Crear, editar y borrar bloquean la barberia (FOR UPDATE) antes de modificar la resena y
//   recalcular calificacionPromedio y totalResenas sobre oculta = false en la misma transaccion.
// - Nunca se registra el texto completo del comentario en logs (solo ids y calificacion).
import { baseDatos } from '../../compartido/base-datos';
import { esquemaUuid, formatearNombreCorto, type Resena } from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { esDuplicado, esReintentable } from '../../compartido/errores-base-datos';
import { ahora } from '../../compartido/reloj';
import { Prisma } from '../../generado/prisma/client';
import { avisarNuevaResena, avisarResenaReportada } from '../notificaciones/servicio';
import type {
  ConsultaResenas,
  EntradaCrearResena,
  EntradaEditarResena,
  EntradaReportarResena,
  ReporteResena,
  RespuestaResenas,
} from './esquemas';

export const DIAS_PLAZO_RESENA = 30;
export const DIAS_PLAZO_EDICION_RESENA = 7;
export const MS_PLAZO_RESENA = DIAS_PLAZO_RESENA * 24 * 60 * 60 * 1000;
export const MS_PLAZO_EDICION_RESENA = DIAS_PLAZO_EDICION_RESENA * 24 * 60 * 60 * 1000;
const REINTENTOS_TRANSACCION = 3;

const noEncontradaCita = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa cita');
const noEncontradaResena = () =>
  new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa reseña');
const noEncontradaBarberia = () =>
  new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa barbería');
const resenaYaExiste = () =>
  new ErrorNegocio('RESENA_YA_EXISTE', 409, 'Esta cita ya tiene una reseña registrada');

// RN-RES-C: "Mateo Vera" -> "Mateo V.", "Ana" -> "Ana", cuenta eliminada -> "Cliente de Barlis".
export function formatearAutorResena(cliente: { nombre: string; activo: boolean }): string {
  return formatearNombreCorto(cliente.nombre, cliente.activo);
}

// D-57, D-59: regla unica del servidor para saber si una cita completada admite resena ahora.
export function puedeResenarCita(
  estado: string,
  completadaEn: Date | null,
  tieneResena: boolean,
  instante: Date,
): boolean {
  if (estado !== 'COMPLETADA' || tieneResena || completadaEn === null) return false;
  return instante.getTime() <= completadaEn.getTime() + MS_PLAZO_RESENA;
}

export const SELECCION_RESENA = {
  id: true,
  citaId: true,
  clienteId: true,
  calificacion: true,
  comentario: true,
  creadoEn: true,
  actualizadoEn: true,
  cliente: { select: { nombre: true, activo: true } },
  perfilBarbero: { select: { id: true, nombreVisible: true } },
  cita: { select: { servicio: { select: { id: true, nombre: true } } } },
} satisfies Prisma.ResenaSelect;

export type FilaResena = Prisma.ResenaGetPayload<{ select: typeof SELECCION_RESENA }>;

export function aResena(fila: FilaResena, usuarioAutenticadoId: string | null): Resena {
  const esPropia = fila.clienteId === usuarioAutenticadoId;
  return {
    id: fila.id,
    citaId: fila.citaId,
    calificacion: fila.calificacion,
    comentario: fila.comentario,
    autor: formatearAutorResena(fila.cliente),
    barbero: {
      id: fila.perfilBarbero.id,
      nombreVisible: fila.perfilBarbero.nombreVisible,
    },
    servicio: {
      id: fila.cita.servicio.id,
      nombre: fila.cita.servicio.nombre,
    },
    esPropia,
    editableHastaEn: esPropia
      ? new Date(fila.creadoEn.getTime() + MS_PLAZO_EDICION_RESENA).toISOString()
      : null,
    creadoEn: fila.creadoEn.toISOString(),
    actualizadoEn: fila.actualizadoEn.toISOString(),
  };
}

function normalizarComentario(comentario: string | null | undefined): string | null {
  if (comentario === undefined || comentario === null) return null;
  const limpio = comentario.trim();
  return limpio.length === 0 ? null : limpio;
}

export async function recalcularCalificacionBarberia(
  tx: Prisma.TransactionClient,
  barberiaId: string,
): Promise<void> {
  const agregado = await tx.resena.aggregate({
    where: { barberiaId, oculta: false },
    _avg: { calificacion: true },
    _count: { _all: true },
  });
  const totalResenas = agregado._count._all;
  const promedio =
    totalResenas === 0 || agregado._avg.calificacion === null
      ? '0.00'
      : Number(agregado._avg.calificacion).toFixed(2);
  await tx.barberia.update({
    where: { id: barberiaId },
    data: {
      totalResenas,
      calificacionPromedio: new Prisma.Decimal(promedio),
    },
    select: { id: true },
  });
}

async function ejecutarConReintento<T>(
  trabajo: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let intento = 0; ; intento += 1) {
    try {
      return await baseDatos.$transaction(trabajo, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 10_000,
        timeout: 10_000,
      });
    } catch (error) {
      if (intento < REINTENTOS_TRANSACCION && esReintentable(error)) continue;
      throw error;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// POST /citas/:id/resena (E4B.F-01, RN-RES-A, D-57).
// Orden de validacion:
// (1) autenticacion (middleware), (2) :id UUID -> DATOS_INVALIDOS 422,
// (3) cita existe y clienteId === usuarioId -> NO_ENCONTRADO 404,
// (4) estado === COMPLETADA -> TRANSICION_INVALIDA 409,
// (5) ya tiene resena -> RESENA_YA_EXISTE 409,
// (6) ahora <= completadaEn + 30 dias -> PLAZO_RESENA_VENCIDO 409.
export async function crearResena(
  usuarioId: string,
  citaIdParam: string,
  entrada: EntradaCrearResena,
): Promise<Resena> {
  const idValidado = esquemaUuid.safeParse(citaIdParam);
  if (!idValidado.success) {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'El identificador de la cita no es válido', [
      { campo: 'id', mensaje: 'El identificador de la cita debe ser un UUID' },
    ]);
  }
  const citaId = idValidado.data.toLowerCase();

  // Busqueda previa para conocer barberiaId y bloquear primero la fila de la barberia (FOR UPDATE).
  const previa = await baseDatos.cita.findFirst({
    where: { id: citaId, clienteId: usuarioId },
    select: { barberiaId: true },
  });
  if (!previa) throw noEncontradaCita();

  const comentario = normalizarComentario(entrada.comentario);

  const resena = await ejecutarConReintento(async (tx) => {
    await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${previa.barberiaId}::uuid FOR UPDATE`;

    const cita = await tx.cita.findFirst({
      where: { id: citaId, clienteId: usuarioId },
      select: {
        id: true,
        barberiaId: true,
        perfilBarberoId: true,
        estado: true,
        completadaEn: true,
        resena: { select: { id: true } },
      },
    });
    if (!cita) throw noEncontradaCita();
    if (cita.estado !== 'COMPLETADA') {
      throw new ErrorNegocio('TRANSICION_INVALIDA', 409, 'Solo puedes reseñar una cita completada');
    }
    if (cita.resena) throw resenaYaExiste();

    const instante = ahora();
    if (
      cita.completadaEn === null ||
      instante.getTime() > cita.completadaEn.getTime() + MS_PLAZO_RESENA
    ) {
      throw new ErrorNegocio(
        'PLAZO_RESENA_VENCIDO',
        409,
        'Pasaron más de 30 días desde tu visita y ya no admite reseña',
      );
    }

    let creada: FilaResena;
    try {
      creada = await tx.resena.create({
        data: {
          citaId: cita.id,
          barberiaId: cita.barberiaId,
          clienteId: usuarioId,
          perfilBarberoId: cita.perfilBarberoId,
          calificacion: entrada.calificacion,
          comentario,
          creadoEn: instante,
        },
        select: SELECCION_RESENA,
      });
    } catch (error) {
      if (esDuplicado(error)) throw resenaYaExiste();
      throw error;
    }

    await recalcularCalificacionBarberia(tx, cita.barberiaId);

    // Auditoria sin texto completo del comentario (solo ids, calificacion y flag).
    await tx.registroAuditoria.create({
      data: {
        barberiaId: cita.barberiaId,
        actorId: usuarioId,
        accion: 'CREAR_RESENA',
        tipoEntidad: 'Resena',
        entidadId: creada.id,
        antes: Prisma.JsonNull,
        despues: {
          citaId: cita.id,
          calificacion: creada.calificacion,
          conComentario: creada.comentario !== null,
        },
      },
    });

    return aResena(creada, usuarioId);
  });

  // D-84: aviso en la bandeja del panel del propietario tras el commit (sin push ni comentario).
  avisarNuevaResena({
    barberiaId: previa.barberiaId,
    resenaId: resena.id,
    clienteId: usuarioId,
    calificacion: resena.calificacion,
    autorCorto: resena.autor,
    nombreBarbero: resena.barbero.nombreVisible,
  });

  return resena;
}

// ---------------------------------------------------------------------------------------------
// PATCH /resenas/:id (E4B.F-02, RN-RES-B, D-57).
export async function editarResena(
  usuarioId: string,
  resenaIdParam: string,
  entrada: EntradaEditarResena,
): Promise<Resena> {
  const idValidado = esquemaUuid.safeParse(resenaIdParam);
  if (!idValidado.success) throw noEncontradaResena();
  const resenaId = idValidado.data.toLowerCase();

  const previa = await baseDatos.resena.findFirst({
    where: { id: resenaId, clienteId: usuarioId, oculta: false },
    select: { barberiaId: true },
  });
  if (!previa) throw noEncontradaResena();

  return ejecutarConReintento(async (tx) => {
    await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${previa.barberiaId}::uuid FOR UPDATE`;

    const actual = await tx.resena.findFirst({
      where: { id: resenaId, clienteId: usuarioId, oculta: false },
      select: {
        id: true,
        barberiaId: true,
        calificacion: true,
        comentario: true,
        creadoEn: true,
      },
    });
    if (!actual) throw noEncontradaResena();

    const instante = ahora();
    if (instante.getTime() > actual.creadoEn.getTime() + MS_PLAZO_EDICION_RESENA) {
      throw new ErrorNegocio(
        'PLAZO_EDICION_RESENA_VENCIDO',
        409,
        'Pasaron más de 7 días desde que creaste tu reseña y ya no se puede editar',
      );
    }

    const actualizada = await tx.resena.update({
      where: { id: actual.id },
      data: {
        ...(entrada.calificacion !== undefined ? { calificacion: entrada.calificacion } : {}),
        ...(entrada.comentario !== undefined
          ? { comentario: normalizarComentario(entrada.comentario) }
          : {}),
      },
      select: SELECCION_RESENA,
    });

    await recalcularCalificacionBarberia(tx, actual.barberiaId);

    await tx.registroAuditoria.create({
      data: {
        barberiaId: actual.barberiaId,
        actorId: usuarioId,
        accion: 'EDITAR_RESENA',
        tipoEntidad: 'Resena',
        entidadId: actual.id,
        antes: { calificacion: actual.calificacion, conComentario: actual.comentario !== null },
        despues: {
          calificacion: actualizada.calificacion,
          conComentario: actualizada.comentario !== null,
        },
      },
    });

    return aResena(actualizada, usuarioId);
  });
}

// ---------------------------------------------------------------------------------------------
// DELETE /resenas/:id (E4B.F-02, RN-RES-B, D-57): sin limite de dias; borrado fisico en cascada.
export async function eliminarResena(usuarioId: string, resenaIdParam: string): Promise<void> {
  const idValidado = esquemaUuid.safeParse(resenaIdParam);
  if (!idValidado.success) throw noEncontradaResena();
  const resenaId = idValidado.data.toLowerCase();

  const previa = await baseDatos.resena.findFirst({
    where: { id: resenaId, clienteId: usuarioId },
    select: { barberiaId: true },
  });
  if (!previa) throw noEncontradaResena();

  await ejecutarConReintento(async (tx) => {
    await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${previa.barberiaId}::uuid FOR UPDATE`;

    const actual = await tx.resena.findFirst({
      where: { id: resenaId, clienteId: usuarioId },
      select: { id: true, citaId: true, barberiaId: true, calificacion: true },
    });
    if (!actual) throw noEncontradaResena();

    await tx.resena.delete({ where: { id: actual.id } });
    await recalcularCalificacionBarberia(tx, actual.barberiaId);

    await tx.registroAuditoria.create({
      data: {
        barberiaId: actual.barberiaId,
        actorId: usuarioId,
        accion: 'ELIMINAR_RESENA',
        tipoEntidad: 'Resena',
        entidadId: actual.id,
        antes: { citaId: actual.citaId, calificacion: actual.calificacion },
        despues: Prisma.JsonNull,
      },
    });
  });
}

// ---------------------------------------------------------------------------------------------
// GET /barberias/:id/resenas (E4B.F-04, RN-RES-C, D-32, D-57).
export async function listarResenasBarberia(
  usuarioId: string | null,
  barberiaIdParam: string,
  consulta: ConsultaResenas,
): Promise<RespuestaResenas> {
  const idValidado = esquemaUuid.safeParse(barberiaIdParam);
  if (!idValidado.success) throw noEncontradaBarberia();
  const barberiaId = idValidado.data.toLowerCase();

  const barberia = await baseDatos.barberia.findFirst({
    where: {
      id: barberiaId,
      // D-115: sin sesion solo las publicas; sin usuarioId no se agrega la rama de membresia
      // (con undefined Prisma ignoraria el filtro y abriria barberias sin publicar).
      OR: [
        { activo: true, publicada: true },
        ...(usuarioId === null
          ? []
          : [{ membresias: { some: { usuarioId, estado: 'ACTIVO' as const } } }]),
      ],
    },
    select: { id: true, calificacionPromedio: true, totalResenas: true },
  });
  if (!barberia) throw noEncontradaBarberia();

  const whereBase: Prisma.ResenaWhereInput = { barberiaId: barberia.id, oculta: false };
  const whereFiltrado: Prisma.ResenaWhereInput = {
    ...whereBase,
    ...(consulta.barberoId ? { perfilBarberoId: consulta.barberoId.toLowerCase() } : {}),
    ...(consulta.calificacion !== undefined ? { calificacion: consulta.calificacion } : {}),
  };

  const [total, filas, porCalificacion, porBarberoCrudo] = await Promise.all([
    baseDatos.resena.count({ where: whereFiltrado }),
    baseDatos.resena.findMany({
      where: whereFiltrado,
      orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }],
      skip: (consulta.pagina - 1) * consulta.limite,
      take: consulta.limite,
      select: SELECCION_RESENA,
    }),
    baseDatos.resena.groupBy({
      by: ['calificacion'],
      where: whereBase,
      _count: { _all: true },
    }),
    baseDatos.resena.groupBy({
      by: ['perfilBarberoId'],
      where: whereBase,
      _sum: { calificacion: true },
      _count: { _all: true },
    }),
  ]);

  const distribucion = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  for (const grupo of porCalificacion) {
    const clave = String(grupo.calificacion);
    if (clave === '1' || clave === '2' || clave === '3' || clave === '4' || clave === '5') {
      distribucion[clave] = grupo._count._all;
    }
  }

  let porBarbero: {
    barberoId: string;
    nombreVisible: string;
    promedio: string;
    total: number;
  }[] = [];

  if (porBarberoCrudo.length > 0) {
    const idsBarberos = porBarberoCrudo.map((fila) => fila.perfilBarberoId);
    const perfiles = await baseDatos.perfilBarbero.findMany({
      where: { barberiaId: barberia.id, id: { in: idsBarberos } },
      select: { id: true, nombreVisible: true },
    });
    const nombres = new Map(perfiles.map((p) => [p.id, p.nombreVisible]));

    porBarbero = porBarberoCrudo
      .map((fila) => {
        const suma = fila._sum.calificacion ?? 0;
        const conteo = fila._count._all;
        const promedioDecimal =
          conteo > 0
            ? new Prisma.Decimal(suma).div(conteo).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
            : new Prisma.Decimal(0);
        return {
          barberoId: fila.perfilBarberoId,
          nombreVisible: nombres.get(fila.perfilBarberoId) ?? 'Barbero',
          promedio: promedioDecimal.toFixed(2),
          promedioDecimal,
          total: conteo,
        };
      })
      .sort(
        (a, b) =>
          b.total - a.total ||
          b.promedioDecimal.comparedTo(a.promedioDecimal) ||
          a.nombreVisible.localeCompare(b.nombreVisible, 'es'),
      )
      .map(({ promedioDecimal: _descartar, ...item }) => item);
  }

  return {
    datos: filas.map((fila) => aResena(fila, usuarioId)),
    meta: {
      pagina: consulta.pagina,
      limite: consulta.limite,
      total,
      promedio: barberia.calificacionPromedio.toFixed(2),
      totalResenas: barberia.totalResenas,
      distribucion,
      porBarbero,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// POST /barberias/:id/resenas/:resenaId/reportar (E4B.F-06, RN-RES-C, D-18, D-57).
export async function reportarResena(
  usuarioId: string,
  barberiaId: string,
  resenaIdParam: string,
  entrada: EntradaReportarResena,
): Promise<ReporteResena> {
  const idValidado = esquemaUuid.safeParse(resenaIdParam);
  if (!idValidado.success) throw noEncontradaResena();
  const resenaId = idValidado.data.toLowerCase();

  const resultado = await baseDatos.$transaction(async (tx) => {
    const resena = await tx.resena.findFirst({
      where: { id: resenaId, barberiaId },
      select: { id: true, barberiaId: true },
    });
    if (!resena) throw noEncontradaResena();

    let reporte: {
      id: string;
      resenaId: string;
      motivo: string;
      estado: ReporteResena['estado'];
      creadoEn: Date;
    };
    try {
      reporte = await tx.reporteResena.create({
        data: {
          resenaId: resena.id,
          barberiaId,
          reportadoPorId: usuarioId,
          motivo: entrada.motivo,
          estado: 'PENDIENTE',
          creadoEn: ahora(),
        },
        select: { id: true, resenaId: true, motivo: true, estado: true, creadoEn: true },
      });
    } catch (error) {
      if (esDuplicado(error)) {
        throw new ErrorNegocio('RESENA_YA_REPORTADA', 409, 'Ya reportaste esta reseña');
      }
      throw error;
    }

    await tx.registroAuditoria.create({
      data: {
        barberiaId,
        actorId: usuarioId,
        accion: 'REPORTAR_RESENA',
        tipoEntidad: 'ReporteResena',
        entidadId: reporte.id,
        antes: Prisma.JsonNull,
        despues: { resenaId: resena.id, estado: reporte.estado },
      },
    });

    return {
      id: reporte.id,
      resenaId: reporte.resenaId,
      motivo: reporte.motivo,
      estado: reporte.estado,
      creadoEn: reporte.creadoEn.toISOString(),
    };
  });

  // D-84, RN-NOT-B: avisa solo a los demas propietarios ACTIVO de la barberia (sin push).
  avisarResenaReportada({
    barberiaId,
    resenaId: resultado.resenaId,
    reporteId: resultado.id,
    actorId: usuarioId,
  });

  return resultado;
}
