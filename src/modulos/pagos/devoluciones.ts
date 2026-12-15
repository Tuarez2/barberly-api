import { DateTime } from 'luxon';

import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import {
  esquemaEventoDevolucion,
  esquemaPoliticaAnticipo,
  type ConsultaDevoluciones,
  type Devolucion,
  type EntradaMarcarDevolucion,
  type EntradaResponderDevolucion,
} from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { pasarelaActual } from '../../compartido/pasarelas';
import { descifrar } from '../../compartido/pasarelas/cuentas';
import { registro } from '../../compartido/registro';
import { ahora } from '../../compartido/reloj';
import type { Prisma } from '../../generado/prisma/client';

const ZONA = 'America/Guayaquil';
const VENTANA_REVERSO_MS = 5 * 60_000;
const REINTENTO_REVERSO_MS = 30_000;
const transaccion = { timeout: 12_000, maxWait: 10_000 };

export function venceDevolucion(solicitud: Date): Date {
  let dia = DateTime.fromJSDate(solicitud, { zone: ZONA });
  for (let habiles = 0; habiles < 5;) {
    dia = dia.plus({ days: 1 });
    if (dia.weekday <= 5) habiles += 1;
  }
  return dia.endOf('day').toJSDate();
}

function venceRespuesta(marcada: Date): Date {
  return DateTime.fromJSDate(marcada, { zone: ZONA }).plus({ days: 7 }).toJSDate();
}

export async function bloquearPausaAnticipo(tx: Prisma.TransactionClient, barberiaId: string) {
  await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${barberiaId}::uuid FOR NO KEY UPDATE`;
}

export async function anticipoPausadoPorDevoluciones(
  cliente: Pick<Prisma.TransactionClient, 'pago'>,
  barberiaId: string,
  instante: Date,
) {
  return Boolean(
    await cliente.pago.findFirst({
      where: {
        barberiaId,
        tipo: 'ANTICIPO',
        OR: [
          { devolucionEstado: 'RECLAMADA' },
          {
            devolucionEstado: { in: ['EN_REVERSO', 'PENDIENTE'] },
            devolucionVenceEn: { lt: instante },
          },
        ],
      },
      select: { id: true },
    }),
  );
}

type IdentidadPago = { id: string; citaId: string; barberiaId: string; devolucionVersion: number };

async function auditar(
  tx: Prisma.TransactionClient,
  pago: IdentidadPago,
  estado: Devolucion['estado'],
  fecha: Date,
  opciones: {
    actorId?: string;
    comprobante?: string;
    cierreAutomatico?: boolean;
  } = {},
) {
  const { actorId, ...evidencia } = opciones;
  await tx.registroAuditoria.create({
    data: {
      barberiaId: pago.barberiaId,
      entidadId: pago.id,
      tipoEntidad: 'Pago',
      actorId,
      accion: estado === 'REVERTIDA' ? 'ANTICIPO_REEMBOLSADO' : 'DEVOLUCION_ANTICIPO',
      creadoEn: fecha,
      despues: {
        citaId: pago.citaId,
        version: pago.devolucionVersion,
        estado,
        fecha: fecha.toISOString(),
        ...evidencia,
      },
    },
  });
}

const avisos = {
  pendiente: {
    titulo: 'Reembolso pendiente',
    cuerpo: 'Devuelve el anticipo completo y registra el comprobante dentro del plazo.',
  },
  recordatorio: {
    titulo: 'Se acerca el plazo de un reembolso',
    cuerpo: 'Revisa tus devoluciones y registra el comprobante antes de que venza el plazo.',
  },
  vencida: {
    titulo: 'Anticipo pausado por una devolución vencida',
    cuerpo: 'Registra los comprobantes pendientes para volver a pedir anticipos.',
  },
  reclamada: {
    titulo: 'Anticipo pausado por un reembolso reclamado',
    cuerpo:
      'El cliente indicó que no recibió el reembolso. Revisa el caso y registra un comprobante nuevo.',
  },
};

async function avisar(
  tx: Prisma.TransactionClient,
  pago: IdentidadPago,
  aviso: keyof typeof avisos,
  instante: Date,
) {
  const propietarios = await tx.membresia.findMany({
    where: { barberiaId: pago.barberiaId, rol: 'PROPIETARIO', estado: 'ACTIVO' },
    select: { usuarioId: true },
  });
  if (propietarios.length === 0) return;
  await tx.notificacion.createMany({
    data: propietarios.map(({ usuarioId }) => ({
      usuarioId,
      barberiaId: pago.barberiaId,
      tipo: 'DEVOLUCION_ANTICIPO',
      ...avisos[aviso],
      datos: { tipo: 'DEVOLUCION_ANTICIPO', barberiaId: pago.barberiaId },
      creadoEn: instante,
    })),
  });
}

// Llamar con la fila de la cita bloqueada. El caso y la transición de la cita comparten commit.
export async function solicitarDevolucion(
  tx: Prisma.TransactionClient,
  citaId: string,
  barberiaId: string,
  instante: Date,
  aprobadoTarde = false,
) {
  const pago = await tx.pago.findFirst({
    where: {
      citaId,
      barberiaId,
      tipo: 'ANTICIPO',
      devolucionEstado: null,
      estado: aprobadoTarde ? 'PENDIENTE' : 'APROBADO',
    },
    select: { id: true },
  });
  if (!pago) return null;
  const caso = await tx.pago.update({
    where: { id: pago.id },
    data: {
      reembolsoPendienteEn: instante,
      devolucionEstado: 'EN_REVERSO',
      devolucionVenceEn: venceDevolucion(instante),
      devolucionVersion: { increment: 1 },
    },
  });
  await auditar(tx, caso, 'EN_REVERSO', instante);
  return caso.id;
}

async function bloquearPago(tx: Prisma.TransactionClient, id: string, barberiaId: string) {
  await tx.$queryRaw`SELECT id FROM pagos
    WHERE id = ${id}::uuid AND "barberiaId" = ${barberiaId}::uuid FOR UPDATE`;
}

async function intentarReverso(id: string, barberiaId: string) {
  await baseDatos.$transaction(async (tx) => {
    await bloquearPago(tx, id, barberiaId);
    const pago = await tx.pago.findFirst({
      where: { id, barberiaId, tipo: 'ANTICIPO', devolucionEstado: 'EN_REVERSO' },
      include: { cuentaPagos: true },
    });
    if (!pago) return;
    const instante = ahora();
    const hoy = DateTime.fromJSDate(instante, { zone: ZONA });
    const cuenta = pago.cuentaPagos;
    let revertido = false;
    if (
      cuenta &&
      cuenta.proveedor === configuracion.PASARELA_PAGOS &&
      pago.referenciaPasarela &&
      pago.anticipoCobradoEn &&
      hoy.hasSame(DateTime.fromJSDate(pago.anticipoCobradoEn, { zone: ZONA }), 'day') &&
      pago.reembolsoPendienteEn &&
      instante.getTime() - pago.reembolsoPendienteEn.getTime() < VENTANA_REVERSO_MS
    ) {
      let credenciales;
      try {
        credenciales = descifrar(cuenta);
      } catch {
        // Sin acceso a la cuenta original el caso pasa al flujo manual.
      }
      if (credenciales) {
        try {
          revertido = await pasarelaActual().devolver({
            referencia: pago.referenciaPasarela,
            monto: pago.monto.toFixed(2),
            cuenta: credenciales,
          });
        } catch {
          // El trabajo de vencimiento reintenta por la misma referencia dentro de la ventana.
          return;
        }
      }
    }
    const estado = revertido ? 'REVERTIDA' : 'PENDIENTE';
    const caso = await tx.pago.update({
      where: { id },
      data: {
        estado: revertido ? 'REEMBOLSADO' : pago.estado,
        devolucionEstado: estado,
        devolucionVersion: { increment: 1 },
        ...(revertido ? { reembolsoPendienteEn: null } : {}),
      },
    });
    const fecha = ahora();
    await auditar(tx, caso, estado, fecha);
    if (!revertido) await avisar(tx, caso, 'pendiente', fecha);
  }, transaccion);
}

// La cita y la obligación ya están confirmadas. Un error de persistencia se recupera en la tarea.
export async function procesarReversoPendiente(id: string, barberiaId: string) {
  try {
    await intentarReverso(id, barberiaId);
  } catch {
    registro.error({ pagoId: id, barberiaId }, 'No se pudo procesar el reverso pendiente');
  }
}

const seleccionCaso = {
  id: true,
  citaId: true,
  barberiaId: true,
  monto: true,
  anticipoCobradoEn: true,
  devolucionEstado: true,
  devolucionVenceEn: true,
  devolucionMarcadaEn: true,
  devolucionVersion: true,
  cita: {
    select: { iniciaEn: true, canceladaEn: true, politicaAnticipo: true, anticipoAceptadoEn: true },
  },
} satisfies Prisma.PagoSelect;

type Caso = Prisma.PagoGetPayload<{ select: typeof seleccionCaso }>;
type Eventos = Map<string, { accion: string; despues: Prisma.JsonValue }[]>;

async function eventosPorPago(
  cliente: Pick<Prisma.TransactionClient, 'registroAuditoria'>,
  barberiaId: string,
  ids: string[],
): Promise<Eventos> {
  const eventos: Eventos = new Map();
  if (ids.length === 0) return eventos;
  const filas = await cliente.registroAuditoria.findMany({
    where: {
      barberiaId,
      entidadId: { in: ids },
      tipoEntidad: 'Pago',
      accion: { in: ['POLITICA_ANTICIPO_ACEPTADA', 'DEVOLUCION_ANTICIPO', 'ANTICIPO_REEMBOLSADO'] },
    },
    select: { entidadId: true, accion: true, despues: true },
  });
  for (const fila of filas) {
    if (!fila.entidadId) continue;
    const previas = eventos.get(fila.entidadId) ?? [];
    previas.push(fila);
    eventos.set(fila.entidadId, previas);
  }
  return eventos;
}

function aCaso(pago: Caso, eventos: Eventos, instante: Date): Devolucion {
  const filas = eventos.get(pago.id) ?? [];
  const politicaOriginal = filas.find(
    (fila) => fila.accion === 'POLITICA_ANTICIPO_ACEPTADA',
  )?.despues;
  const politica = esquemaPoliticaAnticipo.safeParse(
    politicaOriginal && typeof politicaOriginal === 'object' && 'politica' in politicaOriginal
      ? politicaOriginal.politica
      : pago.cita.politicaAnticipo,
  );
  const estado = pago.devolucionEstado!;
  const vencida =
    (estado === 'EN_REVERSO' || estado === 'PENDIENTE') &&
    pago.devolucionVenceEn &&
    pago.devolucionVenceEn < instante;
  return {
    id: pago.id,
    citaId: pago.citaId,
    iniciaEn: pago.cita.iniciaEn.toISOString(),
    canceladaEn: pago.cita.canceladaEn?.toISOString() ?? null,
    monto: pago.monto.toFixed(2),
    estado: vencida ? 'VENCIDA' : estado,
    version: pago.devolucionVersion,
    cobradoEn: pago.anticipoCobradoEn?.toISOString() ?? null,
    venceEn: estado === 'REVERTIDA' ? null : (pago.devolucionVenceEn?.toISOString() ?? null),
    responderHastaEn:
      estado === 'MARCADA' && pago.devolucionMarcadaEn
        ? venceRespuesta(pago.devolucionMarcadaEn).toISOString()
        : null,
    politica: pago.cita.anticipoAceptadoEn && politica.success ? politica.data : null,
    aceptadaEn: pago.cita.anticipoAceptadoEn?.toISOString() ?? null,
    historial: filas
      .flatMap((fila) => {
        const evento = esquemaEventoDevolucion.safeParse(fila.despues);
        return evento.success && evento.data.version <= pago.devolucionVersion ? [evento.data] : [];
      })
      .sort((a, b) => a.version - b.version),
  };
}

const noEncontrado = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa devolución');
const transicionInvalida = () =>
  new ErrorNegocio('TRANSICION_INVALIDA', 409, 'Recarga la devolución antes de continuar');

export async function listarDevoluciones(barberiaId: string, consulta: ConsultaDevoluciones) {
  const instante = ahora();
  const where: Prisma.PagoWhereInput = {
    barberiaId,
    tipo: 'ANTICIPO',
    devolucionEstado:
      consulta.abiertas === 'true'
        ? { in: ['EN_REVERSO', 'PENDIENTE', 'RECLAMADA', 'MARCADA'] }
        : { in: ['RECIBIDA', 'REVERTIDA'] },
  };
  const [filas, total, anticipoPausado] = await Promise.all([
    baseDatos.pago.findMany({
      where,
      select: seleccionCaso,
      orderBy: [{ devolucionVenceEn: 'asc' }, { id: 'asc' }],
      skip: (consulta.pagina - 1) * consulta.limite,
      take: consulta.limite,
    }),
    baseDatos.pago.count({ where }),
    anticipoPausadoPorDevoluciones(baseDatos, barberiaId, instante),
  ]);
  const eventos = await eventosPorPago(
    baseDatos,
    barberiaId,
    filas.map((fila) => fila.id),
  );
  return {
    datos: { casos: filas.map((fila) => aCaso(fila, eventos, instante)), anticipoPausado },
    meta: { total },
  };
}

async function citaDelCliente(clienteId: string, citaId: string) {
  const cita = await baseDatos.cita.findFirst({
    where: { id: citaId, clienteId },
    select: { barberiaId: true },
  });
  if (!cita) throw noEncontrado();
  return cita;
}

export async function consultarDevolucion(clienteId: string, citaId: string) {
  const { barberiaId } = await citaDelCliente(clienteId, citaId);
  const pago = await baseDatos.pago.findFirst({
    where: { barberiaId, citaId, tipo: 'ANTICIPO', devolucionEstado: { not: null } },
    select: seleccionCaso,
  });
  return pago ? aCaso(pago, await eventosPorPago(baseDatos, barberiaId, [pago.id]), ahora()) : null;
}

export async function marcarDevolucion(
  barberiaId: string,
  id: string,
  actorId: string,
  entrada: EntradaMarcarDevolucion,
) {
  return baseDatos.$transaction(async (tx) => {
    await bloquearPausaAnticipo(tx, barberiaId);
    await bloquearPago(tx, id, barberiaId);
    const pago = await tx.pago.findFirst({
      where: { id, barberiaId, tipo: 'ANTICIPO', devolucionEstado: { not: null } },
      select: seleccionCaso,
    });
    if (!pago) throw noEncontrado();
    const eventos = await eventosPorPago(tx, barberiaId, [id]);
    const instante = ahora();
    const caso = aCaso(pago, eventos, instante);
    if (
      pago.devolucionVersion !== entrada.version ||
      !['PENDIENTE', 'VENCIDA', 'RECLAMADA'].includes(caso.estado) ||
      caso.historial.some((evento) => evento.comprobante === entrada.comprobante)
    ) {
      throw transicionInvalida();
    }
    let incrementoVersion = 1;
    if (
      caso.estado === 'VENCIDA' &&
      pago.devolucionVenceEn &&
      !caso.historial.some((evento) => evento.estado === 'VENCIDA')
    ) {
      await auditar(
        tx,
        { ...pago, devolucionVersion: pago.devolucionVersion + 1 },
        'VENCIDA',
        new Date(pago.devolucionVenceEn.getTime() + 1),
      );
      incrementoVersion += 1;
    }
    const actual = await tx.pago.update({
      where: { id },
      data: {
        estado: 'REEMBOLSADO',
        devolucionEstado: 'MARCADA',
        devolucionMarcadaEn: instante,
        devolucionVersion: { increment: incrementoVersion },
      },
      select: seleccionCaso,
    });
    await auditar(tx, actual, 'MARCADA', instante, { actorId, comprobante: entrada.comprobante });
    return aCaso(actual, await eventosPorPago(tx, barberiaId, [id]), instante);
  }, transaccion);
}

export async function responderDevolucion(
  clienteId: string,
  citaId: string,
  entrada: EntradaResponderDevolucion,
) {
  const { barberiaId } = await citaDelCliente(clienteId, citaId);
  return baseDatos.$transaction(async (tx) => {
    await bloquearPausaAnticipo(tx, barberiaId);
    const identidad = await tx.pago.findFirst({
      where: {
        barberiaId,
        citaId,
        tipo: 'ANTICIPO',
        devolucionEstado: { not: null },
        cita: { clienteId },
      },
      select: { id: true },
    });
    if (!identidad) throw noEncontrado();
    const { id } = identidad;
    await bloquearPago(tx, id, barberiaId);
    const pago = await tx.pago.findFirst({
      where: { id, barberiaId, cita: { clienteId } },
      select: seleccionCaso,
    });
    if (!pago) throw noEncontrado();
    const instante = ahora();
    if (
      pago.devolucionEstado !== 'MARCADA' ||
      pago.devolucionVersion !== entrada.version ||
      !pago.devolucionMarcadaEn ||
      venceRespuesta(pago.devolucionMarcadaEn) <= instante
    ) {
      throw transicionInvalida();
    }
    const estado = entrada.recibido ? 'RECIBIDA' : 'RECLAMADA';
    const actual = await tx.pago.update({
      where: { id },
      data: { devolucionEstado: estado, devolucionVersion: { increment: 1 } },
      select: seleccionCaso,
    });
    await auditar(tx, actual, estado, instante, { actorId: clienteId });
    if (!entrada.recibido) await avisar(tx, actual, 'reclamada', instante);
    return aCaso(actual, await eventosPorPago(tx, barberiaId, [id]), instante);
  }, transaccion);
}

async function revisarCaso(id: string, barberiaId: string, instante: Date) {
  await baseDatos.$transaction(async (tx) => {
    await bloquearPago(tx, id, barberiaId);
    const pago = await tx.pago.findFirst({
      where: { id, barberiaId, tipo: 'ANTICIPO' },
    });
    if (!pago) return;
    if (
      pago.devolucionEstado === 'MARCADA' &&
      pago.devolucionMarcadaEn &&
      venceRespuesta(pago.devolucionMarcadaEn) <= instante
    ) {
      const actual = await tx.pago.update({
        where: { id },
        data: { devolucionEstado: 'RECIBIDA', devolucionVersion: { increment: 1 } },
      });
      await auditar(tx, actual, 'RECIBIDA', instante, { cierreAutomatico: true });
    }
    if (pago.devolucionEstado !== 'PENDIENTE' || !pago.devolucionVenceEn) return;
    if (pago.devolucionVenceEn < instante && !pago.devolucionVencidaAvisadaEn) {
      const actual = await tx.pago.update({
        where: { id },
        data: { devolucionVencidaAvisadaEn: instante, devolucionVersion: { increment: 1 } },
      });
      await auditar(tx, actual, 'VENCIDA', new Date(pago.devolucionVenceEn.getTime() + 1));
      await avisar(tx, actual, 'vencida', instante);
    } else if (
      pago.devolucionVenceEn >= instante &&
      !pago.devolucionRecordadaEn &&
      pago.devolucionVenceEn.getTime() - instante.getTime() <= 86_400_000
    ) {
      await tx.pago.update({ where: { id }, data: { devolucionRecordadaEn: instante } });
      await avisar(tx, pago, 'recordatorio', instante);
    }
  }, transaccion);
}

export async function revisarDevoluciones(instante: Date) {
  const revisar: Prisma.PagoWhereInput[] = [
    {
      devolucionEstado: 'MARCADA',
      devolucionMarcadaEn: { lte: new Date(instante.getTime() - 7 * 86_400_000) },
    },
    {
      devolucionEstado: 'PENDIENTE',
      devolucionVenceEn: { lt: instante },
      devolucionVencidaAvisadaEn: null,
    },
    {
      devolucionEstado: 'PENDIENTE',
      devolucionRecordadaEn: null,
      devolucionVenceEn: { gte: instante, lte: new Date(instante.getTime() + 86_400_000) },
    },
  ];
  const [reversos, casos] = await Promise.all([
    baseDatos.pago.findMany({
      where: {
        devolucionEstado: 'EN_REVERSO',
        reembolsoPendienteEn: { lte: new Date(instante.getTime() - REINTENTO_REVERSO_MS) },
      },
      select: { id: true, barberiaId: true },
      orderBy: { reembolsoPendienteEn: 'asc' },
      take: 10,
    }),
    baseDatos.pago.findMany({
      where: { OR: revisar },
      select: { id: true, barberiaId: true },
      orderBy: [{ devolucionVenceEn: 'asc' }, { id: 'asc' }],
      take: 50,
    }),
  ]);
  for (const pago of reversos) await procesarReversoPendiente(pago.id, pago.barberiaId);
  for (const pago of casos) await revisarCaso(pago.id, pago.barberiaId, instante);
}
