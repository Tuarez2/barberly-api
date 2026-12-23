// `evaluar:cortes` (D-130): con un doble del proveedor, fotos generadas aqui y una carpeta temporal.
// Nunca llama a Gemini ni usa la base de datos.
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DICCIONARIO } from '../../compartido/fichas-corte/diccionario';
import {
  INSTRUCCIONES_PRUEBATELO,
  pedidoSimulacion,
  VERSION_INSTRUCCIONES,
} from '../../compartido/proveedores-ia/instrucciones-asesor';
import type {
  EntradaAsesorEstilos,
  EntradaPruebatelo,
  ProveedorAsesorEstilo,
  SalidaAsesorEstilos,
} from '../../compartido/proveedores-ia/proveedor';
import { ErrorGemini, ProveedorGemini } from '../../compartido/proveedores-ia/proveedor-gemini';
import { type Dependencias, evaluarCortes } from './evaluar';

const CLAVE = 'AIzaSy-SECRETA-DE-PRUEBA';

let raiz = '';
let lineas: string[] = [];
let png: Buffer;

const salida = () => lineas.join('\n');
const carpetaBase = () => join(raiz, 'resultados');

async function ejecuciones(): Promise<string[]> {
  return readdir(carpetaBase()).catch(() => []);
}

async function carpetaUnica(): Promise<string> {
  const todas = await ejecuciones();
  expect(todas).toHaveLength(1);
  return join(carpetaBase(), todas[0]!);
}

const leer = async (nombre: string) => readFile(join(await carpetaUnica(), nombre), 'utf8');

class Doble implements ProveedorAsesorEstilo {
  readonly simulaciones: EntradaPruebatelo[] = [];
  readonly analisis: EntradaAsesorEstilos[] = [];
  fallos = new Map<string, Error>();
  respuesta: SalidaAsesorEstilos = {
    imagenUtil: true,
    rasgos: { formaRostro: 'ovalado', tipoCabello: 'liso', largoCabello: 'corto' },
    recomendaciones: [{ codigoEstilo: 'edgar', motivo: 'Te da <orden> & "forma".' }],
  };

  analizar(): never {
    throw new Error('La herramienta no usa el analisis de barberia');
  }

  analizarEstilos(entrada: EntradaAsesorEstilos): Promise<SalidaAsesorEstilos> {
    this.analisis.push(entrada);
    return Promise.resolve(this.respuesta);
  }

  generarPruebatelo(entrada: EntradaPruebatelo) {
    this.simulaciones.push(entrada);
    const fallo = this.fallos.get(entrada.estilo.codigo);
    if (fallo) return Promise.reject(fallo);
    return Promise.resolve({ imagen: Buffer.from(png), tipoMime: 'image/png' });
  }
}

let doble: Doble;
let creados = 0;

function dependencias(argv: string[], cambios: Partial<Dependencias> = {}): Dependencias {
  return {
    argv,
    entorno: {},
    configuracion: {
      IA_PROVEEDOR: 'gemini',
      GEMINI_MODELO: 'gemini-analisis',
      GEMINI_MODELO_IMAGEN: 'gemini-imagen',
      IA_TIEMPO_MAXIMO_MS: 15_000,
    },
    carpetaBase: carpetaBase(),
    directorioActual: raiz,
    escribir: (linea) => lineas.push(linea),
    crearProveedor: () => {
      creados += 1;
      return doble;
    },
    ...cambios,
  };
}

const correr = (argv: string[], cambios?: Partial<Dependencias>) =>
  evaluarCortes(dependencias(argv, cambios));

beforeEach(async () => {
  raiz = await mkdtemp(join(tmpdir(), 'evaluacion-'));
  lineas = [];
  creados = 0;
  doble = new Doble();
  const lienzo = { width: 1200, height: 1600, channels: 3 as const, background: '#888888' };
  png = await sharp({ create: { ...lienzo, width: 6, height: 8 } })
    .png()
    .toBuffer();
  const foto = await sharp({ create: lienzo })
    .withExif({ IFD0: { Copyright: 'dato privado' } })
    .jpeg()
    .toBuffer();
  await writeFile(join(raiz, 'frente.jpg'), foto);
  await writeFile(join(raiz, 'lado.jpg'), foto);
});

afterEach(async () => {
  await rm(raiz, { recursive: true, force: true });
});

describe('D-130: evaluar:cortes no llama ni escribe cuando no debe', () => {
  it('sin --confirmar muestra modelo, cortes y llamadas, y no crea el proveedor', async () => {
    const codigo = await correr(['--foto', 'frente.jpg', '--grupo', 'corto', '--analisis']);

    expect(codigo).toBe(0);
    expect(creados).toBe(0);
    expect(await ejecuciones()).toEqual([]);
    expect(salida()).toContain('gemini-imagen');
    expect(salida()).toContain('gemini-analisis, 96 cortes');
    for (const corte of DICCIONARIO.pruebaInicial.corto) expect(salida()).toContain(corte);
    expect(salida()).toContain('Llamadas a Gemini: 7');
    expect(salida()).not.toContain(raiz);
  });

  const negativas: [string, Partial<Dependencias>, string][] = [
    ['en produccion', { entorno: { NODE_ENV: 'production' } }, 'producción'],
    [
      'con el proveedor simulado',
      {
        configuracion: {
          IA_PROVEEDOR: 'simulado',
          GEMINI_MODELO: 'm',
          GEMINI_MODELO_IMAGEN: 'i',
          IA_TIEMPO_MAXIMO_MS: 15_000,
        },
      },
      'IA_PROVEEDOR=gemini',
    ],
  ];

  it.each(negativas)('se niega %s', async (_caso, cambios, mensaje) => {
    const codigo = await correr(
      ['--foto', 'frente.jpg', '--cortes', 'edgar', '--confirmar'],
      cambios,
    );

    expect(codigo).toBe(1);
    expect(salida()).toContain(mensaje);
    expect(creados).toBe(0);
    expect(await ejecuciones()).toEqual([]);
  });

  it('se niega a escribir dentro de un repositorio', async () => {
    await mkdir(join(raiz, '.git'));

    const codigo = await correr(['--foto', 'frente.jpg', '--cortes', 'edgar', '--confirmar']);

    expect(codigo).toBe(1);
    expect(salida()).toContain('dentro de un repositorio');
    expect(creados).toBe(0);
    expect(await ejecuciones()).toEqual([]);
  });

  const trece = DICCIONARIO.cortes
    .filter((c) => c.usoAsesor === 'recomendar')
    .slice(0, 13)
    .map((c) => c.codigo)
    .join(',');

  const malas: [string, string[], string][] = [
    [
      'un razonamiento raro',
      ['--foto', 'frente.jpg', '--cortes', 'edgar', '--razonamiento', 'medio'],
      'minimo o alto',
    ],
    ...['gemini-3.8-flash', '/una/ruta-image', ''].map((modelo): [string, string[], string] => [
      `el modelo de imagen «${modelo}»`,
      ['--foto', 'frente.jpg', '--cortes', 'edgar', `--modelo-imagen=${modelo}`],
      'termina en -image',
    ]),
    ['mas de 12 imagenes', ['--foto', 'frente.jpg', '--cortes', trece], 'Máximo 12'],
    ['un corte de catalogo', ['--foto', 'frente.jpg', '--cortes', 'waves'], 'catálogo'],
    ['un corte que no existe', ['--foto', 'frente.jpg', '--cortes', 'no-existe'], 'no existe'],
    [
      '--cortes y --grupo',
      ['--foto', 'frente.jpg', '--cortes', 'edgar', '--grupo', 'corto'],
      'dos',
    ],
    [
      'un cabello raro',
      ['--foto', 'frente.jpg', '--cortes', 'edgar', '--cabello', 'lacio'],
      'afro',
    ],
    ['un grupo raro', ['--foto', 'frente.jpg', '--grupo', 'enorme'], 'corto, medio o largo'],
    ['nada que hacer', ['--foto', 'frente.jpg'], '--analisis'],
    ['sin foto', ['--cortes', 'edgar'], 'Falta --foto'],
    [
      'una vista inventada',
      ['--foto', 'frente.jpg', '--cortes', 'edgar', '--vista', 'nuca'],
      '--vista',
    ],
    [
      'vista de perfil sin foto de perfil',
      ['--foto', 'frente.jpg', '--cortes', 'edgar', '--vista', 'perfil'],
      'pide --perfil',
    ],
    ['una foto que no esta', ['--foto', 'otra/ruta.jpg', '--cortes', 'edgar'], 'No pude leer'],
    ['una opcion rara', ['--foto', 'frente.jpg', '/una/ruta'], 'desconocida'],
  ];

  it.each(malas)('rechaza %s sin repetir rutas', async (_caso, argv, mensaje) => {
    const codigo = await correr([...argv, '--confirmar']);

    expect(codigo).toBe(1);
    expect(salida()).toContain(mensaje);
    expect(salida()).not.toMatch(/ruta\.jpg|\/una\/ruta/);
    expect(creados).toBe(0);
  });
});

describe('D-130: evaluar:cortes con --confirmar', () => {
  it('genera de uno en uno desde la de frente y deja informe, imagenes y resultados', async () => {
    const codigo = await correr([
      '--foto',
      'frente.jpg',
      '--cortes',
      'edgar, cesar,edgar',
      '--confirmar',
    ]);

    expect(codigo).toBe(0);
    expect(doble.simulaciones.map((s) => s.estilo.codigo)).toEqual(['edgar', 'cesar']);
    const carpeta = await carpetaUnica();
    expect((await readdir(carpeta)).sort()).toEqual([
      'cesar.png',
      'edgar.png',
      'informe.html',
      'original-frente.jpg',
      'resultados.json',
    ]);

    // Como la app (D-133): hasta 1024 px de ancho y sin metadatos; la misma que se envia es la que se guarda.
    const original = await readFile(join(carpeta, 'original-frente.jpg'));
    const metadatos = await sharp(original).metadata();
    expect([metadatos.format, metadatos.width, metadatos.height]).toEqual(['jpeg', 1024, 1365]);
    expect(metadatos.exif).toBeUndefined();

    const informe = await leer('informe.html');
    for (const parte of [
      `diccionario ${DICCIONARIO.version}`,
      `instrucciones ${VERSION_INSTRUCCIONES}`,
      'Foto usada: de frente',
      'src="original-frente.jpg"',
      'src="edgar.png"',
      'Copiar resumen',
      ...DICCIONARIO.evaluacion.criterios,
    ]) {
      expect(informe).toContain(parte);
    }
    expect(informe).not.toMatch(/https?:\/\//);
    expect(informe).not.toContain('base64');

    const json = await leer('resultados.json');
    expect(JSON.parse(json).cortes).toEqual([
      ...['edgar', 'cesar'].map((corte) => ({
        corte,
        foto: 'frente',
        tipoCabello: null,
        duracionMs: expect.any(Number),
        tokens: null,
        error: null,
      })),
    ]);
    for (const texto of [json, informe, salida()]) {
      expect(texto).not.toContain(raiz);
      expect(texto).not.toContain(CLAVE);
    }
  });

  // D-131: edgar se ve de frente y taper de perfil.
  const conPerfil = (extra: string[] = []) =>
    correr([
      '--foto',
      'frente.jpg',
      '--perfil',
      'lado.jpg',
      '--cortes',
      'edgar,taper',
      ...extra,
      '--confirmar',
    ]);
  const fotosUsadas = async () =>
    JSON.parse(await leer('resultados.json')).cortes.map((c: { foto: string }) => c.foto);

  it('con --perfil cada corte usa su vista y el informe lo dice', async () => {
    await conPerfil();

    expect(await fotosUsadas()).toEqual(['frente', 'perfil']);
    expect(await leer('informe.html')).toContain('Foto usada: de perfil');
    expect(await readdir(await carpetaUnica())).toContain('original-perfil.jpg');
  });

  it.each(['frente', 'perfil'])('--vista %s se impone a la de cada corte', async (vista) => {
    await conPerfil(['--vista', vista]);

    expect(await fotosUsadas()).toEqual([vista, vista]);
  });

  it('sin --perfil un corte de perfil sale de la de frente', async () => {
    await correr(['--foto', 'frente.jpg', '--cortes', 'taper', '--confirmar']);

    expect(await fotosUsadas()).toEqual(['frente']);
  });

  it('si una falla sigue con las demas y dice el motivo', async () => {
    doble.fallos.set('edgar', new ErrorGemini('x', 'seguridad'));

    const codigo = await correr(['--foto', 'frente.jpg', '--cortes', 'edgar,cesar', '--confirmar']);

    expect(codigo).toBe(0);
    expect(doble.simulaciones).toHaveLength(2);
    const { cortes } = JSON.parse(await leer('resultados.json'));
    expect(cortes.map((c: { error: string | null }) => c.error)).toEqual([
      'Bloqueado por seguridad',
      null,
    ]);
  });

  it.each([
    ['cuota', 'Cuota agotada (429 RESOURCE_EXHAUSTED)'],
    ['clave', 'Clave no válida o sin permiso (429 RESOURCE_EXHAUSTED)'],
  ] as const)('con %s la tanda se detiene', async (motivo, texto) => {
    doble.fallos.set(
      'edgar',
      new ErrorGemini('x', motivo, { codigoHttp: 429, estadoGoogle: 'RESOURCE_EXHAUSTED' }),
    );

    const codigo = await correr(['--foto', 'frente.jpg', '--cortes', 'edgar,cesar', '--confirmar']);

    expect(codigo).toBe(1);
    expect(doble.simulaciones).toHaveLength(1);
    const { cortes } = JSON.parse(await leer('resultados.json'));
    expect(cortes.map((c: { error: string }) => c.error)).toEqual([
      texto,
      'No se intentó: la tanda se detuvo',
    ]);
  });

  it('un error ajeno no muestra su mensaje, que podria traer una ruta', async () => {
    doble.fallos.set('edgar', new Error('ENOENT /home/alguien/foto.jpg'));

    const codigo = await correr(['--foto', 'frente.jpg', '--cortes', 'edgar', '--confirmar']);

    expect(codigo).toBe(1);
    expect(salida() + (await leer('informe.html'))).not.toContain('/home/alguien');
  });

  it('--analisis hace una sola llamada con los 96 recomendables y escapa lo que diga la IA', async () => {
    const codigo = await correr(['--foto', 'frente.jpg', '--analisis', '--confirmar']);

    expect(codigo).toBe(0);
    expect(doble.analisis).toHaveLength(1);
    expect(doble.analisis[0]?.estilos).toHaveLength(96);
    expect(doble.simulaciones).toHaveLength(0);
    const informe = await leer('informe.html');
    expect(informe).toContain('Te da &lt;orden&gt; &amp; &quot;forma&quot;.');
    expect(informe).not.toContain('<orden>');
    expect(JSON.parse(await leer('resultados.json')).analisis.elegidos).toEqual(['edgar']);
  });

  it('D-134: el informe muestra el corte que ya lleva, cada cambio y lo que la API quitaria', async () => {
    doble.respuesta = {
      ...doble.respuesta,
      corteActual: { laterales: 'muy <cortos>', nuca: 'corta', arriba: 'rizo', frente: 'suelta' },
      recomendaciones: [
        { codigoEstilo: 'edgar', motivo: 'Uno.', cambio: 'grande' },
        { codigoEstilo: 'fade', motivo: 'Dos.', cambio: 'poco' },
        { codigoEstilo: 'edgar', motivo: 'Tres.', cambio: 'claro' },
        { codigoEstilo: 'no-existe', motivo: 'Cuatro.', cambio: 'claro' },
      ],
    };

    expect(await correr(['--foto', 'frente.jpg', '--analisis', '--confirmar'])).toBe(0);

    const informe = await leer('informe.html');
    expect(informe).toContain('<dt>laterales</dt><dd>muy &lt;cortos&gt;</dd>');
    for (const linea of [
      'edgar · cambio: grande · se queda',
      'fade · cambio: poco · la API la quita: cambia poco',
      'edgar · cambio: claro · la API la quita: repetida',
      'no-existe · cambio: claro · la API la quita: no es un corte recomendable',
    ]) {
      expect(informe).toContain(`Candidata ${linea}`);
    }
    const { analisis } = JSON.parse(await leer('resultados.json'));
    expect(analisis.corteActual.nuca).toBe('corta');
    expect(analisis.candidatas[1]).toEqual({ codigo: 'fade', cambio: 'poco', descarte: 'poco' });
    expect(analisis.elegidos).toEqual(['edgar']);
  });

  it('D-134: con 4 candidatas que se notan, el informe dice que la cuarta sobra', async () => {
    doble.respuesta = {
      ...doble.respuesta,
      recomendaciones: ['edgar', 'fade', 'taper', 'crew-cut'].map((codigoEstilo) => ({
        codigoEstilo,
        motivo: 'Te da orden.',
        cambio: 'claro',
      })),
    };

    expect(await correr(['--foto', 'frente.jpg', '--analisis', '--confirmar'])).toBe(0);

    expect(await leer('informe.html')).toContain(
      'Candidata crew-cut · cambio: claro · la API la quita: ya hay 3',
    );
  });

  it('D-134: si la IA no devuelve el corte actual completo, el informe lo dice', async () => {
    expect(await correr(['--foto', 'frente.jpg', '--analisis', '--confirmar'])).toBe(0);

    expect(await leer('informe.html')).toContain('La IA no lo devolvió completo.');
    expect(JSON.parse(await leer('resultados.json')).analisis.corteActual).toBeNull();
  });

  it('--modelo-imagen cambia el modelo solo de esa ejecucion y el informe lo dice', async () => {
    const modelos: string[] = [];
    const crearProveedor: Dependencias['crearProveedor'] = (_alUsar, modeloImagen) => {
      modelos.push(modeloImagen);
      return doble;
    };
    const argv = ['--foto', 'frente.jpg', '--cortes', 'edgar'];

    await correr([...argv, '--modelo-imagen', 'gemini-otro-image-preview'], { crearProveedor });
    expect(salida()).toContain('Imágenes: gemini-otro-image-preview');
    await correr([...argv, '--modelo-imagen', 'gemini-otro-image', '--confirmar'], {
      crearProveedor,
    });

    expect(modelos).toEqual(['gemini-otro-image']);
    expect(await leer('informe.html')).toContain('imagen gemini-otro-image');
    expect(JSON.parse(await leer('resultados.json')).modeloImagen).toBe('gemini-otro-image');
    lineas = [];
    await correr(argv);
    expect(salida()).toContain('Imágenes: gemini-imagen\n');
  });

  it.each([
    ['sin --cabello ni --analisis no usa ninguno', [], null],
    ['con --cabello usa ese', ['--cabello', 'ondulado'], 'ondulado'],
    ['con --analisis usa el que vio el analisis', ['--analisis'], 'liso'],
    ['--cabello manda sobre el analisis', ['--analisis', '--cabello', 'afro'], 'afro'],
  ] as const)('%s, menos en los rapados', async (_caso, extra, tipo) => {
    await correr(['--foto', 'frente.jpg', '--cortes', 'edgar,buzz-cut', ...extra, '--confirmar']);

    expect(doble.simulaciones.map((s) => s.tipoCabello)).toEqual([tipo, null]);
    const { cortes } = JSON.parse(await leer('resultados.json'));
    expect(cortes.map((c: { tipoCabello: string | null }) => c.tipoCabello)).toEqual([tipo, null]);
    expect(await leer('informe.html')).toContain(`cabello: ${tipo ?? 'sin frase'}`);
  });

  it('D-133: una foto menor de 1024 px no se agranda', async () => {
    const lienzo = { width: 600, height: 800, channels: 3 as const, background: '#888888' };
    await writeFile(join(raiz, 'chica.jpg'), await sharp({ create: lienzo }).jpeg().toBuffer());

    await correr(['--foto', 'chica.jpg', '--cortes', 'edgar', '--confirmar']);

    const original = await readFile(join(await carpetaUnica(), 'original-frente.jpg'));
    const { width, height } = await sharp(original).metadata();
    expect([width, height]).toEqual([600, 800]);
  });

  it('D-133: acepta gemini-nano-banana-2.1 como modelo de imagen', async () => {
    const codigo = await correr([
      '--foto',
      'frente.jpg',
      '--cortes',
      'edgar',
      '--modelo-imagen',
      'gemini-nano-banana-2.1',
    ]);

    expect(codigo).toBe(0);
    expect(salida()).toContain('Imágenes: gemini-nano-banana-2.1');
    expect(salida()).toContain('Razonamiento de la imagen: sin pedir');
  });

  // El ProveedorGemini de verdad con un fetch doble: se mira lo que sale hacia Google.
  const conGoogle = (responder: () => Response) => {
    const cuerpos: { generationConfig?: { thinkingConfig?: { thinkingLevel?: string } } }[] = [];
    const fetch = vi.fn<typeof globalThis.fetch>(async (_entrada, init) => {
      cuerpos.push(JSON.parse(String(init?.body)));
      return responder();
    });
    const crearProveedor: Dependencias['crearProveedor'] = (alUsar, modelo, razonamiento) =>
      new ProveedorGemini(CLAVE, 'gemini-analisis', modelo, {
        alUsar,
        fetch,
        razonamientoImagen: razonamiento ?? undefined,
      });
    return { cuerpos, crearProveedor };
  };
  const json = (estado: number, cuerpo: unknown) =>
    new Response(JSON.stringify(cuerpo), {
      status: estado,
      headers: { 'Content-Type': 'application/json' },
    });
  const conImagen = () =>
    json(200, {
      candidates: [
        {
          content: {
            parts: [{ inlineData: { mimeType: 'image/png', data: png.toString('base64') } }],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 700, thoughtsTokenCount: 90 },
    });

  it.each([
    ['sin --razonamiento no lo manda', [], undefined],
    ['con alto manda HIGH', ['--razonamiento', 'alto'], 'HIGH'],
    ['con minimo manda MINIMAL', ['--razonamiento', 'minimo'], 'MINIMAL'],
  ] as const)('D-133: %s', async (_caso, extra, nivel) => {
    const { cuerpos, crearProveedor } = conGoogle(conImagen);

    await correr(['--foto', 'frente.jpg', '--cortes', 'edgar', ...extra, '--confirmar'], {
      crearProveedor,
    });

    expect(cuerpos).toHaveLength(1);
    expect(cuerpos[0]?.generationConfig?.thinkingConfig?.thinkingLevel).toBe(nivel);
    const informe = await leer('informe.html');
    expect(informe).toContain(`Modelo: gemini-imagen · razonamiento: ${extra[1] ?? 'sin pedir'}`);
    expect(informe).toContain('razonamiento 90');
  });

  it('D-133: si Google rechaza el razonamiento, la variante se salta sin fallar', async () => {
    const { cuerpos, crearProveedor } = conGoogle(() =>
      json(400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'secreto' } }),
    );

    const codigo = await correr(
      ['--foto', 'frente.jpg', '--cortes', 'edgar,cesar', '--razonamiento', 'alto', '--confirmar'],
      { crearProveedor },
    );

    expect(codigo).toBe(0);
    expect(cuerpos).toHaveLength(1);
    const { cortes } = JSON.parse(await leer('resultados.json'));
    expect(cortes.map((c: { error: string }) => c.error)).toEqual([
      expect.stringContaining('variante saltada'),
      expect.stringContaining('variante saltada'),
    ]);
    expect(salida()).not.toContain('secreto');
  });

  it('usa el ProveedorGemini, la instruccion y la plantilla de la app', async () => {
    const cuerpos: {
      systemInstruction: { parts: { text: string }[] };
      contents: { parts: { text?: string }[] }[];
    }[] = [];
    const fetch = vi.fn<typeof globalThis.fetch>(async (_entrada, init) => {
      cuerpos.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ inlineData: { mimeType: 'image/png', data: png.toString('base64') } }],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 700, candidatesTokenCount: 1290 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const codigo = await correr(['--foto', 'frente.jpg', '--cortes', 'edgar', '--confirmar'], {
      crearProveedor: (alUsar, modeloImagen) =>
        new ProveedorGemini(CLAVE, 'gemini-analisis', modeloImagen, { alUsar, fetch }),
    });

    expect(codigo).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(cuerpos[0]?.systemInstruction.parts[0]?.text).toBe(INSTRUCCIONES_PRUEBATELO);
    const edgar = DICCIONARIO.cortes.find((c) => c.codigo === 'edgar')!;
    expect(cuerpos[0]?.contents[0]?.parts[1]?.text).toBe(pedidoSimulacion(edgar));
    expect(JSON.parse(await leer('resultados.json')).cortes[0].tokens).toEqual({
      promptTokenCount: 700,
      candidatesTokenCount: 1290,
      thoughtsTokenCount: null,
    });
  });
});
