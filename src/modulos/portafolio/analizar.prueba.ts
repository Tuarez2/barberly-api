// Analisis de foto de portafolio con IA asistida (E4B.M, T8.47, D-74, D-77, I1, S2, RN-27, RN-IA-A).
// Pruebas: permisos (barbero dueno o propietario; ajeno/cliente -> 404), validacion de imagen por
// contenido y tope de 5 MB, buffers puestos a ceros al terminar, nada se guarda en BD ni almacen,
// confianza baja sin sugerencia, limpieza de HTML/enlaces/120 chars, falla y timeout (8 s) sin
// descontar limite, tope de lecturas simultaneas y limite mensual por barberia (America/Guayaquil).
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import {
  fijarAccesoSugerenciasIa,
  restaurarAccesoSugerenciasIa,
} from '../../compartido/ia-asistida';
import { LECTURAS_POR_USUARIO, reservarLecturaMultipart } from '../../compartido/imagen-subida';
import {
  fijarProveedorIaAsistida,
  type ProveedorIaAsistida,
  restaurarProveedorIaAsistida,
} from '../../compartido/proveedores-ia/ia-asistida';
import { registro } from '../../compartido/registro';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  type AlmacenArchivosDePrueba,
  desinstalarAlmacenDePrueba,
  instalarAlmacenDePrueba,
} from '../../pruebas/almacen-archivos';
import {
  CINCO_MB,
  gifDePrueba,
  jpegDePrueba,
  pdfDePrueba,
  pngDePrueba,
} from '../../pruebas/asesor-estilo';
import {
  crearBarberoDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA = '/api/v1/barberias';
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const ANDRES = IDS_PRUEBA.perfilBarberoOtra;
const PROPIETARIO = IDS_PRUEBA.propietario;
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_ANDRES = IDS_PRUEBA.barberoOtra;
const CLIENTE = IDS_PRUEBA.cliente;

const USUARIO_LUIS = idPrueba(111);
const LUIS = idPrueba(311);

// America/Guayaquil es UTC-5 todo el ano.
const AHORA = new Date('2026-12-12T15:00:00.000Z'); // 2026-12-12 10:00 Guayaquil
const INICIO_ENERO = '2027-01-01T05:00:00.000Z';

const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let limiteOriginal: number;
let tiempoOriginal: number;
let almacen: AlmacenArchivosDePrueba;
let numeroPrueba = 0;
let ip = '10.12.0.1';

const rutaAnalizar = (barberiaId: string = CENTRO, perfilId: string = CARLOS) =>
  `${RUTA}/${barberiaId}/barberos/${perfilId}/portafolio/analizar`;

function peticion(
  barberiaId: string = CENTRO,
  perfilId: string = CARLOS,
  usuarioId: string | null = USUARIO_CARLOS,
) {
  const prueba = request(app).post(rutaAnalizar(barberiaId, perfilId)).set('X-Forwarded-For', ip);
  return usuarioId ? prueba.set(cabeceraDePrueba(tokenDePrueba(usuarioId))) : prueba;
}

function proveedorCon(parcial: Partial<ProveedorIaAsistida>): ProveedorIaAsistida {
  return {
    resumirSemana:
      parcial.resumirSemana ??
      (async () => ({ texto: 'Resumen.', recomendacion: 'Recomendacion.' })),
    analizarPortafolio:
      parcial.analizarPortafolio ??
      (async () => ({
        estilo: 'fade',
        descripcion: 'Fade bajo limpio y prolijo.',
        confianza: 'alta',
        rostroFrontal: false,
      })),
    sugerirDescripcionServicio:
      parcial.sugerirDescripcionServicio ?? (async () => ({ descripcion: 'Servicio sugerido.' })),
    sugerirDescripcionBarberia:
      parcial.sugerirDescripcionBarberia ?? (async () => ({ descripcion: 'Barbería sugerida.' })),
  };
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
  limiteOriginal = configuracion.IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL;
  tiempoOriginal = configuracion.IA_SUGERENCIA_TIEMPO_MAXIMO_MS;
});

beforeEach(async () => {
  numeroPrueba += 1;
  ip = `10.12.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  fijarAhora(AHORA);
  configuracion.IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL = limiteOriginal;
  configuracion.IA_SUGERENCIA_TIEMPO_MAXIMO_MS = tiempoOriginal;
  restaurarProveedorIaAsistida();
  restaurarAccesoSugerenciasIa();
  almacen = instalarAlmacenDePrueba();
  await limpiarBase();
  await escenarioBase();
});

afterEach(() => {
  restaurarAhora();
  restaurarProveedorIaAsistida();
  restaurarAccesoSugerenciasIa();
  desinstalarAlmacenDePrueba();
  vi.restoreAllMocks();
});

afterAll(() => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  configuracion.IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL = limiteOriginal;
  configuracion.IA_SUGERENCIA_TIEMPO_MAXIMO_MS = tiempoOriginal;
});

describe('POST /barberias/:id/barberos/:perfilId/portafolio/analizar (D-77, T8.47)', () => {
  it('sugiere estilo y descripcion al barbero dueno y al propietario, sin guardar nada ni dejar buffers con datos', async () => {
    let bufferRecibido: Buffer | undefined;
    fijarProveedorIaAsistida(
      proveedorCon({
        analizarPortafolio: async ({ imagen }) => {
          bufferRecibido = imagen;
          expect(imagen.some((byte) => byte !== 0)).toBe(true);
          return {
            estilo: 'taper',
            descripcion: 'Taper limpio en sienes con textura natural arriba.',
            confianza: 'alta',
            rostroFrontal: false,
          };
        },
      }),
    );

    const resBarbero = await peticion(CENTRO, CARLOS, USUARIO_CARLOS).attach(
      'imagen',
      jpegDePrueba(1024),
      'trabajo.jpg',
    );

    expect(resBarbero.status).toBe(200);
    expect(resBarbero.body).toEqual({
      datos: {
        estilo: 'taper',
        descripcion: 'Taper limpio en sienes con textura natural arriba.',
        rostroFrontal: false,
      },
    });
    // RN-27, D-77: el buffer de la imagen se pone a ceros al terminar.
    expect(bufferRecibido).toBeDefined();
    expect(bufferRecibido!.every((byte) => byte === 0)).toBe(true);

    // Nada se guarda en FotoPortafolio, AlmacenArchivos ni RegistroAuditoria.
    expect(await baseDatos.fotoPortafolio.count()).toBe(0);
    expect(await baseDatos.registroAuditoria.count()).toBe(0);
    expect(almacen.guardados).toHaveLength(0);

    // Uso registrado sin datos personales: solo barberiaId, tipo y creadoEn.
    const usos = await baseDatos.usoIaAsistida.findMany();
    expect(usos).toHaveLength(1);
    expect(usos[0]?.barberiaId).toBe(CENTRO);
    expect(usos[0]?.tipo).toBe('PORTAFOLIO');

    // El propietario de la misma barberia tambien puede analizar.
    const resPropietario = await peticion(CENTRO, CARLOS, PROPIETARIO).attach(
      'imagen',
      pngDePrueba(1024),
      'trabajo.png',
    );
    expect(resPropietario.status).toBe(200);
    expect(resPropietario.body.datos.estilo).toBe('taper');
  });

  it('permisos: sin sesion 401; otro barbero, cliente o barberia ajena responden 404', async () => {
    const luisUsuario = await crearUsuarioDePrueba({
      id: USUARIO_LUIS,
      nombre: 'Luis',
      correo: 'luis.analizar@barberly.test',
    });
    await crearBarberoDePrueba({
      barberiaId: CENTRO,
      usuarioId: luisUsuario.id,
      perfilId: LUIS,
      nombreVisible: 'Luis',
      servicioIds: [IDS_PRUEBA.servicioCorte],
    });

    const sinSesion = await peticion(CENTRO, CARLOS, null).attach(
      'imagen',
      jpegDePrueba(1024),
      'trabajo.jpg',
    );
    expect(sinSesion.status).toBe(401);

    const otroBarberoMismaBarberia = await peticion(CENTRO, CARLOS, USUARIO_LUIS).attach(
      'imagen',
      jpegDePrueba(1024),
      'trabajo.jpg',
    );
    expect(otroBarberoMismaBarberia.status).toBe(404);

    const cliente = await peticion(CENTRO, CARLOS, CLIENTE).attach(
      'imagen',
      jpegDePrueba(1024),
      'trabajo.jpg',
    );
    expect(cliente.status).toBe(404);

    const otraBarberiaPropietario = await peticion(CENTRO, CARLOS, PROPIETARIA_NORTE).attach(
      'imagen',
      jpegDePrueba(1024),
      'trabajo.jpg',
    );
    expect(otraBarberiaPropietario.status).toBe(404);

    const perfilDeOtraBarberia = await peticion(CENTRO, ANDRES, PROPIETARIO).attach(
      'imagen',
      jpegDePrueba(1024),
      'trabajo.jpg',
    );
    expect(perfilDeOtraBarberia.status).toBe(404);

    const barberoOtraBarberia = await peticion(NORTE, CARLOS, USUARIO_ANDRES).attach(
      'imagen',
      jpegDePrueba(1024),
      'trabajo.jpg',
    );
    expect(barberoOtraBarberia.status).toBe(404);

    const uuidInvalido = await peticion(CENTRO, 'no-es-uuid', PROPIETARIO).attach(
      'imagen',
      jpegDePrueba(1024),
      'trabajo.jpg',
    );
    expect(uuidInvalido.status).toBe(404);

    expect(await baseDatos.usoIaAsistida.count()).toBe(0);
  });

  it('valida la imagen por contenido, rechaza > 5 MB y campos extra (422) sin consumir limite', async () => {
    const sinImagen = await peticion().send({});
    expect(sinImagen.status).toBe(422);

    const pdfDisfrazado = await peticion().attach('imagen', pdfDePrueba(), 'falso.jpg');
    expect(pdfDisfrazado.status).toBe(422);

    const gifDisfrazado = await peticion().attach('imagen', gifDePrueba(), 'falso.png');
    expect(gifDisfrazado.status).toBe(422);

    const campoExtra = await peticion()
      .field('extra', '1')
      .attach('imagen', jpegDePrueba(1024), 'trabajo.jpg');
    expect(campoExtra.status).toBe(422);

    const muyGrande = await peticion().attach(
      'imagen',
      jpegDePrueba(CINCO_MB + 1024),
      'grande.jpg',
    );
    expect(muyGrande.status).toBe(422);

    expect(await baseDatos.usoIaAsistida.count()).toBe(0);
  });

  it('con confianza baja no sugiere estilo ni descripcion', async () => {
    fijarProveedorIaAsistida(
      proveedorCon({
        analizarPortafolio: async () => ({
          estilo: 'fade',
          descripcion: 'No deberia devolverse',
          confianza: 'baja',
          rostroFrontal: false,
        }),
      }),
    );

    const res = await peticion().attach('imagen', jpegDePrueba(1024), 'trabajo.jpg');
    expect(res.status).toBe(200);
    expect(res.body.datos).toEqual({
      estilo: null,
      descripcion: null,
      rostroFrontal: false,
    });
  });

  it('limpia HTML y enlaces de la descripcion, la recorta a 120 caracteres y descarta estilos inventados', async () => {
    const descripcionLarga = `<script>alert(1)</script><b>Corte</b> en https://barlis.app ${'degradado limpio '.repeat(15)}`;
    fijarProveedorIaAsistida(
      proveedorCon({
        analizarPortafolio: async () => ({
          estilo: 'estilo-inventado',
          descripcion: descripcionLarga,
          confianza: 'alta',
          rostroFrontal: false,
        }),
      }),
    );

    const res = await peticion().attach('imagen', jpegDePrueba(1024), 'trabajo.jpg');
    expect(res.status).toBe(200);
    expect(res.body.datos.estilo).toBeNull();
    expect(res.body.datos.descripcion).toBeTypeOf('string');
    expect(res.body.datos.descripcion.length).toBeLessThanOrEqual(120);
    expect(res.body.datos.descripcion).not.toMatch(/[<>]|https?:/i);
  });

  it('falla o timeout (> 8 s) de la IA responde 503 IA_NO_DISPONIBLE, no descuenta limite ni guarda nada', async () => {
    const warn = vi.spyOn(registro, 'warn').mockImplementation(() => undefined);
    fijarProveedorIaAsistida(
      proveedorCon({
        analizarPortafolio: async () => {
          throw new Error('Fallo de red con datos sensibles');
        },
      }),
    );

    const resFallo = await peticion().attach('imagen', jpegDePrueba(1024), 'trabajo.jpg');
    expect(resFallo.status).toBe(503);
    expect(resFallo.body.error.codigo).toBe('IA_NO_DISPONIBLE');
    expect(await baseDatos.usoIaAsistida.count()).toBe(0);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('datos sensibles');

    // Timeout
    configuracion.IA_SUGERENCIA_TIEMPO_MAXIMO_MS = 40;
    fijarProveedorIaAsistida(
      proveedorCon({
        analizarPortafolio: () =>
          new Promise((resolver) => {
            setTimeout(
              () =>
                resolver({
                  estilo: 'fade',
                  descripcion: 'Tardia',
                  confianza: 'alta',
                  rostroFrontal: false,
                }),
              300,
            );
          }),
      }),
    );

    const resTimeout = await peticion().attach('imagen', jpegDePrueba(1024), 'trabajo.jpg');
    expect(resTimeout.status).toBe(503);
    expect(resTimeout.body.error.codigo).toBe('IA_NO_DISPONIBLE');
    expect(await baseDatos.usoIaAsistida.count()).toBe(0);
    expect(await baseDatos.fotoPortafolio.count()).toBe(0);
  });

  it('salida fuera del esquema Zod responde 503 sin descontar el limite', async () => {
    fijarProveedorIaAsistida(
      proveedorCon({
        analizarPortafolio: async () =>
          ({
            estilo: 'fade',
            descripcion: 'Ok',
            confianza: 'alta',
            rostroFrontal: false,
            claveExtraNoPermitida: true,
          }) as unknown as Awaited<ReturnType<ProveedorIaAsistida['analizarPortafolio']>>,
      }),
    );

    const res = await peticion().attach('imagen', jpegDePrueba(1024), 'trabajo.jpg');
    expect(res.status).toBe(503);
    expect(res.body.error.codigo).toBe('IA_NO_DISPONIBLE');
    expect(await baseDatos.usoIaAsistida.count()).toBe(0);
  });

  it('respeta el limite mensual por barberia (America/Guayaquil) y aisla cada barberia', async () => {
    configuracion.IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL = 2;
    const llamada = vi.fn(async () => ({
      estilo: 'fade',
      descripcion: 'Corte degradado.',
      confianza: 'alta' as const,
      rostroFrontal: false,
    }));
    fijarProveedorIaAsistida(proveedorCon({ analizarPortafolio: llamada }));

    expect(
      (await peticion(CENTRO, CARLOS, USUARIO_CARLOS).attach('imagen', jpegDePrueba(1024), '1.jpg'))
        .status,
    ).toBe(200);
    expect(
      (await peticion(CENTRO, CARLOS, PROPIETARIO).attach('imagen', jpegDePrueba(1024), '2.jpg'))
        .status,
    ).toBe(200);

    // 3ra llamada en el mismo mes: 429 sin invocar a Gemini.
    const bloqueada = await peticion(CENTRO, CARLOS, USUARIO_CARLOS).attach(
      'imagen',
      jpegDePrueba(1024),
      '3.jpg',
    );
    expect(bloqueada.status).toBe(429);
    expect(bloqueada.body.error.codigo).toBe('LIMITE_IA_ALCANZADO');
    expect(bloqueada.body.error.detalles).toEqual({ renuevaEn: INICIO_ENERO });
    expect(llamada).toHaveBeenCalledTimes(2);

    // Otra barberia tiene su propio limite intacto.
    const otraBarberia = await peticion(NORTE, ANDRES, USUARIO_ANDRES).attach(
      'imagen',
      jpegDePrueba(1024),
      'otra.jpg',
    );
    expect(otraBarberia.status).toBe(200);
    expect(llamada).toHaveBeenCalledTimes(3);

    // Al cambiar al 1 de enero (00:00 America/Guayaquil = 05:00 UTC), el cupo se renueva.
    fijarAhora(new Date(INICIO_ENERO));
    const mesNuevo = await peticion(CENTRO, CARLOS, USUARIO_CARLOS).attach(
      'imagen',
      jpegDePrueba(1024),
      'enero.jpg',
    );
    expect(mesNuevo.status).toBe(200);
    expect(llamada).toHaveBeenCalledTimes(4);
  });

  it('aplica el tope de subidas simultaneas en memoria (429 DEMASIADAS_SOLICITUDES)', async () => {
    const liberadores: (() => void)[] = [];
    for (let i = 0; i < LECTURAS_POR_USUARIO; i += 1) {
      const liberar = reservarLecturaMultipart(USUARIO_CARLOS);
      expect(liberar).not.toBeNull();
      if (liberar) liberadores.push(liberar);
    }

    try {
      const res = await peticion().attach('imagen', jpegDePrueba(1024), 'trabajo.jpg');
      expect(res.status).toBe(429);
      expect(res.body.error.codigo).toBe('DEMASIADAS_SOLICITUDES');
    } finally {
      for (const liberar of liberadores) liberar();
    }
  });

  it('S2: cuando puedeUsarSugerenciasIa devuelve false, omite estilo y descripcion pero conserva rostroFrontal (todos los planes)', async () => {
    fijarAccesoSugerenciasIa(() => false);
    fijarProveedorIaAsistida(
      proveedorCon({
        analizarPortafolio: async () => ({
          estilo: 'fade',
          descripcion: 'Degradado.',
          confianza: 'alta',
          rostroFrontal: true,
        }),
      }),
    );

    const res = await peticion().attach('imagen', jpegDePrueba(1024), 'trabajo.jpg');
    expect(res.status).toBe(200);
    expect(res.body.datos).toEqual({
      estilo: null,
      descripcion: null,
      rostroFrontal: true,
    });
  });

  it('T8.48: devuelve rostroFrontal=true tambien con confianza baja o con sugerencias activas, sin guardar la foto', async () => {
    fijarProveedorIaAsistida(
      proveedorCon({
        analizarPortafolio: async () => ({
          estilo: 'fade',
          descripcion: 'Fade medio con contorno limpio.',
          confianza: 'baja',
          rostroFrontal: true,
        }),
      }),
    );

    const conConfianzaBaja = await peticion().attach('imagen', jpegDePrueba(1024), 'rostro.jpg');
    expect(conConfianzaBaja.status).toBe(200);
    expect(conConfianzaBaja.body.datos).toEqual({
      estilo: null,
      descripcion: null,
      rostroFrontal: true,
    });

    fijarProveedorIaAsistida(
      proveedorCon({
        analizarPortafolio: async () => ({
          estilo: 'fade',
          descripcion: 'Fade medio con contorno limpio.',
          confianza: 'alta',
          rostroFrontal: true,
        }),
      }),
    );

    const conConfianzaAlta = await peticion().attach('imagen', jpegDePrueba(1024), 'rostro2.jpg');
    expect(conConfianzaAlta.status).toBe(200);
    expect(conConfianzaAlta.body.datos).toEqual({
      estilo: 'fade',
      descripcion: 'Fade medio con contorno limpio.',
      rostroFrontal: true,
    });
    expect(await baseDatos.fotoPortafolio.count()).toBe(0);
    expect(almacen.guardados).toHaveLength(0);
  });
});
