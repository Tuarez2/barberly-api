// Agenda de la semilla (D-132): bloqueos y citas de las semanas anterior, actual y siguiente, con un
// historial ligero de 60 días. Respeta horarios, pausas, bloqueos, duraciones y el límite de citas
// activas por cliente, y solo crea estados que la API podría producir. No escribe en la base.
import type { DateTime } from 'luxon';

import { baseDatos } from '../src/compartido/base-datos';
import {
  intersectarIntervalos,
  restarIntervalo,
  tramosLaborables,
  type Intervalo,
} from '../src/compartido/ocupacion';
import { Prisma, type EstadoCita, type MetodoPago } from '../src/generado/prisma/client';
import { venceDevolucion } from '../src/modulos/pagos/devoluciones';
import { prepararAnticipo } from '../src/modulos/pagos/servicio';
import { montoSugerido } from '../src/modulos/reservas/servicio';
import {
  diaDe,
  fechaIso,
  idDemo,
  instante,
  DIA_MS,
  HORA_MS,
  MINUTO_MS,
  type AnticipoDemo,
  type Azar,
  type BarberiaDemo,
  type BarberoDemo,
  type CitaDemo,
  type Persona,
  type ServicioDemo,
} from './semilla-demo-base';
import { BARBERIAS_DEMO, NOTAS_CITAS, type ClaveCuenta } from './semilla-demo-datos';
import type { Mundo } from './semilla-demo-cuentas';

export interface BloqueoDemo {
  id: string;
  barberiaId: string;
  perfilBarberoId: string | null;
  iniciaEn: Date;
  terminaEn: Date;
  motivo: string;
  estado: 'APROBADO' | 'PENDIENTE';
}

export type Cancelacion = 'CLIENTE' | 'BARBERIA' | 'BARBERIA_TARDE';

interface NuevaCita {
  barberia: BarberiaDemo;
  barbero: BarberoDemo;
  servicio: ServicioDemo;
  inicio: number;
  cliente: Persona | null;
  estado: EstadoCita;
  cancelacion?: Cancelacion;
  conAnticipo?: boolean;
}

export interface ListaEsperaDemo {
  barberia: BarberiaDemo;
  barbero: BarberoDemo;
  servicio: ServicioDemo;
  fecha: string;
  // La cita de cliente.activo que hay que cancelar para que se libere el horario.
  cita: CitaDemo;
}

const FACTOR_DIA = [0.7, 0.75, 0.8, 0.9, 1, 1.4, 1.5];
const MOTIVOS_BARBERIA = [
  'El barbero tuvo una emergencia.',
  'Problema eléctrico en el local.',
  'El cliente avisó por teléfono que no llega.',
];
const METODOS: readonly MetodoPago[] = ['EFECTIVO', 'TRANSFERENCIA', 'DEUNA'];

export class Agenda {
  readonly citas: CitaDemo[] = [];
  readonly bloqueos: BloqueoDemo[] = [];
  listaEspera!: ListaEsperaDemo;

  private readonly ocupado = new Map<string, Intervalo[]>();
  private readonly ocupadoCliente = new Map<string, Intervalo[]>();
  private readonly futuras = new Map<string, number>();
  private readonly plantillas = new Map<string, AnticipoDemo['politica']>();
  private readonly diasReservados = new Set<string>();
  private secuencia = 0;

  readonly inicioHistoria: DateTime;
  readonly inicioVentana: DateTime;
  readonly finVentana: DateTime;
  readonly semanaActual: DateTime;

  constructor(
    private readonly mundo: Mundo,
    private readonly ahora: Date,
    private readonly hoy: DateTime,
    private readonly azar: Azar,
    private readonly volumen: number,
  ) {
    this.semanaActual = hoy.startOf('week');
    this.inicioVentana = this.semanaActual.minus({ weeks: 1 });
    this.finVentana = this.semanaActual.plus({ weeks: 2 });
    this.inicioHistoria = hoy.minus({ days: 60 });
  }

  async construir(): Promise<void> {
    await this.cargarPlantillas();
    this.crearBloqueos();
    this.crearListaEspera();
    this.crearDevoluciones();
    this.crearCitasDeCuentas();
    this.llenar();
    this.dejarSinCerrar();
  }

  // Un par de citas recientes que la barbería olvidó cerrar.
  private dejarSinCerrar() {
    const conAcceso = new Set(Object.values(this.mundo.cuentas).map((p) => p.id));
    const limite = this.hoy.toMillis();
    this.citas
      .filter(
        (c) =>
          c.barberia.clave === 'demanda' &&
          c.estado === 'COMPLETADA' &&
          c.terminaEn.getTime() < limite &&
          !conAcceso.has(c.clienteId ?? ''),
      )
      .sort((a, b) => b.terminaEn.getTime() - a.terminaEn.getTime())
      .slice(0, 2)
      .forEach((c) => {
        c.estado = 'CONFIRMADA';
        c.completadaEn = null;
        c.final = null;
      });
  }

  private barberia(clave: string): BarberiaDemo {
    return this.mundo.barberias.get(clave)!;
  }

  // La política la arma la propia API: se pide una vez por servicio y se ajustan las fechas.
  private async cargarPlantillas() {
    for (const def of BARBERIAS_DEMO) {
      if (def.anticipo?.alcance !== 'TODOS') continue;
      const barberia = this.barberia(def.clave);
      for (const servicio of barberia.servicios) {
        const preparado = await baseDatos.$transaction((tx) =>
          prepararAnticipo(
            tx,
            barberia.id,
            barberia.propietarios[0]!,
            servicio.id,
            new Prisma.Decimal(servicio.precio),
            new Date(this.ahora.getTime() + 7 * DIA_MS),
            this.ahora,
          ),
        );
        if (preparado) this.plantillas.set(`${barberia.id}|${servicio.id}`, preparado.politica);
      }
    }
  }

  // Desde que hay una devolución vencida o reclamada, la API no pide más anticipos (D-132).
  private pausaAnticipos: { barberiaId: string; desde: number } | null = null;

  private anticipo(
    barberia: BarberiaDemo,
    servicio: ServicioDemo,
    inicio: number,
    creadoEn: number,
  ): AnticipoDemo | null {
    const plantilla = this.plantillas.get(`${barberia.id}|${servicio.id}`);
    if (!plantilla) return null;
    const pausa = this.pausaAnticipos;
    if (pausa?.barberiaId === barberia.id && creadoEn >= pausa.desde) return null;
    const def = BARBERIAS_DEMO.find((b) => b.clave === barberia.clave)!;
    const venceEn = new Date(Math.min(inicio, creadoEn + def.anticipo!.minutos * MINUTO_MS));
    return {
      monto: plantilla.monto,
      estado: 'APROBADO',
      cobradoEn: new Date(Math.min(creadoEn + 2 * MINUTO_MS, this.ahora.getTime())),
      venceEn,
      aceptadoEn: new Date(Math.min(creadoEn + MINUTO_MS, this.ahora.getTime())),
      politica: {
        ...plantilla,
        venceEn: venceEn.toISOString(),
        devolucionHastaEn: new Date(
          inicio - plantilla.minutosMinCancelacion * MINUTO_MS,
        ).toISOString(),
      },
    };
  }

  // -------------------------------------------------------------------------------------------
  // Huecos

  private tramos(barberia: BarberiaDemo, barbero: BarberoDemo, dia: DateTime): Intervalo[] {
    const diaSemana = dia.weekday % 7;
    const general = barberia.horario.get(diaSemana);
    const propio = barbero.horario.get(diaSemana);
    if (!general || !propio) return [];
    const bloqueos = this.bloqueos.filter(
      (b) =>
        b.barberiaId === barberia.id &&
        (b.perfilBarberoId === null || b.perfilBarberoId === barbero.perfilId),
    );
    const jornada = (t: typeof general) =>
      tramosLaborables(
        dia,
        {
          horaApertura: t.apertura,
          horaCierre: t.cierre,
          inicioPausa: t.inicioPausa,
          finPausa: t.finPausa,
        },
        bloqueos,
      );
    return intersectarIntervalos(jornada(general), jornada(propio));
  }

  private libres(barberia: BarberiaDemo, barbero: BarberoDemo, dia: DateTime): Intervalo[] {
    let libres = this.tramos(barberia, barbero, dia);
    for (const ocupado of this.ocupado.get(barbero.perfilId) ?? []) {
      libres = restarIntervalo(libres, ocupado);
    }
    return libres;
  }

  private clienteLibre(cliente: Persona, inicio: number, fin: number): boolean {
    return !(this.ocupadoCliente.get(cliente.id) ?? []).some(([a, b]) => inicio < b && fin > a);
  }

  private apuntar(mapa: Map<string, Intervalo[]>, clave: string, intervalo: Intervalo) {
    const lista = mapa.get(clave);
    if (lista) lista.push(intervalo);
    else mapa.set(clave, [intervalo]);
  }

  // Primer hueco en la rejilla de 15 minutos, buscando día a día desde `desde` (días desde hoy).
  private buscar(
    barberia: BarberiaDemo,
    desde: number,
    servicio: ServicioDemo,
    cliente: Persona,
    barberos = barberia.barberos,
  ): { barbero: BarberoDemo; inicio: number } {
    const paso = desde < 0 ? -1 : 1;
    const duracion = servicio.duracion * MINUTO_MS;
    const cuarto = 15 * MINUTO_MS;
    // Una cita futura deja al menos tres horas para poder cancelarla a tiempo.
    const minimo = desde >= 0 ? this.ahora.getTime() + 3 * HORA_MS : 0;
    for (let k = 0; k < 40; k += 1) {
      const dia = this.hoy.plus({ days: desde + k * paso });
      for (const barbero of barberos) {
        if (barbero.estado !== 'ACTIVO') continue;
        if (!barbero.servicios.some((s) => s.id === servicio.id)) continue;
        for (const [a, b] of this.libres(barberia, barbero, dia)) {
          const primero = Math.ceil(Math.max(a, minimo) / cuarto) * cuarto;
          for (let inicio = primero; inicio + duracion <= b; inicio += cuarto) {
            if (desde < 0 && inicio + duracion > this.ahora.getTime()) continue;
            if (this.clienteLibre(cliente, inicio, inicio + duracion)) return { barbero, inicio };
          }
        }
      }
    }
    throw new Error(`Semilla: sin hueco en ${barberia.nombre} desde ${desde} días.`);
  }

  // -------------------------------------------------------------------------------------------
  // Alta de una cita

  private creacion(barberia: BarberiaDemo, inicio: number): number {
    const lead = this.azar.entero(3, 240) * HORA_MS;
    let creado = Math.min(inicio - lead, this.ahora.getTime() - this.azar.entero(10, 600) * 60_000);
    // Con la barbería pausada o suspendida no entran reservas nuevas.
    if (barberia.clave === 'pausada') {
      creado = Math.min(creado, this.hoy.minus({ days: 3 }).toMillis());
    }
    if (barberia.clave === 'suspendida') {
      creado = Math.min(creado, this.ahora.getTime() - 11 * DIA_MS);
    }
    if (barberia.clave === 'nueva') {
      creado = Math.max(creado, this.ahora.getTime() - 2.5 * DIA_MS);
      creado = Math.min(creado, inicio - HORA_MS);
    }
    return creado;
  }

  private agregar(nueva: NuevaCita): CitaDemo {
    const { barberia, barbero, servicio, inicio, cliente, estado, cancelacion } = nueva;
    const ahora = this.ahora.getTime();
    const fin = inicio + servicio.duracion * MINUTO_MS;
    const creado = this.creacion(barberia, inicio);
    const anticipo =
      cliente && nueva.conAnticipo !== false
        ? this.anticipo(barberia, servicio, inicio, creado)
        : null;

    let canceladaEn: number | null = null;
    let canceladaPorId: string | null = null;
    let motivo: string | null = null;
    if (cancelacion === 'CLIENTE') {
      // Siempre dentro del plazo: la API no deja al cliente cancelar tarde.
      canceladaEn = Math.max(creado, Math.min(ahora, inicio - 3 * HORA_MS));
      canceladaPorId = cliente!.id;
    } else if (cancelacion) {
      const margen = cancelacion === 'BARBERIA_TARDE' ? this.azar.entero(15, 90) : 26 * 60;
      canceladaEn = Math.max(creado, Math.min(ahora, inicio - margen * MINUTO_MS));
      canceladaPorId = this.azar() < 0.5 ? barbero.usuarioId : barberia.propietarios[0]!;
      motivo = this.azar.uno(MOTIVOS_BARBERIA);
    }

    let final: CitaDemo['final'] = null;
    if (estado === 'COMPLETADA') {
      const sugerido = montoSugerido(
        new Prisma.Decimal(servicio.precio),
        anticipo ? [{ tipo: 'ANTICIPO', monto: new Prisma.Decimal(anticipo.monto) }] : [],
      );
      if (!sugerido.isZero()) {
        const ajuste = this.azar() < 0.04;
        final = {
          metodo: this.azar.uno(METODOS),
          monto: (ajuste ? sugerido.plus(2) : sugerido).toFixed(2),
          motivoAjuste: ajuste ? 'Incluyó producto para peinar.' : null,
        };
      }
    }

    this.secuencia += 1;
    const cita: CitaDemo = {
      id: idDemo(`cita:${barbero.perfilId}:${inicio}:${this.secuencia}`),
      barberia,
      barbero,
      servicio,
      clienteId: cliente?.id ?? null,
      nombreCliente: cliente ? null : this.azar.uno(this.mundo.relleno).nombre,
      telefonoCliente: cliente ? null : `+59398${this.azar.entero(1_000_000, 9_999_999)}`,
      iniciaEn: new Date(inicio),
      terminaEn: new Date(fin),
      estado,
      creadoEn: new Date(creado),
      completadaEn:
        estado === 'COMPLETADA'
          ? new Date(Math.min(ahora, fin + this.azar.entero(0, 10) * MINUTO_MS))
          : null,
      canceladaEn: canceladaEn === null ? null : new Date(canceladaEn),
      canceladaPorId,
      motivo,
      notas: this.azar() < 0.08 ? this.azar.uno(NOTAS_CITAS) : null,
      anticipo,
      final,
    };
    this.citas.push(cita);

    this.apuntar(this.ocupado, barbero.perfilId, [inicio, fin]);
    if (cliente) {
      this.apuntar(this.ocupadoCliente, cliente.id, [inicio, fin]);
      if (inicio >= ahora && (estado === 'CONFIRMADA' || estado === 'PENDIENTE')) {
        const clave = `${cliente.id}|${barberia.id}`;
        this.futuras.set(clave, (this.futuras.get(clave) ?? 0) + 1);
      }
    }
    return cita;
  }

  // -------------------------------------------------------------------------------------------
  // Bloqueos

  private abierto(barberia: BarberiaDemo, desde: DateTime): DateTime {
    let dia = desde;
    while (!barberia.horario.has(dia.weekday % 7)) dia = dia.plus({ days: 1 });
    return dia;
  }

  private bloquear(
    barberia: BarberiaDemo,
    barbero: BarberoDemo | null,
    desde: DateTime,
    hasta: DateTime,
    motivo: string,
    estado: 'APROBADO' | 'PENDIENTE' = 'APROBADO',
  ) {
    this.bloqueos.push({
      id: idDemo(`bloqueo:${barberia.id}:${barbero?.perfilId ?? ''}:${motivo}`),
      barberiaId: barberia.id,
      perfilBarberoId: barbero?.perfilId ?? null,
      iniciaEn: desde.toJSDate(),
      terminaEn: hasta.toJSDate(),
      motivo,
      estado,
    });
  }

  private crearBloqueos() {
    const demanda = this.barberia('demanda');
    const media = this.barberia('media');
    const cerrada = this.barberia('cerrada');
    const basico = this.barberia('basico');
    const horas = (dia: DateTime, desde: number, hasta: number) =>
      [dia.set({ hour: desde }), dia.set({ hour: hasta })] as const;
    const siguiente = this.semanaActual.plus({ weeks: 1 });
    const de = (b: BarberiaDemo, cuenta: ClaveCuenta) =>
      b.barberos.find((x) => x.usuarioId === this.mundo.cuentas[cuenta].id)!;

    const cierre = this.abierto(cerrada, this.hoy.plus({ days: 3 }));
    this.bloquear(
      cerrada,
      null,
      cierre,
      cierre.plus({ days: 1 }),
      'Cerrado por fumigación del local.',
    );

    const feriado = this.abierto(demanda, this.hoy.minus({ days: 20 }));
    this.bloquear(demanda, null, feriado, feriado.plus({ days: 1 }), 'Feriado del local.');
    this.bloquear(
      demanda,
      demanda.barberos[2]!,
      siguiente,
      siguiente.plus({ days: 3 }),
      'Vacaciones.',
    );
    this.bloquear(
      demanda,
      demanda.barberos[3]!,
      ...horas(this.hoy.plus({ days: 1 }), 15, 17),
      'Trámite médico.',
    );

    const permiso = de(media, 'barberoPermiso');
    this.bloquear(
      media,
      permiso,
      ...horas(this.abierto(media, this.hoy.plus({ days: 4 })), 16, 18),
      'Cita odontológica.',
      'PENDIENTE',
    );
    this.bloquear(
      media,
      permiso,
      siguiente.plus({ days: 4 }),
      siguiente.plus({ days: 6 }),
      'Viaje familiar.',
      'PENDIENTE',
    );
    this.bloquear(
      media,
      de(media, 'barberoDos'),
      ...horas(siguiente.plus({ days: 2 }), 9, 11),
      'Capacitación de color.',
    );
    this.bloquear(
      basico,
      basico.barberos[1]!,
      ...horas(siguiente, 9, 11),
      'Entrega de documentos.',
    );
  }

  // -------------------------------------------------------------------------------------------
  // Lista de espera: un día de un barbero lleno con turnos de 30 minutos.

  private crearListaEspera() {
    const barberia = this.barberia('media');
    const barbero = barberia.barberos.at(-1)!;
    const servicio = barbero.servicios.find((s) => s.duracion === 30)!;
    const dia = this.abierto(barberia, this.hoy.plus({ days: 2 }));
    const activo = this.mundo.cuentas.clienteActivo;
    const duracion = servicio.duracion * MINUTO_MS;
    const tarde = instante(dia, 15 * 60);
    const cita = this.agregar({
      barberia,
      barbero,
      servicio,
      inicio: tarde.getTime(),
      cliente: activo,
      estado: 'CONFIRMADA',
    });
    let n = 0;
    for (const [a, b] of this.libres(barberia, barbero, dia)) {
      for (let inicio = a; inicio + duracion <= b; inicio += duracion) {
        // Los primeros turnos con cuenta; el resto, apuntados por la barbería.
        const cliente = n < 8 ? this.mundo.relleno[n]! : null;
        n += 1;
        this.agregar({ barberia, barbero, servicio, inicio, cliente, estado: 'CONFIRMADA' });
      }
    }
    this.diasReservados.add(`${barbero.perfilId}|${fechaIso(dia)}`);
    this.listaEspera = { barberia, barbero, servicio, fecha: fechaIso(dia), cita };
  }

  // -------------------------------------------------------------------------------------------
  // Devoluciones de anticipo, en la barbería «cerrada» (quedan pausados sus anticipos nuevos).

  private crearDevoluciones() {
    const barberia = this.barberia('cerrada');
    const servicio = barberia.servicios[2]!;
    const { clienteDevolucion, clienteAnticipo } = this.mundo.cuentas;
    const owner = barberia.propietarios[0]!;
    const hace = (dias: number) => new Date(this.ahora.getTime() - dias * DIA_MS);

    // El plazo (5 días hábiles) lo calcula la API; se busca la solicitud que venza pronto.
    let porVencer = hace(0);
    for (let k = 12; k >= 0; k -= 1) {
      porVencer = hace(k);
      if (venceDevolucion(porVencer).getTime() - this.ahora.getTime() > 12 * HORA_MS) break;
    }

    // La vencida más reciente posible: así las demás citas son anteriores a la pausa.
    let vencida = hace(1);
    for (let k = 1; k <= 30; k += 1) {
      vencida = hace(k);
      if (venceDevolucion(vencida) < this.ahora) break;
    }
    const pausaDesde = Math.min(venceDevolucion(vencida).getTime(), hace(1).getTime());

    const casos: {
      cliente: Persona;
      estado: NonNullable<AnticipoDemo['devolucion']>['estado'];
      solicitada: Date;
      marcada?: Date;
    }[] = [
      { cliente: clienteDevolucion, estado: 'EN_REVERSO', solicitada: hace(0) },
      { cliente: clienteDevolucion, estado: 'PENDIENTE', solicitada: porVencer },
      { cliente: clienteDevolucion, estado: 'PENDIENTE', solicitada: vencida },
      { cliente: clienteDevolucion, estado: 'MARCADA', solicitada: hace(3), marcada: hace(1) },
      { cliente: clienteDevolucion, estado: 'RECIBIDA', solicitada: hace(12), marcada: hace(9) },
      { cliente: clienteDevolucion, estado: 'RECLAMADA', solicitada: hace(5), marcada: hace(2) },
      { cliente: clienteAnticipo, estado: 'REVERTIDA', solicitada: hace(6) },
    ];

    for (const [i, caso] of casos.entries()) {
      const { solicitada, estado } = caso;
      const venceEn = venceDevolucion(solicitada);
      // La cita cancelada estaba agendada dos días después de la cancelación.
      const dia = this.abierto(barberia, diaDe(solicitada).plus({ days: 2 }));
      const inicio = instante(dia, 11 * 60 + i * 45).getTime();
      const barbero = barberia.barberos[1 + (i % 4)]!;
      const cita = this.agregar({
        barberia,
        barbero,
        servicio,
        inicio,
        cliente: caso.cliente,
        estado: 'CANCELADA',
        cancelacion: 'BARBERIA',
      });
      // Una cita cancelada no ocupa el horario.
      this.ocupado.get(barbero.perfilId)!.pop();
      this.ocupadoCliente.get(caso.cliente.id)!.pop();
      const creado = solicitada.getTime() - (estado === 'REVERTIDA' ? 3 * MINUTO_MS : 2 * DIA_MS);
      cita.creadoEn = new Date(Math.min(creado, pausaDesde - HORA_MS) - 2 * MINUTO_MS);
      cita.canceladaEn = solicitada;
      cita.canceladaPorId = owner;
      cita.motivo = 'La barbería tuvo que cerrar ese horario.';
      const anticipo = this.anticipo(barberia, servicio, inicio, cita.creadoEn.getTime())!;
      anticipo.cobradoEn = new Date(cita.creadoEn.getTime() + 2 * MINUTO_MS);
      anticipo.aceptadoEn = new Date(cita.creadoEn.getTime() + MINUTO_MS);
      anticipo.estado =
        estado === 'EN_REVERSO' || estado === 'PENDIENTE' ? 'APROBADO' : 'REEMBOLSADO';

      const eventos: NonNullable<AnticipoDemo['devolucion']>['eventos'] = [
        { estado: 'EN_REVERSO', fecha: solicitada },
      ];
      const tras = (ms: number) => new Date(solicitada.getTime() + ms);
      const vencida = venceEn <= this.ahora;
      if (estado === 'REVERTIDA') eventos.push({ estado: 'REVERTIDA', fecha: tras(MINUTO_MS) });
      else if (estado !== 'EN_REVERSO') {
        eventos.push({ estado: 'PENDIENTE', fecha: tras(MINUTO_MS) });
      }
      if (caso.marcada) {
        eventos.push({
          estado: 'MARCADA',
          fecha: caso.marcada,
          actorId: owner,
          comprobante: `Transferencia ${4100 + i}`,
        });
        if (estado === 'RECIBIDA' || estado === 'RECLAMADA') {
          eventos.push({
            estado,
            fecha: new Date(caso.marcada.getTime() + DIA_MS),
            actorId: caso.cliente.id,
          });
        }
      }
      anticipo.devolucion = {
        estado,
        solicitadaEn: solicitada,
        venceEn,
        marcadaEn: caso.marcada ?? null,
        recordadaEn:
          estado === 'PENDIENTE' && venceEn.getTime() - this.ahora.getTime() <= DIA_MS
            ? this.ahora
            : null,
        vencidaAvisadaEn: estado === 'PENDIENTE' && vencida ? venceEn : null,
        eventos,
      };
      cita.anticipo = anticipo;
    }
    this.pausaAnticipos = { barberiaId: barberia.id, desde: pausaDesde };
  }

  // -------------------------------------------------------------------------------------------
  // Citas de las cuentas con acceso

  private cita(
    cliente: Persona,
    clave: string,
    desde: number,
    estado: EstadoCita,
    extra: { cancelacion?: Cancelacion; conAnticipo?: boolean; indice?: number } = {},
  ): CitaDemo {
    const barberia = this.barberia(clave);
    const servicio = barberia.servicios[(extra.indice ?? 0) % barberia.servicios.length]!;
    const { barbero, inicio } = this.buscar(barberia, desde, servicio, cliente);
    return this.agregar({
      barberia,
      barbero,
      servicio,
      inicio,
      cliente,
      estado,
      cancelacion: extra.cancelacion,
      conAnticipo: extra.conAnticipo,
    });
  }

  private crearCitasDeCuentas() {
    const c = this.mundo.cuentas;
    const completadas = (cliente: Persona, lista: [string, number][]) =>
      lista.forEach(([clave, desde], i) =>
        this.cita(cliente, clave, desde, 'COMPLETADA', { indice: i }),
      );
    const proximas = (cliente: Persona, lista: [string, number][]) =>
      lista.forEach(([clave, desde], i) =>
        this.cita(cliente, clave, desde, 'CONFIRMADA', { indice: i }),
      );

    completadas(c.clienteActivo, [
      ['demanda', -3],
      ['demanda', -17],
      ['media', -9],
      ['media', -31],
      ['basico', -12],
      ['basico', -45],
    ]);
    this.cita(c.clienteActivo, 'media', -20, 'CANCELADA', { cancelacion: 'CLIENTE' });
    // Un cobro final distinto del precio, con su motivo.
    const ajustada = this.citas.find((x) => x.clienteId === c.clienteActivo.id && x.final)!.final!;
    ajustada.monto = (Number(ajustada.monto) + 2).toFixed(2);
    ajustada.motivoAjuste = 'Incluyó producto para peinar.';
    proximas(c.clienteActivo, [['demanda', 3]]);

    for (const persona of this.mundo.vinculados.clientes) {
      completadas(persona, [
        ['demanda', -2],
        ['demanda', -23],
        ['basico', -9],
        ['media', -16],
        ['media', -27],
      ]);
      proximas(persona, [
        ['demanda', 1],
        ['basico', 4],
      ]);
    }

    // Es barbero en otra barbería: sus citas de cliente no chocan con su propia agenda.
    completadas(c.barberoCliente, [
      ['demanda', -6],
      ['basico', -22],
    ]);
    proximas(c.barberoCliente, [['demanda', 4]]);

    completadas(c.clienteLargo, [['demanda', -8]]);
    this.cita(c.clienteLargo, 'basico', -4, 'CANCELADA', { cancelacion: 'BARBERIA_TARDE' });
    proximas(c.clienteLargo, [['demanda', 0]]);
    proximas(c.clienteMaximo, [
      ['demanda', 1],
      ['demanda', 5],
      ['demanda', 8],
    ]);

    completadas(c.clienteAusente, [['media', -40]]);
    for (const [clave, desde] of [
      ['media', -5],
      ['media', -13],
      ['media', -24],
      ['demanda', -30],
    ] as const) {
      this.cita(c.clienteAusente, clave, desde, 'AUSENTE');
    }

    completadas(c.clienteAnticipo, [
      ['demanda', -4],
      ['demanda', -18],
    ]);
    proximas(c.clienteAnticipo, [['demanda', 6]]);
    this.anticipoFallido(7, 'Anticipo vencido');
    this.anticipoFallido(9, 'Pago rechazado');

    completadas(c.clienteVolver, [
      ['demanda', -30],
      ['demanda', -58],
    ]);
    completadas(c.clienteAvisos, [
      ['basico', -2],
      ['basico', -16],
    ]);
    proximas(c.clienteAvisos, [['demanda', 2]]);
    completadas(c.clienteAnalisis, [['demanda', -11]]);
    proximas(c.clienteAnalisis, [['demanda', 5]]);
    completadas(c.clienteSimulaciones, [['media', -6]]);
    completadas(c.clienteEspera, [['demanda', -15]]);
  }

  private anticipoFallido(desde: number, motivo: string) {
    const cliente = this.mundo.cuentas.clienteAnticipo;
    const cita = this.cita(cliente, 'demanda', desde, 'CANCELADA');
    this.ocupado.get(cita.barbero.perfilId)!.pop();
    this.ocupadoCliente.get(cliente.id)!.pop();
    const anticipo = cita.anticipo!;
    const creado = this.ahora.getTime() - DIA_MS;
    cita.creadoEn = new Date(creado);
    cita.motivo = motivo;
    anticipo.estado = 'FALLIDO';
    anticipo.cobradoEn = null;
    anticipo.aceptadoEn = new Date(creado + MINUTO_MS);
    anticipo.venceEn = new Date(creado + 60 * MINUTO_MS);
    anticipo.politica = { ...anticipo.politica, venceEn: anticipo.venceEn.toISOString() };
    cita.canceladaEn =
      motivo === 'Anticipo vencido' ? anticipo.venceEn : new Date(creado + 5 * MINUTO_MS);
  }

  // -------------------------------------------------------------------------------------------
  // Relleno

  private llenar() {
    const lleno = this.mundo.cuentas.barberoLleno.id;
    const vinculados = new Set(this.mundo.vinculados.barberos.map((p) => p.id));
    for (const def of BARBERIAS_DEMO) {
      const barberia = this.barberia(def.clave);
      const desde = def.clave === 'nueva' ? this.hoy : this.inicioHistoria;
      for (let dia = desde; dia < this.finVentana; dia = dia.plus({ days: 1 })) {
        const historico = dia < this.inicioVentana;
        const esHoy = dia.hasSame(this.hoy, 'day');
        const enSemana = dia >= this.semanaActual && dia < this.semanaActual.plus({ weeks: 1 });
        const punta =
          def.clave === 'demanda' &&
          !historico &&
          (dia.weekday === 5 ||
            dia.weekday === 6 ||
            dia.hasSame(this.hoy.plus({ days: 2 }), 'day'));
        for (const barbero of barberia.barberos) {
          if (barbero.ocupacion === 0) continue;
          if (barbero.inactivoDesde && dia.toJSDate() >= barbero.inactivoDesde) continue;
          if (this.diasReservados.has(`${barbero.perfilId}|${fechaIso(dia)}`)) continue;
          const completo = esHoy && barbero.usuarioId === lleno;
          let factor = punta
            ? 0.92 * Math.min(1, barbero.ocupacion)
            : def.ocupacion * barbero.ocupacion * FACTOR_DIA[dia.weekday % 7]!;
          if (historico) factor *= 0.2;
          factor *= this.volumen;
          // El barbero vinculado tiene agenda todos los días de la semana actual.
          this.llenarDia(barberia, barbero, dia, factor, {
            completo,
            alMenosUna: enSemana && vinculados.has(barbero.usuarioId),
          });
        }
      }
    }
  }

  private llenarDia(
    barberia: BarberiaDemo,
    barbero: BarberoDemo,
    dia: DateTime,
    factor: number,
    opciones: { completo: boolean; alMenosUna: boolean },
  ) {
    let falta = opciones.alMenosUna;
    for (const [a, b] of this.libres(barberia, barbero, dia)) {
      let cursor = a;
      for (;;) {
        const caben = barbero.servicios.filter((s) => cursor + s.duracion * MINUTO_MS <= b);
        if (caben.length === 0) break;
        const servicio = this.azar.uno(caben);
        const inicio = cursor;
        cursor += servicio.duracion * MINUTO_MS;
        const hora = new Date(inicio - 5 * HORA_MS).getUTCHours();
        const pico = (hora >= 10 && hora < 12) || (hora >= 17 && hora < 19);
        if (!opciones.completo && !falta && this.azar() >= factor * (pico ? 1.25 : 0.85)) continue;
        falta = false;
        this.citaDeRelleno(barberia, barbero, servicio, inicio);
      }
    }
  }

  private citaDeRelleno(
    barberia: BarberiaDemo,
    barbero: BarberoDemo,
    servicio: ServicioDemo,
    inicio: number,
  ) {
    const ahora = this.ahora.getTime();
    const fin = inicio + servicio.duracion * MINUTO_MS;
    const r = this.azar();
    let estado: EstadoCita = 'CONFIRMADA';
    let cancelacion: Cancelacion | undefined;
    if (fin <= ahora) {
      if (r < 0.82) estado = 'COMPLETADA';
      else if (r < 0.88) estado = 'AUSENTE';
      else if (r < 0.98) {
        estado = 'CANCELADA';
        cancelacion = r < 0.93 ? 'CLIENTE' : r < 0.96 ? 'BARBERIA' : 'BARBERIA_TARDE';
      } else if (ahora - fin > 3 * DIA_MS) estado = 'COMPLETADA';
      // Si no, queda sin cerrar.
    } else if (inicio > ahora && r < 0.06) {
      estado = 'CANCELADA';
      cancelacion = r < 0.03 ? 'CLIENTE' : 'BARBERIA';
    }

    const conAnticipos = this.plantillas.has(`${barberia.id}|${servicio.id}`);
    // En las barberías con anticipo, lo cancelado no llevaba pago: eran reservas apuntadas en el local.
    let cliente: Persona | null = null;
    if (!(conAnticipos && cancelacion) && this.azar() < 0.72) {
      for (let intento = 0; intento < 6 && !cliente; intento += 1) {
        const candidato = this.azar.uno(this.mundo.relleno);
        const activas = this.futuras.get(`${candidato.id}|${barberia.id}`) ?? 0;
        if (this.clienteLibre(candidato, inicio, fin) && (inicio < ahora || activas < 3)) {
          cliente = candidato;
        }
      }
    }
    if (!cliente && cancelacion === 'CLIENTE') cancelacion = 'BARBERIA';
    this.agregar({ barberia, barbero, servicio, inicio, cliente, estado, cancelacion });
  }
}
