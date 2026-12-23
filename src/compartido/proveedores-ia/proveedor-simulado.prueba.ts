// IA_SIMULADO_DEMORA_MS (asesor.md, Fase 4, D-129): demora a proposito del ProveedorSimulado.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EntradaAsesorEstilo, EntradaAsesorEstilos } from './proveedor';
import { ProveedorSimulado } from './proveedor-simulado';

const ENTRADA: EntradaAsesorEstilo = { fotos: [], catalogo: [] };
const ENTRADA_ESTILOS: EntradaAsesorEstilos = { fotos: [], estilos: [] };

// Se anota en cuanto resuelve, para comprobar que aun no lo hizo.
function seguir(promesa: Promise<unknown>): { lista: boolean } {
  const estado = { lista: false };
  void promesa.then(() => {
    estado.lista = true;
  });
  return estado;
}

const LLAMADAS = [
  ['analizar', (p: ProveedorSimulado) => p.analizar(ENTRADA)],
  ['analizarEstilos', (p: ProveedorSimulado) => p.analizarEstilos(ENTRADA_ESTILOS)],
  ['generarPruebatelo', (p: ProveedorSimulado) => p.generarPruebatelo()],
] as const;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('D-129: demora del proveedor simulado', () => {
  it.each(LLAMADAS)('%s: sin demora responde sin temporizadores', async (_nombre, llamar) => {
    const respuesta = llamar(new ProveedorSimulado());
    expect(vi.getTimerCount()).toBe(0);
    await expect(respuesta).resolves.toBeDefined();
  });

  it.each(LLAMADAS)('%s: con demora espera ese tiempo', async (_nombre, llamar) => {
    const estado = seguir(llamar(new ProveedorSimulado({ demoraMs: 5_000 })));
    await vi.advanceTimersByTimeAsync(4_999);
    expect(estado.lista).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(estado.lista).toBe(true);
  });

  it.each([
    ['analizar', (p: ProveedorSimulado, senal: AbortSignal) => p.analizar(ENTRADA, { senal })],
    [
      'analizarEstilos',
      (p: ProveedorSimulado, senal: AbortSignal) => p.analizarEstilos(ENTRADA_ESTILOS, { senal }),
    ],
  ])('%s: al cancelar deja de esperar y limpia el temporizador', async (_nombre, llamar) => {
    const control = new AbortController();
    const respuesta = llamar(new ProveedorSimulado({ demoraMs: 60_000 }), control.signal);
    const rechazada = expect(respuesta).rejects.toThrow('cancelada');
    expect(vi.getTimerCount()).toBe(1);

    control.abort();

    await rechazada;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('con la senal ya abortada no llega a esperar', async () => {
    const proveedor = new ProveedorSimulado({ demoraMs: 60_000 });

    await expect(proveedor.analizar(ENTRADA, { senal: AbortSignal.abort() })).rejects.toThrow();
    expect(vi.getTimerCount()).toBe(0);
  });
});
