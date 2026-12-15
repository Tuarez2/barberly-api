// Semilla de demostración para la presentación (chore/semilla-demo): npm run semilla:demo
// Limpia la base local (y el almacén local si aplica) y siembra 5 barberías en Ecuador con
// servicios, barberos, portafolios, citas pasadas/hoy/futuras, pagos, reseñas, bloqueos,
// lista de espera, notificaciones, favoritos y clientes inactivos (D-69).
// Nunca modifica seed.ts ni las pruebas; no crea ConsultaEstilo, UsoPruebatelo ni fotos en citas.
import { nuevaPrueba } from '../src/compartido/suscripcion';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

import { almacenArchivos, AlmacenLocal } from '../src/compartido/almacen-archivos';
import { baseDatos } from '../src/compartido/base-datos';
import { configuracion } from '../src/compartido/configuracion';
import {
  ESTILOS_CORTE,
  VERSION_TERMINOS_VIGENTE,
  type CodigoEstiloCorte,
} from '../src/compartido/contrato';
import type { EstadoCita, MetodoPago } from '../src/generado/prisma/client';
import { CLAVE_PRUEBA, crearUsuarioDePrueba, limpiarBase } from '../src/pruebas/fabricas';
import {
  BARBERIAS_DEMO,
  CLIENTES_DEMO,
  COMENTARIOS_RESENAS,
  DESCRIPCIONES_PORTAFOLIO,
  NOMBRES_BARBEROS_VINCULADOS,
  NOMBRES_PROPIETARIOS_VINCULADOS,
  NOTAS_CITAS,
  PROPIETARIOS_DEMO,
  type DefinicionHorario,
} from './semilla-demo-datos';
import { crearProveedorImagenesDemo, type ProveedorImagenesDemo } from './semilla-demo-imagenes';

const DESFASE_GUAYAQUIL_HORAS = 5; // America/Guayaquil es UTC-05:00 todo el año (§8.10)
const HORA_MS = 3_600_000;
const MINUTO_MS = 60_000;
const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1']);

const NOMBRE_ESTILO = new Map<CodigoEstiloCorte, string>(
  ESTILOS_CORTE.map((estilo) => [estilo.codigo, estilo.nombre]),
);

export interface OpcionesSemillaDemo {
  tamanoImagen?: number;
  carpetaImagenes?: string;
  ahora?: Date;
  correosPropietarios?: readonly string[];
  correosBarberos?: readonly string[];
  correosClientes?: readonly string[];
  silencioso?: boolean;
}

export interface CuentaResumenDemo {
  correo: string;
  rol: 'PROPIETARIO' | 'BARBERO' | 'CLIENTE';
  barberia: string;
}

export interface ResultadoSemillaDemo {
  cuentasDemo: CuentaResumenDemo[];
  cuentasVinculadas: CuentaResumenDemo[];
  citaEnCursoCreada: boolean;
  avisos: string[];
  conteos: {
    barberias: number;
    barberiasPublicadas: number;
    servicios: number;
    barberosActivos: number;
    barberosInactivos: number;
    clientes: number;
    citasPorEstado: Record<EstadoCita, number>;
    pagos: number;
    fotosPortafolio: number;
    resenas: number;
    reportesResena: number;
    bloqueos: number;
    listaEspera: number;
    notificaciones: number;
    favoritos: number;
  };
}

export function verificarEntornoDemo(
  nodeEnv: string = configuracion.NODE_ENV,
  databaseUrl: string = configuracion.DATABASE_URL,
): void {
  if (nodeEnv === 'production') {
    throw new Error('La semilla de demostración no se ejecuta en producción');
  }
  let host: string;
  try {
    host = new URL(databaseUrl).hostname.toLowerCase();
  } catch {
    throw new Error('DATABASE_URL no es válida');
  }
  if (!HOSTS_LOCALES.has(host)) {
    throw new Error('La semilla de demostración solo se ejecuta contra localhost o 127.0.0.1');
  }
}

function leerListaCorreos(variable: string): string[] {
  const crudo = process.env[variable];
  if (!crudo) return [];
  const unicos = new Set<string>();
  for (const parte of crudo.split(',')) {
    const limpio = parte.trim().toLowerCase();
    if (limpio.includes('@')) unicos.add(limpio);
  }
  return [...unicos];
}

function aMinutos(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function partesLocales(base: Date, diasDesdeHoy = 0) {
  const local = new Date(base.getTime() - DESFASE_GUAYAQUIL_HORAS * HORA_MS);
  const fecha = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + diasDesdeHoy),
  );
  return {
    anio: fecha.getUTCFullYear(),
    mes: fecha.getUTCMonth(),
    dia: fecha.getUTCDate(),
    diaSemana: fecha.getUTCDay(), // 0 = domingo .. 6 = sabado
    horaActual: local.getUTCHours(),
    minutoActual: local.getUTCMinutes(),
  };
}

function horaLocal(base: Date, diasDesdeHoy: number, minutosDelDia: number): Date {
  const { anio, mes, dia } = partesLocales(base, diasDesdeHoy);
  const horas = Math.floor(minutosDelDia / 60);
  const minutos = minutosDelDia % 60;
  return new Date(Date.UTC(anio, mes, dia, horas + DESFASE_GUAYAQUIL_HORAS, minutos, 0, 0));
}

function fechaIsoLocal(base: Date, diasDesdeHoy: number): string {
  const { anio, mes, dia } = partesLocales(base, diasDesdeHoy);
  const mm = String(mes + 1).padStart(2, '0');
  const dd = String(dia).padStart(2, '0');
  return `${anio}-${mm}-${dd}`;
}

function jornadaDeDia(
  horarios: readonly DefinicionHorario[],
  diaSemana: number,
): { apertura: number; cierre: number; inicioPausa: number; finPausa: number } | null {
  const encontrado = horarios.find((h) => h.dias.includes(diaSemana));
  if (!encontrado) return null;
  return {
    apertura: aMinutos(encontrado.horaApertura),
    cierre: aMinutos(encontrado.horaCierre),
    inicioPausa: aMinutos(encontrado.inicioPausa),
    finPausa: aMinutos(encontrado.finPausa),
  };
}

function buscarDiaAbierto(
  base: Date,
  horarios: readonly DefinicionHorario[],
  inicioDias: number,
  direccion: 1 | -1,
): number {
  for (let paso = 0; paso < 14; paso += 1) {
    const dias = inicioDias + paso * direccion;
    const { diaSemana } = partesLocales(base, dias);
    if (jornadaDeDia(horarios, diaSemana) !== null) return dias;
  }
  return inicioDias;
}

async function limpiarAlmacenLocalSiAplica(): Promise<void> {
  const almacen = almacenArchivos();
  if (!(almacen instanceof AlmacenLocal)) return;
  const claves = await almacen.listar('');
  for (const clave of claves) {
    await almacen.eliminar(clave);
  }
}

interface BarberoCreado {
  perfilId: string;
  usuarioId: string;
  barberiaId: string;
  barberiaClave: string;
  barberiaNombre: string;
  barberiaPublicada: boolean;
  nombreVisible: string;
  correo: string;
  estado: 'ACTIVO' | 'INACTIVO';
  horarios: readonly DefinicionHorario[];
  servicios: { id: string; nombre: string; precio: string; duracionMinutos: number }[];
}

interface BarberiaCreada {
  id: string;
  clave: string;
  ciudad: string;
  nombre: string;
  publicada: boolean;
  propietarioId: string;
  horarios: readonly DefinicionHorario[];
  servicios: { id: string; nombre: string; precio: string; duracionMinutos: number }[];
  barberos: BarberoCreado[];
}

interface Intervalo {
  inicio: number;
  fin: number;
}

class PlanificadorCitas {
  private readonly ocupadosPorBarbero = new Map<string, Intervalo[]>();
  private readonly bloqueosPorBarberia = new Map<string, Intervalo[]>();

  registrarBloqueo(barberiaId: string, perfilBarberoId: string | null, inicio: Date, fin: Date) {
    const intervalo = { inicio: inicio.getTime(), fin: fin.getTime() };
    if (perfilBarberoId) {
      const lista = this.ocupadosPorBarbero.get(perfilBarberoId) ?? [];
      lista.push(intervalo);
      this.ocupadosPorBarbero.set(perfilBarberoId, lista);
    } else {
      const lista = this.bloqueosPorBarberia.get(barberiaId) ?? [];
      lista.push(intervalo);
      this.bloqueosPorBarberia.set(barberiaId, lista);
    }
  }

  estaLibre(
    barbero: BarberoCreado,
    base: Date,
    diasDesdeHoy: number,
    inicioMin: number,
    duracionMin: number,
  ): boolean {
    const { diaSemana } = partesLocales(base, diasDesdeHoy);
    const jornada = jornadaDeDia(barbero.horarios, diaSemana);
    if (!jornada) return false;
    const finMin = inicioMin + duracionMin;
    if (inicioMin < jornada.apertura || finMin > jornada.cierre) return false;
    if (inicioMin < jornada.finPausa && finMin > jornada.inicioPausa) return false;

    const inicioMs = horaLocal(base, diasDesdeHoy, inicioMin).getTime();
    const finMs = inicioMs + duracionMin * MINUTO_MS;
    const choca = (lista: Intervalo[] | undefined) =>
      (lista ?? []).some((otro) => inicioMs < otro.fin && finMs > otro.inicio);

    return (
      !choca(this.ocupadosPorBarbero.get(barbero.perfilId)) &&
      !choca(this.bloqueosPorBarberia.get(barbero.barberiaId))
    );
  }

  reservarHueco(barbero: BarberoCreado, inicio: Date, fin: Date) {
    const lista = this.ocupadosPorBarbero.get(barbero.perfilId) ?? [];
    lista.push({ inicio: inicio.getTime(), fin: fin.getTime() });
    this.ocupadosPorBarbero.set(barbero.perfilId, lista);
  }

  buscarHuecoLibre(
    barbero: BarberoCreado,
    base: Date,
    diasDesdeHoy: number,
    duracionMin: number,
    desdeMin = 0,
    hastaMin = 24 * 60,
  ): number | null {
    const { diaSemana } = partesLocales(base, diasDesdeHoy);
    const jornada = jornadaDeDia(barbero.horarios, diaSemana);
    if (!jornada) return null;
    const inicio = Math.max(jornada.apertura, Math.ceil(desdeMin / 15) * 15);
    const limite = Math.min(jornada.cierre - duracionMin, hastaMin - duracionMin);
    for (let minuto = inicio; minuto <= limite; minuto += 15) {
      if (this.estaLibre(barbero, base, diasDesdeHoy, minuto, duracionMin)) return minuto;
    }
    return null;
  }
}

async function crearPortafolioBarbero(
  almacen: ReturnType<typeof almacenArchivos>,
  imagenes: ProveedorImagenesDemo,
  opciones: {
    barberiaId: string;
    perfilBarberoId: string;
    usuarioId: string;
    estilos: readonly CodigoEstiloCorte[];
    ahora: Date;
  },
): Promise<number> {
  const { barberiaId, perfilBarberoId, usuarioId, estilos, ahora } = opciones;
  let total = 0;
  for (let i = 0; i < estilos.length; i += 1) {
    const estilo = estilos[i]!;
    const nombreEstilo = NOMBRE_ESTILO.get(estilo) ?? estilo;
    const descripciones = DESCRIPCIONES_PORTAFOLIO[estilo];
    const descripcion = i % 4 === 3 ? null : (descripciones[i % descripciones.length] ?? null);
    const clave = `barberos/${perfilBarberoId}/portafolio-${randomUUID()}.jpg`;
    const contenido = await imagenes.obtener({
      subcarpeta: `portafolio/${estilo}`,
      titulo: nombreEstilo,
      subtitulo: 'Portafolio Barlis',
      semillaColor: `${estilo}-${perfilBarberoId}-${i}`,
    });
    await almacen.guardar(clave, contenido, 'image/jpeg');
    const creadaEn = new Date(ahora.getTime() - (i + 1) * 3 * 24 * HORA_MS);
    await baseDatos.fotoPortafolio.create({
      data: {
        perfilBarberoId,
        barberiaId,
        clave,
        estilo,
        descripcion,
        consentimientoPor: usuarioId,
        consentimientoEn: creadaEn,
        creadaEn,
      },
    });
    total += 1;
  }
  return total;
}

export async function sembrarDemo(
  opciones: OpcionesSemillaDemo = {},
): Promise<ResultadoSemillaDemo> {
  verificarEntornoDemo();
  await limpiarBase();
  await limpiarAlmacenLocalSiAplica();

  const instanteAhora = opciones.ahora ?? new Date();
  const tamanoImagen = opciones.tamanoImagen ?? 1024;
  const almacen = almacenArchivos();
  const imagenes = crearProveedorImagenesDemo({
    carpetaBase: opciones.carpetaImagenes,
    tamanoImagen,
  });

  const avisos: string[] = [];
  const cuentasDemo: CuentaResumenDemo[] = [];
  const cuentasVinculadas: CuentaResumenDemo[] = [];

  // 1. Propietarios demo (3)
  const propietarios = [];
  for (const prop of PROPIETARIOS_DEMO) {
    const usuario = await crearUsuarioDePrueba({
      nombre: prop.nombre,
      correo: prop.correo,
      telefono: prop.telefono,
    });
    propietarios.push(usuario);
  }

  // 2. Clientes demo (25) con consentimiento de términos y asesor IA.
  // SEMILLA_CORREOS_CLIENTES reemplaza, en orden, el correo de los primeros clientes con historial
  // completo (citas pasadas, próximas, reseñas y favoritos) sin clave propia para enlazar con Firebase.
  const correosCli = opciones.correosClientes ?? leerListaCorreos('SEMILLA_CORREOS_CLIENTES');
  const clientes = [];
  for (let i = 0; i < CLIENTES_DEMO.length; i += 1) {
    const cli = CLIENTES_DEMO[i]!;
    const correoReal = correosCli[i]?.trim().toLowerCase();
    const esVinculado = Boolean(correoReal);
    const usuario = await crearUsuarioDePrueba({
      nombre: cli.nombre,
      correo: correoReal ?? cli.correo,
      telefono: cli.telefono,
      conClave: !esVinculado,
    });
    if (i < 20) {
      await baseDatos.usuario.update({
        where: { id: usuario.id },
        data: { consentimientoIaEn: new Date(instanteAhora.getTime() - 15 * 24 * HORA_MS) },
      });
    }
    if (esVinculado && correoReal) {
      cuentasVinculadas.push({
        correo: correoReal,
        rol: 'CLIENTE',
        barberia: 'Cliente con historial (citas, reseñas y favoritos)',
      });
    }
    clientes.push(usuario);
  }

  // 3. 5 barberías con portadas, horarios, servicios, barberos y portafolios
  const barberias: BarberiaCreada[] = [];
  let totalServicios = 0;
  let totalFotosPortafolio = 0;
  let barberosActivos = 0;
  let barberosInactivos = 0;

  for (const def of BARBERIAS_DEMO) {
    const propietario = propietarios[def.indicePropietario]!;
    const barberia = await baseDatos.barberia.create({
      data: {
        suscripcion: { create: nuevaPrueba(instanteAhora) },
        nombre: def.nombre,
        descripcion: def.descripcion,
        direccion: def.direccion,
        telefono: def.telefono,
        latitud: def.latitud,
        longitud: def.longitud,
        zonaHoraria: 'America/Guayaquil',
        publicada: def.publicada,
        activo: true,
      },
    });

    const clavePortada = `barberias/${barberia.id}/portada-${randomUUID()}.jpg`;
    const bufPortada = await imagenes.obtener({
      subcarpeta: 'portadas',
      titulo: def.nombre,
      subtitulo: def.ciudad,
      semillaColor: `portada-${def.clave}`,
    });
    await almacen.guardar(clavePortada, bufPortada, 'image/jpeg');
    await baseDatos.barberia.update({
      where: { id: barberia.id },
      data: { archivoPortada: clavePortada },
    });

    await baseDatos.membresia.create({
      data: {
        usuarioId: propietario.id,
        barberiaId: barberia.id,
        rol: 'PROPIETARIO',
        estado: 'ACTIVO',
      },
    });
    cuentasDemo.push({
      correo: propietario.correo,
      rol: 'PROPIETARIO',
      barberia: `${def.nombre} (${def.ciudad})`,
    });

    // Horarios generales de la barbería
    for (const horario of def.horarios) {
      for (const diaSemana of horario.dias) {
        await baseDatos.horarioAtencion.create({
          data: {
            barberiaId: barberia.id,
            perfilBarberoId: null,
            diaSemana,
            horaApertura: horario.horaApertura,
            horaCierre: horario.horaCierre,
            inicioPausa: horario.inicioPausa,
            finPausa: horario.finPausa,
          },
        });
      }
    }

    // Servicios (4 a 6)
    const serviciosCreados: {
      id: string;
      nombre: string;
      precio: string;
      duracionMinutos: number;
    }[] = [];
    for (const srv of def.servicios) {
      const creado = await baseDatos.servicio.create({
        data: {
          barberiaId: barberia.id,
          nombre: srv.nombre,
          descripcion: srv.descripcion,
          etiquetasEstilo: [...srv.etiquetasEstilo],
          precio: srv.precio,
          duracionMinutos: srv.duracionMinutos,
          activo: true,
        },
      });
      serviciosCreados.push({
        id: creado.id,
        nombre: creado.nombre,
        precio: srv.precio,
        duracionMinutos: srv.duracionMinutos,
      });
      totalServicios += 1;
    }

    // Barberos (2 a 4, 1 inactivo en Guayaquil)
    const barberosCreados: BarberoCreado[] = [];
    for (const barb of def.barberos) {
      const usuarioBarbero = await crearUsuarioDePrueba({
        nombre: barb.nombreUsuario,
        correo: barb.correo,
        telefono: barb.telefono,
      });
      const membresia = await baseDatos.membresia.create({
        data: {
          usuarioId: usuarioBarbero.id,
          barberiaId: barberia.id,
          rol: 'BARBERO',
          estado: barb.estado,
        },
      });
      const perfil = await baseDatos.perfilBarbero.create({
        data: {
          membresiaId: membresia.id,
          barberiaId: barberia.id,
          nombreVisible: barb.nombreVisible,
          puedeEditarHorario: barb.puedeEditarHorario,
        },
      });

      const claveFoto = `barberos/${perfil.id}/foto-${randomUUID()}.jpg`;
      const bufFoto = await imagenes.obtener({
        subcarpeta: 'barberos',
        titulo: barb.nombreVisible,
        subtitulo: def.nombre,
        semillaColor: `barbero-${barb.correo}`,
      });
      await almacen.guardar(claveFoto, bufFoto, 'image/jpeg');
      await baseDatos.perfilBarbero.update({
        where: { id: perfil.id },
        data: { archivoFoto: claveFoto },
      });

      for (const srv of serviciosCreados) {
        await baseDatos.servicioBarbero.create({
          data: {
            perfilBarberoId: perfil.id,
            servicioId: srv.id,
            barberiaId: barberia.id,
          },
        });
      }

      for (const horario of def.horarios) {
        for (const diaSemana of horario.dias) {
          await baseDatos.horarioAtencion.create({
            data: {
              barberiaId: barberia.id,
              perfilBarberoId: perfil.id,
              diaSemana,
              horaApertura: horario.horaApertura,
              horaCierre: horario.horaCierre,
              inicioPausa: horario.inicioPausa,
              finPausa: horario.finPausa,
            },
          });
        }
      }

      totalFotosPortafolio += await crearPortafolioBarbero(almacen, imagenes, {
        barberiaId: barberia.id,
        perfilBarberoId: perfil.id,
        usuarioId: usuarioBarbero.id,
        estilos: barb.estilosPortafolio,
        ahora: instanteAhora,
      });

      if (barb.estado === 'ACTIVO') {
        barberosActivos += 1;
      } else {
        barberosInactivos += 1;
      }

      cuentasDemo.push({
        correo: usuarioBarbero.correo,
        rol: 'BARBERO',
        barberia: `${def.nombre} (${barb.estado === 'INACTIVO' ? 'INACTIVO' : def.ciudad})`,
      });

      barberosCreados.push({
        perfilId: perfil.id,
        usuarioId: usuarioBarbero.id,
        barberiaId: barberia.id,
        barberiaClave: def.clave,
        barberiaNombre: def.nombre,
        barberiaPublicada: def.publicada,
        nombreVisible: barb.nombreVisible,
        correo: usuarioBarbero.correo,
        estado: barb.estado,
        horarios: def.horarios,
        servicios: serviciosCreados,
      });
    }

    barberias.push({
      id: barberia.id,
      clave: def.clave,
      ciudad: def.ciudad,
      nombre: def.nombre,
      publicada: def.publicada,
      propietarioId: propietario.id,
      horarios: def.horarios,
      servicios: serviciosCreados,
      barberos: barberosCreados,
    });
  }

  // Agregamos 3 clientes demo (@barberly.test) representativos a la tabla de cuentas demo
  const clientesDemoRestantes = clientes.filter((c) => c.correo.endsWith('@barberly.test'));
  for (const clienteDemo of clientesDemoRestantes.slice(0, 3)) {
    cuentasDemo.push({
      correo: clienteDemo.correo,
      rol: 'CLIENTE',
      barberia: `(cliente — ${clientesDemoRestantes.length} cuentas @barberly.test)`,
    });
  }

  // 4. Planificador de bloqueos y citas
  const planificador = new PlanificadorCitas();
  const guayaquil = barberias[0]!;
  const manta = barberias[1]!;
  const portoviejo = barberias[2]!;
  const quito = barberias[3]!;
  const publicadas = [guayaquil, manta, portoviejo, quito];

  // Bloqueos: 1 parcial hoy (barbero 2 de Guayaquil) y 1 día completo en próximo día abierto >= +2
  let totalBloqueos = 0;
  const barberoBloqueoHoy = guayaquil.barberos[1]!;
  const inicioBloqHoy = horaLocal(instanteAhora, 0, 15 * 60);
  const finBloqHoy = horaLocal(instanteAhora, 0, 16 * 60);
  await baseDatos.bloqueo.create({
    data: {
      barberiaId: guayaquil.id,
      perfilBarberoId: barberoBloqueoHoy.perfilId,
      iniciaEn: inicioBloqHoy,
      terminaEn: finBloqHoy,
      motivo: 'Capacitación interna de navaja',
    },
  });
  planificador.registrarBloqueo(
    guayaquil.id,
    barberoBloqueoHoy.perfilId,
    inicioBloqHoy,
    finBloqHoy,
  );
  totalBloqueos += 1;

  const diaBloqueoCompleto = buscarDiaAbierto(instanteAhora, guayaquil.horarios, 2, 1);
  const barberoBloqueoDia = guayaquil.barberos[2]!;
  const inicioBloqDia = horaLocal(instanteAhora, diaBloqueoCompleto, 0);
  const finBloqDia = horaLocal(instanteAhora, diaBloqueoCompleto + 1, 0);
  await baseDatos.bloqueo.create({
    data: {
      barberiaId: guayaquil.id,
      perfilBarberoId: barberoBloqueoDia.perfilId,
      iniciaEn: inicioBloqDia,
      terminaEn: finBloqDia,
      motivo: 'Día libre compensatorio',
    },
  });
  planificador.registrarBloqueo(
    guayaquil.id,
    barberoBloqueoDia.perfilId,
    inicioBloqDia,
    finBloqDia,
  );
  totalBloqueos += 1;

  const citasPorEstado: Record<EstadoCita, number> = {
    PENDIENTE: 0,
    CONFIRMADA: 0,
    COMPLETADA: 0,
    CANCELADA: 0,
    AUSENTE: 0,
  };
  let totalPagos = 0;

  interface CitaCompletadaRegistrada {
    id: string;
    barberiaId: string;
    barberiaClave: string;
    perfilBarberoId: string;
    clienteId: string;
    completadaEn: Date;
  }
  const citasCompletadasConCuenta: CitaCompletadaRegistrada[] = [];

  async function crearCitaConPago(parametros: {
    barbero: BarberoCreado;
    servicioIndice: number;
    diasDesdeHoy: number;
    inicioMin: number;
    estado: EstadoCita;
    clienteId: string | null;
    nombreCliente?: string;
    telefonoCliente?: string;
    notas?: string | null;
    metodoPago?: MetodoPago;
    canceladaPorId?: string;
    motivoCancelacion?: string;
  }) {
    const srv =
      parametros.barbero.servicios[
        parametros.servicioIndice % parametros.barbero.servicios.length
      ]!;
    const iniciaEn = horaLocal(instanteAhora, parametros.diasDesdeHoy, parametros.inicioMin);
    const terminaEn = new Date(iniciaEn.getTime() + srv.duracionMinutos * MINUTO_MS);
    const completadaEn =
      parametros.estado === 'COMPLETADA' ? new Date(terminaEn.getTime() + 5 * MINUTO_MS) : null;
    const canceladaEn =
      parametros.estado === 'CANCELADA' ? new Date(iniciaEn.getTime() - 4 * HORA_MS) : null;

    const cita = await baseDatos.cita.create({
      data: {
        barberiaId: parametros.barbero.barberiaId,
        clienteId: parametros.clienteId,
        perfilBarberoId: parametros.barbero.perfilId,
        servicioId: srv.id,
        nombreCliente: parametros.clienteId === null ? (parametros.nombreCliente ?? null) : null,
        telefonoCliente:
          parametros.clienteId === null ? (parametros.telefonoCliente ?? null) : null,
        iniciaEn,
        terminaEn,
        precioReserva: srv.precio,
        duracionReserva: srv.duracionMinutos,
        estado: parametros.estado,
        notas: parametros.notas ?? null,
        completadaEn,
        canceladaPorId:
          parametros.estado === 'CANCELADA' ? (parametros.canceladaPorId ?? null) : null,
        canceladaEn,
        motivoCancelacion:
          parametros.estado === 'CANCELADA' ? (parametros.motivoCancelacion ?? null) : null,
      },
    });
    planificador.reservarHueco(parametros.barbero, iniciaEn, terminaEn);
    citasPorEstado[parametros.estado] += 1;

    if (parametros.estado === 'COMPLETADA') {
      await baseDatos.pago.create({
        data: {
          citaId: cita.id,
          barberiaId: parametros.barbero.barberiaId,
          tipo: 'FINAL',
          metodo: parametros.metodoPago ?? 'EFECTIVO',
          monto: srv.precio,
          estado: 'APROBADO',
          creadoEn: completadaEn ?? terminaEn,
        },
      });
      totalPagos += 1;
      if (parametros.clienteId !== null && completadaEn !== null) {
        citasCompletadasConCuenta.push({
          id: cita.id,
          barberiaId: parametros.barbero.barberiaId,
          barberiaClave: parametros.barbero.barberiaClave,
          perfilBarberoId: parametros.barbero.perfilId,
          clienteId: parametros.clienteId,
          completadaEn,
        });
      }
    }
    return cita;
  }

  // 4a. Clientes que no vuelven (D-69): 3 clientes con cuenta (índices 21, 22, 23) + 1 sin cuenta
  // Última cita COMPLETADA hace 45..56 días y ninguna cita posterior ni futura.
  const clientesInactivosSpecs = [
    { barberia: guayaquil, barberoIdx: 0, clienteId: clientes[21]!.id, diasAtras: 46 },
    { barberia: guayaquil, barberoIdx: 1, clienteId: clientes[22]!.id, diasAtras: 52 },
    { barberia: manta, barberoIdx: 0, clienteId: clientes[23]!.id, diasAtras: 49 },
    {
      barberia: guayaquil,
      barberoIdx: 2,
      clienteId: null,
      nombreCliente: 'Marco Tulio Delgado',
      telefonoCliente: '+593991112233',
      diasAtras: 55,
    },
  ];
  for (const spec of clientesInactivosSpecs) {
    const barbero = spec.barberia.barberos[spec.barberoIdx]!;
    const dia = buscarDiaAbierto(instanteAhora, barbero.horarios, -spec.diasAtras, -1);
    const hueco = planificador.buscarHuecoLibre(barbero, instanteAhora, dia, 30, 10 * 60);
    if (hueco !== null) {
      await crearCitaConPago({
        barbero,
        servicioIndice: 0,
        diasDesdeHoy: dia,
        inicioMin: hueco,
        estado: 'COMPLETADA',
        clienteId: spec.clienteId,
        nombreCliente: spec.nombreCliente,
        telefonoCliente: spec.telefonoCliente,
        metodoPago: 'EFECTIVO',
      });
    }
  }

  // 4b. Citas de los últimos 40 días: COMPLETADA (con pagos), AUSENTE, CANCELADA
  const clientesActivos = clientes.slice(0, 21);
  let cursorCliente = 0;
  const siguienteCliente = () => {
    const cli = clientesActivos[cursorCliente % clientesActivos.length]!;
    cursorCliente += 1;
    return cli;
  };

  for (let idxBarb = 0; idxBarb < publicadas.length; idxBarb += 1) {
    const barberia = publicadas[idxBarb]!;
    const activos = barberia.barberos.filter((b) => b.estado === 'ACTIVO');

    // 9 citas completadas por barbería en los últimos 38 días
    for (let i = 0; i < 9; i += 1) {
      const barbero = activos[i % activos.length]!;
      const diasObjetivo = -(3 + i * 4);
      const dia = buscarDiaAbierto(instanteAhora, barbero.horarios, diasObjetivo, -1);
      const srv = barbero.servicios[i % barbero.servicios.length]!;
      const hueco = planificador.buscarHuecoLibre(
        barbero,
        instanteAhora,
        dia,
        srv.duracionMinutos,
        10 * 60 + (i % 3) * 60,
      );
      if (hueco === null) continue;
      const sinCuenta = i === 7;
      const cliente = sinCuenta ? null : siguienteCliente();
      await crearCitaConPago({
        barbero,
        servicioIndice: i,
        diasDesdeHoy: dia,
        inicioMin: hueco,
        estado: 'COMPLETADA',
        clienteId: cliente?.id ?? null,
        nombreCliente: sinCuenta ? `Cliente Local ${idxBarb + 1}` : undefined,
        telefonoCliente: sinCuenta ? `+59399444000${idxBarb + 1}` : undefined,
        notas: i % 3 === 0 ? NOTAS_CITAS[(idxBarb + i) % NOTAS_CITAS.length] : null,
        metodoPago: i % 2 === 0 ? 'EFECTIVO' : 'TRANSFERENCIA',
      });
    }

    // 1 AUSENTE y 1 CANCELADA por barbería
    const barberoAus = activos[0]!;
    const diaAus = buscarDiaAbierto(instanteAhora, barberoAus.horarios, -(6 + idxBarb * 2), -1);
    const huecoAus = planificador.buscarHuecoLibre(barberoAus, instanteAhora, diaAus, 30, 11 * 60);
    if (huecoAus !== null) {
      await crearCitaConPago({
        barbero: barberoAus,
        servicioIndice: 0,
        diasDesdeHoy: diaAus,
        inicioMin: huecoAus,
        estado: 'AUSENTE',
        clienteId: siguienteCliente().id,
      });
    }

    const barberoCan = activos[1 % activos.length]!;
    const diaCan = buscarDiaAbierto(instanteAhora, barberoCan.horarios, -(5 + idxBarb * 2), -1);
    const huecoCan = planificador.buscarHuecoLibre(barberoCan, instanteAhora, diaCan, 30, 16 * 60);
    if (huecoCan !== null) {
      const cliCan = siguienteCliente();
      await crearCitaConPago({
        barbero: barberoCan,
        servicioIndice: 1,
        diasDesdeHoy: diaCan,
        inicioMin: huecoCan,
        estado: 'CANCELADA',
        clienteId: cliCan.id,
        canceladaPorId: cliCan.id,
        motivoCancelacion: 'Surgió un imprevisto de trabajo',
      });
    }
  }

  // 4c. Citas pasadas sin cerrar (CONFIRMADA con terminaEn + 24h <= ahora → pendienteDeCierre: true)
  for (const barberia of [guayaquil, manta]) {
    const barbero = barberia.barberos[0]!;
    const diaSinCerrar = buscarDiaAbierto(instanteAhora, barbero.horarios, -2, -1);
    const hueco = planificador.buscarHuecoLibre(barbero, instanteAhora, diaSinCerrar, 30, 10 * 60);
    if (hueco !== null) {
      await crearCitaConPago({
        barbero,
        servicioIndice: 0,
        diasDesdeHoy: diaSinCerrar,
        inicioMin: hueco,
        estado: 'CONFIRMADA',
        clienteId: siguienteCliente().id,
        notas: 'Pendiente de registro de cobro en caja',
      });
    }
  }

  // 4d. Citas de HOY (Ajuste 1: no mover horarios; omitir "en curso" fuera de jornada y avisar)
  const { diaSemana: diaHoy, horaActual, minutoActual } = partesLocales(instanteAhora, 0);
  const minutosAhora = horaActual * 60 + minutoActual;
  let citaEnCursoCreada = false;

  const barberoEnCurso = guayaquil.barberos[0]!;
  const jornadaGuayaquilHoy = jornadaDeDia(barberoEnCurso.horarios, diaHoy);
  const inicioEnCurso = Math.floor(minutosAhora / 15) * 15;
  if (
    jornadaGuayaquilHoy !== null &&
    planificador.estaLibre(barberoEnCurso, instanteAhora, 0, inicioEnCurso, 30)
  ) {
    await crearCitaConPago({
      barbero: barberoEnCurso,
      servicioIndice: 0,
      diasDesdeHoy: 0,
      inicioMin: inicioEnCurso,
      estado: 'CONFIRMADA',
      clienteId: siguienteCliente().id,
      notas: 'Cita en curso durante la presentación',
    });
    citaEnCursoCreada = true;
  } else {
    avisos.push(
      `Cita "en curso" omitida: la hora actual en America/Guayaquil (${String(horaActual).padStart(2, '0')}:${String(minutoActual).padStart(2, '0')}) está fuera de jornada o en pausa; no se modificaron horarios.`,
    );
  }

  // Citas adicionales de hoy en barberías abiertas hoy (completadas temprano si aplica + por atender)
  for (const barberia of publicadas) {
    const jornadaHoy = jornadaDeDia(barberia.horarios, diaHoy);
    if (!jornadaHoy) continue;
    const activos = barberia.barberos.filter((b) => b.estado === 'ACTIVO');

    // Si ya pasó al menos 1 hora desde la apertura, creamos 1 cita completada hoy y 1 confirmada pasada hoy
    if (minutosAhora >= jornadaHoy.apertura + 60) {
      const barberoTemprano = activos[0]!;
      const huecoComp = planificador.buscarHuecoLibre(
        barberoTemprano,
        instanteAhora,
        0,
        30,
        jornadaHoy.apertura,
        minutosAhora - 30,
      );
      if (huecoComp !== null) {
        await crearCitaConPago({
          barbero: barberoTemprano,
          servicioIndice: 0,
          diasDesdeHoy: 0,
          inicioMin: huecoComp,
          estado: 'COMPLETADA',
          clienteId: siguienteCliente().id,
          metodoPago: 'EFECTIVO',
        });
      }
      const barberoPasada = activos[1 % activos.length]!;
      const huecoPasada = planificador.buscarHuecoLibre(
        barberoPasada,
        instanteAhora,
        0,
        30,
        jornadaHoy.apertura,
        minutosAhora - 30,
      );
      if (huecoPasada !== null) {
        await crearCitaConPago({
          barbero: barberoPasada,
          servicioIndice: 0,
          diasDesdeHoy: 0,
          inicioMin: huecoPasada,
          estado: 'CONFIRMADA',
          clienteId: siguienteCliente().id,
          notas: 'Cita de hoy pendiente de marcar como completada',
        });
      }
    }

    // Citas por atender hoy (después de ahora)
    const desdeFuturoHoy = Math.max(jornadaHoy.apertura, Math.ceil((minutosAhora + 15) / 15) * 15);
    for (let i = 0; i < activos.length; i += 1) {
      const barbero = activos[i]!;
      const hueco = planificador.buscarHuecoLibre(
        barbero,
        instanteAhora,
        0,
        30,
        desdeFuturoHoy + i * 30,
      );
      if (hueco === null) continue;
      const sinCuenta = i === 2;
      await crearCitaConPago({
        barbero,
        servicioIndice: i,
        diasDesdeHoy: 0,
        inicioMin: hueco,
        estado: i % 2 === 0 ? 'CONFIRMADA' : 'PENDIENTE',
        clienteId: sinCuenta ? null : siguienteCliente().id,
        nombreCliente: sinCuenta ? 'Esteban Calle (sin cuenta)' : undefined,
        telefonoCliente: sinCuenta ? '+593995550101' : undefined,
        notas: i === 0 ? NOTAS_CITAS[0] : null,
      });
    }
  }

  // 4e. Próximos 7 días: PENDIENTE y CONFIRMADA, algunas sin cuenta y con notas.
  // Usamos cursor desde el primer cliente para que los correos de SEMILLA_CORREOS_CLIENTES
  // reciban citas próximas garantizadas además de sus citas pasadas, reseñas y favoritos.
  let cursorProximas = 0;
  for (let idxBarb = 0; idxBarb < publicadas.length; idxBarb += 1) {
    const barberia = publicadas[idxBarb]!;
    const activos = barberia.barberos.filter((b) => b.estado === 'ACTIVO');
    for (let paso = 1; paso <= 4; paso += 1) {
      const dia = buscarDiaAbierto(instanteAhora, barberia.horarios, paso + (idxBarb % 2), 1);
      const barbero = activos[paso % activos.length]!;
      const srv = barbero.servicios[paso % barbero.servicios.length]!;
      const hueco = planificador.buscarHuecoLibre(
        barbero,
        instanteAhora,
        dia,
        srv.duracionMinutos,
        10 * 60 + paso * 45,
      );
      if (hueco === null) continue;
      const sinCuenta = paso === 2;
      const clienteProximo = sinCuenta
        ? null
        : clientesActivos[cursorProximas++ % clientesActivos.length]!;
      await crearCitaConPago({
        barbero,
        servicioIndice: paso,
        diasDesdeHoy: dia,
        inicioMin: hueco,
        estado: paso % 2 === 0 ? 'PENDIENTE' : 'CONFIRMADA',
        clienteId: clienteProximo?.id ?? null,
        nombreCliente: sinCuenta ? `Walk-in ${barberia.ciudad} ${paso}` : undefined,
        telefonoCliente: sinCuenta ? `+593996660${idxBarb}${paso}0` : undefined,
        notas: paso % 2 === 1 ? NOTAS_CITAS[(idxBarb + paso) % NOTAS_CITAS.length] : null,
      });
    }
  }

  // 5. Reseñas con calificaciones variadas (promedios distintos) + 1 reporte pendiente
  const calificacionesPorBarberia: Record<string, readonly number[]> = {
    guayaquil: [5, 5, 5, 4, 5, 5, 4, 5],
    manta: [5, 4, 4, 5, 4, 3, 5],
    portoviejo: [5, 5, 4, 5, 4, 5],
    quito: [4, 4, 3, 5, 4, 3, 4],
  };

  let totalResenas = 0;
  let totalReportes = 0;
  let resenaParaReportar: { id: string; barberiaId: string; propietarioId: string } | null = null;
  const indicePorBarberia = new Map<string, number>();
  const comentariosUsados = new Set<string>();

  for (const cita of citasCompletadasConCuenta) {
    const serie = calificacionesPorBarberia[cita.barberiaClave];
    if (!serie) continue;
    const pos = indicePorBarberia.get(cita.barberiaId) ?? 0;
    if (pos >= serie.length) continue;
    indicePorBarberia.set(cita.barberiaId, pos + 1);

    const calificacion = serie[pos]!;
    const plantilla =
      COMENTARIOS_RESENAS.find(
        (c) => c.calificacion === calificacion && !comentariosUsados.has(c.comentario),
      ) ??
      COMENTARIOS_RESENAS.find((c) => !comentariosUsados.has(c.comentario)) ??
      COMENTARIOS_RESENAS[0];
    comentariosUsados.add(plantilla.comentario);

    const resena = await baseDatos.resena.create({
      data: {
        citaId: cita.id,
        barberiaId: cita.barberiaId,
        clienteId: cita.clienteId,
        perfilBarberoId: cita.perfilBarberoId,
        calificacion,
        comentario: plantilla.comentario,
        creadoEn: new Date(cita.completadaEn.getTime() + 6 * HORA_MS),
      },
    });
    totalResenas += 1;

    if (calificacion === 3 && resenaParaReportar === null) {
      const barb = barberias.find((b) => b.id === cita.barberiaId)!;
      resenaParaReportar = {
        id: resena.id,
        barberiaId: barb.id,
        propietarioId: barb.propietarioId,
      };
    }
  }

  // Recalcular calificacionPromedio y totalResenas de cada barbería
  for (const barberia of barberias) {
    const agregado = await baseDatos.resena.aggregate({
      where: { barberiaId: barberia.id, oculta: false },
      _avg: { calificacion: true },
      _count: { _all: true },
    });
    const promedio = agregado._avg.calificacion ? agregado._avg.calificacion.toFixed(2) : '0.00';
    await baseDatos.barberia.update({
      where: { id: barberia.id },
      data: {
        calificacionPromedio: promedio,
        totalResenas: agregado._count._all,
      },
    });
  }

  if (resenaParaReportar) {
    await baseDatos.reporteResena.create({
      data: {
        resenaId: resenaParaReportar.id,
        barberiaId: resenaParaReportar.barberiaId,
        reportadoPorId: resenaParaReportar.propietarioId,
        motivo: 'El comentario hace referencia a una espera que ocurrió en otro local.',
        estado: 'PENDIENTE',
      },
    });
    totalReportes += 1;
  }

  // 6. Lista de espera (4 inscripciones futuras)
  let totalListaEspera = 0;
  for (let i = 0; i < publicadas.length; i += 1) {
    const barberia = publicadas[i]!;
    const dia = buscarDiaAbierto(instanteAhora, barberia.horarios, i + 1, 1);
    const barbero = barberia.barberos[0]!;
    const servicio = barberia.servicios[0]!;
    await baseDatos.listaEspera.create({
      data: {
        barberiaId: barberia.id,
        clienteId: clientes[i]!.id,
        servicioId: servicio.id,
        perfilBarberoId: i % 2 === 0 ? barbero.perfilId : null,
        fecha: fechaIsoLocal(instanteAhora, dia),
      },
    });
    totalListaEspera += 1;
  }

  // 7. Notificaciones (leídas y sin leer)
  const notificacionesSeed = [
    {
      usuarioId: clientes[0]!.id,
      tipo: 'CITA_CREADA',
      titulo: 'Cita confirmada',
      cuerpo: `Tu cita en ${guayaquil.nombre} quedó agendada.`,
      datos: { barberiaId: guayaquil.id },
      leidaEn: new Date(instanteAhora.getTime() - 2 * HORA_MS),
    },
    {
      usuarioId: clientes[0]!.id,
      tipo: 'RECORDATORIO_CITA',
      titulo: 'Recuerda tu cita de mañana',
      cuerpo: `Te esperamos en ${guayaquil.nombre}.`,
      datos: { barberiaId: guayaquil.id },
      leidaEn: null,
    },
    {
      usuarioId: clientes[1]!.id,
      tipo: 'RESENA_SOLICITADA',
      titulo: '¿Cómo te fue en tu corte?',
      cuerpo: `Cuéntanos tu experiencia en ${manta.nombre}.`,
      datos: { barberiaId: manta.id },
      leidaEn: null,
    },
    {
      usuarioId: clientes[2]!.id,
      tipo: 'HORARIO_LIBERADO',
      titulo: 'Se liberó un horario',
      cuerpo: `Hay un cupo disponible en ${portoviejo.nombre}.`,
      datos: { barberiaId: portoviejo.id },
      leidaEn: null,
    },
    {
      usuarioId: clientes[3]!.id,
      tipo: 'CITA_CANCELADA',
      titulo: 'Cita cancelada',
      cuerpo: `Tu cita en ${quito.nombre} fue cancelada.`,
      datos: { barberiaId: quito.id },
      leidaEn: new Date(instanteAhora.getTime() - 24 * HORA_MS),
    },
    {
      usuarioId: guayaquil.barberos[0]!.usuarioId,
      tipo: 'CITA_CREADA',
      titulo: 'Nueva reserva en tu agenda',
      cuerpo: 'Un cliente reservó Fade clásico para hoy.',
      datos: { barberiaId: guayaquil.id },
      leidaEn: null,
    },
    {
      usuarioId: guayaquil.barberos[0]!.usuarioId,
      tipo: 'CITA_CANCELADA',
      titulo: 'Cancelación en tu agenda',
      cuerpo: 'Un horario de esta semana volvió a quedar libre.',
      datos: { barberiaId: guayaquil.id },
      leidaEn: new Date(instanteAhora.getTime() - 5 * HORA_MS),
    },
    {
      usuarioId: propietarios[0]!.id,
      tipo: 'CITA_CREADA',
      titulo: 'Nueva cita registrada',
      cuerpo: `Nueva reserva en ${guayaquil.nombre}.`,
      datos: { barberiaId: guayaquil.id },
      leidaEn: null,
    },
  ];
  for (const notif of notificacionesSeed) {
    await baseDatos.notificacion.create({ data: notif });
  }

  // 8. Favoritos (10)
  const favoritosPares: [number, BarberiaCreada][] = [
    [0, guayaquil],
    [0, manta],
    [1, guayaquil],
    [1, quito],
    [2, portoviejo],
    [3, quito],
    [4, guayaquil],
    [5, manta],
    [6, portoviejo],
    [7, quito],
  ];
  for (const [idxCliente, barb] of favoritosPares) {
    await baseDatos.favorito.create({
      data: { usuarioId: clientes[idxCliente]!.id, barberiaId: barb.id },
    });
  }

  // 9. Vinculación opcional de cuentas Firebase (SEMILLA_CORREOS_PROPIETARIOS y SEMILLA_CORREOS_BARBEROS)
  const correosProp =
    opciones.correosPropietarios ?? leerListaCorreos('SEMILLA_CORREOS_PROPIETARIOS');
  const correosBarb = opciones.correosBarberos ?? leerListaCorreos('SEMILLA_CORREOS_BARBEROS');

  const membresiasVinculadas = new Set<string>();

  for (let i = 0; i < correosProp.length; i += 1) {
    const correo = correosProp[i]!.trim().toLowerCase();
    const barberia = barberias[i % barberias.length]!;
    const nombrePropietario =
      NOMBRES_PROPIETARIOS_VINCULADOS[i % NOMBRES_PROPIETARIOS_VINCULADOS.length]!;
    const usuario = await baseDatos.usuario.upsert({
      where: { correo },
      update: {
        activo: true,
        terminosAceptadosEn: instanteAhora,
        versionTerminos: VERSION_TERMINOS_VIGENTE,
      },
      create: {
        nombre: nombrePropietario,
        correo,
        telefono: `+59399770010${i}`,
        terminosAceptadosEn: instanteAhora,
        versionTerminos: VERSION_TERMINOS_VIGENTE,
      },
    });
    await baseDatos.membresia.upsert({
      where: { usuarioId_barberiaId: { usuarioId: usuario.id, barberiaId: barberia.id } },
      update: { rol: 'PROPIETARIO', estado: 'ACTIVO' },
      create: {
        usuarioId: usuario.id,
        barberiaId: barberia.id,
        rol: 'PROPIETARIO',
        estado: 'ACTIVO',
      },
    });
    membresiasVinculadas.add(`${correo}|${barberia.id}`);
    cuentasVinculadas.push({
      correo,
      rol: 'PROPIETARIO',
      barberia: `${barberia.nombre} (${barberia.ciudad})`,
    });
  }

  for (let i = 0; i < correosBarb.length; i += 1) {
    const correo = correosBarb[i]!.trim().toLowerCase();
    // Elegimos una barbería distinta donde este correo no tenga ya membresía
    let barberia = barberias[i % barberias.length]!;
    for (let offset = 0; offset < barberias.length; offset += 1) {
      const candidata = barberias[(i + offset) % barberias.length]!;
      if (!membresiasVinculadas.has(`${correo}|${candidata.id}`)) {
        barberia = candidata;
        break;
      }
    }
    if (membresiasVinculadas.has(`${correo}|${barberia.id}`)) {
      avisos.push(
        `No se pudo vincular ${correo} como barbero porque ya tiene membresía en todas las barberías sembradas.`,
      );
      continue;
    }

    const nombreBarbero = NOMBRES_BARBEROS_VINCULADOS[i % NOMBRES_BARBEROS_VINCULADOS.length]!;
    const usuario = await baseDatos.usuario.upsert({
      where: { correo },
      update: {
        activo: true,
        terminosAceptadosEn: instanteAhora,
        versionTerminos: VERSION_TERMINOS_VIGENTE,
      },
      create: {
        nombre: nombreBarbero,
        correo,
        telefono: `+59399770020${i}`,
        terminosAceptadosEn: instanteAhora,
        versionTerminos: VERSION_TERMINOS_VIGENTE,
      },
    });
    const membresia = await baseDatos.membresia.create({
      data: {
        usuarioId: usuario.id,
        barberiaId: barberia.id,
        rol: 'BARBERO',
        estado: 'ACTIVO',
      },
    });
    const perfil = await baseDatos.perfilBarbero.create({
      data: {
        membresiaId: membresia.id,
        barberiaId: barberia.id,
        nombreVisible: nombreBarbero,
        puedeEditarHorario: true,
      },
    });
    const claveFoto = `barberos/${perfil.id}/foto-${randomUUID()}.jpg`;
    const bufFoto = await imagenes.obtener({
      subcarpeta: 'barberos',
      titulo: perfil.nombreVisible,
      subtitulo: barberia.nombre,
      semillaColor: `barbero-vinculado-${correo}`,
    });
    await almacen.guardar(claveFoto, bufFoto, 'image/jpeg');
    await baseDatos.perfilBarbero.update({
      where: { id: perfil.id },
      data: { archivoFoto: claveFoto },
    });
    for (const srv of barberia.servicios) {
      await baseDatos.servicioBarbero.create({
        data: { perfilBarberoId: perfil.id, servicioId: srv.id, barberiaId: barberia.id },
      });
    }
    for (const horario of barberia.horarios) {
      for (const diaSemana of horario.dias) {
        await baseDatos.horarioAtencion.create({
          data: {
            barberiaId: barberia.id,
            perfilBarberoId: perfil.id,
            diaSemana,
            horaApertura: horario.horaApertura,
            horaCierre: horario.horaCierre,
            inicioPausa: horario.inicioPausa,
            finPausa: horario.finPausa,
          },
        });
      }
    }
    const estilosBase: readonly CodigoEstiloCorte[] = [
      'fade',
      'fade-bajo',
      'taper',
      'side-part',
      'texturizado',
      'quiff',
    ];
    totalFotosPortafolio += await crearPortafolioBarbero(almacen, imagenes, {
      barberiaId: barberia.id,
      perfilBarberoId: perfil.id,
      usuarioId: usuario.id,
      estilos: estilosBase,
      ahora: instanteAhora,
    });
    barberosActivos += 1;
    membresiasVinculadas.add(`${correo}|${barberia.id}`);
    cuentasVinculadas.push({
      correo,
      rol: 'BARBERO',
      barberia: `${barberia.nombre} (${barberia.ciudad})`,
    });
  }

  avisos.push(...imagenes.avisos);

  const resultado: ResultadoSemillaDemo = {
    cuentasDemo,
    cuentasVinculadas,
    citaEnCursoCreada,
    avisos,
    conteos: {
      barberias: barberias.length,
      barberiasPublicadas: barberias.filter((b) => b.publicada).length,
      servicios: totalServicios,
      barberosActivos,
      barberosInactivos,
      clientes: clientes.length,
      citasPorEstado,
      pagos: totalPagos,
      fotosPortafolio: totalFotosPortafolio,
      resenas: totalResenas,
      reportesResena: totalReportes,
      bloqueos: totalBloqueos,
      listaEspera: totalListaEspera,
      notificaciones: notificacionesSeed.length,
      favoritos: favoritosPares.length,
    },
  };

  if (!opciones.silencioso) {
    imprimirResumen(resultado);
  }

  return resultado;
}

function imprimirResumen(resultado: ResultadoSemillaDemo): void {
  const { conteos } = resultado;
  console.log('\n=== Semilla de demostración Barberly lista ===\n');

  console.log(`Cuentas demo @barberly.test (contraseña común: ${CLAVE_PRUEBA}):`);
  console.table(resultado.cuentasDemo);
  console.log(
    '\nImportante (acceso solo por Firebase, D-40):\n' +
      '  Las cuentas @barberly.test solo pueden iniciar sesión después de ejecutar `npm run semilla:firebase`.\n' +
      '  Solo hace falta correr `npm run semilla:firebase` UNA vez: si después vuelves a ejecutar\n' +
      '  `npm run semilla:demo`, las cuentas siguen en Firebase con el mismo uid y el primer inicio\n' +
      '  de sesión las vuelve a enlazar por correo. Solo repítelo si usaste `--borrar` o si cambia CLAVE_PRUEBA.',
  );

  console.log(
    '\nVinculación con tus cuentas reales de Firebase:\n' +
      '  Define SEMILLA_CORREOS_PROPIETARIOS, SEMILLA_CORREOS_BARBEROS y/o SEMILLA_CORREOS_CLIENTES\n' +
      '  (separados por comas) ANTES de ejecutar `npm run semilla:demo`. Al iniciar sesión con\n' +
      '  Firebase usando ese correo verificado, tu cuenta quedará enlazada automáticamente.',
  );
  if (resultado.cuentasVinculadas.length > 0) {
    console.log('\nCuentas vinculadas en esta ejecución:');
    console.table(resultado.cuentasVinculadas);
  } else {
    console.log('  (Ningún correo configurado en esta ejecución.)');
  }

  if (resultado.avisos.length > 0) {
    console.log('\nAvisos:');
    for (const aviso of resultado.avisos) {
      console.log(`  - ${aviso}`);
    }
  }

  const totalCitas = Object.values(conteos.citasPorEstado).reduce((acc, n) => acc + n, 0);
  console.log('\nResumen de conteos:');
  console.table([
    {
      recurso: 'Barberías (total / publicadas)',
      cantidad: `${conteos.barberias} (${conteos.barberiasPublicadas} publicadas)`,
    },
    { recurso: 'Servicios', cantidad: String(conteos.servicios) },
    {
      recurso: 'Barberos (activos / inactivos)',
      cantidad: `${conteos.barberosActivos} activos, ${conteos.barberosInactivos} inactivo`,
    },
    { recurso: 'Clientes demo', cantidad: String(conteos.clientes) },
    {
      recurso: 'Citas (total)',
      cantidad: `${totalCitas} (PENDIENTE: ${conteos.citasPorEstado.PENDIENTE}, CONFIRMADA: ${conteos.citasPorEstado.CONFIRMADA}, COMPLETADA: ${conteos.citasPorEstado.COMPLETADA}, CANCELADA: ${conteos.citasPorEstado.CANCELADA}, AUSENTE: ${conteos.citasPorEstado.AUSENTE})`,
    },
    { recurso: 'Pagos aprobados', cantidad: String(conteos.pagos) },
    { recurso: 'Fotos de portafolio', cantidad: String(conteos.fotosPortafolio) },
    {
      recurso: 'Reseñas / Reportes',
      cantidad: `${conteos.resenas} reseñas, ${conteos.reportesResena} reporte`,
    },
    {
      recurso: 'Bloqueos / Lista de espera',
      cantidad: `${conteos.bloqueos} bloqueos, ${conteos.listaEspera} en espera`,
    },
    {
      recurso: 'Notificaciones / Favoritos',
      cantidad: `${conteos.notificaciones} notificaciones, ${conteos.favoritos} favoritos`,
    },
  ]);
}

const ejecutadoDirecto =
  process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (ejecutadoDirecto) {
  sembrarDemo()
    .catch((error: unknown) => {
      console.error('Error al ejecutar la semilla de demostración:', error);
      process.exitCode = 1;
    })
    .finally(() => baseDatos.$disconnect());
}
