// Asesor de estilo (T5.2, T5.3, T5.7, T5.11, D-23, D-31, D-48 a D-50).
// - Consentimiento (IA-01, RN-28, D-102): PUT /usuarios/yo/consentimiento-ia. true guarda ahora (si
//   ya habia una fecha vigente, la conserva; una anterior a IA_CONSENTIMIENTO_VIGENTE_DESDE no vale);
//   false la pone en nulo. Cada cambio queda en RegistroAuditoria sin
//   barberia: es un dato del usuario, no de una barberia.
// - Asesor de la app (D-48, D-49): POST /asesor-estilo recomienda hasta 3 estilos de ESTILOS_CORTE
//   (barberiaId = null) y GET /asesor-estilo/barberias devuelve barberias publicadas que lo ofrecen.
// - Consulta desde barberia (IA-03, IA-04, IA-07, RN-27, RN-29, RN-30, RN-IA-A a RN-IA-C): POST
//   /barberias/:id/asesor-estilo. La imagen solo pasa por memoria hacia el proveedor; se guardan
//   los rasgos y las recomendaciones (con etiquetasEstilo para Pruebatelo en la app).
// - Pruebatelo (IA-10, D-36, D-50, RN-IA-B): POST /asesor-estilo/pruebatelo. Detras de la bandera
//   pruebatelo; la foto y la imagen generada solo pasan por memoria. Se guarda solo UsoPruebatelo
//   con el codigo de estilo (sin imagen), que cuenta su propio limite mensual (6, D-102). La app
//   tambien lo pide sola para el primer corte tras el analisis (D-102).
import { DateTime } from 'luxon';

import { baseDatos } from '../../compartido/base-datos';
import { banderas } from '../../compartido/banderas';
import { configuracion } from '../../compartido/configuracion';
import {
  type BarberiaPorEstilo,
  type CodigoEstiloCorte,
  type ConsultaBarberiasPorEstilo,
  type DatosConsultaEstilo,
  type DatosCortesDisponibles,
  type DatosConsultaEstiloApp,
  type DatosPruebatelo,
  esCodigoEstiloCorte,
  esquemaUuid,
  type EstiloCorte,
  ESTILOS_CORTE,
  MAXIMO_INDICACION_BARBERO,
  type MiniaturaPortafolio,
  type RecomendacionEstilo,
  type RecomendacionEstiloApp,
  type RespuestaBarberiasPorEstilo,
} from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { exigirCupoIntentoAsesor } from '../../compartido/limites';
import {
  cortesOfrecidos,
  hayCortesOfrecidos,
  idsServiciosOfrecidos,
  SQL_SERVICIO_OFRECIDO,
} from '../../compartido/oferta-cortes';
import type { TipoCabello } from '../../compartido/fichas-corte/diccionario';
import { FICHAS_CORTE } from '../../compartido/fichas-corte/fichas';
import { indicacionSegura } from '../../compartido/fichas-corte/indicacion';
import { tipoCabelloDe } from '../../compartido/fichas-corte/tipo-cabello';
import {
  barberiaAceptaReservas,
  errorBarberiaPausada,
  sqlBarberiaAceptaReservas,
  SELECCION_VIGENCIA_RESERVAS,
} from '../../compartido/publicacion';
import { type ImagenRecibida, tipoPorContenido } from '../../compartido/imagen-subida';
import {
  type EntradaAsesorEstilo,
  type EntradaAsesorEstilos,
  type FotoAsesorEstilo,
  proveedorAsesorEstilo,
  type ServicioCatalogoAsesor,
} from '../../compartido/proveedores-ia/proveedor';
import {
  esquemaSalidaAsesorEstilo,
  esquemaSalidaAsesorEstilos,
  esquemaSalidaPruebatelo,
  type SalidaValidadaAsesorEstilo,
  type SalidaValidadaAsesorEstilos,
  type SalidaValidadaPruebatelo,
} from '../../compartido/proveedores-ia/salida';
import { registro } from '../../compartido/registro';
import { ahora } from '../../compartido/reloj';
import { urlPublicaArchivo } from '../../compartido/urls-archivos';
import { Prisma } from '../../generado/prisma/client';
import { listadasPorIds, sqlDistancia } from '../barberias/servicio';
import {
  type DatosConsentimientoIa,
  type EntradaConsentimientoIa,
  esquemaCamposPruebatelo,
} from './esquemas';
import type { FormularioPruebatelo } from './imagen';
import { exigirClienteConectado } from './cancelacion';
import {
  filtrarEstilosRecomendados,
  seleccionarRecomendaciones,
  recortarMotivo,
} from './recomendaciones';

const ESTILOS_POR_CODIGO = new Map<CodigoEstiloCorte, EstiloCorte>(
  ESTILOS_CORTE.map((estilo) => [estilo.codigo, estilo]),
);

function enIso(fecha: Date | null): string | null {
  return fecha ? fecha.toISOString() : null;
}

// RN-28, D-102: el consentimiento solo vale si es posterior o igual a IA_CONSENTIMIENTO_VIGENTE_DESDE
// (leido en cada solicitud). Devuelve la fecha si vale y null si falta o es anterior.
export function consentimientoVigente(fecha: Date | null | undefined): Date | null {
  if (!fecha) return null;
  return fecha.getTime() >= configuracion.IA_CONSENTIMIENTO_VIGENTE_DESDE.getTime() ? fecha : null;
}

export async function cambiarConsentimientoIa(
  usuarioId: string,
  entrada: EntradaConsentimientoIa,
): Promise<DatosConsentimientoIa> {
  const instante = ahora();
  return baseDatos.$transaction(async (tx) => {
    // Serializa los cambios del mismo usuario: dos PUT a la vez no auditan dos veces.
    await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${usuarioId}::uuid FOR UPDATE`;
    const actual = await tx.usuario.findUnique({
      where: { id: usuarioId },
      select: { consentimientoIaEn: true },
    });
    // autenticar ya comprobo que existe; esto solo cubre un borrado entre medio.
    if (!actual) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');

    const antes = actual.consentimientoIaEn;
    const despues = entrada.consentimiento ? (consentimientoVigente(antes) ?? instante) : null;
    // Repetir el mismo valor no cambia nada ni se audita.
    if (enIso(antes) === enIso(despues)) return { consentimientoIaEn: enIso(despues) };

    await tx.usuario.update({ where: { id: usuarioId }, data: { consentimientoIaEn: despues } });
    await tx.registroAuditoria.create({
      data: {
        barberiaId: null,
        actorId: usuarioId,
        accion: entrada.consentimiento ? 'CONSENTIMIENTO_IA_DADO' : 'CONSENTIMIENTO_IA_RETIRADO',
        tipoEntidad: 'Usuario',
        entidadId: usuarioId,
        antes: { consentimientoIaEn: enIso(antes) },
        despues: { consentimientoIaEn: enIso(despues) },
      },
    });
    return { consentimientoIaEn: enIso(despues) };
  });
}

// ---------------------------------------------------------------------------------------------
// Consulta de estilo

// D-34, D-76, D-102: los periodos de los limites son el dia (tope de analisis) y el mes calendario
// (Pruebatelo) de America/Guayaquil, sin importar la barberia.
const ZONA_LIMITE = 'America/Guayaquil';
const noEncontrada = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa barbería');

const iaNoDisponible = () =>
  new ErrorNegocio(
    'IA_NO_DISPONIBLE',
    503,
    'El asesor de estilo no está disponible. Intenta de nuevo en un momento.',
  );

export interface ContextoConsultaEstilo {
  usuarioId: string;
  barberiaId: string;
  limite: number;
  usadasDia: number;
  inicioDia: Date;
  renuevaEn: Date;
}

export interface ContextoConsultaEstiloApp {
  usuarioId: string;
  barberiaId: null;
  limite: number;
  usadasDia: number;
  inicioDia: Date;
  renuevaEn: Date;
}

type ContextoConsultaBase = ContextoConsultaEstilo | ContextoConsultaEstiloApp;

// Mes local en curso como [inicio, renuevaEn), en UTC: del dia 1 a las 00:00 al dia 1 del mes
// siguiente a las 00:00 de America/Guayaquil (D-76).
export function mesLimite(instante: Date): { inicio: Date; renuevaEn: Date } {
  const inicio = DateTime.fromJSDate(instante, { zone: ZONA_LIMITE }).startOf('month');
  return { inicio: inicio.toJSDate(), renuevaEn: inicio.plus({ months: 1 }).toJSDate() };
}

// Dia local en curso como [inicio, renuevaEn), en UTC: de las 00:00 a las 00:00 del dia siguiente de
// America/Guayaquil (D-34, D-102). renuevaEn es la proxima medianoche local.
export function diaLimite(instante: Date): { inicio: Date; renuevaEn: Date } {
  const inicio = DateTime.fromJSDate(instante, { zone: ZONA_LIMITE }).startOf('day');
  return { inicio: inicio.toJSDate(), renuevaEn: inicio.plus({ days: 1 }).toJSDate() };
}

// RN-29, D-102: consultas guardadas del usuario en el periodo, sumando todas las barberias y las de
// la app.
export function contarConsultas(usuarioId: string, inicio: Date, renuevaEn: Date): Promise<number> {
  return baseDatos.consultaEstilo.count({
    where: { usuarioId, creadoEn: { gte: inicio, lt: renuevaEn } },
  });
}

const MENSAJE_TOPE_DIARIO =
  'Hiciste muchos análisis hoy. Vuelve mañana para seguir descubriendo tu estilo';
const MENSAJE_PRUEBAS_AGOTADAS = 'Ya usaste tus simulaciones de este mes';

const limiteAlcanzado = (renuevaEn: Date, mensaje: string) =>
  new ErrorNegocio('LIMITE_IA_ALCANZADO', 429, mensaje, {
    renuevaEn: renuevaEn.toISOString(),
  });

const consentimientoRequerido = () =>
  new ErrorNegocio(
    'CONSENTIMIENTO_IA_REQUERIDO',
    403,
    'Acepta el uso del asesor de estilo antes de enviar tu foto',
  );

// Asesor de la app (sin barberia, D-48): consentimiento vigente (403) y tope diario compartido (429).
export async function prepararConsultaEstiloApp(
  usuarioId: string,
): Promise<ContextoConsultaEstiloApp> {
  const { inicio, renuevaEn } = diaLimite(ahora());
  const limite = configuracion.IA_LIMITE_ANALISIS_DIARIO;

  const [usuario, usadasDia] = await Promise.all([
    baseDatos.usuario.findUnique({
      where: { id: usuarioId },
      select: { consentimientoIaEn: true },
    }),
    contarConsultas(usuarioId, inicio, renuevaEn),
  ]);
  if (!consentimientoVigente(usuario?.consentimientoIaEn)) throw consentimientoRequerido();
  if (usadasDia >= limite) throw limiteAlcanzado(renuevaEn, MENSAJE_TOPE_DIARIO);
  return { usuarioId, barberiaId: null, limite, usadasDia, inicioDia: inicio, renuevaEn };
}

// Flujo desde barberia (asesor.md): barberia publicada y activa (404), consentimiento (403) y
// tope diario (429 con detalles.renuevaEn). Lo comun a todas las barberias y por usuario (RN-29, D-102).
export async function prepararConsultaEstilo(
  usuarioId: string,
  id: string,
): Promise<ContextoConsultaEstilo> {
  const uuid = esquemaUuid.safeParse(id);
  if (!uuid.success) throw noEncontrada();
  const barberiaId = uuid.data.toLowerCase();
  const { inicio, renuevaEn } = diaLimite(ahora());
  const limite = configuracion.IA_LIMITE_ANALISIS_DIARIO;

  const [barberia, usuario, usadasDia] = await Promise.all([
    baseDatos.barberia.findFirst({
      where: { id: barberiaId, activo: true, publicada: true },
      select: {
        id: true,
        activo: true,
        publicada: true,
        visibleParaClientes: true,
        suscripcion: { select: SELECCION_VIGENCIA_RESERVAS },
        fechaRegresoEn: true,
      },
    }),
    baseDatos.usuario.findUnique({
      where: { id: usuarioId },
      select: { consentimientoIaEn: true },
    }),
    contarConsultas(usuarioId, inicio, renuevaEn),
  ]);
  if (!barberia) throw noEncontrada();
  if (!barberiaAceptaReservas(barberia)) throw errorBarberiaPausada(barberia);
  if (!consentimientoVigente(usuario?.consentimientoIaEn)) throw consentimientoRequerido();
  if (usadasDia >= limite) throw limiteAlcanzado(renuevaEn, MENSAJE_TOPE_DIARIO);
  return { usuarioId, barberiaId, limite, usadasDia, inicioDia: inicio, renuevaEn };
}

// RN-29 con RN-IA-C: ya con la consulta en curso reservada, se cuenta de nuevo. Otra consulta del
// mismo usuario pudo terminar entre el primer conteo y la reserva; sin esto pasaria del tope.
export async function confirmarLimiteDiario<T extends ContextoConsultaBase>(
  contexto: T,
): Promise<T> {
  const usadasDia = await contarConsultas(
    contexto.usuarioId,
    contexto.inicioDia,
    contexto.renuevaEn,
  );
  if (usadasDia >= contexto.limite) {
    throw limiteAlcanzado(contexto.renuevaEn, MENSAJE_TOPE_DIARIO);
  }
  return { ...contexto, usadasDia };
}

// IA-07, D-102: simulaciones que le quedan al usuario este mes y cuando se renuevan (dia 1 del mes
// siguiente). Va en las respuestas del analisis para que la app decida si pide la simulacion.
async function resumenPruebasDelMes(
  usuarioId: string,
): Promise<{ pruebasRestantes: number; renuevaEn: string }> {
  const { inicio, renuevaEn } = mesLimite(ahora());
  const usadas = await contarUsosPruebatelo(baseDatos, usuarioId, inicio, renuevaEn);
  return {
    pruebasRestantes: Math.max(0, configuracion.IA_LIMITE_PRUEBATELO_MENSUAL - usadas),
    renuevaEn: renuevaEn.toISOString(),
  };
}

// RN-IA-C: una consulta en curso por usuario. En memoria: solo vale con una instancia de la API
// (como los limites de tasa). Devuelve la funcion que la libera; se llama siempre, tambien ante error.
const consultasEnCurso = new Set<string>();

export function reservarConsultaEnCurso(usuarioId: string): () => void {
  if (consultasEnCurso.has(usuarioId)) {
    throw new ErrorNegocio(
      'DEMASIADAS_SOLICITUDES',
      429,
      'Ya tienes una consulta al asesor en curso. Espera a que termine.',
    );
  }
  consultasEnCurso.add(usuarioId);
  let liberada = false;
  return () => {
    if (liberada) return;
    liberada = true;
    consultasEnCurso.delete(usuarioId);
  };
}

// RN-27: el log solo dice por que fallo, nunca el error del proveedor (puede repetir la imagen).
function fallaProveedor(motivo: 'error' | 'tiempo' | 'salida', operacion: string): ErrorNegocio {
  registro.warn({ modulo: 'asesor', operacion, motivo }, 'Asesor de estilo no disponible');
  return iaNoDisponible();
}

// CU-16 A4: error (tambien sincrono) o tiempo maximo (IA_TIEMPO_MAXIMO_MS, leido en cada
// llamada): IA_NO_DISPONIBLE. Una respuesta tardia se ignora. La salida se valida despues.
// D-129: si el cliente cierra la conexion se deja de esperar; no es una falla del proveedor.
async function llamarProveedor(
  operacion: string,
  tarea: () => Promise<unknown>,
  senal?: AbortSignal,
): Promise<unknown> {
  let temporizador: NodeJS.Timeout | undefined;
  const vencida = Symbol('vencida');
  const plazo = new Promise<typeof vencida>((resolver) => {
    temporizador = setTimeout(() => resolver(vencida), configuracion.IA_TIEMPO_MAXIMO_MS);
  });
  let alCancelar: () => void = () => undefined;
  const cancelada = new Promise<void>((resolver) => {
    alCancelar = () => resolver();
    senal?.addEventListener('abort', alCancelar, { once: true });
  });
  const llamada = Promise.resolve().then(tarea);
  // Si vence el plazo o se cancela, el rechazo tardio no queda sin manejar.
  llamada.catch(() => undefined);
  let salida: unknown;
  try {
    salida = await Promise.race([llamada, plazo, cancelada]);
  } catch {
    if (senal) exigirClienteConectado(senal);
    throw fallaProveedor('error', operacion);
  } finally {
    clearTimeout(temporizador);
    senal?.removeEventListener('abort', alCancelar);
  }
  if (senal) exigirClienteConectado(senal);
  if (salida === vencida) throw fallaProveedor('tiempo', operacion);
  return salida;
}

// D-129: a quien se le cuenta el intento y como sabe el servicio que el cliente ya se fue.
interface ControlConsulta {
  usuarioId: string;
  senal: AbortSignal;
}

// Justo antes de llamar al proveedor: con el cliente desconectado no se llama ni se cuenta; si no,
// cuenta un intento contra el tope por hora y por dia.
function contarIntento({ usuarioId, senal }: ControlConsulta): void {
  exigirClienteConectado(senal);
  const { inicio, renuevaEn } = diaLimite(ahora());
  exigirCupoIntentoAsesor(usuarioId, { inicio, renuevaEn });
}

// Salida fuera del esquema Zod: IA_NO_DISPONIBLE.
async function analizar(
  entrada: EntradaAsesorEstilo,
  control: ControlConsulta,
): Promise<SalidaValidadaAsesorEstilo> {
  contarIntento(control);
  const { senal } = control;
  const salida = await llamarProveedor(
    'analizar',
    () => proveedorAsesorEstilo().analizar(entrada, { senal }),
    senal,
  );
  const resultado = esquemaSalidaAsesorEstilo.safeParse(salida);
  if (!resultado.success) throw fallaProveedor('salida', 'analizar');
  return resultado.data;
}

async function analizarEstilos(
  entrada: EntradaAsesorEstilos,
  control: ControlConsulta,
): Promise<SalidaValidadaAsesorEstilos> {
  contarIntento(control);
  const { senal } = control;
  const salida = await llamarProveedor(
    'analizarEstilos',
    () => proveedorAsesorEstilo().analizarEstilos(entrada, { senal }),
    senal,
  );
  const resultado = esquemaSalidaAsesorEstilos.safeParse(salida);
  if (!resultado.success) throw fallaProveedor('salida', 'analizarEstilos');
  return resultado.data;
}

// D-36: el valor de la bandera para ese usuario. Ante cualquier fallo, apagada.
function pruebateloActivo(usuarioId: string): Promise<boolean> {
  return Promise.resolve()
    .then(() => banderas().activa('pruebatelo', usuarioId))
    .then(
      (activa) => activa === true,
      () => false,
    );
}

// GET /asesor-estilo/cortes-disponibles (D-131): la app lo pregunta antes de pedir las fotos.
export async function cortesDisponibles(): Promise<DatosCortesDisponibles> {
  return { hayCortes: await hayCortesOfrecidos() };
}

// POST /asesor-estilo (D-48, D-49, D-76, D-131): analiza de 1 a 3 fotos contra los cortes ofrecidos
// y guarda ConsultaEstilo con barberiaId = null. Descuenta 1 solo si el analisis termina, con 1, 2 o 3 fotos (RN-IA-A).
export async function recomendarEstiloApp(
  contexto: ContextoConsultaEstiloApp,
  fotos: readonly FotoAsesorEstilo[],
  senal: AbortSignal,
): Promise<DatosConsultaEstiloApp> {
  // D-131: antes de llamar y de contar el intento; sin nada que ofrecer no hay analisis.
  const ofrecidos = await cortesOfrecidos();
  if (ofrecidos.length === 0) {
    throw new ErrorNegocio(
      'SIN_CORTES_DISPONIBLES',
      409,
      'Todavía ninguna barbería ofrece cortes para recomendarte',
    );
  }
  const codigosOfrecidos = new Set<string>(ofrecidos.map((estilo) => estilo.codigo));

  const salida = await analizarEstilos(
    { fotos, estilos: ofrecidos },
    { usuarioId: contexto.usuarioId, senal },
  );
  if (!salida.imagenUtil) {
    throw new ErrorNegocio(
      'IMAGEN_NO_VALIDA',
      422,
      'No encontramos un solo rostro reconocible en la foto. Prueba con otra.',
    );
  }

  const { elegidas, descartadas } = filtrarEstilosRecomendados(
    salida.recomendaciones,
    // D-131: solo lo que se le envio; un codigo valido pero sin barberia que lo haga no sale.
    (codigo): codigo is CodigoEstiloCorte => codigosOfrecidos.has(codigo),
    (codigo) => FICHAS_CORTE[codigo]?.indicacionBase ?? '',
  );
  const rasgos = {
    formaRostro: salida.rasgos.formaRostro,
    tipoCabello: salida.rasgos.tipoCabello,
    largoCabello: salida.rasgos.largoCabello,
    notas: salida.rasgos.notas ?? null,
  };
  const [pruebateloDisponible, pruebas] = await Promise.all([
    pruebateloActivo(contexto.usuarioId),
    resumenPruebasDelMes(contexto.usuarioId),
  ]);
  // D-129: se guarda al final y sin esperas en medio; si ya se guardo, la consulta cuenta.
  exigirClienteConectado(senal);
  const consulta = await baseDatos.consultaEstilo.create({
    data: {
      usuarioId: contexto.usuarioId,
      barberiaId: null,
      rasgos,
      recomendaciones: elegidas,
      creadoEn: ahora(),
    },
    select: { id: true },
  });

  const recomendaciones = elegidas.flatMap(
    ({ codigoEstilo, motivo, indicacionBarbero }): RecomendacionEstiloApp[] => {
      const estilo = ESTILOS_POR_CODIGO.get(codigoEstilo);
      if (!estilo) return [];
      const ficha = FICHAS_CORTE[codigoEstilo];
      if (!ficha) return [];
      const { semanasMantenimiento, minutosPeinado } = ficha;
      return [
        {
          estilo: {
            codigo: codigoEstilo,
            nombre: estilo.nombre,
            descripcion: estilo.descripcion,
          },
          motivo,
          indicacionBarbero,
          semanasMantenimiento,
          minutosPeinado,
        },
      ];
    },
  );

  registro.info(
    {
      modulo: 'asesor',
      operacion: 'analizarEstilos',
      totalRecomendaciones: recomendaciones.length,
      ...(descartadas > 0 ? { descartadasPorCambio: descartadas } : {}),
      sinCoincidencias: recomendaciones.length === 0,
    },
    'Consulta de estilo completada',
  );

  return {
    consultaId: consulta.id,
    rasgos,
    sinCoincidencias: recomendaciones.length === 0,
    recomendaciones,
    pruebasRestantes: pruebas.pruebasRestantes,
    renuevaEn: pruebas.renuevaEn,
    pruebateloDisponible,
  };
}

// ---------------------------------------------------------------------------------------------
// "Donde hacertelo": GET /asesor-estilo/barberias (D-48, D-49)

interface FilaBarberiaPorEstilo {
  barberiaId: string;
  barberiaNombre: string;
  servicioId: string;
  servicioNombre: string;
  servicioDescripcion: string | null;
  servicioPrecio: string | number;
  servicioDuracionMinutos: number;
}

// D-48, D-49, D-33: una fila por barberia publicada y activa que ofrece el estilo en al menos un
// servicio activo asignado a un barbero ACTIVO con Usuario activo. Muestra el servicio elegible mas
// economico. Con lat y lng (D-135) ordena por distancia, sin coordenadas al final, y empata por
// precioDesde, nombre e id; sin ellas la distancia es NULL en todas y queda ese desempate. lat y lng
// solo son parametros de la consulta (RN-BUS-A).
export async function listarBarberiasPorEstilo(
  consulta: ConsultaBarberiasPorEstilo,
  usuarioId: string,
): Promise<RespuestaBarberiasPorEstilo> {
  const desplazamiento = (consulta.pagina - 1) * consulta.limite;
  const coordenadas =
    consulta.lat !== undefined && consulta.lng !== undefined
      ? { lat: consulta.lat, lng: consulta.lng }
      : undefined;

  const candidatas = Prisma.sql`
    SELECT
      b."id" AS "barberiaId",
      b."nombre" AS "barberiaNombre",
      ${sqlDistancia(coordenadas)} AS "distancia",
      s."id" AS "servicioId",
      s."nombre" AS "servicioNombre",
      s."descripcion" AS "servicioDescripcion",
      s."precio" AS "servicioPrecio",
      s."duracionMinutos" AS "servicioDuracionMinutos"
    FROM "barberias" b
    CROSS JOIN LATERAL (
      SELECT s."id", s."nombre", s."descripcion", s."precio", s."duracionMinutos"
      FROM "servicios" s
      WHERE s."barberiaId" = b."id"
        AND ${consulta.estilo} = ANY(s."etiquetasEstilo")
        AND ${SQL_SERVICIO_OFRECIDO}
      ORDER BY s."precio" ASC, s."duracionMinutos" ASC, s."nombre" ASC, s."id" ASC
      LIMIT 1
    ) s
    WHERE ${sqlBarberiaAceptaReservas(ahora().toISOString())}`;

  const [filas, conteo] = await baseDatos.$transaction([
    baseDatos.$queryRaw<FilaBarberiaPorEstilo[]>`
      SELECT c.* FROM (${candidatas}) c
      ORDER BY c."distancia" ASC NULLS LAST, c."servicioPrecio" ASC, c."barberiaNombre" ASC,
        c."barberiaId" ASC
      LIMIT ${consulta.limite} OFFSET ${desplazamiento}`,
    baseDatos.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS "total" FROM (${candidatas}) c`,
  ]);

  // E4B.G, D-58: la barberia sale del mismo constructor de filas que GET /barberias.
  // E4D.F, D-74: hasta 3 fotos recientes del estilo por barberia (solo barberos activos).
  const barberiaIds = filas.map((fila) => fila.barberiaId);
  const [listadas, filasFotos] = await Promise.all([
    listadasPorIds(barberiaIds, usuarioId, coordenadas),
    barberiaIds.length === 0
      ? Promise.resolve([])
      : baseDatos.$queryRaw<{ barberiaId: string; id: string; clave: string; estilo: string }[]>`
          SELECT "barberiaId", "id", "clave", "estilo"
          FROM (
            SELECT
              fp."barberiaId",
              fp."id",
              fp."clave",
              fp."estilo",
              ROW_NUMBER() OVER (
                PARTITION BY fp."barberiaId"
                ORDER BY fp."creadaEn" DESC, fp."id" DESC
              ) AS fila
            FROM "fotos_portafolio" fp
            JOIN "perfiles_barbero" pb
              ON pb."id" = fp."perfilBarberoId" AND pb."barberiaId" = fp."barberiaId"
            JOIN "membresias" m ON m."id" = pb."membresiaId"
            JOIN "usuarios" u ON u."id" = m."usuarioId"
            WHERE fp."barberiaId" IN (${Prisma.join(barberiaIds.map((bid) => Prisma.sql`${bid}::uuid`))})
              AND fp."estilo" = ${consulta.estilo}
              AND m."estado" = 'ACTIVO'
              AND u."activo"
          ) ranked
          WHERE fila <= 3
          ORDER BY "barberiaId", fila ASC`,
  ]);
  const fotosPorBarberia = new Map<string, MiniaturaPortafolio[]>();
  for (const fila of filasFotos) {
    if (!esCodigoEstiloCorte(fila.estilo)) continue;
    const url = urlPublicaArchivo(fila.clave);
    if (!url) continue;
    const lista = fotosPorBarberia.get(fila.barberiaId) ?? [];
    lista.push({ id: fila.id, url, estilo: fila.estilo });
    fotosPorBarberia.set(fila.barberiaId, lista);
  }

  const datos: BarberiaPorEstilo[] = filas.flatMap((fila) => {
    const barberia = listadas.get(fila.barberiaId);
    if (!barberia) return []; // dejo de ser visible entre las dos consultas
    const precio = Number(fila.servicioPrecio).toFixed(2);
    return {
      barberia,
      servicio: {
        id: fila.servicioId,
        nombre: fila.servicioNombre,
        descripcion: fila.servicioDescripcion,
        precio,
        duracionMinutos: fila.servicioDuracionMinutos,
      },
      precioDesde: precio,
      duracionMinutos: fila.servicioDuracionMinutos,
      fotosPortafolio: fotosPorBarberia.get(fila.barberiaId) ?? [],
    };
  });

  return {
    datos,
    meta: { pagina: consulta.pagina, limite: consulta.limite, total: conteo[0]?.total ?? 0 },
  };
}

// D-128: la ficha de un servicio es la de su primera etiqueta recomendable; sin ella no tiene.
function fichaDeServicio(etiquetasEstilo: string[]) {
  for (const codigo of etiquetasEstilo) {
    const ficha = esCodigoEstiloCorte(codigo) ? FICHAS_CORTE[codigo] : undefined;
    if (ficha) return ficha;
  }
  return null;
}

// RN-30, T5.13, D-134: solo servicios activos de la barberia (el catalogo enviado), seleccionados como
// los cortes y con el motivo recortado a 120 caracteres en el ultimo espacio.
function filtrarRecomendaciones(
  recomendaciones: SalidaValidadaAsesorEstilo['recomendaciones'],
  catalogo: Map<string, { etiquetasEstilo: string[] }>,
) {
  const { elegidas, descartadas } = seleccionarRecomendaciones(recomendaciones, (recomendacion) => {
    const servicioId = recomendacion.servicioId.trim().toLowerCase();
    return catalogo.has(servicioId) ? servicioId : null;
  });
  return {
    elegidas: elegidas.map(({ clave: servicioId, candidata }) => ({
      servicioId,
      motivo: recortarMotivo(candidata.motivo),
      indicacionBarbero:
        indicacionSegura(candidata.indicacionBarbero, MAXIMO_INDICACION_BARBERO) ??
        fichaDeServicio(catalogo.get(servicioId)?.etiquetasEstilo ?? [])?.indicacionBase ??
        null,
    })),
    descartadas,
  };
}

// IA-04, D-33, D-131: barberos que atienden, con membresia ACTIVO y Usuario activo, que ofrecen cada
// servicio.
async function barberosPorServicio(
  barberiaId: string,
  servicioIds: string[],
): Promise<Map<string, RecomendacionEstilo['barberos']>> {
  const porServicio = new Map<string, RecomendacionEstilo['barberos']>(
    servicioIds.map((servicioId) => [servicioId, []]),
  );
  if (servicioIds.length === 0) return porServicio;
  const perfiles = await baseDatos.perfilBarbero.findMany({
    where: {
      barberiaId,
      atiende: true,
      membresia: { barberiaId, estado: 'ACTIVO', usuario: { activo: true } },
      servicios: { some: { barberiaId, servicioId: { in: servicioIds } } },
    },
    orderBy: [{ nombreVisible: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      nombreVisible: true,
      archivoFoto: true,
      servicios: {
        where: { barberiaId, servicioId: { in: servicioIds } },
        select: { servicioId: true },
      },
    },
  });
  for (const perfil of perfiles) {
    const barbero = {
      id: perfil.id,
      nombreVisible: perfil.nombreVisible,
      urlFoto: urlPublicaArchivo(perfil.archivoFoto),
    };
    for (const { servicioId } of perfil.servicios) porServicio.get(servicioId)?.push(barbero);
  }
  return porServicio;
}

type ServicioAsesor = Awaited<ReturnType<typeof serviciosActivos>>[number];

function serviciosActivos(barberiaId: string) {
  return baseDatos.servicio.findMany({
    where: { barberiaId, activo: true },
    orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      nombre: true,
      descripcion: true,
      etiquetasEstilo: true,
      precio: true,
      duracionMinutos: true,
    },
  });
}

// D-131: cada corte recomendable que ofrece la barberia, con su servicio mas barato con barbero.
// `ids` llega del mas barato al mas caro.
function servicioDeCadaCorte(
  servicios: ServicioAsesor[],
  ids: string[],
): Map<string, ServicioAsesor> {
  const porId = new Map(servicios.map((servicio) => [servicio.id, servicio]));
  const porCorte = new Map<string, ServicioAsesor>();
  for (const id of ids) {
    const servicio = porId.get(id);
    if (!servicio) continue;
    for (const codigo of servicio.etiquetasEstilo) {
      if (porCorte.has(codigo) || !esCodigoEstiloCorte(codigo) || !FICHAS_CORTE[codigo]) continue;
      porCorte.set(codigo, servicio);
    }
  }
  return porCorte;
}

// Lo que se eligio, con el servicio que lo lleva. Sin corte (`codigoEstilo`), es por servicios.
type ElegidaBarberia = {
  servicioId: string;
  codigoEstilo?: CodigoEstiloCorte;
  motivo: string;
  indicacionBarbero: string | null;
};

interface AnalisisBarberia {
  operacion: 'analizar' | 'analizarEstilos';
  salida: { imagenUtil: boolean; rasgos: SalidaValidadaAsesorEstilo['rasgos'] };
  elegidas: ElegidaBarberia[];
  descartadas: number;
}

// D-131: la IA elige entre los cortes ofrecidos.
async function analizarPorCortes(
  porCorte: Map<string, ServicioAsesor>,
  fotos: readonly FotoAsesorEstilo[],
  control: ControlConsulta,
): Promise<AnalisisBarberia> {
  const estilos = ESTILOS_CORTE.filter((estilo) => porCorte.has(estilo.codigo));
  const salida = await analizarEstilos({ fotos, estilos }, control);
  const filtradas = filtrarEstilosRecomendados(
    salida.recomendaciones,
    (codigo): codigo is CodigoEstiloCorte => porCorte.has(codigo),
    (codigo) => FICHAS_CORTE[codigo]?.indicacionBase ?? '',
  );
  const elegidas = filtradas.elegidas.map((elegida) => ({
    servicioId: porCorte.get(elegida.codigoEstilo)!.id,
    ...elegida,
  }));
  return { operacion: 'analizarEstilos', salida, elegidas, descartadas: filtradas.descartadas };
}

// Sin ningun corte que ofrecer, la IA elige entre los servicios, como antes de D-131.
async function analizarPorServicios(
  servicios: ServicioAsesor[],
  fotos: readonly FotoAsesorEstilo[],
  control: ControlConsulta,
): Promise<AnalisisBarberia> {
  const catalogo: ServicioCatalogoAsesor[] = servicios.map((servicio) => ({
    id: servicio.id,
    nombre: servicio.nombre,
    ...(servicio.descripcion ? { descripcion: servicio.descripcion } : {}),
    ...(servicio.etiquetasEstilo.length > 0
      ? { etiquetasEstilo: servicio.etiquetasEstilo.join(',') }
      : {}),
  }));
  const salida = await analizar({ fotos, catalogo }, control);
  const porId = new Map(servicios.map((servicio) => [servicio.id, servicio]));
  return {
    operacion: 'analizar',
    salida,
    ...filtrarRecomendaciones(salida.recomendaciones, porId),
  };
}

// Tras prepararConsultaEstilo, reservarConsultaEnCurso, confirmarLimiteDiario y leerImagen. Se guarda y descuenta solo si
// el analisis termina, tambien sin coincidencias; IMAGEN_NO_VALIDA e IA_NO_DISPONIBLE no (RN-IA-A).
export async function recomendarEstilo(
  contexto: ContextoConsultaEstilo,
  fotos: readonly FotoAsesorEstilo[],
  senal: AbortSignal,
): Promise<DatosConsultaEstilo> {
  const [servicios, idsOfrecidos] = await Promise.all([
    serviciosActivos(contexto.barberiaId),
    idsServiciosOfrecidos(contexto.barberiaId),
  ]);
  const porCorte = servicioDeCadaCorte(servicios, idsOfrecidos);
  const control = { usuarioId: contexto.usuarioId, senal };

  const { operacion, salida, elegidas, descartadas } =
    porCorte.size > 0
      ? await analizarPorCortes(porCorte, fotos, control)
      : await analizarPorServicios(servicios, fotos, control);
  if (!salida.imagenUtil) {
    throw new ErrorNegocio(
      'IMAGEN_NO_VALIDA',
      422,
      'No encontramos un solo rostro reconocible en la foto. Prueba con otra.',
    );
  }

  const porId = new Map(servicios.map((servicio) => [servicio.id, servicio]));
  const rasgos = {
    formaRostro: salida.rasgos.formaRostro,
    tipoCabello: salida.rasgos.tipoCabello,
    largoCabello: salida.rasgos.largoCabello,
    notas: salida.rasgos.notas ?? null,
  };
  const [barberos, pruebateloDisponible, pruebas] = await Promise.all([
    barberosPorServicio(contexto.barberiaId, [
      ...new Set(elegidas.map((elegida) => elegida.servicioId)),
    ]),
    pruebateloActivo(contexto.usuarioId),
    resumenPruebasDelMes(contexto.usuarioId),
  ]);
  exigirClienteConectado(senal);
  const consulta = await baseDatos.consultaEstilo.create({
    data: {
      usuarioId: contexto.usuarioId,
      barberiaId: contexto.barberiaId,
      rasgos,
      recomendaciones: elegidas,
      creadoEn: ahora(),
    },
    select: { id: true },
  });

  const recomendaciones = elegidas.flatMap((elegida): RecomendacionEstilo[] => {
    const { servicioId, codigoEstilo, motivo, indicacionBarbero } = elegida;
    const servicio = porId.get(servicioId);
    if (!servicio) return [];
    const estilo = codigoEstilo ? ESTILOS_POR_CODIGO.get(codigoEstilo) : undefined;
    const ficha = codigoEstilo
      ? (FICHAS_CORTE[codigoEstilo] ?? null)
      : fichaDeServicio(servicio.etiquetasEstilo);
    return [
      {
        servicio: {
          id: servicio.id,
          nombre: servicio.nombre,
          descripcion: servicio.descripcion,
          precio: servicio.precio.toFixed(2),
          duracionMinutos: servicio.duracionMinutos,
          etiquetasEstilo: servicio.etiquetasEstilo.filter(esCodigoEstiloCorte),
        },
        estilo:
          estilo && codigoEstilo
            ? { codigo: codigoEstilo, nombre: estilo.nombre, descripcion: estilo.descripcion }
            : null,
        motivo,
        indicacionBarbero,
        semanasMantenimiento: ficha?.semanasMantenimiento ?? null,
        minutosPeinado: ficha?.minutosPeinado ?? null,
        barberos: barberos.get(servicioId) ?? [],
      },
    ];
  });

  registro.info(
    {
      modulo: 'asesor',
      operacion,
      totalRecomendaciones: recomendaciones.length,
      ...(descartadas > 0 ? { descartadasPorCambio: descartadas } : {}),
      sinCoincidencias: recomendaciones.length === 0,
    },
    'Consulta de estilo completada',
  );

  return {
    consultaId: consulta.id,
    rasgos,
    sinCoincidencias: recomendaciones.length === 0,
    recomendaciones,
    pruebasRestantes: pruebas.pruebasRestantes,
    renuevaEn: pruebas.renuevaEn,
    pruebateloDisponible,
  };
}

// ---------------------------------------------------------------------------------------------
// Pruebatelo (IA-10, D-36, D-50)
// Orden (asesor.md): autenticacion, lectura completa multipart, bandera, estilo, consentimiento,
// limite propio, archivo y proveedor.

// D-36: bandera apagada para ese usuario = NO_ENCONTRADO, como si la ruta no existiera.
export async function exigirPruebatelo(usuarioId: string): Promise<void> {
  if (!(await pruebateloActivo(usuarioId))) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso');
  }
}

export interface ContextoPruebatelo {
  usuarioId: string;
  estilo: EstiloCorte;
}

// estilo (DATOS_INVALIDOS si falta o no esta en ESTILOS_CORTE) y consentimiento (403).
// Si el multipart fallo y estilo no sirve, manda el error del multipart.
export async function prepararPruebatelo(
  usuarioId: string,
  formulario: Pick<FormularioPruebatelo, 'campos' | 'errorFormulario'>,
): Promise<ContextoPruebatelo> {
  const campos = esquemaCamposPruebatelo.safeParse(formulario.campos);
  if (!campos.success) {
    if (formulario.errorFormulario) throw formulario.errorFormulario;
    throw new ErrorNegocio(
      'DATOS_INVALIDOS',
      422,
      'Revisa los datos enviados',
      campos.error.issues.map((problema) => ({
        campo: problema.path.join('.') || 'estilo',
        mensaje: problema.message,
      })),
    );
  }
  const estilo = ESTILOS_POR_CODIGO.get(campos.data.estilo);
  // D-131: un corte de catalogo se puede marcar en un servicio, pero nunca se simula.
  if (!estilo || !FICHAS_CORTE[campos.data.estilo]) {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Revisa los datos enviados', [
      { campo: 'estilo', mensaje: 'Usa un código de la lista de estilos' },
    ]);
  }
  const usuario = await baseDatos.usuario.findUnique({
    where: { id: usuarioId },
    select: { consentimientoIaEn: true },
  });
  if (!consentimientoVigente(usuario?.consentimientoIaEn)) throw consentimientoRequerido();
  return { usuarioId, estilo };
}

// D-36, D-76: usos terminados del usuario en el mes de America/Guayaquil.
export function contarUsosPruebatelo(
  cliente: Pick<typeof baseDatos, 'usoPruebatelo'>,
  usuarioId: string,
  inicio: Date,
  renuevaEn: Date,
): Promise<number> {
  return cliente.usoPruebatelo.count({
    where: { usuarioId, creadoEn: { gte: inicio, lt: renuevaEn } },
  });
}

// Pruebas en curso por usuario (en memoria, como RN-IA-C): cuentan para el limite mientras
// generan, para que dos a la vez no pasen las dos con una sola prueba restante.
const pruebasEnCurso = new Map<string, number>();

export interface ReservaPruebatelo {
  limite: number;
  inicioMes: Date;
  renuevaEn: Date;
  liberar: () => void;
}

// Limite propio (IA_LIMITE_PRUEBATELO_MENSUAL, 6, leido en cada solicitud): LIMITE_IA_ALCANZADO 429
// con detalles.renuevaEn. No toca el tope diario de analisis (RN-29, D-102). Entre el conteo y la reserva no
// hay await. Devuelve la reserva, que se libera siempre, tambien ante error.
export async function reservarPruebatelo(usuarioId: string): Promise<ReservaPruebatelo> {
  const { inicio, renuevaEn } = mesLimite(ahora());
  const limite = configuracion.IA_LIMITE_PRUEBATELO_MENSUAL;
  const usadas = await contarUsosPruebatelo(baseDatos, usuarioId, inicio, renuevaEn);
  const enCurso = pruebasEnCurso.get(usuarioId) ?? 0;
  if (usadas + enCurso >= limite) throw limiteAlcanzado(renuevaEn, MENSAJE_PRUEBAS_AGOTADAS);
  pruebasEnCurso.set(usuarioId, enCurso + 1);
  let liberada = false;
  return {
    limite,
    inicioMes: inicio,
    renuevaEn,
    liberar: () => {
      if (liberada) return;
      liberada = true;
      const restantes = (pruebasEnCurso.get(usuarioId) ?? 1) - 1;
      if (restantes > 0) pruebasEnCurso.set(usuarioId, restantes);
      else pruebasEnCurso.delete(usuarioId);
    },
  };
}

// D-130: el tipo de cabello del ultimo analisis de hoy (America/Guayaquil) del mismo usuario. El
// texto guardado es libre y solo sale de aqui convertido a uno de los cuatro tipos. Si no hay, o la
// lectura falla, la simulacion sigue sin la frase del cabello.
async function tipoCabelloDeHoy(usuarioId: string): Promise<TipoCabello | null> {
  const { inicio, renuevaEn } = diaLimite(ahora());
  try {
    const consulta = await baseDatos.consultaEstilo.findFirst({
      where: { usuarioId, creadoEn: { gte: inicio, lt: renuevaEn } },
      orderBy: { creadoEn: 'desc' },
      select: { rasgos: true },
    });
    return tipoCabelloDe((consulta?.rasgos as { tipoCabello?: unknown } | undefined)?.tipoCabello);
  } catch {
    registro.warn(
      { modulo: 'asesor', operacion: 'pruebatelo' },
      'No se pudo leer el tipo de cabello',
    );
    return null;
  }
}

// Salida fuera del esquema Zod o bytes que no son del tipo declarado: IA_NO_DISPONIBLE.
async function generar(
  contexto: ContextoPruebatelo,
  { imagen, tipoMime }: ImagenRecibida,
): Promise<SalidaValidadaPruebatelo> {
  const { usuarioId } = contexto;
  const { codigo, nombre, descripcion } = contexto.estilo;
  const estilo = { codigo, nombre, descripcion };
  const tipoCabello = await tipoCabelloDeHoy(usuarioId);
  const salida = await llamarProveedor('pruebatelo', () =>
    proveedorAsesorEstilo().generarPruebatelo({ imagen, tipoMime, estilo, tipoCabello }),
  );
  const resultado = esquemaSalidaPruebatelo.safeParse(salida);
  if (!resultado.success || tipoPorContenido(resultado.data.imagen) !== resultado.data.tipoMime) {
    throw fallaProveedor('salida', 'pruebatelo');
  }
  return resultado.data;
}

// Tras exigirPruebatelo, prepararPruebatelo, reservarPruebatelo y la lectura del archivo. Solo si
// la generacion termina se inserta UsoPruebatelo (con estilo, sin imagen) y descuenta. La insercion
// bloquea la fila del usuario y cuenta de nuevo: si una carrera (u otra instancia) lleno el limite,
// la imagen se descarta con LIMITE_IA_ALCANZADO. La imagen generada solo va en la respuesta (RN-IA-B).
export async function generarPruebatelo(
  contexto: ContextoPruebatelo,
  reserva: ReservaPruebatelo,
  imagen: ImagenRecibida,
): Promise<DatosPruebatelo> {
  const salida = await generar(contexto, imagen);
  try {
    const usadas = await baseDatos.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${contexto.usuarioId}::uuid FOR UPDATE`;
      const previas = await contarUsosPruebatelo(
        tx,
        contexto.usuarioId,
        reserva.inicioMes,
        reserva.renuevaEn,
      );
      if (previas >= reserva.limite) {
        throw limiteAlcanzado(reserva.renuevaEn, MENSAJE_PRUEBAS_AGOTADAS);
      }
      await tx.usoPruebatelo.create({
        data: {
          usuarioId: contexto.usuarioId,
          barberiaId: null,
          servicioId: null,
          estilo: contexto.estilo.codigo,
          creadoEn: ahora(),
        },
        select: { id: true },
      });
      return previas + 1;
    });
    return {
      imagen: salida.imagen.toString('base64'),
      tipoMime: salida.tipoMime,
      pruebasRestantes: Math.max(0, reserva.limite - usadas),
      renuevaEn: reserva.renuevaEn.toISOString(),
    };
  } finally {
    salida.imagen.fill(0);
  }
}
