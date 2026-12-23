// Utilidades comunes de la semilla de demostración (D-132): ids y azar deterministas por fecha,
// horas locales de Guayaquil, inserción por lotes y los tipos que comparten los temas.
import { createHash } from 'node:crypto';

import { DateTime } from 'luxon';

import { configuracion } from '../src/compartido/configuracion';
import type { CodigoEstiloCorte } from '../src/compartido/contrato';
import type {
  EstadoCita,
  EstadoDevolucion,
  EstadoMembresia,
  EstadoPago,
  MetodoPago,
} from '../src/generado/prisma/client';

export const ZONA = 'America/Guayaquil';
export const MINUTO_MS = 60_000;
export const HORA_MS = 3_600_000;
export const DIA_MS = 86_400_000;

// UUID determinista: la misma clave da siempre el mismo id.
export function idDemo(clave: string): string {
  const h = createHash('sha256').update(`barberly-demo:${clave}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export interface Azar {
  (): number;
  entero(minimo: number, maximo: number): number;
  uno<T>(lista: readonly T[]): T;
}

// mulberry32 sembrado con una clave de texto: mismos datos para la misma fecha.
export function crearAzar(clave: string): Azar {
  let estado = createHash('sha256').update(clave).digest().readUInt32LE(0);
  const azar = (() => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as Azar;
  azar.entero = (minimo, maximo) => minimo + Math.floor(azar() * (maximo - minimo + 1));
  azar.uno = <T>(lista: readonly T[]) => lista[Math.floor(azar() * lista.length)]!;
  return azar;
}

export function aMinutos(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

// Instante de "tantos minutos del día" en un día local ya fijado en Guayaquil.
export function instante(dia: DateTime, minutos: number): Date {
  return dia.set({ hour: Math.floor(minutos / 60), minute: minutos % 60 }).toJSDate();
}

export function diaDe(fecha: Date): DateTime {
  return DateTime.fromJSDate(fecha, { zone: ZONA }).startOf('day');
}

export function fechaIso(dia: DateTime): string {
  return dia.toISODate()!;
}

export async function enLotes<T>(
  filas: readonly T[],
  insertar: (lote: T[]) => Promise<unknown>,
  tamano = 500,
): Promise<void> {
  for (let i = 0; i < filas.length; i += tamano) await insertar(filas.slice(i, i + tamano));
}

// ---------------------------------------------------------------------------------------------
// Tipos compartidos

export interface Tramo {
  apertura: string;
  cierre: string;
  inicioPausa: string | null;
  finPausa: string | null;
}

// diaSemana (0 = domingo) -> jornada.
export type Semana = ReadonlyMap<number, Tramo>;

export interface Persona {
  id: string;
  correo: string;
  nombre: string;
  telefono: string | null;
}

export interface ServicioDemo {
  id: string;
  nombre: string;
  precio: string;
  duracion: number;
  etiquetas: readonly CodigoEstiloCorte[];
}

export interface BarberoDemo {
  perfilId: string;
  membresiaId: string;
  usuarioId: string;
  nombre: string;
  estado: EstadoMembresia;
  servicios: ServicioDemo[];
  horario: Semana;
  // Parte de la jornada que llenan las citas de relleno (0 = sin citas).
  ocupacion: number;
  // Fecha desde la que dejó de atender (membresía INACTIVO).
  inactivoDesde: Date | null;
}

export type ClaveBarberia =
  | 'demanda'
  | 'media'
  | 'pausada'
  | 'cerrada'
  | 'sincortes'
  | 'basico'
  | 'suspendida'
  | 'nueva'
  | 'alta';

export interface BarberiaDemo {
  clave: ClaveBarberia;
  id: string;
  nombre: string;
  ciudad: string;
  latitud: string;
  longitud: string;
  propietarios: string[];
  servicios: ServicioDemo[];
  // Los que tienen perfil (la invitación pendiente no lo tiene todavía).
  barberos: BarberoDemo[];
  horario: Semana;
  cuentaPagosId: string | null;
}

export interface AnticipoDemo {
  monto: string;
  // Minutos para pagar, según la regla de la barbería.
  estado: EstadoPago;
  cobradoEn: Date | null;
  venceEn: Date;
  aceptadoEn: Date | null;
  politica: {
    monto: string;
    venceEn: string;
    zonaHoraria: string;
    condiciones: string;
    minutosMinCancelacion: number;
    devolucionHastaEn: string;
  };
  devolucion?: DevolucionDemo;
}

// Caso de devolución ya avanzado, con el historial que dejaría la API.
export interface DevolucionDemo {
  estado: EstadoDevolucion;
  solicitadaEn: Date;
  venceEn: Date;
  marcadaEn: Date | null;
  recordadaEn: Date | null;
  vencidaAvisadaEn: Date | null;
  eventos: { estado: string; fecha: Date; actorId?: string; comprobante?: string }[];
}

export interface CitaDemo {
  id: string;
  barberia: BarberiaDemo;
  barbero: BarberoDemo;
  servicio: ServicioDemo;
  clienteId: string | null;
  nombreCliente: string | null;
  telefonoCliente: string | null;
  iniciaEn: Date;
  terminaEn: Date;
  estado: EstadoCita;
  creadoEn: Date;
  completadaEn: Date | null;
  canceladaEn: Date | null;
  canceladaPorId: string | null;
  motivo: string | null;
  notas: string | null;
  anticipo: AnticipoDemo | null;
  final: { metodo: MetodoPago; monto: string; motivoAjuste: string | null } | null;
}

// Consentimiento de IA de las cuentas demo: vigente y anterior a todas sus consultas.
export function consentimientoIaDemo(ahora: Date): Date {
  const reciente = Math.max(
    configuracion.IA_CONSENTIMIENTO_VIGENTE_DESDE.getTime(),
    ahora.getTime() - 30 * DIA_MS,
  );
  return new Date(Math.min(ahora.getTime() - HORA_MS, reciente));
}
