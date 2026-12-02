// Asesor de estilo (T5.2, T5.3, D-23, D-31).
// - Consentimiento (IA-01, RN-28): PUT /usuarios/yo/consentimiento-ia. true guarda ahora (si ya
//   habia fecha, la conserva); false la pone en nulo. Cada cambio queda en RegistroAuditoria sin
//   barberia: es un dato del usuario, no de una barberia.
// - Consulta (IA-03, IA-04, IA-07, RN-27, RN-29, RN-30, RN-IA-A a RN-IA-C): POST
//   /barberias/:id/asesor-estilo. La imagen solo pasa por memoria hacia el proveedor; se guardan
//   los rasgos y las recomendaciones.
// - Pruebatelo (IA-10, D-36, RN-IA-B): POST /barberias/:id/asesor-estilo/pruebatelo. Detras de la
//   bandera pruebatelo; la foto y la imagen generada solo pasan por memoria. Se guarda solo
//   UsoPruebatelo (sin imagen), que cuenta su propio limite diario.
import { DateTime } from 'luxon';

import { baseDatos } from '../../compartido/base-datos';
import { banderas } from '../../compartido/banderas';
import { configuracion } from '../../compartido/configuracion';
import {
  type DatosConsultaEstilo,
  type DatosPruebatelo,
  esquemaUuid,
  type RecomendacionEstilo,
} from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { type ImagenRecibida, tipoPorContenido } from '../../compartido/imagen-subida';
import {
  type EntradaAsesorEstilo,
  proveedorAsesorEstilo,
  type ServicioCatalogoAsesor,
} from '../../compartido/proveedores-ia/proveedor';
import {
  esquemaSalidaAsesorEstilo,
  esquemaSalidaPruebatelo,
  type SalidaValidadaAsesorEstilo,
  type SalidaValidadaPruebatelo,
} from '../../compartido/proveedores-ia/salida';
import { registro } from '../../compartido/registro';
import { ahora } from '../../compartido/reloj';
import { urlPublicaArchivo } from '../../compartido/urls-archivos';
import {
  type DatosConsentimientoIa,
  type EntradaConsentimientoIa,
  esquemaCamposPruebatelo,
} from './esquemas';
import type { FormularioPruebatelo } from './imagen';

function enIso(fecha: Date | null): string | null {
  return fecha ? fecha.toISOString() : null;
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
    const despues = entrada.consentimiento ? (antes ?? instante) : null;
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

// D-34: el dia de la regla es el dia calendario de America/Guayaquil, sin importar la barberia.
const ZONA_LIMITE = 'America/Guayaquil';
// RN-30
const MAXIMO_RECOMENDACIONES = 3;
const MAXIMO_MOTIVO = 200;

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
  usadasHoy: number;
  inicioDia: Date;
  renuevaEn: Date;
}

// Dia local en curso como [inicio, renuevaEn), en UTC.
export function diaLimite(instante: Date): { inicio: Date; renuevaEn: Date } {
  const inicio = DateTime.fromJSDate(instante, { zone: ZONA_LIMITE }).startOf('day');
  return { inicio: inicio.toJSDate(), renuevaEn: inicio.plus({ days: 1 }).toJSDate() };
}

// RN-29: consultas guardadas del usuario en el dia, sumando todas las barberias.
export function contarConsultasDelDia(
  usuarioId: string,
  inicio: Date,
  renuevaEn: Date,
): Promise<number> {
  return baseDatos.consultaEstilo.count({
    where: { usuarioId, creadoEn: { gte: inicio, lt: renuevaEn } },
  });
}

const limiteAlcanzado = (renuevaEn: Date) =>
  new ErrorNegocio('LIMITE_IA_ALCANZADO', 429, 'Ya usaste todas tus consultas al asesor de hoy', {
    renuevaEn: renuevaEn.toISOString(),
  });

// Antes de leer la imagen (asesor.md, orden): barberia publicada y activa (404),
// consentimiento (403) y limite diario (429 con detalles.renuevaEn). Lo comun a todas las barberias
// y por usuario (RN-29); el limite se lee en cada consulta.
export async function prepararConsultaEstilo(
  usuarioId: string,
  id: string,
): Promise<ContextoConsultaEstilo> {
  const uuid = esquemaUuid.safeParse(id);
  if (!uuid.success) throw noEncontrada();
  const barberiaId = uuid.data.toLowerCase();
  const { inicio, renuevaEn } = diaLimite(ahora());
  const limite = configuracion.IA_LIMITE_DIARIO;

  const [barberia, usuario, usadasHoy] = await Promise.all([
    baseDatos.barberia.findFirst({
      where: { id: barberiaId, activo: true, publicada: true },
      select: { id: true },
    }),
    baseDatos.usuario.findUnique({
      where: { id: usuarioId },
      select: { consentimientoIaEn: true },
    }),
    contarConsultasDelDia(usuarioId, inicio, renuevaEn),
  ]);
  if (!barberia) throw noEncontrada();
  if (!usuario?.consentimientoIaEn) {
    throw new ErrorNegocio(
      'CONSENTIMIENTO_IA_REQUERIDO',
      403,
      'Acepta el uso del asesor de estilo antes de enviar tu foto',
    );
  }
  if (usadasHoy >= limite) throw limiteAlcanzado(renuevaEn);
  return { usuarioId, barberiaId, limite, usadasHoy, inicioDia: inicio, renuevaEn };
}

// RN-29 con RN-IA-C: ya con la consulta en curso reservada, se cuenta de nuevo. Otra consulta del
// mismo usuario pudo terminar entre el primer conteo y la reserva; sin esto pasaria del limite.
// Va antes de leer la imagen y de llamar al proveedor. Devuelve el contexto con el conteo nuevo.
export async function confirmarLimiteDiario(
  contexto: ContextoConsultaEstilo,
): Promise<ContextoConsultaEstilo> {
  const usadasHoy = await contarConsultasDelDia(
    contexto.usuarioId,
    contexto.inicioDia,
    contexto.renuevaEn,
  );
  if (usadasHoy >= contexto.limite) throw limiteAlcanzado(contexto.renuevaEn);
  return { ...contexto, usadasHoy };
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
async function llamarProveedor(operacion: string, tarea: () => Promise<unknown>): Promise<unknown> {
  let temporizador: NodeJS.Timeout | undefined;
  const vencida = Symbol('vencida');
  const plazo = new Promise<typeof vencida>((resolver) => {
    temporizador = setTimeout(() => resolver(vencida), configuracion.IA_TIEMPO_MAXIMO_MS);
  });
  const llamada = Promise.resolve().then(tarea);
  // Si vence el plazo, el rechazo tardio no queda sin manejar.
  llamada.catch(() => undefined);
  let salida: unknown;
  try {
    salida = await Promise.race([llamada, plazo]);
  } catch {
    throw fallaProveedor('error', operacion);
  } finally {
    clearTimeout(temporizador);
  }
  if (salida === vencida) throw fallaProveedor('tiempo', operacion);
  return salida;
}

// Salida fuera del esquema Zod: IA_NO_DISPONIBLE.
async function analizar(entrada: EntradaAsesorEstilo): Promise<SalidaValidadaAsesorEstilo> {
  const salida = await llamarProveedor('analizar', () => proveedorAsesorEstilo().analizar(entrada));
  const resultado = esquemaSalidaAsesorEstilo.safeParse(salida);
  if (!resultado.success) throw fallaProveedor('salida', 'analizar');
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

// RN-30: solo servicios activos de la barberia (el catalogo enviado), sin repetidos, en el orden del
// proveedor, hasta 3 y con el motivo recortado a 200 caracteres.
function filtrarRecomendaciones(
  recomendaciones: SalidaValidadaAsesorEstilo['recomendaciones'],
  catalogo: Map<string, unknown>,
): { servicioId: string; motivo: string }[] {
  const elegidas: { servicioId: string; motivo: string }[] = [];
  for (const recomendacion of recomendaciones) {
    if (elegidas.length === MAXIMO_RECOMENDACIONES) break;
    const servicioId = recomendacion.servicioId.trim().toLowerCase();
    if (!catalogo.has(servicioId)) continue;
    if (elegidas.some((elegida) => elegida.servicioId === servicioId)) continue;
    elegidas.push({ servicioId, motivo: recomendacion.motivo.slice(0, MAXIMO_MOTIVO) });
  }
  return elegidas;
}

// IA-04, D-33: barberos con membresia ACTIVO y Usuario activo que ofrecen cada servicio.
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

// Tras prepararConsultaEstilo, reservarConsultaEnCurso, confirmarLimiteDiario y leerImagen. Se guarda y descuenta solo si
// el analisis termina, tambien sin coincidencias; IMAGEN_NO_VALIDA e IA_NO_DISPONIBLE no (RN-IA-A).
export async function recomendarEstilo(
  contexto: ContextoConsultaEstilo,
  { imagen, tipoMime }: ImagenRecibida,
): Promise<DatosConsultaEstilo> {
  const servicios = await baseDatos.servicio.findMany({
    where: { barberiaId: contexto.barberiaId, activo: true },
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
  const catalogo: ServicioCatalogoAsesor[] = servicios.map((servicio) => ({
    id: servicio.id,
    nombre: servicio.nombre,
    ...(servicio.descripcion ? { descripcion: servicio.descripcion } : {}),
    ...(servicio.etiquetasEstilo.length > 0
      ? { etiquetasEstilo: servicio.etiquetasEstilo.join(',') }
      : {}),
  }));

  const salida = await analizar({ imagen, tipoMime, catalogo });
  if (!salida.imagenUtil) {
    throw new ErrorNegocio(
      'IMAGEN_NO_VALIDA',
      422,
      'No encontramos un solo rostro reconocible en la foto. Prueba con otra.',
    );
  }

  const porId = new Map(servicios.map((servicio) => [servicio.id, servicio]));
  const elegidas = filtrarRecomendaciones(salida.recomendaciones, porId);
  const rasgos = {
    formaRostro: salida.rasgos.formaRostro,
    tipoCabello: salida.rasgos.tipoCabello,
    largoCabello: salida.rasgos.largoCabello,
    notas: salida.rasgos.notas ?? null,
  };
  const [barberos, consulta, pruebateloDisponible] = await Promise.all([
    barberosPorServicio(
      contexto.barberiaId,
      elegidas.map((elegida) => elegida.servicioId),
    ),
    baseDatos.consultaEstilo.create({
      data: {
        usuarioId: contexto.usuarioId,
        barberiaId: contexto.barberiaId,
        rasgos,
        recomendaciones: elegidas,
        creadoEn: ahora(),
      },
      select: { id: true },
    }),
    pruebateloActivo(contexto.usuarioId),
  ]);

  const recomendaciones = elegidas.flatMap(({ servicioId, motivo }): RecomendacionEstilo[] => {
    const servicio = porId.get(servicioId);
    if (!servicio) return [];
    return [
      {
        servicio: {
          id: servicio.id,
          nombre: servicio.nombre,
          descripcion: servicio.descripcion,
          precio: servicio.precio.toFixed(2),
          duracionMinutos: servicio.duracionMinutos,
        },
        motivo,
        barberos: barberos.get(servicioId) ?? [],
      },
    ];
  });
  return {
    consultaId: consulta.id,
    rasgos,
    sinCoincidencias: recomendaciones.length === 0,
    recomendaciones,
    consultasRestantes: Math.max(0, contexto.limite - contexto.usadasHoy - 1),
    renuevaEn: contexto.renuevaEn.toISOString(),
    pruebateloDisponible,
  };
}

// ---------------------------------------------------------------------------------------------
// Pruebatelo (IA-10, D-36)
// Orden (asesor.md): autenticacion, bandera, barberia y servicio, consentimiento, limite, archivo y
// proveedor. El controlador lee el multipart (en memoria) despues de la barberia, porque servicioId
// viaja en el cuerpo.

// D-36: bandera apagada para ese usuario = NO_ENCONTRADO, como si la ruta no existiera.
export async function exigirPruebatelo(usuarioId: string): Promise<void> {
  if (!(await pruebateloActivo(usuarioId))) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso');
  }
}

// SEG-02: barberia activa y publicada; `:id` que no es UUID, inexistente o no publicada: 404.
export async function barberiaPublicaId(id: string): Promise<string> {
  const uuid = esquemaUuid.safeParse(id);
  if (!uuid.success) throw noEncontrada();
  const barberia = await baseDatos.barberia.findFirst({
    where: { id: uuid.data.toLowerCase(), activo: true, publicada: true },
    select: { id: true },
  });
  if (!barberia) throw noEncontrada();
  return barberia.id;
}

export interface ContextoPruebatelo {
  usuarioId: string;
  barberiaId: string;
  servicio: ServicioCatalogoAsesor;
}

// servicioId (DATOS_INVALIDOS si falta o no es UUID), servicio activo de esa barberia (404) y
// consentimiento (403). Si el multipart fallo y servicioId no sirve, manda el error del multipart.
export async function prepararPruebatelo(
  usuarioId: string,
  barberiaId: string,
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
        campo: problema.path.join('.') || 'servicioId',
        mensaje: problema.message,
      })),
    );
  }
  const [servicio, usuario] = await Promise.all([
    baseDatos.servicio.findFirst({
      where: { id: campos.data.servicioId.toLowerCase(), barberiaId, activo: true },
      select: { id: true, nombre: true, descripcion: true, etiquetasEstilo: true },
    }),
    baseDatos.usuario.findUnique({
      where: { id: usuarioId },
      select: { consentimientoIaEn: true },
    }),
  ]);
  if (!servicio) throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese servicio');
  if (!usuario?.consentimientoIaEn) {
    throw new ErrorNegocio(
      'CONSENTIMIENTO_IA_REQUERIDO',
      403,
      'Acepta el uso del asesor de estilo antes de enviar tu foto',
    );
  }
  return {
    usuarioId,
    barberiaId,
    servicio: {
      id: servicio.id,
      nombre: servicio.nombre,
      ...(servicio.descripcion ? { descripcion: servicio.descripcion } : {}),
      ...(servicio.etiquetasEstilo.length > 0
        ? { etiquetasEstilo: servicio.etiquetasEstilo.join(',') }
        : {}),
    },
  };
}

// D-36, D-34: usos terminados del usuario en el dia de America/Guayaquil, sumando las barberias.
function contarUsosPruebatelo(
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
  inicioDia: Date;
  renuevaEn: Date;
  liberar: () => void;
}

// Limite propio (IA_LIMITE_PRUEBATELO_DIARIO, leido en cada solicitud): LIMITE_IA_ALCANZADO 429
// con detalles.renuevaEn. No toca el limite de consultas (RN-29). Entre el conteo y la reserva no
// hay await. Devuelve la reserva, que se libera siempre, tambien ante error.
export async function reservarPruebatelo(usuarioId: string): Promise<ReservaPruebatelo> {
  const { inicio, renuevaEn } = diaLimite(ahora());
  const limite = configuracion.IA_LIMITE_PRUEBATELO_DIARIO;
  const usadas = await contarUsosPruebatelo(baseDatos, usuarioId, inicio, renuevaEn);
  const enCurso = pruebasEnCurso.get(usuarioId) ?? 0;
  if (usadas + enCurso >= limite) throw limiteAlcanzado(renuevaEn);
  pruebasEnCurso.set(usuarioId, enCurso + 1);
  let liberada = false;
  return {
    limite,
    inicioDia: inicio,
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

// Salida fuera del esquema Zod o bytes que no son del tipo declarado: IA_NO_DISPONIBLE.
async function generar(
  contexto: ContextoPruebatelo,
  { imagen, tipoMime }: ImagenRecibida,
): Promise<SalidaValidadaPruebatelo> {
  const salida = await llamarProveedor('pruebatelo', () =>
    proveedorAsesorEstilo().generarPruebatelo({ imagen, tipoMime, servicio: contexto.servicio }),
  );
  const resultado = esquemaSalidaPruebatelo.safeParse(salida);
  if (!resultado.success || tipoPorContenido(resultado.data.imagen) !== resultado.data.tipoMime) {
    throw fallaProveedor('salida', 'pruebatelo');
  }
  return resultado.data;
}

// Tras exigirPruebatelo, prepararPruebatelo, reservarPruebatelo y la lectura del archivo. Solo si
// la generacion termina se inserta UsoPruebatelo (sin imagen) y descuenta. La insercion bloquea la
// fila del usuario y cuenta de nuevo: si una carrera (u otra instancia) lleno el limite, la imagen
// se descarta con LIMITE_IA_ALCANZADO. La imagen generada solo va en la respuesta (RN-IA-B).
export async function generarPruebatelo(
  contexto: ContextoPruebatelo,
  reserva: ReservaPruebatelo,
  imagen: ImagenRecibida,
): Promise<DatosPruebatelo> {
  const salida = await generar(contexto, imagen);
  const usadas = await baseDatos.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${contexto.usuarioId}::uuid FOR UPDATE`;
    const previas = await contarUsosPruebatelo(
      tx,
      contexto.usuarioId,
      reserva.inicioDia,
      reserva.renuevaEn,
    );
    if (previas >= reserva.limite) throw limiteAlcanzado(reserva.renuevaEn);
    await tx.usoPruebatelo.create({
      data: {
        usuarioId: contexto.usuarioId,
        barberiaId: contexto.barberiaId,
        servicioId: contexto.servicio.id,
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
}
