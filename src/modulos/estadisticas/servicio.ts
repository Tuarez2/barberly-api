import { sumarIngresos } from '../../compartido/ingresos';
// Estadisticas del propietario (E5.C, EST-01 a EST-03, RN-37, RN-38, RN-EST-A, RN-EST-B, D-85).
// - Todo en la zona horaria de la barberia; las sumas y conteos van en SQL ($queryRaw parametrizado,
//   AT TIME ZONE), sin traer las citas a memoria (RNF-02). En memoria solo quedan horarios, bloqueos
//   y la auditoria de las membresias, para los minutos disponibles.
// - Ingresos con la misma regla que `compartido/ingresos.ts` (RN-37).
import { DateTime } from 'luxon';

import { intervalosActividad, type MembresiaBarbero } from '../../compartido/actividad-barberos';
import { baseDatos } from '../../compartido/base-datos';
import { MIN_COMPLETADAS_FRECUENTE } from '../../compartido/clientes-barberia';
import {
  type ConsultaEstadisticas,
  type DemandaEstadisticas,
  type Estadisticas,
  METODOS_PAGO,
  type PeriodoEstadisticas,
  type PeriodoEstadisticasRespuesta,
  type ResumenSemanal,
} from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import {
  type HorarioDia,
  type Intervalo,
  intersectarIntervalos,
  sumarMinutos,
  tramosLaborables,
} from '../../compartido/ocupacion';
import { ahora } from '../../compartido/reloj';
import { Prisma } from '../../generado/prisma/client';
import { zonaValida } from '../agenda/servicio';

const noEncontrado = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa barbería');

// ---------------------------------------------------------------------------------------------
// Periodos (RN-EST-A).

export interface RangoLocal {
  desde: string;
  hasta: string;
  inicio: Date; // inicio local de `desde`
  fin: Date; // inicio local del dia siguiente a `hasta` (exclusivo)
  dias: DateTime[]; // cada dia local, al inicio del dia
}

export interface PeriodoCalculado {
  periodo: PeriodoEstadisticas;
  actual: RangoLocal;
  anterior: RangoLocal;
}

function rangoLocal(desde: DateTime, hasta: DateTime): RangoLocal {
  const dias: DateTime[] = [];
  for (let dia = desde.startOf('day'); dia <= hasta; dia = dia.plus({ days: 1 }).startOf('day')) {
    dias.push(dia);
  }
  return {
    desde: desde.toISODate()!,
    hasta: hasta.toISODate()!,
    inicio: desde.startOf('day').toJSDate(),
    fin: hasta.plus({ days: 1 }).startOf('day').toJSDate(),
    dias,
  };
}

export function calcularPeriodo(
  consulta: Pick<ConsultaEstadisticas, 'periodo' | 'desde' | 'hasta'>,
  zona: string,
  instante: Date,
): PeriodoCalculado {
  const hoy = DateTime.fromJSDate(instante, { zone: zona }).startOf('day');
  let desde = hoy;
  let hasta = hoy;
  let anteriorDesde: DateTime;
  let anteriorHasta: DateTime;
  switch (consulta.periodo) {
    case 'hoy':
      anteriorDesde = hoy.minus({ days: 1 });
      anteriorHasta = anteriorDesde;
      break;
    case 'semana':
      desde = hoy.startOf('week'); // lunes local
      anteriorDesde = desde.minus({ weeks: 1 });
      anteriorHasta = hasta.minus({ weeks: 1 });
      break;
    case 'mes':
      desde = hoy.startOf('month');
      anteriorDesde = desde.minus({ months: 1 });
      // Luxon recorta al ultimo dia si el mes anterior es mas corto (31 mar → 28 feb).
      anteriorHasta = hasta.minus({ months: 1 });
      break;
    case 'rango': {
      desde = DateTime.fromISO(consulta.desde!, { zone: zona }).startOf('day');
      hasta = DateTime.fromISO(consulta.hasta!, { zone: zona }).startOf('day');
      const dias = Math.round(hasta.diff(desde, 'days').days) + 1;
      anteriorHasta = desde.minus({ days: 1 });
      anteriorDesde = anteriorHasta.minus({ days: dias - 1 });
      break;
    }
  }
  return {
    periodo: consulta.periodo,
    actual: rangoLocal(desde, hasta),
    anterior: rangoLocal(anteriorDesde, anteriorHasta),
  };
}

// ---------------------------------------------------------------------------------------------
// Contexto comun: barberia, zona y barberos (filtrados por barberoId).

export interface PerfilEstadisticas {
  id: string;
  nombreVisible: string;
  membresia: MembresiaBarbero;
  horarios: (HorarioDia & { diaSemana: number })[];
}

export interface ContextoEstadisticas {
  barberiaId: string;
  zona: string;
  instante: Date;
  barberoId: string | null;
  perfiles: PerfilEstadisticas[];
  periodo: PeriodoCalculado;
}

export async function cargarContexto(
  barberiaId: string,
  consulta: ConsultaEstadisticas,
): Promise<ContextoEstadisticas> {
  const barberia = await baseDatos.barberia.findFirst({
    where: { id: barberiaId },
    select: { id: true, zonaHoraria: true },
  });
  if (!barberia) throw noEncontrado();
  const zona = zonaValida(barberia);
  const barberoId = consulta.barberoId?.toLowerCase() ?? null;
  const filas = await baseDatos.perfilBarbero.findMany({
    where: { barberiaId, ...(barberoId === null ? {} : { id: barberoId }) },
    orderBy: [{ nombreVisible: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      nombreVisible: true,
      atiende: true,
      creadoEn: true,
      membresia: {
        select: { id: true, usuarioId: true, rol: true, estado: true, creadoEn: true },
      },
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
  });
  // RN-38: un barbero de otra barberia (o inexistente) no se distingue de uno que no existe.
  if (barberoId !== null && filas.length === 0) throw noEncontrado();
  const instante = ahora();
  return {
    barberiaId,
    zona,
    instante,
    barberoId,
    perfiles: filas.map((fila) => ({
      id: fila.id,
      nombreVisible: fila.nombreVisible,
      membresia: {
        perfilBarberoId: fila.id,
        barberiaId,
        membresiaId: fila.membresia.id,
        usuarioId: fila.membresia.usuarioId,
        rol: fila.membresia.rol,
        estado: fila.membresia.estado,
        creadoEn: fila.membresia.creadoEn,
        atiende: fila.atiende,
        perfilCreadoEn: fila.creadoEn,
      },
      horarios: fila.horariosAtencion,
    })),
    periodo: calcularPeriodo(consulta, zona, instante),
  };
}

// ---------------------------------------------------------------------------------------------
// Ingresos (RN-37) agrupados por barbero, dia local, metodo y si la cita quedo COMPLETADA.

interface FilaIngresos {
  barberoId: string;
  fecha: string;
  metodo: string;
  completada: boolean;
  total: Prisma.Decimal;
}

export async function ingresosAgrupados(
  contexto: ContextoEstadisticas,
  rango: RangoLocal,
): Promise<FilaIngresos[]> {
  const filtroBarbero =
    contexto.barberoId === null
      ? Prisma.empty
      : Prisma.sql`AND c."perfilBarberoId" = ${contexto.barberoId}::uuid`;
  const filas = await baseDatos.$queryRaw<
    { barberoId: string; fecha: string; metodo: string; completada: boolean; total: string }[]
  >`
    SELECT c."perfilBarberoId"::text AS "barberoId",
           to_char(c."iniciaEn" AT TIME ZONE ${contexto.zona}, 'YYYY-MM-DD') AS fecha,
           p.metodo::text AS metodo,
           (c.estado = 'COMPLETADA') AS completada,
           SUM(p.monto)::text AS total
    FROM pagos p
    JOIN citas c ON c.id = p."citaId"
    WHERE p."barberiaId" = ${contexto.barberiaId}::uuid
      AND c."barberiaId" = ${contexto.barberiaId}::uuid
      AND p.estado = 'APROBADO'
      AND c."iniciaEn" >= ${rango.inicio} AND c."iniciaEn" < ${rango.fin}
      AND (p.tipo = 'FINAL'
           OR (p.tipo = 'ANTICIPO' AND p."devolucionEstado" IS NULL AND c.estado IN ('COMPLETADA', 'CANCELADA', 'AUSENTE')))
      ${filtroBarbero}
    GROUP BY 1, 2, 3, 4
  `;
  return filas.map((fila) => ({ ...fila, total: new Prisma.Decimal(fila.total) }));
}

// ---------------------------------------------------------------------------------------------
// Ocupacion (RN-EST-B).

// Citas reservadas: ocupan el horario (CONFIRMADA, COMPLETADA, AUSENTE y PENDIENTE no vencida).
export function condicionReservada(instante: Date): Prisma.Sql {
  return Prisma.sql`(c.estado IN ('CONFIRMADA', 'COMPLETADA', 'AUSENTE')
    OR (c.estado = 'PENDIENTE' AND (c."anticipoVenceEn" IS NULL OR c."anticipoVenceEn" > ${instante})))`;
}

// La cita empieza mientras su barbero estaba ACTIVO (D-85).
export function condicionActivo(actividad: Map<string, Intervalo[]>): Prisma.Sql {
  const filas = [...actividad].flatMap(([perfilId, tramos]) =>
    tramos.map(
      ([a, b]) =>
        Prisma.sql`(${perfilId}::uuid, ${new Date(a)}::timestamptz, ${new Date(b)}::timestamptz)`,
    ),
  );
  if (filas.length === 0) return Prisma.sql`FALSE`;
  return Prisma.sql`EXISTS (
    SELECT 1 FROM (VALUES ${Prisma.join(filas)}) AS a(perfil, desde, hasta)
    WHERE a.perfil = c."perfilBarberoId" AND c."iniciaEn" >= a.desde AND c."iniciaEn" < a.hasta)`;
}

interface ConteoCitas {
  completadas: number;
  minutosReservados: number;
}

async function contarCitas(
  contexto: ContextoEstadisticas,
  rango: RangoLocal,
  actividad: Map<string, Intervalo[]>,
): Promise<ConteoCitas> {
  const filtroBarbero =
    contexto.barberoId === null
      ? Prisma.empty
      : Prisma.sql`AND c."perfilBarberoId" = ${contexto.barberoId}::uuid`;
  const [fila] = await baseDatos.$queryRaw<{ completadas: number; minutosReservados: number }[]>`
    SELECT COUNT(*) FILTER (WHERE c.estado = 'COMPLETADA')::int AS completadas,
           COALESCE(SUM(EXTRACT(EPOCH FROM (c."terminaEn" - c."iniciaEn")) / 60)
             FILTER (WHERE ${condicionReservada(contexto.instante)} AND ${condicionActivo(actividad)}),
             0)::float8 AS "minutosReservados"
    FROM citas c
    WHERE c."barberiaId" = ${contexto.barberiaId}::uuid
      AND c."iniciaEn" >= ${rango.inicio} AND c."iniciaEn" < ${rango.fin}
      ${filtroBarbero}
  `;
  return { completadas: fila?.completadas ?? 0, minutosReservados: fila?.minutosReservados ?? 0 };
}

// Minutos disponibles por barbero: horario propio del dia local menos pausa, bloqueos (APROBADO y
// PENDIENTE) y cierres, recortado a los tramos en que estuvo ACTIVO.
export async function minutosDisponibles(
  contexto: ContextoEstadisticas,
  rango: RangoLocal,
  actividad: Map<string, Intervalo[]>,
): Promise<Map<string, number>> {
  const bloqueos = await baseDatos.bloqueo.findMany({
    where: {
      barberiaId: contexto.barberiaId,
      iniciaEn: { lt: rango.fin },
      terminaEn: { gt: rango.inicio },
    },
    select: { perfilBarberoId: true, iniciaEn: true, terminaEn: true },
  });
  const resultado = new Map<string, number>();
  for (const perfil of contexto.perfiles) {
    const activos = actividad.get(perfil.id) ?? [];
    let minutos = 0;
    if (activos.length > 0) {
      for (const dia of rango.dias) {
        const horario = perfil.horarios.find((fila) => fila.diaSemana === dia.weekday % 7);
        if (!horario) continue;
        const inicioDia = dia.toMillis();
        const finDia = dia.plus({ days: 1 }).startOf('day').toMillis();
        const propios = bloqueos.filter(
          (bloqueo) =>
            (bloqueo.perfilBarberoId === null || bloqueo.perfilBarberoId === perfil.id) &&
            bloqueo.iniciaEn.getTime() < finDia &&
            bloqueo.terminaEn.getTime() > inicioDia,
        );
        minutos += sumarMinutos(
          intersectarIntervalos(tramosLaborables(dia, horario, propios), activos),
        );
      }
    }
    resultado.set(perfil.id, minutos);
  }
  return resultado;
}

// ---------------------------------------------------------------------------------------------
// Utilidades de formato.

export const redondear1 = (valor: number) => Math.round(valor * 10) / 10;

export function porcentaje(parte: number, total: number): number {
  if (total <= 0) return 0;
  return redondear1(Math.min(100, (parte / total) * 100));
}

export function variacion(actual: number, anterior: number): number | null {
  if (anterior === 0) return null;
  return redondear1(((actual - anterior) / anterior) * 100);
}

const CERO = new Prisma.Decimal(0);
const dinero = (valor: Prisma.Decimal) => valor.toFixed(2);

// ---------------------------------------------------------------------------------------------
// Indicadores de un rango.

interface IndicadoresRango {
  actividad: Map<string, Intervalo[]>;
  filasIngresos: FilaIngresos[];
  ingresos: Prisma.Decimal;
  ingresosCompletadas: Prisma.Decimal;
  completadas: number;
  ocupacion: number;
  ticketPromedio: Prisma.Decimal;
}

async function indicadoresRango(
  contexto: ContextoEstadisticas,
  rango: RangoLocal,
): Promise<IndicadoresRango> {
  const actividad = await intervalosActividad(
    contexto.perfiles.map((perfil) => perfil.membresia),
    rango.inicio,
    rango.fin,
  );
  const [filasIngresos, conteo, disponibles] = await Promise.all([
    ingresosAgrupados(contexto, rango),
    contarCitas(contexto, rango, actividad),
    minutosDisponibles(contexto, rango, actividad),
  ]);
  let ingresos = CERO;
  let ingresosCompletadas = CERO;
  for (const fila of filasIngresos) {
    ingresos = ingresos.plus(fila.total);
    if (fila.completada) ingresosCompletadas = ingresosCompletadas.plus(fila.total);
  }
  const totalDisponible = [...disponibles.values()].reduce((suma, valor) => suma + valor, 0);
  return {
    actividad,
    filasIngresos,
    ingresos,
    ingresosCompletadas,
    completadas: conteo.completadas,
    ocupacion: porcentaje(conteo.minutosReservados, totalDisponible),
    ticketPromedio:
      conteo.completadas > 0 ? ingresosCompletadas.div(conteo.completadas) : new Prisma.Decimal(0),
  };
}

// Periodo tal como lo devuelven todos los endpoints.
export function periodoRespuesta(contexto: ContextoEstadisticas): PeriodoEstadisticasRespuesta {
  const { actual, anterior } = contexto.periodo;
  return {
    periodo: contexto.periodo.periodo,
    desde: actual.desde,
    hasta: actual.hasta,
    anteriorDesde: anterior.desde,
    anteriorHasta: anterior.hasta,
    zonaHoraria: contexto.zona,
    barberoId: contexto.barberoId,
  };
}

// ---------------------------------------------------------------------------------------------
// GET /barberias/:id/estadisticas (EST-01 a EST-03, HU-EST-01).

export async function obtenerEstadisticasBasicas(barberiaId: string) {
  const barberia = await baseDatos.barberia.findFirst({
    where: { id: barberiaId },
    select: { id: true, zonaHoraria: true },
  });
  if (!barberia) throw noEncontrado();
  const actual = calcularPeriodo({ periodo: 'mes' }, zonaValida(barberia), ahora()).actual;
  const [ingresos, citas] = await Promise.all([
    sumarIngresos(baseDatos, barberiaId, actual.inicio, actual.fin),
    baseDatos.cita.count({
      where: { barberiaId, estado: 'COMPLETADA', iniciaEn: { gte: actual.inicio, lt: actual.fin } },
    }),
  ]);
  return { citas, ingresos: ingresos.toFixed(2) };
}

export async function obtenerEstadisticas(
  barberiaId: string,
  consulta: ConsultaEstadisticas,
): Promise<Estadisticas> {
  const contexto = await cargarContexto(barberiaId, consulta);
  const { actual, anterior } = contexto.periodo;
  const [ahoraRango, antes] = await Promise.all([
    indicadoresRango(contexto, actual),
    indicadoresRango(contexto, anterior),
  ]);

  const porBarbero = new Map<string, Prisma.Decimal>();
  const porDia = new Map<string, Prisma.Decimal>();
  const porMetodo = new Map<string, Prisma.Decimal>();
  for (const fila of ahoraRango.filasIngresos) {
    porBarbero.set(fila.barberoId, (porBarbero.get(fila.barberoId) ?? CERO).plus(fila.total));
    porDia.set(fila.fecha, (porDia.get(fila.fecha) ?? CERO).plus(fila.total));
    porMetodo.set(fila.metodo, (porMetodo.get(fila.metodo) ?? CERO).plus(fila.total));
  }

  // Barberos activos en el periodo o con ingresos en el (un barbero ya inactivo tambien genero
  // ingresos); el desglose suma lo mismo que el total (HU-EST-01).
  const actividad = ahoraRango.actividad;
  const barberos = contexto.perfiles
    .filter((perfil) => porBarbero.has(perfil.id) || (actividad.get(perfil.id) ?? []).length > 0)
    .map((perfil) => ({
      barberoId: perfil.id,
      nombreVisible: perfil.nombreVisible,
      total: porBarbero.get(perfil.id) ?? CERO,
    }))
    .sort((a, b) => b.total.comparedTo(a.total) || a.nombreVisible.localeCompare(b.nombreVisible));

  const ingresosActual = Number(dinero(ahoraRango.ingresos));
  const ingresosAnterior = Number(dinero(antes.ingresos));
  const ticketActual = Number(dinero(ahoraRango.ticketPromedio));
  const ticketAnterior = Number(dinero(antes.ticketPromedio));

  return {
    periodo: periodoRespuesta(contexto),
    tarjetas: {
      ingresos: {
        actual: dinero(ahoraRango.ingresos),
        anterior: dinero(antes.ingresos),
        variacion: variacion(ingresosActual, ingresosAnterior),
      },
      citas: {
        actual: ahoraRango.completadas,
        anterior: antes.completadas,
        variacion: variacion(ahoraRango.completadas, antes.completadas),
      },
      ocupacion: {
        actual: ahoraRango.ocupacion,
        anterior: antes.ocupacion,
        variacion: variacion(ahoraRango.ocupacion, antes.ocupacion),
      },
      ticketPromedio: {
        actual: dinero(ahoraRango.ticketPromedio),
        anterior: dinero(antes.ticketPromedio),
        variacion: variacion(ticketActual, ticketAnterior),
      },
    },
    ingresos: {
      total: dinero(ahoraRango.ingresos),
      porBarbero: barberos.map((fila) => ({ ...fila, total: dinero(fila.total) })),
      porDia: actual.dias.map((dia) => {
        const fecha = dia.toISODate()!;
        return { fecha, total: dinero(porDia.get(fecha) ?? CERO) };
      }),
      porMetodo: METODOS_PAGO.map((metodo) => ({
        metodo,
        total: dinero(porMetodo.get(metodo) ?? CERO),
      })),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// GET /barberias/:id/estadisticas/demanda (EST-04 a EST-06, HU-EST-02, RN-EST-B, D-85).

const TOP_SERVICIOS = 5;
const DIAS_SIN_VISITAS = 45;

function filtroBarberoSql(contexto: ContextoEstadisticas): Prisma.Sql {
  return contexto.barberoId === null
    ? Prisma.empty
    : Prisma.sql`AND c."perfilBarberoId" = ${contexto.barberoId}::uuid`;
}

async function reservadosPorBarbero(
  contexto: ContextoEstadisticas,
  rango: RangoLocal,
  actividad: Map<string, Intervalo[]>,
): Promise<Map<string, number>> {
  const filas = await baseDatos.$queryRaw<{ barberoId: string; minutos: number }[]>`
    SELECT c."perfilBarberoId"::text AS "barberoId",
           SUM(EXTRACT(EPOCH FROM (c."terminaEn" - c."iniciaEn")) / 60)::float8 AS minutos
    FROM citas c
    WHERE c."barberiaId" = ${contexto.barberiaId}::uuid
      AND c."iniciaEn" >= ${rango.inicio} AND c."iniciaEn" < ${rango.fin}
      AND ${condicionReservada(contexto.instante)}
      AND ${condicionActivo(actividad)}
      ${filtroBarberoSql(contexto)}
    GROUP BY 1
  `;
  return new Map(filas.map((fila) => [fila.barberoId, fila.minutos]));
}

async function mapaCalor(contexto: ContextoEstadisticas, rango: RangoLocal) {
  const filas = await baseDatos.$queryRaw<{ diaSemana: number; hora: number; citas: number }[]>`
    SELECT EXTRACT(ISODOW FROM c."iniciaEn" AT TIME ZONE ${contexto.zona})::int AS "diaSemana",
           EXTRACT(HOUR FROM c."iniciaEn" AT TIME ZONE ${contexto.zona})::int AS hora,
           COUNT(*)::int AS citas
    FROM citas c
    WHERE c."barberiaId" = ${contexto.barberiaId}::uuid
      AND c."iniciaEn" >= ${rango.inicio} AND c."iniciaEn" < ${rango.fin}
      AND ${condicionReservada(contexto.instante)}
      ${filtroBarberoSql(contexto)}
    GROUP BY 1, 2
    ORDER BY 1, 2
  `;
  return filas;
}

async function cancelacionesYAusencias(contexto: ContextoEstadisticas, rango: RangoLocal) {
  const [fila] = await baseDatos.$queryRaw<
    {
      total: number;
      porCliente: number;
      porPersonal: number;
      porSistema: number;
      ausencias: number;
    }[]
  >`
    SELECT COUNT(*) FILTER (WHERE c.estado = 'CANCELADA')::int AS total,
           COUNT(*) FILTER (WHERE c.estado = 'CANCELADA' AND c."canceladaPorId" IS NOT NULL
                              AND c."canceladaPorId" = c."clienteId")::int AS "porCliente",
           COUNT(*) FILTER (WHERE c.estado = 'CANCELADA' AND c."canceladaPorId" IS NOT NULL
                              AND c."canceladaPorId" IS DISTINCT FROM c."clienteId")::int AS "porPersonal",
           COUNT(*) FILTER (WHERE c.estado = 'CANCELADA' AND c."canceladaPorId" IS NULL)::int AS "porSistema",
           COUNT(*) FILTER (WHERE c.estado = 'AUSENTE')::int AS ausencias
    FROM citas c
    WHERE c."barberiaId" = ${contexto.barberiaId}::uuid
      AND c."iniciaEn" >= ${rango.inicio} AND c."iniciaEn" < ${rango.fin}
      ${filtroBarberoSql(contexto)}
  `;
  return {
    cancelaciones: {
      total: fila?.total ?? 0,
      porCliente: fila?.porCliente ?? 0,
      porPersonal: fila?.porPersonal ?? 0,
      porSistema: fila?.porSistema ?? 0,
    },
    ausencias: fila?.ausencias ?? 0,
  };
}

async function serviciosDelPeriodo(contexto: ContextoEstadisticas, rango: RangoLocal) {
  const [masSolicitados, masIngresos] = await Promise.all([
    baseDatos.$queryRaw<{ servicioId: string; nombre: string; citas: number }[]>`
      SELECT s.id::text AS "servicioId", s.nombre, COUNT(*)::int AS citas
      FROM citas c
      JOIN servicios s ON s.id = c."servicioId" AND s."barberiaId" = c."barberiaId"
      WHERE c."barberiaId" = ${contexto.barberiaId}::uuid
        AND c.estado = 'COMPLETADA'
        AND c."iniciaEn" >= ${rango.inicio} AND c."iniciaEn" < ${rango.fin}
        ${filtroBarberoSql(contexto)}
      GROUP BY s.id, s.nombre
      ORDER BY citas DESC, s.nombre ASC
      LIMIT ${TOP_SERVICIOS}
    `,
    baseDatos.$queryRaw<{ servicioId: string; nombre: string; total: string }[]>`
      SELECT s.id::text AS "servicioId", s.nombre, SUM(p.monto)::text AS total
      FROM pagos p
      JOIN citas c ON c.id = p."citaId"
      JOIN servicios s ON s.id = c."servicioId" AND s."barberiaId" = c."barberiaId"
      WHERE p."barberiaId" = ${contexto.barberiaId}::uuid
        AND c."barberiaId" = ${contexto.barberiaId}::uuid
        AND p.estado = 'APROBADO'
        AND c."iniciaEn" >= ${rango.inicio} AND c."iniciaEn" < ${rango.fin}
        AND (p.tipo = 'FINAL'
             OR (p.tipo = 'ANTICIPO' AND p."devolucionEstado" IS NULL AND c.estado IN ('COMPLETADA', 'CANCELADA', 'AUSENTE')))
        ${filtroBarberoSql(contexto)}
      GROUP BY s.id, s.nombre
      ORDER BY SUM(p.monto) DESC, s.nombre ASC
      LIMIT ${TOP_SERVICIOS}
    `,
  ]);
  return {
    masSolicitados,
    masIngresos: masIngresos.map((fila) => ({
      ...fila,
      total: dinero(new Prisma.Decimal(fila.total)),
    })),
  };
}

// EST-06, RN-27: solo lo guardado (la recomendacion y su cita), nunca fotos. Una consulta cuenta si
// es de la barberia o si termino en una cita suya (asesor general, D-48).
async function asesorDelPeriodo(contexto: ContextoEstadisticas, rango: RangoLocal) {
  const [conteo, cortes] = await Promise.all([
    baseDatos.$queryRaw<{ consultas: number; conReserva: number }[]>`
      SELECT COUNT(*)::int AS consultas,
             COUNT(*) FILTER (WHERE c.id IS NOT NULL AND c.estado <> 'CANCELADA')::int AS "conReserva"
      FROM consultas_estilo ce
      LEFT JOIN citas c ON c.id = ce."citaId" AND c."barberiaId" = ${contexto.barberiaId}::uuid
      WHERE ce."creadoEn" >= ${rango.inicio} AND ce."creadoEn" < ${rango.fin}
        AND (ce."barberiaId" = ${contexto.barberiaId}::uuid OR c.id IS NOT NULL)
    `,
    baseDatos.$queryRaw<{ servicioId: string; nombre: string; veces: number }[]>`
      -- D-131: dos cortes de una consulta pueden llevar al mismo servicio; cuenta una vez.
      SELECT s.id::text AS "servicioId", s.nombre, COUNT(DISTINCT ce.id)::int AS veces
      FROM consultas_estilo ce
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(ce.recomendaciones) = 'array' THEN ce.recomendaciones ELSE '[]'::jsonb END
      ) AS e(elemento)
      JOIN servicios s ON s.id::text = e.elemento->>'servicioId'
                      AND s."barberiaId" = ${contexto.barberiaId}::uuid
      WHERE ce."barberiaId" = ${contexto.barberiaId}::uuid
        AND ce."creadoEn" >= ${rango.inicio} AND ce."creadoEn" < ${rango.fin}
      GROUP BY s.id, s.nombre
      ORDER BY veces DESC, s.nombre ASC
      LIMIT ${TOP_SERVICIOS}
    `,
  ]);
  const consultas = conteo[0]?.consultas ?? 0;
  const conReserva = conteo[0]?.conReserva ?? 0;
  return {
    consultas,
    conReserva,
    conversion: porcentaje(conReserva, consultas),
    cortesMasRecomendados: cortes,
  };
}

// EST-07, RN-EST-C. Cliente = clienteId; una cita sin cuenta se suma a la cuenta con su mismo
// telefono si esa cuenta tiene historial en la barberia (D-82), si no cuenta aparte por telefono.
// Nuevo tiene prioridad sobre frecuente; frecuente = 5 o mas COMPLETADA hasta el fin del periodo.
async function clientesDelPeriodo(contexto: ContextoEstadisticas, rango: RangoLocal) {
  const hoy = DateTime.fromJSDate(contexto.instante, { zone: contexto.zona }).startOf('day');
  // "Hace 45 dias o mas": su ultimo dia local es hoy - 45 o antes.
  const limiteSinVisitas = hoy.minus({ days: DIAS_SIN_VISITAS - 1 }).toJSDate();
  const [fila] = await baseDatos.$queryRaw<
    {
      total: number;
      nuevos: number;
      frecuentes: number;
      recurrentes: number;
      sinVisitas45: number;
    }[]
  >`
    WITH tel AS (
      SELECT DISTINCT ON (u.telefono) u.telefono, u.id
      FROM citas c
      JOIN usuarios u ON u.id = c."clienteId"
      WHERE c."barberiaId" = ${contexto.barberiaId}::uuid
        AND u.telefono IS NOT NULL
        AND c.estado IN ('COMPLETADA', 'AUSENTE')
      ORDER BY u.telefono, u.id
    ),
    base AS (
      SELECT COALESCE(c."clienteId"::text, t.id::text, 'tel:' || c."telefonoCliente") AS clave,
             c.estado, c."iniciaEn", c."anticipoVenceEn"
      FROM citas c
      LEFT JOIN tel t ON c."clienteId" IS NULL AND t.telefono = c."telefonoCliente"
      WHERE c."barberiaId" = ${contexto.barberiaId}::uuid
        AND (c."clienteId" IS NOT NULL OR c."telefonoCliente" IS NOT NULL)
        ${filtroBarberoSql(contexto)}
    ),
    por_cliente AS (
      SELECT clave,
             MIN("iniciaEn") FILTER (WHERE estado = 'COMPLETADA') AS primera,
             MAX("iniciaEn") FILTER (WHERE estado = 'COMPLETADA') AS ultima,
             COUNT(*) FILTER (WHERE estado = 'COMPLETADA' AND "iniciaEn" < ${rango.fin}) AS "hastaFin",
             COUNT(*) FILTER (WHERE estado = 'COMPLETADA'
                                AND "iniciaEn" >= ${rango.inicio} AND "iniciaEn" < ${rango.fin}) AS "enPeriodo",
             BOOL_OR("iniciaEn" > ${contexto.instante}
                     AND (estado = 'CONFIRMADA'
                          OR (estado = 'PENDIENTE'
                              AND ("anticipoVenceEn" IS NULL OR "anticipoVenceEn" > ${contexto.instante}))))
               AS futura
      FROM base
      GROUP BY clave
    )
    SELECT COUNT(*) FILTER (WHERE "enPeriodo" > 0)::int AS total,
           COUNT(*) FILTER (WHERE "enPeriodo" > 0 AND primera >= ${rango.inicio})::int AS nuevos,
           COUNT(*) FILTER (WHERE "enPeriodo" > 0 AND primera < ${rango.inicio} AND "hastaFin" >= ${MIN_COMPLETADAS_FRECUENTE})::int AS frecuentes,
           COUNT(*) FILTER (WHERE "enPeriodo" > 0 AND primera < ${rango.inicio} AND "hastaFin" < ${MIN_COMPLETADAS_FRECUENTE})::int AS recurrentes,
           COUNT(*) FILTER (WHERE ultima < ${limiteSinVisitas} AND NOT COALESCE(futura, FALSE))::int AS "sinVisitas45"
    FROM por_cliente
  `;
  return {
    total: fila?.total ?? 0,
    nuevos: fila?.nuevos ?? 0,
    frecuentes: fila?.frecuentes ?? 0,
    recurrentes: fila?.recurrentes ?? 0,
    sinVisitas45: fila?.sinVisitas45 ?? 0,
  };
}

export async function obtenerDemanda(
  barberiaId: string,
  consulta: ConsultaEstadisticas,
): Promise<DemandaEstadisticas> {
  const contexto = await cargarContexto(barberiaId, consulta);
  const rango = contexto.periodo.actual;
  const actividad = await intervalosActividad(
    contexto.perfiles.map((perfil) => perfil.membresia),
    rango.inicio,
    rango.fin,
  );
  const [reservados, disponibles, mapa, cancelaciones, servicios, asesor, clientes] =
    await Promise.all([
      reservadosPorBarbero(contexto, rango, actividad),
      minutosDisponibles(contexto, rango, actividad),
      mapaCalor(contexto, rango),
      cancelacionesYAusencias(contexto, rango),
      serviciosDelPeriodo(contexto, rango),
      asesorDelPeriodo(contexto, rango),
      clientesDelPeriodo(contexto, rango),
    ]);

  const porBarbero = contexto.perfiles
    .filter((perfil) => (actividad.get(perfil.id) ?? []).length > 0 || reservados.has(perfil.id))
    .map((perfil) => {
      const minutosReservados = Math.round(reservados.get(perfil.id) ?? 0);
      const minutosDisponibles = Math.round(disponibles.get(perfil.id) ?? 0);
      return {
        barberoId: perfil.id,
        nombreVisible: perfil.nombreVisible,
        ocupacion: porcentaje(minutosReservados, minutosDisponibles),
        minutosReservados,
        minutosDisponibles,
      };
    });
  const totalReservados = [...reservados.values()].reduce((suma, valor) => suma + valor, 0);
  const totalDisponibles = [...disponibles.values()].reduce((suma, valor) => suma + valor, 0);

  return {
    periodo: periodoRespuesta(contexto),
    ocupacion: { total: porcentaje(totalReservados, totalDisponibles), porBarbero },
    mapaCalor: mapa,
    ...cancelaciones,
    servicios,
    asesor,
    clientes,
  };
}

// ---------------------------------------------------------------------------------------------
// GET /barberias/:id/estadisticas/resumen-semanal (IA-12, RN-EST-E, D-85): el ultimo LISTO o null.

export async function obtenerResumenSemanal(barberiaId: string): Promise<ResumenSemanal | null> {
  const fila = await baseDatos.resumenSemanal.findFirst({
    where: { barberiaId, estado: 'LISTO' },
    orderBy: { semanaInicio: 'desc' },
    select: {
      semanaInicio: true,
      origen: true,
      texto: true,
      recomendacion: true,
      actualizadoEn: true,
    },
  });
  // La restriccion ck_resumenes_semanales_listo_completo garantiza los tres campos en LISTO.
  if (!fila || fila.origen === null || fila.texto === null || fila.recomendacion === null) {
    return null;
  }
  const inicio = DateTime.fromJSDate(fila.semanaInicio, { zone: 'utc' });
  return {
    semanaInicio: inicio.toISODate()!,
    semanaFin: inicio.plus({ days: 6 }).toISODate()!,
    origen: fila.origen,
    texto: fila.texto,
    recomendacion: fila.recomendacion,
    generadoEn: fila.actualizadoEn.toISOString(),
  };
}
