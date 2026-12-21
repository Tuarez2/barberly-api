// Agenda del personal (T4.2, AGE-01 a AGE-03, AGE-11, HU-AGE-01, RN-18, RN-20, D-18, D-41, SEG-05).
// Solo lee. La membresia ACTIVO ya la verifico contextoBarberia (D-18); aqui se resuelve que barbero
// se consulta segun el rol (§2.4) y se arma un dia por fecha local de la barberia.
// RNF-01: barberia y barbero, luego citas y bloqueos del rango (y, con barbero, horarios, bloqueos y
// citas activas para los huecos) en paralelo; el reparto por dia se hace en memoria.
import { DateTime, IANAZone } from 'luxon';

import { almacenArchivos } from '../../compartido/almacen-archivos';
import { baseDatos } from '../../compartido/base-datos';
import { enriquecerCitasConMarcas, type InfoClienteCita } from '../../compartido/clientes-barberia';
import type { MetaPaginacion, RolMembresia } from '../../compartido/contrato';
import { esquemaUuid, MAXIMO_DIAS_AGENDA } from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { esDuplicado, esReintentable } from '../../compartido/errores-base-datos';
import { ingresosPorDia } from '../../compartido/ingresos';
import { ahora } from '../../compartido/reloj';
import { Prisma } from '../../generado/prisma/client';
import {
  aCitaPersonal,
  accesoPersonal,
  clienteDeCita,
  eliminarFotosReferencia,
  type FilaDetalle,
  huecosDeBarbero,
  montoSugerido,
  pendienteDeCierre,
  SELECCION_DETALLE,
} from '../reservas/servicio';
import { avisarBloqueo, type BloqueoAvisado } from '../notificaciones/servicio';
import type {
  Agenda,
  Bloqueo,
  CitaAgenda,
  CitaPersonal,
  ConsultaAgenda,
  ConsultaBloqueos,
  CrearBloqueo,
  EditarBloqueo,
  DiaAgenda,
  EntradaCambiarEstadoCita,
  FichaEstilo,
} from './esquemas';

export interface ContextoAgenda {
  usuarioId: string;
  barberiaId: string;
  rol: RolMembresia;
}

const noEncontrado = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso');

// §2.4, D-41: el propietario consulta cualquier barbero de su barberia (o todos, sin barberoId); el
// barbero solo su propia agenda: sin barberoId se toma el suyo y otro (companero, de otra barberia o
// inexistente) responde NO_ENCONTRADO. Devuelve el PerfilBarbero consultado o null (todos).
export async function barberoConsultado(
  contexto: ContextoAgenda,
  barberoId: string | undefined,
): Promise<string | null> {
  if (contexto.rol === 'BARBERO') {
    const propio = await baseDatos.perfilBarbero.findFirst({
      where: {
        barberiaId: contexto.barberiaId,
        membresia: { usuarioId: contexto.usuarioId, barberiaId: contexto.barberiaId },
      },
      select: { id: true },
    });
    if (!propio) throw noEncontrado();
    if (barberoId !== undefined && barberoId.toLowerCase() !== propio.id) throw noEncontrado();
    return propio.id;
  }
  if (barberoId === undefined) return null;
  const perfil = await baseDatos.perfilBarbero.findFirst({
    where: { id: barberoId.toLowerCase(), barberiaId: contexto.barberiaId },
    select: { id: true },
  });
  if (!perfil) throw noEncontrado();
  return perfil.id;
}

// Dato interno corrupto: 500 INTERNO, el detalle va al log.
export function zonaValida(barberia: { id: string; zonaHoraria: string }): string {
  if (!IANAZone.isValidZone(barberia.zonaHoraria)) {
    throw new Error(`Zona horaria no valida en la barberia ${barberia.id}`);
  }
  return barberia.zonaHoraria;
}

const SELECCION_BLOQUEO = {
  id: true,
  perfilBarberoId: true,
  iniciaEn: true,
  terminaEn: true,
  motivo: true,
  estado: true,
} satisfies Prisma.BloqueoSelect;

type FilaBloqueo = Prisma.BloqueoGetPayload<{ select: typeof SELECCION_BLOQUEO }>;

function aBloqueo(fila: FilaBloqueo): Bloqueo {
  return {
    id: fila.id,
    barberoId: fila.perfilBarberoId,
    iniciaEn: fila.iniciaEn.toISOString(),
    terminaEn: fila.terminaEn.toISOString(),
    motivo: fila.motivo,
    estado: fila.estado,
  };
}

// Fechas locales AAAA-MM-DD de desde a hasta, inclusive (acotado tambien por MAXIMO_DIAS_AGENDA).
function fechasDelRango(desde: string, hasta: string, zona: string): string[] {
  const fechas: string[] = [];
  for (
    let dia = DateTime.fromISO(desde, { zone: zona });
    dia.isValid && (dia.toISODate() ?? '') <= hasta && fechas.length < MAXIMO_DIAS_AGENDA;
    dia = dia.plus({ days: 1 })
  ) {
    fechas.push(dia.toISODate() ?? '');
  }
  return fechas;
}

// RNF-17, D-82: select explicito; del cliente solo id (para clave opaca), nombre y telefono.
export const SELECCION_CITA_AGENDA = {
  id: true,
  estado: true,
  iniciaEn: true,
  terminaEn: true,
  clienteId: true,
  nombreCliente: true,
  telefonoCliente: true,
  cliente: { select: { id: true, nombre: true, telefono: true } },
  servicio: { select: { id: true, nombre: true } },
  perfilBarbero: { select: { id: true, nombreVisible: true } },
} satisfies Prisma.CitaSelect;

type FilaCitaAgenda = Prisma.CitaGetPayload<{ select: typeof SELECCION_CITA_AGENDA }>;

export function aCitaAgenda(
  fila: FilaCitaAgenda,
  instante: Date,
  info: InfoClienteCita = { clave: null, marcaCliente: null },
): CitaAgenda {
  return {
    id: fila.id,
    estado: fila.estado,
    iniciaEn: fila.iniciaEn.toISOString(),
    terminaEn: fila.terminaEn.toISOString(),
    pendienteDeCierre: pendienteDeCierre(fila.estado, fila.terminaEn, instante),
    cliente: clienteDeCita(fila, info.clave),
    marcaCliente: info.marcaCliente,
    servicio: fila.servicio,
    barbero: fila.perfilBarbero,
  };
}

// AGE-01 a AGE-03, HU-AGE-01. Un dia por fecha: citas cuyo iniciaEn local cae ese dia, en todos los
// estados y por iniciaEn ascendente (totalCitas sin CANCELADA); bloqueos que tocan el dia, incluidos
// los de toda la barberia; huecos solo al consultar un barbero (si no, null).
export async function agenda(contexto: ContextoAgenda, consulta: ConsultaAgenda): Promise<Agenda> {
  // La validacion garantiza fecha, o desde y hasta.
  const desde = consulta.fecha ?? consulta.desde ?? '';
  const hasta = consulta.fecha ?? consulta.hasta ?? '';

  const [barberia, perfilId] = await Promise.all([
    baseDatos.barberia.findFirst({
      where: { id: contexto.barberiaId },
      select: { id: true, zonaHoraria: true },
    }),
    barberoConsultado(contexto, consulta.barberoId),
  ]);
  if (!barberia) throw noEncontrado();
  const zona = zonaValida(barberia);
  const fechas = fechasDelRango(desde, hasta, zona);
  const inicio = DateTime.fromISO(desde, { zone: zona }).startOf('day').toJSDate();
  const fin = DateTime.fromISO(hasta, { zone: zona }).plus({ days: 1 }).startOf('day').toJSDate();
  const instante = ahora();

  // Bloqueos del barbero consultado y de toda la barberia; sin barbero, todos los de la barberia.
  const alcanceBloqueos: Prisma.BloqueoWhereInput =
    perfilId === null ? {} : { OR: [{ perfilBarberoId: null }, { perfilBarberoId: perfilId }] };
  const [citas, bloqueos, huecos, ingresosRango] = await Promise.all([
    baseDatos.cita.findMany({
      where: {
        barberiaId: barberia.id,
        ...(perfilId === null ? {} : { perfilBarberoId: perfilId }),
        iniciaEn: { gte: inicio, lt: fin },
      },
      orderBy: [{ iniciaEn: 'asc' }, { id: 'asc' }],
      select: SELECCION_CITA_AGENDA,
    }),
    baseDatos.bloqueo.findMany({
      where: {
        barberiaId: barberia.id,
        ...alcanceBloqueos,
        iniciaEn: { lt: fin },
        terminaEn: { gt: inicio },
      },
      orderBy: [{ iniciaEn: 'asc' }, { id: 'asc' }],
      select: SELECCION_BLOQUEO,
    }),
    perfilId === null
      ? Promise.resolve(null)
      : huecosDeBarbero(barberia, perfilId, fechas, instante),
    perfilId === null
      ? Promise.resolve(null)
      : ingresosPorDia(baseDatos, barberia.id, inicio, fin, zona, perfilId),
  ]);

  // D-82: 1 sola consulta batch para calcular clave opaca y marcaCliente en todo el rango (sin N+1).
  const marcas = await enriquecerCitasConMarcas(barberia.id, zona, citas);

  const cero = new Prisma.Decimal(0);
  const dias: DiaAgenda[] = fechas.map((fecha) => {
    const inicioDia = DateTime.fromISO(fecha, { zone: zona }).startOf('day');
    const desdeMs = inicioDia.toMillis();
    const hastaMs = inicioDia.plus({ days: 1 }).startOf('day').toMillis();
    const delDia = citas.filter((cita) => {
      const ms = cita.iniciaEn.getTime();
      return ms >= desdeMs && ms < hastaMs;
    });
    const bloqueosDelDia: Bloqueo[] = bloqueos
      .filter(
        (bloqueo) => bloqueo.iniciaEn.getTime() < hastaMs && bloqueo.terminaEn.getTime() > desdeMs,
      )
      .map(aBloqueo);
    const disponibilidadDia = huecos?.get(fecha);
    return {
      fecha,
      totalCitas: delDia.filter((cita) => cita.estado !== 'CANCELADA').length,
      completadas:
        perfilId === null ? null : delDia.filter((cita) => cita.estado === 'COMPLETADA').length,
      ingresos: ingresosRango ? (ingresosRango.porDia.get(fecha) ?? cero).toFixed(2) : null,
      citas: delDia.map((cita) => aCitaAgenda(cita, instante, marcas.get(cita.id))),
      bloqueos: bloqueosDelDia,
      huecos: huecos ? (disponibilidadDia?.huecos ?? []) : null,
      jornada: huecos ? (disponibilidadDia?.jornada ?? null) : null,
    };
  });
  const completadas =
    perfilId === null ? null : dias.reduce((total, dia) => total + (dia.completadas ?? 0), 0);
  const ingresos = ingresosRango ? ingresosRango.total.toFixed(2) : null;
  return { desde, hasta, completadas, ingresos, dias };
}

// ---------------------------------------------------------------------------------------------
// Bloqueos (T4.4, AGE-08, AGE-09, HU-AGE-03, CU-14 A2, RN-04, RN-10, RN-11, RN-26, D-41, D-42).

const MAXIMO_REINTENTOS = 2;
const ESTADOS_ACTIVOS = ['PENDIENTE', 'CONFIRMADA'] as const;

// PerfilBarbero del barbero autenticado en la barberia (membresia ACTIVO ya verificada, D-18).
async function perfilPropio(contexto: ContextoAgenda) {
  const propio = await baseDatos.perfilBarbero.findFirst({
    where: {
      barberiaId: contexto.barberiaId,
      membresia: { usuarioId: contexto.usuarioId, barberiaId: contexto.barberiaId },
    },
    select: { id: true, puedeEditarHorario: true },
  });
  if (!propio) throw noEncontrado();
  return propio;
}

// D-42: dia libre = ambos extremos en medianoche local de la barberia.
function esMedianocheLocal(instante: Date, zona: string): boolean {
  const local = DateTime.fromJSDate(instante, { zone: zona });
  return local.hour === 0 && local.minute === 0 && local.second === 0 && local.millisecond === 0;
}

// D-113 (AGE-09): un bloqueo toca mas de una fecha local si la fecha local de `iniciaEn` difiere
// de la de `terminaEn - 1 ms` en la zona de la barberia. Terminar en medianoche del dia siguiente
// cuenta como la misma fecha (23:59:59.999 del dia de inicio).
function tocaMasDeUnaFechaLocal(inicio: Date, fin: Date, zona: string): boolean {
  const fechaInicio = DateTime.fromJSDate(inicio, { zone: zona }).toISODate();
  const fechaFin = DateTime.fromMillis(fin.getTime() - 1, { zone: zona }).toISODate();
  return fechaInicio !== fechaFin;
}

// D-113 (RN-AGE-C, T10.142): true si la union de `bloqueos` (ordenados por `iniciaEn` ascendente)
// cubre por completo [inicio, fin). Un solape parcial devuelve false.
function rangoCubiertoPorBloqueos(
  inicio: Date,
  fin: Date,
  bloqueos: readonly { iniciaEn: Date; terminaEn: Date }[],
): boolean {
  let cubiertoHasta = inicio.getTime();
  const objetivo = fin.getTime();
  for (const bloqueo of bloqueos) {
    if (bloqueo.iniciaEn.getTime() > cubiertoHasta) return false;
    const finBloqueo = bloqueo.terminaEn.getTime();
    if (finBloqueo > cubiertoHasta) {
      cubiertoHasta = finBloqueo;
      if (cubiertoHasta >= objetivo) return true;
    }
  }
  return cubiertoHasta >= objetivo;
}

// Pasos comunes de crear y editar un bloqueo (RN-11, RN-26, RN-AGE-B, D-42), dentro de la
// transaccion: 1. FOR UPDATE del PerfilBarbero (cierre: todos los de la barberia por id); 2. la hora
// tras esperar el bloqueo: HORARIO_PASADO si el inicio ya paso (al editar, solo si cambia: un bloqueo
// en curso se puede alargar o acortar) o, al editar, si el fin nuevo ya paso; 3. citas
// activas en [inicio, fin) (RN-04: tocarse no choca; una PENDIENTE con anticipo vencido no ocupa,
// RN-34): HORARIO_OCUPADO con detalles. Al editar no cuentan las citas que el rango anterior ya
// tapaba: esas ya convivian con el bloqueo.
async function ocuparRangoBloqueo(
  tx: Prisma.TransactionClient,
  barberiaId: string,
  perfilId: string | null,
  inicio: Date,
  fin: Date,
  anterior?: { iniciaEn: Date; terminaEn: Date },
): Promise<void> {
  const bloqueados =
    perfilId === null
      ? (
          await tx.perfilBarbero.findMany({
            where: { barberiaId },
            orderBy: { id: 'asc' },
            select: { id: true },
          })
        ).map((perfil) => perfil.id)
      : [perfilId];
  for (const id of bloqueados) {
    await tx.$queryRaw`SELECT id FROM perfiles_barbero WHERE id = ${id}::uuid FOR UPDATE`;
  }
  const instante = ahora();
  const cambiaInicio = !anterior || anterior.iniciaEn.getTime() !== inicio.getTime();
  const finPasado = anterior !== undefined && fin.getTime() <= instante.getTime();
  if ((cambiaInicio && inicio.getTime() < instante.getTime()) || finPasado) {
    throw new ErrorNegocio('HORARIO_PASADO', 422, 'Ese horario ya pasó');
  }
  const enConflicto = await tx.cita.findMany({
    where: {
      barberiaId,
      ...(perfilId === null ? {} : { perfilBarberoId: perfilId }),
      estado: { in: [...ESTADOS_ACTIVOS] },
      NOT: [
        { estado: 'PENDIENTE', anticipoVenceEn: { lte: instante } },
        ...(anterior
          ? [{ iniciaEn: { lt: anterior.terminaEn }, terminaEn: { gt: anterior.iniciaEn } }]
          : []),
      ],
      iniciaEn: { lt: fin },
      terminaEn: { gt: inicio },
    },
    orderBy: [{ iniciaEn: 'asc' }, { id: 'asc' }],
    select: { id: true, iniciaEn: true, terminaEn: true },
  });
  if (enConflicto.length > 0) {
    throw new ErrorNegocio(
      'HORARIO_OCUPADO',
      409,
      'Hay citas activas en ese rango',
      enConflicto.map((cita) => ({
        id: cita.id,
        iniciaEn: cita.iniciaEn.toISOString(),
        terminaEn: cita.terminaEn.toISOString(),
      })),
    );
  }
}

// AGE-08, AGE-09, ADM-07. Orden: barbero destino (404, D-41) → permiso de dia completo (403, CU-14
// A2) → dentro de la transaccion: FOR UPDATE del o los PerfilBarbero (cierre: todos, por id), hora
// actual (HORARIO_PASADO) y citas activas del rango (HORARIO_OCUPADO con detalles, D-42) → insertar
// y auditar. POST /citas lee los bloqueos tras su propio FOR UPDATE: nunca coexisten (RN-26).
export async function crearBloqueo(
  contexto: ContextoAgenda,
  entrada: CrearBloqueo,
): Promise<Bloqueo> {
  const barberia = await baseDatos.barberia.findFirst({
    where: { id: contexto.barberiaId },
    select: { id: true, zonaHoraria: true },
  });
  if (!barberia) throw noEncontrado();
  const zona = zonaValida(barberia);
  const inicio = new Date(entrada.iniciaEn);
  const fin = new Date(entrada.terminaEn);
  const barberoId = entrada.barberoId?.toLowerCase();

  // B: omitido o el suyo; P: uno de su barberia u omitido = toda la barberia.
  let perfilId: string | null;
  if (contexto.rol === 'BARBERO') {
    const propio = await perfilPropio(contexto);
    if (barberoId !== undefined && barberoId !== propio.id) throw noEncontrado();
    const diaCompleto = esMedianocheLocal(inicio, zona) && esMedianocheLocal(fin, zona);
    const variosDias = tocaMasDeUnaFechaLocal(inicio, fin, zona);
    if ((diaCompleto || variosDias) && !propio.puedeEditarHorario) {
      throw new ErrorNegocio(
        'ACCESO_DENEGADO',
        403,
        'No tienes permiso para bloquear días completos ni varios días',
      );
    }
    perfilId = propio.id;
  } else if (barberoId !== undefined) {
    const perfil = await baseDatos.perfilBarbero.findFirst({
      where: { id: barberoId, barberiaId: barberia.id },
      select: { id: true },
    });
    if (!perfil) throw noEncontrado();
    perfilId = perfil.id;
  } else {
    perfilId = null;
  }
  const motivo = entrada.motivo ? entrada.motivo : null;

  const idBarberia = barberia.id;
  const bloqueo = await insertarBloqueo();
  if (contexto.rol === 'BARBERO') {
    avisarBloqueo(bloqueo.estado === 'PENDIENTE' ? 'BLOQUEO_POR_APROBAR' : 'BLOQUEO_CREADO', {
      id: bloqueo.id,
      barberiaId: barberia.id,
      perfilBarberoId: perfilId,
      iniciaEn: inicio,
      terminaEn: fin,
    });
  }
  return bloqueo;

  async function insertarBloqueo(): Promise<Bloqueo> {
    for (let intento = 0; ; intento += 1) {
      try {
        return await baseDatos.$transaction(
          async (tx) => {
            // 0. D-80 (O1): el modo se lee con FOR SHARE (orden barberia → perfiles), asi un cambio
            // de reglas simultaneo (FOR NO KEY UPDATE) espera o se espera: nunca queda un PENDIENTE
            // creado en modo AVISAR. El del barbero espera aprobacion si la barberia lo pide.
            const [modo] = await tx.$queryRaw<{ modoBloqueos: string }[]>`
              SELECT "modoBloqueos" FROM barberias WHERE id = ${idBarberia}::uuid FOR SHARE`;
            const estado =
              contexto.rol === 'BARBERO' && modo?.modoBloqueos === 'APROBAR'
                ? 'PENDIENTE'
                : 'APROBADO';
            // 1 y 2. FOR UPDATE de los perfiles, HORARIO_PASADO y RN-AGE-B.
            await ocuparRangoBloqueo(tx, idBarberia, perfilId, inicio, fin);
            // 2b. RN-AGE-C (D-113, T10.142): rechaza si bloqueos existentes (APROBADO y PENDIENTE)
            // ya cubren todo el rango. Un bloqueo personal considera los suyos y los de toda la
            // barberia; un cierre de toda la barberia, solo otros cierres de toda la barberia.
            const bloqueosSolapados = await tx.bloqueo.findMany({
              where: {
                barberiaId: idBarberia,
                estado: { in: ['APROBADO', 'PENDIENTE'] },
                ...(perfilId === null
                  ? { perfilBarberoId: null }
                  : { OR: [{ perfilBarberoId: perfilId }, { perfilBarberoId: null }] }),
                iniciaEn: { lt: fin },
                terminaEn: { gt: inicio },
              },
              orderBy: [{ iniciaEn: 'asc' }, { terminaEn: 'asc' }],
              select: { iniciaEn: true, terminaEn: true },
            });
            if (rangoCubiertoPorBloqueos(inicio, fin, bloqueosSolapados)) {
              throw new ErrorNegocio('BLOQUEO_REPETIDO', 409, 'Ese horario ya está bloqueado');
            }
            // 3. Insertar y auditar.
            const fila = await tx.bloqueo.create({
              data: {
                barberiaId: idBarberia,
                perfilBarberoId: perfilId,
                iniciaEn: inicio,
                terminaEn: fin,
                motivo,
                estado,
              },
              select: SELECCION_BLOQUEO,
            });
            const bloqueo = aBloqueo(fila);
            await tx.registroAuditoria.create({
              data: {
                barberiaId: idBarberia,
                actorId: contexto.usuarioId,
                accion: 'BLOQUEO_CREADO',
                tipoEntidad: 'Bloqueo',
                entidadId: fila.id,
                despues: {
                  perfilBarberoId: perfilId,
                  iniciaEn: bloqueo.iniciaEn,
                  terminaEn: bloqueo.terminaEn,
                  motivo,
                  estado,
                },
              },
            });
            return bloqueo;
          },
          {
            isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
            maxWait: 10_000,
            timeout: 10_000,
          },
        );
      } catch (error) {
        // Tiempo agotado, conflicto o interbloqueo: se repite completa y vera lo ya creado.
        if (esReintentable(error) && intento < MAXIMO_REINTENTOS) continue;
        throw error;
      }
    }
  }
}

export interface ListaBloqueos {
  datos: Bloqueo[];
  meta: MetaPaginacion;
}

// AGE-08. B: los suyos y los de toda la barberia (otro barberoId: NO_ENCONTRADO, D-41); P: todos, o
// los de un barbero de su barberia mas los cierres. desde y hasta: fechas locales inclusivas; se
// listan los bloqueos que tocan ese rango. Orden por iniciaEn (empate por id).
export async function listarBloqueos(
  contexto: ContextoAgenda,
  consulta: ConsultaBloqueos,
): Promise<ListaBloqueos> {
  const [perfilId, barberia] = await Promise.all([
    barberoConsultado(contexto, consulta.barberoId),
    consulta.desde !== undefined || consulta.hasta !== undefined
      ? baseDatos.barberia.findFirst({
          where: { id: contexto.barberiaId },
          select: { id: true, zonaHoraria: true },
        })
      : Promise.resolve(null),
  ]);
  const rango: Prisma.BloqueoWhereInput = {};
  if (barberia) {
    const zona = zonaValida(barberia);
    if (consulta.desde !== undefined) {
      rango.terminaEn = { gt: DateTime.fromISO(consulta.desde, { zone: zona }).toJSDate() };
    }
    if (consulta.hasta !== undefined) {
      rango.iniciaEn = {
        lt: DateTime.fromISO(consulta.hasta, { zone: zona }).plus({ days: 1 }).toJSDate(),
      };
    }
  }
  const where: Prisma.BloqueoWhereInput = {
    barberiaId: contexto.barberiaId,
    ...(perfilId === null
      ? {}
      : { OR: [{ perfilBarberoId: null }, { perfilBarberoId: perfilId }] }),
    ...rango,
    ...(consulta.estado === undefined ? {} : { estado: consulta.estado }),
  };
  const { pagina, limite } = consulta;
  const [total, filas] = await Promise.all([
    baseDatos.bloqueo.count({ where }),
    baseDatos.bloqueo.findMany({
      where,
      orderBy: [{ iniciaEn: 'asc' }, { id: 'asc' }],
      skip: (pagina - 1) * limite,
      take: limite,
      select: SELECCION_BLOQUEO,
    }),
  ]);
  return { datos: filas.map(aBloqueo), meta: { pagina, limite, total } };
}

// AGE-08, D-41. B: solo el suyo (de un companero, un cierre de toda la barberia o inexistente:
// NO_ENCONTRADO); P: cualquiera de su barberia. Borra la fila y audita.
export async function eliminarBloqueo(contexto: ContextoAgenda, bloqueoId: string): Promise<void> {
  const id = esquemaUuid.safeParse(bloqueoId);
  if (!id.success) throw noEncontrado();
  const alcance: Prisma.BloqueoWhereInput = {
    id: id.data.toLowerCase(),
    barberiaId: contexto.barberiaId,
  };
  if (contexto.rol === 'BARBERO') alcance.perfilBarberoId = (await perfilPropio(contexto)).id;

  await baseDatos.$transaction(async (tx) => {
    // FOR UPDATE: un PATCH simultaneo (D-80) termina antes y la auditoria lleva su rango.
    await tx.$queryRaw`SELECT id FROM bloqueos WHERE id = ${alcance.id as string}::uuid AND "barberiaId" = ${contexto.barberiaId}::uuid FOR UPDATE`;
    const fila = await tx.bloqueo.findFirst({ where: alcance, select: SELECCION_BLOQUEO });
    if (!fila) throw noEncontrado();
    const borradas = await tx.bloqueo.deleteMany({ where: { id: fila.id } });
    if (borradas.count === 0) throw noEncontrado();
    const bloqueo = aBloqueo(fila);
    await tx.registroAuditoria.create({
      data: {
        barberiaId: contexto.barberiaId,
        actorId: contexto.usuarioId,
        accion: 'BLOQUEO_ELIMINADO',
        tipoEntidad: 'Bloqueo',
        entidadId: fila.id,
        antes: {
          perfilBarberoId: fila.perfilBarberoId,
          iniciaEn: bloqueo.iniciaEn,
          terminaEn: bloqueo.terminaEn,
          motivo: fila.motivo,
        },
      },
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Aprobar y rechazar bloqueos (O1, D-80). Solo el propietario (exigirRol en la ruta). Ajeno o
// inexistente: NO_ENCONTRADO (D-41); que no esta PENDIENTE: TRANSICION_INVALIDA. La condicion de
// estado va en el UPDATE/DELETE, asi dos decisiones simultaneas no pasan las dos.

const bloqueoNoPendiente = () =>
  new ErrorNegocio('TRANSICION_INVALIDA', 409, 'Ese bloqueo ya no espera aprobación');

function idBloqueo(bloqueoId: string): string {
  const id = esquemaUuid.safeParse(bloqueoId);
  if (!id.success) throw noEncontrado();
  return id.data.toLowerCase();
}

export async function aprobarBloqueo(
  contexto: ContextoAgenda,
  bloqueoId: string,
): Promise<Bloqueo> {
  const id = idBloqueo(bloqueoId);
  return baseDatos.$transaction(async (tx) => {
    const existe = await tx.bloqueo.findFirst({
      where: { id, barberiaId: contexto.barberiaId },
      select: { id: true },
    });
    if (!existe) throw noEncontrado();
    const cambiadas = await tx.bloqueo.updateMany({
      where: { id, estado: 'PENDIENTE' },
      data: { estado: 'APROBADO' },
    });
    if (cambiadas.count === 0) throw bloqueoNoPendiente();
    await tx.registroAuditoria.create({
      data: {
        barberiaId: contexto.barberiaId,
        actorId: contexto.usuarioId,
        accion: 'BLOQUEO_APROBADO',
        tipoEntidad: 'Bloqueo',
        entidadId: id,
        antes: { estado: 'PENDIENTE' },
        despues: { estado: 'APROBADO' },
      },
    });
    const fila = await tx.bloqueo.findUniqueOrThrow({ where: { id }, select: SELECCION_BLOQUEO });
    return aBloqueo(fila);
  });
}

// D-80 (solo P): edita rango y motivo con las validaciones de crear (RN-10 en el esquema; fin
// posterior al inicio, HORARIO_PASADO y RN-AGE-B aqui). Conserva barbero y estado. Primero bloquea la
// fila (un rechazar simultaneo espera o la borra antes) y despues los perfiles, como crear.
export async function editarBloqueo(
  contexto: ContextoAgenda,
  bloqueoId: string,
  entrada: EditarBloqueo,
): Promise<Bloqueo> {
  const id = idBloqueo(bloqueoId);
  for (let intento = 0; ; intento += 1) {
    try {
      return await baseDatos.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM bloqueos WHERE id = ${id}::uuid AND "barberiaId" = ${contexto.barberiaId}::uuid FOR UPDATE`;
          const actual = await tx.bloqueo.findFirst({
            where: { id, barberiaId: contexto.barberiaId },
            select: SELECCION_BLOQUEO,
          });
          if (!actual) throw noEncontrado();
          const inicio = entrada.iniciaEn ? new Date(entrada.iniciaEn) : actual.iniciaEn;
          const fin = entrada.terminaEn ? new Date(entrada.terminaEn) : actual.terminaEn;
          if (fin.getTime() <= inicio.getTime()) {
            throw datosInvalidos('terminaEn', 'terminaEn debe ser posterior a iniciaEn');
          }
          const cambiaRango =
            inicio.getTime() !== actual.iniciaEn.getTime() ||
            fin.getTime() !== actual.terminaEn.getTime();
          if (cambiaRango) {
            await ocuparRangoBloqueo(
              tx,
              contexto.barberiaId,
              actual.perfilBarberoId,
              inicio,
              fin,
              actual,
            );
          }
          const motivo = entrada.motivo === undefined ? actual.motivo : entrada.motivo || null;
          const fila = await tx.bloqueo.update({
            where: { id },
            data: { iniciaEn: inicio, terminaEn: fin, motivo },
            select: SELECCION_BLOQUEO,
          });
          const antes = aBloqueo(actual);
          const despues = aBloqueo(fila);
          await tx.registroAuditoria.create({
            data: {
              barberiaId: contexto.barberiaId,
              actorId: contexto.usuarioId,
              accion: 'BLOQUEO_EDITADO',
              tipoEntidad: 'Bloqueo',
              entidadId: id,
              antes: { iniciaEn: antes.iniciaEn, terminaEn: antes.terminaEn, motivo: antes.motivo },
              despues: {
                iniciaEn: despues.iniciaEn,
                terminaEn: despues.terminaEn,
                motivo: despues.motivo,
              },
            },
          });
          return despues;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 10_000,
          timeout: 10_000,
        },
      );
    } catch (error) {
      if (esReintentable(error) && intento < MAXIMO_REINTENTOS) continue;
      throw error;
    }
  }
}

export async function rechazarBloqueo(contexto: ContextoAgenda, bloqueoId: string): Promise<void> {
  const id = idBloqueo(bloqueoId);
  const rechazado = await baseDatos.$transaction(async (tx) => {
    // FOR UPDATE: un PATCH simultaneo termina antes y la auditoria y el aviso llevan su rango.
    await tx.$queryRaw`SELECT id FROM bloqueos WHERE id = ${id}::uuid AND "barberiaId" = ${contexto.barberiaId}::uuid FOR UPDATE`;
    const fila = await tx.bloqueo.findFirst({
      where: { id, barberiaId: contexto.barberiaId },
      select: SELECCION_BLOQUEO,
    });
    if (!fila) throw noEncontrado();
    const borradas = await tx.bloqueo.deleteMany({ where: { id, estado: 'PENDIENTE' } });
    if (borradas.count === 0) throw bloqueoNoPendiente();
    const bloqueo = aBloqueo(fila);
    await tx.registroAuditoria.create({
      data: {
        barberiaId: contexto.barberiaId,
        actorId: contexto.usuarioId,
        accion: 'BLOQUEO_RECHAZADO',
        tipoEntidad: 'Bloqueo',
        entidadId: id,
        antes: {
          perfilBarberoId: fila.perfilBarberoId,
          iniciaEn: bloqueo.iniciaEn,
          terminaEn: bloqueo.terminaEn,
          motivo: fila.motivo,
          estado: fila.estado,
        },
      },
    });
    return fila;
  });
  const avisado: BloqueoAvisado = {
    id: rechazado.id,
    barberiaId: contexto.barberiaId,
    perfilBarberoId: rechazado.perfilBarberoId,
    iniciaEn: rechazado.iniciaEn,
    terminaEn: rechazado.terminaEn,
  };
  avisarBloqueo('BLOQUEO_RECHAZADO', avisado);
}

// ---------------------------------------------------------------------------------------------
// PATCH /citas/:id/estado (T4.3, AGE-05, AGE-13, PAG-01, HU-AGE-02, HU-PAG-01, RN-16, RN-18, RN-19,
// RN-32, RN-33, RN-36, RN-AGE-A, RN-PAG-A a RN-PAG-C, D-18, D-41, D-46, PO-06, PO-07, PO-09, PO-13).

const noEncontradaCita = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa cita');
const transicionInvalida = () =>
  new ErrorNegocio('TRANSICION_INVALIDA', 409, 'Esta cita ya no puede cambiar a ese estado');
const datosInvalidos = (campo: string, mensaje: string) =>
  new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [{ campo, mensaje }]);

interface DatosPagoFinal {
  metodo: 'EFECTIVO' | 'TRANSFERENCIA' | 'DEUNA';
  monto: Prisma.Decimal;
  motivoAjuste: string | null;
}

// RN-32, RN-33, D-46, RN-PAG-A: lo que depende del monto sugerido, tras comprobar estado e inicio.
// Sugerido 0 (el anticipo cubrio el precio): sin metodo ni monto y sin Pago FINAL. Si no: metodo y
// monto obligatorios; motivoAjuste obligatorio si el monto difiere y prohibido si coincide.
function pagoFinal(
  entrada: EntradaCambiarEstadoCita,
  sugerido: Prisma.Decimal,
): DatosPagoFinal | null {
  if (entrada.estado === 'AUSENTE') return null;
  if (sugerido.isZero()) {
    if (entrada.metodo !== undefined || entrada.monto !== undefined) {
      throw datosInvalidos(
        'monto',
        'El anticipo ya cubrió el precio: completa sin método ni monto',
      );
    }
    return null;
  }
  if (entrada.metodo === undefined || entrada.monto === undefined) {
    throw datosInvalidos('monto', 'Indica el método y el monto del pago');
  }
  const monto = new Prisma.Decimal(entrada.monto);
  const igual = monto.equals(sugerido);
  if (!igual && entrada.motivoAjuste === undefined) {
    throw datosInvalidos(
      'motivoAjuste',
      `El monto difiere del sugerido (${sugerido.toFixed(2)}): indica el motivo del ajuste`,
    );
  }
  if (igual && entrada.motivoAjuste !== undefined) {
    throw datosInvalidos('motivoAjuste', 'El monto coincide con el sugerido: quita el motivo');
  }
  return { metodo: entrada.metodo, monto, motivoAjuste: entrada.motivoAjuste ?? null };
}

interface ServicioRealizado {
  id: string;
  nombre: string;
  precio: Prisma.Decimal;
}

// RN-CS-C, D-105: el servicio que se hizo de verdad, validado como al cambiar el servicio (D-83, O6)
// pero sin revisar disponibilidad: la cita ya ocurrio y su horario no cambia. El anticipo APROBADO no
// puede superar el precio nuevo (RN-36): ya se cobro y no se devuelve al cerrar.
async function validarServicioRealizado(
  tx: Prisma.TransactionClient,
  cita: FilaDetalle,
  servicioId: string,
): Promise<ServicioRealizado> {
  if (servicioId === cita.servicio.id) {
    throw datosInvalidos('servicioId', 'Elige un servicio diferente al actual');
  }
  const servicio = await tx.servicio.findFirst({
    where: { id: servicioId, barberiaId: cita.barberiaId },
    select: { id: true, nombre: true, activo: true, precio: true },
  });
  if (!servicio) throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese servicio');
  if (!servicio.activo) {
    throw new ErrorNegocio('RECURSO_INACTIVO', 409, 'Ese servicio ya no está disponible');
  }
  // RN-23: el barbero asignado debe ofrecer el servicio.
  const ofrece = await tx.servicioBarbero.findFirst({
    where: {
      perfilBarberoId: cita.perfilBarbero.id,
      servicioId: servicio.id,
      barberiaId: cita.barberiaId,
    },
    select: { servicioId: true },
  });
  if (!ofrece) {
    throw new ErrorNegocio('SERVICIO_NO_OFRECIDO', 422, 'Ese barbero no ofrece el servicio');
  }
  const anticipoPagado = cita.pagos
    .filter((pago) => pago.tipo === 'ANTICIPO')
    .reduce((suma, pago) => suma.plus(pago.monto), new Prisma.Decimal(0));
  if (anticipoPagado.gt(servicio.precio)) {
    throw new ErrorNegocio(
      'ANTICIPO_SUPERA_PRECIO',
      409,
      'El anticipo pagado supera el precio de ese servicio',
      { anticipoPagado: anticipoPagado.toFixed(2), precioNuevo: servicio.precio.toFixed(2) },
    );
  }
  return { id: servicio.id, nombre: servicio.nombre, precio: servicio.precio };
}

interface CitaCerrada {
  fila: FilaDetalle;
  instante: Date;
  fotoReferencia: string | null;
}

async function cerrarEnTransaccion(
  tx: Prisma.TransactionClient,
  usuarioId: string,
  id: string,
  entrada: EntradaCambiarEstadoCita,
): Promise<CitaCerrada> {
  // Bloquea la fila: las solicitudes simultaneas esperan aqui y despues ven la cita ya cerrada
  // (PO-13: TRANSICION_INVALIDA); la clave de la foto que se lee es la que se suelta (RN-AGE-A).
  await tx.$queryRaw`SELECT id FROM citas WHERE id = ${id}::uuid FOR UPDATE`;
  const instante = ahora();
  const fila = await tx.cita.findFirst({
    where: { id },
    select: { ...SELECCION_DETALLE, archivoFotoReferencia: true },
  });
  if (!fila) throw noEncontradaCita();

  // Orden de agenda.md: (2) sin membresia ACTIVO en la barberia de la cita: NO_ENCONTRADO salvo el
  // cliente duenio, que (3) recibe ACCESO_DENEGADO (RN-18, PO-07); (4) barbero no asignado:
  // NO_ENCONTRADO (D-41).
  const acceso = await accesoPersonal(tx, usuarioId, fila);
  if (acceso === 'SIN_MEMBRESIA') {
    if (fila.clienteId === usuarioId) {
      throw new ErrorNegocio('ACCESO_DENEGADO', 403, 'No tienes permiso para esta acción');
    }
    throw noEncontradaCita();
  }
  if (acceso === 'NO_ASIGNADO') throw noEncontradaCita();
  // (5) Solo desde CONFIRMADA (RN-16, PO-09) y desde la hora de inicio (RN-19, D-41).
  if (fila.estado !== 'CONFIRMADA' || fila.iniciaEn.getTime() > instante.getTime()) {
    throw transicionInvalida();
  }
  // RN-CS-C, D-105: con servicio realizado, el sugerido (y el ajuste con motivo) usan su precio.
  const realizado =
    entrada.estado === 'COMPLETADA' && entrada.servicioId !== undefined
      ? await validarServicioRealizado(tx, fila, entrada.servicioId.toLowerCase())
      : null;
  const precioFinal = realizado?.precio ?? fila.precioReserva;
  const datosPago = pagoFinal(entrada, montoSugerido(precioFinal, fila.pagos));

  // Una sola actualizacion condicionada a CONFIRMADA (respaldo del bloqueo); estado final: la foto
  // de referencia se suelta aqui y se borra tras el commit (RN-31, RN-AGE-A). D-57: completadaEn
  // se fija en el mismo update al pasar a COMPLETADA.
  const { count } = await tx.cita.updateMany({
    where: { id, estado: 'CONFIRMADA', iniciaEn: { lte: instante } },
    data: {
      estado: entrada.estado,
      archivoFotoReferencia: null,
      ...(entrada.estado === 'COMPLETADA' ? { completadaEn: instante } : {}),
      // El horario (iniciaEn, terminaEn, duracionReserva) no cambia: el tiempo ocupado fue el reservado.
      ...(realizado ? { servicioId: realizado.id, precioReserva: realizado.precio } : {}),
    },
  });
  if (count === 0) throw transicionInvalida();

  // RN-PAG-B: el Pago FINAL nace APROBADO en la misma transaccion; la fecha sale del reloj de la API.
  // Respaldo: el indice unico (citaId, tipo) rechaza un segundo FINAL (PAGO_YA_REGISTRADO).
  let pago: { id: string } | null = null;
  if (datosPago) {
    try {
      pago = await tx.pago.create({
        data: {
          citaId: id,
          barberiaId: fila.barberiaId,
          tipo: 'FINAL',
          metodo: datosPago.metodo,
          monto: datosPago.monto,
          estado: 'APROBADO',
          motivoAjuste: datosPago.motivoAjuste,
          creadoEn: instante,
        },
        select: { id: true },
      });
    } catch (error) {
      if (esDuplicado(error)) {
        throw new ErrorNegocio('PAGO_YA_REGISTRADO', 409, 'La cita ya tiene un pago registrado');
      }
      throw error;
    }
  }

  // SEG-10, RN-PAG-C: cierre de la cita con el pago en despues.
  await tx.registroAuditoria.create({
    data: {
      barberiaId: fila.barberiaId,
      actorId: usuarioId,
      accion: entrada.estado === 'COMPLETADA' ? 'CITA_COMPLETADA' : 'CITA_AUSENTE',
      tipoEntidad: 'Cita',
      entidadId: id,
      // D-105: en COMPLETADA el servicio reservado queda en antes y el realizado en despues (iguales
      // si no cambio), igual que CITA_SERVICIO_CAMBIADO.
      antes:
        entrada.estado === 'COMPLETADA'
          ? {
              estado: fila.estado,
              servicioId: fila.servicio.id,
              servicioNombre: fila.servicio.nombre,
              precioReserva: fila.precioReserva.toFixed(2),
            }
          : { estado: fila.estado },
      despues: {
        estado: entrada.estado,
        ...(entrada.estado === 'COMPLETADA'
          ? {
              servicioId: realizado?.id ?? fila.servicio.id,
              servicioNombre: realizado?.nombre ?? fila.servicio.nombre,
              precioReserva: precioFinal.toFixed(2),
            }
          : {}),
        pago:
          pago && datosPago
            ? {
                id: pago.id,
                tipo: 'FINAL',
                metodo: datosPago.metodo,
                monto: datosPago.monto.toFixed(2),
                motivoAjuste: datosPago.motivoAjuste,
              }
            : null,
      },
    },
  });

  const cerrada = await tx.cita.findFirstOrThrow({ where: { id }, select: SELECCION_DETALLE });
  // Estado final: sin foto de referencia (D-38).
  return {
    fila: cerrada,
    instante,
    fotoReferencia: fila.archivoFotoReferencia,
  };
}

// AGE-05, AGE-13, PAG-01. Solo el barbero asignado o el propietario con membresia ACTIVO. Responde la
// vista del personal con pago (nulo en AUSENTE o si el anticipo cubrio todo, D-46).
export async function cambiarEstadoCita(
  usuarioId: string,
  id: string,
  entrada: EntradaCambiarEstadoCita,
): Promise<CitaPersonal> {
  const resultado = esquemaUuid.safeParse(id);
  if (!resultado.success) throw noEncontradaCita();

  const cerrada = await baseDatos.$transaction(
    (tx) => cerrarEnTransaccion(tx, usuarioId, resultado.data.toLowerCase(), entrada),
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 10_000,
      timeout: 10_000,
    },
  );
  // Tras el commit: borra el archivo con AlmacenArchivos (T4.11) y calcula marcaCliente sin retener lock.
  eliminarFotosReferencia(cerrada.fotoReferencia === null ? [] : [cerrada.fotoReferencia]);
  const marcas = await enriquecerCitasConMarcas(
    cerrada.fila.barberiaId,
    cerrada.fila.barberia.zonaHoraria,
    [cerrada.fila],
  );
  return aCitaPersonal(cerrada.fila, cerrada.instante, null, marcas.get(cerrada.fila.id));
}

// ---------------------------------------------------------------------------------------------
// GET /citas/:id/ficha-estilo (AGE-12, IA-06, HU-IA-03, RES-14, D-38, D-41, D-43, RN-27). Solo lee.

// Foto de referencia (D-38, RN-31): URL temporal de 10 minutos; nula sin foto o en estado final
// (aunque quede una clave por borrar).
const SEGUNDOS_URL_FOTO = 10 * 60;
const ESTADOS_CON_FOTO: readonly string[] = ['PENDIENTE', 'CONFIRMADA'];

const SELECCION_FICHA = {
  id: true,
  estado: true,
  iniciaEn: true,
  notas: true,
  barberiaId: true,
  clienteId: true,
  archivoFotoReferencia: true,
  perfilBarbero: { select: { membresia: { select: { usuarioId: true } } } },
} satisfies Prisma.CitaSelect;

// Barbero asignado o propietario con membresia ACTIVO (accesoPersonal). Mismo orden que PATCH
// /estado: inexistente, ajena o id que no es UUID: NO_ENCONTRADO; cliente duenio sin membresia:
// ACCESO_DENEGADO (PO-07); barbero no asignado: NO_ENCONTRADO (D-41). La URL de la foto se pide solo
// despues del acceso. Nunca se lee la ConsultaEstilo vinculada (D-43, RN-27).
export async function fichaEstilo(usuarioId: string, id: string): Promise<FichaEstilo> {
  const resultado = esquemaUuid.safeParse(id);
  if (!resultado.success) throw noEncontradaCita();
  const fila = await baseDatos.cita.findFirst({
    where: { id: resultado.data.toLowerCase() },
    select: SELECCION_FICHA,
  });
  if (!fila) throw noEncontradaCita();

  const acceso = await accesoPersonal(baseDatos, usuarioId, fila);
  if (acceso === 'SIN_MEMBRESIA') {
    if (fila.clienteId === usuarioId) {
      throw new ErrorNegocio('ACCESO_DENEGADO', 403, 'No tienes permiso para esta acción');
    }
    throw noEncontradaCita();
  }
  if (acceso === 'NO_ASIGNADO') throw noEncontradaCita();

  // D-38: la COMPLETADA mas reciente del mismo cliente en esta barberia antes de esta cita; una
  // cita manual (sin cliente registrado) no tiene historial.
  const [previa, urlFotoReferencia] = await Promise.all([
    fila.clienteId === null
      ? null
      : baseDatos.cita.findFirst({
          where: {
            barberiaId: fila.barberiaId,
            clienteId: fila.clienteId,
            estado: 'COMPLETADA',
            iniciaEn: { lt: fila.iniciaEn },
          },
          orderBy: [{ iniciaEn: 'desc' }, { id: 'desc' }],
          select: {
            iniciaEn: true,
            servicio: { select: { id: true, nombre: true } },
            perfilBarbero: { select: { id: true, nombreVisible: true } },
          },
        }),
    fila.archivoFotoReferencia !== null && ESTADOS_CON_FOTO.includes(fila.estado)
      ? almacenArchivos().urlTemporal(fila.archivoFotoReferencia, SEGUNDOS_URL_FOTO)
      : null,
  ]);

  return {
    citaId: fila.id,
    notas: fila.notas,
    urlFotoReferencia,
    ultimoServicio: previa
      ? {
          iniciaEn: previa.iniciaEn.toISOString(),
          servicio: previa.servicio,
          barbero: previa.perfilBarbero,
        }
      : null,
  };
}
