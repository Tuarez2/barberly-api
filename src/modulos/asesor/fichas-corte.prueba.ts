// Tu corte ideal (D-128, T10.211): las fichas de los 18 estilos, «Dile a tu barbero» cuando la IA
// no responde bien, mantenimiento y peinado, consultas anteriores y limites en el perfil. Solo con
// el doble de src/pruebas/asesor-estilo.ts y ProveedorSimulado; nunca Gemini.
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { ESTILOS_CORTE, MAXIMO_INDICACION_BARBERO } from '../../compartido/contrato';
import { cortePorCodigo, DICCIONARIO } from '../../compartido/fichas-corte/diccionario';
import { FICHAS_CORTE } from '../../compartido/fichas-corte/fichas';
import { indicacionSegura } from '../../compartido/fichas-corte/indicacion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearConsultaEstiloDePrueba,
  desinstalarProveedorAsesorDePrueba,
  instalarProveedorAsesorDePrueba,
  instalarProveedorSimulado,
  jpegDePrueba,
  proveedorAsesorDePrueba as proveedor,
  RASGOS_PRUEBA,
} from '../../pruebas/asesor-estilo';
import {
  banderasDePrueba as banderas,
  desinstalarBanderasDePrueba,
  instalarBanderasDePrueba,
} from '../../pruebas/banderas';
import { escenarioBase, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const CENTRO = IDS_PRUEBA.barberia;
const CLIENTE = IDS_PRUEBA.cliente;
const AHORA = new Date('2026-12-01T10:00:00-05:00');

const sesion = () => cabeceraDePrueba(tokenDePrueba(CLIENTE));
const consultarApp = () =>
  request(app)
    .post('/api/v1/asesor-estilo')
    .set(sesion())
    .attach('frente', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' });
const consultarBarberia = () =>
  request(app)
    .post(`/api/v1/barberias/${CENTRO}/asesor-estilo`)
    .set(sesion())
    .attach('frente', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' });

const salidaEstilos = (recomendacion: Record<string, unknown>) => ({
  imagenUtil: true,
  rasgos: { ...RASGOS_PRUEBA },
  recomendaciones: [{ codigoEstilo: 'taper', motivo: 'Te da orden.', ...recomendacion }],
});
const salidaServicios = (servicioIds: string[], extra: Record<string, unknown> = {}) => ({
  imagenUtil: true,
  rasgos: { ...RASGOS_PRUEBA },
  recomendaciones: servicioIds.map((servicioId) => ({
    servicioId,
    motivo: 'Te da orden.',
    ...extra,
  })),
});

const VALIDA = 'Degradado suave sobre la oreja y arriba con textura, acabado mate.';

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  await baseDatos.usuario.update({
    where: { id: CLIENTE },
    data: { consentimientoIaEn: new Date('2026-11-01T15:00:00.000Z') },
  });
  instalarProveedorAsesorDePrueba();
  instalarBanderasDePrueba();
  banderas.encender('pruebatelo');
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
  desinstalarProveedorAsesorDePrueba();
  desinstalarBanderasDePrueba();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('D-128, D-131: fichas de los cortes recomendables', () => {
  const recomendables = ESTILOS_CORTE.filter((estilo) => estilo.recomendable);

  it('cada recomendable tiene mantenimiento, peinado e indicacion base sin medidas', () => {
    expect(Object.keys(FICHAS_CORTE).sort()).toEqual(recomendables.map((e) => e.codigo).sort());
    for (const { codigo } of recomendables) {
      const ficha = FICHAS_CORTE[codigo]!;
      expect(ficha.semanasMantenimiento, codigo).toBeGreaterThan(0);
      expect(ficha.minutosPeinado, codigo).toBeGreaterThan(0);
      // La base pasa el mismo filtro que la de la IA.
      expect(indicacionSegura(ficha.indicacionBase, MAXIMO_INDICACION_BARBERO), codigo).toBe(
        ficha.indicacionBase,
      );
      // D-130: ningun texto propio; todo sale del diccionario.
      const corte = cortePorCodigo(codigo);
      expect(ficha.indicacionBase, codigo).toBe(corte?.indicacionBarbero);
      expect(ficha.semanasMantenimiento, codigo).toBe(corte?.mantenimientoSemanas);
      expect(ficha.minutosPeinado, codigo).toBe(corte?.peinadoMinutos);
    }
  });
});

describe('D-131: los cortes de catalogo no salen del asesor', () => {
  const catalogo = DICCIONARIO.cortes.filter((corte) => corte.usoAsesor === 'catalogo');

  it('el analisis descarta los de catalogo aunque la IA los proponga', async () => {
    expect(catalogo).toHaveLength(15);
    proveedor.responder({
      imagenUtil: true,
      rasgos: { ...RASGOS_PRUEBA },
      recomendaciones: [...catalogo.slice(-3).map((corte) => corte.codigo), 'taper'].map(
        (codigo) => ({ codigoEstilo: codigo, motivo: 'Te da orden.' }),
      ),
    });

    const respuesta = await consultarApp();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const codigos = respuesta.body.datos.recomendaciones.map(
      (r: { estilo: { codigo: string } }) => r.estilo.codigo,
    );
    expect(codigos).toEqual(['taper']);
  });

  it('«Pruebatelo» no acepta un corte de catalogo', async () => {
    const prueba = await request(app)
      .post('/api/v1/asesor-estilo/pruebatelo')
      .set(sesion())
      .field('estilo', 'waves')
      .attach('imagen', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' });

    expect(prueba.status, JSON.stringify(prueba.body)).toBe(422);
    expect(prueba.body.error.codigo).toBe('DATOS_INVALIDOS');
    expect(proveedor.llamadasPruebatelo).toHaveLength(0);
  });
});

describe('D-128: indicacionBarbero no es de fiar', () => {
  const casos: [string, unknown][] = [
    ['falta', undefined],
    ['no es texto', 42],
    ['esta vacia', '   '],
    ['pasa de 160 caracteres', 'Arriba largo y ordenado. '.repeat(7)],
    ['trae centimetros', 'Deja dos centímetros arriba.'],
    ['trae milimetros', 'Laterales a pocos milímetros.'],
    ['trae una cifra', 'Laterales al 2 y arriba largo.'],
    ['trae un numero de maquina escrito', 'Laterales con la máquina del dos.'],
    ['dice «al cero»', 'Nuca al cero y arriba largo.'],
    ['mide en dedos', 'Arriba dos dedos de largo.'],
  ];

  it.each(casos)('si %s, el analisis responde 200 con la indicacion base', async (_caso, valor) => {
    proveedor.responder(salidaEstilos({ indicacionBarbero: valor }));

    const respuesta = await consultarApp();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.datos.recomendaciones[0].indicacionBarbero).toBe(
      FICHAS_CORTE.taper!.indicacionBase,
    );
    expect(proveedor.llamadasEstilos).toHaveLength(1);
  });

  it('una respuesta completa conserva la de la IA, con los datos de la ficha y una sola llamada', async () => {
    proveedor.responder(salidaEstilos({ indicacionBarbero: VALIDA }));

    const respuesta = await consultarApp();

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.recomendaciones[0]).toMatchObject({
      motivo: 'Te da orden.',
      indicacionBarbero: VALIDA,
      semanasMantenimiento: 3,
      minutosPeinado: 3,
    });
    expect(proveedor.llamadasEstilos).toHaveLength(1);
    expect(proveedor.llamadas).toHaveLength(0);
    expect(proveedor.llamadasPruebatelo).toHaveLength(0);
    const consulta = await baseDatos.consultaEstilo.findUniqueOrThrow({
      where: { id: respuesta.body.datos.consultaId },
    });
    expect(consulta.recomendaciones).toEqual([
      { codigoEstilo: 'taper', motivo: 'Te da orden.', indicacionBarbero: VALIDA },
    ]);
  });
});

describe('D-128, D-131: sin cortes ofrecidos manda la primera etiqueta recomendable', () => {
  const ETIQUETADO = '10000000-0000-4000-8000-000000000e01';
  const SIN_ETIQUETA = '10000000-0000-4000-8000-000000000e02';

  beforeEach(async () => {
    // Los servicios del escenario no marcan nada: ningun corte se ofrece (los de abajo no tienen
    // barbero).
    await baseDatos.servicio.updateMany({ data: { etiquetasEstilo: [] } });
    const base = { barberiaId: CENTRO, precio: '10.00', duracionMinutos: 30 };
    await baseDatos.servicio.create({
      data: { ...base, id: ETIQUETADO, nombre: 'Degradado', etiquetasEstilo: ['mullet', 'fade'] },
    });
    await baseDatos.servicio.create({
      data: { ...base, id: SIN_ETIQUETA, nombre: 'Corte libre', etiquetasEstilo: [] },
    });
  });

  it('con etiqueta usa su ficha; sin etiqueta, mantenimiento, peinado e indicacion son nulos', async () => {
    proveedor.responder(salidaServicios([ETIQUETADO, SIN_ETIQUETA]));

    const respuesta = await consultarBarberia();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const [conEtiqueta, sinEtiqueta] = respuesta.body.datos.recomendaciones;
    expect(conEtiqueta).toMatchObject({
      indicacionBarbero: FICHAS_CORTE.mullet!.indicacionBase,
      semanasMantenimiento: FICHAS_CORTE.mullet!.semanasMantenimiento,
      minutosPeinado: FICHAS_CORTE.mullet!.minutosPeinado,
    });
    expect(sinEtiqueta).toMatchObject({
      indicacionBarbero: null,
      semanasMantenimiento: null,
      minutosPeinado: null,
    });
  });

  it('sin etiqueta conserva una indicacion valida de la IA', async () => {
    proveedor.responder(salidaServicios([SIN_ETIQUETA], { indicacionBarbero: VALIDA }));

    const respuesta = await consultarBarberia();

    expect(respuesta.body.datos.recomendaciones[0]).toMatchObject({
      indicacionBarbero: VALIDA,
      semanasMantenimiento: null,
      minutosPeinado: null,
    });
  });
});

describe('D-128: consultas guardadas antes', () => {
  it('una consulta sin indicacionBarbero sigue vinculada y legible', async () => {
    const antigua = await crearConsultaEstiloDePrueba({
      usuarioId: CLIENTE,
      creadoEn: new Date('2026-11-20T15:00:00.000Z'),
      recomendaciones: [{ codigoEstilo: 'fade', motivo: 'Texto de antes' }],
    });

    const leida = await baseDatos.consultaEstilo.findUniqueOrThrow({ where: { id: antigua.id } });

    expect(leida.recomendaciones).toEqual([{ codigoEstilo: 'fade', motivo: 'Texto de antes' }]);
    // El tope diario la sigue contando como cualquier otra, sin leer su contenido.
    expect((await consultarApp()).status).toBe(200);
  });
});

describe('D-128: proveedor simulado', () => {
  it('da textos distintos por estilo y sin «Análisis simulado»', async () => {
    instalarProveedorSimulado();

    const respuesta = await consultarApp();

    const { rasgos, recomendaciones } = respuesta.body.datos;
    expect(rasgos.notas).toBeNull();
    expect(new Set(recomendaciones.map((r: { motivo: string }) => r.motivo)).size).toBe(3);
    expect(JSON.stringify(respuesta.body)).not.toContain('Análisis simulado');
  });

  it('«Pruébatelo» devuelve un PNG vertical 3:4, nunca la foto recibida (RN-27)', async () => {
    instalarProveedorSimulado();
    const foto = jpegDePrueba();

    const respuesta = await request(app)
      .post('/api/v1/asesor-estilo/pruebatelo')
      .set(sesion())
      .field('estilo', 'fade')
      .attach('imagen', foto, { filename: 'rostro.jpg', contentType: 'image/jpeg' });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const imagen = Buffer.from(respuesta.body.datos.imagen, 'base64');
    expect(respuesta.body.datos.tipoMime).toBe('image/png');
    // Ancho y alto en el trozo IHDR del PNG.
    expect([imagen.readUInt32BE(16), imagen.readUInt32BE(20)]).toEqual([360, 480]);
    expect(imagen.equals(foto)).toBe(false);
  });
});

describe('D-128: limites en GET /usuarios/yo', () => {
  it('devuelve los limites configurados', async () => {
    const respuesta = await request(app).get('/api/v1/usuarios/yo').set(sesion());

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.limitesIa).toEqual({
      analisisDiarios: configuracion.IA_LIMITE_ANALISIS_DIARIO,
      simulacionesMensuales: configuracion.IA_LIMITE_PRUEBATELO_MENSUAL,
    });
  });
});

describe('D-128: la indicación de la IA no es de fiar', () => {
  it.each([
    'Lados del dos y arriba con textura.',
    'Deja un par de dedos arriba.',
    `Arriba con textura ${'\ud83d'}`,
  ])('se descarta «%s»', (texto) => {
    expect(indicacionSegura(texto, MAXIMO_INDICACION_BARBERO)).toBeNull();
  });

  it('«con los dedos» y un emoji completo sí pasan', () => {
    const texto = 'Acabado mate con los dedos 💈';

    expect(indicacionSegura(texto, MAXIMO_INDICACION_BARBERO)).toBe(texto);
  });
});
