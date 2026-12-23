// Pruebas de la semilla de demostración (D-132): protecciones, datos que la API podría producir, los
// casos para probar cada flujo, una pasada de las tareas automáticas sin llamadas externas y fechas
// límite. Usa volumen reducido e imágenes pequeñas; las fotos reales no se versionan.
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DateTime } from 'luxon';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  sembrarDemo,
  mensajeDeError,
  verificarAlmacenDemo,
  verificarEntornoDemo,
  verificarPasarelaDemo,
  type OpcionesSemillaDemo,
} from '../../prisma/semilla-demo';
import { fijarAlmacenArchivos, restaurarAlmacenArchivos } from '../compartido/almacen-archivos';
import { baseDatos } from '../compartido/base-datos';
import { configuracion } from '../compartido/configuracion';
import { ESTILOS_CORTE, TIPOS_NOTIFICACION } from '../compartido/contrato';
import { crearEnvioCorreoMemoria, fijarEnvioCorreo } from '../compartido/envio-correo';
import {
  fijarEnvioNotificaciones,
  restaurarEnvioNotificaciones,
} from '../compartido/envio-notificaciones';
import { verificarCupoBarbero } from '../compartido/plan';
import { fijarAhora, restaurarAhora } from '../compartido/reloj';
import { cancelarCita, crearCita, disponibilidad } from '../modulos/reservas/servicio';
import { revisarSuscripciones } from '../modulos/suscripcion/servicio';
import {
  avisarOperacionPanel,
  limpiarArchivos,
  limpiarNotificaciones,
  ofrecerHorariosLiberados,
  recordarCitas,
  recordarVolver,
  resumirSemana,
  solicitarResenas,
  vencerAnticipos,
} from '../tareas';
import { AlmacenArchivosDePrueba } from './almacen-archivos';

const ZONA = 'America/Guayaquil';
const enGuayaquil = (iso: string) => DateTime.fromISO(iso, { zone: ZONA }).toJSDate();
// Miércoles a media mañana: hay cita en curso.
const MIERCOLES = enGuayaquil('2026-12-23T10:40:00');
const VOLUMEN = 0.3;
const CORREOS = {
  correosPropietarios: ['dueno.real@correo.com'],
  correosBarberos: ['barbero.real@correo.com'],
  correosClientes: ['cliente.real@correo.com'],
};

const original = {
  PASARELA_PAGOS: configuracion.PASARELA_PAGOS,
  PAGOS_CLAVE_CIFRADO: configuracion.PAGOS_CLAVE_CIFRADO,
  PAGOS_SECRETO_WEBHOOK: configuracion.PAGOS_SECRETO_WEBHOOK,
};
let carpetaImagenes: string;

async function carpetaDeImagenes(): Promise<string> {
  const carpeta = await mkdtemp(join(tmpdir(), 'barberly-semilla-fotos-'));
  let n = 0;
  // Cada archivo tiene su propio color, para detectar fotos repetidas.
  const jpg = (lado: number) => {
    n += 1;
    return sharp({
      create: {
        width: lado,
        height: lado,
        channels: 3,
        background: { r: (n * 37) % 256, g: (n * 11) % 256, b: n % 256 },
      },
    })
      .jpeg()
      .toBuffer();
  };
  for (const { codigo } of ESTILOS_CORTE) {
    await mkdir(join(carpeta, 'portafolio', codigo), { recursive: true });
    await writeFile(join(carpeta, 'portafolio', codigo, 'a-chica.jpg'), await jpg(24));
    await writeFile(join(carpeta, 'portafolio', codigo, 'b-grande.jpg'), await jpg(48));
  }
  await mkdir(join(carpeta, 'portadas'), { recursive: true });
  await writeFile(join(carpeta, 'portadas', 'uno.jpg'), await jpg(48));
  await writeFile(
    join(carpeta, 'asignacion-demo.json'),
    JSON.stringify({
      barberias: [{ alias: 'barberia-demo-01', portada: 'portadas/uno.jpg', barberos: [] }],
    }),
  );
  return carpeta;
}

function sembrar(opciones: OpcionesSemillaDemo = {}) {
  return sembrarDemo({
    tamanoImagen: 48,
    carpetaImagenes,
    ahora: MIERCOLES,
    volumen: VOLUMEN,
    silencioso: true,
    ...opciones,
  });
}

const cuenta = (nombre: string) =>
  baseDatos.usuario.findUniqueOrThrow({ where: { correo: `${nombre}@barberly.test` } });

const minutos = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

// Reglas que cumple cualquier dato que la API pueda producir.
async function comprobarCoherencia() {
  const [citas, horarios, bloqueos, barberias] = await Promise.all([
    baseDatos.cita.findMany({ include: { servicio: true } }),
    baseDatos.horarioAtencion.findMany(),
    baseDatos.bloqueo.findMany(),
    baseDatos.barberia.findMany({ include: { resenas: true } }),
  ]);
  const activas = citas.filter((c) => c.estado !== 'CANCELADA');

  // Sin solapes por barbero ni por cliente (también entre barberías, RN-08).
  for (const clave of ['perfilBarberoId', 'clienteId'] as const) {
    const grupos = new Map<string, typeof activas>();
    for (const cita of activas) {
      const id = cita[clave];
      if (id) grupos.set(id, [...(grupos.get(id) ?? []), cita]);
    }
    for (const lista of grupos.values()) {
      lista.sort((a, b) => a.iniciaEn.getTime() - b.iniciaEn.getTime());
      for (let i = 1; i < lista.length; i += 1) {
        expect(lista[i]!.iniciaEn.getTime()).toBeGreaterThanOrEqual(
          lista[i - 1]!.terminaEn.getTime(),
        );
      }
    }
  }

  // Dentro del horario general y del barbero, fuera de pausas y bloqueos, en la rejilla de 15 min.
  const fuera: string[] = [];
  for (const cita of activas) {
    const inicio = DateTime.fromJSDate(cita.iniciaEn, { zone: ZONA });
    const desde = inicio.hour * 60 + inicio.minute;
    const hasta = desde + cita.duracionReserva;
    if (inicio.minute % 15 !== 0 || cita.duracionReserva !== cita.servicio.duracionMinutos) {
      fuera.push(`${cita.id}: rejilla o duración`);
    }
    for (const perfil of [null, cita.perfilBarberoId]) {
      const h = horarios.find(
        (x) =>
          x.barberiaId === cita.barberiaId &&
          x.perfilBarberoId === perfil &&
          x.diaSemana === inicio.weekday % 7,
      );
      const enPausa =
        h?.inicioPausa && h.finPausa
          ? desde < minutos(h.finPausa) && hasta > minutos(h.inicioPausa)
          : false;
      if (!h || desde < minutos(h.horaApertura) || hasta > minutos(h.horaCierre) || enPausa) {
        fuera.push(`${cita.id}: fuera de horario`);
      }
    }
    const bloqueada = bloqueos.some(
      (b) =>
        b.barberiaId === cita.barberiaId &&
        (b.perfilBarberoId === null || b.perfilBarberoId === cita.perfilBarberoId) &&
        cita.iniciaEn < b.terminaEn &&
        cita.terminaEn > b.iniciaEn,
    );
    if (bloqueada) fuera.push(`${cita.id}: en un bloqueo`);
  }
  expect(fuera).toEqual([]);

  // Ningún cliente supera las citas activas que permite la barbería.
  for (const barberia of barberias) {
    const porCliente = new Map<string, number>();
    for (const cita of activas) {
      if (cita.barberiaId !== barberia.id || !cita.clienteId) continue;
      if (cita.iniciaEn < MIERCOLES || !['CONFIRMADA', 'PENDIENTE'].includes(cita.estado)) continue;
      porCliente.set(cita.clienteId, (porCliente.get(cita.clienteId) ?? 0) + 1);
    }
    expect(Math.max(0, ...porCliente.values())).toBeLessThanOrEqual(barberia.maxCitasActivas);

    const visibles = barberia.resenas.filter((r) => !r.oculta);
    const promedio = visibles.length
      ? visibles.reduce((s, r) => s + r.calificacion, 0) / visibles.length
      : 0;
    expect(barberia.totalResenas).toBe(visibles.length);
    expect(barberia.calificacionPromedio.toFixed(2)).toBe(promedio.toFixed(2));
  }
}

beforeAll(async () => {
  configuracion.PASARELA_PAGOS = 'simulada';
  configuracion.PAGOS_CLAVE_CIFRADO = randomBytes(32).toString('base64');
  configuracion.PAGOS_SECRETO_WEBHOOK = randomBytes(32).toString('hex');
  carpetaImagenes = await carpetaDeImagenes();
}, 60_000);

afterAll(async () => {
  Object.assign(configuracion, original);
  await rm(carpetaImagenes, { recursive: true, force: true });
});

afterEach(() => {
  restaurarAhora();
  restaurarAlmacenArchivos();
  restaurarEnvioNotificaciones();
  vi.restoreAllMocks();
});

describe('Semilla de demostración: protecciones (D-132)', () => {
  it('rechaza producción y bases que no sean locales', () => {
    const local = 'postgresql://u:c@localhost:5432/barberly';
    expect(() => verificarEntornoDemo('production', local)).toThrow(/producción/i);
    expect(() =>
      verificarEntornoDemo('development', 'postgresql://u:c@db.remota.com:5432/barberly'),
    ).toThrow(/localhost o 127\.0\.0\.1/);
    expect(() => verificarEntornoDemo('development', local)).not.toThrow();
  });

  it('rechaza un ?host= ajeno y no muestra la clave de una URL mal escrita', () => {
    const local = 'postgresql://u:c@localhost:5432/barberly';
    expect(() => verificarEntornoDemo('development', `${local}?host=db.remota.com`)).toThrow(
      /base local/,
    );
    expect(() => verificarEntornoDemo('development', `${local}?host=/cloudsql/x`)).toThrow(
      /base local/,
    );
    expect(() => verificarEntornoDemo('development', `${local}?host=localhost`)).not.toThrow();
    let mensaje = '';
    try {
      verificarEntornoDemo('development', 'postgresql://u:clave/secreta@localhost:5432/barberly');
    } catch (error) {
      mensaje = mensajeDeError(error);
    }
    expect(mensaje).toContain('DATABASE_URL');
    expect(mensaje).not.toContain('secreta');
  });

  it('exige el almacén local antes de borrar y no vuelca filas de un error de la base', () => {
    const datos = { ...configuracion, NODE_ENV: 'development' as const };
    expect(() => verificarAlmacenDemo({ ...datos, ALMACEN_TIPO: 's3' })).toThrow(/ALMACEN_TIPO/);
    expect(() => verificarAlmacenDemo({ ...datos, ALMACEN_TIPO: 'memoria' })).toThrow();
    expect(() => verificarAlmacenDemo({ ...datos, ALMACEN_TIPO: 'local' })).not.toThrow();
    const error = Object.assign(new Error('data: { claveHash: "abc" }'), {
      name: 'PrismaClientValidationError',
    });
    expect(mensajeDeError(error)).toBe('PrismaClientValidationError');
  });

  it('solo admite la pasarela de prueba y nombra la variable que falta sin mostrar valores', () => {
    const base = { ...configuracion };
    expect(() => verificarPasarelaDemo({ ...base, PASARELA_PAGOS: 'payphone' })).toThrow(
      /PASARELA_PAGOS/,
    );
    expect(() => verificarPasarelaDemo({ ...base, PAGOS_CLAVE_CIFRADO: undefined })).toThrow(
      /PAGOS_CLAVE_CIFRADO.*openssl rand -base64 32/,
    );
    expect(() =>
      verificarPasarelaDemo({
        ...base,
        NODE_ENV: 'development',
        PAGOS_SECRETO_WEBHOOK: undefined,
      }),
    ).toThrow(/PAGOS_SECRETO_WEBHOOK.*openssl rand -hex 32/);
    let mensaje = '';
    try {
      verificarPasarelaDemo({ ...base, PAGOS_SECRETO_WEBHOOK: base.JWT_SECRETO });
    } catch (error) {
      mensaje = (error as Error).message;
    }
    expect(mensaje).toContain('PAGOS_SECRETO_WEBHOOK');
    expect(mensaje).not.toContain(base.JWT_SECRETO);
  });
});

describe('Semilla de demostración: datos (D-132)', () => {
  const almacen = new AlmacenArchivosDePrueba();
  let resultado: Awaited<ReturnType<typeof sembrarDemo>>;

  beforeAll(async () => {
    fijarAlmacenArchivos(almacen);
    const inicio = Date.now();
    resultado = await sembrar(CORREOS);
    console.log(`Semilla con volumen ${VOLUMEN}: ${Date.now() - inicio} ms`, resultado.conteos);
    restaurarAlmacenArchivos();
  }, 180_000);

  it('deja datos coherentes: horarios, solapes, citas activas y promedios', async () => {
    await comprobarCoherencia();
    expect(resultado.avisos).toEqual([]);
    expect(resultado.citaEnCursoCreada).toBe(true);
  });

  it('cubre todos los estados de citas, pagos, devoluciones, bloqueos y reportes', async () => {
    const [citas, pagos, bloqueos, reportes, resenas] = await Promise.all([
      baseDatos.cita.findMany(),
      baseDatos.pago.findMany(),
      baseDatos.bloqueo.findMany(),
      baseDatos.reporteResena.findMany(),
      baseDatos.resena.findMany(),
    ]);
    const unicos = <T>(lista: T[]) => [...new Set(lista)].sort();
    expect(unicos(citas.map((c) => c.estado))).toEqual(
      ['AUSENTE', 'CANCELADA', 'COMPLETADA', 'CONFIRMADA', 'PENDIENTE'].sort(),
    );
    expect(unicos(pagos.map((p) => p.estado))).toEqual(
      ['APROBADO', 'FALLIDO', 'PENDIENTE', 'REEMBOLSADO'].sort(),
    );
    expect(unicos(pagos.filter((p) => p.tipo === 'FINAL').map((p) => p.metodo))).toEqual(
      ['DEUNA', 'EFECTIVO', 'TRANSFERENCIA'].sort(),
    );
    expect(unicos(pagos.map((p) => p.metodo))).toContain('TARJETA');
    expect(pagos.some((p) => p.motivoAjuste)).toBe(true);
    expect(unicos(pagos.flatMap((p) => p.devolucionEstado ?? []))).toEqual(
      ['EN_REVERSO', 'MARCADA', 'PENDIENTE', 'RECIBIDA', 'RECLAMADA', 'REVERTIDA'].sort(),
    );
    const pendientes = pagos.filter((p) => p.devolucionEstado === 'PENDIENTE');
    expect(pendientes.some((p) => p.devolucionVenceEn! < MIERCOLES)).toBe(true);
    expect(pendientes.some((p) => p.devolucionVenceEn! > MIERCOLES)).toBe(true);
    expect(unicos(bloqueos.map((b) => b.estado))).toEqual(['APROBADO', 'PENDIENTE']);
    expect(bloqueos.some((b) => b.perfilBarberoId === null)).toBe(true);
    expect(unicos(reportes.map((r) => r.estado))).toEqual(
      ['DESCARTADO', 'PENDIENTE', 'REVISADO'].sort(),
    );
    expect(resenas.some((r) => r.oculta)).toBe(true);
    expect(resenas.some((r) => r.comentario === null)).toBe(true);

    // Cancelaciones del cliente (siempre a tiempo) y de la barbería, a tiempo y tarde.
    const antelacion = (c: (typeof citas)[number]) =>
      (c.iniciaEn.getTime() - c.canceladaEn!.getTime()) / 60_000;
    const canceladas = citas.filter((c) => c.estado === 'CANCELADA' && c.canceladaPorId);
    const delCliente = canceladas.filter((c) => c.canceladaPorId === c.clienteId);
    const delLocal = canceladas.filter((c) => c.canceladaPorId !== c.clienteId);
    expect(delCliente.length).toBeGreaterThan(0);
    expect(delCliente.every((c) => antelacion(c) >= 120)).toBe(true);
    expect(delLocal.some((c) => antelacion(c) >= 120)).toBe(true);
    expect(delLocal.some((c) => antelacion(c) < 120)).toBe(true);
    // Citas pasadas sin cerrar y sin cuenta.
    expect(citas.some((c) => c.estado === 'CONFIRMADA' && c.terminaEn < MIERCOLES)).toBe(true);
    expect(citas.some((c) => c.clienteId === null && c.telefonoCliente)).toBe(true);
    expect(citas.some((c) => c.archivoFotoReferencia !== null)).toBe(false);
  });

  it('no crea estados que la API no permite: consentimiento, anticipos pausados y rechazos', async () => {
    const consultas = await baseDatos.consultaEstilo.findMany({
      select: { creadoEn: true, usuario: { select: { consentimientoIaEn: true } } },
    });
    expect(consultas.length).toBeGreaterThan(0);
    for (const c of consultas) {
      expect(c.creadoEn.getTime()).toBeGreaterThanOrEqual(c.usuario.consentimientoIaEn!.getTime());
    }

    // Con una devolución vencida o reclamada, la barbería deja de pedir anticipos.
    const devoluciones = await baseDatos.pago.findMany({
      where: { devolucionEstado: { not: null } },
      select: { barberiaId: true, devolucionEstado: true, devolucionVenceEn: true },
    });
    const vencida = devoluciones.find(
      (d) => d.devolucionEstado === 'PENDIENTE' && d.devolucionVenceEn! < MIERCOLES,
    )!;
    expect(
      await baseDatos.pago.count({
        where: {
          barberiaId: vencida.barberiaId,
          tipo: 'ANTICIPO',
          cita: { creadoEn: { gt: vencida.devolucionVenceEn! } },
        },
      }),
    ).toBe(0);

    const rechazado = await baseDatos.pago.findFirstOrThrow({
      where: { estado: 'FALLIDO', cita: { motivoCancelacion: 'Pago rechazado' } },
    });
    expect(rechazado.transaccionPasarela).not.toBeNull();
    expect(
      await baseDatos.registroAuditoria.count({
        where: { entidadId: rechazado.id, accion: 'ANTICIPO_RECHAZADO' },
      }),
    ).toBe(1);
  });

  it('marca cortes válidos, ninguno en barba, con las barberías de Manabí comparables', async () => {
    const barberias = await baseDatos.barberia.findMany({
      include: { servicios: true, suscripcion: true },
    });
    expect(barberias).toHaveLength(9);
    expect(barberias.filter((b) => b.publicada)).toHaveLength(8);

    const validos = new Set<string>(ESTILOS_CORTE.map((e) => e.codigo));
    const servicios = barberias.flatMap((b) => b.servicios);
    expect(servicios.flatMap((s) => s.etiquetasEstilo).every((c) => validos.has(c))).toBe(true);
    const soloBarba = servicios.filter((s) =>
      /^(perfilado|arreglo|afeitado|barba)/i.test(s.nombre),
    );
    expect(soloBarba.length).toBeGreaterThanOrEqual(8);
    expect(soloBarba.every((s) => s.etiquetasEstilo.length === 0)).toBe(true);
    const sinCortes = barberias.find((b) => b.nombre.includes('Señorío'))!;
    expect(sinCortes.servicios.every((s) => s.etiquetasEstilo.length === 0)).toBe(true);
    const ofrecidos = new Set(servicios.flatMap((s) => s.etiquetasEstilo));
    expect(ofrecidos.size).toBeGreaterThan(70);
    expect(ofrecidos.size).toBeLessThan(validos.size);

    // Tres publicadas en Manabí que aceptan reservas, dos en Manta, con cortes a precios distintos.
    const manabi = barberias.filter(
      (b) =>
        b.publicada &&
        b.visibleParaClientes &&
        b.suscripcion!.estado !== 'SUSPENDIDA' &&
        Number(b.latitud) < -0.8 &&
        Number(b.latitud) > -1.2,
    );
    expect(manabi).toHaveLength(3);
    expect(manabi.filter((b) => b.direccion.endsWith('Manta'))).toHaveLength(2);
    const precios = manabi.map(
      (b) =>
        new Set(
          b.servicios
            .filter((s) => s.etiquetasEstilo.includes('fade'))
            .map((s) => String(s.precio)),
        ),
    );
    expect(precios.every((p) => p.size > 0)).toBe(true);
    expect(new Set(precios.flatMap((p) => [...p])).size).toBeGreaterThanOrEqual(3);
  });

  it('reparte el portafolio sin repetir fotos y con la de mayor resolución primero', async () => {
    const fotos = await baseDatos.fotoPortafolio.findMany({
      orderBy: [{ creadaEn: 'desc' }, { id: 'desc' }],
    });
    const porBarbero = new Map<string, typeof fotos>();
    for (const foto of fotos) {
      porBarbero.set(foto.perfilBarberoId, [...(porBarbero.get(foto.perfilBarberoId) ?? []), foto]);
    }
    const cantidades = [...porBarbero.values()].map((l) => l.length);
    expect(Math.max(...cantidades)).toBe(30);
    expect(cantidades).toContain(1);
    expect(porBarbero.size).toBeLessThan(await baseDatos.perfilBarbero.count());

    const contenidos = fotos.map((f) => almacen.guardados.find((g) => g.clave === f.clave)!);
    expect(new Set(contenidos.map((g) => g.contenido.toString('base64'))).size).toBe(fotos.length);
    for (const lista of porBarbero.values()) {
      const anchos = await Promise.all(
        lista.map(async (f) => {
          const guardado = almacen.guardados.find((g) => g.clave === f.clave)!;
          return (await sharp(guardado.contenido).metadata()).width;
        }),
      );
      expect(anchos).toEqual([...anchos].sort((a, b) => b - a));
    }
  });

  it('tiene un aviso de cada tipo, leídos y sin leer, y más de 50 para paginar', async () => {
    const avisos = await baseDatos.notificacion.findMany();
    expect([...new Set(avisos.map((a) => a.tipo))].sort()).toEqual([...TIPOS_NOTIFICACION].sort());
    expect(avisos.some((a) => a.leidaEn)).toBe(true);
    expect(avisos.some((a) => !a.leidaEn)).toBe(true);
    const paginado = await cuenta('cliente.avisos');
    expect(avisos.filter((a) => a.usuarioId === paginado.id).length).toBeGreaterThan(50);
    const citas = new Set(
      (await baseDatos.cita.findMany({ select: { id: true } })).map((c) => c.id),
    );
    for (const aviso of avisos) {
      const { citaId } = aviso.datos as { citaId?: string };
      if (citaId) expect(citas.has(citaId)).toBe(true);
    }
  });

  it('prepara cada cuenta para su caso', async () => {
    const de = async (nombre: string) => {
      const usuario = await cuenta(nombre);
      return baseDatos.cita.findMany({ where: { clienteId: usuario.id } });
    };
    expect(await de('cliente.nuevo')).toEqual([]);
    expect((await cuenta('cliente.sintelefono')).telefono).toBeNull();
    expect((await de('cliente.ausente')).filter((c) => c.estado === 'AUSENTE')).toHaveLength(4);
    const maximo = await de('cliente.maximo');
    expect(maximo.filter((c) => c.estado === 'CONFIRMADA' && c.iniciaEn > MIERCOLES)).toHaveLength(
      3,
    );
    expect((await cuenta('cliente.largo')).nombre.length).toBeGreaterThan(40);

    const sinCitas = await cuenta('barbero.sincitas');
    expect(
      await baseDatos.cita.count({
        where: { perfilBarbero: { membresia: { usuarioId: sinCitas.id } } },
      }),
    ).toBe(0);
    const dos = await cuenta('barbero.dosbarberias');
    expect(await baseDatos.membresia.count({ where: { usuarioId: dos.id } })).toBe(2);
    const invitado = await cuenta('barbero.invitado');
    const invitacion = await baseDatos.membresia.findFirstOrThrow({
      where: { usuarioId: invitado.id },
    });
    expect(invitacion.estado).toBe('INVITADO');

    // Día completo: hoy no le queda ni un turno de 30 minutos.
    const lleno = await cuenta('barbero.lleno');
    const perfil = await baseDatos.perfilBarbero.findFirstOrThrow({
      where: { membresia: { usuarioId: lleno.id } },
      include: { servicios: { include: { servicio: true } } },
    });
    const corto = perfil.servicios.find((s) => s.servicio.duracionMinutos === 30)!;
    fijarAhora(MIERCOLES);
    const libres = await disponibilidad(perfil.barberiaId, {
      servicioId: corto.servicioId,
      barberoId: perfil.id,
      fecha: '2026-12-23',
    });
    expect(libres.horarios).toEqual([]);

    const analisis = await cuenta('cliente.analisis');
    expect(await baseDatos.consultaEstilo.count({ where: { usuarioId: analisis.id } })).toBe(
      configuracion.IA_LIMITE_ANALISIS_DIARIO,
    );
    const simulaciones = await cuenta('cliente.simulaciones');
    expect(await baseDatos.usoPruebatelo.count({ where: { usuarioId: simulaciones.id } })).toBe(
      configuracion.IA_LIMITE_PRUEBATELO_MENSUAL,
    );
    expect(
      await baseDatos.consultaEstilo.count({ where: { citaId: { not: null } } }),
    ).toBeGreaterThan(0);

    const anticipo = await cuenta('cliente.anticipo');
    const pendiente = await baseDatos.cita.findUniqueOrThrow({
      where: { id: resultado.anticipoPendienteCitaId! },
    });
    expect(pendiente.clienteId).toBe(anticipo.id);
    expect(pendiente.estado).toBe('PENDIENTE');
    expect(pendiente.anticipoVenceEn!.getTime() - MIERCOLES.getTime()).toBe(60 * 60_000);
  });

  it('vincula tus correos con contenido y sin gastar los límites del asesor', async () => {
    const demanda = await baseDatos.barberia.findFirstOrThrow({
      where: { nombre: 'Fades del Malecón' },
    });
    const buscar = (correo: string) =>
      baseDatos.usuario.findUniqueOrThrow({
        where: { correo },
        include: {
          membresias: { include: { perfilBarbero: true } },
          citas: true,
          resenas: true,
          favoritos: true,
          notificaciones: true,
          consultasEstilo: true,
        },
      });
    const dueno = await buscar('dueno.real@correo.com');
    expect(dueno.membresias.map((m) => [m.barberiaId, m.rol])).toEqual([
      [demanda.id, 'PROPIETARIO'],
    ]);
    expect(dueno.notificaciones.length).toBeGreaterThan(0);

    const barbero = await buscar('barbero.real@correo.com');
    expect(barbero.membresias.map((m) => m.barberiaId)).toEqual([demanda.id]);
    const perfilId = barbero.membresias[0]!.perfilBarbero!.id;
    const agenda = await baseDatos.cita.findMany({ where: { perfilBarberoId: perfilId } });
    const dias = new Set(
      agenda.map((c) => DateTime.fromJSDate(c.iniciaEn, { zone: ZONA }).toISODate()),
    );
    for (const dia of ['21', '22', '23', '24', '25', '26', '27']) {
      expect(dias).toContain(`2026-12-${dia}`);
    }
    expect(await baseDatos.fotoPortafolio.count({ where: { perfilBarberoId: perfilId } })).toBe(8);
    expect(await baseDatos.resena.count({ where: { perfilBarberoId: perfilId } })).toBeGreaterThan(
      0,
    );

    const cliente = await buscar('cliente.real@correo.com');
    expect(cliente.claveHash).toBeNull();
    expect(cliente.citas.some((c) => c.estado === 'CONFIRMADA' && c.iniciaEn > MIERCOLES)).toBe(
      true,
    );
    expect(cliente.citas.some((c) => c.estado === 'COMPLETADA')).toBe(true);
    expect(cliente.resenas.length).toBeGreaterThan(0);
    expect(cliente.favoritos.length).toBeGreaterThan(0);
    expect(cliente.notificaciones.length).toBeGreaterThan(0);
    expect(cliente.consultasEstilo).toEqual([]);
    expect(resultado.cuentasVinculadas).toHaveLength(3);
  });

  it('una pasada de las tareas automáticas no avisa en cadena ni llama a servicios externos', async () => {
    const push = vi.fn(async () => ({ tokensInvalidos: [] }));
    fijarEnvioNotificaciones({ enviar: push });
    const correo = crearEnvioCorreoMemoria();
    fijarEnvioCorreo(correo);
    const red = vi.spyOn(globalThis, 'fetch');
    const antes = await baseDatos.notificacion.findMany({ select: { id: true } });
    const suscripciones = await baseDatos.suscripcion.findMany({ orderBy: { barberiaId: 'asc' } });

    fijarAhora(MIERCOLES);
    for (const tarea of [
      revisarSuscripciones,
      vencerAnticipos,
      recordarCitas,
      ofrecerHorariosLiberados,
      solicitarResenas,
      recordarVolver,
      avisarOperacionPanel,
      resumirSemana,
      limpiarNotificaciones,
      limpiarArchivos,
    ]) {
      await tarea();
    }

    const nuevas = await baseDatos.notificacion.findMany({
      where: { id: { notIn: antes.map((a) => a.id) } },
      select: { tipo: true, titulo: true },
    });
    console.log('Avisos nuevos tras una pasada de las tareas:', nuevas);
    expect(nuevas).toEqual([]);
    expect(await baseDatos.notificacion.count()).toBe(antes.length);
    expect(await baseDatos.suscripcion.findMany({ orderBy: { barberiaId: 'asc' } })).toEqual(
      suscripciones,
    );
    expect(correo.enviados()).toHaveLength(0);
    expect(red).not.toHaveBeenCalled();
    const pendiente = await baseDatos.cita.findUniqueOrThrow({
      where: { id: resultado.anticipoPendienteCitaId! },
    });
    expect(pendiente.estado).toBe('PENDIENTE');
  }, 60_000);

  it('al cancelar la cita indicada, cliente.espera recibe un solo «horario liberado»', async () => {
    fijarAhora(MIERCOLES);
    const espera = await cuenta('cliente.espera');
    const activo = await cuenta('cliente.activo');
    const contar = () =>
      baseDatos.notificacion.count({
        where: { usuarioId: espera.id, tipo: 'HORARIO_LIBERADO' },
      });
    expect(await contar()).toBe(0);

    await cancelarCita(activo.id, resultado.listaEspera.citaId, {});
    await ofrecerHorariosLiberados();
    await ofrecerHorariosLiberados();

    expect(await contar()).toBe(1);
  }, 60_000);

  it('la API responde como dice la guía: límite de citas, anticipo por ausencias y cupo Básico', async () => {
    fijarAhora(MIERCOLES);
    const reservar = async (nombre: string, barberia: string) => {
      const [usuario, local] = await Promise.all([
        cuenta(nombre),
        baseDatos.barberia.findFirstOrThrow({
          where: { nombre: barberia },
          include: { servicios: { orderBy: { nombre: 'asc' } } },
        }),
      ]);
      const servicioId = local.servicios[0]!.id;
      for (let dias = 1; dias < 20; dias += 1) {
        const fecha = DateTime.fromJSDate(MIERCOLES, { zone: ZONA }).plus({ days: dias });
        const { horarios } = await disponibilidad(local.id, {
          servicioId,
          fecha: fecha.toISODate()!,
        });
        // Un horario que choca con otra cita del mismo cliente no dice nada sobre el límite.
        for (const { iniciaEn } of horarios) {
          try {
            return await crearCita(usuario.id, {
              claveIdempotencia: randomUUID(),
              barberiaId: local.id,
              servicioId,
              iniciaEn,
            });
          } catch (error) {
            if ((error as { codigo?: string }).codigo !== 'CRUCE_DEL_CLIENTE') throw error;
          }
        }
      }
      throw new Error('sin horarios');
    };

    await expect(reservar('cliente.maximo', 'Fades del Malecón')).rejects.toMatchObject({
      codigo: 'LIMITE_DE_CITAS',
    });
    const conAusencias = await reservar('cliente.ausente', 'Tijera & Navaja Costera');
    expect(conAusencias.cita.estado).toBe('PENDIENTE');

    const basico = await baseDatos.barberia.findFirstOrThrow({
      where: { nombre: 'Raíces & Corona Barbershop' },
    });
    await expect(
      baseDatos.$transaction((tx) => verificarCupoBarbero(tx, basico.id)),
    ).rejects.toMatchObject({ codigo: 'LIMITE_BARBEROS' });
  }, 60_000);
});

describe('Semilla de demostración: fechas y repetición (D-132)', () => {
  const fechas = [
    ['lunes antes de abrir', '2026-12-28T06:30:00'],
    ['domingo por la noche', '2026-12-27T22:15:00'],
    ['fin de mes y de año', '2026-12-31T23:30:00'],
    ['primer día del año', '2027-01-01T00:20:00'],
  ] as const;

  it.each(fechas)(
    'siembra sin carpeta de imágenes en %s',
    async (_nombre, iso) => {
      fijarAlmacenArchivos(new AlmacenArchivosDePrueba());
      const resultado = await sembrar({
        ahora: enGuayaquil(iso),
        volumen: 0.1,
        carpetaImagenes: join(carpetaImagenes, 'no-existe'),
      });
      expect(resultado.conteos.barberias).toBe(9);
      expect(resultado.conteos.fotosPortafolio).toBe(0);
      expect(resultado.anticipoPendienteCitaId).not.toBeNull();
    },
    120_000,
  );

  it('dos ejecuciones seguidas dan los mismos datos', async () => {
    fijarAlmacenArchivos(new AlmacenArchivosDePrueba());
    const huella = async () => {
      const citas = await baseDatos.cita.findMany({
        where: { estado: { not: 'PENDIENTE' } },
        orderBy: { id: 'asc' },
        select: { id: true, iniciaEn: true, estado: true },
      });
      return JSON.stringify(citas);
    };
    await sembrar({ volumen: 0.1 });
    const primera = await huella();
    await sembrar({ volumen: 0.1 });
    expect(await huella()).toBe(primera);
  }, 180_000);
});
