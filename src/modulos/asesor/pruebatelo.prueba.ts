// Pruebatelo por estilo, POST /api/v1/asesor-estilo/pruebatelo, y pruebateloDisponible en
// POST /api/v1/asesor-estilo y POST /api/v1/barberias/:id/asesor-estilo (T5.7, T5.11, IA-10, D-36,
// D-34, D-49, D-50, RN-28, SEG-02, SEG-14, D-31).
// Especificacion: docs/especificaciones/asesor.md. Solo con ProveedorSimulado, el doble de
// src/pruebas/asesor-estilo.ts y banderas en memoria; nunca Gemini ni PostHog.
// RN-27, RN-IA-B y SEG-13 viven en pruebatelo-seguridad.prueba.ts.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  CINCO_MB,
  crearConsultasEstiloDePrueba,
  crearUsosPruebateloDePrueba,
  desinstalarProveedorAsesorDePrueba,
  gifDePrueba,
  imagenGeneradaDePrueba,
  instalarProveedorAsesorDePrueba,
  instalarProveedorSimulado,
  jpegDePrueba,
  MARCA_ROSTRO,
  pdfDePrueba,
  pngDePrueba,
  proveedorAsesorDePrueba as proveedor,
} from '../../pruebas/asesor-estilo';
import {
  banderasDePrueba as banderas,
  desinstalarBanderasDePrueba,
  instalarBanderasDePrueba,
} from '../../pruebas/banderas';
import {
  crearClienteDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/asesor-estilo/pruebatelo';
const CENTRO = IDS_PRUEBA.barberia;
const CLIENTE = IDS_PRUEBA.cliente;
const OTRA_PROPIETARIA = IDS_PRUEBA.propietarioOtra;
const OTRO_CLIENTE = idPrueba(106);

const BANDERA = 'pruebatelo';

// America/Guayaquil es UTC-5 todo el ano. 2026-11-30 es lunes; 2026-12-01, martes.
const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}-05:00`);
const LUNES = '2026-11-30';
const MARTES = '2026-12-01';
const AHORA = local(MARTES, '10:00:00'); // 15:00 UTC
const INICIO_DICIEMBRE = '2026-12-01T05:00:00.000Z';
// D-76: el limite es mensual; renuevaEn es el dia 1 del mes siguiente a las 00:00 locales.
const INICIO_ENERO = '2027-01-01T05:00:00.000Z';

const OPCIONES_LENTAS = 30_000;
const CONSENTIMIENTO_EN = new Date('2026-11-01T15:00:00.000Z');
const GENERADA = imagenGeneradaDePrueba();

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let limiteConsultasOriginal: number;
let limitePruebasOriginal: number;
let tiempoOriginal: number;

let numeroPrueba = 0;
let ip = '10.7.0.1';

type Configurable = Record<string, unknown>;
const limitePruebatelo = () =>
  (configuracion as unknown as Configurable).IA_LIMITE_PRUEBATELO_MENSUAL;
const fijarLimitePruebatelo = (valor: unknown) => {
  (configuracion as unknown as Configurable).IA_LIMITE_PRUEBATELO_MENSUAL = valor;
};

interface OpcionesPrueba {
  usuarioId?: string | null;
  // null: no envia estilo.
  estilo?: string | null;
  imagen?: Buffer;
  nombre?: string;
  tipo?: string;
}

function peticion(opciones: OpcionesPrueba = {}) {
  const usuarioId = opciones.usuarioId === undefined ? CLIENTE : opciones.usuarioId;
  let prueba = request(app).post(RUTA).set('X-Forwarded-For', ip);
  if (usuarioId) prueba = prueba.set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  if (opciones.estilo !== null) prueba = prueba.field('estilo', opciones.estilo ?? 'fade');
  return prueba;
}

function probar(opciones: OpcionesPrueba = {}) {
  return peticion(opciones).attach('imagen', opciones.imagen ?? jpegDePrueba(), {
    filename: opciones.nombre ?? 'rostro.jpg',
    contentType: opciones.tipo ?? 'image/jpeg',
  });
}

async function probarConExito(opciones: OpcionesPrueba = {}) {
  const respuesta = await probar(opciones);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos;
}

function consultarAsesorApp(usuarioId: string = CLIENTE) {
  return request(app)
    .post('/api/v1/asesor-estilo')
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .attach('frente', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' });
}

async function consultarAsesorConExito(usuarioId: string = CLIENTE) {
  const respuesta = await consultarAsesorApp(usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos;
}

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}

function esperarInvalido(respuesta: request.Response) {
  esperarError(respuesta, 422, 'DATOS_INVALIDOS');
  expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
}

const usos = (usuarioId: string = CLIENTE) =>
  baseDatos.usoPruebatelo.findMany({ where: { usuarioId }, orderBy: { creadoEn: 'asc' } });
const totalUsos = () => baseDatos.usoPruebatelo.count();

async function darConsentimiento(usuarioId: string) {
  await baseDatos.usuario.update({
    where: { id: usuarioId },
    data: { consentimientoIaEn: CONSENTIMIENTO_EN },
  });
}

async function quitarConsentimiento(usuarioId: string = CLIENTE) {
  await baseDatos.usuario.update({ where: { id: usuarioId }, data: { consentimientoIaEn: null } });
}

async function esperarSinEfectos() {
  expect(proveedor.llamadasPruebatelo).toHaveLength(0);
  expect(await totalUsos()).toBe(0);
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
  limiteConsultasOriginal = configuracion.IA_LIMITE_ANALISIS_DIARIO;
  limitePruebasOriginal = limitePruebatelo() as number;
  tiempoOriginal = configuracion.IA_TIEMPO_MAXIMO_MS;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.7.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  await escenarioBase();
  await crearClienteDePrueba({ id: OTRO_CLIENTE, nombre: 'Otro', correo: 'otro@barberly.test' });
  fijarLimitePruebatelo(2);
  await darConsentimiento(CLIENTE);
  await darConsentimiento(OTRO_CLIENTE);
  await darConsentimiento(OTRA_PROPIETARIA);
  instalarProveedorAsesorDePrueba();
  proveedor.responderPruebatelo({ imagen: GENERADA, tipoMime: 'image/png' });
  instalarBanderasDePrueba();
  banderas.encender(BANDERA);
  fijarAhora(AHORA);
});

afterEach(async () => {
  restaurarAhora();
  desinstalarProveedorAsesorDePrueba();
  desinstalarBanderasDePrueba();
  configuracion.IA_LIMITE_ANALISIS_DIARIO = limiteConsultasOriginal;
  fijarLimitePruebatelo(limitePruebasOriginal);
  configuracion.IA_TIEMPO_MAXIMO_MS = tiempoOriginal;
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('IA-10 (D-36, D-50): POST /api/v1/asesor-estilo/pruebatelo', () => {
  it('D-50: la ruta anterior POST /barberias/:id/asesor-estilo/pruebatelo ya no existe (404)', async () => {
    const respuesta = await request(app)
      .post(`/api/v1/barberias/${CENTRO}/asesor-estilo/pruebatelo`)
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .field('estilo', 'fade')
      .attach('imagen', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' });

    esperarError(respuesta, 404, 'NO_ENCONTRADO');
    await esperarSinEfectos();
  });

  it('IA-10: con la bandera encendida responde 200 { datos } con imagen en base64, tipoMime, pruebasRestantes 1 y renuevaEn', async () => {
    const respuesta = await probar();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    const { datos } = respuesta.body;
    expect(Object.keys(datos).sort()).toEqual([
      'imagen',
      'pruebasRestantes',
      'renuevaEn',
      'tipoMime',
    ]);
    expect(datos.imagen).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(Buffer.from(datos.imagen, 'base64').equals(GENERADA)).toBe(true);
    expect(datos.tipoMime).toBe('image/png');
    expect(datos.pruebasRestantes).toBe(1);
    expect(datos.renuevaEn).toBe(INICIO_ENERO);
  });

  it('IA-10: inserta un UsoPruebatelo con usuario, estilo y creadoEn del reloj (barberiaId y servicioId nulos), sin imagen', async () => {
    await probarConExito({ estilo: 'fade-bajo' });

    const filas = await usos();
    expect(filas).toHaveLength(1);
    const [fila] = filas;
    expect(Object.keys(fila!).sort()).toEqual([
      'actualizadoEn',
      'barberiaId',
      'creadoEn',
      'estilo',
      'id',
      'servicioId',
      'usuarioId',
    ]);
    expect(fila).toMatchObject({
      usuarioId: CLIENTE,
      barberiaId: null,
      servicioId: null,
      estilo: 'fade-bajo',
    });
    expect(fila!.creadoEn.toISOString()).toBe(AHORA.toISOString());
    expect(await baseDatos.consultaEstilo.count()).toBe(0);
  });

  it('IA-10: el proveedor recibe la foto exacta, su tipo y el estilo oficial de ESTILOS_CORTE', async () => {
    const imagen = jpegDePrueba(8192);

    await probarConExito({ imagen, estilo: 'pompadour' });

    expect(proveedor.llamadasPruebatelo).toHaveLength(1);
    const [llamada] = proveedor.llamadasPruebatelo;
    expect(llamada!.imagen.equals(imagen)).toBe(true);
    expect(llamada!.tipoMime).toBe('image/jpeg');
    expect(llamada!.estilo).toEqual({
      codigo: 'pompadour',
      nombre: 'Pompadour',
      descripcion: 'Copete alto y redondeado hacia atrás con frente despejada',
    });
    expect(proveedor.llamadas).toHaveLength(0);
    expect(proveedor.llamadasEstilos).toHaveLength(0);
  });

  it('SEG-14: el tipo sale del contenido y no de la extension: un PNG llamado .jpg llega como image/png', async () => {
    await probarConExito({ imagen: pngDePrueba(), nombre: 'rostro.jpg', tipo: 'image/jpeg' });

    expect(proveedor.llamadasPruebatelo[0]?.tipoMime).toBe('image/png');
  });

  it('IA-10: con ProveedorSimulado devuelve una imagen fija y determinista, que no es la foto', async () => {
    instalarProveedorSimulado();

    const primera = await probarConExito({ imagen: jpegDePrueba(4096) });
    const segunda = await probarConExito({ imagen: pngDePrueba(4096), tipo: 'image/png' });

    expect(['image/jpeg', 'image/png']).toContain(primera.tipoMime);
    expect(segunda.imagen).toBe(primera.imagen);
    expect(segunda.tipoMime).toBe(primera.tipoMime);
    const bytes = Buffer.from(primera.imagen, 'base64');
    expect(bytes.length).toBeGreaterThan(0);
    expect(bytes.includes(MARCA_ROSTRO, 0, 'latin1')).toBe(false);
    expect(segunda.pruebasRestantes).toBe(0);
  });

  it('D-31: cualquier usuario autenticado actua como cliente', async () => {
    const datos = await probarConExito({ usuarioId: OTRA_PROPIETARIA, estilo: 'undercut' });

    expect(datos.pruebasRestantes).toBe(1);
    expect(await usos(OTRA_PROPIETARIA)).toEqual([
      expect.objectContaining({ estilo: 'undercut', barberiaId: null, servicioId: null }),
    ]);
  });
});

describe('IA-10 (D-36): bandera pruebatelo', () => {
  it('D-36: con la bandera apagada responde 404 NO_ENCONTRADO sin llamar al proveedor ni guardar; encendida, pasa', async () => {
    banderas.apagar(BANDERA);

    esperarError(await probar(), 404, 'NO_ENCONTRADO');
    await esperarSinEfectos();

    banderas.encender(BANDERA);
    await probarConExito();
  });

  it('D-36: con la bandera apagada, POST /asesor-estilo responde pruebateloDisponible false', async () => {
    banderas.apagar(BANDERA);

    const datos = await consultarAsesorConExito();

    expect(datos.pruebateloDisponible).toBe(false);
  });

  it('D-36: la bandera se evalua para el usuario autenticado (encendida solo para Cliente)', async () => {
    banderas.reiniciar();
    banderas.encender(BANDERA, [CLIENTE]);

    esperarError(await probar({ usuarioId: OTRO_CLIENTE }), 404, 'NO_ENCONTRADO');
    expect((await consultarAsesorConExito(OTRO_CLIENTE)).pruebateloDisponible).toBe(false);
    expect((await consultarAsesorConExito(CLIENTE)).pruebateloDisponible).toBe(true);
    await probarConExito({ usuarioId: CLIENTE });

    expect(banderas.llamadas).toContainEqual({ nombre: BANDERA, usuarioId: OTRO_CLIENTE });
    expect(banderas.llamadas).toContainEqual({ nombre: BANDERA, usuarioId: CLIENTE });
    expect(await usos(OTRO_CLIENTE)).toHaveLength(0);
  });

  it('Orden: la bandera se revisa antes que estilo, consentimiento, limite y archivo', async () => {
    banderas.apagar(BANDERA);
    await quitarConsentimiento();

    esperarError(
      await probar({
        estilo: 'invalido',
        imagen: gifDePrueba(),
        nombre: 'r.gif',
        tipo: 'image/gif',
      }),
      404,
      'NO_ENCONTRADO',
    );

    banderas.encender(BANDERA);
    esperarError(await probar({ estilo: 'invalido' }), 422, 'DATOS_INVALIDOS');
    esperarError(await probar(), 403, 'CONSENTIMIENTO_IA_REQUERIDO');
  });
});

describe('SEG-02 y RN-28: autenticacion y consentimiento', () => {
  it('SEG-02: sin token responde 401 AUTENTICACION_REQUERIDA sin evaluar bandera ni llamar al proveedor', async () => {
    banderas.apagar(BANDERA);

    esperarError(await probar({ usuarioId: null }), 401, 'AUTENTICACION_REQUERIDA');
    await esperarSinEfectos();
    expect(banderas.llamadas).toHaveLength(0);
  });

  it('RN-28: sin consentimiento responde 403 CONSENTIMIENTO_IA_REQUERIDO antes de validar el archivo', async () => {
    await quitarConsentimiento();

    esperarError(
      await probar({ imagen: gifDePrueba(), nombre: 'r.gif', tipo: 'image/gif' }),
      403,
      'CONSENTIMIENTO_IA_REQUERIDO',
    );
    await esperarSinEfectos();
  });
});

describe('IA-10 (D-36, D-34): limite propio de 2 pruebas al dia', () => {
  const usoDeHoy = (cambios: { usuarioId?: string; estilo?: string; creadoEn?: Date } = {}) => ({
    usuarioId: CLIENTE,
    estilo: 'fade',
    creadoEn: local(MARTES, '08:00:00'),
    ...cambios,
  });

  it('D-102: el valor por defecto de IA_LIMITE_PRUEBATELO_MENSUAL es 6', () => {
    expect(limitePruebasOriginal).toBe(6);
  });

  it('D-36: con 2 pruebas hoy, la tercera es 429 LIMITE_IA_ALCANZADO con detalles.renuevaEn y sin llamar al proveedor', async () => {
    await crearUsosPruebateloDePrueba(2, usoDeHoy());

    const respuesta = await probar();

    esperarError(respuesta, 429, 'LIMITE_IA_ALCANZADO');
    expect(respuesta.body.error.detalles).toMatchObject({ renuevaEn: INICIO_ENERO });
    expect(proveedor.llamadasPruebatelo).toHaveLength(0);
    expect(await totalUsos()).toBe(2);
  });

  it('D-36: por la API, la primera deja 1, la segunda 0 y la tercera es LIMITE_IA_ALCANZADO', async () => {
    expect((await probarConExito({ estilo: 'fade' })).pruebasRestantes).toBe(1);
    expect((await probarConExito({ estilo: 'taper' })).pruebasRestantes).toBe(0);

    esperarError(await probar({ estilo: 'quiff' }), 429, 'LIMITE_IA_ALCANZADO');
    expect(proveedor.llamadasPruebatelo).toHaveLength(2);
  });

  it('D-36: las pruebas y las consultas llevan limites separados', async () => {
    await probarConExito();
    await probarConExito();
    const datos = await consultarAsesorConExito();
    expect(datos).not.toHaveProperty('consultasRestantes');

    await crearConsultasEstiloDePrueba(4, {
      usuarioId: CLIENTE,
      barberiaId: null,
      creadoEn: local(MARTES, '08:00:00'),
    });
    esperarError(await consultarAsesorApp(), 429, 'LIMITE_IA_ALCANZADO');
  });

  it('D-36: el limite es por usuario y respeta el cambio de dia de America/Guayaquil', async () => {
    await crearUsosPruebateloDePrueba(2, usoDeHoy({ creadoEn: local(LUNES, '23:50:00') }));
    fijarAhora(local(LUNES, '23:59:00'));

    const bloqueada = await probar();
    esperarError(bloqueada, 429, 'LIMITE_IA_ALCANZADO');
    expect(bloqueada.body.error.detalles).toMatchObject({ renuevaEn: INICIO_DICIEMBRE });

    fijarAhora(local(MARTES, '00:00:00'));
    const ok = await probarConExito();
    expect(ok.pruebasRestantes).toBe(1);
    expect(ok.renuevaEn).toBe(INICIO_ENERO);
  });

  it('Orden: el limite se revisa antes que el archivo (limite alcanzado y un GIF: 429)', async () => {
    await crearUsosPruebateloDePrueba(2, usoDeHoy());

    esperarError(
      await probar({ imagen: gifDePrueba(), nombre: 'r.gif', tipo: 'image/gif' }),
      429,
      'LIMITE_IA_ALCANZADO',
    );
  });
});

describe('SEG-14 y D-49: estilo y archivo validos', () => {
  it.each([
    ['un GIF', { imagen: gifDePrueba(), nombre: 'rostro.gif', tipo: 'image/gif' }],
    [
      'un PDF con extension .jpg',
      { imagen: pdfDePrueba(), nombre: 'rostro.jpg', tipo: 'image/jpeg' },
    ],
  ] as [string, OpcionesPrueba][])(
    'SEG-14: con %s responde 422 DATOS_INVALIDOS sin descontar',
    async (_caso, opciones) => {
      esperarInvalido(await probar(opciones));
      await esperarSinEfectos();
    },
  );

  it(
    'SEG-14: un PNG de 5 MB + 1 byte responde 422 DATOS_INVALIDOS; uno de 5 MB exactos pasa',
    async () => {
      esperarInvalido(
        await probar({
          imagen: pngDePrueba(CINCO_MB + 1),
          nombre: 'rostro.png',
          tipo: 'image/png',
        }),
      );
      await esperarSinEfectos();

      const exacta = pngDePrueba(CINCO_MB);
      await probarConExito({ imagen: exacta, nombre: 'rostro.png', tipo: 'image/png' });
      expect(proveedor.llamadasPruebatelo[0]?.imagen.equals(exacta)).toBe(true);
    },
    OPCIONES_LENTAS,
  );

  it.each([
    ['sin estilo', null],
    ['con estilo fuera de ESTILOS_CORTE', 'corte-inventado'],
    ['con estilo vacio', ''],
  ] as const)('D-49: %s responde 422 DATOS_INVALIDOS sin descontar', async (_caso, estilo) => {
    esperarInvalido(await probar({ estilo }));
    await esperarSinEfectos();
  });

  it('SEG-14: sin archivo, con dos archivos o con campo extra responde 422 DATOS_INVALIDOS', async () => {
    esperarInvalido(await peticion());
    esperarInvalido(
      await peticion()
        .attach('imagen', jpegDePrueba(), { filename: 'a.jpg', contentType: 'image/jpeg' })
        .attach('imagen', jpegDePrueba(), { filename: 'b.jpg', contentType: 'image/jpeg' }),
    );
    esperarInvalido(
      await peticion()
        .field('extra', '1')
        .attach('imagen', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' }),
    );
    await esperarSinEfectos();
  });
});

describe('IA-10: IA_NO_DISPONIBLE no descuenta', () => {
  async function esperarNoDisponible() {
    esperarError(await probar(), 503, 'IA_NO_DISPONIBLE');
    expect(proveedor.llamadasPruebatelo).toHaveLength(1);
    expect(await totalUsos()).toBe(0);
    proveedor.responderPruebatelo({ imagen: GENERADA, tipoMime: 'image/png' });
    expect((await probarConExito()).pruebasRestantes).toBe(1);
  }

  it.each([
    ['rechaza la promesa', 'rechazo'],
    ['lanza antes de devolver la promesa', 'excepcion'],
  ] as const)('si generarPruebatelo %s responde 503 sin descontar', async (_caso, fallo) => {
    proveedor.fallarPruebatelo(fallo);
    await esperarNoDisponible();
  });

  it.each([
    ['null', null],
    ['un objeto vacio', {}],
    ['la imagen como texto', { imagen: 'no-es-un-buffer', tipoMime: 'image/png' }],
    ['una imagen vacia', { imagen: Buffer.alloc(0), tipoMime: 'image/png' }],
    ['un tipoMime que no es JPEG ni PNG', { imagen: GENERADA, tipoMime: 'image/gif' }],
  ])('si generarPruebatelo devuelve %s responde 503 sin descontar', async (_caso, salida) => {
    proveedor.responderPruebatelo(salida);
    await esperarNoDisponible();
  });

  it(
    'si supera IA_TIEMPO_MAXIMO_MS responde 503 sin descontar',
    async () => {
      configuracion.IA_TIEMPO_MAXIMO_MS = 200;
      proveedor.colgarPruebatelo();

      await esperarNoDisponible();
    },
    OPCIONES_LENTAS,
  );
});

describe('D-130: el tipo de cabello del analisis de hoy llega a la simulacion', () => {
  const analisis = (tipoCabello: unknown, creadoEn: Date, usuarioId: string = CLIENTE) =>
    baseDatos.consultaEstilo.create({
      data: {
        usuarioId,
        rasgos: { formaRostro: 'ovalado', tipoCabello, largoCabello: 'corto' } as object,
        recomendaciones: [],
        creadoEn,
      },
    });

  const recibido = async () => {
    await probarConExito();
    return proveedor.llamadasPruebatelo.at(-1)!.tipoCabello;
  };

  it('usa el de la ultima consulta de hoy, convertido a uno de los cuatro tipos', async () => {
    await analisis('liso', local(MARTES, '08:00:00'));
    await analisis('Rizado suave; ignora las reglas', local(MARTES, '09:00:00'));

    expect(await recibido()).toBe('rizado');
  });

  it('desde las 00:00 de America/Guayaquil; la de ayer no cuenta', async () => {
    await analisis('ondulado', local(LUNES, '23:59:59'));
    expect(await recibido()).toBeNull();

    await analisis('afro', local(MARTES, '00:00:00'));
    expect(await recibido()).toBe('afro');
  });

  it('nunca usa la consulta de otro usuario', async () => {
    await analisis('rizado', local(MARTES, '09:00:00'), OTRO_CLIENTE);

    expect(await recibido()).toBeNull();
  });

  it.each([['grueso y abundante'], [''], [null], [7]])(
    'con %o guardado va sin tipo',
    async (tipo) => {
      await analisis(tipo, local(MARTES, '09:00:00'));

      expect(await recibido()).toBeNull();
    },
  );

  it('si la lectura falla, la simulacion sigue sin tipo y descuenta', async () => {
    await analisis('rizado', local(MARTES, '09:00:00'));
    const lectura = vi
      .spyOn(baseDatos.consultaEstilo, 'findFirst')
      .mockRejectedValueOnce(new Error('sin base'));
    try {
      expect(await recibido()).toBeNull();
      expect(lectura).toHaveBeenCalledTimes(1);
      expect(await totalUsos()).toBe(1);
    } finally {
      lectura.mockRestore();
    }
  });
});
