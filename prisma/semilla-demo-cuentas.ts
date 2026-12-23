// Cuentas, barberías, equipo, servicios, horarios, suscripciones e imágenes de la semilla (D-132).
import { randomUUID } from 'node:crypto';

import type { DateTime } from 'luxon';

import type { AlmacenArchivos } from '../src/compartido/almacen-archivos';
import { baseDatos } from '../src/compartido/base-datos';
import { configuracion } from '../src/compartido/configuracion';
import { ESTILOS_CORTE, VERSION_TERMINOS_VIGENTE } from '../src/compartido/contrato';
import { recalcularPublicada } from '../src/compartido/publicacion';
import {
  agregarDias,
  agregarMes,
  limiteBarberos,
  nuevaPrueba,
} from '../src/compartido/suscripcion';
import type { Prisma } from '../src/generado/prisma/client';
import { conectar } from '../src/modulos/pagos/servicio';
import { hashClavePrueba } from '../src/pruebas/fabricas';
import {
  consentimientoIaDemo,
  DIA_MS,
  enLotes,
  idDemo,
  ZONA,
  type Azar,
  type BarberiaDemo,
  type BarberoDemo,
  type Persona,
  type Semana,
  type ServicioDemo,
} from './semilla-demo-base';
import {
  APELLIDOS_RELLENO,
  BARBERIAS_DEMO,
  correoDemo,
  CUENTAS_DEMO,
  DESCRIPCIONES_PORTAFOLIO,
  NOMBRES_BARBEROS_VINCULADOS,
  NOMBRES_CLIENTES_VINCULADOS,
  NOMBRES_PROPIETARIOS_VINCULADOS,
  NOMBRES_RELLENO,
  type ClaveCuenta,
  type DefinicionBarberia,
  type DefinicionHorario,
  type PlanDemo,
} from './semilla-demo-datos';
import type { ProveedorImagenesDemo } from './semilla-demo-imagenes';

export interface CuentaResumenDemo {
  correo: string;
  rol: string;
  detalle: string;
}

export interface Mundo {
  barberias: Map<string, BarberiaDemo>;
  cuentas: Record<ClaveCuenta, Persona>;
  vinculados: { propietarios: Persona[]; barberos: Persona[]; clientes: Persona[] };
  // Clientes sin acceso, solo para llenar agendas.
  relleno: Persona[];
  cuentasDemo: CuentaResumenDemo[];
  cuentasVinculadas: CuentaResumenDemo[];
  avisos: string[];
  fotosPortafolio: number;
}

export interface OpcionesMundo {
  ahora: Date;
  hoy: DateTime;
  azar: Azar;
  almacen: AlmacenArchivos;
  imagenes: ProveedorImagenesDemo;
  volumen: number;
  correosPropietarios: string[];
  correosBarberos: string[];
  correosClientes: string[];
}

const CUENTAS_CON_CONSENTIMIENTO = new Set<ClaveCuenta>([
  'clienteActivo',
  'clienteAnalisis',
  'clienteSimulaciones',
  'barberoCliente',
]);

const ROL_DE_CUENTA = (clave: ClaveCuenta) =>
  clave.startsWith('dueno') ? 'PROPIETARIO' : clave.startsWith('barbero') ? 'BARBERO' : 'CLIENTE';

function aSemana(horarios: readonly DefinicionHorario[]): Semana {
  return new Map(
    horarios.flatMap((h) =>
      h.dias.map(
        (dia) =>
          [
            dia,
            {
              apertura: h.horaApertura,
              cierre: h.horaCierre,
              inicioPausa: h.inicioPausa,
              finPausa: h.finPausa,
            },
          ] as const,
      ),
    ),
  );
}

function filasHorario(
  barberiaId: string,
  perfilBarberoId: string | null,
  semana: Semana,
): Prisma.HorarioAtencionCreateManyInput[] {
  return [...semana].map(([diaSemana, t]) => ({
    barberiaId,
    perfilBarberoId,
    diaSemana,
    horaApertura: t.apertura,
    horaCierre: t.cierre,
    inicioPausa: t.inicioPausa,
    finPausa: t.finPausa,
  }));
}

function filaSuscripcion(
  plan: PlanDemo,
  barberiaId: string,
  ahora: Date,
): Prisma.SuscripcionCreateManyInput {
  const antiguo = nuevaPrueba(agregarDias(ahora, -120));
  if (plan === 'PRUEBA_NUEVA') return { barberiaId, ...nuevaPrueba(agregarDias(ahora, -3)) };
  if (plan === 'PRUEBA_POR_VENCER') {
    // Con el aviso de 7 días ya dado, el siguiente es el natural de 3 días.
    const inicio = agregarDias(ahora, -Math.max(0, configuracion.SUSCRIPCION_DIAS_PRUEBA - 6));
    return { barberiaId, ...nuevaPrueba(inicio), ultimoAvisoPruebaDias: 7 };
  }
  const pagada = (inicio: Date) => {
    const fin = agregarMes(inicio, ZONA);
    return {
      periodoInicioEn: inicio,
      periodoVenceEn: fin,
      graciaVenceEn: agregarDias(fin, antiguo.graciaDias),
    };
  };
  if (plan === 'GRACIA') {
    return {
      barberiaId,
      ...antiguo,
      ...pagada(agregarDias(ahora, -31)),
      periodoVenceEn: agregarDias(ahora, -0.05),
      graciaVenceEn: agregarDias(ahora, antiguo.graciaDias - 0.05),
      estado: 'GRACIA',
    };
  }
  if (plan === 'SUSPENDIDA') {
    const periodo = pagada(agregarDias(ahora, -46));
    return {
      barberiaId,
      ...antiguo,
      ...periodo,
      estado: 'SUSPENDIDA',
      suspendidaEn: periodo.graciaVenceEn,
      retenerHastaEn: agregarDias(periodo.graciaVenceEn, 90),
    };
  }
  return {
    barberiaId,
    ...antiguo,
    ...pagada(agregarDias(ahora, -8)),
    plan: plan === 'BASICO_ACTIVA' ? 'BASICO' : 'PRO',
    estado: 'ACTIVA',
  };
}

interface Portafolio {
  barbero: BarberoDemo;
  barberiaId: string;
  cantidad: number;
  prioridad: number;
}

// Reparte las fotos sin repetir archivos. Primero cada barbero toma las de sus cortes; a quien le
// falten se le completa con fotos que nadie usó, aunque sean de otros cortes (la API lo permite).
async function crearPortafolios(portafolios: Portafolio[], opciones: OpcionesMundo) {
  const { imagenes, almacen, ahora, azar } = opciones;
  const usadas = new Set<string>();
  const enOrden = [...portafolios].sort((a, b) => a.prioridad - b.prioridad);
  const elegidas = new Map<Portafolio, { codigo: string; ruta: string; pixeles: number }[]>();

  const tomar = async (p: Portafolio, codigos: readonly string[]) => {
    const suyas = elegidas.get(p) ?? [];
    elegidas.set(p, suyas);
    let quedan = true;
    while (quedan && suyas.length < p.cantidad) {
      quedan = false;
      for (const codigo of codigos) {
        if (suyas.length >= p.cantidad) break;
        const foto = (await imagenes.fotosDe(codigo)).find((f) => !usadas.has(f.ruta));
        if (!foto) continue;
        usadas.add(foto.ruta);
        suyas.push({ codigo, ...foto });
        quedan = true;
      }
    }
  };

  for (const p of enOrden) {
    await tomar(p, [...new Set(p.barbero.servicios.flatMap((s) => s.etiquetas))]);
  }
  for (const p of enOrden) {
    await tomar(
      p,
      ESTILOS_CORTE.map((e) => e.codigo),
    );
  }

  const filas: Prisma.FotoPortafolioCreateManyInput[] = [];
  for (const [p, suyas] of elegidas) {
    suyas.sort((a, b) => b.pixeles - a.pixeles);
    for (const [i, foto] of suyas.entries()) {
      const contenido = await imagenes.leer(foto.ruta);
      if (!contenido) continue;
      const clave = `barberos/${p.barbero.perfilId}/portafolio-${randomUUID()}.jpg`;
      await almacen.guardar(clave, contenido, 'image/jpeg');
      const creadaEn = new Date(ahora.getTime() - (i + 1) * 1.5 * DIA_MS);
      filas.push({
        perfilBarberoId: p.barbero.perfilId,
        barberiaId: p.barberiaId,
        clave,
        estilo: foto.codigo,
        descripcion: azar.uno(DESCRIPCIONES_PORTAFOLIO),
        consentimientoPor: p.barbero.usuarioId,
        consentimientoEn: creadaEn,
        creadaEn,
      });
    }
  }
  await enLotes(filas, (data) => baseDatos.fotoPortafolio.createMany({ data }));
  return filas.length;
}

export async function crearMundo(opciones: OpcionesMundo): Promise<Mundo> {
  const { ahora, hoy, almacen, imagenes, volumen } = opciones;
  const avisos: string[] = [];
  const cuentasDemo: CuentaResumenDemo[] = [];
  const cuentasVinculadas: CuentaResumenDemo[] = [];
  const antiguedad = agregarDias(ahora, -90);

  // ----- Usuarios -----
  const claveHash = await hashClavePrueba();
  const usuarios: Prisma.UsuarioCreateManyInput[] = [];
  const porCorreo = new Map<string, Persona>();
  let telefonos = 0;

  const usuario = (
    correo: string,
    nombre: string,
    extra: { clave?: boolean; telefono?: boolean; consentimiento?: boolean; creadoEn?: Date } = {},
  ): Persona => {
    const existente = porCorreo.get(correo);
    if (existente) return existente;
    telefonos += 1;
    const persona: Persona = {
      id: idDemo(`usuario:${correo}`),
      correo,
      nombre,
      telefono:
        extra.telefono === false ? null : `+59399${String(1_000_000 + telefonos).padStart(7, '0')}`,
    };
    const creadoEn = extra.creadoEn ?? antiguedad;
    usuarios.push({
      ...persona,
      claveHash: extra.clave ? claveHash : null,
      consentimientoIaEn: extra.consentimiento ? consentimientoIaDemo(ahora) : null,
      terminosAceptadosEn: creadoEn,
      versionTerminos: VERSION_TERMINOS_VIGENTE,
      creadoEn,
    });
    porCorreo.set(correo, persona);
    return persona;
  };

  const cuentas = {} as Record<ClaveCuenta, Persona>;
  for (const clave of Object.keys(CUENTAS_DEMO) as ClaveCuenta[]) {
    const [, nombre, detalle] = CUENTAS_DEMO[clave];
    cuentas[clave] = usuario(correoDemo(clave), nombre, {
      clave: true,
      telefono: clave !== 'clienteSinTelefono',
      consentimiento: CUENTAS_CON_CONSENTIMIENTO.has(clave),
      creadoEn: clave === 'clienteNuevo' ? ahora : undefined,
    });
    cuentasDemo.push({ correo: correoDemo(clave), rol: ROL_DE_CUENTA(clave), detalle });
  }

  const vinculado = (correos: string[], nombres: readonly string[]) =>
    correos.map((correo, i) => usuario(correo, nombres[i % nombres.length]!));
  const vinculados = {
    propietarios: vinculado(opciones.correosPropietarios, NOMBRES_PROPIETARIOS_VINCULADOS),
    barberos: vinculado(opciones.correosBarberos, NOMBRES_BARBEROS_VINCULADOS),
    clientes: vinculado(opciones.correosClientes, NOMBRES_CLIENTES_VINCULADOS),
  };

  const relleno: Persona[] = [];
  const totalRelleno = Math.max(60, Math.round(300 * volumen));
  for (let i = 0; i < totalRelleno; i += 1) {
    const nombre = `${NOMBRES_RELLENO[i % NOMBRES_RELLENO.length]} ${APELLIDOS_RELLENO[(i + Math.floor(i / NOMBRES_RELLENO.length)) % APELLIDOS_RELLENO.length]}`;
    relleno.push(usuario(`cliente${i + 1}@relleno.invalid`, nombre));
  }

  // ----- Barberías -----
  const barberias = new Map<string, BarberiaDemo>();
  const filasBarberia: Prisma.BarberiaCreateManyInput[] = [];
  const suscripciones: Prisma.SuscripcionCreateManyInput[] = [];
  const membresias: Prisma.MembresiaCreateManyInput[] = [];
  const perfiles: Prisma.PerfilBarberoCreateManyInput[] = [];
  const servicios: Prisma.ServicioCreateManyInput[] = [];
  const serviciosBarbero: Prisma.ServicioBarberoCreateManyInput[] = [];
  const horarios: Prisma.HorarioAtencionCreateManyInput[] = [];
  const auditorias: Prisma.RegistroAuditoriaCreateManyInput[] = [];
  const portafolios: Portafolio[] = [];
  const asignacion = await imagenes.asignacion();

  const membresia = (
    persona: Persona,
    barberiaId: string,
    rol: 'PROPIETARIO' | 'BARBERO',
    estado: 'ACTIVO' | 'INVITADO' | 'INACTIVO',
  ): string => {
    const id = idDemo(`membresia:${persona.id}:${barberiaId}`);
    if (!membresias.some((m) => m.id === id)) {
      membresias.push({ id, usuarioId: persona.id, barberiaId, rol, estado, creadoEn: antiguedad });
    }
    return id;
  };

  const agregarBarbero = async (
    barberia: BarberiaDemo,
    persona: Persona,
    datos: {
      rol?: 'PROPIETARIO' | 'BARBERO';
      estado?: 'ACTIVO' | 'INACTIVO';
      puedeEditarHorario?: boolean;
      servicios: ServicioDemo[];
      horario: Semana;
      ocupacion: number;
      retrato: string | undefined;
      portafolio: number;
      prioridad: number;
    },
  ) => {
    const estado = datos.estado ?? 'ACTIVO';
    const membresiaId = membresia(persona, barberia.id, datos.rol ?? 'BARBERO', estado);
    const perfilId = idDemo(`perfil:${persona.id}:${barberia.id}`);
    const nombreVisible = persona.nombre.slice(0, 80);
    const archivoFoto = `barberos/${perfilId}/foto-${randomUUID()}.jpg`;
    await almacen.guardar(
      archivoFoto,
      await imagenes.obtener({
        archivo: datos.retrato,
        titulo: nombreVisible,
        subtitulo: barberia.ciudad,
      }),
      'image/jpeg',
    );
    perfiles.push({
      id: perfilId,
      membresiaId,
      barberiaId: barberia.id,
      nombreVisible,
      archivoFoto,
      puedeEditarHorario: datos.puedeEditarHorario ?? false,
      creadoEn: antiguedad,
    });
    for (const s of datos.servicios) {
      serviciosBarbero.push({
        perfilBarberoId: perfilId,
        servicioId: s.id,
        barberiaId: barberia.id,
      });
    }
    horarios.push(...filasHorario(barberia.id, perfilId, datos.horario));
    const inactivoDesde = estado === 'INACTIVO' ? hoy.minus({ days: 10 }).toJSDate() : null;
    if (inactivoDesde) {
      auditorias.push({
        barberiaId: barberia.id,
        actorId: barberia.propietarios[0] ?? null,
        accion: 'PERSONAL_EDITADO',
        tipoEntidad: 'Membresia',
        entidadId: membresiaId,
        antes: { estado: 'ACTIVO' },
        despues: { estado: 'INACTIVO' },
        creadoEn: inactivoDesde,
      });
    }
    const barbero: BarberoDemo = {
      perfilId,
      membresiaId,
      usuarioId: persona.id,
      nombre: nombreVisible,
      estado,
      servicios: datos.servicios,
      horario: datos.horario,
      ocupacion: datos.ocupacion,
      inactivoDesde,
    };
    barberia.barberos.push(barbero);
    portafolios.push({
      barbero,
      barberiaId: barberia.id,
      cantidad: datos.portafolio,
      prioridad: datos.prioridad,
    });
  };

  const crearBarberia = async (def: DefinicionBarberia, indice: number) => {
    const id = idDemo(`barberia:${def.clave}`);
    const imagen = def.alias ? asignacion.get(def.alias) : undefined;
    let archivoPortada: string | null = null;
    if (def.alias) {
      archivoPortada = `barberias/${id}/portada-${randomUUID()}.jpg`;
      await almacen.guardar(
        archivoPortada,
        await imagenes.obtener({
          archivo: imagen?.portada ?? undefined,
          titulo: def.nombre,
          subtitulo: def.ciudad,
        }),
        'image/jpeg',
      );
    }
    const propietario = cuentas[def.propietario];
    const propietarios = [
      propietario,
      ...vinculados.propietarios.filter((_, i) => i % BARBERIAS_DEMO.length === indice),
    ];
    const catalogo: ServicioDemo[] = def.servicios.map((s) => ({
      id: idDemo(`servicio:${def.clave}:${s.nombre}`),
      nombre: s.nombre,
      precio: s.precio,
      duracion: s.duracionMinutos,
      etiquetas: s.etiquetasEstilo,
    }));
    const barberia: BarberiaDemo = {
      clave: def.clave,
      id,
      nombre: def.nombre,
      ciudad: def.ciudad,
      latitud: def.latitud,
      longitud: def.longitud,
      propietarios: propietarios.map((p) => p.id),
      servicios: catalogo,
      barberos: [],
      horario: aSemana(def.horarios),
      cuentaPagosId: null,
    };
    barberias.set(def.clave, barberia);
    filasBarberia.push({
      id,
      nombre: def.nombre,
      descripcion: def.descripcion,
      direccion: def.direccion,
      telefono: def.telefono,
      latitud: def.latitud,
      longitud: def.longitud,
      zonaHoraria: ZONA,
      modoBloqueos: def.modoBloqueos,
      visibleParaClientes: def.clave !== 'pausada',
      fechaRegresoEn: def.clave === 'pausada' ? hoy.plus({ days: 10 }).toJSDate() : null,
      archivoPortada,
      creadoEn: def.plan === 'PRUEBA_NUEVA' ? agregarDias(ahora, -3) : agregarDias(ahora, -120),
    });
    suscripciones.push(filaSuscripcion(def.plan, id, ahora));
    for (const s of def.servicios) {
      servicios.push({
        id: idDemo(`servicio:${def.clave}:${s.nombre}`),
        barberiaId: id,
        nombre: s.nombre,
        descripcion: s.descripcion,
        precio: s.precio,
        duracionMinutos: s.duracionMinutos,
        etiquetasEstilo: [...s.etiquetasEstilo],
      });
    }
    horarios.push(...filasHorario(id, null, barberia.horario));
    for (const persona of propietarios) {
      membresia(persona, id, 'PROPIETARIO', 'ACTIVO');
    }
    for (const persona of propietarios.slice(1)) {
      cuentasVinculadas.push({ correo: persona.correo, rol: 'PROPIETARIO', detalle: def.nombre });
    }

    for (const [i, barbero] of def.barberos.entries()) {
      const persona = barbero.cuenta
        ? cuentas[barbero.cuenta]
        : usuario(`${def.clave}.barbero${i + 1}@relleno.invalid`, barbero.nombre!);
      // El primer perfil hace todo; a los demás les falta un servicio distinto.
      const suyos = catalogo.filter((_, n) => i === 0 || n !== (i * 3) % catalogo.length);
      await agregarBarbero(barberia, persona, {
        estado: barbero.estado,
        puedeEditarHorario: barbero.puedeEditarHorario,
        servicios: suyos,
        horario: barbero.horarios ? aSemana(barbero.horarios) : barberia.horario,
        ocupacion: barbero.ocupacion ?? 1,
        retrato: imagen?.barberos[i],
        portafolio: barbero.portafolio,
        // Primero los casos que la guía señala: el de 30 fotos y el de una sola.
        prioridad: barbero.cuenta === 'barberoLleno' || barbero.portafolio === 1 ? 0 : 2,
      });
    }
  };

  // El propietario se necesita para las auditorías y la cuenta de pagos.
  for (const [indice, def] of BARBERIAS_DEMO.entries()) await crearBarberia(def, indice);

  // Barberos vinculados: todos en la barbería de alta demanda, hasta el cupo de su plan.
  const demanda = barberias.get('demanda')!;
  for (const persona of vinculados.barberos) {
    const activos = demanda.barberos.filter((b) => b.estado === 'ACTIVO');
    if (activos.some((b) => b.usuarioId === persona.id)) continue;
    if (activos.length >= limiteBarberos('PRO')) {
      avisos.push(
        `No se pudo vincular ${persona.correo} como barbero: ${demanda.nombre} ya está en el cupo de su plan.`,
      );
      continue;
    }
    await agregarBarbero(demanda, persona, {
      rol: demanda.propietarios.includes(persona.id) ? 'PROPIETARIO' : 'BARBERO',
      puedeEditarHorario: true,
      servicios: demanda.servicios,
      horario: demanda.horario,
      ocupacion: 1.2,
      retrato: undefined,
      portafolio: 8,
      prioridad: 1,
    });
    cuentasVinculadas.push({ correo: persona.correo, rol: 'BARBERO', detalle: demanda.nombre });
  }
  for (const persona of vinculados.clientes) {
    cuentasVinculadas.push({ correo: persona.correo, rol: 'CLIENTE', detalle: 'Con historial' });
  }

  // Invitación pendiente (sin perfil todavía) en la barbería de demanda media.
  const media = barberias.get('media')!;
  const invitacion = membresia(cuentas.barberoInvitado, media.id, 'BARBERO', 'INVITADO');
  auditorias.push({
    barberiaId: media.id,
    actorId: media.propietarios[0]!,
    accion: 'PERSONAL_INVITADO',
    tipoEntidad: 'Membresia',
    entidadId: invitacion,
    despues: { rol: 'BARBERO', estado: 'INVITADO' },
    creadoEn: agregarDias(ahora, -1),
  });

  await enLotes(usuarios, (data) => baseDatos.usuario.createMany({ data }));
  await baseDatos.barberia.createMany({ data: filasBarberia });
  await baseDatos.suscripcion.createMany({ data: suscripciones });
  await baseDatos.membresia.createMany({ data: membresias });
  await baseDatos.perfilBarbero.createMany({ data: perfiles });
  await baseDatos.servicio.createMany({ data: servicios });
  await enLotes(serviciosBarbero, (data) => baseDatos.servicioBarbero.createMany({ data }));
  await enLotes(horarios, (data) => baseDatos.horarioAtencion.createMany({ data }));
  await baseDatos.registroAuditoria.createMany({ data: auditorias });

  // Publicación y anticipo con las funciones reales de la API.
  for (const def of BARBERIAS_DEMO) {
    const barberia = barberias.get(def.clave)!;
    await baseDatos.$transaction((tx) => recalcularPublicada(tx, barberia.id));
    if (!def.anticipo) continue;
    await conectar(barberia.id, barberia.propietarios[0]!, { proveedor: 'simulada' });
    const cuenta = await baseDatos.cuentaPagos.findFirstOrThrow({
      where: { barberiaId: barberia.id, activa: true },
      select: { id: true },
    });
    barberia.cuentaPagosId = cuenta.id;
    await baseDatos.barberia.update({
      where: { id: barberia.id },
      data: {
        anticipoActivo: true,
        tipoAnticipo: def.anticipo.tipo,
        montoAnticipo: def.anticipo.monto,
        porcentajeAnticipo: def.anticipo.porcentaje,
        alcanceAnticipo: def.anticipo.alcance,
        minutosPagoAnticipo: def.anticipo.minutos,
      },
    });
  }

  const fotosPortafolio = await crearPortafolios(portafolios, opciones);

  return {
    barberias,
    cuentas,
    vinculados,
    relleno,
    cuentasDemo,
    cuentasVinculadas,
    avisos,
    fotosPortafolio,
  };
}
