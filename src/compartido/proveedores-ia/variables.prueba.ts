// Variables del asesor de estilo (T5.3, asesor.md Configuracion; RN-29, D-23, D-39). Se carga
// src/compartido/configuracion.ts de nuevo con un entorno inventado: nunca se lee .env ni sus valores.
import { afterEach, describe, expect, it, vi } from 'vitest';

// Lo minimo que exige el esquema, con valores falsos (no se conecta a nada).
const ENTORNO_MINIMO = {
  DATABASE_URL: 'postgresql://prueba:prueba@localhost:5432/no_existe',
  JWT_SECRETO: 'secreto-de-prueba-de-al-menos-32-caracteres',
  SECRETO_CLAVE_CLIENTE: 'secreto-clave-cliente-prueba-de-32-caracteres',
  ALMACEN_TIPO: 'memoria',
  EXPO_ACCESS_TOKEN: undefined,
  ENVIO_CORREO: 'memoria',
  URL_PANEL: 'https://panel.barlis.test',
};

function fijarEntorno(variables: Record<string, string | undefined>): void {
  for (const [nombre, valor] of Object.entries({ ...ENTORNO_MINIMO, ...variables })) {
    vi.stubEnv(nombre, valor);
  }
}

async function cargarConfiguracion() {
  vi.resetModules();
  const modulo = await import('../configuracion');
  return modulo.configuracion;
}

// Si carga, el fallo solo muestra el proveedor elegido, nunca el resto de la configuracion.
async function errorAlCargar(): Promise<string> {
  try {
    const configuracion = await cargarConfiguracion();
    return `cargo con IA_PROVEEDOR=${configuracion.IA_PROVEEDOR}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('Configuracion del asesor de estilo (D-23, D-39)', () => {
  it('fuera de produccion, sin IA_PROVEEDOR usa simulado y los valores por defecto (RN-29)', async () => {
    fijarEntorno({
      NODE_ENV: 'development',
      IA_PROVEEDOR: undefined,
      IA_LIMITE_ANALISIS_DIARIO: undefined,
      IA_LIMITE_PRUEBATELO_MENSUAL: undefined,
      IA_CONSENTIMIENTO_VIGENTE_DESDE: undefined,
      IA_TIEMPO_MAXIMO_MS: undefined,
      IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL: undefined,
      IA_SUGERENCIA_TIEMPO_MAXIMO_MS: undefined,
      GEMINI_API_KEY: undefined,
      GEMINI_MODELO: undefined,
      GEMINI_MODELO_RESPALDO: undefined,
      GEMINI_MODELO_LIGERO: undefined,
      GEMINI_MODELO_IMAGEN: undefined,
    });

    const configuracion = await cargarConfiguracion();

    expect(configuracion.IA_PROVEEDOR).toBe('simulado');
    expect(configuracion.GEMINI_MODELO).toBe('gemini-3.8-flash');
    expect(configuracion.GEMINI_MODELO_RESPALDO).toBeUndefined();
    expect(configuracion.GEMINI_MODELO_LIGERO).toBeUndefined();
    expect(configuracion.GEMINI_MODELO_IMAGEN).toBe('gemini-nano-banana-2.1');
    expect(configuracion.IA_LIMITE_ANALISIS_DIARIO).toBe(5);
    expect(configuracion.IA_LIMITE_PRUEBATELO_MENSUAL).toBe(6);
    expect(configuracion.IA_CONSENTIMIENTO_VIGENTE_DESDE.toISOString()).toBe(
      '2026-12-17T05:00:00.000Z',
    );
    expect(configuracion.IA_TIEMPO_MAXIMO_MS).toBe(15_000);
    expect(configuracion.IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL).toBe(100);
    expect(configuracion.IA_SUGERENCIA_TIEMPO_MAXIMO_MS).toBe(8_000);
  });

  it('en produccion con IA_PROVEEDOR=gemini y GEMINI_API_KEY la configuracion carga', async () => {
    fijarEntorno({
      NODE_ENV: 'production',
      IA_PROVEEDOR: 'gemini',
      GEMINI_API_KEY: 'clave-falsa-de-prueba',
    });

    const configuracion = await cargarConfiguracion();

    expect(configuracion.IA_PROVEEDOR).toBe('gemini');
  });

  it('D-39: en produccion con IA_PROVEEDOR=gemini y sin GEMINI_API_KEY la validacion falla', async () => {
    fijarEntorno({ NODE_ENV: 'production', IA_PROVEEDOR: 'gemini', GEMINI_API_KEY: undefined });

    expect(await errorAlCargar()).toMatch(/^Variables de entorno invalidas: .*GEMINI_API_KEY/);
  });

  it('D-23: en produccion sin IA_PROVEEDOR la validacion falla (no cae en simulado sin avisar)', async () => {
    fijarEntorno({ NODE_ENV: 'production', IA_PROVEEDOR: undefined, GEMINI_API_KEY: undefined });

    expect(await errorAlCargar()).toMatch(/^Variables de entorno invalidas: .*IA_PROVEEDOR/);
  });

  it.each(['gemini-3.1-flash-image', 'gemini-2.5-flash-image-preview', 'gemini-nano-banana-2.1'])(
    'rechaza GEMINI_MODELO="%s" porque un modelo -image es solo para GEMINI_MODELO_IMAGEN',
    async (modeloInvalido) => {
      fijarEntorno({ NODE_ENV: 'development', GEMINI_MODELO: modeloInvalido });

      expect(await errorAlCargar()).toMatch(/^Variables de entorno invalidas: .*GEMINI_MODELO/);
    },
  );

  it('acepta modelos de texto/analisis validos en GEMINI_MODELO (ej. gemini-2.5-flash)', async () => {
    fijarEntorno({ NODE_ENV: 'development', GEMINI_MODELO: 'gemini-2.5-flash' });

    const configuracion = await cargarConfiguracion();

    expect(configuracion.GEMINI_MODELO).toBe('gemini-2.5-flash');
  });

  it.each(['gemini-3.1-flash-image', 'gemini-2.5-flash-image-preview', 'gemini-nano-banana-2.1'])(
    'rechaza GEMINI_MODELO_RESPALDO="%s" porque un modelo -image no sirve para analisis',
    async (modeloInvalido) => {
      fijarEntorno({ NODE_ENV: 'development', GEMINI_MODELO_RESPALDO: modeloInvalido });

      expect(await errorAlCargar()).toMatch(
        /^Variables de entorno invalidas: .*GEMINI_MODELO_RESPALDO/,
      );
    },
  );

  it('trata GEMINI_MODELO_RESPALDO vacio como undefined y acepta un modelo valido', async () => {
    fijarEntorno({ NODE_ENV: 'development', GEMINI_MODELO_RESPALDO: '   ' });
    expect((await cargarConfiguracion()).GEMINI_MODELO_RESPALDO).toBeUndefined();

    fijarEntorno({ NODE_ENV: 'development', GEMINI_MODELO_RESPALDO: 'gemini-2.5-flash' });
    expect((await cargarConfiguracion()).GEMINI_MODELO_RESPALDO).toBe('gemini-2.5-flash');
  });

  it.each(['gemini-3.1-flash-image', 'gemini-2.5-flash-image-preview', 'gemini-nano-banana-2.1'])(
    'D-77: rechaza GEMINI_MODELO_LIGERO="%s" porque un modelo -image no sirve para sugerencias',
    async (modeloInvalido) => {
      fijarEntorno({ NODE_ENV: 'development', GEMINI_MODELO_LIGERO: modeloInvalido });

      expect(await errorAlCargar()).toMatch(
        /^Variables de entorno invalidas: .*GEMINI_MODELO_LIGERO/,
      );
    },
  );

  it('D-77: trata GEMINI_MODELO_LIGERO vacio como undefined y acepta un modelo valido', async () => {
    fijarEntorno({ NODE_ENV: 'development', GEMINI_MODELO_LIGERO: '   ' });
    expect((await cargarConfiguracion()).GEMINI_MODELO_LIGERO).toBeUndefined();

    fijarEntorno({ NODE_ENV: 'development', GEMINI_MODELO_LIGERO: 'gemini-2.5-flash-lite' });
    expect((await cargarConfiguracion()).GEMINI_MODELO_LIGERO).toBe('gemini-2.5-flash-lite');
  });

  it('resumenConfiguracionIa expone modelos, tiempo maximo y banderas sin incluir la clave API', async () => {
    const claveSecreta = 'AIzaSy-CLAVE-SECRETA-DE-PRUEBA-987654321';
    fijarEntorno({
      NODE_ENV: 'production',
      IA_PROVEEDOR: 'gemini',
      GEMINI_API_KEY: claveSecreta,
      GEMINI_MODELO: 'gemini-3.8-flash',
      GEMINI_MODELO_RESPALDO: undefined,
      GEMINI_MODELO_LIGERO: undefined,
      GEMINI_MODELO_IMAGEN: 'gemini-3.1-flash-image',
      IA_TIEMPO_MAXIMO_MS: '12000',
      IA_SUGERENCIA_TIEMPO_MAXIMO_MS: '8000',
      IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL: '120',
      BANDERAS_ACTIVAS: 'pruebatelo',
    });

    const configuracion = await cargarConfiguracion();
    const { resumenConfiguracionIa } = await import('./variables');
    const resumenSinRespaldo = resumenConfiguracionIa(configuracion);

    expect(resumenSinRespaldo).toEqual({
      modulo: 'asesor',
      proveedor: 'gemini',
      GEMINI_MODELO: 'gemini-3.8-flash',
      GEMINI_MODELO_RESPALDO: 'sin respaldo',
      GEMINI_MODELO_LIGERO: 'gemini-3.8-flash',
      GEMINI_MODELO_IMAGEN: 'gemini-3.1-flash-image',
      IA_TIEMPO_MAXIMO_MS: 12_000,
      IA_SUGERENCIA_TIEMPO_MAXIMO_MS: 8_000,
      IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL: 120,
      banderasActivas: ['pruebatelo'],
    });
    const serializado = JSON.stringify(resumenSinRespaldo);
    expect(serializado).not.toContain(claveSecreta);
    expect(serializado).not.toContain('AIzaSy');
    expect(serializado).not.toContain('GEMINI_API_KEY');

    const resumenConRespaldo = resumenConfiguracionIa({
      ...configuracion,
      GEMINI_MODELO_RESPALDO: 'gemini-2.5-flash',
    });
    expect(resumenConRespaldo.GEMINI_MODELO_RESPALDO).toBe('gemini-2.5-flash');
    expect(resumenConRespaldo.GEMINI_MODELO_LIGERO).toBe('gemini-2.5-flash');
  });
});

describe('IA_SIMULADO_DEMORA_MS (D-129)', () => {
  it('sin valor no demora', async () => {
    fijarEntorno({ NODE_ENV: 'development', IA_SIMULADO_DEMORA_MS: undefined });
    expect((await cargarConfiguracion()).IA_SIMULADO_DEMORA_MS).toBe(0);
  });

  it('acepta un entero de 0 a 60000', async () => {
    fijarEntorno({ NODE_ENV: 'development', IA_SIMULADO_DEMORA_MS: '60000' });
    expect((await cargarConfiguracion()).IA_SIMULADO_DEMORA_MS).toBe(60_000);
  });

  it.each(['-1', '60001', '1.5', 'mucho'])('rechaza %s al arrancar', async (valor) => {
    fijarEntorno({ NODE_ENV: 'development', IA_SIMULADO_DEMORA_MS: valor });
    expect(await errorAlCargar()).toContain('IA_SIMULADO_DEMORA_MS');
  });
});
