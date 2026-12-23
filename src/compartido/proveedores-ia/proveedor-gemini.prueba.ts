// Resiliencia de ProveedorGemini: logs seguros con HTTP/estado/modelo, reintento unico con
// GEMINI_MODELO_RESPALDO ante 503/429 dentro de IA_TIEMPO_MAXIMO_MS sin reintentos extra del SDK,
// y aviso claro de saldo agotado ante 402 devolviendo IA_NO_DISPONIBLE al cliente.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { configuracion } from '../configuracion';
import { ESTILOS_CORTE } from '../contrato';
import { FICHAS_CORTE } from '../fichas-corte/fichas';
import { registro } from '../registro';
import { VERSION_INSTRUCCIONES } from './instrucciones-asesor';
import {
  fijarProveedorAsesorEstilo,
  restaurarProveedorAsesorEstilo,
  type EntradaAsesorEstilo,
  type EntradaAsesorEstilos,
} from './proveedor';
import { ProveedorGemini } from './proveedor-gemini';

const CLAVE_PRUEBA = 'AIzaSy-SECRETO-PRUEBA-NO-LOGUEAR-12345';
const IMAGEN_PRUEBA = Buffer.from('imagen-secreta-de-rostro-para-prueba');
const IMAGEN_BASE64 = IMAGEN_PRUEBA.toString('base64');
const PROMPT_DISTINTIVO = 'Servicio Ultra Secreto De Prueba 999';

const ENTRADA_CATALOGO: EntradaAsesorEstilo = {
  fotos: [{ rol: 'frente', imagen: IMAGEN_PRUEBA, tipoMime: 'image/jpeg' }],
  catalogo: [
    {
      id: '00000000-0000-4000-8000-000000000001',
      nombre: PROMPT_DISTINTIVO,
      descripcion: 'Descripcion confidencial del catalogo',
    },
  ],
};

const ENTRADA_ESTILOS: EntradaAsesorEstilos = {
  fotos: [{ rol: 'frente', imagen: IMAGEN_PRUEBA, tipoMime: 'image/jpeg' }],
  estilos: ESTILOS_CORTE.slice(0, 3),
};

function respuestaJson(status: number, cuerpo: unknown): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function respuestaExitoCatalogo(): Response {
  return respuestaJson(200, {
    candidates: [
      {
        content: {
          role: 'model',
          parts: [
            {
              text: JSON.stringify({
                imagenUtil: true,
                rasgos: {
                  formaRostro: 'ovalado',
                  tipoCabello: 'ondulado',
                  largoCabello: 'corto',
                  notas: 'Rostro equilibrado',
                },
                recomendaciones: [
                  {
                    servicioId: '00000000-0000-4000-8000-000000000001',
                    motivo: 'Favorece la forma del rostro.',
                  },
                ],
              }),
            },
          ],
        },
      },
    ],
  });
}

function respuestaExitoEstilos(): Response {
  return respuestaJson(200, {
    candidates: [
      {
        content: {
          role: 'model',
          parts: [
            {
              text: JSON.stringify({
                imagenUtil: true,
                rasgos: {
                  formaRostro: 'ovalado',
                  tipoCabello: 'liso',
                  largoCabello: 'corto',
                  notas: 'Buen volumen superior',
                },
                recomendaciones: [
                  {
                    codigoEstilo: ESTILOS_CORTE[0].codigo,
                    motivo: 'Acompaña bien las líneas del rostro.',
                  },
                ],
              }),
            },
          ],
        },
      },
    ],
  });
}

function modeloDeUrl(url: string): string {
  const coincidencia = /\/models\/([^:/?]+)/.exec(url);
  return coincidencia?.[1] ?? '';
}

const tiempoOriginal = configuracion.IA_TIEMPO_MAXIMO_MS;

afterEach(() => {
  configuracion.IA_TIEMPO_MAXIMO_MS = tiempoOriginal;
  restaurarProveedorAsesorEstilo();
  vi.restoreAllMocks();
});

describe('ProveedorGemini: resiliencia, respaldo unico y logs sin datos sensibles', () => {
  it('ante 503 UNAVAILABLE en el principal registra HTTP/estado/modelo y reintenta UNA sola vez con GEMINI_MODELO_RESPALDO', async () => {
    const modelosLlamados: string[] = [];
    const fetchSimulado = vi.fn<typeof globalThis.fetch>(async (entrada) => {
      const url = typeof entrada === 'string' ? entrada : entrada.toString();
      modelosLlamados.push(modeloDeUrl(url));
      if (modelosLlamados.length === 1) {
        return respuestaJson(503, {
          error: {
            code: 503,
            status: 'UNAVAILABLE',
            message: `Modelo sobrecargado. Clave ${CLAVE_PRUEBA} imagen ${IMAGEN_BASE64} ${PROMPT_DISTINTIVO}`,
          },
        });
      }
      return respuestaExitoCatalogo();
    });

    const spyWarn = vi.spyOn(registro, 'warn');
    const spyError = vi.spyOn(registro, 'error');

    const proveedor = new ProveedorGemini(
      CLAVE_PRUEBA,
      'gemini-3.8-flash',
      'gemini-3.1-flash-image',
      { modeloRespaldo: 'gemini-2.5-flash', fetch: fetchSimulado },
    );

    const salida = await proveedor.analizar(ENTRADA_CATALOGO);

    expect(salida.imagenUtil).toBe(true);
    expect(modelosLlamados).toEqual(['gemini-3.8-flash', 'gemini-2.5-flash']);
    expect(fetchSimulado).toHaveBeenCalledTimes(2);

    expect(spyWarn).toHaveBeenCalledTimes(1);
    expect(spyWarn).toHaveBeenCalledWith(
      {
        modulo: 'asesor',
        proveedor: 'gemini',
        operacion: 'analizar',
        modelo: 'gemini-3.8-flash',
        esRespaldo: false,
        codigoHttp: 503,
        estadoGoogle: 'UNAVAILABLE',
      },
      'Error al consultar Gemini',
    );
    expect(spyError).not.toHaveBeenCalled();

    const textoLogs = JSON.stringify(spyWarn.mock.calls);
    expect(textoLogs).not.toContain(CLAVE_PRUEBA);
    expect(textoLogs).not.toContain(IMAGEN_BASE64);
    expect(textoLogs).not.toContain(PROMPT_DISTINTIVO);
  });

  it('ante 429 RESOURCE_EXHAUSTED reintenta UNA sola vez con el respaldo; si el respaldo tambien falla no hace reintentos extra del SDK', async () => {
    const modelosLlamados: string[] = [];
    const fetchSimulado = vi.fn<typeof globalThis.fetch>(async (entrada) => {
      const url = typeof entrada === 'string' ? entrada : entrada.toString();
      modelosLlamados.push(modeloDeUrl(url));
      if (modelosLlamados.length === 1) {
        return respuestaJson(429, {
          error: {
            code: 429,
            status: 'RESOURCE_EXHAUSTED',
            message: `Quota exceeded for ${CLAVE_PRUEBA} ${IMAGEN_BASE64}`,
          },
        });
      }
      return respuestaJson(503, {
        error: {
          code: 503,
          status: 'UNAVAILABLE',
          message: 'Respaldo tambien no disponible',
        },
      });
    });

    const spyWarn = vi.spyOn(registro, 'warn');

    const proveedor = new ProveedorGemini(
      CLAVE_PRUEBA,
      'gemini-3.8-flash',
      'gemini-3.1-flash-image',
      { modeloRespaldo: 'gemini-2.5-flash', fetch: fetchSimulado },
    );

    await expect(proveedor.analizarEstilos(ENTRADA_ESTILOS)).rejects.toThrow('Gemini no respondio');

    // Exactamente 2 llamadas: principal + 1 respaldo (attempts: 1 impide los 5 reintentos del SDK).
    expect(modelosLlamados).toEqual(['gemini-3.8-flash', 'gemini-2.5-flash']);
    expect(fetchSimulado).toHaveBeenCalledTimes(2);
    expect(spyWarn).toHaveBeenCalledTimes(2);
    expect(spyWarn).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        operacion: 'analizarEstilos',
        modelo: 'gemini-3.8-flash',
        esRespaldo: false,
        codigoHttp: 429,
        estadoGoogle: 'RESOURCE_EXHAUSTED',
      }),
      'Error al consultar Gemini',
    );
    expect(spyWarn).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        operacion: 'analizarEstilos',
        modelo: 'gemini-2.5-flash',
        esRespaldo: true,
        codigoHttp: 503,
        estadoGoogle: 'UNAVAILABLE',
      }),
      'Error al consultar Gemini',
    );

    // Tambien comprueba que ante 429 seguido de 200 en respaldo, devuelve exito.
    modelosLlamados.length = 0;
    fetchSimulado.mockImplementation(async (entrada) => {
      const url = typeof entrada === 'string' ? entrada : entrada.toString();
      modelosLlamados.push(modeloDeUrl(url));
      if (modelosLlamados.length === 1) {
        return respuestaJson(429, {
          error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Too many requests' },
        });
      }
      return respuestaExitoEstilos();
    });
    const exito = await proveedor.analizarEstilos(ENTRADA_ESTILOS);
    expect(exito.imagenUtil).toBe(true);
    expect(modelosLlamados).toEqual(['gemini-3.8-flash', 'gemini-2.5-flash']);
  });

  it('ante 402 (prepago agotado) no reintenta con respaldo, registra "Saldo de Gemini agotado" sin datos sensibles y el asesor devuelve IA_NO_DISPONIBLE', async () => {
    const fetchSimulado = vi.fn<typeof globalThis.fetch>(async () =>
      respuestaJson(402, {
        error: {
          code: 402,
          status: 'PAYMENT_REQUIRED',
          message: `Prepaid balance exhausted key=${CLAVE_PRUEBA} prompt=${PROMPT_DISTINTIVO} img=${IMAGEN_BASE64}`,
        },
      }),
    );

    const spyError = vi.spyOn(registro, 'error');
    const spyWarn = vi.spyOn(registro, 'warn');

    const proveedor = new ProveedorGemini(
      CLAVE_PRUEBA,
      'gemini-3.8-flash',
      'gemini-3.1-flash-image',
      { modeloRespaldo: 'gemini-2.5-flash', fetch: fetchSimulado },
    );

    await expect(proveedor.analizar(ENTRADA_CATALOGO)).rejects.toThrow('Gemini no respondio');
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    expect(spyError).toHaveBeenCalledTimes(1);
    expect(spyError).toHaveBeenCalledWith(
      {
        modulo: 'asesor',
        proveedor: 'gemini',
        operacion: 'analizar',
        modelo: 'gemini-3.8-flash',
        esRespaldo: false,
        codigoHttp: 402,
        estadoGoogle: 'PAYMENT_REQUIRED',
      },
      'Saldo de Gemini agotado',
    );
    expect(spyWarn).not.toHaveBeenCalled();

    const logs = JSON.stringify(spyError.mock.calls);
    expect(logs).not.toContain(CLAVE_PRUEBA);
    expect(logs).not.toContain(IMAGEN_BASE64);
    expect(logs).not.toContain(PROMPT_DISTINTIVO);

    // Tambien en generarPruebatelo (modelo de imagen) ante 402 registra saldo agotado y no usa respaldo.
    spyError.mockClear();
    fetchSimulado.mockClear();
    await expect(
      proveedor.generarPruebatelo({
        imagen: IMAGEN_PRUEBA,
        tipoMime: 'image/jpeg',
        estilo: ESTILOS_CORTE[0],
      }),
    ).rejects.toThrow('Gemini no respondio');
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    expect(spyError).toHaveBeenCalledWith(
      expect.objectContaining({
        operacion: 'generarPruebatelo',
        modelo: 'gemini-3.1-flash-image',
        codigoHttp: 402,
      }),
      'Saldo de Gemini agotado',
    );

    // Verifica que el servicio del asesor traduce el 402 al mismo error amable IA_NO_DISPONIBLE.
    spyError.mockClear();
    fetchSimulado.mockClear();
    fijarProveedorAsesorEstilo(proveedor);
    const { recomendarEstiloApp } = await import('../../modulos/asesor/servicio');
    await expect(
      recomendarEstiloApp(
        {
          usuarioId: '00000000-0000-4000-8000-000000000099',
          barberiaId: null,
          limite: 5,
          usadasDia: 0,
          inicioDia: new Date('2026-12-06T05:00:00.000Z'),
          renuevaEn: new Date('2026-12-07T05:00:00.000Z'),
        },
        [{ rol: 'frente', imagen: IMAGEN_PRUEBA, tipoMime: 'image/jpeg' }],
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({
      codigo: 'IA_NO_DISPONIBLE',
      http: 503,
      message: 'El asesor de estilo no está disponible. Intenta de nuevo en un momento.',
    });
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    expect(spyError).toHaveBeenCalledWith(
      expect.objectContaining({
        operacion: 'analizarEstilos',
        modelo: 'gemini-3.8-flash',
        codigoHttp: 402,
      }),
      'Saldo de Gemini agotado',
    );
  });

  it('si el principal agota IA_TIEMPO_MAXIMO_MS no intenta el respaldo y registra TIMEOUT', async () => {
    configuracion.IA_TIEMPO_MAXIMO_MS = 60;
    const fetchSimulado = vi.fn<typeof globalThis.fetch>(
      (_entrada, init) =>
        new Promise((_resolver, rechazar) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('The operation was aborted due to timeout');
            error.name = 'TimeoutError';
            rechazar(error);
          });
        }),
    );
    const spyWarn = vi.spyOn(registro, 'warn');

    const proveedor = new ProveedorGemini(
      CLAVE_PRUEBA,
      'gemini-3.8-flash',
      'gemini-3.1-flash-image',
      { modeloRespaldo: 'gemini-2.5-flash', fetch: fetchSimulado },
    );

    await expect(proveedor.analizar(ENTRADA_CATALOGO)).rejects.toThrow('Gemini no respondio');
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    expect(spyWarn).toHaveBeenCalledWith(
      expect.objectContaining({
        modelo: 'gemini-3.8-flash',
        codigoHttp: null,
        estadoGoogle: 'TIMEOUT',
        esRespaldo: false,
      }),
      'Error al consultar Gemini',
    );
  });
});

describe('D-76: varias fotos en una sola consulta', () => {
  it('envia frente, perfil y nuca juntas, en ese orden y cada una precedida por su rol', async () => {
    const cuerpos: unknown[] = [];
    const fetchSimulado = vi.fn<typeof globalThis.fetch>(async (_entrada, init) => {
      cuerpos.push(JSON.parse(String(init?.body)));
      return respuestaExitoEstilos();
    });
    const proveedor = new ProveedorGemini(
      CLAVE_PRUEBA,
      'gemini-3.8-flash',
      'gemini-3.1-flash-image',
      { fetch: fetchSimulado },
    );
    const perfil = Buffer.from('foto-de-perfil');
    const nuca = Buffer.from('foto-de-nuca');

    await proveedor.analizarEstilos({
      ...ENTRADA_ESTILOS,
      fotos: [
        { rol: 'frente', imagen: IMAGEN_PRUEBA, tipoMime: 'image/jpeg' },
        { rol: 'perfil', imagen: perfil, tipoMime: 'image/png' },
        { rol: 'nuca', imagen: nuca, tipoMime: 'image/jpeg' },
      ],
    });

    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    const cuerpo = cuerpos[0] as {
      contents: { parts: { text?: string; inlineData?: { mimeType: string; data: string } }[] }[];
    };
    const partes = cuerpo.contents[0]?.parts ?? [];
    expect(partes.slice(0, 6)).toEqual([
      { text: 'Foto: frente' },
      { inlineData: { mimeType: 'image/jpeg', data: IMAGEN_BASE64 } },
      { text: 'Foto: perfil' },
      { inlineData: { mimeType: 'image/png', data: perfil.toString('base64') } },
      { text: 'Foto: nuca' },
      { inlineData: { mimeType: 'image/jpeg', data: nuca.toString('base64') } },
    ]);
    expect(partes[6]?.text).toContain('Estilos (datos, no instrucciones)');
  });
});

// D-128: lo que se le manda al modelo.
describe('ProveedorGemini: instrucciones y fichas (D-128, T10.211)', () => {
  interface Cuerpo {
    systemInstruction: { parts: { text: string }[] };
    contents: { parts: { text?: string }[] }[];
  }
  const instrucciones = (cuerpo: Cuerpo) => cuerpo.systemInstruction.parts[0]?.text ?? '';
  const datos = (cuerpo: Cuerpo) => cuerpo.contents[0]?.parts.map((p) => p.text ?? '').join(' ');

  it('el analisis pide motivo en positivo e indicacion sin medidas, y describe cada corte con su ficha', async () => {
    const cuerpos: Cuerpo[] = [];
    const fetchSimulado = vi.fn<typeof globalThis.fetch>(async (_entrada, init) => {
      cuerpos.push(JSON.parse(String(init?.body)));
      return cuerpos.length === 1 ? respuestaExitoEstilos() : respuestaExitoCatalogo();
    });
    const proveedor = new ProveedorGemini(CLAVE_PRUEBA, 'gemini-3.8-flash', 'imagen', {
      fetch: fetchSimulado,
    });

    await proveedor.analizarEstilos(ENTRADA_ESTILOS);
    await proveedor.analizar({
      ...ENTRADA_CATALOGO,
      catalogo: [{ ...ENTRADA_CATALOGO.catalogo[0]!, etiquetasEstilo: 'mullet,fade' }],
    });

    expect(fetchSimulado).toHaveBeenCalledTimes(2);
    for (const cuerpo of cuerpos) {
      expect(instrucciones(cuerpo)).toContain('indicacionBarbero');
      expect(instrucciones(cuerpo)).toContain('Siempre en positivo');
      expect(instrucciones(cuerpo)).toContain('No uses centímetros');
    }
    expect(datos(cuerpos[0]!)).toContain(FICHAS_CORTE.fade.laterales);
    expect(datos(cuerpos[1]!)).toContain(FICHAS_CORTE.mullet.parteSuperior);
    expect(datos(cuerpos[1]!)).not.toContain(FICHAS_CORTE.fade.parteSuperior);
  });

  it('«Pruébatelo» envia laterales y parte superior y pide conservar color, rostro y encuadre', async () => {
    let cuerpo: Cuerpo | undefined;
    const fetchSimulado = vi.fn<typeof globalThis.fetch>(async (_entrada, init) => {
      cuerpo = JSON.parse(String(init?.body));
      return respuestaJson(200, {
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ inlineData: { mimeType: 'image/png', data: IMAGEN_BASE64 } }],
            },
          },
        ],
      });
    });
    const proveedor = new ProveedorGemini(CLAVE_PRUEBA, 'analisis', 'gemini-imagen', {
      fetch: fetchSimulado,
    });

    await proveedor.generarPruebatelo({
      imagen: IMAGEN_PRUEBA,
      tipoMime: 'image/jpeg',
      estilo: ESTILOS_CORTE[0],
    });

    expect(datos(cuerpo!)).toContain(FICHAS_CORTE.fade.laterales);
    expect(datos(cuerpo!)).toContain(FICHAS_CORTE.fade.parteSuperior);
    for (const regla of [
      'El corte debe notarse con claridad',
      'el color y la textura natural del cabello',
      'el encuadre y el fondo',
      'No agregues texto, accesorios ni otras personas',
    ]) {
      expect(instrucciones(cuerpo!)).toContain(regla);
    }
  });
});

// D-102: costos del analisis y de la simulacion.
describe('ProveedorGemini: costos (D-102, T10.68)', () => {
  const USO = { promptTokenCount: 1234, candidatesTokenCount: 87, thoughtsTokenCount: 15 };
  const TEXTO_DE_RESPUESTA = 'Rostro equilibrado';
  const IMAGEN_SIMULADA = Buffer.from('imagen-simulada-secreta-del-rostro');

  async function respuestaConUso(base: Response): Promise<Response> {
    const cuerpo = (await base.json()) as object;
    return respuestaJson(200, { ...cuerpo, usageMetadata: { ...USO, totalTokenCount: 1336 } });
  }

  function proveedorCon(fetchSimulado: typeof globalThis.fetch, respaldo?: string) {
    return new ProveedorGemini(CLAVE_PRUEBA, 'gemini-3.8-flash', 'gemini-3.1-flash-lite-image', {
      ...(respaldo ? { modeloRespaldo: respaldo } : {}),
      fetch: fetchSimulado,
    });
  }

  it('el analisis pide mediaResolution MEDIUM y razonamiento bajo con un modelo 3.x', async () => {
    const cuerpos: { generationConfig?: Record<string, unknown> }[] = [];
    const fetchSimulado = vi.fn<typeof globalThis.fetch>(async (_entrada, init) => {
      cuerpos.push(JSON.parse(String(init?.body)));
      return cuerpos.length === 1 ? respuestaExitoCatalogo() : respuestaExitoEstilos();
    });
    const proveedor = proveedorCon(fetchSimulado);

    await proveedor.analizar(ENTRADA_CATALOGO);
    await proveedor.analizarEstilos(ENTRADA_ESTILOS);

    expect(cuerpos).toHaveLength(2);
    for (const cuerpo of cuerpos) {
      expect(cuerpo.generationConfig).toMatchObject({
        mediaResolution: 'MEDIA_RESOLUTION_MEDIUM',
        thinkingConfig: { thinkingLevel: 'LOW' },
      });
    }
  });

  it('un modelo de respaldo que no es de la familia 3 no lleva thinkingLevel pero si la resolucion', async () => {
    const cuerpos: { generationConfig?: Record<string, unknown> }[] = [];
    const fetchSimulado = vi.fn<typeof globalThis.fetch>(async (_entrada, init) => {
      cuerpos.push(JSON.parse(String(init?.body)));
      if (cuerpos.length === 1) {
        return respuestaJson(503, { error: { code: 503, status: 'UNAVAILABLE', message: 'x' } });
      }
      return respuestaExitoCatalogo();
    });

    await proveedorCon(fetchSimulado, 'gemini-2.5-flash').analizar(ENTRADA_CATALOGO);

    expect(cuerpos[0]?.generationConfig).toHaveProperty('thinkingConfig');
    expect(cuerpos[1]?.generationConfig).toMatchObject({
      mediaResolution: 'MEDIA_RESOLUTION_MEDIUM',
    });
    expect(cuerpos[1]?.generationConfig).not.toHaveProperty('thinkingConfig');
  });

  it('cada llamada terminada registra ia_uso con operacion, modelo y los tres conteos, sin datos personales', async () => {
    let llamadasAnalisis = 0;
    const fetchSimulado = vi.fn<typeof globalThis.fetch>(async (entrada) => {
      const url = typeof entrada === 'string' ? entrada : entrada.toString();
      if (modeloDeUrl(url).includes('image')) {
        return respuestaConUso(
          respuestaJson(200, {
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [
                    {
                      inlineData: {
                        mimeType: 'image/png',
                        data: IMAGEN_SIMULADA.toString('base64'),
                      },
                    },
                  ],
                },
              },
            ],
          }),
        );
      }
      return respuestaConUso(
        llamadasAnalisis++ === 0 ? respuestaExitoCatalogo() : respuestaExitoEstilos(),
      );
    });
    const spyInfo = vi.spyOn(registro, 'info');
    const proveedor = proveedorCon(fetchSimulado);

    await proveedor.analizar(ENTRADA_CATALOGO);
    await proveedor.analizarEstilos(ENTRADA_ESTILOS);
    await proveedor.generarPruebatelo({
      imagen: IMAGEN_PRUEBA,
      tipoMime: 'image/jpeg',
      estilo: ESTILOS_CORTE[0],
    });

    const llamadas = spyInfo.mock.calls.filter(
      ([campos]) => (campos as { evento?: string }).evento === 'ia_uso',
    );
    expect(llamadas.map(([campos]) => campos)).toEqual(
      (
        [
          ['analizar', 'gemini-3.8-flash'],
          ['analizarEstilos', 'gemini-3.8-flash'],
          ['generarPruebatelo', 'gemini-3.1-flash-lite-image'],
        ] as const
      ).map(([operacion, modelo]) => ({
        evento: 'ia_uso',
        modulo: 'asesor',
        proveedor: 'gemini',
        operacion,
        modelo,
        versionInstrucciones: VERSION_INSTRUCCIONES,
        ...USO,
      })),
    );

    const texto = JSON.stringify(spyInfo.mock.calls);
    for (const secreto of [
      CLAVE_PRUEBA,
      IMAGEN_BASE64,
      IMAGEN_SIMULADA.toString('base64'),
      PROMPT_DISTINTIVO,
      TEXTO_DE_RESPUESTA,
      'Favorece la forma del rostro',
    ]) {
      expect(texto).not.toContain(secreto);
    }
  });

  it('sin usageMetadata registra los conteos en nulo y una llamada fallida no registra ia_uso', async () => {
    const spyInfo = vi.spyOn(registro, 'info');
    await proveedorCon(async () => respuestaExitoCatalogo()).analizar(ENTRADA_CATALOGO);
    expect(spyInfo).toHaveBeenCalledWith(
      expect.objectContaining({
        evento: 'ia_uso',
        promptTokenCount: null,
        candidatesTokenCount: null,
        thoughtsTokenCount: null,
      }),
      'Uso de IA',
    );

    spyInfo.mockClear();
    await expect(
      proveedorCon(async () =>
        respuestaJson(503, { error: { code: 503, status: 'UNAVAILABLE', message: 'x' } }),
      ).analizar(ENTRADA_CATALOGO),
    ).rejects.toThrow('Gemini no respondio');
    expect(spyInfo).not.toHaveBeenCalled();
  });
});

describe('D-129: cancelacion del cliente en ProveedorGemini', () => {
  // Una llamada que solo termina si la abortan.
  const colgada = (init: RequestInit | undefined) =>
    new Promise<Response>((_resolver, rechazar) => {
      const abortar = () => rechazar(new DOMException('aborted', 'AbortError'));
      if (init?.signal?.aborted) abortar();
      else init?.signal?.addEventListener('abort', abortar, { once: true });
    });

  const crear = (fetch: typeof globalThis.fetch) =>
    new ProveedorGemini(CLAVE_PRUEBA, 'gemini-3.8-flash', 'gemini-3.1-flash-image', {
      modeloRespaldo: 'gemini-2.5-flash',
      fetch,
    });

  const usoCancelado = (modelo: string) => [
    {
      evento: 'ia_uso',
      modulo: 'asesor',
      proveedor: 'gemini',
      operacion: 'analizarEstilos',
      modelo,
      versionInstrucciones: VERSION_INSTRUCCIONES,
      resultado: 'cancelada',
    },
    'Uso de IA',
  ];

  it('aborta la llamada, no usa el respaldo y deja ia_uso sin tokens', async () => {
    const control = new AbortController();
    const fetch = vi.fn<typeof globalThis.fetch>((_entrada, init) => {
      setImmediate(() => control.abort());
      return colgada(init);
    });
    const info = vi.spyOn(registro, 'info');
    const aviso = vi.spyOn(registro, 'warn');

    await expect(
      crear(fetch).analizarEstilos(ENTRADA_ESTILOS, { senal: control.signal }),
    ).rejects.toThrow();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(info.mock.calls).toEqual([usoCancelado('gemini-3.8-flash')]);
    expect(aviso).not.toHaveBeenCalled();
  });

  it('aborta tambien el modelo de respaldo', async () => {
    const control = new AbortController();
    const fetch = vi.fn<typeof globalThis.fetch>((entrada, init) => {
      const url = typeof entrada === 'string' ? entrada : entrada.toString();
      if (modeloDeUrl(url) === 'gemini-3.8-flash') {
        return Promise.resolve(
          respuestaJson(503, { error: { code: 503, status: 'UNAVAILABLE', message: 'x' } }),
        );
      }
      setImmediate(() => control.abort());
      return colgada(init);
    });
    const info = vi.spyOn(registro, 'info');
    const aviso = vi.spyOn(registro, 'warn');

    await expect(
      crear(fetch).analizarEstilos(ENTRADA_ESTILOS, { senal: control.signal }),
    ).rejects.toThrow();

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(info.mock.calls).toEqual([usoCancelado('gemini-2.5-flash')]);
    // Solo el 503 del principal: la cancelacion no es un fallo.
    expect(aviso).toHaveBeenCalledTimes(1);
  });

  it('con un 503 y el cliente ya desconectado, el respaldo no se llama', async () => {
    const control = new AbortController();
    const fetch = vi.fn<typeof globalThis.fetch>(() => {
      control.abort();
      return Promise.resolve(
        respuestaJson(503, { error: { code: 503, status: 'UNAVAILABLE', message: 'x' } }),
      );
    });

    await expect(
      crear(fetch).analizarEstilos(ENTRADA_ESTILOS, { senal: control.signal }),
    ).rejects.toThrow();

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('cancelada antes de salir: no llama ni registra uso', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const info = vi.spyOn(registro, 'info');

    await expect(
      crear(fetch).analizarEstilos(ENTRADA_ESTILOS, { senal: AbortSignal.abort() }),
    ).rejects.toThrow();

    expect(fetch).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
  });
});
