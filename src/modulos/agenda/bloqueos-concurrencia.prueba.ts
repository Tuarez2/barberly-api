// Concurrencia entre bloqueos y citas (T4.4, RN-26, RN-11, RN-04, D-19, D-42, ADM-07).
// Especificacion: docs/especificaciones/agenda.md (Contrato POST bloqueos: FOR UPDATE sobre el
// PerfilBarbero; criterio "RN-26, RN-11 (concurrencia)") y la skill reservas-concurrencia.
// Un bloqueo y una cita simultaneos del mismo barbero nunca coexisten: o el bloqueo da 201 y la cita
// BARBERO_NO_DISPONIBLE, o la cita da 201 y el bloqueo HORARIO_OCUPADO con esa cita.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearBarberoDePrueba,
  crearHorarioDePrueba,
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
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro
const ANDRES = IDS_PRUEBA.perfilBarberoOtra; // Norte
const CORTE = IDS_PRUEBA.servicioCorte; // Centro, 30 min
const CORTE_NORTE = IDS_PRUEBA.servicioOtra; // Norte, 30 min
const PROPIETARIO = IDS_PRUEBA.propietario;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_LUIS = idPrueba(106);
const LUIS = idPrueba(303);

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const HOY = '2026-12-01';
const DIAS = ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
const GUAYAQUIL = '-05:00';
const OPCIONES_LENTAS = 60_000; // ms por caso: crea usuarios y espera transacciones en fila

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00${GUAYAQUIL}`);
}
function iso(fecha: string, hora: string): string {
  return local(fecha, hora).toISOString();
}

let numeroPrueba = 0;
let ip = '10.6.0.1';
let numeroClave = 0;
const nuevaClave = () => idPrueba(810_000 + ++numeroClave);
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

function bloquear(fecha: string, usuarioId: string = USUARIO_CARLOS, barberiaId: string = CENTRO) {
  return request(app)
    .post(`${RUTA}/${barberiaId}/bloqueos`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send({ iniciaEn: iso(fecha, '14:00'), terminaEn: iso(fecha, '15:00') });
}
function reservar(
  fecha: string,
  clienteId: string,
  barberoId: string = CARLOS,
  barberiaId: string = CENTRO,
  servicioId: string = CORTE,
) {
  return request(app)
    .post('/api/v1/citas')
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(clienteId)))
    .send({
      barberiaId,
      servicioId,
      barberoId,
      iniciaEn: iso(fecha, '14:15'),
      claveIdempotencia: nuevaClave(),
    });
}

async function crearClientes(cantidad: number): Promise<string[]> {
  const ids: string[] = [];
  for (let n = 0; n < cantidad; n += 1) {
    const id = idPrueba(600 + n);
    await crearUsuarioDePrueba({ id, nombre: `Cliente ${n}`, correo: `carrera${n}@barberly.test` });
    ids.push(id);
  }
  return ids;
}

const resumen = (respuestas: request.Response[]) =>
  JSON.stringify(respuestas.map((r) => [r.status, r.body.error?.codigo ?? r.body.datos?.id]));

// Exactamente uno de los dos gana; el perdedor recibe el codigo que corresponde.
function esperarUnGanador(bloqueo: request.Response, cita: request.Response, detalle: string) {
  if (bloqueo.status === 201) {
    expect(cita.status, detalle).toBe(409);
    expect(cita.body.error?.codigo, detalle).toBe('BARBERO_NO_DISPONIBLE');
    return;
  }
  expect(cita.status, detalle).toBe(201);
  expect(bloqueo.status, detalle).toBe(409);
  expect(bloqueo.body.error?.codigo, detalle).toBe('HORARIO_OCUPADO');
  expect(bloqueo.body.error.detalles, detalle).toEqual([
    {
      id: cita.body.datos.id,
      iniciaEn: cita.body.datos.iniciaEn,
      terminaEn: cita.body.datos.terminaEn,
    },
  ]);
}

// En la base: para cada dia, o hay bloqueo de Carlos (o cierre) o cita activa a las 14:15, nunca ambos.
async function esperarSinCoexistencia(fecha: string, perfilBarberoId: string = CARLOS) {
  const bloqueos = await baseDatos.bloqueo.count({
    where: {
      barberiaId: CENTRO,
      OR: [{ perfilBarberoId }, { perfilBarberoId: null }],
      iniciaEn: { lt: local(fecha, '15:00') },
      terminaEn: { gt: local(fecha, '14:00') },
    },
  });
  const citas = await baseDatos.cita.count({
    where: {
      perfilBarberoId,
      estado: { in: ['PENDIENTE', 'CONFIRMADA'] },
      iniciaEn: { lt: local(fecha, '15:00') },
      terminaEn: { gt: local(fecha, '14:00') },
    },
  });
  expect(bloqueos + citas, `${fecha}: ${bloqueos} bloqueos y ${citas} citas`).toBe(1);
}

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroClave = 0;
  numeroPrueba += 1;
  ip = `10.6.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  // Centro (propietario; Carlos) y Norte (propietaria otra; Andres), horario 09:00-19:00 con pausa
  // 13:00-14:00 los 7 dias; mas el cliente.
  await escenarioBase();
  await crearUsuarioDePrueba({ id: USUARIO_LUIS, nombre: 'Luis', correo: 'luis@barberly.test' });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_LUIS,
    barberiaId: CENTRO,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE],
  });
  for (const [barberiaId, perfilBarberoId] of [
    [CENTRO, CARLOS],
    [CENTRO, LUIS],
    [NORTE, ANDRES],
  ] as const) {
    await crearHorarioDePrueba({
      barberiaId,
      perfilBarberoId,
      inicioPausa: '13:00',
      finPausa: '14:00',
    });
  }
  fijarAhora(local(HOY, '10:00'));
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('RN-26, RN-11, D-42: bloqueo y cita simultaneos nunca coexisten', () => {
  it(
    'RN-26, RN-11: en 5 dias, bloqueo 14:00-15:00 de Carlos y POST /citas 14:15 simultaneos: en cada dia gana uno y el otro recibe BARBERO_NO_DISPONIBLE u HORARIO_OCUPADO',
    async () => {
      const clientes = await crearClientes(DIAS.length);

      const respuestas = await Promise.all(
        DIAS.flatMap((fecha, n) => [bloquear(fecha), reservar(fecha, clientes[n]!)]),
      );

      const detalle = resumen(respuestas);
      for (let n = 0; n < DIAS.length; n += 1) {
        esperarUnGanador(respuestas[2 * n]!, respuestas[2 * n + 1]!, detalle);
        await esperarSinCoexistencia(DIAS[n]!);
      }
    },
    OPCIONES_LENTAS,
  );

  it(
    'RN-26, RN-11: un bloqueo y 10 reservas simultaneas a las 14:15: o el bloqueo y 10 BARBERO_NO_DISPONIBLE, o una cita, 9 HORARIO_OCUPADO y el bloqueo HORARIO_OCUPADO',
    async () => {
      const fecha = DIAS[0]!;
      const clientes = await crearClientes(10);

      const [bloqueo, ...citas] = await Promise.all([
        bloquear(fecha),
        ...clientes.map((id) => reservar(fecha, id)),
      ]);

      const detalle = resumen([bloqueo!, ...citas]);
      const creadas = citas.filter((r) => r.status === 201);
      if (bloqueo!.status === 201) {
        expect(creadas, detalle).toHaveLength(0);
        expect(
          citas.filter((r) => r.body.error?.codigo === 'BARBERO_NO_DISPONIBLE'),
          detalle,
        ).toHaveLength(10);
      } else {
        expect(creadas, detalle).toHaveLength(1);
        expect(
          citas.filter((r) => r.body.error?.codigo === 'HORARIO_OCUPADO'),
          detalle,
        ).toHaveLength(9);
        esperarUnGanador(bloqueo!, creadas[0]!, detalle);
      }
      await esperarSinCoexistencia(fecha);
    },
    OPCIONES_LENTAS,
  );

  it(
    'ADM-07, RN-26: cierre de toda la barberia del propietario y reservas simultaneas con Carlos y Luis nunca coexisten',
    async () => {
      const fecha = DIAS[0]!;
      const [deCarlos, deLuis] = await crearClientes(2);

      const [cierre, citaCarlos, citaLuis] = await Promise.all([
        bloquear(fecha, PROPIETARIO),
        reservar(fecha, deCarlos!, CARLOS),
        reservar(fecha, deLuis!, LUIS),
      ]);

      const detalle = resumen([cierre!, citaCarlos!, citaLuis!]);
      if (cierre!.status === 201) {
        for (const cita of [citaCarlos!, citaLuis!]) {
          expect(cita.status, detalle).toBe(409);
          expect(cita.body.error?.codigo, detalle).toBe('BARBERO_NO_DISPONIBLE');
        }
        expect(await baseDatos.cita.count(), detalle).toBe(0);
        expect(cierre!.body.datos.barberoId, detalle).toBeNull();
      } else {
        expect(cierre!.status, detalle).toBe(409);
        expect(cierre!.body.error?.codigo, detalle).toBe('HORARIO_OCUPADO');
        const creadas = [citaCarlos!, citaLuis!].filter((r) => r.status === 201);
        expect(creadas.length, detalle).toBeGreaterThanOrEqual(1);
        // detalles trae las citas que ya existian al evaluar el cierre: al menos una, todas creadas.
        const enConflicto = (cierre!.body.error.detalles as Array<{ id: string }>).map((c) => c.id);
        expect(enConflicto.length, detalle).toBeGreaterThanOrEqual(1);
        expect(
          creadas.map((r) => r.body.datos.id),
          detalle,
        ).toEqual(expect.arrayContaining(enConflicto));
        expect(await baseDatos.bloqueo.count(), detalle).toBe(0);
      }
    },
    OPCIONES_LENTAS,
  );

  it(
    'otra barberia: el bloqueo de Carlos en Centro no frena una reserva simultanea con Andres en Norte; ambas 201',
    async () => {
      const fecha = DIAS[0]!;
      const [cliente] = await crearClientes(1);

      const [bloqueo, cita] = await Promise.all([
        bloquear(fecha),
        reservar(fecha, cliente!, ANDRES, NORTE, CORTE_NORTE),
      ]);

      const detalle = resumen([bloqueo!, cita!]);
      expect(bloqueo!.status, detalle).toBe(201);
      expect(cita!.status, detalle).toBe(201);
      await esperarSinCoexistencia(fecha);
    },
    OPCIONES_LENTAS,
  );

  it(
    'RN-AGE-C (T10.142): dos solicitudes simultaneas del mismo bloqueo crean exactamente uno (201) y rechazan la otra con 409 BLOQUEO_REPETIDO',
    async () => {
      const fecha = DIAS[0]!;

      const [primera, segunda] = await Promise.all([bloquear(fecha), bloquear(fecha)]);

      const detalle = resumen([primera!, segunda!]);
      const exitosas = [primera!, segunda!].filter((r) => r.status === 201);
      const repetidas = [primera!, segunda!].filter(
        (r) => r.status === 409 && r.body.error?.codigo === 'BLOQUEO_REPETIDO',
      );
      expect(exitosas, detalle).toHaveLength(1);
      expect(repetidas, detalle).toHaveLength(1);
      expect(await baseDatos.bloqueo.count(), detalle).toBe(1);
    },
    OPCIONES_LENTAS,
  );
});
