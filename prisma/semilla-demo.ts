// Semilla de demostración (D-132): deja la base local lista para probar todo el sistema. Borra lo que
// haya en la base y en el almacén local. Los datos dependen de la fecha de hoy en Guayaquil: la misma
// fecha da los mismos datos. Guía de uso: docs/semilla-demo.md.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

import { DateTime } from 'luxon';

import { almacenArchivos, AlmacenLocal } from '../src/compartido/almacen-archivos';
import { baseDatos } from '../src/compartido/base-datos';
import { configuracion } from '../src/compartido/configuracion';
import { validarEntornoPagos } from '../src/compartido/pasarelas/cuentas';
import { fijarAhora, restaurarAhora } from '../src/compartido/reloj';
import { crearCita, disponibilidad } from '../src/modulos/reservas/servicio';
import { CLAVE_PRUEBA, limpiarBase } from '../src/pruebas/fabricas';
import { crearActividad } from './semilla-demo-actividad';
import { Agenda } from './semilla-demo-agenda';
import { crearAzar, fechaIso, ZONA } from './semilla-demo-base';
import { crearMundo, type CuentaResumenDemo, type Mundo } from './semilla-demo-cuentas';
import { guardarAgenda } from './semilla-demo-dinero';
import { crearProveedorImagenesDemo } from './semilla-demo-imagenes';

export const GUIA_SEMILLA = 'docs/semilla-demo.md';
const TAMANO_IMAGEN = 1280;

export interface OpcionesSemillaDemo {
  tamanoImagen?: number;
  carpetaImagenes?: string;
  ahora?: Date;
  // Parte de las citas de relleno que se crea (las pruebas usan menos de 1).
  volumen?: number;
  correosPropietarios?: string[];
  correosBarberos?: string[];
  correosClientes?: string[];
  silencioso?: boolean;
}

export interface ResultadoSemillaDemo {
  cuentasDemo: CuentaResumenDemo[];
  cuentasVinculadas: CuentaResumenDemo[];
  citaEnCursoCreada: boolean;
  avisos: string[];
  // La cita que hay que cancelar (desde cliente.activo) para que cliente.espera reciba el aviso.
  listaEspera: { citaId: string; barberiaId: string; fecha: string; descripcion: string };
  anticipoPendienteCitaId: string | null;
  conteos: Record<string, number>;
}

export function verificarEntornoDemo(
  nodeEnv: string = configuracion.NODE_ENV,
  databaseUrl: string = configuracion.DATABASE_URL,
): void {
  if (nodeEnv === 'production') {
    throw new Error('La semilla de demostración no puede ejecutarse en producción.');
  }
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    // El error original trae la URL completa, con la clave.
    throw new Error('DATABASE_URL no es una URL válida: revisa que la clave esté codificada.');
  }
  // `pg` prefiere el `?host=` de la URL al de la dirección: también tiene que ser local.
  const destinos = [url.hostname, ...url.searchParams.getAll('host')];
  const ajeno = destinos.find((d) => d !== 'localhost' && d !== '127.0.0.1');
  if (ajeno !== undefined) {
    throw new Error(
      `La semilla de demostración solo se ejecuta contra una base local (localhost o 127.0.0.1), no contra "${ajeno}".`,
    );
  }
}

// Las imágenes tienen que quedar en `almacen`. Se comprueba antes de borrar nada.
export function verificarAlmacenDemo(datos = configuracion): void {
  if (datos.ALMACEN_TIPO !== 'local' && datos.NODE_ENV !== 'test') {
    throw new Error('La semilla necesita ALMACEN_TIPO=local.');
  }
}

// Un error de Prisma puede volcar filas enteras (correos, claveHash): de esos solo se dice el tipo.
export function mensajeDeError(error: unknown): string {
  if (!(error instanceof Error)) return 'Error desconocido.';
  if (!error.name.startsWith('Prisma') && error.name !== 'DriverAdapterError') {
    return error.message.slice(0, 300);
  }
  const { code, meta } = error as { code?: string; meta?: { modelName?: string } };
  return [error.name, code, meta?.modelName].filter(Boolean).join(' ');
}

// Los anticipos de la semilla usan solo la pasarela de prueba. Se comprueba antes de borrar nada y
// los mensajes nombran la variable, nunca su valor.
export function verificarPasarelaDemo(datos = configuracion): void {
  if (datos.PASARELA_PAGOS !== 'simulada') {
    throw new Error(
      'La semilla solo funciona con la pasarela de prueba: deja PASARELA_PAGOS sin definir o usa "simulada".',
    );
  }
  if (!datos.PAGOS_CLAVE_CIFRADO) {
    throw new Error('Falta PAGOS_CLAVE_CIFRADO en .env. Genera una con: openssl rand -base64 32');
  }
  if (!datos.PAGOS_SECRETO_WEBHOOK && datos.NODE_ENV !== 'test') {
    throw new Error('Falta PAGOS_SECRETO_WEBHOOK en .env. Genera uno con: openssl rand -hex 32');
  }
  validarEntornoPagos(datos);
}

function leerListaCorreos(variable: string): string[] {
  return (process.env[variable] ?? '')
    .split(',')
    .map((correo) => correo.trim().toLowerCase())
    .filter((correo) => correo.includes('@'));
}

async function limpiarAlmacenLocalSiAplica(): Promise<void> {
  const almacen = almacenArchivos();
  if (!(almacen instanceof AlmacenLocal)) return;
  for (const clave of await almacen.listar('')) await almacen.eliminar(clave);
}

// El anticipo por pagar se crea al final, como lo haría la app, para que dure lo más posible.
async function crearAnticipoPendiente(mundo: Mundo, hoy: DateTime): Promise<string | null> {
  const barberia = mundo.barberias.get('demanda')!;
  const servicio = barberia.servicios[0]!;
  for (let dias = 1; dias <= 20; dias += 1) {
    const fecha = fechaIso(hoy.plus({ days: dias }));
    const { horarios } = await disponibilidad(barberia.id, { servicioId: servicio.id, fecha });
    const horario = horarios[Math.floor(horarios.length / 2)];
    if (!horario) continue;
    const { cita } = await crearCita(mundo.cuentas.clienteAnticipo.id, {
      claveIdempotencia: randomUUID(),
      barberiaId: barberia.id,
      servicioId: servicio.id,
      iniciaEn: horario.iniciaEn,
    });
    return cita.id;
  }
  return null;
}

async function contar(agenda: Agenda): Promise<Record<string, number>> {
  const [porEstado, porPago, barberias, publicadas, activos, inactivos] = await Promise.all([
    baseDatos.cita.groupBy({ by: ['estado'], _count: true }),
    baseDatos.pago.groupBy({ by: ['tipo', 'estado'], _count: true }),
    baseDatos.barberia.count(),
    baseDatos.barberia.count({ where: { publicada: true } }),
    baseDatos.membresia.count({ where: { rol: 'BARBERO', estado: 'ACTIVO' } }),
    baseDatos.membresia.count({ where: { rol: 'BARBERO', estado: 'INACTIVO' } }),
  ]);
  const conteos: Record<string, number> = {
    barberias,
    barberiasPublicadas: publicadas,
    barberosActivos: activos,
    barberosInactivos: inactivos,
    servicios: await baseDatos.servicio.count(),
    citas: await baseDatos.cita.count(),
    citasEnLasTresSemanas: await baseDatos.cita.count({
      where: {
        iniciaEn: {
          gte: agenda.inicioVentana.toJSDate(),
          lt: agenda.finVentana.toJSDate(),
        },
      },
    }),
    bloqueos: await baseDatos.bloqueo.count(),
    fotosPortafolio: await baseDatos.fotoPortafolio.count(),
    resenas: await baseDatos.resena.count(),
    reportesResena: await baseDatos.reporteResena.count(),
    favoritos: await baseDatos.favorito.count(),
    listaEspera: await baseDatos.listaEspera.count(),
    notificaciones: await baseDatos.notificacion.count(),
  };
  for (const fila of porEstado) conteos[`citas ${fila.estado}`] = fila._count;
  for (const fila of porPago) conteos[`pagos ${fila.tipo} ${fila.estado}`] = fila._count;
  return conteos;
}

export async function sembrarDemo(
  opciones: OpcionesSemillaDemo = {},
): Promise<ResultadoSemillaDemo> {
  verificarEntornoDemo();
  verificarPasarelaDemo();
  verificarAlmacenDemo();

  const ahora = opciones.ahora ?? new Date();
  const hoy = DateTime.fromJSDate(ahora, { zone: ZONA }).startOf('day');
  const volumen = opciones.volumen ?? 1;
  const imagenes = crearProveedorImagenesDemo({
    carpetaBase: opciones.carpetaImagenes,
    tamanoImagen: opciones.tamanoImagen ?? TAMANO_IMAGEN,
  });

  // Las funciones de la API que se reutilizan miran este mismo instante.
  fijarAhora(ahora);
  try {
    await limpiarBase();
    await limpiarAlmacenLocalSiAplica();

    const mundo = await crearMundo({
      ahora,
      hoy,
      azar: crearAzar(`mundo:${fechaIso(hoy)}`),
      almacen: almacenArchivos(),
      imagenes,
      volumen,
      correosPropietarios:
        opciones.correosPropietarios ?? leerListaCorreos('SEMILLA_CORREOS_PROPIETARIOS'),
      correosBarberos: opciones.correosBarberos ?? leerListaCorreos('SEMILLA_CORREOS_BARBEROS'),
      correosClientes: opciones.correosClientes ?? leerListaCorreos('SEMILLA_CORREOS_CLIENTES'),
    });
    const azar = crearAzar(`agenda:${fechaIso(hoy)}`);
    const agenda = new Agenda(mundo, ahora, hoy, azar, volumen);
    await agenda.construir();
    await guardarAgenda(agenda, ahora);
    await crearActividad({ mundo, agenda, ahora, hoy, azar });
    const anticipoPendienteCitaId = await crearAnticipoPendiente(mundo, hoy);

    const { barberia, barbero, cita, fecha } = agenda.listaEspera;
    const resultado: ResultadoSemillaDemo = {
      cuentasDemo: mundo.cuentasDemo,
      cuentasVinculadas: mundo.cuentasVinculadas,
      citaEnCursoCreada: agenda.citas.some(
        (c) => c.estado === 'CONFIRMADA' && c.iniciaEn <= ahora && c.terminaEn > ahora,
      ),
      avisos: [...mundo.avisos, ...imagenes.avisos],
      listaEspera: {
        citaId: cita.id,
        barberiaId: barberia.id,
        fecha,
        descripcion: `${barberia.nombre}, ${fecha} a las ${DateTime.fromJSDate(cita.iniciaEn, { zone: ZONA }).toFormat('HH:mm')} con ${barbero.nombre}`,
      },
      anticipoPendienteCitaId,
      conteos: await contar(agenda),
    };
    if (!anticipoPendienteCitaId) {
      resultado.avisos.push('No quedó hueco para crear el anticipo pendiente.');
    }
    if (!opciones.silencioso) imprimirResumen(resultado);
    return resultado;
  } finally {
    restaurarAhora();
  }
}

function imprimirResumen(resultado: ResultadoSemillaDemo): void {
  console.log('\n=== Semilla de demostración Barberly lista ===\n');
  console.log(`Cuentas con acceso @barberly.test (contraseña común: ${CLAVE_PRUEBA}):`);
  console.table(resultado.cuentasDemo);
  if (resultado.cuentasVinculadas.length > 0) {
    console.log('\nTus correos vinculados:');
    console.table(resultado.cuentasVinculadas);
  } else {
    console.log('\nNo definiste SEMILLA_CORREOS_PROPIETARIOS, _BARBEROS ni _CLIENTES.');
  }
  console.log('\nConteos:');
  console.table(resultado.conteos);
  console.log(
    `\nLista de espera: cancela desde cliente.activo la cita de ${resultado.listaEspera.descripcion}.`,
  );
  if (resultado.avisos.length > 0) {
    console.log('\nAvisos:');
    for (const aviso of resultado.avisos) console.log(`  - ${aviso}`);
  }
  console.log(
    `\nSiguiente paso: npm run semilla:firebase y lee la guía en ${GUIA_SEMILLA} antes de encender la API.`,
  );
}

const ejecutadoDirecto =
  process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (ejecutadoDirecto) {
  sembrarDemo()
    .catch((error: unknown) => {
      console.error(`Error al ejecutar la semilla de demostración: ${mensajeDeError(error)}`);
      process.exitCode = 1;
    })
    .finally(() => baseDatos.$disconnect());
}
