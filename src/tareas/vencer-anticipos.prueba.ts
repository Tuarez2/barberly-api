// Pruebas de vencerAnticipos y de la cola en modo prueba (T4.9, RN-34, RN-AGE-A, NOT-02, D-22).
// Funcion pura probada directamente contra barberly_prueba, sin arrancar pg-boss.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { baseDatos } from '../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../compartido/reloj';
import {
  type AlmacenArchivosDePrueba,
  desinstalarAlmacenDePrueba,
  instalarAlmacenDePrueba,
} from '../pruebas/almacen-archivos';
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
  POLITICA_ANTICIPO_DE_PRUEBA,
} from '../pruebas/fabricas';
import { detenerTareas, ejecutarTrabajo, iniciarTareas, vencerAnticipos } from './index';

const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const ANDRES = IDS_PRUEBA.perfilBarberoOtra;
const CORTE = IDS_PRUEBA.servicioCorte;
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const ANA = idPrueba(107);

const T_CLIENTE = 'ExponentPushToken[cliente]';
const T_ANA = 'ExponentPushToken[ana]';
const T_CARLOS = 'ExponentPushToken[carlos]';
const T_ANDRES = 'ExponentPushToken[andres]';

const GUAYAQUIL = '-05:00';
const AHORA = new Date(`2026-12-03T10:00:00${GUAYAQUIL}`);
const INICIO_FUTURO = new Date(`2026-12-05T10:00:00${GUAYAQUIL}`);
const MINUTO = 60_000;

let almacen: AlmacenArchivosDePrueba;

const avisosA = (token: string) => envio.avisosA(token);

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  for (const [usuarioId, token] of [
    [CLIENTE, T_CLIENTE],
    [ANA, T_ANA],
    [IDS_PRUEBA.barbero, T_CARLOS],
    [IDS_PRUEBA.barberoOtra, T_ANDRES],
  ] as const) {
    await crearDispositivoPushDePrueba({ usuarioId, token });
  }
  almacen = instalarAlmacenDePrueba();
  instalarEnvioNotificacionesDePrueba();
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
  desinstalarAlmacenDePrueba();
});

afterAll(async () => {
  await limpiarBase();
});

describe('RN-34, RN-AGE-A, NOT-02: vencerAnticipos', () => {
  it('RN-34, D-126: cancela PENDIENTE vencidas en todas las barberias, audita, borra foto y avisa solo al cliente', async () => {
    const vencidaCentro = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_FUTURO,
      estado: 'PENDIENTE',
      politicaAnticipo: POLITICA_ANTICIPO_DE_PRUEBA,
      anticipoVenceEn: new Date(AHORA.getTime() - MINUTO),
      creadoEn: new Date(AHORA.getTime() - 16 * MINUTO),
    });
    const claveFoto = `citas/${vencidaCentro.id}/referencia-prueba.jpg`;
    await almacen.sembrar(claveFoto);
    await baseDatos.cita.update({
      where: { id: vencidaCentro.id },
      data: { archivoFotoReferencia: claveFoto },
    });

    const vencidaNorte = await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      servicioId: CORTE_NORTE,
      clienteId: ANA,
      iniciaEn: INICIO_FUTURO,
      estado: 'PENDIENTE',
      politicaAnticipo: POLITICA_ANTICIPO_DE_PRUEBA,
      anticipoVenceEn: new Date(AHORA.getTime() - 5 * MINUTO),
      creadoEn: new Date(AHORA.getTime() - 20 * MINUTO),
    });

    // D-89: al alcanzar el limite exacto se cancela.
    const limiteExacto = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: ANA,
      iniciaEn: new Date(INICIO_FUTURO.getTime() + 60 * MINUTO),
      estado: 'PENDIENTE',
      politicaAnticipo: POLITICA_ANTICIPO_DE_PRUEBA,
      anticipoVenceEn: AHORA,
      creadoEn: new Date(AHORA.getTime() - 15 * MINUTO),
    });

    // Vigente futura y CONFIRMADA: NO se tocan.
    const vigente = await crearCitaDePrueba({
      barberiaId: NORTE,
      perfilBarberoId: ANDRES,
      servicioId: CORTE_NORTE,
      clienteId: CLIENTE,
      iniciaEn: new Date(INICIO_FUTURO.getTime() + 120 * MINUTO),
      estado: 'PENDIENTE',
      politicaAnticipo: POLITICA_ANTICIPO_DE_PRUEBA,
      anticipoVenceEn: new Date(AHORA.getTime() + 10 * MINUTO),
      creadoEn: new Date(AHORA.getTime() - 5 * MINUTO),
    });
    const confirmada = await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: new Date(INICIO_FUTURO.getTime() + 180 * MINUTO),
      estado: 'CONFIRMADA',
      creadoEn: new Date(AHORA.getTime() - 60 * MINUTO),
    });

    const cantidad = await vencerAnticipos();

    expect(cantidad).toBe(3);

    // Ambas vencidas quedaron CANCELADA como Sistema ("Anticipo vencido") y sin foto.
    const [filaCentro, filaNorte, filaLimite, filaVigente, filaConfirmada] = await Promise.all([
      baseDatos.cita.findUniqueOrThrow({ where: { id: vencidaCentro.id } }),
      baseDatos.cita.findUniqueOrThrow({ where: { id: vencidaNorte.id } }),
      baseDatos.cita.findUniqueOrThrow({ where: { id: limiteExacto.id } }),
      baseDatos.cita.findUniqueOrThrow({ where: { id: vigente.id } }),
      baseDatos.cita.findUniqueOrThrow({ where: { id: confirmada.id } }),
    ]);

    expect(filaCentro).toMatchObject({
      estado: 'CANCELADA',
      canceladaPorId: null,
      canceladaEn: AHORA,
      motivoCancelacion: 'Anticipo vencido',
      archivoFotoReferencia: null,
    });
    expect(filaNorte).toMatchObject({
      estado: 'CANCELADA',
      canceladaPorId: null,
      canceladaEn: AHORA,
      motivoCancelacion: 'Anticipo vencido',
    });
    expect(filaLimite.estado).toBe('CANCELADA');
    expect(filaVigente.estado).toBe('PENDIENTE');
    expect(filaConfirmada.estado).toBe('CONFIRMADA');

    // Auditoria (RN-34, §11.7).
    const auditorias = await baseDatos.registroAuditoria.findMany({
      where: { accion: 'ANTICIPO_VENCIDO' },
      orderBy: { entidadId: 'asc' },
    });
    expect(auditorias).toHaveLength(3);
    expect(auditorias.map((a) => a.entidadId)).toEqual(
      [vencidaCentro.id, vencidaNorte.id, limiteExacto.id].sort(),
    );
    for (const registro of auditorias) {
      expect(registro.actorId).toBeNull();
      expect(registro.tipoEntidad).toBe('Cita');
    }

    // Foto eliminada del almacen tras el commit (RN-AGE-A).
    await envio.esperar(
      () => avisosA(T_CLIENTE).length > 0 && avisosA(T_ANA).length > 1,
      'Tu reserva venció para los clientes de las citas vencidas',
    );
    await envio.esperarSilencio();
    expect(almacen.eliminados).toEqual([claveFoto]);
    expect(await almacen.listar(`citas/${vencidaCentro.id}/`)).toEqual([]);

    // D-126: una reserva que nunca se confirmó avisa solo a su cliente («Tu reserva venció»); ni los
    // barberos ni el panel se enteran.
    expect(avisosA(T_CLIENTE)).toEqual([
      expect.objectContaining({
        titulo: 'Tu reserva venció',
        datos: { tipo: 'CITA_CANCELADA', citaId: vencidaCentro.id },
      }),
    ]);
    expect(avisosA(T_ANA)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          titulo: 'Tu reserva venció',
          datos: { tipo: 'CITA_CANCELADA', citaId: vencidaNorte.id },
        }),
        expect.objectContaining({
          titulo: 'Tu reserva venció',
          datos: { tipo: 'CITA_CANCELADA', citaId: limiteExacto.id },
        }),
      ]),
    );
    expect(avisosA(T_CARLOS)).toEqual([]);
    expect(avisosA(T_ANDRES)).toEqual([]);
    expect(await baseDatos.notificacion.count({ where: { barberiaId: { not: null } } })).toBe(0);
  });

  it('RN-34 (idempotencia): repetir vencerAnticipos no duplica auditoria ni avisos', async () => {
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: CARLOS,
      servicioId: CORTE,
      clienteId: CLIENTE,
      iniciaEn: INICIO_FUTURO,
      estado: 'PENDIENTE',
      politicaAnticipo: POLITICA_ANTICIPO_DE_PRUEBA,
      anticipoVenceEn: new Date(AHORA.getTime() - MINUTO),
      creadoEn: new Date(AHORA.getTime() - 16 * MINUTO),
    });

    expect(await vencerAnticipos()).toBe(1);
    await envio.esperar(() => avisosA(T_CLIENTE).length === 1, 'primer aviso «Tu reserva venció»');

    expect(await vencerAnticipos()).toBe(0);
    await envio.esperarSilencio();

    expect(avisosA(T_CLIENTE)).toHaveLength(1);
    expect(avisosA(T_CARLOS)).toHaveLength(0);
    expect(await baseDatos.registroAuditoria.count({ where: { accion: 'ANTICIPO_VENCIDO' } })).toBe(
      1,
    );
  });
});

describe('D-22, D-51: cola pg-boss en pruebas y manejo de errores de workers', () => {
  it('en NODE_ENV=test iniciarTareas no arranca pg-boss y detenerTareas no falla', async () => {
    await expect(iniciarTareas()).resolves.toBeUndefined();
    await expect(detenerTareas()).resolves.toBeUndefined();
  });

  it('ejecutarTrabajo atrapa errores del trabajo (p. ej. deadlock 40P01) sin relanzar', async () => {
    await expect(
      ejecutarTrabajo('vencer-anticipos', () => Promise.reject(new Error('40P01 deadlock'))),
    ).resolves.toBeUndefined();
  });
});
