// Fabricas de datos para pruebas y semillas (skill pruebas-api, DERCAS §7.1).
// UUID fijos para que los fallos se puedan reproducir: los ids que no se pasan salen de un contador
// que se reinicia en limpiarBase, asi cada prueba genera la misma secuencia.
import { nuevaPrueba } from '../compartido/suscripcion';
import { createHash, randomBytes } from 'node:crypto';

import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import { baseDatos } from '../compartido/base-datos';
import { configuracion } from '../compartido/configuracion';
import { VERSION_TERMINOS_VIGENTE } from '../compartido/contrato';
import { ahora } from '../compartido/reloj';
import { esperarAvisosBloqueoEnCurso } from '../modulos/notificaciones/servicio';
import type { EstadoBloqueo, EstadoCita, PlataformaPush } from '../generado/prisma/client';

export function idPrueba(numero: number): string {
  return `00000000-0000-4000-8000-${numero.toString().padStart(12, '0')}`;
}

export const IDS_PRUEBA = {
  usuario: idPrueba(1),
  propietario: idPrueba(101),
  propietarioOtra: idPrueba(102),
  barbero: idPrueba(103),
  barberoOtra: idPrueba(104),
  cliente: idPrueba(105),
  barberia: idPrueba(201),
  otraBarberia: idPrueba(202),
  perfilBarbero: idPrueba(301),
  perfilBarberoOtra: idPrueba(302),
  servicioCorte: idPrueba(401),
  servicioBarba: idPrueba(402),
  servicioOtra: idPrueba(403),
} as const;

// Solo para pruebas y desarrollo local; cumple §11.4 (letra, numero y 8 o mas caracteres).
export const CLAVE_PRUEBA = 'Barberly2026';
const COSTO_BCRYPT = 12; // DERCAS §14.3

let contador = 10_000;
function siguienteId(): string {
  contador += 1;
  return idPrueba(contador);
}

let hashCacheado: Promise<string> | undefined;
export function hashClavePrueba(): Promise<string> {
  hashCacheado ??= bcrypt.hash(CLAVE_PRUEBA, COSTO_BCRYPT);
  return hashCacheado;
}

// Borra en orden de dependencias. Solo para barberly_prueba y la base local de desarrollo.
export async function limpiarBase(): Promise<void> {
  // D-80: los avisos de bloqueo van sin esperar; terminan antes de borrar (ver notificaciones).
  await esperarAvisosBloqueoEnCurso();
  contador = 10_000;
  await baseDatos.registroAuditoria.deleteMany();
  await baseDatos.favorito.deleteMany(); // T8.18 (D-58)
  await baseDatos.reporteResena.deleteMany(); // T8.15 (D-57)
  await baseDatos.resena.deleteMany(); // T8.15 (D-57)
  await baseDatos.pago.deleteMany();
  await baseDatos.cuentaPagos.deleteMany();
  await baseDatos.consultaEstilo.deleteMany();
  await baseDatos.usoPruebatelo.deleteMany(); // T5.7 (D-36)
  await baseDatos.usoIaAsistida.deleteMany(); // T8.47 (D-77)
  await baseDatos.resumenSemanal.deleteMany(); // T6.6 (D-85)
  await baseDatos.listaEspera.deleteMany(); // T4.10 (D-52)
  await baseDatos.cita.deleteMany();
  await baseDatos.bloqueo.deleteMany();
  await baseDatos.horarioAtencion.deleteMany();
  await baseDatos.servicioBarbero.deleteMany();
  await baseDatos.servicio.deleteMany();
  await baseDatos.fotoPortafolio.deleteMany(); // T10.21 (D-74)
  await baseDatos.perfilBarbero.deleteMany();
  await baseDatos.membresia.deleteMany();
  await baseDatos.tokenRenovacion.deleteMany();
  await baseDatos.dispositivoPush.deleteMany();
  await baseDatos.notificacion.deleteMany(); // T8.9 (D-54)
  await baseDatos.preferenciaNotificacion.deleteMany(); // T8.11 (D-55)
  await baseDatos.recordatorioVolver.deleteMany(); // E4D.B (D-70)
  await baseDatos.barberia.deleteMany();
  await baseDatos.usuario.deleteMany();
}

interface DatosUsuario {
  id?: string;
  nombre?: string;
  correo: string;
  // null: usuario creado por Firebase que aun no completa su perfil (D-40).
  telefono?: string | null;
  activo?: boolean;
  // D-40: vinculado con una cuenta de Firebase. Por defecto, sin vincular.
  firebaseUid?: string | null;
  // D-40: falso para un usuario sin clave propia (claveHash nulo). Por defecto, con CLAVE_PRUEBA.
  conClave?: boolean;
  // D-53: por defecto con terminos vigentes; pasar null o una version anterior en pruebas de TERMINOS_PENDIENTES.
  versionTerminos?: string | null;
  terminosAceptadosEn?: Date | null;
}

export async function crearUsuarioDePrueba(datos: DatosUsuario) {
  const versionTerminos =
    datos.versionTerminos === undefined ? VERSION_TERMINOS_VIGENTE : datos.versionTerminos;
  const terminosAceptadosEn =
    datos.terminosAceptadosEn === undefined
      ? versionTerminos !== null
        ? ahora()
        : null
      : datos.terminosAceptadosEn;
  return baseDatos.usuario.create({
    data: {
      id: datos.id ?? siguienteId(),
      nombre: datos.nombre ?? 'Usuario de prueba',
      correo: datos.correo.toLowerCase(),
      telefono: datos.telefono === undefined ? '0991234567' : datos.telefono,
      firebaseUid: datos.firebaseUid ?? null,
      claveHash: (datos.conClave ?? true) ? await hashClavePrueba() : null,
      activo: datos.activo ?? true,
      versionTerminos,
      terminosAceptadosEn,
    },
  });
}

export const crearClienteDePrueba = crearUsuarioDePrueba;

interface DatosSesion {
  usuarioId: string;
  dispositivo?: string;
}

export interface SesionDePrueba {
  usuarioId: string;
  tokenAcceso: string;
  tokenRenovacion: string;
}

const DIA_MS = 24 * 60 * 60 * 1000;

// Abre una sesion como lo hace el servicio de autenticacion al canjear (D-03, D-04, D-17, D-40):
// JWT HS256 con sub = usuarioId y TOKEN_ACCESO_MINUTOS, y una fila de TokenRenovacion con el SHA-256
// del token opaco, que vence TOKEN_RENOVACION_DIAS despues de ahora() (respeta fijarAhora).
export async function crearSesionDePrueba(datos: DatosSesion): Promise<SesionDePrueba> {
  const tokenRenovacion = randomBytes(32).toString('base64url');
  await baseDatos.tokenRenovacion.create({
    data: {
      id: siguienteId(),
      usuarioId: datos.usuarioId,
      tokenHash: createHash('sha256').update(tokenRenovacion).digest('hex'),
      expiraEn: new Date(ahora().getTime() + configuracion.TOKEN_RENOVACION_DIAS * DIA_MS),
      dispositivo: datos.dispositivo ?? null,
    },
  });
  const tokenAcceso = jwt.sign({}, configuracion.JWT_SECRETO, {
    algorithm: 'HS256',
    subject: datos.usuarioId,
    expiresIn: configuracion.TOKEN_ACCESO_MINUTOS * 60,
  });
  return { usuarioId: datos.usuarioId, tokenAcceso, tokenRenovacion };
}

interface DatosServicio {
  id?: string;
  nombre: string;
  precio: string;
  duracionMinutos: number;
  etiquetasEstilo?: string[];
}

const SERVICIOS_BASE: DatosServicio[] = [
  {
    nombre: 'Corte clasico',
    precio: '8.00',
    duracionMinutos: 30,
    etiquetasEstilo: ['side-part', 'crew-cut', 'taper'],
  },
  {
    nombre: 'Barba',
    precio: '5.00',
    duracionMinutos: 30,
    etiquetasEstilo: ['fade', 'texturizado'],
  },
];

interface DatosBarberia {
  id?: string;
  propietarioId: string;
  nombre?: string;
  latitud?: string | null;
  longitud?: string | null;
  servicios?: DatosServicio[];
  conHorario?: boolean;
}

// Crea la barberia, la membresia ACTIVO de su propietario, sus servicios y un horario general.
export async function crearBarberiaDePrueba(datos: DatosBarberia) {
  const barberia = await baseDatos.barberia.create({
    data: {
      suscripcion: { create: nuevaPrueba() },
      id: datos.id ?? siguienteId(),
      nombre: datos.nombre ?? 'Barberia de prueba',
      direccion: 'Av. 9 de Octubre 100, Guayaquil',
      telefono: '042345678',
      latitud: datos.latitud ?? null,
      longitud: datos.longitud ?? null,
    },
  });
  await baseDatos.membresia.create({
    data: {
      id: siguienteId(),
      usuarioId: datos.propietarioId,
      barberiaId: barberia.id,
      rol: 'PROPIETARIO',
      estado: 'ACTIVO',
    },
  });
  const servicios = [];
  for (const servicio of datos.servicios ?? SERVICIOS_BASE) {
    servicios.push(
      await baseDatos.servicio.create({
        data: {
          id: servicio.id ?? siguienteId(),
          barberiaId: barberia.id,
          nombre: servicio.nombre,
          precio: servicio.precio,
          duracionMinutos: servicio.duracionMinutos,
          etiquetasEstilo: servicio.etiquetasEstilo ?? [],
        },
      }),
    );
  }
  if (datos.conHorario ?? true) {
    // Los 7 dias: la convencion de diaSemana 0 sigue abierta (Duda de disponibilidad-horarios).
    await baseDatos.horarioAtencion.createMany({
      data: [0, 1, 2, 3, 4, 5, 6].map((diaSemana) => ({
        id: siguienteId(),
        barberiaId: barberia.id,
        diaSemana,
        horaApertura: '09:00',
        horaCierre: '19:00',
        inicioPausa: '13:00',
        finPausa: '14:00',
      })),
    });
  }
  return { barberia, servicios };
}

interface DatosBarbero {
  usuarioId: string;
  barberiaId: string;
  perfilId?: string;
  nombreVisible?: string;
  servicioIds: string[];
}

// Crea la membresia BARBERO ACTIVO, su PerfilBarbero y los servicios que ofrece.
export async function crearBarberoDePrueba(datos: DatosBarbero) {
  const membresia = await baseDatos.membresia.create({
    data: {
      id: siguienteId(),
      usuarioId: datos.usuarioId,
      barberiaId: datos.barberiaId,
      rol: 'BARBERO',
      estado: 'ACTIVO',
    },
  });
  const perfil = await baseDatos.perfilBarbero.create({
    data: {
      id: datos.perfilId ?? siguienteId(),
      membresiaId: membresia.id,
      barberiaId: datos.barberiaId,
      nombreVisible: datos.nombreVisible ?? 'Barbero de prueba',
    },
  });
  await baseDatos.servicioBarbero.createMany({
    data: datos.servicioIds.map((servicioId) => ({
      perfilBarberoId: perfil.id,
      servicioId,
      barberiaId: datos.barberiaId,
    })),
  });
  return { membresia, perfil };
}

interface DatosCita {
  barberiaId: string;
  perfilBarberoId: string;
  servicioId: string;
  iniciaEn: Date;
  clienteId?: string | null;
  nombreCliente?: string;
  telefonoCliente?: string;
  estado?: EstadoCita;
  anticipoVenceEn?: Date | null;
  // D-126: una cita con anticipo (PENDIENTE hasta pagar) lleva su política; sin ella nace CONFIRMADA.
  politicaAnticipo?: object | null;
  archivoFotoReferencia?: string | null;
  recordatorio24hEnviadoEn?: Date | null;
  recordatorio1hEnviadoEn?: Date | null;
  completadaEn?: Date | null;
  resenaSolicitadaEn?: Date | null;
  creadoEn?: Date;
}

// Congela precio y duracion del servicio (RN-02, RN-03); terminaEn = iniciaEn + duracion.
export async function crearCitaDePrueba(datos: DatosCita) {
  const servicio = await baseDatos.servicio.findUniqueOrThrow({ where: { id: datos.servicioId } });
  return baseDatos.cita.create({
    data: {
      id: siguienteId(),
      barberiaId: datos.barberiaId,
      clienteId: datos.clienteId === undefined ? IDS_PRUEBA.cliente : datos.clienteId,
      nombreCliente: datos.nombreCliente,
      telefonoCliente: datos.telefonoCliente,
      perfilBarberoId: datos.perfilBarberoId,
      servicioId: datos.servicioId,
      iniciaEn: datos.iniciaEn,
      terminaEn: new Date(datos.iniciaEn.getTime() + servicio.duracionMinutos * 60_000),
      precioReserva: servicio.precio,
      duracionReserva: servicio.duracionMinutos,
      estado: datos.estado ?? 'CONFIRMADA',
      anticipoVenceEn: datos.anticipoVenceEn ?? null,
      ...(datos.politicaAnticipo ? { politicaAnticipo: datos.politicaAnticipo } : {}),
      archivoFotoReferencia: datos.archivoFotoReferencia ?? null,
      recordatorio24hEnviadoEn: datos.recordatorio24hEnviadoEn ?? null,
      recordatorio1hEnviadoEn: datos.recordatorio1hEnviadoEn ?? null,
      completadaEn: datos.completadaEn ?? null,
      resenaSolicitadaEn: datos.resenaSolicitadaEn ?? null,
      ...(datos.creadoEn ? { creadoEn: datos.creadoEn } : {}),
    },
  });
}

// D-126: política de anticipo mínima y válida para citas de prueba que nacieron PENDIENTES.
export const POLITICA_ANTICIPO_DE_PRUEBA = {
  monto: '3.00',
  venceEn: '2026-12-01T10:30:00.000Z',
  devolucionHastaEn: '2026-12-06T10:00:00.000Z',
  zonaHoraria: 'America/Guayaquil',
  condiciones: 'Condiciones de prueba',
  minutosMinCancelacion: 120,
};

// D-126: deja la auditoría que escribe el pago al confirmar una cita (CITA_CONFIRMADA); así una
// cancelación posterior cuenta como la de una cita que sí estuvo confirmada.
export async function marcarConfirmadaPorPagoDePrueba(citaId: string, barberiaId: string) {
  await baseDatos.registroAuditoria.create({
    data: {
      id: siguienteId(),
      barberiaId,
      entidadId: citaId,
      tipoEntidad: 'Cita',
      accion: 'CITA_CONFIRMADA',
      antes: { estado: 'PENDIENTE' },
      despues: { estado: 'CONFIRMADA' },
    },
  });
}

interface DatosDispositivoPush {
  usuarioId: string;
  token: string;
  plataforma?: PlataformaPush;
  activo?: boolean;
  ultimoUsoEn?: Date;
}

// Un DispositivoPush (D-30) creado directo en la base, sin pasar por PUT /usuarios/yo/token-push.
export async function crearDispositivoPushDePrueba(datos: DatosDispositivoPush) {
  return baseDatos.dispositivoPush.create({
    data: {
      id: siguienteId(),
      usuarioId: datos.usuarioId,
      token: datos.token,
      plataforma: datos.plataforma ?? 'ANDROID',
      activo: datos.activo ?? true,
      ultimoUsoEn: datos.ultimoUsoEn ?? new Date(),
    },
  });
}

interface DatosHorario {
  barberiaId: string;
  // Vacio = horario general de la barberia; con valor = horario propio del barbero (D-31).
  perfilBarberoId?: string | null;
  dias?: number[];
  horaApertura?: string;
  horaCierre?: string;
  inicioPausa?: string | null;
  finPausa?: string | null;
}

// Una fila de HorarioAtencion por dia (diaSemana 0 = domingo). Por defecto los 7 dias 09:00-19:00 sin pausa.
export async function crearHorarioDePrueba(datos: DatosHorario) {
  await baseDatos.horarioAtencion.createMany({
    data: (datos.dias ?? [0, 1, 2, 3, 4, 5, 6]).map((diaSemana) => ({
      id: siguienteId(),
      barberiaId: datos.barberiaId,
      perfilBarberoId: datos.perfilBarberoId ?? null,
      diaSemana,
      horaApertura: datos.horaApertura ?? '09:00',
      horaCierre: datos.horaCierre ?? '19:00',
      inicioPausa: datos.inicioPausa ?? null,
      finPausa: datos.finPausa ?? null,
    })),
  });
}

interface DatosBloqueo {
  barberiaId: string;
  // Vacio = cierre de toda la barberia (RN-26).
  perfilBarberoId?: string | null;
  iniciaEn: Date;
  terminaEn: Date;
  motivo?: string;
  // D-80: APROBADO por defecto.
  estado?: EstadoBloqueo;
}

export async function crearBloqueoDePrueba(datos: DatosBloqueo) {
  return baseDatos.bloqueo.create({
    data: {
      id: siguienteId(),
      barberiaId: datos.barberiaId,
      perfilBarberoId: datos.perfilBarberoId ?? null,
      iniciaEn: datos.iniciaEn,
      terminaEn: datos.terminaEn,
      motivo: datos.motivo,
      estado: datos.estado,
    },
  });
}

// Dos barberias publicadas, cada una con su propietario, un barbero y servicios; mas un cliente.
// La segunda existe para las pruebas de aislamiento (recurso ajeno → 404).
export async function escenarioBase() {
  await crearUsuarioDePrueba({
    id: IDS_PRUEBA.propietario,
    nombre: 'Propietario',
    correo: 'propietario@barberly.test',
  });
  await crearUsuarioDePrueba({
    id: IDS_PRUEBA.propietarioOtra,
    nombre: 'Propietaria otra',
    correo: 'propietaria.otra@barberly.test',
  });
  await crearUsuarioDePrueba({
    id: IDS_PRUEBA.barbero,
    nombre: 'Barbero',
    correo: 'barbero@barberly.test',
  });
  await crearUsuarioDePrueba({
    id: IDS_PRUEBA.barberoOtra,
    nombre: 'Barbero otra',
    correo: 'barbero.otra@barberly.test',
  });
  await crearClienteDePrueba({
    id: IDS_PRUEBA.cliente,
    nombre: 'Cliente',
    correo: 'cliente@barberly.test',
  });

  await crearBarberiaDePrueba({
    id: IDS_PRUEBA.barberia,
    propietarioId: IDS_PRUEBA.propietario,
    nombre: 'Barberia Centro',
    servicios: [
      { ...SERVICIOS_BASE[0]!, id: IDS_PRUEBA.servicioCorte },
      { ...SERVICIOS_BASE[1]!, id: IDS_PRUEBA.servicioBarba },
    ],
  });
  await crearBarberoDePrueba({
    usuarioId: IDS_PRUEBA.barbero,
    barberiaId: IDS_PRUEBA.barberia,
    perfilId: IDS_PRUEBA.perfilBarbero,
    nombreVisible: 'Carlos',
    servicioIds: [IDS_PRUEBA.servicioCorte, IDS_PRUEBA.servicioBarba],
  });

  await crearBarberiaDePrueba({
    id: IDS_PRUEBA.otraBarberia,
    propietarioId: IDS_PRUEBA.propietarioOtra,
    nombre: 'Barberia Norte',
    servicios: [{ ...SERVICIOS_BASE[0]!, id: IDS_PRUEBA.servicioOtra }],
  });
  await crearBarberoDePrueba({
    usuarioId: IDS_PRUEBA.barberoOtra,
    barberiaId: IDS_PRUEBA.otraBarberia,
    perfilId: IDS_PRUEBA.perfilBarberoOtra,
    nombreVisible: 'Andres',
    servicioIds: [IDS_PRUEBA.servicioOtra],
  });

  // Ambas cumplen la regla de publicacion (D-07).
  await baseDatos.barberia.updateMany({ data: { publicada: true } });
}

// T8.18 (D-58): marca una barberia como favorita de un usuario.
export async function crearFavoritoDePrueba(datos: {
  usuarioId: string;
  barberiaId: string;
  creadoEn?: Date;
}) {
  return baseDatos.favorito.create({ data: datos });
}
