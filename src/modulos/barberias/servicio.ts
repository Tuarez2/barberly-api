// Logica de barberias (AUT-10, HU-AUT-03, BUS-01 a BUS-08, HU-BUS-01 a HU-BUS-03, D-07, D-13, D-31, D-32).
import { baseDatos } from '../../compartido/base-datos';
import {
  esCodigoEstiloCorte,
  esquemaUuid,
  type CodigoEstiloCorte,
  type MiniaturaPortafolio,
} from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { perfilDePortafolioPublico } from '../../compartido/portafolio-publico';
import { redesDisponibles } from '../../compartido/redes-sociales';
import { funcionalidadDisponible } from '../../compartido/plan';
import { nuevaPrueba } from '../../compartido/suscripcion';
import {
  filtroBarberoActivo,
  filtroSuscripcionVigente,
  sqlBarberiaAceptaReservas,
  sqlSuscripcionPermiteReservas,
} from '../../compartido/publicacion';
import { ahora } from '../../compartido/reloj';
import { urlPublicaArchivo } from '../../compartido/urls-archivos';
import { Prisma } from '../../generado/prisma/client';
import { reglasCompletas, reglasPublicas, SELECCION_REGLAS } from '../administracion/reglas';
import { primerHorarioLibre, primerosTurnos } from '../reservas/servicio';
import { proximasAperturas } from './proxima-apertura';
import { repartirFotos } from './reparto-fotos';
import type {
  BarberiaListada,
  BarberiaRegistrada,
  BarberoBarberia,
  ConsultaBarberias,
  ConsultaBarberosBarberia,
  ConsultaProximosTurnos,
  DetalleBarberia,
  EntradaRegistroBarberia,
  PerfilBarberoReserva,
  RespuestaBarberosBarberia,
  RespuestaProximosTurnos,
  RespuestaListadoBarberias,
  RespuestaServiciosBarberia,
} from './esquemas';

// BUS-02: % y _ literales en ILIKE (se escapan con barra invertida, ESCAPE en la consulta).
function patronContiene(texto: string): string {
  return `%${texto.replace(/[\\%_]/g, '\\$&')}%`;
}

// D-140: q se busca palabra por palabra; a partir de la sexta se ignoran, para acotar la consulta.
const MAXIMO_PALABRAS_BUSQUEDA = 6;

// Una palabra en el nombre, la direccion o un servicio activo de la barberia b.
function sqlContienePalabra(palabra: string): Prisma.Sql {
  const patron = patronContiene(palabra);
  return Prisma.sql`(unaccent(b."nombre") ILIKE unaccent(${patron}) ESCAPE '\\'
    OR unaccent(b."direccion") ILIKE unaccent(${patron}) ESCAPE '\\'
    OR EXISTS (
      SELECT 1 FROM "servicios" s
      WHERE s."barberiaId" = b."id" AND s."activo"
        AND unaccent(s."nombre") ILIKE unaccent(${patron}) ESCAPE '\\'
    ))`;
}

// Hora local de la barberia b en el instante dado: l."momento" (timestamp sin zona). El instante va
// como ISO 8601 con "Z" y ::timestamptz: no depende de como @prisma/adapter-pg serializa un Date ni
// de la zona de la sesion.
function sqlMomentoLocal(instanteIso: string): Prisma.Sql {
  return Prisma.sql`CROSS JOIN LATERAL (
      SELECT (${instanteIso}::timestamptz AT TIME ZONE b."zonaHoraria") AS "momento"
    ) l`;
}

// D-31, BUS-03: la barberia b (con l de sqlMomentoLocal) esta abierta en el instante: horario general
// del dia (0 = domingo), apertura inclusive, cierre y pausa exclusivos, y sin Bloqueo de toda la
// barberia que cubra el instante. Lo usan el listado y el detalle.
function sqlAbierta(instanteIso: string): Prisma.Sql {
  return Prisma.sql`(
        EXISTS (
          SELECT 1 FROM "horarios_atencion" h
          WHERE h."barberiaId" = b."id" AND h."perfilBarberoId" IS NULL
            AND h."diaSemana" = EXTRACT(DOW FROM l."momento")::int
            AND h."horaApertura"::time <= l."momento"::time
            AND l."momento"::time < h."horaCierre"::time
            AND NOT (
              h."inicioPausa" IS NOT NULL AND h."finPausa" IS NOT NULL
              AND h."inicioPausa"::time <= l."momento"::time
              AND l."momento"::time < h."finPausa"::time
            )
        )
        AND NOT EXISTS (
          SELECT 1 FROM "bloqueos" k
          WHERE k."barberiaId" = b."id" AND k."perfilBarberoId" IS NULL
            AND k."iniciaEn" <= ${instanteIso}::timestamptz AND ${instanteIso}::timestamptz < k."terminaEn"
        )
      )`;
}

// T8.18, D-58: tope de candidatas que libreHoy evalua con la disponibilidad de reservas.
export const TOPE_CANDIDATAS_LIBRE_HOY = 100;
// Evaluaciones de disponibilidad en paralelo (cada una hace 7 consultas pequenas).
const CONCURRENCIA_DISPONIBILIDAD = 5;
// RN-BUS-B, D-144: minimo de resenas para contar la calificacion (filtro y orden).
const MINIMO_RESENAS_VALORACION = 3;
// D-144: lo que se considera cerca en el orden recomendado.
const RADIO_CERCA_KM = 25;

interface FilaListado {
  id: string;
  nombre: string;
  direccion: string;
  archivoPortada: string | null;
  zonaHoraria: string;
  abierta: boolean;
  visibleParaClientes: boolean;
  fechaRegresoEn: Date | string | null;
  calificacionPromedio: string | number;
  totalResenas: number;
  esFavorita: boolean;
  distanciaExacta: number | null;
  precioDesde: string | number | null;
}

// Distancia Haversine (km, R = 6371) entre la barberia b y lat/lng. lat y lng son parametros de
// Prisma.sql: solo viven durante la consulta (RN-BUS-A). Sin coordenadas, NULL.
export function sqlDistancia(coordenadas: { lat: number; lng: number } | undefined): Prisma.Sql {
  if (!coordenadas) return Prisma.sql`NULL::float8`;
  const { lat, lng } = coordenadas;
  return Prisma.sql`CASE WHEN b."latitud" IS NULL OR b."longitud" IS NULL THEN NULL::float8 ELSE
      2 * 6371 * asin(sqrt(least(1::float8,
        power(sin(radians(b."latitud"::float8 - ${lat}::float8) / 2), 2)
        + cos(radians(${lat}::float8)) * cos(radians(b."latitud"::float8))
          * power(sin(radians(b."longitud"::float8 - ${lng}::float8) / 2), 2))))
    END`;
}

// D-33: el barbero (membresia ACTIVO y Usuario activo) ofrece el servicio s de la barberia b.
const SQL_BARBERO_ACTIVO_OFRECE = Prisma.sql`EXISTS (
  SELECT 1 FROM "servicios_barbero" sb
  JOIN "perfiles_barbero" pb ON pb."id" = sb."perfilBarberoId" AND pb."barberiaId" = sb."barberiaId"
  JOIN "membresias" m ON m."id" = pb."membresiaId"
  JOIN "usuarios" u ON u."id" = m."usuarioId"
  WHERE sb."barberiaId" = b."id" AND sb."servicioId" = s."id" AND pb."atiende" AND m."estado" = 'ACTIVO' AND u."activo"
)`;

// D-115: para un invitado (usuarioId nulo) no hay favoritas ni membresia: se devuelve FALSE fijo y
// nunca se compara contra un uuid nulo.
function sqlEsFavorita(usuarioId: string | null): Prisma.Sql {
  if (usuarioId === null) return Prisma.sql`FALSE`;
  return Prisma.sql`EXISTS (
        SELECT 1 FROM "favoritos" f WHERE f."barberiaId" = b."id" AND f."usuarioId" = ${usuarioId}::uuid
      )`;
}

function sqlEsMiembro(usuarioId: string | null): Prisma.Sql {
  if (usuarioId === null) return Prisma.sql`FALSE`;
  return Prisma.sql`EXISTS (
        SELECT 1 FROM "membresias" m
        WHERE m."barberiaId" = b."id" AND m."usuarioId" = ${usuarioId}::uuid AND m."estado" = 'ACTIVO'
      )`;
}

// Columnas de esquemaBarberiaListada que salen de SQL (el unico origen de las filas del listado) para
// las barberias b (con l de sqlMomentoLocal) que cumplan los filtros.
// Por defecto usa SQL_BARBERIA_ACEPTA_RESERVAS (O4/D-83, listo para S4); solo favoritas=true incluye
// barberias pausadas (activas y publicadas) con abierta=false y sin proximoHorarioHoy.
function sqlFilasBase(
  usuarioId: string | null,
  instanteIso: string,
  coordenadas: { lat: number; lng: number } | undefined,
  filtros: Prisma.Sql[],
  incluirPausadas = false,
): Prisma.Sql {
  const filtroBase = incluirPausadas
    ? Prisma.sql`b."activo" AND b."publicada"`
    : sqlBarberiaAceptaReservas(instanteIso);
  return Prisma.sql`
    SELECT b."id", b."nombre", b."direccion", b."archivoPortada", b."zonaHoraria",
      CASE WHEN b."visibleParaClientes" AND ${sqlSuscripcionPermiteReservas(instanteIso)} THEN ${sqlAbierta(instanteIso)} ELSE FALSE END AS "abierta",
      (b."visibleParaClientes" AND ${sqlSuscripcionPermiteReservas(instanteIso)}) AS "visibleParaClientes",
      CASE WHEN ${sqlSuscripcionPermiteReservas(instanteIso)} THEN b."fechaRegresoEn" END AS "fechaRegresoEn",
      b."calificacionPromedio", b."totalResenas",
      ${sqlEsFavorita(usuarioId)} AS "esFavorita",
      ${sqlDistancia(coordenadas)} AS "distanciaExacta",
      (SELECT min(s."precio")::text FROM "servicios" s WHERE s."barberiaId" = b."id" AND s."activo") AS "precioDesde"
    FROM "barberias" b ${sqlMomentoLocal(instanteIso)}
    WHERE ${filtroBase}${filtros.length > 0 ? Prisma.sql` AND ${Prisma.join(filtros, ' AND ')}` : Prisma.empty}`;
}

// Unico constructor de filas del listado (esquemaBarberiaListada): lo usan GET /barberias y
// GET /asesor-estilo/barberias.
export function aBarberiaListada(
  fila: FilaListado,
  proximoHorarioHoy: string | null,
  abreEn: string | null = null,
  proximoHorarioManana: string | null = null,
): BarberiaListada {
  return {
    id: fila.id,
    nombre: fila.nombre,
    direccion: fila.direccion,
    urlPortada: urlPublicaArchivo(fila.archivoPortada),
    zonaHoraria: fila.zonaHoraria,
    abierta: fila.visibleParaClientes ? fila.abierta : false,
    calificacionPromedio: Number(fila.calificacionPromedio).toFixed(2),
    totalResenas: fila.totalResenas,
    esFavorita: fila.esFavorita,
    distanciaKm: fila.distanciaExacta === null ? null : Math.round(fila.distanciaExacta * 10) / 10,
    proximoHorarioHoy: fila.visibleParaClientes ? proximoHorarioHoy : null,
    proximoHorarioManana: fila.visibleParaClientes ? proximoHorarioManana : null,
    // D-118: solo una barberia cerrada y visible tiene proxima apertura.
    abreEn: fila.visibleParaClientes && !fila.abierta ? abreEn : null,
    precioDesde: new Prisma.Decimal(fila.precioDesde ?? 0).toFixed(2),
    visibleParaClientes: fila.visibleParaClientes,
    fechaRegresoEn: fila.fechaRegresoEn ? new Date(fila.fechaRegresoEn).toISOString() : null,
  };
}

// Tope global del proceso para los calculos de disponibilidad del listado (cada uno usa varias
// conexiones del pool): ninguna combinacion de peticiones pasa de este numero a la vez.
const MAXIMO_CALCULOS_SIMULTANEOS = 4;
let calculosEnCurso = 0;
const colaCalculos: (() => void)[] = [];

async function conSemaforo<R>(tarea: () => Promise<R>): Promise<R> {
  if (calculosEnCurso >= MAXIMO_CALCULOS_SIMULTANEOS) {
    await new Promise<void>((continuar) => colaCalculos.push(continuar));
  } else {
    calculosEnCurso += 1;
  }
  try {
    return await tarea();
  } finally {
    const siguiente = colaCalculos.shift();
    if (siguiente)
      siguiente(); // el cupo pasa directo al siguiente en espera
    else calculosEnCurso -= 1;
  }
}

// Ejecuta tareas con a lo sumo `limite` en paralelo y conserva el orden de entrada.
async function enParalelo<T, R>(
  entradas: T[],
  limite: number,
  tarea: (entrada: T) => Promise<R>,
): Promise<R[]> {
  const resultados: R[] = new Array<R>(entradas.length);
  let siguiente = 0;
  const trabajador = async (): Promise<void> => {
    while (siguiente < entradas.length) {
      const indice = siguiente;
      siguiente += 1;
      resultados[indice] = await tarea(entradas[indice] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, entradas.length) }, trabajador));
  return resultados;
}

// La barberia b: nombre de servicio que coincide con el filtro (D-144), o cualquiera sin filtro.
function sqlServicioCoincide(servicio: string | undefined): Prisma.Sql {
  if (servicio === undefined) return Prisma.sql`TRUE`;
  return Prisma.sql`unaccent(s."nombre") ILIKE unaccent(${patronContiene(servicio)}) ESCAPE '\\'`;
}

// D-58: servicio activo mas corto ofrecido por un barbero activo, por barberia (la duracion minima
// con que se calcula la hora libre); con el filtro `servicio`, el mas corto que coincide (D-144).
// Una consulta para todas las ids.
async function servicioMasCortoPorBarberia(
  ids: string[],
  servicio?: string,
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const filas = await baseDatos.$queryRaw<{ barberiaId: string; servicioId: string }[]>`
    SELECT DISTINCT ON (b."id") b."id" AS "barberiaId", s."id" AS "servicioId"
    FROM "barberias" b
    JOIN "servicios" s ON s."barberiaId" = b."id" AND s."activo"
    WHERE b."id" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
      AND ${SQL_BARBERO_ACTIVO_OFRECE}
      AND ${sqlServicioCoincide(servicio)}
    ORDER BY b."id", s."duracionMinutos" ASC, s."id" ASC`;
  return new Map(filas.map((fila) => [fila.barberiaId, fila.servicioId]));
}

// Primera hora libre (ISO UTC o null) de cada barberia, hoy o `diasDesdeHoy` despues, con el calculo
// de disponibilidad de reservas, como mucho 5 a la vez.
async function proximosHorarios(
  ids: string[],
  diasDesdeHoy: number,
  servicio?: string,
): Promise<Map<string, string | null>> {
  const servicios = await servicioMasCortoPorBarberia(ids, servicio);
  const evaluados = await enParalelo(ids, CONCURRENCIA_DISPONIBILIDAD, async (id) => {
    const servicioId = servicios.get(id);
    return [
      id,
      servicioId === undefined
        ? null
        : await conSemaforo(() => primerHorarioLibre(id, servicioId, diasDesdeHoy)),
    ] as const;
  });
  return new Map(evaluados);
}

// D-118: abreEn de las cerradas y visibles de las filas (la pagina devuelta), por lote.
function aperturasDeCerradas(filas: FilaListado[]): Promise<Map<string, string | null>> {
  return proximasAperturas(
    filas
      .filter((fila) => fila.visibleParaClientes && !fila.abierta)
      .map((fila) => ({ id: fila.id, zonaHoraria: fila.zonaHoraria })),
    ahora(),
  );
}

// Barberias visibles con esos ids (con esFavorita, precioDesde, proximoHorarioHoy y, si hay lat y
// lng, distanciaKm): las filas del listado para GET /asesor-estilo/barberias, por el mismo
// constructor.
export async function listadasPorIds(
  ids: string[],
  usuarioId: string,
  coordenadas?: { lat: number; lng: number },
): Promise<Map<string, BarberiaListada>> {
  if (ids.length === 0) return new Map();
  const instanteIso = ahora().toISOString();
  const filas = await baseDatos.$queryRaw<FilaListado[]>(
    sqlFilasBase(usuarioId, instanteIso, coordenadas, [
      Prisma.sql`b."id" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})`,
    ]),
  );
  const proximos = await proximosHorarios(
    filas.map((fila) => fila.id),
    0,
  );
  const aperturas = await aperturasDeCerradas(filas);
  return new Map(
    filas.map((fila) => [
      fila.id,
      aBarberiaListada(fila, proximos.get(fila.id) ?? null, aperturas.get(fila.id) ?? null),
    ]),
  );
}

// Desempate por nombre e id: la paginacion es estable. RN-BUS-B (D-144): "Mejor valoradas" no oculta;
// las de menos de 3 resenas van al final, por nombre. Sin coordenadas, al final en cercania.
function sqlOrden(
  orden: ConsultaBarberias['orden'],
  hayCoordenadas: boolean,
  conResenas: Prisma.Sql,
): Prisma.Sql {
  // D-118: primero las abiertas, luego las cerradas y al final las pausadas.
  const apertura = Prisma.sql`CASE WHEN c."abierta" THEN 0 WHEN c."visibleParaClientes" THEN 1 ELSE 2 END`;
  const desempate = Prisma.sql`c."nombre" ASC, c."id" ASC`;
  if (orden === 'cercania') {
    return Prisma.sql`c."distanciaExacta" ASC NULLS LAST, ${desempate}`;
  }
  if (orden === 'valoracion') {
    return Prisma.sql`CASE WHEN ${conResenas} THEN 0 ELSE 1 END ASC,
      CASE WHEN ${conResenas} THEN c."calificacionPromedio" END DESC NULLS LAST,
      CASE WHEN ${conResenas} THEN c."totalResenas" END DESC NULLS LAST, ${desempate}`;
  }
  if (orden === 'recomendado' && hayCoordenadas) {
    // D-144: hasta 25 km, abiertas primero; mas lejos, solo por distancia; al final, sin coordenadas.
    const cerca = Prisma.sql`c."distanciaExacta" <= ${RADIO_CERCA_KM}`;
    return Prisma.sql`CASE WHEN ${cerca} THEN 0 WHEN c."distanciaExacta" IS NOT NULL THEN 1 ELSE 2 END ASC,
      CASE WHEN ${cerca} THEN ${apertura} ELSE 0 END ASC,
      c."distanciaExacta" ASC NULLS LAST, ${desempate}`;
  }
  return Prisma.sql`${apertura} ASC, ${desempate}`;
}

// BUS-01 a BUS-04, BUS-09, D-07, D-31, D-58. Consultas etiquetadas (Prisma.sql, sin concatenar texto):
// - Solo activas y publicadas; el listado es publico, tambien para sus miembros (D-32).
// - q (cada palabra en el nombre, la direccion o un servicio activo, D-140) y servicio sin tildes
//   ni mayusculas: unaccent en ambos lados con ILIKE.
// - abierta en la zona horaria de cada barberia (sqlAbierta).
// - Orden, distancia y paginacion en SQL; lat y lng solo como parametros (RN-BUS-A).
// - libreHoy y libreManana (D-144): prefiltro SQL, disponibilidad de las primeras 100 candidatas en el
//   orden pedido y paginacion despues.
export async function listar(
  consulta: ConsultaBarberias,
  usuarioId: string | null,
): Promise<RespuestaListadoBarberias> {
  // D-115: las favoritas son del usuario; sin sesion no hay a quien mirarlas.
  if (usuarioId === null && consulta.favoritas === true) {
    throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  }
  const instanteIso = ahora().toISOString();
  const coordenadas =
    consulta.lat !== undefined && consulta.lng !== undefined
      ? { lat: consulta.lat, lng: consulta.lng }
      : undefined;
  const filtros: Prisma.Sql[] = [];
  if (consulta.q !== undefined) {
    // Todas las palabras deben aparecer, cada una donde sea.
    const palabras = consulta.q.split(/\s+/).slice(0, MAXIMO_PALABRAS_BUSQUEDA);
    filtros.push(...palabras.map(sqlContienePalabra));
  }
  if (consulta.servicio !== undefined) {
    filtros.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "servicios" s
      WHERE s."barberiaId" = b."id" AND s."activo"
        AND unaccent(s."nombre") ILIKE unaccent(${patronContiene(consulta.servicio)}) ESCAPE '\\'
    )`);
  }
  if (consulta.favoritas === true) filtros.push(sqlEsFavorita(usuarioId));
  // D-144: 0 = libre hoy, 1 = libre manana, null = sin ese filtro.
  const diaLibre = consulta.libreHoy === true ? 0 : consulta.libreManana === true ? 1 : null;
  if (diaLibre !== null) {
    // Prefiltro barato: horario general ese dia (hoy, con el cierre aun por llegar), sin un Bloqueo
    // de toda la barberia que lo tape y con un servicio activo (el filtrado) de un barbero activo.
    const dia = Prisma.sql`(l."momento" + make_interval(days => ${diaLibre}::int))`;
    const quedaHoy =
      diaLibre === 0 ? Prisma.sql`AND h."horaCierre"::time > l."momento"::time` : Prisma.empty;
    const bloqueado =
      diaLibre === 0
        ? Prisma.sql`k."iniciaEn" <= ${instanteIso}::timestamptz AND ${instanteIso}::timestamptz < k."terminaEn"`
        : Prisma.sql`k."iniciaEn" <= (date_trunc('day', ${dia}) AT TIME ZONE b."zonaHoraria")
          AND k."terminaEn" >= ((date_trunc('day', ${dia}) + interval '1 day') AT TIME ZONE b."zonaHoraria")`;
    filtros.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "horarios_atencion" h
      WHERE h."barberiaId" = b."id" AND h."perfilBarberoId" IS NULL
        AND h."diaSemana" = EXTRACT(DOW FROM ${dia})::int
        ${quedaHoy}
    ) AND NOT EXISTS (
      SELECT 1 FROM "bloqueos" k
      WHERE k."barberiaId" = b."id" AND k."perfilBarberoId" IS NULL AND ${bloqueado}
    ) AND EXISTS (
      SELECT 1 FROM "servicios" s WHERE s."barberiaId" = b."id" AND s."activo"
        AND ${SQL_BARBERO_ACTIVO_OFRECE} AND ${sqlServicioCoincide(consulta.servicio)}
    ) AND b."diasMaxAnticipacion" >= ${diaLibre}::int`);
  }

  // O4 (D-83): en favoritas=true (sin filtros que exigen disponibilidad real) se incluyen barberias
  // pausadas para mostrarlas como "Cerrada temporalmente" sin boton de reservar.
  const incluirPausadas =
    consulta.favoritas === true && diaLibre === null && consulta.abierta !== true;
  const candidatas = sqlFilasBase(usuarioId, instanteIso, coordenadas, filtros, incluirPausadas);
  const condiciones: Prisma.Sql[] = [];
  if (consulta.abierta === true) condiciones.push(Prisma.sql`c."abierta"`);
  if (consulta.radioKm !== undefined) {
    // Sin redondear y sin las que no tienen coordenadas (NULL nunca cumple).
    condiciones.push(Prisma.sql`c."distanciaExacta" <= ${consulta.radioKm}`);
  }
  const conResenas = Prisma.sql`c."totalResenas" >= ${MINIMO_RESENAS_VALORACION}`;
  if (consulta.calificacionMinima !== undefined) {
    // Como se muestra: un decimal. 3.96 se ve «4.0» y entra con 4.
    condiciones.push(
      Prisma.sql`${conResenas} AND round(c."calificacionPromedio"::numeric, 1) >= ${String(consulta.calificacionMinima)}::numeric`,
    );
  }
  const donde =
    condiciones.length > 0 ? Prisma.sql`WHERE ${Prisma.join(condiciones, ' AND ')}` : Prisma.empty;
  const ordenSql = sqlOrden(consulta.orden, coordenadas !== undefined, conResenas);

  if (diaLibre !== null) {
    const filas = await baseDatos.$queryRaw<FilaListado[]>`
      SELECT c.* FROM (${candidatas}) c ${donde}
      ORDER BY ${ordenSql}
      LIMIT ${TOPE_CANDIDATAS_LIBRE_HOY}`;
    const delDia = await proximosHorarios(
      filas.map((fila) => fila.id),
      diaLibre,
      consulta.servicio,
    );
    const libres = filas.filter((fila) => (delDia.get(fila.id) ?? null) !== null);
    const desplazamiento = (consulta.pagina - 1) * consulta.limite;
    const pagina = libres.slice(desplazamiento, desplazamiento + consulta.limite);
    // Con libreManana, la hora de hoy solo se calcula para la pagina devuelta.
    const deHoy =
      diaLibre === 0
        ? delDia
        : await proximosHorarios(
            pagina.map((fila) => fila.id),
            0,
            consulta.servicio,
          );
    const aperturas = await aperturasDeCerradas(pagina);
    return {
      datos: pagina.map((fila) =>
        aBarberiaListada(
          fila,
          deHoy.get(fila.id) ?? null,
          aperturas.get(fila.id) ?? null,
          diaLibre === 1 ? (delDia.get(fila.id) ?? null) : null,
        ),
      ),
      meta: { pagina: consulta.pagina, limite: consulta.limite, total: libres.length },
    };
  }

  const desplazamiento = (consulta.pagina - 1) * consulta.limite;
  const [filas, conteo] = await baseDatos.$transaction([
    baseDatos.$queryRaw<FilaListado[]>`
      SELECT c.* FROM (${candidatas}) c ${donde}
      ORDER BY ${ordenSql}
      LIMIT ${consulta.limite} OFFSET ${desplazamiento}`,
    baseDatos.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS "total" FROM (${candidatas}) c ${donde}`,
  ]);
  // La hora de hoy solo para la pagina devuelta y solo para barberias que aceptan reservas.
  const proximos = await proximosHorarios(
    filas.filter((fila) => fila.visibleParaClientes).map((fila) => fila.id),
    0,
    consulta.servicio,
  );
  const aperturas = await aperturasDeCerradas(filas);
  return {
    datos: filas.map((fila) =>
      aBarberiaListada(fila, proximos.get(fila.id) ?? null, aperturas.get(fila.id) ?? null),
    ),
    meta: { pagina: consulta.pagina, limite: consulta.limite, total: conteo[0]?.total ?? 0 },
  };
}

const noEncontrado = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa barbería');

// El id de la ruta que no es UUID responde NO_ENCONTRADO (no DATOS_INVALIDOS), como contextoBarberia.
function idBarberia(id: string): string {
  const resultado = esquemaUuid.safeParse(id);
  if (!resultado.success) throw noEncontrado();
  return resultado.data.toLowerCase();
}

// D-07, D-32: visible si esta activa y publicada, o si el usuario tiene una membresia ACTIVO en ella
// (aunque este inactiva o sin publicar). La membresia en otra barberia no cuenta. Si no, 404.
// D-115: un invitado (usuarioId nulo) solo ve las activas y publicadas. Sin usuarioId NO se agrega la
// rama de membresia: con `usuarioId: undefined` Prisma ignora el filtro y mostraria cualquiera.
async function barberiaVisible(id: string, usuarioId: string | null): Promise<string> {
  const barberia = await baseDatos.barberia.findFirst({
    where: {
      id: idBarberia(id),
      OR: [
        { activo: true, publicada: true },
        ...(usuarioId === null
          ? []
          : [{ membresias: { some: { usuarioId, estado: 'ACTIVO' as const } } }]),
      ],
    },
    select: { id: true },
  });
  if (!barberia) throw noEncontrado();
  return barberia.id;
}

interface FilaDetalle {
  id: string;
  nombre: string;
  descripcion: string | null;
  direccion: string;
  telefono: string;
  archivoPortada: string | null;
  zonaHoraria: string;
  publicada: boolean;
  visibleParaClientes: boolean;
  fechaRegresoEn: Date | string | null;
  activo: boolean;
  abierta: boolean;
  calificacionPromedio: string | number;
  totalResenas: number;
  miembro: boolean;
  limiteCierres: Date | string;
  cierraA: string | null;
  esFavorita: boolean;
  precioDesde: string | number | null;
  latitud: number | null;
  longitud: number | null;
  redesSociales: unknown;
}

// BUS-05, BUS-08, D-31, D-32. Una consulta etiquetada trae la barberia, abierta (sqlAbierta), si el
// usuario es miembro ACTIVO y el fin de la ventana de cierres: inicio del dia local siguiente al
// ultimo dia reservable (hoy local + diasMaxAnticipacion, inclusive, como reservas D5).
export async function detalle(id: string, usuarioId: string | null): Promise<DetalleBarberia> {
  const barberiaId = idBarberia(id);
  const instante = ahora();
  const instanteIso = instante.toISOString();
  const [fila] = await baseDatos.$queryRaw<FilaDetalle[]>`
    SELECT b."id", b."nombre", b."descripcion", b."direccion", b."telefono", b."archivoPortada", b."redesSociales",
      b."zonaHoraria", b."publicada", (b."visibleParaClientes" AND ${sqlSuscripcionPermiteReservas(instanteIso)}) AS "visibleParaClientes",
      CASE WHEN ${sqlSuscripcionPermiteReservas(instanteIso)} THEN b."fechaRegresoEn" END AS "fechaRegresoEn", b."activo",
      CASE WHEN b."visibleParaClientes" AND ${sqlSuscripcionPermiteReservas(instanteIso)} THEN ${sqlAbierta(instanteIso)} ELSE FALSE END AS "abierta",
      b."calificacionPromedio", b."totalResenas",
      b."latitud"::float8 AS "latitud", b."longitud"::float8 AS "longitud",
      ${sqlEsFavorita(usuarioId)} AS "esFavorita",
      (SELECT min(s."precio")::text FROM "servicios" s WHERE s."barberiaId" = b."id" AND s."activo") AS "precioDesde",
      CASE WHEN ${sqlAbierta(instanteIso)} THEN (
        SELECT to_char(
          CASE WHEN h."inicioPausa" IS NOT NULL AND l."momento"::time < h."inicioPausa"::time
            THEN h."inicioPausa"::time ELSE h."horaCierre"::time END, 'HH24:MI')
        FROM "horarios_atencion" h
        WHERE h."barberiaId" = b."id" AND h."perfilBarberoId" IS NULL
          AND h."diaSemana" = EXTRACT(DOW FROM l."momento")::int
        LIMIT 1
      ) END AS "cierraA",
      ${sqlEsMiembro(usuarioId)} AS "miembro",
      (
        (date_trunc('day', l."momento") + make_interval(days => b."diasMaxAnticipacion" + 1))
        AT TIME ZONE b."zonaHoraria"
      ) AS "limiteCierres"
    FROM "barberias" b ${sqlMomentoLocal(instanteIso)}
    WHERE b."id" = ${barberiaId}::uuid`;
  if (!fila || !(fila.miembro || (fila.activo && fila.publicada))) throw noEncontrado();

  const [horarios, bloqueos, filaReglas, sinAnticipo, propietarios] = await Promise.all([
    // Solo el horario general (perfilBarberoId nulo); los dias sin fila no atienden.
    baseDatos.horarioAtencion.findMany({
      where: { barberiaId: fila.id, perfilBarberoId: null },
      orderBy: { diaSemana: 'asc' },
      select: {
        diaSemana: true,
        horaApertura: true,
        horaCierre: true,
        inicioPausa: true,
        finPausa: true,
      },
    }),
    // Bloqueos de toda la barberia que no terminaron y empiezan dentro de la ventana; sin motivo.
    baseDatos.bloqueo.findMany({
      where: {
        barberiaId: fila.id,
        perfilBarberoId: null,
        terminaEn: { gt: instante },
        iniciaEn: { lt: new Date(fila.limiteCierres) },
      },
      orderBy: [{ iniciaEn: 'asc' }, { id: 'asc' }],
      select: { iniciaEn: true, terminaEn: true },
    }),
    baseDatos.barberia.findUniqueOrThrow({ where: { id: fila.id }, select: SELECCION_REGLAS }),
    fila.miembro
      ? baseDatos.servicio.findMany({
          where: { barberiaId: fila.id, sinAnticipo: true },
          orderBy: { id: 'asc' },
          select: { id: true },
        })
      : Promise.resolve([]),
    fila.activo && fila.publicada
      ? baseDatos.membresia.findMany({
          where: {
            barberiaId: fila.id,
            rol: 'PROPIETARIO',
            estado: 'ACTIVO',
            publicarRedes: true,
            usuario: { activo: true },
          },
          select: { redesPropietario: true },
          orderBy: { id: 'asc' },
        })
      : Promise.resolve([]),
  ]);

  const redesSociales = redesDisponibles(fila.redesSociales);
  const redesPropietarios = propietarios.flatMap(({ redesPropietario }) => {
    const enlaces = redesDisponibles(redesPropietario);
    return enlaces ? [enlaces] : [];
  });
  const datos: DetalleBarberia = {
    id: fila.id,
    nombre: fila.nombre,
    descripcion: fila.descripcion,
    direccion: fila.direccion,
    telefono: fila.telefono,
    ...(redesSociales ? { redesSociales } : {}),
    ...(redesPropietarios.length > 0 ? { redesPropietarios } : {}),
    urlPortada: urlPublicaArchivo(fila.archivoPortada),
    abierta: fila.visibleParaClientes ? fila.abierta : false,
    cierraA: fila.visibleParaClientes ? fila.cierraA : null,
    calificacionPromedio: Number(fila.calificacionPromedio).toFixed(2),
    totalResenas: fila.totalResenas,
    esFavorita: fila.esFavorita,
    precioDesde: new Prisma.Decimal(fila.precioDesde ?? 0).toFixed(2),
    latitud: fila.latitud,
    longitud: fila.longitud,
    horarios,
    cierres: bloqueos.map((bloqueo) => ({
      iniciaEn: bloqueo.iniciaEn.toISOString(),
      terminaEn: bloqueo.terminaEn.toISOString(),
    })),
    // T3.2: la app muestra las horas de la disponibilidad en la zona de la barberia.
    zonaHoraria: fila.zonaHoraria,
    ...(fila.visibleParaClientes &&
    filaReglas.anticipoActivo &&
    (filaReglas.alcanceAnticipo === 'TODOS' ||
      (await funcionalidadDisponible(fila.id, 'RIESGO_AUSENCIA')))
      ? { anticipoPosible: true }
      : {}),
    ...(fila.visibleParaClientes && !(await funcionalidadDisponible(fila.id, 'LISTA_ESPERA'))
      ? { listaEsperaDisponible: false }
      : {}),
    // ADM-10: publicas para todos; el miembro ACTIVO recibe el <reglas> completo.
    reglas: fila.miembro
      ? reglasCompletas(
          filaReglas,
          sinAnticipo.map((servicio) => servicio.id),
        )
      : reglasPublicas(filaReglas),
    visibleParaClientes: fila.visibleParaClientes,
    fechaRegresoEn: fila.fechaRegresoEn ? new Date(fila.fechaRegresoEn).toISOString() : null,
  };
  // D-32: los miembros ACTIVO siempre reciben publicada y activo (la usa Gestion); el resto nunca.
  return fila.miembro ? { ...datos, publicada: fila.publicada, activo: fila.activo } : datos;
}

// BUS-09, D-58: solo una barberia activa y publicada se marca (ni su propietario puede marcar una no
// visible: NO_ENCONTRADO). Upsert idempotente.
export async function marcarFavorita(id: string, usuarioId: string): Promise<void> {
  const barberia = await baseDatos.barberia.findFirst({
    where: { id: idBarberia(id), activo: true, publicada: true },
    select: { id: true },
  });
  if (!barberia) throw noEncontrado();
  await baseDatos.favorito.upsert({
    where: { usuarioId_barberiaId: { usuarioId, barberiaId: barberia.id } },
    create: { usuarioId, barberiaId: barberia.id },
    update: {},
  });
}

// BUS-09, D-58: borra solo la fila del usuario autenticado; sin fila no pasa nada (idempotente).
export async function quitarFavorita(id: string, usuarioId: string): Promise<void> {
  await baseDatos.favorito.deleteMany({ where: { usuarioId, barberiaId: idBarberia(id) } });
}

// D-146: tope por etiqueta; una barbería puede tener cientos de fotos.
const FOTOS_POR_ETIQUETA = 20;

// Las más recientes de cada etiqueta, de la más nueva a la más antigua (D-74: solo de perfiles con
// portafolio público).
async function fotosDeEtiquetas(barberiaId: string, etiquetas: string[]) {
  if (etiquetas.length === 0) return [];
  const perfiles = await baseDatos.perfilBarbero.findMany({
    where: perfilDePortafolioPublico(barberiaId),
    select: { id: true },
  });
  if (perfiles.length === 0) return [];
  return baseDatos.$queryRaw<{ estilo: string; clave: string }[]>`
    SELECT "estilo", "clave"
    FROM (
      SELECT "estilo", "clave", "creadaEn", "id",
        ROW_NUMBER() OVER (PARTITION BY "estilo" ORDER BY "creadaEn" DESC, "id" DESC) AS fila
      FROM "fotos_portafolio"
      WHERE "barberiaId" = ${barberiaId}::uuid
        AND "perfilBarberoId" IN (${Prisma.join(perfiles.map(({ id }) => Prisma.sql`${id}::uuid`))})
        AND "estilo" IN (${Prisma.join(etiquetas)})
    ) recientes
    WHERE fila <= ${FOTOS_POR_ETIQUETA}
    ORDER BY "creadaEn" DESC, "id" DESC`;
}

// BUS-06, HU-BUS-02, RN-21: servicios activos por nombre, sin paginar; precio como texto "25.00".
// Tambien el propietario ve solo los activos (los inactivos son de Gestion).
export async function listarServicios(
  id: string,
  usuarioId: string | null,
): Promise<RespuestaServiciosBarberia> {
  const barberiaId = await barberiaVisible(id, usuarioId);
  const servicios = await baseDatos.servicio.findMany({
    where: { barberiaId, activo: true },
    orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      nombre: true,
      descripcion: true,
      precio: true,
      duracionMinutos: true,
      etiquetasEstilo: true,
    },
  });
  const etiquetas = [...new Set(servicios.flatMap((servicio) => servicio.etiquetasEstilo))];
  const fotos = await fotosDeEtiquetas(barberiaId, etiquetas);
  const reparto = repartirFotos(servicios, fotos);
  const datos = servicios.map(({ etiquetasEstilo: _etiquetas, precio, ...servicio }, indice) => {
    const foto = reparto[indice];
    const urlMiniatura = foto ? urlPublicaArchivo(foto.clave) : null;
    return { ...servicio, precio: precio.toFixed(2), ...(urlMiniatura ? { urlMiniatura } : {}) };
  });
  return { datos, meta: { total: datos.length } };
}

// D-109: el enlace identifica una pareja barbería/perfil. La proyección es pública también
// cuando quien la solicita tiene acceso para ver su barbería sin publicar.
export async function perfilBarbero(
  id: string,
  perfilId: string,
  usuarioId: string | null,
): Promise<PerfilBarberoReserva> {
  const barberiaId = id.toLowerCase();
  const perfil = await baseDatos.perfilBarbero.findFirst({
    where: {
      id: perfilId.toLowerCase(),
      ...filtroBarberoActivo(barberiaId),
      barberia: {
        activo: true,
        visibleParaClientes: true,
        suscripcion: filtroSuscripcionVigente(),
      },
      // D-115: sin sesion solo la rama publica; no se agregan las de propietario ni barbero dueno.
      OR: [
        { barberia: { publicada: true } },
        ...(usuarioId === null
          ? []
          : [
              {
                barberia: {
                  membresias: {
                    some: { usuarioId, rol: 'PROPIETARIO' as const, estado: 'ACTIVO' as const },
                  },
                },
              },
              { membresia: { usuarioId } },
            ]),
      ],
    },
    select: {
      nombreVisible: true,
      archivoFoto: true,
      barberia: { select: { id: true, nombre: true, publicada: true } },
      servicios: {
        where: { barberiaId, servicio: { barberiaId, activo: true } },
        orderBy: [{ servicio: { nombre: 'asc' } }, { servicioId: 'asc' }],
        select: { servicio: { select: { id: true, nombre: true } } },
      },
    },
  });
  if (!perfil) throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese barbero');

  return {
    nombreVisible: perfil.nombreVisible,
    urlFoto: urlPublicaArchivo(perfil.archivoFoto),
    barberia: { id: perfil.barberia.id, nombre: perfil.barberia.nombre },
    servicios: perfil.servicios.map(({ servicio }) => servicio),
    aceptaReservas: perfil.barberia.publicada,
  };
}

// Listado publico de barberos (BUS-07, D-33): una sola definicion para `/barberos` y
// `/barberos/proximos-turnos` (D-123), que deben devolver los mismos barberos y en el mismo orden.
const servicioActivoDe = (barberiaId: string) =>
  ({ barberiaId, servicio: { barberiaId, activo: true } }) as const;
const barberoPublicoDe = (barberiaId: string) =>
  ({
    barberiaId,
    atiende: true,
    membresia: { barberiaId, estado: 'ACTIVO', usuario: { activo: true } },
    servicios: { some: servicioActivoDe(barberiaId) },
  }) as const;
const ORDEN_BARBEROS_PUBLICOS: Prisma.PerfilBarberoOrderByWithRelationInput[] = [
  { nombreVisible: 'asc' },
  { id: 'asc' },
];

// D-123: hasta 2 estilos mas repetidos del portafolio publico de cada barbero. Desempate: la foto mas
// reciente del estilo y luego el codigo. Con menos de MINIMO_TRABAJOS_ESPECIALIDAD trabajos, ninguno.
const MINIMO_TRABAJOS_ESPECIALIDAD = 3;
const MAXIMO_ESTILOS_FRECUENTES = 2;

function estilosFrecuentesPorBarbero(
  grupos: {
    perfilBarberoId: string;
    estilo: string;
    _count: { _all: number };
    _max: { creadaEn: Date | null };
  }[],
  totales: Map<string, number>,
): Map<string, CodigoEstiloCorte[]> {
  const porBarbero = new Map<
    string,
    { estilo: CodigoEstiloCorte; cantidad: number; reciente: number }[]
  >();
  for (const grupo of grupos) {
    if (!esCodigoEstiloCorte(grupo.estilo)) continue;
    if ((totales.get(grupo.perfilBarberoId) ?? 0) < MINIMO_TRABAJOS_ESPECIALIDAD) continue;
    const lista = porBarbero.get(grupo.perfilBarberoId) ?? [];
    lista.push({
      estilo: grupo.estilo,
      cantidad: grupo._count._all,
      reciente: grupo._max.creadaEn?.getTime() ?? 0,
    });
    porBarbero.set(grupo.perfilBarberoId, lista);
  }
  return new Map(
    [...porBarbero].map(([perfilId, lista]) => [
      perfilId,
      lista
        .sort(
          (a, b) =>
            b.cantidad - a.cantidad || b.reciente - a.reciente || a.estilo.localeCompare(b.estilo),
        )
        .slice(0, MAXIMO_ESTILOS_FRECUENTES)
        .map((fila) => fila.estilo),
    ]),
  );
}

// BUS-07, RN-21, D-33, D-74: barberos con membresia ACTIVO, Usuario activo y al menos un servicio
// activo, por nombreVisible y sin paginar. Con ?estilo= ordena primero los que tienen trabajos de
// ese estilo (cantidadTrabajosEstilo DESC) preservando el orden original en empates; sin ?estilo=
// el orden no cambia. id es el PerfilBarbero; sin correo, telefono, usuario ni membresia (RNF-17).
export async function listarBarberos(
  id: string,
  usuarioId: string | null,
  consulta: ConsultaBarberosBarberia = {},
): Promise<RespuestaBarberosBarberia> {
  const barberiaId = await barberiaVisible(id, usuarioId);
  const { estilo, servicioId } = consulta;
  const servicio = servicioId
    ? await baseDatos.servicio.findFirst({
        where: { id: servicioId, barberiaId },
        select: { etiquetasEstilo: true },
      })
    : undefined;
  if (servicio === null)
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese servicio');

  const etiquetasEstilo = servicio?.etiquetasEstilo ?? [];
  const prioridadMiniaturas =
    estilo === undefined && etiquetasEstilo.length > 0
      ? Prisma.sql`CASE WHEN fp."estilo" IN (${Prisma.join(etiquetasEstilo)}) THEN 0 ELSE 1 END,`
      : Prisma.empty;
  const servicioActivo = servicioActivoDe(barberiaId);
  const perfiles = await baseDatos.perfilBarbero.findMany({
    where: barberoPublicoDe(barberiaId),
    orderBy: ORDEN_BARBEROS_PUBLICOS,
    select: {
      id: true,
      nombreVisible: true,
      archivoFoto: true,
      redesSociales: true,
      servicios: {
        where: servicioActivo,
        orderBy: [{ servicio: { nombre: 'asc' } }, { servicioId: 'asc' }],
        select: { servicioId: true },
      },
    },
  });
  const perfilIds = perfiles.map((perfil) => perfil.id);
  const [promedios, totalesTrabajos, conteosEstilo, gruposEstilo, filasMiniaturas] =
    perfilIds.length === 0
      ? [[], [], [], [], []]
      : await Promise.all([
          baseDatos.resena.groupBy({
            by: ['perfilBarberoId'],
            where: {
              barberiaId,
              oculta: false,
              perfilBarberoId: { in: perfilIds },
            },
            _avg: { calificacion: true },
            _count: { _all: true },
          }),
          baseDatos.fotoPortafolio.groupBy({
            by: ['perfilBarberoId'],
            where: {
              barberiaId,
              perfilBarberoId: { in: perfilIds },
            },
            _count: { _all: true },
          }),
          estilo !== undefined
            ? baseDatos.fotoPortafolio.groupBy({
                by: ['perfilBarberoId'],
                where: {
                  barberiaId,
                  perfilBarberoId: { in: perfilIds },
                  estilo,
                },
                _count: { _all: true },
              })
            : Promise.resolve([]),
          // D-123: una sola consulta agrupada para `estilosFrecuentes`.
          baseDatos.fotoPortafolio.groupBy({
            by: ['perfilBarberoId', 'estilo'],
            where: { barberiaId, perfilBarberoId: { in: perfilIds } },
            _count: { _all: true },
            _max: { creadaEn: true },
          }),
          baseDatos.$queryRaw<
            { perfilBarberoId: string; id: string; clave: string; estilo: string }[]
          >`
            SELECT "perfilBarberoId", "id", "clave", "estilo"
            FROM (
              SELECT
                fp."perfilBarberoId",
                fp."id",
                fp."clave",
                fp."estilo",
                ROW_NUMBER() OVER (
                  PARTITION BY fp."perfilBarberoId"
                  ORDER BY ${prioridadMiniaturas} fp."creadaEn" DESC, fp."id" DESC
                ) AS fila
              FROM "fotos_portafolio" fp
              WHERE fp."barberiaId" = ${barberiaId}::uuid
                AND fp."perfilBarberoId" IN (${Prisma.join(perfilIds.map((pid) => Prisma.sql`${pid}::uuid`))})
                ${estilo !== undefined ? Prisma.sql`AND fp."estilo" = ${estilo}` : Prisma.empty}
            ) ranked
            WHERE fila <= 3
            ORDER BY "perfilBarberoId", fila ASC`,
        ]);

  const resumenPorBarbero = new Map(
    promedios.map((fila) => [
      fila.perfilBarberoId,
      {
        calificacionPromedio: Number(fila._avg.calificacion ?? 0).toFixed(2),
        totalResenas: fila._count._all,
      },
    ]),
  );
  const totalTrabajosPorBarbero = new Map(
    totalesTrabajos.map((fila) => [fila.perfilBarberoId, fila._count._all]),
  );
  const cantidadEstiloPorBarbero = new Map(
    conteosEstilo.map((fila) => [fila.perfilBarberoId, fila._count._all]),
  );
  const estilosPorBarbero = estilosFrecuentesPorBarbero(gruposEstilo, totalTrabajosPorBarbero);
  const miniaturasPorBarbero = new Map<string, MiniaturaPortafolio[]>();
  for (const fila of filasMiniaturas) {
    if (!esCodigoEstiloCorte(fila.estilo)) continue;
    const url = urlPublicaArchivo(fila.clave);
    if (!url) continue;
    const lista = miniaturasPorBarbero.get(fila.perfilBarberoId) ?? [];
    lista.push({ id: fila.id, url, estilo: fila.estilo });
    miniaturasPorBarbero.set(fila.perfilBarberoId, lista);
  }

  const datos: BarberoBarberia[] = perfiles.map((perfil) => {
    const resenas = resumenPorBarbero.get(perfil.id);
    const redesSociales = redesDisponibles(perfil.redesSociales);
    return {
      id: perfil.id,
      nombreVisible: perfil.nombreVisible,
      urlFoto: urlPublicaArchivo(perfil.archivoFoto),
      ...(redesSociales ? { redesSociales } : {}),
      servicios: perfil.servicios.map((asignacion) => asignacion.servicioId),
      calificacionPromedio: resenas?.calificacionPromedio ?? '0.00',
      totalResenas: resenas?.totalResenas ?? 0,
      totalTrabajos: totalTrabajosPorBarbero.get(perfil.id) ?? 0,
      miniaturasPortafolio: miniaturasPorBarbero.get(perfil.id) ?? [],
      estilosFrecuentes: estilosPorBarbero.get(perfil.id) ?? [],
      ...(estilo !== undefined
        ? { cantidadTrabajosEstilo: cantidadEstiloPorBarbero.get(perfil.id) ?? 0 }
        : {}),
    };
  });

  // D-74: con ?estilo=, los barberos con trabajos de ese estilo van primero ordenados por
  // cantidadTrabajosEstilo DESC; dentro de cada grupo se conserva el orden original (sort estable).
  if (estilo !== undefined) {
    datos.sort((a, b) => (b.cantidadTrabajosEstilo ?? 0) - (a.cantidadTrabajosEstilo ?? 0));
  }

  return { datos, meta: { total: datos.length } };
}

// BUS-07, D-123: primer turno libre de cada barbero del listado publico (los mismos de /barberos y en
// su orden) en hoy y los 6 dias siguientes. Con servicioId usa su duracion (404 si no es un servicio
// activo de la barberia) y los barberos que no lo ofrecen quedan en null; sin el, la duracion de cada
// barbero es la de su servicio activo mas corto. Lee horarios, bloqueos y citas una sola vez para todos
// y pasa por el semaforo del calculo de disponibilidad. Solo barberoId y proximoTurno.
export async function proximosTurnos(
  id: string,
  usuarioId: string | null,
  consulta: ConsultaProximosTurnos = {},
): Promise<RespuestaProximosTurnos> {
  const barberiaId = await barberiaVisible(id, usuarioId);
  const { servicioId } = consulta;
  const servicioActivo = servicioActivoDe(barberiaId);
  const [servicio, perfiles] = await Promise.all([
    servicioId
      ? baseDatos.servicio.findFirst({
          where: { id: servicioId, barberiaId, activo: true },
          select: { id: true, duracionMinutos: true },
        })
      : Promise.resolve(undefined),
    baseDatos.perfilBarbero.findMany({
      where: barberoPublicoDe(barberiaId),
      orderBy: ORDEN_BARBEROS_PUBLICOS,
      select: {
        id: true,
        servicios: {
          where: servicioActivo,
          select: { servicioId: true, servicio: { select: { duracionMinutos: true } } },
        },
      },
    }),
  ]);
  if (servicio === null)
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese servicio');

  const barberos = perfiles.map((perfil) => {
    const duraciones = perfil.servicios.map((asignado) => asignado.servicio.duracionMinutos);
    const ofrece = servicio
      ? perfil.servicios.some((asignado) => asignado.servicioId === servicio.id)
      : duraciones.length > 0;
    return {
      id: perfil.id,
      duracionMinutos: !ofrece
        ? null
        : servicio
          ? servicio.duracionMinutos
          : Math.min(...duraciones),
    };
  });
  const turnos = await conSemaforo(() => primerosTurnos(barberiaId, barberos));
  const datos = barberos.map((barbero) => ({
    barberoId: barbero.id,
    proximoTurno: turnos.get(barbero.id) ?? null,
  }));
  return { datos, meta: { total: datos.length } };
}

// RNF-17: select explicito.
const seleccionBarberia = {
  id: true,
  nombre: true,
  descripcion: true,
  direccion: true,
  telefono: true,
  publicada: true,
  activo: true,
} as const;

// D-13, D-150, D-151: barberia y membresia PROPIETARIO ACTIVO en una sola transaccion. Si
// tambienAtiende es true, crea tambien su PerfilBarbero (puedeEditarHorario=true, atiende=true) y
// lo audita. Si viene telefonoPropietario, lo guarda en el usuario solo si no tenia telefono.
// Nace sin publicar (D-07); reglas, zona horaria y anticipo quedan con los valores por defecto.
export async function registrar(
  usuarioId: string,
  entrada: EntradaRegistroBarberia,
): Promise<BarberiaRegistrada> {
  return baseDatos.$transaction(async (tx) => {
    const barberia = await tx.barberia.create({
      data: {
        nombre: entrada.nombre,
        descripcion: entrada.descripcion ?? null,
        direccion: entrada.direccion,
        telefono: entrada.telefono,
        latitud: entrada.latitud ?? null,
        longitud: entrada.longitud ?? null,
        suscripcion: { create: nuevaPrueba() },
        publicada: false,
        activo: true,
      },
      select: seleccionBarberia,
    });
    const membresia = await tx.membresia.create({
      data: { usuarioId, barberiaId: barberia.id, rol: 'PROPIETARIO', estado: 'ACTIVO' },
      select: { id: true, rol: true, estado: true },
    });
    if (entrada.telefonoPropietario) {
      await tx.usuario.updateMany({
        where: { id: usuarioId, telefono: null },
        data: { telefono: entrada.telefonoPropietario },
      });
    }
    if (entrada.tambienAtiende === true) {
      const usuario = await tx.usuario.findUniqueOrThrow({
        where: { id: usuarioId },
        select: { nombre: true },
      });
      await tx.perfilBarbero.create({
        data: {
          membresiaId: membresia.id,
          barberiaId: barberia.id,
          nombreVisible: usuario.nombre,
          puedeEditarHorario: true,
          atiende: true,
        },
      });
      await tx.registroAuditoria.create({
        data: {
          barberiaId: barberia.id,
          actorId: usuarioId,
          accion: 'PERSONAL_EDITADO',
          tipoEntidad: 'Membresia',
          entidadId: membresia.id,
          antes: { atiende: false },
          despues: {
            atiende: true,
            nombreVisible: usuario.nombre,
            puedeEditarHorario: true,
          },
        },
      });
    }
    return { ...barberia, membresia };
  });
}
