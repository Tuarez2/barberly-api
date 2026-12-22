// Pruebas de recordarCitas (T4.9, NOT-01, RN-NOT-A, D-21, D-22, D-51).
// Funcion pura probada directamente contra barberly_prueba, sin arrancar pg-boss.
// Todas las citas fijan `creadoEn` explicito (la base usa su propio now(), no fijarAhora).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { baseDatos } from '../compartido/base-datos';
import {
  type AvisoPush,
  fijarEnvioNotificaciones,
  restaurarEnvioNotificaciones,
} from '../compartido/envio-notificaciones';
import { fijarAhora, restaurarAhora } from '../compartido/reloj';
import type { EstadoCita } from '../generado/prisma/client';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba as envio,
  instalarEnvioNotificacionesDePrueba,
} from '../pruebas/envio-notificaciones';
import {
  crearCitaDePrueba,
  crearDispositivoPushDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../pruebas/fabricas';
import { recordarCitas, tituloRecordatorio } from './recordar-citas';

const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const ANDRES = IDS_PRUEBA.perfilBarberoOtra;
const CORTE = IDS_PRUEBA.servicioCorte;
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const ANA = idPrueba(107);

const T_CLIENTE_1 = 'ExponentPushToken[cliente-1]';
const T_CLIENTE_2 = 'ExpoPushToken[cliente-2]';
const T_CLIENTE_INACTIVO = 'ExponentPushToken[cliente-viejo]';
const T_ANA = 'ExponentPushToken[ana]';
const T_CARLOS = 'ExponentPushToken[carlos]';
const T_PROPIETARIO = 'ExponentPushToken[propietario]';

// 2026-12-04 es viernes; America/Guayaquil es UTC-5 todo el ano.
const GUAYAQUIL = '-05:00';
const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const INICIO_CITA = new Date(`2026-12-04T10:00:00${GUAYAQUIL}`); // 15:00 UTC

const avisosA = (token: string) => envio.avisosA(token);
const destinos = () => [...new Set(envio.enviados.flatMap((capturado) => capturado.tokens))].sort();

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  for (const [usuarioId, token, activo] of [
    [CLIENTE, T_CLIENTE_1, true],
    [CLIENTE, T_CLIENTE_2, true],
    [CLIENTE, T_CLIENTE_INACTIVO, false],
    [ANA, T_ANA, true],
    [IDS_PRUEBA.barbero, T_CARLOS, true],
    [IDS_PRUEBA.propietario, T_PROPIETARIO, true],
  ] as const) {
    await crearDispositivoPushDePrueba({ usuarioId, token, activo });
  }
  instalarEnvioNotificacionesDePrueba();
});

afterEach(() => {
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  await limpiarBase();
});

describe('NOT-01, D-51: recordatorio de 24 h y 1 h en recordarCitas', () => {
  it('NOT-01: envia el recordatorio de 24 h solo al cliente, con fecha local y datos minimos', async () => {
    // Creada 30 h antes del inicio; ahora faltan exactamente 24 h.
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 30 * HORA),
    });
    const instante = new Date(INICIO_CITA.getTime() - 24 * HORA);
    fijarAhora(instante);

    const resultado = await recordarCitas();

    expect(resultado).toEqual({ enviados24h: 1, enviados1h: 0 });
    const esperado: AvisoPush = {
      titulo: 'Tu cita es mañana',
      cuerpo: 'Corte clasico en Barberia Centro · viernes 4 dic, 10:00',
      datos: { tipo: 'RECORDATORIO_CITA', citaId: cita.id },
    };
    expect(avisosA(T_CLIENTE_1)).toEqual([esperado]);
    expect(avisosA(T_CLIENTE_2)).toEqual([esperado]);
    // Solo dispositivos activos del cliente: ni inactivo, ni barbero, ni propietario, ni terceros.
    expect(destinos()).toEqual([T_CLIENTE_1, T_CLIENTE_2].sort());

    for (const { aviso } of envio.enviados) {
      // E4B.L: el push suma notificacionId (su fila en la bandeja).
      expect(Object.keys(aviso.datos).sort()).toEqual(['citaId', 'notificacionId', 'tipo']);
      const texto = JSON.stringify(aviso);
      expect(texto).not.toContain('0991234567');
      expect(texto).not.toContain('@barberly.test');
    }

    const fila = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } });
    expect(fila.recordatorio24hEnviadoEn).toEqual(instante);
    expect(fila.recordatorio1hEnviadoEn).toBeNull();
  });

  it('NOT-01, D-126: envia el recordatorio de 1 h con titulo "Tu cita es hoy a las 10:00" y cuerpo con la fecha completa', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 5 * HORA),
    });
    const instante = new Date(INICIO_CITA.getTime() - 45 * MINUTO);
    fijarAhora(instante);

    const resultado = await recordarCitas();

    expect(resultado).toEqual({ enviados24h: 0, enviados1h: 1 });
    const esperado: AvisoPush = {
      titulo: 'Tu cita es hoy a las 10:00',
      cuerpo: 'Corte clasico en Barberia Centro · viernes 4 dic, 10:00',
      datos: { tipo: 'RECORDATORIO_CITA', citaId: cita.id },
    };
    expect(avisosA(T_CLIENTE_1)).toEqual([esperado]);
    expect(destinos()).toEqual([T_CLIENTE_1, T_CLIENTE_2].sort());

    const fila = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } });
    expect(fila.recordatorio24hEnviadoEn).toBeNull();
    expect(fila.recordatorio1hEnviadoEn).toEqual(instante);
  });

  it('NOT-01 (API apagada): a 1 h exacta con ambos campos nulos envia solo el de 1 h, no el de 24 h', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 30 * HORA),
    });
    const instante = new Date(INICIO_CITA.getTime() - HORA);
    fijarAhora(instante);

    const resultado = await recordarCitas();

    expect(resultado).toEqual({ enviados24h: 0, enviados1h: 1 });
    expect(avisosA(T_CLIENTE_1)).toEqual([
      expect.objectContaining({ titulo: 'Tu cita es hoy a las 10:00' }),
    ]);
    const fila = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } });
    expect(fila.recordatorio24hEnviadoEn).toBeNull();
    expect(fila.recordatorio1hEnviadoEn).toEqual(instante);
  });

  it('NOT-01 (corto plazo): creada 23 h antes omite el de 24 h y si envia el de 1 h; creada 1 h o menos no envia ninguno', async () => {
    const cita23h = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 23 * HORA),
    });
    const cita1hExacta = await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      servicioId: CORTE_NORTE,
      clienteId: ANA,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - HORA),
    });

    // A 20 h: ni 23 h ni 1 h exacta reciben el de 24 h.
    fijarAhora(new Date(INICIO_CITA.getTime() - 20 * HORA));
    expect(await recordarCitas()).toEqual({ enviados24h: 0, enviados1h: 0 });
    expect(envio.enviados).toEqual([]);

    // A 30 min: la de 23 h recibe el de 1 h; la creada a 1 h exacta no recibe ninguno.
    fijarAhora(new Date(INICIO_CITA.getTime() - 30 * MINUTO));
    expect(await recordarCitas()).toEqual({ enviados24h: 0, enviados1h: 1 });
    expect(avisosA(T_CLIENTE_1)).toEqual([
      expect.objectContaining({
        titulo: 'Tu cita es hoy a las 10:00',
        datos: { tipo: 'RECORDATORIO_CITA', citaId: cita23h.id },
      }),
    ]);
    expect(avisosA(T_ANA)).toEqual([]);
    const filaExacta = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita1hExacta.id } });
    expect(filaExacta.recordatorio1hEnviadoEn).toBeNull();
  });

  it('NOT-01, D-126 (limites exactos): creada 24 h exactas recibe 24 h; creada 3 h exactas recibe 1 h; a 24 h 01 min aun no envia', async () => {
    const cita24hExacta = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 24 * HORA),
    });
    const cita3h = await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      servicioId: CORTE_NORTE,
      clienteId: ANA,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 3 * HORA),
    });

    // Faltan 24 h y 1 min: todavia fuera de ventana.
    fijarAhora(new Date(INICIO_CITA.getTime() - 24 * HORA - MINUTO));
    expect(await recordarCitas()).toEqual({ enviados24h: 0, enviados1h: 0 });

    // Faltan 24 h exactas: sale el de 24 h para la de 24 h exactas.
    fijarAhora(new Date(INICIO_CITA.getTime() - 24 * HORA));
    expect(await recordarCitas()).toEqual({ enviados24h: 1, enviados1h: 0 });
    expect(avisosA(T_CLIENTE_1).map((a) => ('citaId' in a.datos ? a.datos.citaId : null))).toEqual([
      cita24hExacta.id,
    ]);

    // Falta 1 h exacta: sale el de 1 h para ambas.
    fijarAhora(new Date(INICIO_CITA.getTime() - HORA));
    expect(await recordarCitas()).toEqual({ enviados24h: 0, enviados1h: 2 });
    expect(avisosA(T_ANA).map((a) => ('citaId' in a.datos ? a.datos.citaId : null))).toEqual([
      cita3h.id,
    ]);
  });

  it('NOT-01 (estados y sin cuenta): ignora PENDIENTE, CANCELADA, COMPLETADA, AUSENTE, ya iniciadas y manuales', async () => {
    const creado = new Date(INICIO_CITA.getTime() - 30 * HORA);
    const estadosExcluidos: EstadoCita[] = ['PENDIENTE', 'CANCELADA', 'COMPLETADA', 'AUSENTE'];
    for (let i = 0; i < estadosExcluidos.length; i += 1) {
      await crearCitaDePrueba({
        barberiaId: CENTRO,
        perfilBarberoId: CARLOS,
        servicioId: CORTE,
        clienteId: CLIENTE,
        estado: estadosExcluidos[i],
        iniciaEn: new Date(INICIO_CITA.getTime() + i * HORA),
        creadoEn: creado,
      });
    }
    // Manual sin clienteId (ck_citas_cliente exige nombreCliente y telefonoCliente).
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: null,
      nombreCliente: 'Visitante',
      telefonoCliente: '+593990000000',
      iniciaEn: new Date(INICIO_CITA.getTime() + 5 * HORA),
      creadoEn: creado,
    });
    // Ya iniciada (iniciaEn === ahora).
    const ahoraMismo = new Date(INICIO_CITA.getTime() - 30 * MINUTO);
    await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      servicioId: CORTE_NORTE,
      clienteId: ANA,
      iniciaEn: ahoraMismo,
      creadoEn: creado,
    });

    fijarAhora(ahoraMismo);
    expect(await recordarCitas()).toEqual({ enviados24h: 0, enviados1h: 0 });
    expect(envio.enviados).toEqual([]);
  });

  it('NOT-01 (idempotencia y concurrencia): ejecutar dos veces seguidas o en paralelo envia una sola vez', async () => {
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 30 * HORA),
    });
    fijarAhora(new Date(INICIO_CITA.getTime() - 20 * HORA));

    const [primera, segunda] = await Promise.all([recordarCitas(), recordarCitas()]);
    expect(primera.enviados24h + segunda.enviados24h).toBe(1);
    expect(avisosA(T_CLIENTE_1)).toHaveLength(1);

    // Una tercera ejecucion en la misma ventana no repite nada.
    expect(await recordarCitas()).toEqual({ enviados24h: 0, enviados1h: 0 });
    expect(avisosA(T_CLIENTE_1)).toHaveLength(1);

    // Al avanzar a 1 h antes si envia el de 1 h, una sola vez.
    fijarAhora(new Date(INICIO_CITA.getTime() - 30 * MINUTO));
    const [p1, p2] = await Promise.all([recordarCitas(), recordarCitas()]);
    expect(p1.enviados1h + p2.enviados1h).toBe(1);
    expect(avisosA(T_CLIENTE_1)).toHaveLength(2);
  });

  it('RN-NOT-A, D-51: un fallo de Expo se registra sin reintentar, no altera el estado y no bloquea otras citas', async () => {
    const citaFalla = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 30 * HORA),
    });
    const citaOk = await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      servicioId: CORTE_NORTE,
      clienteId: ANA,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 30 * HORA),
    });

    const exitosos: AvisoPush[] = [];
    fijarEnvioNotificaciones({
      async enviar(_tokens, aviso) {
        if ('citaId' in aviso.datos && aviso.datos.citaId === citaFalla.id) {
          throw new Error('Expo caido para esta cita');
        }
        exitosos.push(aviso);
        return { tokensInvalidos: [] };
      },
    });
    const instante = new Date(INICIO_CITA.getTime() - 20 * HORA);
    fijarAhora(instante);

    try {
      const resultado = await recordarCitas();
      expect(resultado).toEqual({ enviados24h: 1, enviados1h: 0 });
      expect(exitosos).toEqual([
        expect.objectContaining({
          datos: {
            tipo: 'RECORDATORIO_CITA',
            citaId: citaOk.id,
            notificacionId: expect.any(String),
          },
        }),
      ]);

      // La cita cuyo envio fallo sigue CONFIRMADA y con la marca puesta (no se reintenta).
      const filaFallida = await baseDatos.cita.findUniqueOrThrow({ where: { id: citaFalla.id } });
      expect(filaFallida.estado).toBe('CONFIRMADA');
      expect(filaFallida.recordatorio24hEnviadoEn).toEqual(instante);

      // Re-ejecutar no reintenta la cita fallida.
      expect(await recordarCitas()).toEqual({ enviados24h: 0, enviados1h: 0 });
    } finally {
      restaurarEnvioNotificaciones();
    }
  });

  it('D-30: desactiva los tokens que Expo marca DeviceNotRegistered', async () => {
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 30 * HORA),
    });
    envio.marcarNoRegistrados(T_CLIENTE_2);
    fijarAhora(new Date(INICIO_CITA.getTime() - 20 * HORA));

    await recordarCitas();

    const [t1, t2] = await Promise.all([
      baseDatos.dispositivoPush.findUniqueOrThrow({ where: { token: T_CLIENTE_1 } }),
      baseDatos.dispositivoPush.findUniqueOrThrow({ where: { token: T_CLIENTE_2 } }),
    ]);
    expect(t1.activo).toBe(true);
    expect(t2.activo).toBe(false);
  });

  it('aislamiento y zona horaria: usa la zona horaria y nombre de cada barberia', async () => {
    // America/Mexico_City es UTC-6 en diciembre (15:00 UTC = 09:00 local).
    await baseDatos.barberia.update({
      where: { id: NORTE },
      data: { zonaHoraria: 'America/Mexico_City' },
    });
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 30 * HORA),
    });
    await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      servicioId: CORTE_NORTE,
      clienteId: ANA,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 30 * HORA),
    });
    fijarAhora(new Date(INICIO_CITA.getTime() - 20 * HORA));

    await recordarCitas();

    expect(avisosA(T_CLIENTE_1)).toEqual([
      expect.objectContaining({
        titulo: 'Tu cita es mañana',
        cuerpo: 'Corte clasico en Barberia Centro · viernes 4 dic, 10:00',
      }),
    ]);
    expect(avisosA(T_ANA)).toEqual([
      expect.objectContaining({
        titulo: 'Tu cita es mañana',
        cuerpo: 'Corte clasico en Barberia Norte · viernes 4 dic, 09:00',
      }),
    ]);
  });

  it('D-126: 1 h solo si se reservo con 3 h o mas: 2 h 59 min no recibe, 3 h exactas si, y mas de 24 h tambien', async () => {
    const reservada = (
      anticipacion: number,
      perfil: string,
      servicio: string,
      barberia: string,
      cliente: string,
    ) =>
      crearCitaDePrueba({
        barberiaId: barberia,
        perfilBarberoId: perfil,
        servicioId: servicio,
        clienteId: cliente,
        iniciaEn: INICIO_CITA,
        creadoEn: new Date(INICIO_CITA.getTime() - anticipacion),
      });
    const sinRecordatorio = await reservada(3 * HORA - MINUTO, CARLOS, CORTE, CENTRO, CLIENTE);
    const conRecordatorio = await reservada(3 * HORA, ANDRES, CORTE_NORTE, NORTE, ANA);
    fijarAhora(new Date(INICIO_CITA.getTime() - 30 * MINUTO));

    expect(await recordarCitas()).toEqual({ enviados24h: 0, enviados1h: 1 });

    expect(avisosA(T_CLIENTE_1)).toEqual([]);
    expect(avisosA(T_ANA)).toEqual([
      expect.objectContaining({ datos: { tipo: 'RECORDATORIO_CITA', citaId: conRecordatorio.id } }),
    ]);
    const fila = await baseDatos.cita.findUniqueOrThrow({ where: { id: sinRecordatorio.id } });
    expect(fila.recordatorio1hEnviadoEn).toBeNull();
  });

  it('D-126: «hoy» y «mañana» salen del dia local de la barberia al enviar (envio atrasado y cruce de medianoche)', async () => {
    // Cita viernes 4 dic 10:00 (Guayaquil). Un envio atrasado el mismo dia dice «hoy»; el cruce
    // de medianoche (jueves 23:30 -> viernes 00:30) cambia «mañana» por «hoy».
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 48 * HORA),
    });
    fijarAhora(new Date(`2026-12-04T00:30:00${GUAYAQUIL}`));
    expect(await recordarCitas()).toEqual({ enviados24h: 1, enviados1h: 0 });
    expect(avisosA(T_CLIENTE_1)).toEqual([
      expect.objectContaining({
        titulo: 'Tu cita es hoy a las 10:00',
        datos: { tipo: 'RECORDATORIO_CITA', citaId: cita.id },
      }),
    ]);
    expect(
      tituloRecordatorio(
        INICIO_CITA,
        'America/Guayaquil',
        new Date(`2026-12-03T23:30:00${GUAYAQUIL}`),
      ),
    ).toBe('Tu cita es mañana');
    // Otra zona: el dia local de la barberia manda (en Auckland la cita es el sabado 5 a las 04:00
    // y el viernes 4 a las 23:00 todavia es «mañana»).
    expect(
      tituloRecordatorio(INICIO_CITA, 'Pacific/Auckland', new Date('2026-12-04T10:00:00.000Z')),
    ).toBe('Tu cita es mañana');
    expect(
      tituloRecordatorio(
        INICIO_CITA,
        'America/Guayaquil',
        new Date(`2026-12-02T10:00:00${GUAYAQUIL}`),
      ),
    ).toBe('Tu cita es el viernes 4 dic');
  });

  it('D-126: un recordatorio en curso de una cita que se cancela ni se guarda ni se envia', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 30 * HORA),
    });
    fijarAhora(new Date(INICIO_CITA.getTime() - 24 * HORA));
    // La cita se cancela justo despues de reclamar el recordatorio y antes de guardarlo.
    const reclamar = baseDatos.cita.updateMany.bind(baseDatos.cita);
    const espia = vi.spyOn(baseDatos.cita, 'updateMany').mockImplementation(((args: never) =>
      reclamar(args).then(async (resultado) => {
        await baseDatos.cita.update({ where: { id: cita.id }, data: { estado: 'CANCELADA' } });
        return resultado;
      })) as never);
    try {
      expect(await recordarCitas()).toEqual({ enviados24h: 1, enviados1h: 0 });
    } finally {
      espia.mockRestore();
    }

    expect(envio.enviados).toEqual([]);
    expect(await baseDatos.notificacion.count({ where: { usuarioId: CLIENTE } })).toBe(0);
  });
  it('D-67: una cita registrada por el personal (clienteId nulo) se ignora: ni 24 h ni 1 h, ni marca de envio', async () => {
    const cita = await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      servicioId: CORTE_NORTE,
      clienteId: null,
      nombreCliente: 'Ana Perez',
      telefonoCliente: '+593991234567',
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 30 * HORA),
    });
    // Control: una cita con cuenta en la misma ventana si recibe el recordatorio.
    const conCuenta = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_CITA,
      creadoEn: new Date(INICIO_CITA.getTime() - 30 * HORA),
    });

    fijarAhora(new Date(INICIO_CITA.getTime() - 24 * HORA));
    expect(await recordarCitas()).toEqual({ enviados24h: 1, enviados1h: 0 });
    fijarAhora(new Date(INICIO_CITA.getTime() - 30 * MINUTO));
    expect(await recordarCitas()).toEqual({ enviados24h: 0, enviados1h: 1 });

    const citasAvisadas = envio.enviados.map((e) =>
      'citaId' in e.aviso.datos ? e.aviso.datos.citaId : null,
    );
    expect(citasAvisadas.every((id) => id === conCuenta.id)).toBe(true);
    const fila = await baseDatos.cita.findUniqueOrThrow({ where: { id: cita.id } });
    expect(fila.recordatorio24hEnviadoEn).toBeNull();
    expect(fila.recordatorio1hEnviadoEn).toBeNull();
  });
});
