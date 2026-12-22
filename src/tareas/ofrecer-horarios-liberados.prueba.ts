// Pruebas de ofrecerHorariosLiberados (T4.10, NOT-04, RN-NOT-A, D-21, D-22, D-52).
// Funcion pura probada directamente contra barberly_prueba, sin arrancar pg-boss.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { baseDatos } from '../compartido/base-datos';
import {
  type AvisoPush,
  fijarEnvioNotificaciones,
  restaurarEnvioNotificaciones,
} from '../compartido/envio-notificaciones';
import { registro } from '../compartido/registro';
import { fijarAhora, restaurarAhora } from '../compartido/reloj';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba as envio,
  instalarEnvioNotificacionesDePrueba,
} from '../pruebas/envio-notificaciones';
import {
  crearBloqueoDePrueba,
  crearCitaDePrueba,
  crearDispositivoPushDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../pruebas/fabricas';
import { ofrecerHorariosLiberados } from './ofrecer-horarios-liberados';

const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const ANDRES = IDS_PRUEBA.perfilBarberoOtra;
const CORTE = IDS_PRUEBA.servicioCorte; // 30 min
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const ANA = idPrueba(107);
const LUIS = idPrueba(108);

const T_CLIENTE = 'ExponentPushToken[cliente]';
const T_ANA = 'ExponentPushToken[ana]';
const T_LUIS = 'ExponentPushToken[luis]';
const T_CARLOS = 'ExponentPushToken[carlos]';

const GUAYAQUIL = '-05:00';
const AHORA = new Date(`2026-12-01T10:00:00${GUAYAQUIL}`);
const FECHA = '2026-12-04'; // viernes 4 dic

const avisosA = (token: string) => envio.avisosA(token);

function inscribir(datos: {
  barberiaId?: string;
  clienteId?: string;
  servicioId?: string;
  perfilBarberoId?: string | null;
  fecha?: string;
}) {
  return baseDatos.listaEspera.create({
    data: {
      barberiaId: datos.barberiaId ?? CENTRO,
      clienteId: datos.clienteId ?? CLIENTE,
      servicioId: datos.servicioId ?? CORTE,
      perfilBarberoId: datos.perfilBarberoId === undefined ? CARLOS : datos.perfilBarberoId,
      fecha: datos.fecha ?? FECHA,
    },
  });
}

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  await crearUsuarioDePrueba({ id: LUIS, nombre: 'Luis', correo: 'luis@barberly.test' });
  await crearHorarioDePrueba({ barberiaId: CENTRO, perfilBarberoId: CARLOS });
  await crearHorarioDePrueba({ barberiaId: NORTE, perfilBarberoId: ANDRES });
  for (const [usuarioId, token] of [
    [CLIENTE, T_CLIENTE],
    [ANA, T_ANA],
    [LUIS, T_LUIS],
    [IDS_PRUEBA.barbero, T_CARLOS],
  ] as const) {
    await crearDispositivoPushDePrueba({ usuarioId, token });
  }
  instalarEnvioNotificacionesDePrueba();
  fijarAhora(AHORA);
});

afterEach(() => {
  vi.restoreAllMocks();
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  await limpiarBase();
});

describe('NOT-04, D-52: ofrecerHorariosLiberados', () => {
  it('cuando el dia sigue lleno (o el hueco es menor que el servicio) no avisa ni borra inscripciones', async () => {
    // Bloquea todo el dia salvo 15 min (09:00-09:15), pero Corte dura 30 min.
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      iniciaEn: new Date(`${FECHA}T09:15:00${GUAYAQUIL}`),
      terminaEn: new Date(`${FECHA}T19:00:00${GUAYAQUIL}`),
    });
    const fila = await inscribir({});

    const resultado = await ofrecerHorariosLiberados();

    expect(resultado).toEqual({ avisados: 0, descartados: 0 });
    expect(envio.enviados).toEqual([]);
    expect(await baseDatos.listaEspera.findUnique({ where: { id: fila.id } })).not.toBeNull();
  });

  it('cuando hay hueco real, avisa a todos los inscritos del grupo, borra sus inscripciones y omite barberoId si era cualquiera', async () => {
    const f1 = await inscribir({ clienteId: CLIENTE, perfilBarberoId: CARLOS });
    const f2 = await inscribir({ clienteId: ANA, perfilBarberoId: CARLOS });
    const fCualquiera = await inscribir({ clienteId: LUIS, perfilBarberoId: null });

    const resultado = await ofrecerHorariosLiberados();

    expect(resultado).toEqual({ avisados: 3, descartados: 0 });
    const esperadoConBarbero: AvisoPush = {
      titulo: 'Se liberó un horario',
      cuerpo: 'Hay espacio para Corte clasico en Barberia Centro, viernes 4 dic',
      datos: {
        tipo: 'HORARIO_LIBERADO',
        barberiaId: CENTRO,
        servicioId: CORTE,
        fecha: FECHA,
        barberoId: CARLOS,
      },
    };
    const esperadoCualquiera: AvisoPush = {
      titulo: 'Se liberó un horario',
      cuerpo: 'Hay espacio para Corte clasico en Barberia Centro, viernes 4 dic',
      datos: {
        tipo: 'HORARIO_LIBERADO',
        barberiaId: CENTRO,
        servicioId: CORTE,
        fecha: FECHA,
      },
    };
    expect(avisosA(T_CLIENTE)).toEqual([esperadoConBarbero]);
    expect(avisosA(T_ANA)).toEqual([esperadoConBarbero]);
    expect(avisosA(T_LUIS)).toEqual([esperadoCualquiera]);
    expect('barberoId' in avisosA(T_LUIS)[0]!.datos).toBe(false);
    // El barbero nunca recibe avisos de lista de espera.
    expect(avisosA(T_CARLOS)).toEqual([]);

    // Todas las inscripciones avisadas quedaron borradas.
    expect(
      await baseDatos.listaEspera.count({
        where: { id: { in: [f1.id, f2.id, fCualquiera.id] } },
      }),
    ).toBe(0);
  });

  it('ignora clientes que ya tienen cita activa (CONFIRMADA o PENDIENTE vigente) ese dia en esa barberia, y caducadas', async () => {
    // CLIENTE ya tiene CONFIRMADA ese dia en Centro → ignorado (ni avisado ni borrado).
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: new Date(`${FECHA}T10:00:00${GUAYAQUIL}`),
      estado: 'CONFIRMADA',
    });
    // ANA tiene una CANCELADA ese dia y una CONFIRMADA en Norte → SI es elegible en Centro.
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: ANA,
      iniciaEn: new Date(`${FECHA}T11:00:00${GUAYAQUIL}`),
      estado: 'CANCELADA',
    });
    await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      servicioId: CORTE_NORTE,
      clienteId: ANA,
      iniciaEn: new Date(`${FECHA}T15:00:00${GUAYAQUIL}`),
      estado: 'CONFIRMADA',
    });
    // LUIS tiene una PENDIENTE con anticipo ya vencido → SI es elegible.
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: LUIS,
      iniciaEn: new Date(`${FECHA}T12:00:00${GUAYAQUIL}`),
      estado: 'PENDIENTE',
      anticipoVenceEn: new Date(AHORA.getTime() - 60_000),
    });

    const filaCliente = await inscribir({ clienteId: CLIENTE });
    const filaAna = await inscribir({ clienteId: ANA });
    const filaLuis = await inscribir({ clienteId: LUIS });
    const filaCaducada = await inscribir({ clienteId: ANA, fecha: '2026-11-30' });

    const resultado = await ofrecerHorariosLiberados();

    expect(resultado).toEqual({ avisados: 2, descartados: 0 });
    expect(avisosA(T_CLIENTE)).toEqual([]);
    expect(avisosA(T_ANA)).toHaveLength(1);
    expect(avisosA(T_LUIS)).toHaveLength(1);

    // La de CLIENTE y la caducada siguen sin tocar; las de ANA y LUIS se borraron.
    expect(
      await baseDatos.listaEspera.findUnique({ where: { id: filaCliente.id } }),
    ).not.toBeNull();
    expect(
      await baseDatos.listaEspera.findUnique({ where: { id: filaCaducada.id } }),
    ).not.toBeNull();
    expect(await baseDatos.listaEspera.findUnique({ where: { id: filaAna.id } })).toBeNull();
    expect(await baseDatos.listaEspera.findUnique({ where: { id: filaLuis.id } })).toBeNull();
  });

  it('concurrencia: ejecutar ofrecerHorariosLiberados en paralelo avisa una sola vez por inscripcion', async () => {
    await inscribir({ clienteId: CLIENTE });

    const [a, b] = await Promise.all([ofrecerHorariosLiberados(), ofrecerHorariosLiberados()]);

    expect(a.avisados + b.avisados).toBe(1);
    expect(avisosA(T_CLIENTE)).toHaveLength(1);
    expect(await baseDatos.listaEspera.count()).toBe(0);
  });

  it('D-52 (recurso no vigente): borra inscripciones del grupo sin avisar ni registrar error ante NO_ENCONTRADO, RECURSO_INACTIVO o SERVICIO_NO_OFRECIDO', async () => {
    const espiaError = vi.spyOn(registro, 'error');

    // Grupo 1: barberia no publicada (NO_ENCONTRADO).
    await inscribir({
      barberiaId: NORTE,
      clienteId: CLIENTE,
      servicioId: CORTE_NORTE,
      perfilBarberoId: ANDRES,
    });
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { publicada: false } });

    // Grupo 2: servicio desactivado (RECURSO_INACTIVO).
    await inscribir({
      barberiaId: CENTRO,
      clienteId: ANA,
      servicioId: IDS_PRUEBA.servicioBarba,
      perfilBarberoId: CARLOS,
    });
    await baseDatos.servicio.update({
      where: { id: IDS_PRUEBA.servicioBarba },
      data: { activo: false },
    });

    // Grupo 3: barbero dejo de ofrecer el servicio (SERVICIO_NO_OFRECIDO).
    await inscribir({
      barberiaId: CENTRO,
      clienteId: LUIS,
      servicioId: CORTE,
      perfilBarberoId: CARLOS,
    });
    await baseDatos.servicioBarbero.deleteMany({
      where: { perfilBarberoId: CARLOS, servicioId: CORTE },
    });

    const resultado = await ofrecerHorariosLiberados();

    expect(resultado).toEqual({ avisados: 0, descartados: 3 });
    expect(envio.enviados).toEqual([]);
    expect(await baseDatos.listaEspera.count()).toBe(0);
    expect(espiaError).not.toHaveBeenCalled();
  });

  it('RN-NOT-A: un error inesperado en un grupo y un fallo de Expo se registran y no frenan los demas', async () => {
    const espiaError = vi.spyOn(registro, 'error');

    // Grupo 1 (Norte) con zona horaria corrupta → error inesperado (no ErrorNegocio), se registra y sigue.
    await baseDatos.barberia.update({
      where: { id: NORTE },
      data: { zonaHoraria: 'Zona/Invalida' },
    });
    const filaNorte = await inscribir({
      barberiaId: NORTE,
      clienteId: LUIS,
      servicioId: CORTE_NORTE,
      perfilBarberoId: ANDRES,
    });

    // Grupo 2 (Centro): primer cliente falla en Expo, segundo cliente si recibe el aviso.
    await inscribir({ clienteId: CLIENTE, perfilBarberoId: CARLOS });
    await inscribir({ clienteId: ANA, perfilBarberoId: CARLOS });

    const exitosos: string[] = [];
    fijarEnvioNotificaciones({
      async enviar(tokens) {
        if (tokens.includes(T_CLIENTE)) throw new Error('Expo caido para cliente');
        exitosos.push(...tokens);
        return { tokensInvalidos: [] };
      },
    });

    try {
      const resultado = await ofrecerHorariosLiberados();
      expect(resultado).toEqual({ avisados: 1, descartados: 0 });
      expect(exitosos).toEqual([T_ANA]);
      // 1 error inesperado del grupo Norte + 1 fallo de Expo del cliente en Centro.
      expect(espiaError).toHaveBeenCalledTimes(2);
      // La fila del grupo fallido (Norte) sigue para reintento; las de Centro se borraron.
      expect(
        await baseDatos.listaEspera.findUnique({ where: { id: filaNorte.id } }),
      ).not.toBeNull();
      expect(await baseDatos.listaEspera.count({ where: { barberiaId: CENTRO } })).toBe(0);
    } finally {
      restaurarEnvioNotificaciones();
    }
  });
});
