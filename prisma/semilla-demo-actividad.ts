// Actividad de la semilla (D-132): reseñas y reportes, favoritos, lista de espera, preferencias,
// consultas del asesor (solo datos, nunca imágenes: RN-27), uso de la IA, resúmenes y avisos.
import type { DateTime } from 'luxon';

import { baseDatos } from '../src/compartido/base-datos';
import { configuracion } from '../src/compartido/configuracion';
import { FICHAS_CORTE } from '../src/compartido/fichas-corte/fichas';
import { funcionalidadDisponible } from '../src/compartido/plan';
import {
  TIPOS_NOTIFICACION,
  type CodigoEstiloCorte,
  type TipoNotificacion,
} from '../src/compartido/contrato';
import type { Prisma } from '../src/generado/prisma/client';
import { diaLimite, mesLimite } from '../src/modulos/asesor/servicio';
import { obtenerDemanda, obtenerEstadisticas } from '../src/modulos/estadisticas/servicio';
import { recalcularCalificacionBarberia } from '../src/modulos/resenas/servicio';
import { entradaResumen, plantillaResumen } from '../src/tareas/resumir-semana';
import {
  consentimientoIaDemo,
  diaDe,
  fechaIso,
  idDemo,
  enLotes,
  DIA_MS,
  HORA_MS,
  MINUTO_MS,
  type Azar,
  type BarberiaDemo,
  type CitaDemo,
  type Persona,
} from './semilla-demo-base';
import { COMENTARIOS_RESENAS } from './semilla-demo-datos';
import type { Agenda } from './semilla-demo-agenda';
import type { Mundo } from './semilla-demo-cuentas';

const AVISOS_DE_PAGINACION = 55;

interface Contexto {
  mundo: Mundo;
  agenda: Agenda;
  ahora: Date;
  hoy: DateTime;
  azar: Azar;
}

const porFecha = (a: CitaDemo, b: CitaDemo) => a.iniciaEn.getTime() - b.iniciaEn.getTime();

// ---------------------------------------------------------------------------------------------
// Reseñas

async function crearResenas({ mundo, agenda, ahora, azar }: Contexto) {
  const { clienteActivo } = mundo.cuentas;
  const completadas = agenda.citas
    .filter((c) => c.estado === 'COMPLETADA' && c.clienteId && c.barberia.clave !== 'nueva')
    .sort(porFecha);
  // La última completada de cada cliente con acceso queda sin reseña, para poder dejarla.
  const sinResena = new Set<string>();
  for (const persona of [clienteActivo, ...mundo.vinculados.clientes]) {
    const ultima = completadas.filter((c) => c.clienteId === persona.id).at(-1);
    if (ultima) sinResena.add(ultima.id);
  }
  const conAcceso = new Set(
    [clienteActivo, ...mundo.vinculados.clientes].map((persona) => persona.id),
  );

  const resenas: Prisma.ResenaCreateManyInput[] = [];
  for (const cita of completadas) {
    if (sinResena.has(cita.id)) continue;
    if (!conAcceso.has(cita.clienteId!) && azar() > 0.5) continue;
    const r = azar();
    const calificacion = (r < 0.5 ? 5 : r < 0.8 ? 4 : r < 0.92 ? 3 : r < 0.97 ? 2 : 1) as
      1 | 2 | 3 | 4 | 5;
    resenas.push({
      id: idDemo(`resena:${cita.id}`),
      citaId: cita.id,
      barberiaId: cita.barberia.id,
      clienteId: cita.clienteId!,
      perfilBarberoId: cita.barbero.perfilId,
      calificacion,
      comentario: azar() < 0.65 ? azar.uno(COMENTARIOS_RESENAS[calificacion]) : null,
      creadoEn: new Date(
        Math.min(ahora.getTime(), cita.completadaEn!.getTime() + azar.entero(2, 46) * HORA_MS),
      ),
    });
  }

  // Moderación en la barbería de alta demanda: una reportada, una oculta a mano y una descartada.
  const demanda = mundo.barberias.get('demanda')!;
  const reportables = resenas.filter((r) => r.barberiaId === demanda.id).slice(-3);
  const casos = [
    { estado: 'PENDIENTE', oculta: false, motivo: 'El comentario habla de otra barbería.' },
    { estado: 'REVISADO', oculta: true, motivo: 'Lenguaje ofensivo contra el personal.' },
    { estado: 'DESCARTADO', oculta: false, motivo: 'No estamos de acuerdo con la nota.' },
  ] as const;
  const reportes: Prisma.ReporteResenaCreateManyInput[] = reportables.map((resena, i) => {
    const caso = casos[i]!;
    resena.calificacion = 1;
    resena.comentario = COMENTARIOS_RESENAS[1][0]!;
    resena.oculta = caso.oculta;
    return {
      id: idDemo(`reporte:${resena.id}`),
      resenaId: resena.id!,
      barberiaId: demanda.id,
      reportadoPorId: demanda.propietarios[0]!,
      motivo: caso.motivo,
      estado: caso.estado,
      creadoEn: resena.creadoEn,
    };
  });

  await enLotes(resenas, (data) => baseDatos.resena.createMany({ data }));
  await baseDatos.reporteResena.createMany({ data: reportes });
  // Los promedios los calcula la misma función que usa la API.
  for (const barberia of mundo.barberias.values()) {
    await baseDatos.$transaction((tx) => recalcularCalificacionBarberia(tx, barberia.id));
  }
  return { resenas, reportes };
}

// ---------------------------------------------------------------------------------------------
// Favoritos, preferencias, «volver» y lista de espera

async function crearPreferencias({ mundo, agenda, ahora }: Contexto) {
  const { cuentas, barberias, relleno, vinculados } = mundo;
  const favoritos: Prisma.FavoritoCreateManyInput[] = [];
  const favorito = (persona: Persona, clave: string) =>
    favoritos.push({ usuarioId: persona.id, barberiaId: barberias.get(clave)!.id });
  for (const clave of ['demanda', 'media', 'basico', 'pausada']) {
    favorito(cuentas.clienteActivo, clave);
  }
  for (const persona of vinculados.clientes) {
    favorito(persona, 'demanda');
    favorito(persona, 'basico');
  }
  relleno.slice(0, 30).forEach((persona, i) => favorito(persona, i % 2 ? 'demanda' : 'media'));
  await baseDatos.favorito.createMany({ data: favoritos, skipDuplicates: true });

  // El relleno no recibe nada: así encender la API no genera avisos en cadena.
  const preferencias: Prisma.PreferenciaNotificacionCreateManyInput[] = relleno.map((p) => ({
    usuarioId: p.id,
    recordatorios: false,
    listaEspera: false,
    resenas: false,
    volver: false,
  }));
  preferencias.push({ usuarioId: cuentas.clienteVolver.id, volver: true });
  await enLotes(preferencias, (data) => baseDatos.preferenciaNotificacion.createMany({ data }));

  const ultima = agenda.citas
    .filter((c) => c.clienteId === cuentas.clienteVolver.id && c.estado === 'COMPLETADA')
    .sort(porFecha)
    .at(-1)!;
  // Su aviso «ya te toca» ya se envió (está en la bandeja): la tarea no lo repite.
  await baseDatos.recordatorioVolver.create({
    data: {
      usuarioId: cuentas.clienteVolver.id,
      barberiaId: ultima.barberia.id,
      ultimaCitaId: ultima.id,
      enviadoEn: new Date(ahora.getTime() - 2 * DIA_MS),
    },
  });

  const espera = agenda.listaEspera;
  await baseDatos.listaEspera.create({
    data: {
      barberiaId: espera.barberia.id,
      clienteId: cuentas.clienteEspera.id,
      servicioId: espera.servicio.id,
      perfilBarberoId: espera.barbero.perfilId,
      fecha: espera.fecha,
    },
  });
  return favoritos.length;
}

// ---------------------------------------------------------------------------------------------
// Asesor y IA

async function crearAsesor({ mundo, agenda, ahora }: Contexto) {
  const { cuentas } = mundo;
  const inicioDia = diaLimite(ahora).inicio.getTime();
  const inicioMes = mesLimite(ahora).inicio.getTime();
  const consultas: Prisma.ConsultaEstiloCreateManyInput[] = [];
  const usos: Prisma.UsoPruebateloCreateManyInput[] = [];
  const codigos: CodigoEstiloCorte[] = ['fade', 'french-crop', 'side-part'];

  const futura = (persona: Persona) =>
    agenda.citas.find(
      (c) => c.clienteId === persona.id && c.estado === 'CONFIRMADA' && c.iniciaEn > ahora,
    )?.id ?? null;
  const consentidoEn = consentimientoIaDemo(ahora).getTime();
  const consulta = (persona: Persona, n: number, creadoEn: number, citaId: string | null) =>
    consultas.push({
      id: idDemo(`consulta:${persona.id}:${n}`),
      usuarioId: persona.id,
      barberiaId: null,
      citaId,
      rasgos: {
        formaRostro: 'ovalado',
        tipoCabello: 'liso',
        largoCabello: 'corto',
        notas: null,
      },
      recomendaciones: codigos.map((codigoEstilo) => ({
        codigoEstilo,
        motivo: 'Equilibra las proporciones de tu rostro y es fácil de mantener.',
        indicacionBarbero: FICHAS_CORTE[codigoEstilo]!.indicacionBase,
      })),
      creadoEn: new Date(Math.max(consentidoEn, creadoEn)),
    });
  const uso = (persona: Persona, n: number, creadoEn: number) =>
    usos.push({
      id: idDemo(`pruebatelo:${persona.id}:${n}`),
      usuarioId: persona.id,
      estilo: codigos[n % codigos.length]!,
      creadoEn: new Date(creadoEn),
    });

  const activo = cuentas.clienteActivo;
  consulta(activo, 0, ahora.getTime() - 3 * DIA_MS, futura(activo));
  consulta(activo, 1, ahora.getTime() - 12 * DIA_MS, null);
  uso(activo, 0, Math.max(inicioMes, ahora.getTime() - 3 * DIA_MS));
  consulta(cuentas.barberoCliente, 0, ahora.getTime() - 5 * DIA_MS, null);

  // Límite diario gastado (se renueva a medianoche de Guayaquil).
  const analisis = cuentas.clienteAnalisis;
  for (let n = 0; n < configuracion.IA_LIMITE_ANALISIS_DIARIO; n += 1) {
    consulta(
      analisis,
      n,
      Math.max(inicioDia, ahora.getTime() - n * 10 * MINUTO_MS),
      n === 0 ? futura(analisis) : null,
    );
  }
  // Límite mensual de simulaciones gastado (se renueva el día 1).
  const simulaciones = cuentas.clienteSimulaciones;
  consulta(simulaciones, 0, ahora.getTime() - 2 * DIA_MS, null);
  for (let n = 0; n < configuracion.IA_LIMITE_PRUEBATELO_MENSUAL; n += 1) {
    uso(simulaciones, n, Math.max(inicioMes, ahora.getTime() - n * HORA_MS));
  }

  await baseDatos.consultaEstilo.createMany({ data: consultas });
  await baseDatos.usoPruebatelo.createMany({ data: usos });
  const demanda = mundo.barberias.get('demanda')!;
  await baseDatos.usoIaAsistida.createMany({
    data: (['PORTAFOLIO', 'PORTAFOLIO', 'SERVICIO', 'BARBERIA'] as const).map((tipo, i) => ({
      barberiaId: demanda.id,
      tipo,
      creadoEn: new Date(ahora.getTime() - (i + 1) * DIA_MS),
    })),
  });
  return consultas.length;
}

// Semana anterior ya resumida (con la plantilla): la tarea del lunes no la vuelve a pedir a la IA.
async function crearResumenes({ mundo, hoy, ahora }: Contexto) {
  const resumidas: { barberia: BarberiaDemo; semanaInicio: string }[] = [];
  const lunes = hoy.startOf('week');
  for (const barberia of mundo.barberias.values()) {
    if (!(await funcionalidadDisponible(barberia.id, 'RESUMEN_IA'))) continue;
    const semanas = barberia.clave === 'demanda' ? [2, 1] : [1];
    for (const atras of semanas) {
      const desde = fechaIso(lunes.minus({ weeks: atras }));
      const hasta = fechaIso(lunes.minus({ weeks: atras }).plus({ days: 6 }));
      const consulta = { periodo: 'rango' as const, desde, hasta };
      const estadisticas = await obtenerEstadisticas(barberia.id, consulta);
      const demanda = await obtenerDemanda(barberia.id, consulta);
      const datos = entradaResumen(desde, hasta, estadisticas, demanda);
      const sinCitas = estadisticas.tarjetas.citas.actual === 0 && demanda.mapaCalor.length === 0;
      await baseDatos.resumenSemanal.create({
        data: {
          barberiaId: barberia.id,
          semanaInicio: new Date(`${desde}T00:00:00Z`),
          estado: 'LISTO',
          origen: 'PLANTILLA',
          ...plantillaResumen(datos, sinCitas),
          datos: datos as unknown as Prisma.InputJsonValue,
          creadoEn: ahora,
        },
      });
      if (atras === 1) resumidas.push({ barberia, semanaInicio: desde });
    }
  }
  return resumidas;
}

// ---------------------------------------------------------------------------------------------
// Avisos

async function crearAvisos(
  { mundo, agenda, ahora, hoy, azar }: Contexto,
  datosPrevios: {
    resenas: Prisma.ResenaCreateManyInput[];
    reportes: Prisma.ReporteResenaCreateManyInput[];
    resumidas: { barberia: BarberiaDemo; semanaInicio: string }[];
  },
) {
  const { cuentas, barberias, vinculados } = mundo;
  const avisos: Prisma.NotificacionCreateManyInput[] = [];
  const barberia = (clave: string) => barberias.get(clave)!;
  let n = 0;

  const aviso = (
    usuarioId: string,
    tipo: TipoNotificacion,
    titulo: string,
    cuerpo: string,
    datos: Record<string, unknown>,
    opciones: { panel?: string; creadoEn?: number; leido?: boolean } = {},
  ) => {
    n += 1;
    const creadoEn = opciones.creadoEn ?? ahora.getTime() - (1 + (n % 40)) * HORA_MS;
    avisos.push({
      id: idDemo(`aviso:${usuarioId}:${tipo}:${n}`),
      usuarioId,
      barberiaId: opciones.panel ?? null,
      tipo,
      titulo: titulo.slice(0, 120),
      cuerpo: cuerpo.slice(0, 300),
      datos: { tipo, ...datos } as Prisma.InputJsonValue,
      leidaEn: (opciones.leido ?? n % 3 === 0) ? new Date(creadoEn + MINUTO_MS) : null,
      creadoEn: new Date(creadoEn),
    });
  };
  const paraPropietarios = (
    b: BarberiaDemo,
    tipo: TipoNotificacion,
    titulo: string,
    cuerpo: string,
    datos: Record<string, unknown> = {},
    creadoEn?: number,
  ) => {
    for (const id of b.propietarios) {
      aviso(id, tipo, titulo, cuerpo, { barberiaId: b.id, ...datos }, { panel: b.id, creadoEn });
    }
  };

  const citasDe = (persona: Persona) =>
    agenda.citas.filter((c) => c.clienteId === persona.id).sort(porFecha);
  const deCita = (c: CitaDemo) => ({ citaId: c.id, barberiaId: c.barberia.id });
  const cuando = (c: CitaDemo) => diaDe(c.iniciaEn).setLocale('es').toFormat("cccc d 'de' LLLL");

  // Cliente con historial (y los vinculados).
  for (const persona of [cuentas.clienteActivo, ...vinculados.clientes]) {
    const citas = citasDe(persona);
    const proxima = citas.find((c) => c.estado === 'CONFIRMADA' && c.iniciaEn > ahora)!;
    const hecha = citas.filter((c) => c.estado === 'COMPLETADA').at(-1)!;
    aviso(
      persona.id,
      'RECORDATORIO_CITA',
      'Recordatorio de tu cita',
      `${proxima.servicio.nombre} en ${proxima.barberia.nombre}, ${cuando(proxima)}.`,
      deCita(proxima),
    );
    aviso(
      persona.id,
      'RESENA_SOLICITADA',
      '¿Cómo te fue?',
      `Cuenta cómo te atendieron en ${hecha.barberia.nombre}.`,
      deCita(hecha),
    );
  }
  const activo = cuentas.clienteActivo;
  const propia = citasDe(activo).find((c) => c.estado === 'CONFIRMADA' && c.iniciaEn > ahora)!;
  aviso(
    activo.id,
    'CITA_SERVICIO_CAMBIADO',
    'Servicio de cita cambiado',
    `${propia.servicio.nombre} en ${propia.barberia.nombre} · ${cuando(propia)}`,
    deCita(propia),
  );
  const media = barberia('media');
  aviso(
    activo.id,
    'HORARIO_LIBERADO',
    'Se liberó un horario',
    `Hay un horario libre en ${media.nombre}.`,
    {
      barberiaId: media.id,
      servicioId: media.servicios[0]!.id,
      fecha: fechaIso(hoy.minus({ days: 6 })),
    },
    { creadoEn: ahora.getTime() - 8 * DIA_MS, leido: true },
  );
  const cancelada = citasDe(cuentas.clienteDevolucion).at(-1)!;
  aviso(
    cuentas.clienteDevolucion.id,
    'CITA_CANCELADA',
    'La barbería canceló tu cita',
    `${cancelada.barberia.nombre}: ${cuando(cancelada)}.`,
    deCita(cancelada),
  );
  const volver = citasDe(cuentas.clienteVolver)
    .filter((c) => c.estado === 'COMPLETADA')
    .at(-1)!;
  aviso(
    cuentas.clienteVolver.id,
    'TOCA_VOLVER',
    '¿Ya te toca cortarte?',
    `Hace un mes de tu último corte en ${volver.barberia.nombre}.`,
    {
      barberiaId: volver.barberia.id,
      barberoId: volver.barbero.perfilId,
      servicioId: volver.servicio.id,
    },
    { creadoEn: ahora.getTime() - 2 * DIA_MS },
  );

  // Muchos avisos para probar la paginación.
  const suyas = citasDe(cuentas.clienteAvisos);
  for (let i = 0; i < AVISOS_DE_PAGINACION; i += 1) {
    const cita = suyas[i % suyas.length]!;
    const tipo = i % 2 ? 'RECORDATORIO_CITA' : 'CITA_CREADA';
    aviso(
      cuentas.clienteAvisos.id,
      tipo,
      i % 2 ? 'Recordatorio de tu cita' : 'Cita confirmada',
      `${cita.servicio.nombre} en ${cita.barberia.nombre} (aviso ${i + 1}).`,
      deCita(cita),
      { creadoEn: ahora.getTime() - (i + 1) * (DIA_MS / 2), leido: i % 2 === 0 },
    );
  }

  // Barberos (app).
  const demanda = barberia('demanda');
  for (const barbero of demanda.barberos.filter(
    (b) =>
      b.usuarioId === cuentas.barberoLleno.id ||
      vinculados.barberos.some((p) => p.id === b.usuarioId),
  )) {
    const propias = agenda.citas
      .filter((c) => c.barbero.perfilId === barbero.perfilId && c.estado === 'CONFIRMADA')
      .filter((c) => c.iniciaEn > ahora)
      .sort(porFecha);
    for (const cita of propias.slice(0, 3)) {
      aviso(
        barbero.usuarioId,
        'CITA_CREADA',
        'Nueva cita',
        `${cita.servicio.nombre}, ${cuando(cita)}.`,
        deCita(cita),
      );
    }
  }

  // Bloqueos: aprobados y pendientes avisan al propietario; uno rechazado, al barbero.
  for (const bloqueo of agenda.bloqueos.filter((b) => b.perfilBarberoId !== null)) {
    const b = [...barberias.values()].find((x) => x.id === bloqueo.barberiaId)!;
    const nombre = b.barberos.find((x) => x.perfilId === bloqueo.perfilBarberoId)!.nombre;
    const pendiente = bloqueo.estado === 'PENDIENTE';
    paraPropietarios(
      b,
      pendiente ? 'BLOQUEO_POR_APROBAR' : 'BLOQUEO_CREADO',
      pendiente ? 'Bloqueo por aprobar' : 'Nuevo bloqueo en la agenda',
      `${nombre}: ${bloqueo.motivo}`,
      { bloqueoId: bloqueo.id },
    );
  }
  aviso(
    cuentas.barberoPermiso.id,
    'BLOQUEO_RECHAZADO',
    'Bloqueo rechazado',
    'Tu bloqueo de la semana pasada no fue aprobado. Ese horario vuelve a estar disponible.',
    { barberiaId: media.id, bloqueoId: idDemo('bloqueo:rechazado') },
  );

  // Reseñas.
  const reportada = datosPrevios.reportes[0];
  if (reportada) {
    paraPropietarios(demanda, 'RESENA_REPORTADA', 'Reseña reportada', reportada.motivo, {
      resenaId: reportada.resenaId,
      reporteId: reportada.id,
    });
  }
  for (const b of [demanda, media, barberia('basico')]) {
    const recientes = datosPrevios.resenas
      .filter((r) => r.barberiaId === b.id && !r.oculta)
      .slice(-2);
    for (const resena of recientes) {
      paraPropietarios(
        b,
        'NUEVA_RESENA',
        'Nueva reseña',
        `${resena.calificacion} de 5 estrellas.`,
        { resenaId: resena.id },
      );
    }
  }

  // Operación del panel. Los de «citas sin cerrar» de hoy evitan que la tarea los repita.
  const ayer = hoy.minus({ days: 1 });
  const sinCerrar = new Set(
    agenda.citas
      .filter((c) => c.estado === 'CONFIRMADA' && diaDe(c.terminaEn).hasSame(ayer, 'day'))
      .map((c) => c.barberia),
  );
  for (const b of sinCerrar) {
    paraPropietarios(
      b,
      'CITAS_SIN_CERRAR',
      'Citas sin cerrar de ayer',
      'Márcalas como completadas o ausentes.',
      { fecha: fechaIso(ayer) },
      ahora.getTime(),
    );
  }
  paraPropietarios(
    demanda,
    'CITAS_SIN_CERRAR',
    'Citas sin cerrar de ayer',
    'Márcalas como completadas o ausentes.',
    { fecha: fechaIso(hoy.minus({ days: 9 })) },
    ahora.getTime() - 8 * DIA_MS,
  );
  paraPropietarios(
    barberia('pausada'),
    'BARBERIA_PAUSADA',
    'Tu barbería sigue pausada',
    'Llegó la fecha de regreso. Actívala cuando vuelvas a atender.',
    {},
    ahora.getTime() - 30 * DIA_MS,
  );
  paraPropietarios(
    barberia('cerrada'),
    'DEVOLUCION_ANTICIPO',
    'Anticipo pausado por un reembolso reclamado',
    'El cliente indicó que no recibió el reembolso. Revisa el caso y registra un comprobante nuevo.',
  );
  for (const [clave, titulo, cuerpo] of [
    ['media', 'Tu prueba termina en 7 días', 'Revisa tu fecha de vencimiento en Suscripción.'],
    [
      'sincortes',
      'Comenzó el período de gracia',
      'Activa un plan antes de que termine la gracia para seguir recibiendo reservas.',
    ],
    [
      'suspendida',
      'Suscripción suspendida',
      'La barbería dejó de aceptar nuevas reservas. Puedes recuperar el acceso desde Suscripción.',
    ],
  ] as const) {
    paraPropietarios(barberia(clave), 'SUSCRIPCION', titulo, cuerpo, { destino: '/suscripcion' });
  }
  for (const { barberia: b, semanaInicio } of datosPrevios.resumidas) {
    paraPropietarios(
      b,
      'RESUMEN_SEMANAL',
      'Tu resumen de la semana',
      'Ya puedes ver cómo le fue a tu barbería la semana pasada.',
      { semanaInicio },
      ahora.getTime() - (1 + azar.entero(0, 2)) * HORA_MS,
    );
  }

  const faltan = TIPOS_NOTIFICACION.filter((tipo) => !avisos.some((a) => a.tipo === tipo));
  if (faltan.length > 0) throw new Error(`Semilla: faltan avisos de tipo ${faltan.join(', ')}.`);
  await enLotes(avisos, (data) => baseDatos.notificacion.createMany({ data }));
  return avisos.length;
}

export async function crearActividad(contexto: Contexto) {
  const { resenas, reportes } = await crearResenas(contexto);
  const favoritos = await crearPreferencias(contexto);
  const consultas = await crearAsesor(contexto);
  const resumidas = await crearResumenes(contexto);
  const avisos = await crearAvisos(contexto, { resenas, reportes, resumidas });
  return {
    resenas: resenas.length,
    reportesResena: reportes.length,
    favoritos,
    consultasEstilo: consultas,
    resumenesSemanales: resumidas.length,
    notificaciones: avisos,
  };
}
