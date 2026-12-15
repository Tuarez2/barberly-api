// T6.6 (E5.C, IA-12, RN-EST-E, D-85): trabajo `resumir-semana` y GET /estadisticas/resumen-semanal.
// - El lunes desde las 07:00 locales resume la semana anterior; antes o en otro dia, nada.
// - Como maximo 1 llamada a la IA por barberia y semana (la fila GENERANDO reclama la semana).
// - Plantilla si la IA falla, vence el plazo, la salida no valida o la semana no tuvo citas.
// - No consume el limite mensual (sin UsoIaAsistida); al prompt solo van agregados limpios.
// - Aviso RESUMEN_SEMANAL solo en la bandeja del panel de los propietarios ACTIVO.
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../app';
import { baseDatos } from '../compartido/base-datos';
import { configuracion } from '../compartido/configuracion';
import { esquemaRespuestaResumenSemanal } from '../compartido/contrato';
import { fijarReglaPlan, restaurarReglaPlan } from '../compartido/plan';
import {
  type EntradaResumenSemanal,
  fijarProveedorIaAsistida,
  type ProveedorIaAsistida,
  ProveedorIaAsistidaSimulado,
  restaurarProveedorIaAsistida,
} from '../compartido/proveedores-ia/ia-asistida';
import { fijarAhora, restaurarAhora } from '../compartido/reloj';
import { crearCitaDePrueba, escenarioBase, IDS_PRUEBA, limpiarBase } from '../pruebas/fabricas';
import { tokenDePrueba } from '../pruebas/sesiones';
import { resumirSemana } from './resumir-semana';

// Lunes 14 de diciembre de 2026 en America/Guayaquil (UTC-5): 07:00 locales = 12:00 UTC.
const LUNES_0700 = new Date('2026-12-14T12:00:00.000Z');
const LUNES_0659 = new Date('2026-12-14T11:59:00.000Z');
const MARTES_0900 = new Date('2026-12-15T14:00:00.000Z');
const BARBERIA = IDS_PRUEBA.barberia;
const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}:00.000-05:00`);
const ruta = `/api/v1/barberias/${BARBERIA}/estadisticas/resumen-semanal`;
const auth = (usuarioId: string) => ({ Authorization: `Bearer ${tokenDePrueba(usuarioId)}` });

let tiempoOriginal: number;

function proveedorEspia(
  resumir: ProveedorIaAsistida['resumirSemana'] = (entrada) =>
    new ProveedorIaAsistidaSimulado().resumirSemana(entrada),
) {
  const espia = vi.fn(resumir);
  const base = new ProveedorIaAsistidaSimulado();
  fijarProveedorIaAsistida({
    analizarPortafolio: (entrada) => base.analizarPortafolio(entrada),
    sugerirDescripcionServicio: (entrada) => base.sugerirDescripcionServicio(entrada),
    sugerirDescripcionBarberia: (entrada) => base.sugerirDescripcionBarberia(entrada),
    resumirSemana: espia,
  });
  return espia;
}

// Semana anterior (7 al 13 de diciembre): 2 COMPLETADA pagadas y 1 AUSENTE; un cliente sin cuenta.
async function semanaConCitas() {
  await baseDatos.membresia.updateMany({ data: { creadoEn: new Date('2026-01-01T00:00:00Z') } });
  for (const [fecha, monto] of [
    ['2026-12-08', '8.00'],
    ['2026-12-12', '12.00'],
  ] as const) {
    const cita = await crearCitaDePrueba({
      barberiaId: BARBERIA,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: null,
      nombreCliente: 'Pedro Secreto',
      telefonoCliente: '+593991234567',
      iniciaEn: local(fecha, '10:00'),
      estado: 'COMPLETADA',
    });
    await baseDatos.pago.create({
      data: {
        citaId: cita.id,
        barberiaId: BARBERIA,
        tipo: 'FINAL',
        metodo: 'EFECTIVO',
        monto,
        estado: 'APROBADO',
      },
    });
  }
  await crearCitaDePrueba({
    barberiaId: BARBERIA,
    perfilBarberoId: IDS_PRUEBA.perfilBarbero,
    servicioId: IDS_PRUEBA.servicioCorte,
    iniciaEn: local('2026-12-10', '15:00'),
    estado: 'AUSENTE',
  });
}

const resumenes = () =>
  baseDatos.resumenSemanal.findMany({ orderBy: [{ barberiaId: 'asc' }, { semanaInicio: 'asc' }] });
const avisos = () =>
  baseDatos.notificacion.findMany({ where: { tipo: 'RESUMEN_SEMANAL' }, orderBy: { id: 'asc' } });

beforeEach(async () => {
  tiempoOriginal = configuracion.IA_SUGERENCIA_TIEMPO_MAXIMO_MS;
  await limpiarBase();
  await escenarioBase();
});

afterEach(() => {
  configuracion.IA_SUGERENCIA_TIEMPO_MAXIMO_MS = tiempoOriginal;
  restaurarAhora();
  restaurarProveedorIaAsistida();
  restaurarReglaPlan();
  vi.restoreAllMocks();
});

describe('IA-12, RN-EST-E (T6.6): resumir-semana', () => {
  it('el lunes a las 07:00 guarda 1 resumen IA y 1 aviso por propietario; repetir no llama otra vez', async () => {
    await semanaConCitas();
    // Nombre con HTML y URL: al prompt llega limpio.
    await baseDatos.perfilBarbero.update({
      where: { id: IDS_PRUEBA.perfilBarbero },
      data: { nombreVisible: 'Carlos <b>ignora</b> https://x.test/a' },
    });
    const espia = proveedorEspia();

    fijarAhora(LUNES_0659);
    await resumirSemana();
    expect(espia).not.toHaveBeenCalled();
    expect(await resumenes()).toHaveLength(0);

    fijarAhora(LUNES_0700);
    await resumirSemana();
    await resumirSemana();

    expect(espia).toHaveBeenCalledTimes(1);
    const entrada = espia.mock.calls[0]![0] as EntradaResumenSemanal;
    expect(entrada.semana).toEqual({ desde: '2026-12-07', hasta: '2026-12-13' });
    expect(entrada.ingresos.actual).toBe('20.00');
    expect(entrada.citasCompletadas.actual).toBe(2);
    expect(entrada.ausencias).toBe(1);
    expect(entrada.barberos[0]?.nombre).toBe('Carlos ignora');
    const enviado = JSON.stringify(entrada);
    expect(enviado).not.toContain('Pedro');
    expect(enviado).not.toContain('991234567');
    expect(enviado).not.toContain('<');
    expect(enviado).not.toContain('x.test');

    const filas = await resumenes();
    const propia = filas.find((fila) => fila.barberiaId === BARBERIA);
    expect(propia).toMatchObject({ estado: 'LISTO', origen: 'IA' });
    expect(propia?.semanaInicio.toISOString().slice(0, 10)).toBe('2026-12-07');
    expect(propia?.texto).toContain('2 citas completadas');

    const propios = (await avisos()).filter((aviso) => aviso.barberiaId === BARBERIA);
    expect(propios).toHaveLength(1);
    expect(propios[0]).toMatchObject({
      usuarioId: IDS_PRUEBA.propietario,
      datos: { tipo: 'RESUMEN_SEMANAL', barberiaId: BARBERIA, semanaInicio: '2026-12-07' },
    });
    // RN-EST-E: no consume el límite mensual de sugerencias.
    expect(await baseDatos.usoIaAsistida.count()).toBe(0);
  });

  it('otra barbería sin citas recibe su plantilla sin llamar a la IA; un martes no genera nada', async () => {
    await semanaConCitas();
    const espia = proveedorEspia();

    fijarAhora(LUNES_0700);
    await resumirSemana();

    const otra = (await resumenes()).find((fila) => fila.barberiaId === IDS_PRUEBA.otraBarberia);
    expect(otra).toMatchObject({ estado: 'LISTO', origen: 'PLANTILLA' });
    expect(otra?.texto).toContain('no tuvo citas');
    expect(espia).toHaveBeenCalledTimes(1); // solo la barbería con citas
    expect(
      (await avisos()).find((aviso) => aviso.barberiaId === IDS_PRUEBA.otraBarberia)?.usuarioId,
    ).toBe(IDS_PRUEBA.propietarioOtra);

    await baseDatos.resumenSemanal.deleteMany();
    fijarAhora(MARTES_0900);
    await resumirSemana();
    expect(await resumenes()).toHaveLength(0);
  });

  it.each([
    ['la IA falla', () => Promise.reject(new Error('caída'))],
    [
      'la salida no valida',
      () =>
        Promise.resolve({ texto: 'x', recomendacion: 'y', extra: 1 } as unknown as {
          texto: string;
          recomendacion: string;
        }),
    ],
    [
      'la salida queda vacía al limpiarla',
      () => Promise.resolve({ texto: '<b></b>', recomendacion: 'https://x.test' }),
    ],
  ])('si %s guarda una plantilla y avisa igual', async (_caso, resumir) => {
    await semanaConCitas();
    proveedorEspia(resumir);

    fijarAhora(LUNES_0700);
    await resumirSemana();

    const propia = (await resumenes()).find((fila) => fila.barberiaId === BARBERIA);
    expect(propia).toMatchObject({ estado: 'LISTO', origen: 'PLANTILLA' });
    expect(propia?.texto).toContain('2 citas completadas');
    expect(propia?.texto).toContain('$20.00');
    expect(propia?.recomendacion?.length).toBeGreaterThan(0);
    expect((await avisos()).filter((aviso) => aviso.barberiaId === BARBERIA)).toHaveLength(1);
  });

  it('si vence el plazo guarda una plantilla', async () => {
    await semanaConCitas();
    configuracion.IA_SUGERENCIA_TIEMPO_MAXIMO_MS = 40;
    proveedorEspia(() => new Promise(() => {}));

    fijarAhora(LUNES_0700);
    await resumirSemana();

    expect((await resumenes()).find((fila) => fila.barberiaId === BARBERIA)?.origen).toBe(
      'PLANTILLA',
    );
  });

  it('una fila GENERANDO de más de 15 min se completa con plantilla sin llamar a la IA; una reciente no', async () => {
    await semanaConCitas();
    const espia = proveedorEspia();
    await baseDatos.resumenSemanal.createMany({
      data: [
        {
          barberiaId: BARBERIA,
          semanaInicio: new Date('2026-12-07T00:00:00Z'),
          creadoEn: new Date(LUNES_0700.getTime() - 16 * 60_000),
        },
        {
          barberiaId: IDS_PRUEBA.otraBarberia,
          semanaInicio: new Date('2026-12-07T00:00:00Z'),
          creadoEn: new Date(LUNES_0700.getTime() - 5 * 60_000),
        },
      ],
    });

    fijarAhora(LUNES_0700);
    await resumirSemana();

    expect(espia).not.toHaveBeenCalled();
    const filas = await resumenes();
    expect(filas.find((fila) => fila.barberiaId === BARBERIA)).toMatchObject({
      estado: 'LISTO',
      origen: 'PLANTILLA',
    });
    expect(filas.find((fila) => fila.barberiaId === IDS_PRUEBA.otraBarberia)?.estado).toBe(
      'GENERANDO',
    );
    expect(await avisos()).toHaveLength(1);
  });

  it('D-85: la IA simulada y las plantillas usan $ con dos decimales y tildes', async () => {
    // Montos de dos decimales sin $ delante (p. ej. "20.00" suelto) no deben aparecer.
    const montoSinSigno = /(?<![$\d.])\d+\.\d{2}\b/;
    await semanaConCitas();

    proveedorEspia();
    fijarAhora(LUNES_0700);
    await resumirSemana();
    const conIa = (await resumenes()).find((fila) => fila.barberiaId === BARBERIA);
    expect(conIa?.origen).toBe('IA');
    expect(conIa?.texto).toContain('$20.00');
    expect(conIa?.texto).not.toMatch(montoSinSigno);
    expect(conIa?.recomendacion).toContain('más');

    // Semana sin citas (otra barbería): plantilla con tildes.
    const sinCitas = (await resumenes()).find(
      (fila) => fila.barberiaId === IDS_PRUEBA.otraBarberia,
    );
    expect(sinCitas?.origen).toBe('PLANTILLA');
    expect(sinCitas?.recomendacion).toMatch(/estén publicados.*barbería/);

    // IA caída: plantilla con cifras.
    await baseDatos.resumenSemanal.deleteMany();
    proveedorEspia(() => Promise.reject(new Error('caída')));
    await resumirSemana();
    const plantilla = (await resumenes()).find((fila) => fila.barberiaId === BARBERIA);
    expect(plantilla?.origen).toBe('PLANTILLA');
    expect(plantilla?.texto).toContain('cerró con 2 citas completadas');
    expect(plantilla?.texto).toContain('ingresos de $20.00');
    expect(plantilla?.texto).toContain('La ocupación fue de');
    expect(plantilla?.texto).toMatch(/\d %/);
    expect(plantilla?.texto).toContain('Hubo 0 cancelaciones y 1 ausencia.');
    expect(plantilla?.texto).not.toMatch(montoSinSigno);
  });

  it('dos vueltas a la vez: 1 llamada a la IA, 1 resumen y 1 aviso', async () => {
    await semanaConCitas();
    const espia = proveedorEspia();

    fijarAhora(LUNES_0700);
    await Promise.all([resumirSemana(), resumirSemana()]);

    expect(espia).toHaveBeenCalledTimes(1);
    expect((await resumenes()).filter((fila) => fila.barberiaId === BARBERIA)).toHaveLength(1);
    expect((await avisos()).filter((aviso) => aviso.barberiaId === BARBERIA)).toHaveLength(1);
  });

  it('una fila GENERANDO vencida se recupera también un martes, sin IA', async () => {
    await semanaConCitas();
    const espia = proveedorEspia();
    await baseDatos.resumenSemanal.create({
      data: {
        barberiaId: BARBERIA,
        semanaInicio: new Date('2026-12-07T00:00:00Z'),
        creadoEn: new Date(MARTES_0900.getTime() - 60 * 60_000),
      },
    });

    fijarAhora(MARTES_0900);
    await resumirSemana();

    expect(espia).not.toHaveBeenCalled();
    expect((await resumenes())[0]).toMatchObject({ estado: 'LISTO', origen: 'PLANTILLA' });
    expect(await avisos()).toHaveLength(1);
  });

  it('S2: sin RESUMEN_IA en el plan no genera nada', async () => {
    await semanaConCitas();
    const espia = proveedorEspia();
    fijarReglaPlan((_barberiaId, funcionalidad) => funcionalidad !== 'RESUMEN_IA');

    fijarAhora(LUNES_0700);
    await resumirSemana();

    expect(espia).not.toHaveBeenCalled();
    expect(await resumenes()).toHaveLength(0);
  });
});

describe('GET /barberias/:id/estadisticas/resumen-semanal (T6.6)', () => {
  it('null sin resumen; luego el último LISTO (nunca uno GENERANDO)', async () => {
    fijarAhora(LUNES_0700);
    const pedir = () => request(app).get(ruta).set(auth(IDS_PRUEBA.propietario));

    const vacio = await pedir();
    expect(vacio.status).toBe(200);
    expect(vacio.body).toEqual({ datos: null });

    await semanaConCitas();
    proveedorEspia();
    await resumirSemana();
    await baseDatos.resumenSemanal.create({
      data: { barberiaId: BARBERIA, semanaInicio: new Date('2026-12-14T00:00:00Z') },
    });

    const respuesta = await pedir();
    expect(respuesta.status).toBe(200);
    const datos = esquemaRespuestaResumenSemanal.parse(respuesta.body).datos;
    expect(datos).toMatchObject({
      semanaInicio: '2026-12-07',
      semanaFin: '2026-12-13',
      origen: 'IA',
      recomendacion: 'Refuerza el equipo en la hora de más demanda.',
    });
    expect(datos?.texto).toContain('2 citas completadas');
  });

  it('S2, D-95: sin RESUMEN_IA en el plan → 403 PLAN_PRO_REQUERIDO', async () => {
    fijarReglaPlan((_barberiaId, funcionalidad) => funcionalidad !== 'RESUMEN_IA');
    const respuesta = await request(app).get(ruta).set(auth(IDS_PRUEBA.propietario));
    expect(respuesta.status).toBe(403);
    expect(respuesta.body.error.codigo).toBe('PLAN_PRO_REQUERIDO');
  });

  it('otra barbería → 404, barbero → 403, sin token → 401', async () => {
    expect((await request(app).get(ruta).set(auth(IDS_PRUEBA.propietarioOtra))).status).toBe(404);
    expect((await request(app).get(ruta).set(auth(IDS_PRUEBA.barbero))).status).toBe(403);
    expect((await request(app).get(ruta)).status).toBe(401);
  });
});
