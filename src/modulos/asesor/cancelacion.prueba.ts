// D-129 (asesor.md, Fase 4): cancelar el analisis al cerrar la conexion y topes de intentos por
// hora y por dia. Solo con dobles de ProveedorAsesorEstilo; nunca llama a Gemini.
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { exigirCupoIntentoAsesor, reiniciarLimites } from '../../compartido/limites';
import {
  type EntradaAsesorEstilo,
  type EntradaAsesorEstilos,
  fijarProveedorAsesorEstilo,
  type OpcionesLlamadaAsesor,
  type SalidaAsesorEstilo,
  type SalidaAsesorEstilos,
} from '../../compartido/proveedores-ia/proveedor';
import { ProveedorSimulado } from '../../compartido/proveedores-ia/proveedor-simulado';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarProveedorAsesorDePrueba,
  gifDePrueba,
  instalarProveedorAsesorDePrueba,
  jpegDePrueba,
  proveedorAsesorDePrueba as proveedor,
  UN_MB,
  crearBarberiaQueOfreceDePrueba,
} from '../../pruebas/asesor-estilo';
import {
  banderasDePrueba as banderas,
  desinstalarBanderasDePrueba,
  instalarBanderasDePrueba,
} from '../../pruebas/banderas';
import { escenarioBase, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import { capturarRegistro } from '../../pruebas/rastros';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA_APP = '/api/v1/asesor-estilo';
const CLIENTE = IDS_PRUEBA.cliente;
const RUTA_BARBERIA = `/api/v1/barberias/${IDS_PRUEBA.barberia}/asesor-estilo`;

const AHORA = new Date('2026-12-01T10:00:00-05:00');
const MEDIANOCHE = '2026-12-02T05:00:00.000Z';
const minutos = (n: number) => new Date(AHORA.getTime() + n * 60_000);

// El primer analisis se queda esperando (o responde enseguida); los siguientes usan el simulado.
class ProveedorEnEspera extends ProveedorSimulado {
  senal: AbortSignal | undefined;
  foto: Buffer | undefined;
  llamadas = 0;
  private avisarLlegada: () => void = () => undefined;
  readonly llego = new Promise<void>((resolver) => {
    this.avisarLlegada = resolver;
  });

  constructor(private readonly colgar: boolean) {
    super();
  }

  private esperar<T>(
    foto: Buffer | undefined,
    opciones: OpcionesLlamadaAsesor | undefined,
    respuesta: () => Promise<T>,
  ): Promise<T> {
    this.llamadas += 1;
    if (this.llamadas > 1) return respuesta();
    this.senal = opciones?.senal;
    this.foto = foto;
    this.avisarLlegada();
    return this.colgar ? new Promise<T>(() => undefined) : respuesta();
  }

  override analizar(
    entrada: EntradaAsesorEstilo,
    opciones?: OpcionesLlamadaAsesor,
  ): Promise<SalidaAsesorEstilo> {
    return this.esperar(entrada.fotos[0]?.imagen, opciones, () => super.analizar(entrada));
  }

  override analizarEstilos(
    entrada: EntradaAsesorEstilos,
    opciones?: OpcionesLlamadaAsesor,
  ): Promise<SalidaAsesorEstilos> {
    return this.esperar(entrada.fotos[0]?.imagen, opciones, () => super.analizarEstilos(entrada));
  }
}

function instalarEnEspera(colgar = true): ProveedorEnEspera {
  const doble = new ProveedorEnEspera(colgar);
  fijarProveedorAsesorEstilo(doble);
  return doble;
}

const abortada = (senal: AbortSignal | undefined) =>
  new Promise<void>((resolver) => {
    if (!senal) throw new Error('El proveedor no recibio la senal');
    if (senal.aborted) resolver();
    else senal.addEventListener('abort', () => resolver(), { once: true });
  });

let servidor: http.Server;
let puerto: number;
let limiteOriginal: number;

// Peticion real que la prueba puede cortar a mitad.
function abrirConsulta(ruta: string, foto: Buffer = jpegDePrueba()) {
  const frontera = '----BarberlyCancelacion';
  const cuerpo = Buffer.concat([
    Buffer.from(
      `--${frontera}\r\nContent-Disposition: form-data; name="frente"; filename="rostro.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`,
    ),
    foto,
    Buffer.from(`\r\n--${frontera}--\r\n`),
  ]);
  const peticion = http.request({
    hostname: '127.0.0.1',
    port: puerto,
    path: ruta,
    method: 'POST',
    agent: false,
    headers: {
      ...cabeceraDePrueba(tokenDePrueba(CLIENTE)),
      'Content-Type': `multipart/form-data; boundary=${frontera}`,
      'Content-Length': String(cuerpo.length),
    },
  });
  const respuesta = new Promise<{ estado?: number; cuerpo: string; errorRed?: string }>(
    (resolver) => {
      peticion.on('response', (res) => {
        const trozos: Buffer[] = [];
        res.on('data', (trozo: Buffer) => trozos.push(trozo));
        res.on('end', () =>
          resolver({ estado: res.statusCode, cuerpo: Buffer.concat(trozos).toString('utf8') }),
        );
      });
      peticion.on('error', (error) => resolver({ cuerpo: '', errorRed: error.message }));
    },
  );
  peticion.end(cuerpo);
  return { peticion, respuesta };
}

function consultar(ruta: string, foto: Buffer = jpegDePrueba()) {
  return request(app)
    .post(ruta)
    .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
    .attach('frente', foto, { filename: 'rostro.jpg', contentType: 'image/jpeg' });
}

const consultasGuardadas = () => baseDatos.consultaEstilo.count();

// Intentos que llegan al proveedor y fallan: cuentan para el tope de intentos y no para el diario.
async function intentosFallidos(cantidad: number, ruta = RUTA_APP) {
  for (let i = 0; i < cantidad; i += 1) {
    const respuesta = await consultar(ruta);
    expect(respuesta.status).toBe(503);
  }
}

beforeAll(async () => {
  limiteOriginal = configuracion.IA_LIMITE_ANALISIS_DIARIO;
  servidor = http.createServer(app);
  await new Promise<void>((resolver) => servidor.listen(0, '127.0.0.1', resolver));
  puerto = (servidor.address() as AddressInfo).port;
});

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  // D-131: sin cortes marcados el asesor recomienda servicios, que es lo que prueba este archivo; el
  // flujo por cortes se prueba en barberia-cortes.prueba.ts.
  await baseDatos.servicio.updateMany({ data: { etiquetasEstilo: [] } });
  // El asesor sin barberia si necesita cortes ofrecidos.
  await crearBarberiaQueOfreceDePrueba();
  await baseDatos.usuario.update({
    where: { id: CLIENTE },
    data: { consentimientoIaEn: new Date('2026-11-01T15:00:00.000Z') },
  });
  instalarProveedorAsesorDePrueba();
  instalarBanderasDePrueba();
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
  desinstalarProveedorAsesorDePrueba();
  desinstalarBanderasDePrueba();
  configuracion.IA_LIMITE_ANALISIS_DIARIO = limiteOriginal;
  vi.restoreAllMocks();
});

afterAll(async () => {
  await new Promise<void>((resolver) => servidor.close(() => resolver()));
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('D-129: cancelar el analisis al cerrar la conexion', () => {
  it.each([
    ['sin barberia', RUTA_APP],
    ['desde una barberia', RUTA_BARBERIA],
  ])(
    'RN-IA-A, RN-IA-C, RN-27 (%s): aborta al proveedor, no guarda ni descuenta, libera y limpia',
    async (_flujo, ruta) => {
      const doble = instalarEnEspera();
      const captura = capturarRegistro();
      try {
        const { peticion } = abrirConsulta(ruta);
        await doble.llego;
        expect(doble.senal?.aborted).toBe(false);
        peticion.destroy();
        await abortada(doble.senal);

        await vi.waitFor(() => expect(doble.foto?.every((byte) => byte === 0)).toBe(true));
        expect(await consultasGuardadas()).toBe(0);
        const logs = captura.lineas.join('\n');
        expect(logs).not.toContain('Asesor de estilo no disponible');
        expect(logs).not.toContain('Error inesperado');
        expect(logs).not.toContain('"estado":500');

        // La consulta en curso quedo libre: la siguiente entra enseguida y es la unica guardada.
        const siguiente = await consultar(ruta);
        expect(siguiente.status).toBe(200);
        expect(await consultasGuardadas()).toBe(1);
      } finally {
        captura.restaurar();
      }
    },
  );

  it.each([
    ['sin barberia', RUTA_APP],
    ['desde una barberia', RUTA_BARBERIA],
  ])(
    'D-129 (%s): si se cancela con la respuesta del proveedor ya en mano, tampoco se guarda',
    async (_flujo, ruta) => {
      const doble = instalarEnEspera(false);
      let cortar: () => void = () => undefined;
      vi.spyOn(banderas, 'activa').mockImplementation(async () => {
        cortar();
        await abortada(doble.senal);
        return true;
      });
      const captura = capturarRegistro();
      try {
        const { peticion, respuesta } = abrirConsulta(ruta);
        cortar = () => peticion.destroy();
        expect((await respuesta).estado).toBeUndefined();
        await abortada(doble.senal);
        await vi.waitFor(() => expect(doble.foto?.every((byte) => byte === 0)).toBe(true));
        expect(await consultasGuardadas()).toBe(0);
        expect(captura.lineas.join('\n')).not.toContain('Error inesperado');
      } finally {
        captura.restaurar();
      }
    },
  );

  it('el cierre normal de la conexion despues de responder no cancela nada', async () => {
    const doble = instalarEnEspera(false);
    const { respuesta } = abrirConsulta(RUTA_APP);
    expect((await respuesta).estado).toBe(200);
    await vi.waitFor(
      () =>
        new Promise<void>((resolver, rechazar) =>
          servidor.getConnections((error, total) =>
            error || total > 0 ? rechazar(new Error('sigue abierta')) : resolver(),
          ),
        ),
    );
    expect(doble.senal?.aborted).toBe(false);
    expect(await consultasGuardadas()).toBe(1);
  });
});

describe('D-129: cancelar durante la demora del proveedor simulado', () => {
  it.each([
    ['sin barberia', RUTA_APP, 'analizarEstilos' as const],
    ['desde una barberia', RUTA_BARBERIA, 'analizar' as const],
  ])('RN-IA-A (%s): no guarda ni descuenta y libera la consulta', async (_flujo, ruta, metodo) => {
    const lento = new ProveedorSimulado({ demoraMs: 60_000 });
    const llamada = vi.spyOn(lento, metodo);
    fijarProveedorAsesorEstilo(lento);
    configuracion.IA_LIMITE_ANALISIS_DIARIO = 1;

    const { peticion } = abrirConsulta(ruta);
    await vi.waitFor(() => expect(llamada).toHaveBeenCalled());
    const senal = llamada.mock.calls[0]?.[1]?.senal;
    peticion.destroy();
    await abortada(senal);
    await expect(llamada.mock.results[0]?.value).rejects.toThrow('cancelada');
    expect(await consultasGuardadas()).toBe(0);

    // Con tope diario 1, si la cancelada hubiera contado esta se rechazaria.
    instalarProveedorAsesorDePrueba();
    expect((await consultar(ruta)).status).toBe(200);
    expect(await consultasGuardadas()).toBe(1);
  });
});

describe('D-129: topes de intentos al asesor', () => {
  it('10 por hora entre los dos flujos: el 429 trae renuevaEn y llega con el cuerpo leido', async () => {
    proveedor.fallar('rechazo');
    for (let i = 0; i < 10; i += 1) {
      fijarAhora(minutos(i));
      await intentosFallidos(1, i % 2 === 0 ? RUTA_APP : RUTA_BARBERIA);
    }
    const llamadas = () => proveedor.llamadas.length + proveedor.llamadasEstilos.length;
    const antes = llamadas();

    fijarAhora(minutos(10));
    const { respuesta } = abrirConsulta(
      RUTA_APP,
      Buffer.concat([jpegDePrueba(), Buffer.alloc(UN_MB)]),
    );
    const resultado = await respuesta;
    expect(resultado.errorRed).toBeUndefined();
    expect(resultado.estado).toBe(429);
    expect(JSON.parse(resultado.cuerpo).error).toMatchObject({
      codigo: 'DEMASIADAS_SOLICITUDES',
      detalles: { renuevaEn: minutos(60).toISOString() },
    });
    expect(llamadas()).toBe(antes);

    // A esa hora ya cabe otro intento.
    fijarAhora(minutos(60));
    await intentosFallidos(1);
  });

  it('20 por dia local: renuevaEn es la medianoche de Guayaquil', async () => {
    proveedor.fallar('rechazo');
    await intentosFallidos(10);
    fijarAhora(minutos(120));
    await intentosFallidos(10, RUTA_BARBERIA);

    fijarAhora(minutos(240));
    const bloqueado = await consultar(RUTA_APP);
    expect(bloqueado.status).toBe(429);
    expect(bloqueado.body.error.detalles).toEqual({ renuevaEn: MEDIANOCHE });

    fijarAhora(new Date(MEDIANOCHE));
    await intentosFallidos(1);
  });

  it('ningun tope frena antes que IA_LIMITE_ANALISIS_DIARIO cuando se configura mas alto', async () => {
    configuracion.IA_LIMITE_ANALISIS_DIARIO = 25;
    proveedor.fallar('rechazo');
    await intentosFallidos(25);
    const siguiente = await consultar(RUTA_APP);
    expect(siguiente.status).toBe(429);
    expect(siguiente.body.error.codigo).toBe('DEMASIADAS_SOLICITUDES');
  });

  it('lo que no llega al proveedor no cuenta', async () => {
    for (let i = 0; i < 11; i += 1) {
      const respuesta = await consultar(RUTA_APP, gifDePrueba());
      expect(respuesta.status).toBe(422);
    }
    proveedor.fallar('rechazo');
    await intentosFallidos(10);
  });

  it('al llenarse la memoria del contador no expulsa a quien acaba de pedir', () => {
    reiniciarLimites();
    const dia = { inicio: new Date(AHORA.getTime() - 1), renuevaEn: new Date(MEDIANOCHE) };
    const pedir = (usuarioId: string) => exigirCupoIntentoAsesor(usuarioId, dia);
    for (let i = 0; i < 10; i += 1) pedir('frecuente');
    for (let i = 0; i < 9_999; i += 1) pedir(`otro-${i}`);
    // Aunque es el mas antiguo en entrar, acaba de pedir: al entrar uno nuevo sale otro.
    expect(() => pedir('frecuente')).toThrow();
    pedir('nuevo');
    expect(() => pedir('frecuente')).toThrow();
  });

  it('un intento cancelado cuenta para el tope', async () => {
    const doble = instalarEnEspera();
    const { peticion } = abrirConsulta(RUTA_APP);
    await doble.llego;
    peticion.destroy();
    await abortada(doble.senal);

    fijarProveedorAsesorEstilo(proveedor);
    proveedor.fallar('rechazo');
    await intentosFallidos(9);
    expect((await consultar(RUTA_APP)).status).toBe(429);
  });
});
