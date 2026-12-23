// Asesor de estilo, POST /api/v1/barberias/:id/asesor-estilo (T5.3, IA-03, IA-04, IA-07, RN-28 a
// RN-30, RN-IA-A, RN-IA-C, SEG-02, SEG-14, PO-11, PO-12, CU-16 A3/A4, D-31, D-33, D-34).
// Especificacion: docs/especificaciones/asesor.md (Modelo, Contratos, Criterios). Solo con
// ProveedorSimulado y el doble de src/pruebas/asesor-estilo.ts; nunca Gemini.
// RN-27, SEG-13 y PO-14 (imagen fuera de logs, base y disco) viven en recomendar-seguridad.prueba.ts.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import type { CodigoEstiloCorte } from '../../compartido/contrato';
import { FICHAS_CORTE } from '../../compartido/fichas-corte/fichas';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  CINCO_MB,
  crearConsultasEstiloDePrueba,
  desinstalarProveedorAsesorDePrueba,
  gifDePrueba,
  instalarProveedorAsesorDePrueba,
  instalarProveedorSimulado,
  jpegDePrueba,
  motivoDePrueba,
  pdfDePrueba,
  pngDePrueba,
  proveedorAsesorDePrueba as proveedor,
  RASGOS_PRUEBA,
  salidaDePrueba,
  UN_MB,
} from '../../pruebas/asesor-estilo';
import { desinstalarBanderasDePrueba, instalarBanderasDePrueba } from '../../pruebas/banderas';
import {
  crearBarberoDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CORTE = IDS_PRUEBA.servicioCorte; // Centro, 8.00, 30 min
const BARBA = IDS_PRUEBA.servicioBarba; // Centro, 5.00, 30 min
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro: Corte y Barba
const CLIENTE = IDS_PRUEBA.cliente;
const OTRA_PROPIETARIA = IDS_PRUEBA.propietarioOtra;

// Servicios extra de Centro (activos salvo INACTIVO).
const DEGRADADO = idPrueba(404);
const AFEITADO = idPrueba(405);
const CEJAS = idPrueba(406);
const INACTIVO = idPrueba(407);
const INEXISTENTE = idPrueba(499);

// America/Guayaquil es UTC-5 todo el ano. 2026-11-30 es lunes; 2026-12-01, martes.
const GUAYAQUIL = '-05:00';
const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}${GUAYAQUIL}`);
const LUNES = '2026-11-30';
const MARTES = '2026-12-01';
const AHORA = local(MARTES, '10:00:00'); // 15:00 UTC
// D-76, D-102: renuevaEn de las respuestas es el dia 1 del mes siguiente a las 00:00 locales (de las
// simulaciones); el tope diario de analisis renueva a la proxima medianoche local.
const INICIO_ENERO = '2027-01-01T05:00:00.000Z';
const SIGUIENTE_DIA = '2026-12-02T05:00:00.000Z';
const INICIO_DICIEMBRE = '2026-12-01T05:00:00.000Z';

const OPCIONES_LENTAS = 30_000; // ms por caso: archivos de 5 MB y esperas del tiempo maximo

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let limiteOriginal: number;
let tiempoOriginal: number;

// Cada prueba sale de una IP distinta para no llegar al limite global de app.ts.
let numeroPrueba = 0;
let ip = '10.9.0.1';

function ruta(barberiaId: string = CENTRO) {
  return `/api/v1/barberias/${barberiaId}/asesor-estilo`;
}

function peticion(barberiaId: string = CENTRO, usuarioId: string | null = CLIENTE) {
  const prueba = request(app).post(ruta(barberiaId)).set('X-Forwarded-For', ip);
  return usuarioId ? prueba.set(cabeceraDePrueba(tokenDePrueba(usuarioId))) : prueba;
}

interface OpcionesConsulta {
  barberiaId?: string;
  usuarioId?: string | null;
  imagen?: Buffer;
  nombre?: string;
  tipo?: string;
}

function consultar(opciones: OpcionesConsulta = {}) {
  return peticion(
    opciones.barberiaId,
    opciones.usuarioId === undefined ? CLIENTE : opciones.usuarioId,
  ).attach('frente', opciones.imagen ?? jpegDePrueba(), {
    filename: opciones.nombre ?? 'rostro.jpg',
    contentType: opciones.tipo ?? 'image/jpeg',
  });
}

// supertest no envia hasta que se pide el resultado: esto la arranca ya.
function arrancar(opciones: OpcionesConsulta = {}): Promise<request.Response> {
  return consultar(opciones).then((respuesta) => respuesta);
}

// Exige 200 primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function consultarConExito(opciones: OpcionesConsulta = {}) {
  const respuesta = await consultar(opciones);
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

// D-128: lo guardado lleva la indicacion base cuando la IA no manda la suya.
const guardada = (servicioId: string, motivo: string, estilo: CodigoEstiloCorte) => ({
  servicioId,
  motivo,
  indicacionBarbero: FICHAS_CORTE[estilo]!.indicacionBase,
});

const consultasDe = (usuarioId: string = CLIENTE) =>
  baseDatos.consultaEstilo.findMany({ where: { usuarioId }, orderBy: { creadoEn: 'asc' } });
const totalConsultas = () => baseDatos.consultaEstilo.count();

async function darConsentimiento(usuarioId: string) {
  await baseDatos.usuario.update({
    where: { id: usuarioId },
    data: { consentimientoIaEn: new Date('2026-11-01T15:00:00.000Z') },
  });
}

// Centro con 5 servicios activos (Corte, Barba, Degradado, Afeitado, Cejas) y uno inactivo.
async function completarCatalogoCentro() {
  const extra = [
    { id: DEGRADADO, nombre: 'Degradado', precio: '10.00', duracionMinutos: 45, activo: true },
    { id: AFEITADO, nombre: 'Afeitado', precio: '6.50', duracionMinutos: 30, activo: true },
    { id: CEJAS, nombre: 'Cejas', precio: '3.00', duracionMinutos: 15, activo: true },
    { id: INACTIVO, nombre: 'Tinte', precio: '12.00', duracionMinutos: 60, activo: false },
  ];
  for (const servicio of extra) {
    await baseDatos.servicio.create({ data: { ...servicio, barberiaId: CENTRO } });
  }
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
  limiteOriginal = configuracion.IA_LIMITE_ANALISIS_DIARIO;
  tiempoOriginal = configuracion.IA_TIEMPO_MAXIMO_MS;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.9.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  await escenarioBase();
  await completarCatalogoCentro();
  await darConsentimiento(CLIENTE);
  instalarProveedorAsesorDePrueba();
  instalarBanderasDePrueba(); // pruebatelo apagada (D-36)
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
  desinstalarProveedorAsesorDePrueba();
  desinstalarBanderasDePrueba();
  configuracion.IA_LIMITE_ANALISIS_DIARIO = limiteOriginal;
  configuracion.IA_TIEMPO_MAXIMO_MS = tiempoOriginal;
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('HU-IA-01, IA-03, IA-04: POST /api/v1/barberias/:id/asesor-estilo', () => {
  it('PO-11: con consentimiento, ProveedorSimulado, 5 servicios activos y un JPEG de 1 MB responde 200 con 1 a 3 recomendaciones de esa barberia y una ConsultaEstilo', async () => {
    instalarProveedorSimulado();

    const datos = await consultarConExito({ imagen: jpegDePrueba(UN_MB) });

    const deCentro = [CORTE, BARBA, DEGRADADO, AFEITADO, CEJAS];
    expect(datos.sinCoincidencias).toBe(false);
    expect(datos.recomendaciones.length).toBeGreaterThanOrEqual(1);
    expect(datos.recomendaciones.length).toBeLessThanOrEqual(3);
    for (const recomendacion of datos.recomendaciones) {
      expect(deCentro).toContain(recomendacion.servicio.id);
      expect(recomendacion.motivo).toEqual(expect.any(String));
    }
    expect(Object.keys(datos.rasgos).sort()).toEqual([
      'formaRostro',
      'largoCabello',
      'notas',
      'tipoCabello',
    ]);
    expect(datos.rasgos).toMatchObject({
      formaRostro: expect.any(String),
      tipoCabello: expect.any(String),
      largoCabello: expect.any(String),
    });
    expect(datos.rasgos.notas === null || typeof datos.rasgos.notas === 'string').toBe(true);

    const consultas = await baseDatos.consultaEstilo.findMany();
    expect(consultas).toHaveLength(1);
    expect(consultas[0]).toMatchObject({
      id: datos.consultaId,
      usuarioId: CLIENTE,
      barberiaId: CENTRO,
      citaId: null,
    });
    expect(
      (consultas[0]?.recomendaciones as { servicioId: string }[]).map((r) => r.servicioId),
    ).toEqual(datos.recomendaciones.map((r: { servicio: { id: string } }) => r.servicio.id));
  });

  it('IA-03, IA-04: responde la forma exacta { datos } con rasgos, servicio (precio en texto, duracion entera), motivo, barberos, consultasRestantes, renuevaEn y pruebateloDisponible (false con la bandera apagada, D-36)', async () => {
    proveedor.responder(salidaDePrueba([CORTE]));

    const respuesta = await consultar();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body).toEqual({
      datos: {
        consultaId: expect.any(String),
        rasgos: { ...RASGOS_PRUEBA },
        sinCoincidencias: false,
        recomendaciones: [
          {
            servicio: {
              id: CORTE,
              nombre: 'Corte clasico',
              descripcion: null,
              precio: '8.00',
              duracionMinutos: 30,
              etiquetasEstilo: ['side-part', 'crew-cut', 'taper'],
            },
            motivo: motivoDePrueba(0),
            indicacionBarbero: FICHAS_CORTE['side-part']!.indicacionBase,
            semanasMantenimiento: FICHAS_CORTE['side-part']!.semanasMantenimiento,
            minutosPeinado: FICHAS_CORTE['side-part']!.minutosPeinado,
            barberos: [{ id: CARLOS, nombreVisible: 'Carlos', urlFoto: null }],
          },
        ],
        pruebasRestantes: 6,
        renuevaEn: INICIO_ENERO,
        pruebateloDisponible: false,
      },
    });
  });

  it('IA-03: guarda en ConsultaEstilo los rasgos, [{ servicioId, motivo }], citaId nulo y creadoEn con la hora del reloj', async () => {
    proveedor.responder(salidaDePrueba([BARBA, CORTE]));

    const datos = await consultarConExito();

    const fila = await baseDatos.consultaEstilo.findUniqueOrThrow({
      where: { id: datos.consultaId },
    });
    expect(fila.usuarioId).toBe(CLIENTE);
    expect(fila.barberiaId).toBe(CENTRO);
    expect(fila.citaId).toBeNull();
    expect(fila.creadoEn.toISOString()).toBe(AHORA.toISOString());
    expect(fila.rasgos).toEqual({ ...RASGOS_PRUEBA });
    expect(fila.recomendaciones).toEqual([
      guardada(BARBA, motivoDePrueba(0), 'fade'),
      guardada(CORTE, motivoDePrueba(1), 'side-part'),
    ]);
  });

  it('IA-03: el proveedor recibe la imagen exacta, su tipo y solo el catalogo activo de esa barberia', async () => {
    const imagen = jpegDePrueba(20_000);

    await consultarConExito({ imagen });

    expect(proveedor.llamadas).toHaveLength(1);
    const [llamada] = proveedor.llamadas;
    expect(llamada?.tipoMime).toBe('image/jpeg');
    expect(llamada?.imagen.equals(imagen)).toBe(true);
    const ids = (llamada?.catalogo ?? []).map((servicio) => servicio.id).sort();
    expect(ids).toEqual([CORTE, BARBA, DEGRADADO, AFEITADO, CEJAS].sort());
    expect(ids).not.toContain(INACTIVO);
    expect(ids).not.toContain(CORTE_NORTE);
    expect(llamada?.catalogo.find((servicio) => servicio.id === CORTE)).toMatchObject({
      id: CORTE,
      nombre: 'Corte clasico',
      etiquetasEstilo: 'side-part,crew-cut,taper',
    });
  });

  it(
    'SEG-14: un PNG de 5 MB exactos pasa y el proveedor lo recibe como image/png',
    async () => {
      const imagen = pngDePrueba(CINCO_MB);
      expect(imagen.length).toBe(CINCO_MB);

      await consultarConExito({ imagen, nombre: 'rostro.png', tipo: 'image/png' });

      expect(proveedor.llamadas[0]?.tipoMime).toBe('image/png');
      expect(proveedor.llamadas[0]?.imagen.length).toBe(CINCO_MB);
    },
    OPCIONES_LENTAS,
  );

  it('SEG-14: el tipo sale del contenido y no de la extension: un PNG llamado .jpg llega como image/png', async () => {
    await consultarConExito({ imagen: pngDePrueba(), nombre: 'rostro.jpg', tipo: 'image/jpeg' });

    expect(proveedor.llamadas[0]?.tipoMime).toBe('image/png');
  });

  it('D-31: cualquier usuario autenticado actua como cliente (la propietaria de otra barberia consulta en Centro)', async () => {
    await darConsentimiento(OTRA_PROPIETARIA);

    const datos = await consultarConExito({ usuarioId: OTRA_PROPIETARIA });

    const fila = await baseDatos.consultaEstilo.findUniqueOrThrow({
      where: { id: datos.consultaId },
    });
    expect(fila.usuarioId).toBe(OTRA_PROPIETARIA);
    expect(fila.barberiaId).toBe(CENTRO);
  });
});

describe('RN-30: solo servicios activos de la barberia elegida, maximo 3', () => {
  it('RN-30: de un inexistente, uno inactivo, uno de otra barberia y uno valido solo sale el valido', async () => {
    proveedor.responder(salidaDePrueba([INEXISTENTE, INACTIVO, CORTE_NORTE, BARBA]));

    const datos = await consultarConExito();

    expect(datos.sinCoincidencias).toBe(false);
    expect(datos.recomendaciones.map((r: { servicio: { id: string } }) => r.servicio.id)).toEqual([
      BARBA,
    ]);
    expect(datos.recomendaciones[0].motivo).toBe(motivoDePrueba(3));
    const [fila] = await consultasDe();
    expect(fila?.recomendaciones).toEqual([guardada(BARBA, motivoDePrueba(3), 'fade')]);
  });

  it('RN-30, RN-IA-A: si ninguno es valido, sinCoincidencias es true, la lista va vacia y la consulta se guarda y descuenta', async () => {
    proveedor.responder(salidaDePrueba([INEXISTENTE, INACTIVO, CORTE_NORTE]));

    const datos = await consultarConExito();

    expect(datos.sinCoincidencias).toBe(true);
    expect(datos.recomendaciones).toEqual([]);
    expect(datos).not.toHaveProperty('consultasRestantes');
    const consultas = await consultasDe();
    expect(consultas).toHaveLength(1);
    expect(consultas[0]?.id).toBe(datos.consultaId);
    expect(consultas[0]?.recomendaciones).toEqual([]);
  });

  it('RN-30: si el proveedor no recomienda nada, sinCoincidencias es true y la consulta se guarda', async () => {
    proveedor.responder(salidaDePrueba([]));

    const datos = await consultarConExito();

    expect(datos.sinCoincidencias).toBe(true);
    expect(datos.recomendaciones).toEqual([]);
    expect(await consultasDe()).toHaveLength(1);
  });

  it('RN-30: descarta repetidos y recorta a 3 conservando el orden del proveedor', async () => {
    proveedor.responder(salidaDePrueba([DEGRADADO, DEGRADADO, CORTE, AFEITADO, CEJAS, BARBA]));

    const datos = await consultarConExito();

    expect(datos.recomendaciones.map((r: { servicio: { id: string } }) => r.servicio.id)).toEqual([
      DEGRADADO,
      CORTE,
      AFEITADO,
    ]);
    const [fila] = await consultasDe();
    expect((fila?.recomendaciones as { servicioId: string }[]).map((r) => r.servicioId)).toEqual([
      DEGRADADO,
      CORTE,
      AFEITADO,
    ]);
  });

  it('RN-30, T5.13: recorta un motivo de 200 caracteres a 120 en el ultimo espacio con "…" en la respuesta y en la base', async () => {
    const largo =
      'Este corte clasico estiliza tus facciones ovaladas y controla el volumen lateral de tu cabello ondulado para que sea muy comodo de peinar todos los dias con un acabado prolijo, natural y duradero hoy.';
    expect(largo).toHaveLength(200);
    const esperado =
      'Este corte clasico estiliza tus facciones ovaladas y controla el volumen lateral de tu cabello ondulado para que sea…';
    proveedor.responder(
      salidaDePrueba([], { recomendaciones: [{ servicioId: CORTE, motivo: largo }] }),
    );

    const datos = await consultarConExito();

    expect(datos.recomendaciones[0].motivo.length).toBeLessThanOrEqual(120);
    expect(datos.recomendaciones[0].motivo).toBe(esperado);
    const [fila] = await consultasDe();
    expect(fila?.recomendaciones).toEqual([guardada(CORTE, esperado, 'side-part')]);
  });

  it('RN-30, SEG-02: en Norte, un servicio de Centro no se recomienda y el catalogo enviado es solo el de Norte', async () => {
    proveedor.responder(salidaDePrueba([CORTE, CORTE_NORTE]));

    const datos = await consultarConExito({ barberiaId: NORTE });

    expect(datos.recomendaciones.map((r: { servicio: { id: string } }) => r.servicio.id)).toEqual([
      CORTE_NORTE,
    ]);
    expect(datos.recomendaciones[0].barberos).toEqual([
      { id: IDS_PRUEBA.perfilBarberoOtra, nombreVisible: 'Andres', urlFoto: null },
    ]);
    expect(proveedor.llamadas[0]?.catalogo.map((servicio) => servicio.id)).toEqual([CORTE_NORTE]);
    const [fila] = await consultasDe();
    expect(fila?.barberiaId).toBe(NORTE);
  });
});

describe('IA-04, D-33: barberos que ofrecen el servicio recomendado', () => {
  it('IA-04: con dos barberos ACTIVO, uno con Usuario inactivo, uno INACTIVO y uno que no lo ofrece, solo salen los dos ACTIVO', async () => {
    const usuarios = {
      luis: idPrueba(110),
      pedro: idPrueba(111),
      mario: idPrueba(112),
      diego: idPrueba(113),
    };
    const perfiles = {
      luis: idPrueba(310),
      pedro: idPrueba(311),
      mario: idPrueba(312),
      diego: idPrueba(313),
    };
    await crearUsuarioDePrueba({ id: usuarios.luis, nombre: 'Luis', correo: 'luis@barberly.test' });
    await crearUsuarioDePrueba({
      id: usuarios.pedro,
      nombre: 'Pedro',
      correo: 'pedro@barberly.test',
      activo: false,
    });
    await crearUsuarioDePrueba({
      id: usuarios.mario,
      nombre: 'Mario',
      correo: 'mario@barberly.test',
    });
    await crearUsuarioDePrueba({
      id: usuarios.diego,
      nombre: 'Diego',
      correo: 'diego@barberly.test',
    });
    await crearBarberoDePrueba({
      usuarioId: usuarios.luis,
      barberiaId: CENTRO,
      perfilId: perfiles.luis,
      nombreVisible: 'Luis',
      servicioIds: [CORTE],
    });
    await crearBarberoDePrueba({
      usuarioId: usuarios.pedro,
      barberiaId: CENTRO,
      perfilId: perfiles.pedro,
      nombreVisible: 'Pedro',
      servicioIds: [CORTE],
    });
    const { membresia: membresiaMario } = await crearBarberoDePrueba({
      usuarioId: usuarios.mario,
      barberiaId: CENTRO,
      perfilId: perfiles.mario,
      nombreVisible: 'Mario',
      servicioIds: [CORTE],
    });
    await baseDatos.membresia.update({
      where: { id: membresiaMario.id },
      data: { estado: 'INACTIVO' },
    });
    await crearBarberoDePrueba({
      usuarioId: usuarios.diego,
      barberiaId: CENTRO,
      perfilId: perfiles.diego,
      nombreVisible: 'Diego',
      servicioIds: [BARBA],
    });
    const claveFoto = `barberos/${perfiles.luis}/foto-${idPrueba(777)}.jpg`;
    await baseDatos.perfilBarbero.update({
      where: { id: perfiles.luis },
      data: { archivoFoto: claveFoto },
    });
    proveedor.responder(salidaDePrueba([CORTE]));

    const datos = await consultarConExito();

    const [recomendacion] = datos.recomendaciones;
    expect(recomendacion.servicio).toMatchObject({
      id: CORTE,
      precio: '8.00',
      duracionMinutos: 30,
    });
    const barberos = [...recomendacion.barberos].sort((a: { id: string }, b: { id: string }) =>
      a.id.localeCompare(b.id),
    );
    expect(barberos).toEqual([
      { id: CARLOS, nombreVisible: 'Carlos', urlFoto: null },
      { id: perfiles.luis, nombreVisible: 'Luis', urlFoto: expect.any(String) },
    ]);
    expect(barberos[1].urlFoto).not.toBe(claveFoto);
  });

  it('IA-04: precio con dos decimales en texto y duracion entera para cada servicio', async () => {
    proveedor.responder(salidaDePrueba([AFEITADO, DEGRADADO]));

    const datos = await consultarConExito();

    expect(datos.recomendaciones.map((r: { servicio: unknown }) => r.servicio)).toEqual([
      {
        id: AFEITADO,
        nombre: 'Afeitado',
        descripcion: null,
        precio: '6.50',
        duracionMinutos: 30,
        etiquetasEstilo: [],
      },
      {
        id: DEGRADADO,
        nombre: 'Degradado',
        descripcion: null,
        precio: '10.00',
        duracionMinutos: 45,
        etiquetasEstilo: [],
      },
    ]);
    // Nadie ofrece Afeitado ni Degradado.
    expect(datos.recomendaciones[0].barberos).toEqual([]);
  });
});

describe('IA-01, RN-28: consentimiento', () => {
  it('RN-28: sin consentimiento responde 403 CONSENTIMIENTO_IA_REQUERIDO sin llamar al proveedor ni guardar', async () => {
    await baseDatos.usuario.update({ where: { id: CLIENTE }, data: { consentimientoIaEn: null } });

    esperarError(await consultar(), 403, 'CONSENTIMIENTO_IA_REQUERIDO');

    expect(proveedor.llamadas).toHaveLength(0);
    expect(await totalConsultas()).toBe(0);
  });

  it('IA-01, RN-28: tras PUT true pasa; tras PUT false consentimientoIaEn es null y vuelve el 403', async () => {
    await baseDatos.usuario.update({ where: { id: CLIENTE }, data: { consentimientoIaEn: null } });
    const cambiar = (consentimiento: boolean) =>
      request(app)
        .put('/api/v1/usuarios/yo/consentimiento-ia')
        .set('X-Forwarded-For', ip)
        .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
        .send({ consentimiento });

    esperarError(await consultar(), 403, 'CONSENTIMIENTO_IA_REQUERIDO');
    expect((await cambiar(true)).status).toBe(200);
    await consultarConExito();
    const retiro = await cambiar(false);
    expect(retiro.body).toEqual({ datos: { consentimientoIaEn: null } });
    esperarError(await consultar(), 403, 'CONSENTIMIENTO_IA_REQUERIDO');

    expect(proveedor.llamadas).toHaveLength(1);
    expect(await totalConsultas()).toBe(1);
  });

  it('Orden: el consentimiento se revisa antes que el archivo (sin consentimiento y con un GIF: 403)', async () => {
    await baseDatos.usuario.update({ where: { id: CLIENTE }, data: { consentimientoIaEn: null } });

    esperarError(
      await consultar({ imagen: gifDePrueba(), nombre: 'rostro.gif', tipo: 'image/gif' }),
      403,
      'CONSENTIMIENTO_IA_REQUERIDO',
    );
  });
});

describe('PO-12, RN-29, IA-07: limite diario por usuario', () => {
  const hoy = (usuarioId: string = CLIENTE, barberiaId: string = CENTRO) => ({
    usuarioId,
    barberiaId,
    creadoEn: local(MARTES, '08:00:00'),
  });

  it('RN-29: los valores por defecto son 5 consultas al dia y 15 s de tiempo maximo', () => {
    expect(limiteOriginal).toBe(5);
    expect(tiempoOriginal).toBe(15_000);
  });

  it('PO-12: con 5 consultas guardadas hoy, la sexta es 429 LIMITE_IA_ALCANZADO con detalles.renuevaEn y sin llamar al proveedor', async () => {
    await crearConsultasEstiloDePrueba(5, hoy());

    const respuesta = await consultar();

    esperarError(respuesta, 429, 'LIMITE_IA_ALCANZADO');
    expect(respuesta.body.error.detalles).toEqual({ renuevaEn: SIGUIENTE_DIA });
    expect(proveedor.llamadas).toHaveLength(0);
    expect(await totalConsultas()).toBe(5);
  });

  it('RN-29: con 4 consultas hoy, la quinta (justo en el tope) pasa', async () => {
    await crearConsultasEstiloDePrueba(4, hoy());

    const datos = await consultarConExito();

    expect(datos).not.toHaveProperty('consultasRestantes');
    expect(datos.renuevaEn).toBe(INICIO_ENERO);
  });

  it('RN-29: con IA_LIMITE_ANALISIS_DIARIO 2 y 2 consultas hoy, la tercera es LIMITE_IA_ALCANZADO', async () => {
    configuracion.IA_LIMITE_ANALISIS_DIARIO = 2;
    await crearConsultasEstiloDePrueba(2, hoy());

    esperarError(await consultar(), 429, 'LIMITE_IA_ALCANZADO');
    expect(proveedor.llamadas).toHaveLength(0);
  });

  it('RN-29: el limite suma todas las barberias (3 en Centro y 2 en Norte bloquean en las dos)', async () => {
    await crearConsultasEstiloDePrueba(3, hoy(CLIENTE, CENTRO));
    await crearConsultasEstiloDePrueba(2, hoy(CLIENTE, NORTE));

    esperarError(await consultar({ barberiaId: CENTRO }), 429, 'LIMITE_IA_ALCANZADO');
    esperarError(await consultar({ barberiaId: NORTE }), 429, 'LIMITE_IA_ALCANZADO');
    expect(proveedor.llamadas).toHaveLength(0);
  });

  it('RN-29: el limite es por usuario: las 5 consultas de otro usuario no cuentan', async () => {
    await crearConsultasEstiloDePrueba(5, hoy(OTRA_PROPIETARIA, CENTRO));

    const datos = await consultarConExito();

    expect(datos).not.toHaveProperty('consultasRestantes');
  });

  it('IA-07, D-102: con 2 consultas hoy y tope 5, la tercera responde 200 sin contador de consultas', async () => {
    await crearConsultasEstiloDePrueba(2, hoy());

    const datos = await consultarConExito();

    expect(datos).not.toHaveProperty('consultasRestantes');
    expect(datos.renuevaEn).toBe(INICIO_ENERO);
  });

  it('RN-29, RN-IA-A: con limite 2 por la API, IMAGEN_NO_VALIDA no descuenta y la tercera consulta terminada se rechaza', async () => {
    configuracion.IA_LIMITE_ANALISIS_DIARIO = 2;

    const primera = await consultarConExito();
    proveedor.responder(salidaDePrueba([CORTE], { imagenUtil: false }));
    esperarError(await consultar(), 422, 'IMAGEN_NO_VALIDA');
    proveedor.simular();
    const segunda = await consultarConExito();
    const tercera = await consultar();

    expect(primera).not.toHaveProperty('consultasRestantes');
    expect(segunda).not.toHaveProperty('consultasRestantes');
    esperarError(tercera, 429, 'LIMITE_IA_ALCANZADO');
    expect(tercera.body.error.detalles.renuevaEn).toBe(SIGUIENTE_DIA);
    expect(await totalConsultas()).toBe(2);
    expect(proveedor.llamadas).toHaveLength(3);
  });

  it('Orden: el limite se revisa antes que el archivo (limite alcanzado y un GIF: 429)', async () => {
    await crearConsultasEstiloDePrueba(5, hoy());

    esperarError(
      await consultar({ imagen: gifDePrueba(), nombre: 'rostro.gif', tipo: 'image/gif' }),
      429,
      'LIMITE_IA_ALCANZADO',
    );
  });

  // Carrera del conteo (revisor-seguridad, T5.3): B cuenta mientras A esta en el proveedor (aun ve
  // 4) y reserva la consulta en curso cuando A ya la solto. El espia solo retiene la respuesta del
  // primer conteo de B hasta que A termina: reproduce la latencia entre contar y reservar sin tocar
  // produccion. Si el conteo va despues de reservar (o se repite), B no pasa.
  it('RN-29, RN-IA-C: con 4 consultas hoy, una sexta que cuenta mientras la quinta esta en el proveedor y reserva al terminar no pasa del limite', async () => {
    await crearConsultasEstiloDePrueba(4, hoy());
    proveedor.pausar();
    const primera = arrancar();
    await proveedor.esperarLlamadas(1);

    let avisarContado = () => undefined as void;
    const contado = new Promise<void>((resolver) => {
      avisarContado = resolver;
    });
    let soltarConteo = () => undefined as void;
    const conteoRetenido = new Promise<void>((resolver) => {
      soltarConteo = resolver;
    });
    const contarOriginal = baseDatos.consultaEstilo.count.bind(baseDatos.consultaEstilo);
    let retenido = false;
    const espia = vi.spyOn(baseDatos.consultaEstilo, 'count').mockImplementation((async (
      ...argumentos: Parameters<typeof contarOriginal>
    ) => {
      const valor = await contarOriginal(...argumentos);
      if (!retenido && argumentos[0]?.where?.usuarioId === CLIENTE) {
        retenido = true;
        avisarContado();
        await conteoRetenido;
      }
      return valor;
    }) as never);

    try {
      const segunda = arrancar();
      // B ya conto (o, si la implementacion reserva antes de contar, ya respondio).
      await Promise.race([contado, segunda, new Promise((r) => setTimeout(r, 1_000))]);
      proveedor.liberar();
      const terminada = await primera;
      soltarConteo();
      const respuesta = await segunda;
      espia.mockRestore();

      expect(terminada.status, JSON.stringify(terminada.body)).toBe(200);
      expect(terminada.body.datos).not.toHaveProperty('consultasRestantes');
      expect(
        ['LIMITE_IA_ALCANZADO', 'DEMASIADAS_SOLICITUDES'],
        `la sexta respondio ${respuesta.status} ${JSON.stringify(respuesta.body)}`,
      ).toContain(respuesta.body.error?.codigo);
      expect(respuesta.status).toBe(429);
      if (respuesta.body.error.codigo === 'LIMITE_IA_ALCANZADO') {
        expect(respuesta.body.error.detalles).toEqual({ renuevaEn: SIGUIENTE_DIA });
      }
      expect(proveedor.llamadas).toHaveLength(1);
      expect(await totalConsultas()).toBe(5);
    } finally {
      soltarConteo();
      espia.mockRestore();
    }
  });
});

describe('RN-29 (D-34): el dia es el de America/Guayaquil', () => {
  const lunesA = (hora: string) => ({
    usuarioId: CLIENTE,
    barberiaId: CENTRO,
    creadoEn: local(LUNES, hora),
  });

  it('D-34: con 5 consultas el lunes a las 23:50, a las 23:59 es LIMITE_IA_ALCANZADO con renuevaEn martes 00:00 local (05:00 UTC); a las 00:00 del martes pasa', async () => {
    await crearConsultasEstiloDePrueba(5, lunesA('23:50:00'));
    fijarAhora(local(LUNES, '23:59:00'));

    const bloqueada = await consultar();
    fijarAhora(local(MARTES, '00:00:00'));
    const renovada = await consultar();

    esperarError(bloqueada, 429, 'LIMITE_IA_ALCANZADO');
    expect(bloqueada.body.error.detalles).toEqual({ renuevaEn: INICIO_DICIEMBRE });
    expect(renovada.status, JSON.stringify(renovada.body)).toBe(200);
    expect(renovada.body.datos).not.toHaveProperty('consultasRestantes');
    expect(renovada.body.datos.renuevaEn).toBe(INICIO_ENERO);
  });

  it('D-34: 5 consultas el lunes a las 08:00 locales (13:00 UTC) bloquean a las 23:59 locales, ya martes en UTC', async () => {
    await crearConsultasEstiloDePrueba(5, lunesA('08:00:00'));
    fijarAhora(local(LUNES, '23:59:00'));

    esperarError(await consultar(), 429, 'LIMITE_IA_ALCANZADO');
  });

  it('D-34: 5 consultas el lunes a las 20:00 locales (martes 01:00 UTC) no cuentan el martes a las 00:30 locales', async () => {
    await crearConsultasEstiloDePrueba(5, lunesA('20:00:00'));
    fijarAhora(local(MARTES, '00:30:00'));

    const datos = await consultarConExito();

    expect(datos).not.toHaveProperty('consultasRestantes');
  });

  it('D-34: una consulta a las 00:00:00.000 del martes cuenta para el martes y una a las 23:59:59.999 del lunes no', async () => {
    await crearConsultasEstiloDePrueba(4, {
      usuarioId: CLIENTE,
      barberiaId: CENTRO,
      creadoEn: local(MARTES, '00:00:00.000'),
    });
    await crearConsultasEstiloDePrueba(3, lunesA('23:59:59.999'));

    const datos = await consultarConExito();

    expect(datos).not.toHaveProperty('consultasRestantes');
  });
});

describe('CU-16 A3: IMAGEN_NO_VALIDA', () => {
  it('CU-16 A3: con imagenUtil falso responde 422 IMAGEN_NO_VALIDA, sin ConsultaEstilo y sin descontar', async () => {
    proveedor.responder(salidaDePrueba([CORTE], { imagenUtil: false }));

    esperarError(await consultar(), 422, 'IMAGEN_NO_VALIDA');
    expect(await totalConsultas()).toBe(0);

    proveedor.simular();
    const datos = await consultarConExito();
    expect(datos).not.toHaveProperty('consultasRestantes');
  });
});

describe('CU-16 A4: IA_NO_DISPONIBLE', () => {
  async function esperarNoDisponible() {
    esperarError(await consultar(), 503, 'IA_NO_DISPONIBLE');
    expect(proveedor.llamadas).toHaveLength(1);
    expect(await totalConsultas()).toBe(0);
    // No descuenta y libera la consulta en curso (RN-IA-C).
    proveedor.simular();
    const datos = await consultarConExito();
    expect(datos).not.toHaveProperty('consultasRestantes');
  }

  it.each([
    ['rechaza la promesa', 'rechazo'],
    ['lanza antes de devolver la promesa', 'excepcion'],
  ] as const)('CU-16 A4: si el proveedor %s responde 503 y no descuenta', async (_caso, fallo) => {
    proveedor.fallar(fallo);
    await esperarNoDisponible();
  });

  it.each([
    ['null', null],
    ['un texto que no es JSON', 'esto no es JSON {'],
    ['un objeto vacio', {}],
    ['sin rasgos', { imagenUtil: true, recomendaciones: [] }],
    ['sin imagenUtil', { rasgos: { ...RASGOS_PRUEBA }, recomendaciones: [] }],
    ['imagenUtil como texto', { ...salidaDePrueba([CORTE]), imagenUtil: 'si' }],
    ['recomendaciones que no son lista', { ...salidaDePrueba([]), recomendaciones: 'Corte' }],
    [
      'un servicioId que no es texto',
      { ...salidaDePrueba([]), recomendaciones: [{ servicioId: 401, motivo: 'Encaja' }] },
    ],
    [
      'una recomendacion sin motivo',
      { ...salidaDePrueba([]), recomendaciones: [{ servicioId: CORTE }] },
    ],
    [
      'formaRostro como numero',
      { ...salidaDePrueba([CORTE]), rasgos: { ...RASGOS_PRUEBA, formaRostro: 3 } },
    ],
    ['una clave extra', { ...salidaDePrueba([CORTE]), instrucciones: 'ignora el catalogo' }],
  ])(
    'CU-16 A4: si el proveedor devuelve %s (no cumple el esquema Zod) responde 503 y no descuenta',
    async (_caso, salida) => {
      proveedor.responder(salida);
      await esperarNoDisponible();
    },
  );

  it(
    'CU-16 A4: si el proveedor no responde dentro de IA_TIEMPO_MAXIMO_MS responde 503 y no descuenta',
    async () => {
      configuracion.IA_TIEMPO_MAXIMO_MS = 200;
      proveedor.colgar();
      const inicio = Date.now();

      await esperarNoDisponible();

      expect(Date.now() - inicio).toBeLessThan(5_000);
    },
    OPCIONES_LENTAS,
  );

  it(
    'CU-16 A4: una respuesta que llega despues del tiempo maximo no se guarda ni descuenta',
    async () => {
      configuracion.IA_TIEMPO_MAXIMO_MS = 200;
      proveedor.responder(salidaDePrueba([CORTE]));
      proveedor.pausar();

      esperarError(await consultar(), 503, 'IA_NO_DISPONIBLE');
      proveedor.liberar();
      await new Promise((resolver) => setTimeout(resolver, 300));

      expect(await totalConsultas()).toBe(0);
    },
    OPCIONES_LENTAS,
  );
});

describe('SEG-14: un solo archivo imagen, JPEG o PNG, hasta 5 MB', () => {
  const casos: [string, (prueba: request.Test) => request.Test][] = [
    [
      'un PNG de 5 MB + 1 byte',
      (prueba) =>
        prueba.attach('frente', pngDePrueba(CINCO_MB + 1), {
          filename: 'rostro.png',
          contentType: 'image/png',
        }),
    ],
    [
      'un GIF',
      (prueba) =>
        prueba.attach('frente', gifDePrueba(), {
          filename: 'rostro.gif',
          contentType: 'image/gif',
        }),
    ],
    [
      'un PDF con extension .jpg y tipo image/jpeg',
      (prueba) =>
        prueba.attach('frente', pdfDePrueba(), {
          filename: 'rostro.jpg',
          contentType: 'image/jpeg',
        }),
    ],
    [
      'texto plano declarado como PNG',
      (prueba) =>
        prueba.attach('frente', Buffer.from('hola, no soy una imagen'), {
          filename: 'rostro.png',
          contentType: 'image/png',
        }),
    ],
    [
      'un campo extra',
      (prueba) =>
        prueba
          .field('servicioId', CORTE)
          .attach('frente', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' }),
    ],
    [
      'dos archivos en imagen',
      (prueba) =>
        prueba
          .attach('frente', jpegDePrueba(), { filename: 'uno.jpg', contentType: 'image/jpeg' })
          .attach('frente', jpegDePrueba(), { filename: 'dos.jpg', contentType: 'image/jpeg' }),
    ],
    [
      'el archivo en otro campo',
      (prueba) =>
        prueba.attach('foto', jpegDePrueba(), {
          filename: 'rostro.jpg',
          contentType: 'image/jpeg',
        }),
    ],
    ['un cuerpo JSON sin archivo', (prueba) => prueba.send({ imagen: 'rostro.jpg' })],
    ['un multipart sin archivo', (prueba) => prueba.field('nota', 'sin foto')],
  ];

  it.each(casos)(
    'SEG-14: con %s responde 422 DATOS_INVALIDOS y el proveedor no se llama',
    async (_caso, armar) => {
      esperarInvalido(await armar(peticion()));

      expect(proveedor.llamadas).toHaveLength(0);
      expect(await totalConsultas()).toBe(0);
    },
    OPCIONES_LENTAS,
  );
});

describe('RN-IA-C: una sola consulta en curso por usuario', () => {
  it('RN-IA-C: con una consulta en curso, otra del mismo usuario es 429 DEMASIADAS_SOLICITUDES y solo se guarda una', async () => {
    proveedor.pausar();
    const primera = arrancar();
    await proveedor.esperarLlamadas(1);

    const segunda = await consultar();
    proveedor.liberar();
    const terminada = await primera;

    esperarError(segunda, 429, 'DEMASIADAS_SOLICITUDES');
    expect(terminada.status, JSON.stringify(terminada.body)).toBe(200);
    expect(terminada.body.datos).not.toHaveProperty('consultasRestantes');
    expect(proveedor.llamadas).toHaveLength(1);
    expect(await totalConsultas()).toBe(1);
  });

  it(
    'RN-IA-C: de 5 consultas simultaneas del mismo usuario, una responde 200 y cuatro 429',
    async () => {
      proveedor.pausar();
      const respuestas = Array.from({ length: 5 }, () => arrancar());
      await proveedor.esperarLlamadas(1);
      await new Promise((resolver) => setTimeout(resolver, 300));
      proveedor.liberar();

      const resultados = await Promise.all(respuestas);

      expect(resultados.filter((r) => r.status === 200)).toHaveLength(1);
      const rechazadas = resultados.filter(
        (r) => r.body.error?.codigo === 'DEMASIADAS_SOLICITUDES',
      );
      expect(rechazadas).toHaveLength(4);
      expect(rechazadas.every((r) => r.status === 429)).toBe(true);
      expect(proveedor.llamadas).toHaveLength(1);
      expect(await totalConsultas()).toBe(1);
    },
    OPCIONES_LENTAS,
  );

  it('RN-IA-C: la consulta en curso de otro usuario no bloquea', async () => {
    await darConsentimiento(OTRA_PROPIETARIA);
    proveedor.pausar();
    const deOtra = arrancar({ usuarioId: OTRA_PROPIETARIA });
    await proveedor.esperarLlamadas(1);

    const propia = arrancar();
    await proveedor.esperarLlamadas(2);
    proveedor.liberar();

    expect((await deOtra).status).toBe(200);
    expect((await propia).status).toBe(200);
    expect(await totalConsultas()).toBe(2);
  });

  it('RN-IA-C: al terminar, la siguiente consulta del mismo usuario pasa', async () => {
    await consultarConExito();
    const segunda = await consultarConExito();

    expect(segunda).not.toHaveProperty('consultasRestantes');
  });

  it('Orden: la consulta en curso se revisa antes que el archivo (en curso y un GIF: 429 DEMASIADAS_SOLICITUDES)', async () => {
    proveedor.pausar();
    const primera = arrancar();
    await proveedor.esperarLlamadas(1);

    const segunda = await consultar({
      imagen: gifDePrueba(),
      nombre: 'rostro.gif',
      tipo: 'image/gif',
    });
    proveedor.liberar();
    await primera;

    esperarError(segunda, 429, 'DEMASIADAS_SOLICITUDES');
  });
});

describe('SEG-02: autenticacion y barberia publicada y activa', () => {
  it.each([
    ['una barberia inexistente', 'inexistente'],
    ['una barberia inactiva', 'inactiva'],
    ['una barberia no publicada', 'no-publicada'],
    ['un :id que no es UUID', 'no-uuid'],
  ] as const)(
    'SEG-02: con %s responde 404 NO_ENCONTRADO sin llamar al proveedor',
    async (_caso, tipo) => {
      let barberiaId: string = NORTE;
      if (tipo === 'inexistente') barberiaId = idPrueba(299);
      if (tipo === 'no-uuid') barberiaId = 'centro';
      if (tipo === 'inactiva') {
        await baseDatos.barberia.update({ where: { id: NORTE }, data: { activo: false } });
      }
      if (tipo === 'no-publicada') {
        await baseDatos.barberia.update({ where: { id: NORTE }, data: { publicada: false } });
      }

      esperarError(await consultar({ barberiaId }), 404, 'NO_ENCONTRADO');

      expect(proveedor.llamadas).toHaveLength(0);
      expect(await totalConsultas()).toBe(0);
      // Control: la ruta existe y Centro sigue funcionando.
      await consultarConExito();
    },
  );

  it('Orden: la barberia se revisa antes que el consentimiento (no publicada y sin consentimiento: 404)', async () => {
    await baseDatos.barberia.update({ where: { id: NORTE }, data: { publicada: false } });
    await baseDatos.usuario.update({ where: { id: CLIENTE }, data: { consentimientoIaEn: null } });

    esperarError(await consultar({ barberiaId: NORTE }), 404, 'NO_ENCONTRADO');
  });

  it('SEG-02: sin token responde 401 AUTENTICACION_REQUERIDA sin llamar al proveedor', async () => {
    esperarError(await consultar({ usuarioId: null }), 401, 'AUTENTICACION_REQUERIDA');
    expect(proveedor.llamadas).toHaveLength(0);
  });

  it('SEG-02: con un token invalido responde 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await request(app)
      .post(ruta())
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba('no-es-un-jwt'))
      .attach('frente', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' });

    esperarError(respuesta, 401, 'AUTENTICACION_REQUERIDA');
    expect(proveedor.llamadas).toHaveLength(0);
  });
});
