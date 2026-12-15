import { DateTime } from 'luxon';

import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import {
  FUNCIONALIDADES_PLAN,
  type EntradaPagoSuscripcion,
  type Suscripcion,
} from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { firmarAviso, verificarFirma } from '../../compartido/pasarelas';
import { perfilesQueAtienden } from '../../compartido/plan';
import { recalcularPublicada } from '../../compartido/publicacion';
import { ahora } from '../../compartido/reloj';
import {
  agregarDias,
  agregarMes,
  estadoSuscripcion,
  limiteBarberos,
  MS_DIA,
  planEfectivo,
} from '../../compartido/suscripcion';
import type { PlanSuscripcion, Prisma } from '../../generado/prisma/client';

const noEncontrado = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa suscripción');
const invalido = (mensaje: string) => new ErrorNegocio('DATOS_INVALIDOS', 422, mensaje);
const sinPago = () =>
  new ErrorNegocio('ANTICIPO_NO_DISPONIBLE', 409, 'El pago de prueba no está disponible');
const estadoInvalido = () =>
  new ErrorNegocio('TRANSICION_INVALIDA', 409, 'La suscripción cambió. Actualiza el panel');

type DatosSuscripcion = Prisma.SuscripcionGetPayload<{
  include: {
    barberia: {
      select: { zonaHoraria: true; alcanceAnticipo: true; activo: true };
    };
  };
}>;
type Cliente = Pick<Prisma.TransactionClient, 'suscripcion' | 'perfilBarbero' | 'cita'>;
const barberia = { select: { zonaHoraria: true, alcanceAnticipo: true, activo: true } } as const;
type Auditor = { actorId?: string; operador?: string; motivo?: string };
type Activacion = { plan: PlanSuscripcion; perfilesActivos?: readonly string[] };

async function leer(cliente: Cliente, barberiaId: string) {
  const fila = await cliente.suscripcion.findUnique({
    where: { barberiaId },
    include: { barberia },
  });
  if (!fila?.barberia.activo) throw noEncontrado();
  return fila;
}

async function bloquear(tx: Prisma.TransactionClient, barberiaId: string) {
  await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${barberiaId}::uuid FOR NO KEY UPDATE`;
}

function precios() {
  return {
    BASICO: configuracion.SUSCRIPCION_PRECIO_BASICO ?? null,
    PRO: configuracion.SUSCRIPCION_PRECIO_PRO ?? null,
  };
}

function pagoSimulado() {
  return (
    configuracion.PASARELA_PAGOS === 'simulada' &&
    configuracion.NODE_ENV !== 'production' &&
    (configuracion.NODE_ENV === 'test' || Boolean(configuracion.PAGOS_SECRETO_WEBHOOK))
  );
}

function perfiles(cliente: Cliente, barberiaId: string) {
  return cliente.perfilBarbero.findMany({
    where: perfilesQueAtienden(barberiaId),
    orderBy: [{ nombreVisible: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      nombreVisible: true,
      membresiaId: true,
      membresia: { select: { rol: true } },
    },
  });
}

export async function consultarSuscripcion(barberiaId: string): Promise<Suscripcion> {
  const instante = ahora();
  const fila = await leer(baseDatos, barberiaId);
  const estado = estadoSuscripcion(fila, instante);
  const plan = planEfectivo(fila);
  const activos = await perfiles(baseDatos, barberiaId);
  const citas =
    activos.length === 0
      ? []
      : await baseDatos.cita.groupBy({
          by: ['perfilBarberoId'],
          where: {
            barberiaId,
            perfilBarberoId: { in: activos.map(({ id }) => id) },
            iniciaEn: { gt: instante },
            OR: [
              { estado: 'CONFIRMADA' },
              { estado: 'PENDIENTE', anticipoVenceEn: { gt: instante } },
            ],
          },
          _count: { _all: true },
        });
  const citasPorPerfil = new Map(citas.map((cita) => [cita.perfilBarberoId, cita._count._all]));
  const venceEn =
    estado === 'SUSPENDIDA'
      ? null
      : estado === 'GRACIA'
        ? fila.graciaVenceEn
        : (fila.periodoVenceEn ?? fila.pruebaVenceEn);
  return {
    plan,
    estado,
    venceEn: venceEn?.toISOString() ?? null,
    graciaVenceEn: fila.graciaVenceEn.toISOString(),
    diasRestantes: venceEn
      ? Math.max(0, Math.ceil((venceEn.getTime() - instante.getTime()) / MS_DIA))
      : 0,
    funcionalidades: plan === 'PRO' && estado !== 'SUSPENDIDA' ? [...FUNCIONALIDADES_PLAN] : [],
    limiteBarberos: limiteBarberos(plan),
    barberos: activos.map(({ id, nombreVisible, membresia }) => ({
      id,
      nombre: nombreVisible,
      propietario: membresia.rol === 'PROPIETARIO',
      citasFuturas: citasPorPerfil.get(id) ?? 0,
    })),
    precios: precios(),
    pagoSimulado: pagoSimulado(),
  };
}

function auditable(fila: DatosSuscripcion) {
  return {
    plan: fila.plan,
    estado: fila.estado,
    pruebaVenceEn: fila.pruebaVenceEn.toISOString(),
    graciaVenceEn: fila.graciaVenceEn.toISOString(),
    periodoInicioEn: fila.periodoInicioEn?.toISOString() ?? null,
    periodoVenceEn: fila.periodoVenceEn?.toISOString() ?? null,
    suspendidaEn: fila.suspendidaEn?.toISOString() ?? null,
    retenerHastaEn: fila.retenerHastaEn?.toISOString() ?? null,
  };
}

async function auditar(
  tx: Prisma.TransactionClient,
  fila: DatosSuscripcion,
  accion: string,
  despues: Prisma.InputJsonObject,
  auditor: Auditor = {},
) {
  await tx.registroAuditoria.create({
    data: {
      barberiaId: fila.barberiaId,
      entidadId: fila.barberiaId,
      tipoEntidad: 'Suscripcion',
      accion,
      actorId: auditor.actorId,
      antes: auditable(fila),
      despues: {
        ...despues,
        ...(auditor.operador ? { operador: auditor.operador, motivo: auditor.motivo } : {}),
      },
      creadoEn: ahora(),
    },
  });
}

async function avisar(
  tx: Prisma.TransactionClient,
  barberiaId: string,
  titulo: string,
  cuerpo: string,
  destino = '/suscripcion',
) {
  const propietarios = await tx.membresia.findMany({
    where: { barberiaId, estado: 'ACTIVO', rol: 'PROPIETARIO', usuario: { activo: true } },
    select: { usuarioId: true },
  });
  if (!propietarios.length) return;
  await tx.notificacion.createMany({
    data: propietarios.map(({ usuarioId }) => ({
      barberiaId,
      usuarioId,
      tipo: 'SUSCRIPCION',
      titulo,
      cuerpo,
      datos: { tipo: 'SUSCRIPCION', barberiaId, destino },
      creadoEn: ahora(),
    })),
  });
}

async function prepararBajas(cliente: Cliente, barberiaId: string, entrada: Activacion) {
  const activos = await perfiles(cliente, barberiaId);
  const limite = limiteBarberos(entrada.plan);
  const elegidos = entrada.perfilesActivos?.map((id) => id.toLowerCase());
  if (activos.length <= limite || entrada.plan === 'PRO') {
    if (elegidos)
      throw invalido('La selección solo se aplica cuando el equipo supera el límite de Básico');
    return [];
  }
  const ids = new Set(elegidos);
  if (
    !elegidos ||
    ids.size !== elegidos.length ||
    ids.size > limite ||
    elegidos.some((id) => !activos.some((perfil) => perfil.id === id))
  ) {
    throw invalido(`Elige hasta ${limite} perfiles activos de esta barbería`);
  }
  return activos.filter((perfil) => !ids.has(perfil.id));
}

async function activar(
  tx: Prisma.TransactionClient,
  fila: DatosSuscripcion,
  entrada: Activacion,
  auditor: Auditor,
  confirmar: boolean,
  renovar: boolean,
) {
  const bajas = await prepararBajas(tx, fila.barberiaId, entrada);
  const instante = ahora();
  if (!renovar && (!fila.periodoVenceEn || fila.periodoVenceEn <= instante)) {
    throw invalido(
      'Activa la suscripción para cambiar el plan de una barbería sin período vigente',
    );
  }
  const inicio = !renovar
    ? fila.periodoInicioEn
    : fila.periodoVenceEn && fila.periodoVenceEn > instante
      ? fila.periodoVenceEn
      : instante;
  const fin = !renovar ? fila.periodoVenceEn! : agregarMes(inicio!, fila.barberia.zonaHoraria);
  const graciaDias = renovar ? configuracion.SUSCRIPCION_DIAS_GRACIA : fila.graciaDias;
  const datos = {
    plan: entrada.plan,
    estado: 'ACTIVA',
    periodoInicioEn: inicio,
    periodoVenceEn: fin,
    graciaDias,
    graciaVenceEn: agregarDias(fin, graciaDias),
    suspendidaEn: null,
    retenerHastaEn: null,
  } satisfies Prisma.SuscripcionUpdateInput;
  const resultado = {
    barberiaId: fila.barberiaId,
    antes: auditable(fila),
    despues: auditable({ ...fila, ...datos }),
    perfilesDesactivados: bajas.map(({ id }) => id),
  };
  if (!confirmar) return resultado;
  if (bajas.length > 0) {
    await tx.perfilBarbero.updateMany({
      where: { barberiaId: fila.barberiaId, id: { in: resultado.perfilesDesactivados } },
      data: { atiende: false },
    });
    await tx.membresia.updateMany({
      where: {
        barberiaId: fila.barberiaId,
        rol: 'BARBERO',
        id: { in: bajas.map(({ membresiaId }) => membresiaId) },
      },
      data: { estado: 'INACTIVO' },
    });
    await recalcularPublicada(tx, fila.barberiaId);
  }
  await tx.suscripcion.update({ where: { barberiaId: fila.barberiaId }, data: datos });
  await auditar(
    tx,
    fila,
    renovar ? 'SUSCRIPCION_ACTIVADA' : 'SUSCRIPCION_PLAN_CAMBIADO',
    { ...resultado.despues, perfilesDesactivados: resultado.perfilesDesactivados },
    auditor,
  );
  if (
    planEfectivo(fila) === 'PRO' &&
    entrada.plan === 'BASICO' &&
    fila.barberia.alcanceAnticipo === 'CON_AUSENCIAS'
  ) {
    await avisar(
      tx,
      fila.barberiaId,
      'Revisa el alcance del anticipo',
      'Básico no pide anticipo con «Solo quienes faltaron». Puedes elegir «Todos» en Reglas y anticipo o volver a Pro.',
      '/reglas',
    );
  }
  return resultado;
}

export type AccionAdministrativa =
  { accion: 'extender'; hasta: string } | ({ accion: 'activar' | 'cambiar-plan' } & Activacion);

export async function administrarSuscripcion(
  ids: string[],
  accion: AccionAdministrativa,
  auditor: { operador: string; motivo: string },
  confirmar: boolean,
) {
  return baseDatos.$transaction(async (tx) => {
    const resultados = [];
    for (const id of [...new Set(ids.map((id) => id.toLowerCase()))].sort()) {
      await bloquear(tx, id);
      const fila = await leer(tx, id);
      if (accion.accion !== 'extender') {
        resultados.push(
          await activar(tx, fila, accion, auditor, confirmar, accion.accion === 'activar'),
        );
        continue;
      }
      const fecha = DateTime.fromISO(accion.hasta, { zone: fila.barberia.zonaHoraria });
      if (!fecha.isValid || fila.periodoVenceEn)
        throw invalido('Solo se puede extender una prueba sin período pagado');
      const fin = fecha.plus({ days: 1 }).startOf('day').toJSDate();
      if (fin <= fila.pruebaVenceEn || fin <= ahora())
        throw invalido('La fecha debe ampliar el período de la prueba');
      const datos = {
        estado: 'PRUEBA',
        pruebaVenceEn: fin,
        graciaVenceEn: agregarDias(fin, fila.graciaDias),
        retenerHastaEn: null,
        suspendidaEn: null,
        ultimoAvisoPruebaDias: null,
      } as const;
      const resultado = {
        barberiaId: id,
        antes: auditable(fila),
        despues: auditable({ ...fila, ...datos }),
      };
      if (confirmar) {
        await tx.suscripcion.update({ where: { barberiaId: id }, data: datos });
        await auditar(tx, fila, 'SUSCRIPCION_PRUEBA_EXTENDIDA', resultado.despues, auditor);
      }
      resultados.push(resultado);
    }
    return resultados;
  });
}

function cuerpoFirma(id: string) {
  return Buffer.from('suscripcion-prueba:' + id);
}

async function verificarPropietario(
  tx: Prisma.TransactionClient,
  barberiaId: string,
  propietarioId: string,
) {
  const propietario = await tx.membresia.findFirst({
    where: {
      barberiaId,
      usuarioId: propietarioId,
      rol: 'PROPIETARIO',
      estado: 'ACTIVO',
      usuario: { activo: true },
    },
    select: { id: true },
  });
  if (!propietario) throw noEncontrado();
}

export async function prepararPago(
  barberiaId: string,
  propietarioId: string,
  entrada: EntradaPagoSuscripcion,
) {
  if (!pagoSimulado()) throw sinPago();
  const id = await baseDatos.$transaction(async (tx) => {
    await bloquear(tx, barberiaId);
    await leer(tx, barberiaId);
    await verificarPropietario(tx, barberiaId, propietarioId);
    await prepararBajas(tx, barberiaId, entrada);
    const orden = await tx.pagoSuscripcion.create({
      data: {
        barberiaId,
        propietarioId,
        plan: entrada.plan,
        monto: precios()[entrada.plan] ?? '0.00',
        perfilesActivos: entrada.perfilesActivos ? [...entrada.perfilesActivos] : [],
        venceEn: new Date(ahora().getTime() + 15 * 60_000),
      },
      select: { id: true },
    });
    return orden.id;
  });
  return {
    url: `${configuracion.PAGOS_URL_PUBLICA}/api/v1/suscripcion/prueba?referencia=${id}&firma=${firmarAviso(cuerpoFirma(id))}`,
  };
}

async function leerOrden(id: string, firma: string) {
  if (!pagoSimulado()) throw noEncontrado();
  verificarFirma(cuerpoFirma(id), firma);
  const orden = await baseDatos.pagoSuscripcion.findUnique({ where: { id } });
  if (!orden || (!orden.confirmadoEn && orden.venceEn <= ahora())) throw noEncontrado();
  return orden;
}

export async function consultarPago(id: string, firma: string) {
  return leerOrden(id, firma);
}

export async function confirmarPago(id: string, firma: string) {
  const orden = await leerOrden(id, firma);
  await baseDatos.$transaction(async (tx) => {
    await bloquear(tx, orden.barberiaId);
    const actual = await tx.pagoSuscripcion.findUniqueOrThrow({ where: { id } });
    if (actual.confirmadoEn) return;
    if (actual.venceEn <= ahora() || !pagoSimulado()) throw estadoInvalido();
    await verificarPropietario(tx, actual.barberiaId, actual.propietarioId);
    const fila = await leer(tx, actual.barberiaId);
    await activar(
      tx,
      fila,
      {
        plan: actual.plan,
        perfilesActivos: actual.perfilesActivos.length > 0 ? actual.perfilesActivos : undefined,
      },
      { actorId: actual.propietarioId },
      true,
      true,
    );
    await tx.pagoSuscripcion.update({ where: { id }, data: { confirmadoEn: ahora() } });
  });
}

export async function revisarSuscripciones(instante = ahora()) {
  const candidatas = await baseDatos.suscripcion.findMany({
    where: {
      estado: { not: 'SUSPENDIDA' },
      barberia: { activo: true },
      OR: [
        { graciaVenceEn: { lte: instante } },
        { estado: 'PRUEBA', pruebaVenceEn: { lte: agregarDias(instante, 7) } },
        { estado: 'ACTIVA', periodoVenceEn: { lte: instante } },
      ],
    },
    select: { barberiaId: true },
    orderBy: { barberiaId: 'asc' },
  });
  for (const { barberiaId } of candidatas) {
    await baseDatos.$transaction(async (tx) => {
      await bloquear(tx, barberiaId);
      const fila = await tx.suscripcion.findUnique({
        where: { barberiaId },
        include: { barberia },
      });
      if (!fila?.barberia.activo || fila.estado === 'SUSPENDIDA') return;
      const vigente = estadoSuscripcion(fila, instante);
      if (vigente === 'SUSPENDIDA' || vigente === 'GRACIA') {
        if (fila.estado === vigente) return;
        const fechas =
          vigente === 'SUSPENDIDA'
            ? {
                suspendidaEn: fila.graciaVenceEn,
                retenerHastaEn: agregarDias(fila.graciaVenceEn, 90),
              }
            : {};
        await tx.suscripcion.update({
          where: { barberiaId },
          data: { ...fechas, estado: vigente },
        });
        await auditar(
          tx,
          fila,
          'SUSCRIPCION_ESTADO_CAMBIADO',
          auditable({ ...fila, ...fechas, estado: vigente }),
        );
        const suspendida = vigente === 'SUSPENDIDA';
        await avisar(
          tx,
          barberiaId,
          suspendida ? 'Suscripción suspendida' : 'Comenzó el período de gracia',
          suspendida
            ? 'La barbería dejó de aceptar nuevas reservas. Puedes recuperar el acceso desde Suscripción.'
            : 'Activa un plan antes de que termine la gracia para seguir recibiendo reservas.',
        );
        return;
      }
      if (vigente !== 'PRUEBA') return;
      const dias = Math.ceil((fila.pruebaVenceEn.getTime() - instante.getTime()) / MS_DIA);
      if (
        ![7, 3, 1].includes(dias) ||
        (fila.ultimoAvisoPruebaDias !== null && fila.ultimoAvisoPruebaDias <= dias)
      )
        return;
      await tx.suscripcion.update({ where: { barberiaId }, data: { ultimoAvisoPruebaDias: dias } });
      await avisar(
        tx,
        barberiaId,
        dias === 1 ? 'Tu prueba termina en 1 día' : `Tu prueba termina en ${dias} días`,
        'Revisa tu fecha de vencimiento en Suscripción.',
      );
    });
  }
}
