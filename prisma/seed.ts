// Semillas de desarrollo (DERCAS §7.1, skill prisma-postgresql): npm run seed
// Borra la base local y la vuelve a sembrar con las mismas fabricas que las pruebas.
// Todos los usuarios entran con la clave CLAVE_PRUEBA de src/pruebas/fabricas.ts (solo desarrollo).
import { pathToFileURL } from 'node:url';

import { baseDatos } from '../src/compartido/base-datos';
import { configuracion } from '../src/compartido/configuracion';
import { VERSION_TERMINOS_VIGENTE } from '../src/compartido/contrato';
import { registro } from '../src/compartido/registro';
import {
  crearBarberiaDePrueba,
  crearBarberoDePrueba,
  crearCitaDePrueba,
  crearClienteDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../src/pruebas/fabricas';

const BASE_PERMITIDA = '/barberly';
const DESFASE_GUAYAQUIL_HORAS = 5; // America/Guayaquil es UTC-05:00 todo el año (§8.10)

const IDS = {
  barberoDos: idPrueba(106),
  clienteDos: idPrueba(107),
  clienteTres: idPrueba(108),
  perfilBarberoDos: idPrueba(303),
  barberiaBorrador: idPrueba(203),
  propietarioBorrador: idPrueba(109),
  barberiaUrdesa: idPrueba(204),
  propietarioUrdesa: idPrueba(114),
  barberoUrdesa: idPrueba(115),
  perfilBarberoUrdesa: idPrueba(305),
  servicioCentroFade: idPrueba(410),
  servicioCentroModerno: idPrueba(411),
  servicioNorteFade: idPrueba(412),
  servicioNorteClasico: idPrueba(413),
  servicioUrdesaFade: idPrueba(414),
  servicioUrdesaTijera: idPrueba(415),
  servicioUrdesaAfro: idPrueba(416),
} as const;

// Hora local de Guayaquil, dias desde hoy, convertida a UTC.
function horaLocal(diasDesdeHoy: number, hora: number, minuto = 0): Date {
  const ahoraLocal = new Date(Date.now() - DESFASE_GUAYAQUIL_HORAS * 3_600_000);
  return new Date(
    Date.UTC(
      ahoraLocal.getUTCFullYear(),
      ahoraLocal.getUTCMonth(),
      ahoraLocal.getUTCDate() + diasDesdeHoy,
      hora + DESFASE_GUAYAQUIL_HORAS,
      minuto,
    ),
  );
}

function verificarEntorno(): void {
  if (configuracion.NODE_ENV === 'production') {
    throw new Error('Las semillas no se ejecutan en produccion');
  }
  if (new URL(configuracion.DATABASE_URL).pathname !== BASE_PERMITIDA) {
    throw new Error('Las semillas solo se ejecutan sobre la base local barberly');
  }
}

// Opcional (D-40): usuarios sin firebaseUid ni claveHash en la Barberia Centro, uno por rol, porque la
// membresia es unica por usuario y barberia. Al registrarse en Firebase con ese correo verificado, el
// canje los vincula por correo. Idempotente.
function leerCorreoSemilla(variable: string): string | undefined {
  return process.env[variable]?.trim().toLowerCase() || undefined;
}

async function sembrarPropietarioFirebase(correo: string): Promise<void> {
  const momento = new Date();
  const usuario = await baseDatos.usuario.upsert({
    where: { correo },
    update: { activo: true },
    create: {
      id: idPrueba(110),
      nombre: 'Propietario Firebase',
      correo,
      telefono: '0991234500',
      terminosAceptadosEn: momento,
      versionTerminos: VERSION_TERMINOS_VIGENTE,
    },
  });
  await baseDatos.membresia.upsert({
    where: {
      usuarioId_barberiaId: { usuarioId: usuario.id, barberiaId: IDS_PRUEBA.barberia },
    },
    update: { rol: 'PROPIETARIO', estado: 'ACTIVO' },
    create: {
      id: idPrueba(111),
      usuarioId: usuario.id,
      barberiaId: IDS_PRUEBA.barberia,
      rol: 'PROPIETARIO',
      estado: 'ACTIVO',
    },
  });
}

async function sembrarBarberoFirebase(correo: string): Promise<void> {
  const momento = new Date();
  const usuario = await baseDatos.usuario.upsert({
    where: { correo },
    update: { activo: true },
    create: {
      id: idPrueba(112),
      nombre: 'Barbero Firebase',
      correo,
      telefono: '0991234501',
      terminosAceptadosEn: momento,
      versionTerminos: VERSION_TERMINOS_VIGENTE,
    },
  });
  const membresia = await baseDatos.membresia.upsert({
    where: {
      usuarioId_barberiaId: { usuarioId: usuario.id, barberiaId: IDS_PRUEBA.barberia },
    },
    update: { rol: 'BARBERO', estado: 'ACTIVO' },
    create: {
      id: idPrueba(113),
      usuarioId: usuario.id,
      barberiaId: IDS_PRUEBA.barberia,
      rol: 'BARBERO',
      estado: 'ACTIVO',
    },
  });
  const perfil = await baseDatos.perfilBarbero.upsert({
    where: { membresiaId: membresia.id },
    update: {},
    create: {
      id: idPrueba(304),
      membresiaId: membresia.id,
      barberiaId: IDS_PRUEBA.barberia,
      nombreVisible: 'Barbero',
    },
  });
  await baseDatos.servicioBarbero.upsert({
    where: {
      perfilBarberoId_servicioId: {
        perfilBarberoId: perfil.id,
        servicioId: IDS_PRUEBA.servicioCorte,
      },
    },
    update: {},
    create: {
      perfilBarberoId: perfil.id,
      servicioId: IDS_PRUEBA.servicioCorte,
      barberiaId: IDS_PRUEBA.barberia,
    },
  });
  for (const diaSemana of [1, 2, 3, 4, 5, 6]) {
    await baseDatos.horarioAtencion.upsert({
      where: { id: idPrueba(1020 + diaSemana) },
      update: {},
      create: {
        id: idPrueba(1020 + diaSemana),
        barberiaId: IDS_PRUEBA.barberia,
        perfilBarberoId: perfil.id,
        diaSemana,
        horaApertura: '09:00',
        horaCierre: '18:00',
      },
    });
  }
}

async function sembrarUsuariosFirebase(): Promise<void> {
  const propietario = leerCorreoSemilla('SEMILLA_CORREO_PROPIETARIO');
  const barbero = leerCorreoSemilla('SEMILLA_CORREO_BARBERO');
  if (propietario) await sembrarPropietarioFirebase(propietario);
  if (barbero && barbero === propietario) {
    registro.warn(
      'SEMILLA_CORREO_PROPIETARIO y SEMILLA_CORREO_BARBERO son iguales: solo se siembra el propietario',
    );
  } else if (barbero) {
    await sembrarBarberoFirebase(barbero);
  }
}

export async function sembrarDatos(): Promise<void> {
  await limpiarBase();
  await escenarioBase();

  // Tercer barbero (§7.1): segundo de la Barberia Centro, solo hace cortes.
  await crearUsuarioDePrueba({
    id: IDS.barberoDos,
    nombre: 'Barbero dos',
    correo: 'barbero.dos@barberly.test',
  });
  await crearBarberoDePrueba({
    usuarioId: IDS.barberoDos,
    barberiaId: IDS_PRUEBA.barberia,
    perfilId: IDS.perfilBarberoDos,
    nombreVisible: 'Luis',
    servicioIds: [IDS_PRUEBA.servicioCorte],
  });
  await crearClienteDePrueba({
    id: IDS.clienteDos,
    nombre: 'Cliente dos',
    correo: 'cliente.dos@barberly.test',
  });
  await crearClienteDePrueba({
    id: IDS.clienteTres,
    nombre: 'Cliente tres',
    correo: 'cliente.tres@barberly.test',
  });

  // Servicios adicionales con etiquetas de ESTILOS_CORTE (D-49) para la demo de "Donde hacertelo".
  await baseDatos.servicio.createMany({
    data: [
      {
        id: IDS.servicioCentroFade,
        barberiaId: IDS_PRUEBA.barberia,
        nombre: 'Degradado fade',
        descripcion: 'Degradado limpio con terminación a navaja',
        precio: '10.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['fade', 'fade-bajo', 'fade-alto', 'taper'],
      },
      {
        id: IDS.servicioCentroModerno,
        barberiaId: IDS_PRUEBA.barberia,
        nombre: 'Corte moderno texturizado',
        descripcion: 'Tijera y textura con acabado natural',
        precio: '12.00',
        duracionMinutos: 45,
        etiquetasEstilo: ['undercut', 'quiff', 'pompadour', 'texturizado', 'french-crop'],
      },
      {
        id: IDS.servicioNorteFade,
        barberiaId: IDS_PRUEBA.otraBarberia,
        nombre: 'Fade urbano',
        descripcion: 'Degradado preciso con perfilado',
        precio: '9.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['fade', 'fade-bajo', 'fade-alto', 'buzz-cut', 'french-crop'],
      },
      {
        id: IDS.servicioNorteClasico,
        barberiaId: IDS_PRUEBA.otraBarberia,
        nombre: 'Estilo clásico y moderno',
        descripcion: 'Peinado clásico o con volumen',
        precio: '11.00',
        duracionMinutos: 45,
        etiquetasEstilo: ['side-part', 'slick-back', 'pompadour', 'quiff', 'cesar'],
      },
    ],
  });
  await baseDatos.servicioBarbero.createMany({
    data: [
      {
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        servicioId: IDS.servicioCentroFade,
        barberiaId: IDS_PRUEBA.barberia,
      },
      {
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        servicioId: IDS.servicioCentroModerno,
        barberiaId: IDS_PRUEBA.barberia,
      },
      {
        perfilBarberoId: IDS.perfilBarberoDos,
        servicioId: IDS.servicioCentroFade,
        barberiaId: IDS_PRUEBA.barberia,
      },
      {
        perfilBarberoId: IDS_PRUEBA.perfilBarberoOtra,
        servicioId: IDS.servicioNorteFade,
        barberiaId: IDS_PRUEBA.otraBarberia,
      },
      {
        perfilBarberoId: IDS_PRUEBA.perfilBarberoOtra,
        servicioId: IDS.servicioNorteClasico,
        barberiaId: IDS_PRUEBA.otraBarberia,
      },
    ],
  });

  // Horario propio (D-31): sin el, el barbero no trabaja ese dia. Lunes a sabado, 09:00-18:00.
  for (const [indice, entrada] of [
    { barberiaId: IDS_PRUEBA.barberia, perfilBarberoId: IDS_PRUEBA.perfilBarbero },
    { barberiaId: IDS_PRUEBA.barberia, perfilBarberoId: IDS.perfilBarberoDos },
    { barberiaId: IDS_PRUEBA.otraBarberia, perfilBarberoId: IDS_PRUEBA.perfilBarberoOtra },
  ].entries()) {
    const desfase = indice * 10;
    await baseDatos.horarioAtencion.createMany({
      data: [1, 2, 3, 4, 5, 6].map((diaSemana) => ({
        id: idPrueba(1000 + diaSemana + desfase),
        barberiaId: entrada.barberiaId,
        perfilBarberoId: entrada.perfilBarberoId,
        diaSemana,
        horaApertura: '09:00',
        horaCierre: '18:00',
      })),
    });
  }

  // Tercera barberia publicada (Urdesa) con los 18 estilos cubiertos entre las tres barberias.
  await crearUsuarioDePrueba({
    id: IDS.propietarioUrdesa,
    nombre: 'Propietario Urdesa',
    correo: 'propietario.urdesa@barberly.test',
  });
  await crearUsuarioDePrueba({
    id: IDS.barberoUrdesa,
    nombre: 'Barbero Urdesa',
    correo: 'barbero.urdesa@barberly.test',
  });
  await crearBarberiaDePrueba({
    id: IDS.barberiaUrdesa,
    propietarioId: IDS.propietarioUrdesa,
    nombre: 'Barberia Urdesa',
    servicios: [
      {
        id: IDS.servicioUrdesaFade,
        nombre: 'Fade premium',
        precio: '14.00',
        duracionMinutos: 45,
        etiquetasEstilo: ['fade', 'fade-bajo', 'fade-alto', 'taper', 'undercut'],
      },
      {
        id: IDS.servicioUrdesaTijera,
        nombre: 'Corte tijera y volumen',
        precio: '13.00',
        duracionMinutos: 45,
        etiquetasEstilo: ['pompadour', 'quiff', 'slick-back', 'texturizado', 'mullet'],
      },
      {
        id: IDS.servicioUrdesaAfro,
        nombre: 'Afro y rapados',
        precio: '9.50',
        duracionMinutos: 30,
        etiquetasEstilo: ['afro-natural', 'buzz-cut', 'crew-cut', 'flat-top', 'mohicano', 'cesar'],
      },
    ],
  });
  await baseDatos.barberia.update({
    where: { id: IDS.barberiaUrdesa },
    data: {
      direccion: 'Av. Victor Emilio Estrada 420, Urdesa',
      publicada: true,
      latitud: '-2.172500',
      longitud: '-79.906300',
    },
  });
  await crearBarberoDePrueba({
    usuarioId: IDS.barberoUrdesa,
    barberiaId: IDS.barberiaUrdesa,
    perfilId: IDS.perfilBarberoUrdesa,
    nombreVisible: 'Mateo',
    servicioIds: [IDS.servicioUrdesaFade, IDS.servicioUrdesaTijera, IDS.servicioUrdesaAfro],
  });
  await baseDatos.horarioAtencion.createMany({
    data: [1, 2, 3, 4, 5, 6].map((diaSemana) => ({
      id: idPrueba(1040 + diaSemana),
      barberiaId: IDS.barberiaUrdesa,
      perfilBarberoId: IDS.perfilBarberoUrdesa,
      diaSemana,
      horaApertura: '09:00',
      horaCierre: '18:00',
    })),
  });

  // Barberia no publicada (D-07): no aparece en el listado.
  await crearUsuarioDePrueba({
    id: IDS.propietarioBorrador,
    nombre: 'Propietario borrador',
    correo: 'propietario.borrador@barberly.test',
  });
  await crearBarberiaDePrueba({
    id: IDS.barberiaBorrador,
    propietarioId: IDS.propietarioBorrador,
    nombre: 'Barberia Borrador',
  });

  const centro = { barberiaId: IDS_PRUEBA.barberia, servicioId: IDS_PRUEBA.servicioCorte };

  // Proximas: aparecen en la agenda y en Mis citas.
  await crearCitaDePrueba({
    ...centro,
    perfilBarberoId: IDS_PRUEBA.perfilBarbero,
    iniciaEn: horaLocal(1, 10),
  });
  await crearCitaDePrueba({
    ...centro,
    perfilBarberoId: IDS.perfilBarberoDos,
    clienteId: IDS.clienteDos,
    iniciaEn: horaLocal(1, 11),
  });
  await crearCitaDePrueba({
    barberiaId: IDS_PRUEBA.barberia,
    servicioId: IDS_PRUEBA.servicioBarba,
    perfilBarberoId: IDS_PRUEBA.perfilBarbero,
    clienteId: null,
    nombreCliente: 'Cliente sin cuenta',
    telefonoCliente: '0987654321',
    iniciaEn: horaLocal(2, 16),
  });
  await crearCitaDePrueba({
    barberiaId: IDS_PRUEBA.otraBarberia,
    servicioId: IDS_PRUEBA.servicioOtra,
    perfilBarberoId: IDS_PRUEBA.perfilBarberoOtra,
    clienteId: IDS.clienteTres,
    iniciaEn: horaLocal(1, 15),
  });

  // Historial: completada con su pago (sin resena, lista para "Califica tu visita"), cancelada y ausente.
  const completada = await crearCitaDePrueba({
    ...centro,
    perfilBarberoId: IDS_PRUEBA.perfilBarbero,
    iniciaEn: horaLocal(-1, 10),
    completadaEn: horaLocal(-1, 11),
    estado: 'COMPLETADA',
  });
  await baseDatos.pago.create({
    data: {
      id: idPrueba(901),
      citaId: completada.id,
      barberiaId: IDS_PRUEBA.barberia,
      tipo: 'FINAL',
      metodo: 'EFECTIVO',
      monto: completada.precioReserva,
      estado: 'APROBADO',
    },
  });

  // Citas completadas con resenas de ejemplo para mostrar estrellas en la demostracion (T8.15).
  const completadaResena1 = await crearCitaDePrueba({
    ...centro,
    perfilBarberoId: IDS_PRUEBA.perfilBarbero,
    clienteId: IDS.clienteDos,
    iniciaEn: horaLocal(-3, 10),
    completadaEn: horaLocal(-3, 11),
    estado: 'COMPLETADA',
  });
  const completadaResena2 = await crearCitaDePrueba({
    ...centro,
    perfilBarberoId: IDS.perfilBarberoDos,
    clienteId: IDS.clienteTres,
    iniciaEn: horaLocal(-5, 14),
    completadaEn: horaLocal(-5, 15),
    estado: 'COMPLETADA',
  });
  const completadaResenaOtra = await crearCitaDePrueba({
    barberiaId: IDS_PRUEBA.otraBarberia,
    servicioId: IDS_PRUEBA.servicioOtra,
    perfilBarberoId: IDS_PRUEBA.perfilBarberoOtra,
    clienteId: IDS.clienteDos,
    iniciaEn: horaLocal(-4, 16),
    completadaEn: horaLocal(-4, 17),
    estado: 'COMPLETADA',
  });
  await baseDatos.resena.createMany({
    data: [
      {
        id: idPrueba(951),
        citaId: completadaResena1.id,
        barberiaId: IDS_PRUEBA.barberia,
        clienteId: IDS.clienteDos,
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        calificacion: 5,
        comentario: 'Excelente degradado y atención puntual.',
        creadoEn: horaLocal(-3, 13),
      },
      {
        id: idPrueba(952),
        citaId: completadaResena2.id,
        barberiaId: IDS_PRUEBA.barberia,
        clienteId: IDS.clienteTres,
        perfilBarberoId: IDS.perfilBarberoDos,
        calificacion: 4,
        comentario: 'Muy buen corte, ambiente cómodo y limpio.',
        creadoEn: horaLocal(-5, 18),
      },
      {
        id: idPrueba(953),
        citaId: completadaResenaOtra.id,
        barberiaId: IDS_PRUEBA.otraBarberia,
        clienteId: IDS.clienteDos,
        perfilBarberoId: IDS_PRUEBA.perfilBarberoOtra,
        calificacion: 5,
        comentario: 'Recomendada, superaron lo que pedí.',
        creadoEn: horaLocal(-4, 19),
      },
    ],
  });
  await baseDatos.barberia.update({
    where: { id: IDS_PRUEBA.barberia },
    data: {
      calificacionPromedio: '4.50',
      totalResenas: 2,
      latitud: '-2.190300',
      longitud: '-79.883700',
    },
  });
  await baseDatos.barberia.update({
    where: { id: IDS_PRUEBA.otraBarberia },
    data: {
      calificacionPromedio: '5.00',
      totalResenas: 1,
      latitud: '-2.145000',
      longitud: '-79.900000',
    },
  });
  const cancelada = await crearCitaDePrueba({
    ...centro,
    perfilBarberoId: IDS.perfilBarberoDos,
    clienteId: IDS.clienteDos,
    iniciaEn: horaLocal(-1, 12),
    estado: 'CANCELADA',
  });
  await baseDatos.cita.update({
    where: { id: cancelada.id },
    data: {
      canceladaPorId: IDS.clienteDos,
      canceladaEn: horaLocal(-2, 9),
      motivoCancelacion: 'No puedo asistir',
    },
  });
  await crearCitaDePrueba({
    ...centro,
    perfilBarberoId: IDS_PRUEBA.perfilBarbero,
    iniciaEn: horaLocal(-2, 17),
    estado: 'AUSENTE',
  });

  await sembrarUsuariosFirebase();
}

async function sembrar(): Promise<void> {
  verificarEntorno();
  await sembrarDatos();

  const [usuarios, barberias, citas] = await Promise.all([
    baseDatos.usuario.count(),
    baseDatos.barberia.count(),
    baseDatos.cita.count(),
  ]);
  registro.info({ usuarios, barberias, citas }, 'Semillas cargadas');
}

const ejecutadoDirecto =
  process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (ejecutadoDirecto) {
  sembrar()
    .catch((error: unknown) => {
      registro.error({ err: error }, 'No se pudieron cargar las semillas');
      process.exitCode = 1;
    })
    .finally(() => baseDatos.$disconnect());
}
