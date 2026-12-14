// Configuracion y proveedor de avisos push (D-21, D-30, NOT-02). Se recargan configuracion.ts y
// envio-notificaciones.ts con entornos inventados y fetch simulado: nunca se lee .env ni se llama
// a la red real.
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AvisoPush } from './envio-notificaciones';

const URL_EXPO = 'https://exp.host/--/api/v2/push/send';

// Lo minimo que exige configuracion.ts, con valores falsos.
const ENTORNO_MINIMO = {
  DATABASE_URL: 'postgresql://prueba:prueba@localhost:5432/no_existe',
  JWT_SECRETO: 'secreto-de-prueba-de-al-menos-32-caracteres',
  SECRETO_CLAVE_CLIENTE: 'secreto-clave-cliente-prueba-de-32-caracteres',
  ALMACEN_TIPO: 'memoria',
  IA_PROVEEDOR: 'simulado',
  ENVIO_PUSH: undefined,
  EXPO_ACCESS_TOKEN: undefined,
  ENVIO_CORREO: 'memoria',
  URL_PANEL: 'https://panel.barlis.test',
};

const AVISO_EJEMPLO: AvisoPush = {
  titulo: 'Nueva cita',
  cuerpo: 'Nueva cita: Corte clasico, mar 8 dic, 10:00',
  datos: { tipo: 'CITA_CREADA', citaId: '00000000-0000-4000-8000-000000000001' },
};

function fijarEntorno(variables: Record<string, string | undefined>): void {
  for (const [nombre, valor] of Object.entries({ ...ENTORNO_MINIMO, ...variables })) {
    vi.stubEnv(nombre, valor);
  }
}

async function cargarModulos() {
  vi.resetModules();
  const [moduloConfig, moduloEnvio] = await Promise.all([
    import('./configuracion'),
    import('./envio-notificaciones'),
  ]);
  return {
    configuracion: moduloConfig.configuracion,
    envioNotificaciones: moduloEnvio.envioNotificaciones,
    avisosGuardadosEnMemoria: moduloEnvio.avisosGuardadosEnMemoria,
  };
}

async function errorAlCargarConfiguracion(): Promise<string> {
  try {
    const { configuracion } = await cargarModulos();
    return `cargo con ENVIO_PUSH=${configuracion.ENVIO_PUSH}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function simularFetchExpo(tickets: Array<{ status: string; details?: { error?: string } }>) {
  const fetchSimulado = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ data: tickets }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  vi.stubGlobal('fetch', fetchSimulado);
  return fetchSimulado;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('Configuracion de ENVIO_PUSH (D-21)', () => {
  it('fuera de produccion, ENVIO_PUSH es memoria por defecto', async () => {
    fijarEntorno({ NODE_ENV: 'development', ENVIO_PUSH: undefined });
    const desarrollo = await cargarModulos();
    expect(desarrollo.configuracion.ENVIO_PUSH).toBe('memoria');

    fijarEntorno({ NODE_ENV: 'test', ENVIO_PUSH: undefined });
    const pruebas = await cargarModulos();
    expect(pruebas.configuracion.ENVIO_PUSH).toBe('memoria');
  });

  it('en produccion, ENVIO_PUSH es expo por defecto', async () => {
    fijarEntorno({ NODE_ENV: 'production', ENVIO_PUSH: undefined });

    const { configuracion } = await cargarModulos();

    expect(configuracion.ENVIO_PUSH).toBe('expo');
  });

  it('permite elegir ENVIO_PUSH=expo en desarrollo y ENVIO_PUSH=memoria en produccion', async () => {
    fijarEntorno({ NODE_ENV: 'development', ENVIO_PUSH: 'expo' });
    const desarrollo = await cargarModulos();
    expect(desarrollo.configuracion.ENVIO_PUSH).toBe('expo');

    fijarEntorno({ NODE_ENV: 'production', ENVIO_PUSH: 'memoria' });
    const produccion = await cargarModulos();
    expect(produccion.configuracion.ENVIO_PUSH).toBe('memoria');
  });

  it('rechaza valores distintos de memoria o expo en ENVIO_PUSH', async () => {
    fijarEntorno({ NODE_ENV: 'development', ENVIO_PUSH: 'firebase' });

    expect(await errorAlCargarConfiguracion()).toMatch(
      /^Variables de entorno invalidas: .*ENVIO_PUSH/,
    );
  });
});

describe('Seleccion de proveedor en EnvioNotificaciones (D-21, NOT-02)', () => {
  it('con ENVIO_PUSH=memoria guarda el aviso en memoria sin llamar a Expo', async () => {
    const fetchSimulado = simularFetchExpo([{ status: 'ok' }]);
    fijarEntorno({
      NODE_ENV: 'production',
      ENVIO_PUSH: 'memoria',
      EXPO_ACCESS_TOKEN: 'token-que-no-se-usa',
    });

    const { envioNotificaciones, avisosGuardadosEnMemoria } = await cargarModulos();
    const resultado = await envioNotificaciones().enviar(['ExponentPushToken[abc]'], AVISO_EJEMPLO);

    expect(fetchSimulado).not.toHaveBeenCalled();
    expect(resultado).toEqual({ tokensInvalidos: [] });
    expect(avisosGuardadosEnMemoria()).toEqual([{ destinos: 1, aviso: AVISO_EJEMPLO }]);
  });

  it('con ENVIO_PUSH=expo en desarrollo y sin EXPO_ACCESS_TOKEN envia a Expo sin cabecera Authorization', async () => {
    const fetchSimulado = simularFetchExpo([
      { status: 'ok' },
      { status: 'error', details: { error: 'DeviceNotRegistered' } },
    ]);
    fijarEntorno({
      NODE_ENV: 'development',
      ENVIO_PUSH: 'expo',
      EXPO_ACCESS_TOKEN: undefined,
    });

    const { envioNotificaciones } = await cargarModulos();
    const resultado = await envioNotificaciones().enviar(
      ['ExponentPushToken[valido]', 'ExponentPushToken[invalido]'],
      AVISO_EJEMPLO,
    );

    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchSimulado.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(URL_EXPO);
    expect(opciones.method).toBe('POST');
    expect(opciones.headers).toEqual({
      Accept: 'application/json',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(opciones.body as string)).toEqual([
      {
        to: 'ExponentPushToken[valido]',
        title: AVISO_EJEMPLO.titulo,
        body: AVISO_EJEMPLO.cuerpo,
        data: AVISO_EJEMPLO.datos,
        sound: 'default',
      },
      {
        to: 'ExponentPushToken[invalido]',
        title: AVISO_EJEMPLO.titulo,
        body: AVISO_EJEMPLO.cuerpo,
        data: AVISO_EJEMPLO.datos,
        sound: 'default',
      },
    ]);
    expect(resultado).toEqual({ tokensInvalidos: ['ExponentPushToken[invalido]'] });
  });

  it('con ENVIO_PUSH=expo en desarrollo y con EXPO_ACCESS_TOKEN envia la cabecera Authorization', async () => {
    const fetchSimulado = simularFetchExpo([{ status: 'ok' }]);
    fijarEntorno({
      NODE_ENV: 'development',
      ENVIO_PUSH: 'expo',
      EXPO_ACCESS_TOKEN: 'token-expo-de-prueba',
    });

    const { envioNotificaciones } = await cargarModulos();
    const resultado = await envioNotificaciones().enviar(
      ['ExponentPushToken[valido]'],
      AVISO_EJEMPLO,
    );

    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchSimulado.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(URL_EXPO);
    expect(opciones.headers).toEqual({
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: 'Bearer token-expo-de-prueba',
    });
    expect(resultado).toEqual({ tokensInvalidos: [] });
  });

  it('con ENVIO_PUSH=expo y EXPO_ACCESS_TOKEN vacio envia a Expo sin cabecera Authorization', async () => {
    const fetchSimulado = simularFetchExpo([{ status: 'ok' }]);
    fijarEntorno({
      NODE_ENV: 'production',
      ENVIO_PUSH: undefined,
      EXPO_ACCESS_TOKEN: '   ',
    });

    const { envioNotificaciones } = await cargarModulos();
    await envioNotificaciones().enviar(['ExponentPushToken[valido]'], AVISO_EJEMPLO);

    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    const [, opciones] = fetchSimulado.mock.calls[0] as [string, RequestInit];
    expect(opciones.headers).toEqual({
      Accept: 'application/json',
      'Content-Type': 'application/json',
    });
  });
});
