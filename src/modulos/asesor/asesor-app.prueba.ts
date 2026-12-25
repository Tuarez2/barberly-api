// Asesor de la app sin barberia (POST /api/v1/asesor-estilo), "Donde hacertelo"
// (GET /api/v1/asesor-estilo/barberias), lectura completa del multipart + tope de drenaje (20 MB, D-76),
// privacidad RN-27 / PO-14 y etiquetasEstilo en POST /barberias/:id/asesor-estilo (T5.11, D-48,
// D-49, D-50). Solo con ProveedorSimulado y el doble de src/pruebas/asesor-estilo.ts.
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { ESTILOS_CORTE } from '../../compartido/contrato';
import { FICHAS_CORTE } from '../../compartido/fichas-corte/fichas';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarAlmacenDePrueba,
  instalarAlmacenDePrueba,
} from '../../pruebas/almacen-archivos';
import {
  CINCO_MB,
  crearConsultasEstiloDePrueba,
  desinstalarProveedorAsesorDePrueba,
  gifDePrueba,
  instalarProveedorAsesorDePrueba,
  instalarProveedorSimulado,
  jpegDePrueba,
  ofrecerCortesDePrueba,
  MARCA_ROSTRO,
  pngDePrueba,
  proveedorAsesorDePrueba as proveedor,
  salidaEstilosDePrueba,
  UN_MB,
} from '../../pruebas/asesor-estilo';
import {
  banderasDePrueba as banderas,
  desinstalarBanderasDePrueba,
  instalarBanderasDePrueba,
} from '../../pruebas/banderas';
import {
  crearBarberiaDePrueba,
  crearBarberoDePrueba,
  crearFavoritoDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import {
  archivosConMarcas,
  capturarRegistro,
  esperarSinHuellas,
  fotografiarDisco,
} from '../../pruebas/rastros';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA_ASESOR = '/api/v1/asesor-estilo';
const RUTA_BARBERIAS = '/api/v1/asesor-estilo/barberias';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CLIENTE = IDS_PRUEBA.cliente;

const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}-05:00`);
const MARTES = '2026-12-01';
const AHORA = local(MARTES, '10:00:00');
// D-76: el limite es mensual; renuevaEn es el dia 1 del mes siguiente a las 00:00 locales.
const INICIO_ENERO = '2027-01-01T05:00:00.000Z';
const OPCIONES_LENTAS = 30_000;

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let limiteOriginal: number;
let tiempoOriginal: number;
let numeroPrueba = 0;
let ip = '10.12.0.1';

function consultarApp(usuarioId: string | null = CLIENTE, imagen: Buffer = jpegDePrueba()) {
  let req = request(app).post(RUTA_ASESOR).set('X-Forwarded-For', ip);
  if (usuarioId) req = req.set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return req.attach('frente', imagen, { filename: 'rostro.jpg', contentType: 'image/jpeg' });
}

function consultarBarberias(
  query: Record<string, string | number>,
  usuarioId: string | null = CLIENTE,
) {
  let req = request(app).get(RUTA_BARBERIAS).set('X-Forwarded-For', ip).query(query);
  if (usuarioId) req = req.set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return req;
}

// Envia una carga multipart cruda por HTTP real para verificar drenaje completo y corte a > 20 MB.
// D-76: el analisis recibe hasta 3 fotos de 5 MB, asi que el tope del cuerpo es de 20 MB.
const TOPE_FOTOS = 20 * 1024 * 1024;

// Lo que la respuesta dice de un corte: solo codigo, nombre y descripcion.
function estiloDeRespuesta(codigo: string) {
  const estilo = ESTILOS_CORTE.find((e) => e.codigo === codigo)!;
  return { codigo: estilo.codigo, nombre: estilo.nombre, descripcion: estilo.descripcion };
}
async function subirCrudo(opciones: {
  puerto: number;
  ruta: string;
  token: string;
  tamanoArchivo: number;
  chunked?: boolean;
  agente?: http.Agent;
}): Promise<{ estado?: number; cuerpo?: string; errorRed?: string; bytesEnviados: number }> {
  const frontera = '----BarberlyTestBoundary';
  const cabecera = Buffer.from(
    `--${frontera}\r\nContent-Disposition: form-data; name="frente"; filename="rostro.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`,
    'utf8',
  );
  const pie = Buffer.from(`\r\n--${frontera}--\r\n`, 'utf8');
  const firmaJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  const largoTotal = cabecera.length + opciones.tamanoArchivo + pie.length;

  return new Promise((resolver) => {
    let bytesEnviados = 0;
    let finalizado = false;
    const terminar = (resultado: {
      estado?: number;
      cuerpo?: string;
      errorRed?: string;
      bytesEnviados: number;
    }) => {
      if (finalizado) return;
      finalizado = true;
      resolver(resultado);
    };

    const headers: http.OutgoingHttpHeaders = {
      'Content-Type': `multipart/form-data; boundary=${frontera}`,
      Authorization: `Bearer ${opciones.token}`,
      'X-Forwarded-For': ip,
      ...(opciones.chunked
        ? { 'Transfer-Encoding': 'chunked' }
        : { 'Content-Length': String(largoTotal) }),
    };

    const peticion = http.request(
      {
        hostname: '127.0.0.1',
        port: opciones.puerto,
        path: opciones.ruta,
        method: 'POST',
        agent: opciones.agente,
        headers,
      },
      (respuesta) => {
        const trozos: Buffer[] = [];
        respuesta.on('data', (trozo: Buffer) => trozos.push(trozo));
        respuesta.on('end', () => {
          terminar({
            estado: respuesta.statusCode,
            cuerpo: Buffer.concat(trozos).toString('utf8'),
            bytesEnviados,
          });
        });
        respuesta.on('error', (err) => {
          terminar({ errorRed: (err as NodeJS.ErrnoException).code ?? err.message, bytesEnviados });
        });
      },
    );

    peticion.on('error', (err) => {
      terminar({ errorRed: (err as NodeJS.ErrnoException).code ?? err.message, bytesEnviados });
    });

    const bloque = Buffer.alloc(64 * 1024, 0x41);
    let pendientes = opciones.tamanoArchivo;

    const escribir = () => {
      if (finalizado || peticion.destroyed) return;
      if (bytesEnviados === 0) {
        peticion.write(cabecera);
        bytesEnviados += cabecera.length;
        peticion.write(firmaJpeg);
        bytesEnviados += firmaJpeg.length;
        pendientes -= firmaJpeg.length;
      }
      while (pendientes > 0 && !finalizado && !peticion.destroyed) {
        const tamano = Math.min(pendientes, bloque.length);
        const trozo = tamano === bloque.length ? bloque : bloque.subarray(0, tamano);
        const sigue = peticion.write(trozo);
        bytesEnviados += tamano;
        pendientes -= tamano;
        if (!sigue) {
          peticion.once('drain', escribir);
          return;
        }
      }
      if (pendientes === 0 && !finalizado && !peticion.destroyed) {
        peticion.end(pie);
        bytesEnviados += pie.length;
      }
    };

    escribir();
  });
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
  limiteOriginal = configuracion.IA_LIMITE_ANALISIS_DIARIO;
  tiempoOriginal = configuracion.IA_TIEMPO_MAXIMO_MS;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.12.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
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
  desinstalarAlmacenDePrueba();
  configuracion.IA_LIMITE_ANALISIS_DIARIO = limiteOriginal;
  configuracion.IA_TIEMPO_MAXIMO_MS = tiempoOriginal;
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('D-131: el asesor sin barberia solo usa cortes ofrecidos', () => {
  const RUTA_DISPONIBLES = '/api/v1/asesor-estilo/cortes-disponibles';
  const disponibles = () =>
    request(app)
      .get(RUTA_DISPONIBLES)
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
  const hayCortes = async () => {
    const respuesta = await disponibles();
    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    return respuesta.body.datos.hayCortes as boolean;
  };
  const enviados = () => proveedor.llamadasEstilos[0]!.estilos.map((estilo) => estilo.codigo);
  const OFRECIDOS = ['taper', 'side-part', 'crew-cut', 'texturizado', 'fade'];

  it('a la IA solo llegan los recomendables que ofrece alguna barberia, sin repetir', async () => {
    await ofrecerCortesDePrueba(['locs-cortas', 'edgar']);

    const respuesta = await consultarApp();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect([...enviados()].sort()).toEqual([...OFRECIDOS, 'edgar'].sort());
    expect(await hayCortes()).toBe(true);
  });

  const casos: [string, () => Promise<unknown>][] = [
    ['suspendida', () => baseDatos.suscripcion.updateMany({ data: { estado: 'SUSPENDIDA' } })],
    ['pausada', () => baseDatos.barberia.updateMany({ data: { visibleParaClientes: false } })],
    ['sin publicar', () => baseDatos.barberia.updateMany({ data: { publicada: false } })],
    ['desactivada', () => baseDatos.barberia.updateMany({ data: { activo: false } })],
    [
      'sin barbero que atienda',
      () => baseDatos.perfilBarbero.updateMany({ data: { atiende: false } }),
    ],
    [
      'con el barbero inactivo',
      () =>
        baseDatos.membresia.updateMany({ where: { rol: 'BARBERO' }, data: { estado: 'INACTIVO' } }),
    ],
    ['sin servicios activos', () => baseDatos.servicio.updateMany({ data: { activo: false } })],
    ['sin barbero en el servicio', () => baseDatos.servicioBarbero.deleteMany({})],
    [
      'solo con cortes de catalogo',
      () => baseDatos.servicio.updateMany({ data: { etiquetasEstilo: ['waves'] } }),
    ],
  ];

  it.each(casos)(
    'con la barberia %s no hay cortes: no se llama a la IA ni se descuenta',
    async (_caso, preparar) => {
      await preparar();

      expect(await hayCortes()).toBe(false);
      const respuesta = await consultarApp();

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
      expect(respuesta.body.error.codigo).toBe('SIN_CORTES_DISPONIBLES');
      expect(proveedor.llamadasEstilos).toHaveLength(0);
      expect(await baseDatos.consultaEstilo.count()).toBe(0);
    },
  );

  it('sin sesion no se puede preguntar', async () => {
    const respuesta = await request(app).get(RUTA_DISPONIBLES).set('X-Forwarded-For', ip);

    expect(respuesta.status).toBe(401);
  });
});

describe('D-48, D-49: POST /api/v1/asesor-estilo (sin barberia)', () => {
  it('PO-11: recomienda hasta 3 estilos oficiales de ESTILOS_CORTE y guarda ConsultaEstilo con barberiaId nulo', async () => {
    instalarProveedorSimulado();

    const respuesta = await consultarApp(CLIENTE, jpegDePrueba(UN_MB));

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const { datos } = respuesta.body;
    expect(datos.sinCoincidencias).toBe(false);
    expect(datos).not.toHaveProperty('consultasRestantes');
    expect(datos.renuevaEn).toBe(INICIO_ENERO);
    expect(datos.pruebateloDisponible).toBe(true);
    expect(datos.recomendaciones).toHaveLength(3);
    expect(datos.recomendaciones[0]).toEqual({
      estilo: estiloDeRespuesta('fade'),
      motivo: expect.any(String),
      indicacionBarbero: FICHAS_CORTE.fade!.indicacionBase,
      semanasMantenimiento: FICHAS_CORTE.fade!.semanasMantenimiento,
      minutosPeinado: FICHAS_CORTE.fade!.minutosPeinado,
    });

    const consulta = await baseDatos.consultaEstilo.findUniqueOrThrow({
      where: { id: datos.consultaId },
    });
    expect(consulta.barberiaId).toBeNull();
    expect(consulta.usuarioId).toBe(CLIENTE);
  });

  it('RN-30, D-49, T5.13: descarta codigos inventados y repetidos, recorta motivo de 200 caracteres en el ultimo espacio con "…" y usa nombre/descripcion oficiales', async () => {
    const motivoLargo =
      'Este corte degradado bajo suaviza las lineas laterales de tu rostro cuadrado y aporta volumen equilibrado arriba para un acabado moderno, limpio y muy facil de peinar cada mañana sin mucho esfuerzo.';
    expect(motivoLargo.length).toBeGreaterThanOrEqual(195);
    await ofrecerCortesDePrueba(['fade-bajo', 'pompadour']);
    proveedor.responder({
      imagenUtil: true,
      rasgos: { formaRostro: 'cuadrado', tipoCabello: 'ondulado', largoCabello: 'medio' },
      recomendaciones: [
        { codigoEstilo: 'inventado', motivo: 'No existe' },
        { codigoEstilo: 'fade-bajo', motivo: motivoLargo },
        { codigoEstilo: 'fade-bajo', motivo: 'Repetido' },
        { codigoEstilo: 'pompadour', motivo: 'Aporta altura' },
      ],
    });

    const respuesta = await consultarApp();

    expect(respuesta.status).toBe(200);
    const motivoRecortado = respuesta.body.datos.recomendaciones[0].motivo as string;
    expect(motivoRecortado.length).toBeLessThanOrEqual(120);
    expect(motivoRecortado.endsWith('…')).toBe(true);
    expect(motivoRecortado).toBe(
      'Este corte degradado bajo suaviza las lineas laterales de tu rostro cuadrado y aporta volumen equilibrado arriba para…',
    );
    expect(respuesta.body.datos.recomendaciones).toEqual([
      {
        estilo: estiloDeRespuesta('fade-bajo'),
        motivo: motivoRecortado,
        indicacionBarbero: FICHAS_CORTE['fade-bajo']!.indicacionBase,
        semanasMantenimiento: FICHAS_CORTE['fade-bajo']!.semanasMantenimiento,
        minutosPeinado: FICHAS_CORTE['fade-bajo']!.minutosPeinado,
      },
      {
        estilo: estiloDeRespuesta('pompadour'),
        motivo: 'Aporta altura',
        indicacionBarbero: FICHAS_CORTE.pompadour!.indicacionBase,
        semanasMantenimiento: FICHAS_CORTE.pompadour!.semanasMantenimiento,
        minutosPeinado: FICHAS_CORTE.pompadour!.minutosPeinado,
      },
    ]);
  });

  it('RN-30: si ningun codigo es valido responde sinCoincidencias true y descuenta', async () => {
    proveedor.responder(salidaEstilosDePrueba(['no-existe']));

    const respuesta = await consultarApp();

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.sinCoincidencias).toBe(true);
    expect(respuesta.body.datos.recomendaciones).toEqual([]);
    expect(respuesta.body.datos).not.toHaveProperty('consultasRestantes');
    expect(await baseDatos.consultaEstilo.count()).toBe(1);
  });

  it('RN-29: comparte el limite diario de 5 consultas entre POST /asesor-estilo y POST /barberias/:id/asesor-estilo', async () => {
    await crearConsultasEstiloDePrueba(3, {
      usuarioId: CLIENTE,
      barberiaId: null,
      creadoEn: local(MARTES, '08:00:00'),
    });
    await crearConsultasEstiloDePrueba(2, {
      usuarioId: CLIENTE,
      barberiaId: CENTRO,
      creadoEn: local(MARTES, '09:00:00'),
    });

    const sinBarberia = await consultarApp();
    expect(sinBarberia.status).toBe(429);
    expect(sinBarberia.body.error.codigo).toBe('LIMITE_IA_ALCANZADO');
    // D-102: el tope diario renueva a la proxima medianoche local (2 de diciembre 00:00, 05:00 UTC).
    expect(sinBarberia.body.error.detalles).toMatchObject({
      renuevaEn: '2026-12-02T05:00:00.000Z',
    });

    const conBarberia = await request(app)
      .post(`/api/v1/barberias/${CENTRO}/asesor-estilo`)
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .attach('frente', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' });
    expect(conBarberia.status).toBe(429);
    expect(conBarberia.body.error.codigo).toBe('LIMITE_IA_ALCANZADO');

    const perfil = await request(app)
      .get('/api/v1/usuarios/yo')
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));
    expect(perfil.body.datos.consultasIaRestantes).toBeUndefined();
  });

  it('RN-IA-A: IMAGEN_NO_VALIDA e IA_NO_DISPONIBLE no guardan ni descuentan', async () => {
    proveedor.responder(salidaEstilosDePrueba([], { imagenUtil: false }));
    const invalida = await consultarApp();
    expect(invalida.status).toBe(422);
    expect(invalida.body.error.codigo).toBe('IMAGEN_NO_VALIDA');
    expect(await baseDatos.consultaEstilo.count()).toBe(0);

    proveedor.fallar('rechazo');
    const caida = await consultarApp();
    expect(caida.status).toBe(503);
    expect(caida.body.error.codigo).toBe('IA_NO_DISPONIBLE');
    expect(await baseDatos.consultaEstilo.count()).toBe(0);
  });

  it('RN-IA-C: una consulta en curso en POST /asesor-estilo bloquea otra simultanea en POST /barberias/:id/asesor-estilo', async () => {
    proveedor.pausar();
    const primera = consultarApp().then((r) => r);
    await proveedor.esperarLlamadasEstilos(1);

    const segunda = await request(app)
      .post(`/api/v1/barberias/${CENTRO}/asesor-estilo`)
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .attach('frente', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' });
    expect(segunda.status).toBe(429);
    expect(segunda.body.error.codigo).toBe('DEMASIADAS_SOLICITUDES');

    proveedor.liberar();
    expect((await primera).status).toBe(200);
    expect(await baseDatos.consultaEstilo.count()).toBe(1);
  });

  it('D-50: POST /barberias/:id/asesor-estilo incluye etiquetasEstilo en cada servicio recomendado', async () => {
    const respuesta = await request(app)
      .post(`/api/v1/barberias/${CENTRO}/asesor-estilo`)
      .set('X-Forwarded-For', ip)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .attach('frente', jpegDePrueba(), { filename: 'rostro.jpg', contentType: 'image/jpeg' });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.recomendaciones[0].servicio.etiquetasEstilo).toEqual(
      expect.arrayContaining(['fade']),
    );
  });
});

describe('RN-27, PO-14 y drenaje multipart (5 MB a 20 MB vs > 20 MB, D-76)', () => {
  it('PO-14, RN-27: la foto no queda en AlmacenMemoria, disco, BD ni logs (exito y error)', async () => {
    const almacen = instalarAlmacenDePrueba();
    const discoAntes = fotografiarDisco();
    const captura = capturarRegistro();
    const foto = jpegDePrueba(64 * 1024);

    try {
      const ok = await consultarApp(CLIENTE, foto);
      expect(ok.status).toBe(200);

      proveedor.fallar('rechazo', `Error con foto: ${foto.toString('base64')}`);
      const fallo = await consultarApp(CLIENTE, foto);
      expect(fallo.status).toBe(503);

      expect(almacen.guardados).toEqual([]);
      expect(await almacen.listar('')).toEqual([]);
      expect(archivosConMarcas(discoAntes, [MARCA_ROSTRO])).toEqual([]);
      esperarSinHuellas(captura.lineas.join('\n'), 'Los logs', foto, MARCA_ROSTRO);
      const bd = JSON.stringify([
        await baseDatos.consultaEstilo.findMany(),
        await baseDatos.registroAuditoria.findMany(),
      ]);
      esperarSinHuellas(bd, 'La base', foto, MARCA_ROSTRO);
    } finally {
      captura.restaurar();
    }
  });

  it(
    'Android: lee el cuerpo multipart completo (1 MB) antes de responder 403 sin consentimiento o 429 sin cupo',
    async () => {
      const servidor = http.createServer(app);
      await new Promise<void>((resolver) => servidor.listen(0, '127.0.0.1', resolver));
      const { port } = servidor.address() as AddressInfo;

      try {
        await baseDatos.usuario.update({
          where: { id: CLIENTE },
          data: { consentimientoIaEn: null },
        });
        const sinConsentimiento = await subirCrudo({
          puerto: port,
          ruta: RUTA_ASESOR,
          token: tokenDePrueba(CLIENTE),
          tamanoArchivo: UN_MB,
        });
        expect(sinConsentimiento.errorRed).toBeUndefined();
        expect(sinConsentimiento.estado).toBe(403);
        expect(JSON.parse(sinConsentimiento.cuerpo ?? '{}').error.codigo).toBe(
          'CONSENTIMIENTO_IA_REQUERIDO',
        );
        expect(sinConsentimiento.bytesEnviados).toBeGreaterThan(UN_MB);
        expect(proveedor.llamadasEstilos).toHaveLength(0);
      } finally {
        await new Promise<void>((resolver) => servidor.close(() => resolver()));
      }
    },
    OPCIONES_LENTAS,
  );

  it(
    'D-76, drenaje 5 MB..20 MB vs corte > 20 MB: 6 MB y 12 MB drenan y responden 422; > 20 MB (Content-Length y chunked) corta la conexion',
    async () => {
      const servidor = http.createServer(app);
      await new Promise<void>((resolver) => servidor.listen(0, '127.0.0.1', resolver));
      const { port } = servidor.address() as AddressInfo;

      try {
        // 6 MB (entre 5 MB y 10 MB): drena completo y responde 422 DATOS_INVALIDOS sin error de red.
        const seisMb = await subirCrudo({
          puerto: port,
          ruta: RUTA_ASESOR,
          token: tokenDePrueba(CLIENTE),
          tamanoArchivo: 6 * UN_MB,
          chunked: true,
        });
        expect(seisMb.errorRed).toBeUndefined();
        expect(seisMb.estado).toBe(422);
        expect(JSON.parse(seisMb.cuerpo ?? '{}').error.codigo).toBe('DATOS_INVALIDOS');

        // 12 MB (entre 10 MB y 20 MB): con el tope de D-76 tambien drena y responde 422.
        const doceMb = await subirCrudo({
          puerto: port,
          ruta: RUTA_ASESOR,
          token: tokenDePrueba(CLIENTE),
          tamanoArchivo: 12 * UN_MB,
          chunked: true,
        });
        expect(doceMb.errorRed).toBeUndefined();
        expect(doceMb.estado).toBe(422);

        // > 20 MB con Content-Length: corta la conexion sin responder 422.
        const onceMbConLargo = await subirCrudo({
          puerto: port,
          ruta: RUTA_ASESOR,
          token: tokenDePrueba(CLIENTE),
          tamanoArchivo: TOPE_FOTOS + UN_MB,
          chunked: false,
        });
        expect(onceMbConLargo.estado).toBeUndefined();
        expect(onceMbConLargo.errorRed).toBeDefined();

        // > 20 MB en chunked (sin Content-Length): drena hasta 20 MB, corta y registra motivo (RN-27).
        const captura = capturarRegistro();
        try {
          const doceMbChunked = await subirCrudo({
            puerto: port,
            ruta: RUTA_ASESOR,
            token: tokenDePrueba(CLIENTE),
            tamanoArchivo: TOPE_FOTOS + 2 * UN_MB,
            chunked: true,
          });
          expect(doceMbChunked.estado).toBeUndefined();
          expect(doceMbChunked.errorRed).toBeDefined();
          expect(proveedor.llamadasEstilos).toHaveLength(0);
          const logs = captura.lineas.join('\n');
          expect(logs).toContain('Conexion multipart cortada');
          expect(logs).toContain('cuerpo_excede_limite_drenaje');
          expect(logs).not.toContain('AAAA'.repeat(16));
        } finally {
          captura.restaurar();
        }
      } finally {
        await new Promise<void>((resolver) => servidor.close(() => resolver()));
      }
    },
    OPCIONES_LENTAS,
  );

  it(
    'Puerto real + transferencia chunked y keep-alive (como Android): subidas validas < 5 MB nunca cortan aunque superen 10 MB acumulados en el socket',
    async () => {
      instalarProveedorSimulado();
      const servidor = http.createServer(app);
      await new Promise<void>((resolver) => servidor.listen(0, '127.0.0.1', resolver));
      const { port } = servidor.address() as AddressInfo;
      const agente = new http.Agent({ keepAlive: true, maxSockets: 1 });

      try {
        // Primero una consulta GET en el mismo socket keep-alive (como Explorar antes del Asesor).
        const estadoGet = await new Promise<number>((resolver, rechazar) => {
          const reqGet = http.request(
            {
              hostname: '127.0.0.1',
              port,
              path: '/api/v1/barberias',
              method: 'GET',
              agent: agente,
              headers: {
                Authorization: `Bearer ${tokenDePrueba(CLIENTE)}`,
                'X-Forwarded-For': ip,
              },
            },
            (resGet) => {
              resGet.resume();
              resGet.on('end', () => resolver(resGet.statusCode ?? 0));
            },
          );
          reqGet.on('error', rechazar);
          reqGet.end();
        });
        expect(estadoGet).toBe(200);

        // Tres subidas validas de 4 MB con Transfer-Encoding: chunked en la misma conexion
        // keep-alive (> 12 MB acumulados en socket.bytesRead): todas responden 200 sin corte.
        for (let intento = 1; intento <= 3; intento += 1) {
          const respuesta = await subirCrudo({
            puerto: port,
            ruta: RUTA_ASESOR,
            token: tokenDePrueba(CLIENTE),
            tamanoArchivo: 4 * UN_MB,
            chunked: true,
            agente,
          });
          expect(respuesta.errorRed).toBeUndefined();
          expect(respuesta.estado, respuesta.cuerpo).toBe(200);
          const cuerpo = JSON.parse(respuesta.cuerpo ?? '{}') as {
            datos?: { recomendaciones?: unknown[]; pruebasRestantes?: number };
          };
          expect(cuerpo.datos?.recomendaciones?.length).toBeGreaterThan(0);
          expect(cuerpo.datos?.pruebasRestantes).toBe(6);
        }
      } finally {
        agente.destroy();
        await new Promise<void>((resolver) => servidor.close(() => resolver()));
      }
    },
    OPCIONES_LENTAS,
  );

  it('SEG-14: con un GIF en POST /asesor-estilo responde 422 DATOS_INVALIDOS', async () => {
    const respuesta = await consultarApp(CLIENTE, gifDePrueba());
    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
  });

  it(
    'SEG-14: un PNG de 5 MB exactos pasa en POST /asesor-estilo',
    async () => {
      const exacta = pngDePrueba(CINCO_MB);
      const respuesta = await request(app)
        .post(RUTA_ASESOR)
        .set('X-Forwarded-For', ip)
        .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
        .attach('frente', exacta, { filename: 'rostro.png', contentType: 'image/png' });

      expect(respuesta.status).toBe(200);
    },
    OPCIONES_LENTAS,
  );
});

describe('D-48, D-49: GET /api/v1/asesor-estilo/barberias ("Donde hacertelo")', () => {
  it('filtra barberias publicadas/activas con servicio activo del estilo ofrecido por barbero activo, elige el mas economico y ordena por precioDesde y nombre', async () => {
    // Centro (ya tiene Barba $5.00 con 'fade'). Agregamos un segundo servicio fade mas caro ($12.00)
    // y verificamos que elija el de $5.00.
    const fadeCaro = await baseDatos.servicio.create({
      data: {
        id: idPrueba(450),
        barberiaId: CENTRO,
        nombre: 'Fade VIP',
        precio: '12.00',
        duracionMinutos: 45,
        etiquetasEstilo: ['fade'],
      },
    });
    await baseDatos.servicioBarbero.create({
      data: {
        barberiaId: CENTRO,
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        servicioId: fadeCaro.id,
      },
    });

    // Norte: le agregamos un servicio fade a $10.00 ofrecido por su barbero activo.
    const fadeNorte = await baseDatos.servicio.create({
      data: {
        id: idPrueba(451),
        barberiaId: NORTE,
        nombre: 'Fade norte',
        precio: '10.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['fade'],
      },
    });
    await baseDatos.servicioBarbero.create({
      data: {
        barberiaId: NORTE,
        perfilBarberoId: IDS_PRUEBA.perfilBarberoOtra,
        servicioId: fadeNorte.id,
      },
    });

    // Barberia B (publicada, fade a $6.00 pero SOLO ofrecido por un barbero cuyo Usuario esta inactivo, D-33): excluida.
    const propB = await crearUsuarioDePrueba({ id: idPrueba(160), correo: 'propb@barberly.test' });
    const barbInactivo = await crearUsuarioDePrueba({
      id: idPrueba(161),
      correo: 'inactivo@barberly.test',
      activo: false,
    });
    const { barberia: bInactivo, servicios: servB } = await crearBarberiaDePrueba({
      id: idPrueba(260),
      propietarioId: propB.id,
      nombre: 'Barberia Barbero Inactivo',
      servicios: [
        { nombre: 'Fade barato', precio: '6.00', duracionMinutos: 30, etiquetasEstilo: ['fade'] },
      ],
    });
    await baseDatos.barberia.update({ where: { id: bInactivo.id }, data: { publicada: true } });
    await crearBarberoDePrueba({
      usuarioId: barbInactivo.id,
      barberiaId: bInactivo.id,
      servicioIds: [servB[0]!.id],
    });

    // Barberia C (no publicada con fade a $4.00): excluida.
    const propC = await crearUsuarioDePrueba({ id: idPrueba(162), correo: 'propc@barberly.test' });
    const barbC = await crearUsuarioDePrueba({ id: idPrueba(163), correo: 'barbc@barberly.test' });
    const { barberia: bBorrador, servicios: servC } = await crearBarberiaDePrueba({
      id: idPrueba(261),
      propietarioId: propC.id,
      nombre: 'Barberia Borrador Fade',
      servicios: [
        { nombre: 'Fade borrador', precio: '4.00', duracionMinutos: 30, etiquetasEstilo: ['fade'] },
      ],
    });
    await crearBarberoDePrueba({
      usuarioId: barbC.id,
      barberiaId: bBorrador.id,
      servicioIds: [servC[0]!.id],
    });

    const respuesta = await consultarBarberias({ estilo: 'fade' });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.meta).toEqual({ pagina: 1, limite: 10, total: 2 });
    expect(respuesta.body.datos).toHaveLength(2);
    expect(respuesta.body.datos[0]).toMatchObject({
      barberia: { id: CENTRO, nombre: 'Barberia Centro', abierta: true },
      servicio: {
        id: IDS_PRUEBA.servicioBarba,
        nombre: 'Barba',
        precio: '5.00',
        duracionMinutos: 30,
      },
      precioDesde: '5.00',
      duracionMinutos: 30,
    });
    expect(respuesta.body.datos[1]).toMatchObject({
      barberia: { id: NORTE, nombre: 'Barberia Norte', abierta: true },
      servicio: { id: fadeNorte.id, nombre: 'Fade norte', precio: '10.00', duracionMinutos: 30 },
      precioDesde: '10.00',
      duracionMinutos: 30,
    });
  });

  it('desempata por barberia.nombre ascendente y pagina correctamente', async () => {
    // Centro y Norte ya tienen Corte clasico ($8.00) con 'taper'. Agregamos 'Barberia Alfa' a $8.00 con 'taper'.
    const prop = await crearUsuarioDePrueba({ id: idPrueba(170), correo: 'alfa@barberly.test' });
    const barb = await crearUsuarioDePrueba({
      id: idPrueba(171),
      correo: 'barbalfa@barberly.test',
    });
    const { barberia: alfa, servicios } = await crearBarberiaDePrueba({
      id: idPrueba(270),
      propietarioId: prop.id,
      nombre: 'Barberia Alfa',
      servicios: [
        {
          nombre: 'Taper clasico',
          precio: '8.00',
          duracionMinutos: 30,
          etiquetasEstilo: ['taper'],
        },
      ],
    });
    await baseDatos.barberia.update({ where: { id: alfa.id }, data: { publicada: true } });
    await crearBarberoDePrueba({
      usuarioId: barb.id,
      barberiaId: alfa.id,
      servicioIds: [servicios[0]!.id],
    });

    const pagina1 = await consultarBarberias({ estilo: 'taper', pagina: 1, limite: 2 });
    expect(pagina1.status).toBe(200);
    expect(pagina1.body.meta).toEqual({ pagina: 1, limite: 2, total: 3 });
    expect(
      pagina1.body.datos.map((d: { barberia: { nombre: string } }) => d.barberia.nombre),
    ).toEqual(['Barberia Alfa', 'Barberia Centro']);

    const pagina2 = await consultarBarberias({ estilo: 'taper', pagina: 2, limite: 2 });
    expect(pagina2.status).toBe(200);
    expect(
      pagina2.body.datos.map((d: { barberia: { nombre: string } }) => d.barberia.nombre),
    ).toEqual(['Barberia Norte']);
  });

  it('E4B.G, D-58: cada fila comparte esquemaBarberiaListada: esFavorita, distanciaKm null, proximoHorarioHoy y precioDesde de la barberia', async () => {
    // Carlos solo trabaja hoy desde las 15:30 local: primer hueco 20:30Z.
    await crearHorarioDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      dias: [2],
      horaApertura: '15:30',
      horaCierre: '19:00',
    });
    await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: CENTRO });

    const respuesta = await consultarBarberias({ estilo: 'fade' });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.datos).toHaveLength(1);
    const fila = respuesta.body.datos[0];
    expect(fila.barberia).toEqual({
      id: CENTRO,
      nombre: 'Barberia Centro',
      direccion: 'Av. 9 de Octubre 100, Guayaquil',
      urlPortada: null,
      abierta: true,
      calificacionPromedio: '0.00',
      totalResenas: 0,
      zonaHoraria: 'America/Guayaquil',
      esFavorita: true,
      distanciaKm: null,
      proximoHorarioHoy: '2026-12-01T20:30:00.000Z',
      proximoHorarioManana: null,
      precioDesde: '5.00',
      abreEn: null,
      visibleParaClientes: true,
      fechaRegresoEn: null,
    });
    // El precioDesde de nivel superior sigue siendo el del servicio elegido para el estilo.
    expect(fila.precioDesde).toBe('5.00');
  });

  it('E4B.G, D-58: otra barberia sin favorita ni hueco hoy trae esFavorita false y proximoHorarioHoy null', async () => {
    await baseDatos.servicio.update({
      where: { id: IDS_PRUEBA.servicioOtra },
      data: { etiquetasEstilo: ['fade'] },
    });
    await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: CENTRO });

    const respuesta = await consultarBarberias({ estilo: 'fade' });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const norte = respuesta.body.datos.find(
      (d: { barberia: { id: string } }) => d.barberia.id === NORTE,
    );
    expect(norte.barberia).toMatchObject({
      zonaHoraria: 'America/Guayaquil',
      esFavorita: false,
      distanciaKm: null,
      proximoHorarioHoy: null,
      precioDesde: '8.00',
    });
  });

  it('devuelve lista vacia cuando ninguna barberia ofrece ese estilo', async () => {
    const respuesta = await consultarBarberias({ estilo: 'mullet' });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ datos: [], meta: { pagina: 1, limite: 10, total: 0 } });
  });

  it('valida parametros (422) y exige autenticacion (401)', async () => {
    expect((await consultarBarberias({}, CLIENTE)).status).toBe(422);
    expect((await consultarBarberias({ estilo: 'invalido' }, CLIENTE)).status).toBe(422);
    expect((await consultarBarberias({ estilo: 'fade', limite: 51 }, CLIENTE)).status).toBe(422);
    expect((await consultarBarberias({ estilo: 'fade', extra: '1' }, CLIENTE)).status).toBe(422);
    expect((await consultarBarberias({ estilo: 'fade' }, null)).status).toBe(401);
  });
});

describe('D-135, RN-BUS-A: "Donde hacertelo" por cercania', () => {
  // 1 km son 0,0089932 grados de latitud y 5 km 0,044966 (Haversine, R = 6371 km).
  const LAT = '-2.17';
  const LNG = '-79.92';
  const A_1KM = '-2.161007';
  const B_5KM = '-2.125034';

  async function crearBarberiaFade(
    indice: number,
    nombre: string,
    precio: string,
    latitud?: string,
  ) {
    const propietario = await crearUsuarioDePrueba({
      id: idPrueba(500 + indice),
      correo: `cerca.propietario${indice}@barberly.test`,
    });
    const barbero = await crearUsuarioDePrueba({
      id: idPrueba(520 + indice),
      correo: `cerca.barbero${indice}@barberly.test`,
    });
    const { barberia, servicios } = await crearBarberiaDePrueba({
      id: idPrueba(540 + indice),
      propietarioId: propietario.id,
      nombre,
      latitud,
      longitud: latitud === undefined ? undefined : LNG,
      servicios: [{ nombre: 'Fade', precio, duracionMinutos: 30, etiquetasEstilo: ['fade'] }],
    });
    await baseDatos.barberia.update({ where: { id: barberia.id }, data: { publicada: true } });
    await crearBarberoDePrueba({
      usuarioId: barbero.id,
      barberiaId: barberia.id,
      servicioIds: [servicios[0]!.id],
    });
  }

  type Fila = { barberia: { nombre: string; distanciaKm: number | null } };
  const nombres = (respuesta: { body: { datos: Fila[] } }) =>
    respuesta.body.datos.map((fila) => fila.barberia.nombre);
  const distancias = (respuesta: { body: { datos: Fila[] } }) =>
    respuesta.body.datos.map((fila) => fila.barberia.distanciaKm);

  // La mas cercana es la mas cara y la que no tiene coordenadas la mas barata: los dos ordenes
  // salen al reves.
  beforeEach(async () => {
    await baseDatos.barberia.updateMany({
      where: { id: { in: [CENTRO, NORTE] } },
      data: { publicada: false },
    });
    await crearBarberiaFade(1, 'A Cercana', '12.00', A_1KM);
    await crearBarberiaFade(2, 'B Media', '6.00', B_5KM);
    await crearBarberiaFade(3, 'C Sin pin', '4.00');
  });

  it('con lat y lng ordena por distancia, deja al final las sin coordenadas y devuelve distanciaKm', async () => {
    const respuesta = await consultarBarberias({ estilo: 'fade', lat: LAT, lng: LNG });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(nombres(respuesta)).toEqual(['A Cercana', 'B Media', 'C Sin pin']);
    expect(distancias(respuesta)).toEqual([1, 5, null]);
  });

  it('sin lat ni lng ordena por precio, como antes, y distanciaKm es null', async () => {
    const respuesta = await consultarBarberias({ estilo: 'fade' });

    expect(nombres(respuesta)).toEqual(['C Sin pin', 'B Media', 'A Cercana']);
    expect(distancias(respuesta)).toEqual([null, null, null]);
  });

  it('empata por precio, luego nombre, a la misma distancia y entre las sin coordenadas', async () => {
    await crearBarberiaFade(4, 'AA Cara', '20.00', A_1KM);
    await crearBarberiaFade(5, 'Z Barata', '3.00', A_1KM);
    await crearBarberiaFade(6, 'AA Sin pin', '4.00');

    const respuesta = await consultarBarberias({ estilo: 'fade', lat: LAT, lng: LNG });

    expect(nombres(respuesta)).toEqual([
      'Z Barata',
      'A Cercana',
      'AA Cara',
      'B Media',
      'AA Sin pin',
      'C Sin pin',
    ]);
  });

  it('dos paginas con las mismas coordenadas no repiten ni saltan barberias', async () => {
    await crearBarberiaFade(4, 'D Igual que A', '12.00', A_1KM);
    const base = { estilo: 'fade', lat: LAT, lng: LNG, limite: 2 };

    const primera = await consultarBarberias({ ...base, pagina: 1 });
    const segunda = await consultarBarberias({ ...base, pagina: 2 });

    expect([...nombres(primera), ...nombres(segunda)]).toEqual([
      'A Cercana',
      'D Igual que A',
      'B Media',
      'C Sin pin',
    ]);
    expect(segunda.body.meta).toEqual({ pagina: 2, limite: 2, total: 4 });
  });

  it.each([
    ['solo lat', { lat: LAT }],
    ['solo lng', { lng: LNG }],
    ['lat fuera de rango', { lat: '91.5', lng: LNG }],
    ['lng fuera de rango', { lat: LAT, lng: '-181.5' }],
    ['lat que no es un numero', { lat: 'norte', lng: LNG }],
  ])('%s responde 422 sin repetir el valor recibido', async (_caso, coordenadas) => {
    const respuesta = await consultarBarberias({ estilo: 'fade', ...coordenadas });

    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
    const cuerpo = JSON.stringify(respuesta.body);
    for (const valor of Object.values(coordenadas)) expect(cuerpo).not.toContain(valor);
  });
});
