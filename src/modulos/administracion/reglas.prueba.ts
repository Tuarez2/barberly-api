// Reglas y anticipo del panel (T9.11, ADM-10, ADM-15, D-61 a D-65, RN-PNL-A, RN-PAG-A, RN-13, RN-09).
// Especificacion: docs/especificaciones/panel-2.md (Modelo; PATCH /barberias/:id/reglas; criterios
// "Reglas y anticipo"). Rol P: sin membresia ACTIVO → NO_ENCONTRADO (D-18); barbero → ACCESO_DENEGADO.
// Sin pasarela configurada, anticipoActivo true da ANTICIPO_NO_DISPONIBLE 409; por eso la validacion
// cruzada (anticipo activo sin monto o sin porcentaje) se prepara con la fila directa en la base.
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearCitaDePrueba,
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
const CORTE = IDS_PRUEBA.servicioCorte;
const BARBA = IDS_PRUEBA.servicioBarba;
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const PROPIETARIO = IDS_PRUEBA.propietario;
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const CARLOS = IDS_PRUEBA.barbero;
const CLIENTE = IDS_PRUEBA.cliente;
const PROPIETARIO_INACTIVO = idPrueba(111);

const AHORA = new Date('2026-12-01T15:00:00.000Z');

const CAMPOS_ANTICIPO = [
  'anticipoActivo',
  'tipoAnticipo',
  'montoAnticipo',
  'porcentajeAnticipo',
  'minutosPagoAnticipo',
  'alcanceAnticipo',
  'serviciosSinAnticipo',
  'anticipoDisponible',
];
const CAMPOS_PUBLICOS = [
  'minutosMinCancelacion',
  'minutosMinAnticipacion',
  'diasMaxAnticipacion',
  'maxCitasActivas',
];

function patch(id: string, cuerpo: unknown, usuarioId: string | null = PROPIETARIO) {
  const peticion = request(app).patch(`${RUTA}/${id}/reglas`);
  if (usuarioId) peticion.set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return peticion.send(cuerpo as object);
}

function detalle(id: string, usuarioId: string | null) {
  const peticion = request(app).get(`${RUTA}/${id}`);
  if (usuarioId) peticion.set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return peticion;
}

async function patchBien(cuerpo: Record<string, unknown>) {
  const respuesta = await patch(CENTRO, cuerpo);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body.datos as Record<string, unknown>;
}

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error?.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}

const leerBarberia = (id = CENTRO) => baseDatos.barberia.findUniqueOrThrow({ where: { id } });
const servicios = () => baseDatos.servicio.findMany({ orderBy: { id: 'asc' } });
const auditorias = () => baseDatos.registroAuditoria.findMany({ orderBy: { creadoEn: 'asc' } });

// 422 sin cambios ni auditoria; el control final exige que el propietario si pueda guardar.
async function esperarInvalido(cuerpo: unknown) {
  const antes = await leerBarberia();
  esperarError(await patch(CENTRO, cuerpo), 422, 'DATOS_INVALIDOS');
  expect(await leerBarberia()).toEqual(antes);
  expect(await auditorias()).toEqual([]);
  await patchBien({ maxCitasActivas: 4 });
  await baseDatos.registroAuditoria.deleteMany();
}

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({
    id: PROPIETARIO_INACTIVO,
    nombre: 'Propietario inactivo',
    correo: 'propietario.inactivo@barberly.test',
  });
  await baseDatos.membresia.create({
    data: {
      id: idPrueba(611),
      usuarioId: PROPIETARIO_INACTIVO,
      barberiaId: CENTRO,
      rol: 'PROPIETARIO',
      estado: 'INACTIVO',
    },
  });
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('ADM-10: PATCH /api/v1/barberias/:id/reglas', () => {
  it('ADM-10: { minutosMinCancelacion: 180 } → 200 { datos: <reglas> } y audita REGLAS_ACTUALIZADAS con antes y despues', async () => {
    const antes = await leerBarberia();
    const respuesta = await patch(CENTRO, { minutosMinCancelacion: 180 });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.datos).toMatchObject({
      minutosMinCancelacion: 180,
      anticipoActivo: false,
      anticipoDisponible: false,
      serviciosSinAnticipo: [],
    });
    expect((await leerBarberia()).minutosMinCancelacion).toBe(180);

    const registros = await auditorias();
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      accion: 'REGLAS_ACTUALIZADAS',
      barberiaId: CENTRO,
      actorId: PROPIETARIO,
      entidadId: CENTRO,
    });
    expect(registros[0]!.antes).toMatchObject({
      minutosMinCancelacion: antes.minutosMinCancelacion,
    });
    expect(registros[0]!.despues).toMatchObject({ minutosMinCancelacion: 180 });
  });

  it('ADM-10: { minutosMinCancelacion: 170 } (no es multiplo de 15) → 422 DATOS_INVALIDOS', async () => {
    await esperarInvalido({ minutosMinCancelacion: 170 });
  });

  it('ADM-10, D-09: { maxCitasActivas: 11 } → 422 DATOS_INVALIDOS', async () => {
    await esperarInvalido({ maxCitasActivas: 11 });
  });

  it('ADM-10: limites validos de las reglas publicas', async () => {
    const datos = await patchBien({
      minutosMinCancelacion: 2880,
      minutosMinAnticipacion: 1440,
      diasMaxAnticipacion: 90,
      maxCitasActivas: 10,
    });
    expect(datos).toMatchObject({
      minutosMinCancelacion: 2880,
      minutosMinAnticipacion: 1440,
      diasMaxAnticipacion: 90,
      maxCitasActivas: 10,
    });
  });

  it.each([
    ['minutosMinCancelacion', 2895],
    ['minutosMinAnticipacion', 1455],
    ['diasMaxAnticipacion', 91],
    ['diasMaxAnticipacion', 0],
    ['maxCitasActivas', 0],
  ])('ADM-10: %s = %s → 422 DATOS_INVALIDOS', async (campo, valor) => {
    await esperarInvalido({ [campo]: valor });
  });

  it('D-61: montoAnticipo "0.50" y "1000.00" → 422 DATOS_INVALIDOS; "1.00" y "999.99" son validos', async () => {
    await esperarInvalido({ montoAnticipo: '0.50' });
    await esperarInvalido({ montoAnticipo: '1000.00' });
    expect(await patchBien({ montoAnticipo: '1.00' })).toMatchObject({ montoAnticipo: '1.00' });
    expect(await patchBien({ montoAnticipo: '999.99' })).toMatchObject({ montoAnticipo: '999.99' });
  });

  it('D-61: porcentajeAnticipo 0 y 101 → 422 DATOS_INVALIDOS; 1 y 100 son validos', async () => {
    await esperarInvalido({ porcentajeAnticipo: 0 });
    await esperarInvalido({ porcentajeAnticipo: 101 });
    expect(await patchBien({ porcentajeAnticipo: 1 })).toMatchObject({ porcentajeAnticipo: 1 });
    expect(await patchBien({ porcentajeAnticipo: 100 })).toMatchObject({ porcentajeAnticipo: 100 });
  });

  it('D-63: minutosPagoAnticipo 20 → 422 DATOS_INVALIDOS; 15, 30 y 60 son validos', async () => {
    await esperarInvalido({ minutosPagoAnticipo: 20 });
    for (const minutos of [15, 60, 30]) {
      expect(await patchBien({ minutosPagoAnticipo: minutos })).toMatchObject({
        minutosPagoAnticipo: minutos,
      });
    }
  });

  it('D-61, D-65: tipoAnticipo y alcanceAnticipo fuera de sus valores → 422 DATOS_INVALIDOS', async () => {
    await esperarInvalido({ tipoAnticipo: 'MIXTO' });
    await esperarInvalido({ alcanceAnticipo: 'NADIE' });
    expect(
      await patchBien({ tipoAnticipo: 'PORCENTAJE', alcanceAnticipo: 'CON_AUSENCIAS' }),
    ).toMatchObject({ tipoAnticipo: 'PORCENTAJE', alcanceAnticipo: 'CON_AUSENCIAS' });
  });

  it('ADM-10: cuerpo vacio {} → 422 DATOS_INVALIDOS (al menos un campo)', async () => {
    await esperarInvalido({});
  });

  it('ADM-10: un campo extra → 422 DATOS_INVALIDOS', async () => {
    await esperarInvalido({ minutosMinCancelacion: 60, nombre: 'Otro' });
    await esperarInvalido({ publicada: false });
  });
});

describe('RN-PNL-A, D-65: anticipo sin pasarela configurada', () => {
  it('{ anticipoActivo: true, FIJO, "2.00" } → 409 ANTICIPO_NO_DISPONIBLE y nada cambia', async () => {
    const antes = await leerBarberia();
    const respuesta = await patch(CENTRO, {
      anticipoActivo: true,
      tipoAnticipo: 'FIJO',
      montoAnticipo: '2.00',
    });

    esperarError(respuesta, 409, 'ANTICIPO_NO_DISPONIBLE');
    expect(await leerBarberia()).toEqual(antes);
    expect(await auditorias()).toEqual([]);
  });

  it('{ anticipoActivo: true } solo tambien da ANTICIPO_NO_DISPONIBLE', async () => {
    esperarError(await patch(CENTRO, { anticipoActivo: true }), 409, 'ANTICIPO_NO_DISPONIBLE');
    expect((await leerBarberia()).anticipoActivo).toBe(false);
  });

  it('{ PORCENTAJE, 20, plazo 30 } con el anticipo apagado → 200 con anticipoActivo false', async () => {
    const datos = await patchBien({
      tipoAnticipo: 'PORCENTAJE',
      porcentajeAnticipo: 20,
      minutosPagoAnticipo: 30,
    });

    expect(datos).toMatchObject({
      anticipoActivo: false,
      anticipoDisponible: false,
      tipoAnticipo: 'PORCENTAJE',
      porcentajeAnticipo: 20,
      minutosPagoAnticipo: 30,
    });
    expect(await leerBarberia()).toMatchObject({
      anticipoActivo: false,
      tipoAnticipo: 'PORCENTAJE',
      porcentajeAnticipo: 20,
    });
  });

  it('{ anticipoActivo: false } con el anticipo apagado → 200', async () => {
    expect(await patchBien({ anticipoActivo: false })).toMatchObject({ anticipoActivo: false });
  });
});

describe('D-61: validacion cruzada con el anticipo activo (fila preparada en la base)', () => {
  // No se puede activar por la API sin pasarela: se enciende el interruptor directamente.
  it('FIJO sin monto con el anticipo activo: { tipoAnticipo: "FIJO" } → 422 DATOS_INVALIDOS', async () => {
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { anticipoActivo: true, tipoAnticipo: 'PORCENTAJE', porcentajeAnticipo: 20 },
    });
    const antes = await leerBarberia();

    esperarError(await patch(CENTRO, { tipoAnticipo: 'FIJO' }), 422, 'DATOS_INVALIDOS');
    expect(await leerBarberia()).toEqual(antes);
    expect(await auditorias()).toEqual([]);
  });

  it('PORCENTAJE sin porcentaje con el anticipo activo: { tipoAnticipo: "PORCENTAJE" } → 422 DATOS_INVALIDOS', async () => {
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { anticipoActivo: true, tipoAnticipo: 'FIJO', montoAnticipo: '2.00' },
    });
    const antes = await leerBarberia();

    esperarError(await patch(CENTRO, { tipoAnticipo: 'PORCENTAJE' }), 422, 'DATOS_INVALIDOS');
    expect(await leerBarberia()).toEqual(antes);
    expect(await auditorias()).toEqual([]);
  });
});

describe('D-62: serviciosSinAnticipo', () => {
  it('[barba] deja sinAnticipo true solo en ese servicio y lo devuelve en <reglas>', async () => {
    const datos = await patchBien({ serviciosSinAnticipo: [BARBA] });

    expect(datos.serviciosSinAnticipo).toEqual([BARBA]);
    const lista = await servicios();
    expect(lista.filter((s) => s.sinAnticipo).map((s) => s.id)).toEqual([BARBA]);
  });

  it('reemplaza el conjunto: [corte] quita barba; [] los quita todos', async () => {
    await patchBien({ serviciosSinAnticipo: [BARBA] });
    expect((await patchBien({ serviciosSinAnticipo: [CORTE] })).serviciosSinAnticipo).toEqual([
      CORTE,
    ]);
    expect((await servicios()).filter((s) => s.sinAnticipo).map((s) => s.id)).toEqual([CORTE]);

    expect((await patchBien({ serviciosSinAnticipo: [] })).serviciosSinAnticipo).toEqual([]);
    expect((await servicios()).some((s) => s.sinAnticipo)).toBe(false);
  });

  it('PO-06: un id de otra barberia → 404 NO_ENCONTRADO y nada cambia', async () => {
    await patchBien({ serviciosSinAnticipo: [BARBA] });
    const antes = await servicios();

    esperarError(
      await patch(CENTRO, { serviciosSinAnticipo: [CORTE_NORTE] }),
      404,
      'NO_ENCONTRADO',
    );
    esperarError(
      await patch(CENTRO, { serviciosSinAnticipo: [CORTE, CORTE_NORTE] }),
      404,
      'NO_ENCONTRADO',
    );
    expect(await servicios()).toEqual(antes);
  });

  it('un valor que no es arreglo de UUID → 422 DATOS_INVALIDOS', async () => {
    await esperarInvalido({ serviciosSinAnticipo: ['no-es-uuid'] });
    await esperarInvalido({ serviciosSinAnticipo: BARBA });
  });
});

describe('ADM-10, PO-06, PO-07, D-18: acceso a PATCH /reglas', () => {
  const CUERPO = { minutosMinCancelacion: 60 };

  async function esperarSinCambios() {
    expect((await leerBarberia()).minutosMinCancelacion).not.toBe(60);
    expect((await leerBarberia(NORTE)).minutosMinCancelacion).not.toBe(60);
    expect(await auditorias()).toEqual([]);
  }

  it('sin token → 401 AUTENTICACION_REQUERIDA', async () => {
    esperarError(await patch(CENTRO, CUERPO, null), 401, 'AUTENTICACION_REQUERIDA');
    await esperarSinCambios();
  });

  it('el barbero de la barberia → 403 ACCESO_DENEGADO', async () => {
    esperarError(await patch(CENTRO, CUERPO, CARLOS), 403, 'ACCESO_DENEGADO');
    await esperarSinCambios();
  });

  it('un cliente sin membresia → 404 NO_ENCONTRADO', async () => {
    esperarError(await patch(CENTRO, CUERPO, CLIENTE), 404, 'NO_ENCONTRADO');
    await esperarSinCambios();
  });

  it('D-18: un propietario con membresia INACTIVO → 404 NO_ENCONTRADO', async () => {
    esperarError(await patch(CENTRO, CUERPO, PROPIETARIO_INACTIVO), 404, 'NO_ENCONTRADO');
    await esperarSinCambios();
  });

  it('PO-06: otra barberia: la propietaria de Norte en Centro → 404 NO_ENCONTRADO', async () => {
    esperarError(await patch(CENTRO, CUERPO, PROPIETARIA_NORTE), 404, 'NO_ENCONTRADO');
    await esperarSinCambios();
  });

  it('PO-06: el propietario de Centro en Norte → 404 NO_ENCONTRADO', async () => {
    esperarError(await patch(NORTE, CUERPO), 404, 'NO_ENCONTRADO');
    await esperarSinCambios();
  });

  it('barberia inexistente o id que no es UUID → 404 NO_ENCONTRADO', async () => {
    esperarError(await patch(idPrueba(999), CUERPO), 404, 'NO_ENCONTRADO');
    esperarError(await patch('no-es-uuid', CUERPO), 404, 'NO_ENCONTRADO');
  });

  it('el propietario de Centro puede (control)', async () => {
    expect(await patchBien(CUERPO)).toMatchObject({ minutosMinCancelacion: 60 });
  });
});

describe('ADM-10, RN-13, RN-09: cambiar las reglas no toca las citas existentes', () => {
  async function tresCitas() {
    for (const dias of [3, 4, 5]) {
      await crearCitaDePrueba({
        barberiaId: CENTRO,
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        servicioId: CORTE,
        iniciaEn: new Date(AHORA.getTime() + dias * 24 * 3_600_000),
        estado: dias === 3 ? 'PENDIENTE' : 'CONFIRMADA',
        anticipoVenceEn: dias === 3 ? new Date(AHORA.getTime() + 30 * 60_000) : null,
      });
    }
  }
  const leerCitas = async () =>
    (await baseDatos.cita.findMany({ orderBy: { id: 'asc' } })).map((c) => ({
      id: c.id,
      estado: c.estado,
      iniciaEn: c.iniciaEn,
      precioReserva: c.precioReserva.toString(),
      anticipoVenceEn: c.anticipoVenceEn,
    }));

  it('cambiar minutosMinCancelacion deja las 3 citas igual', async () => {
    await tresCitas();
    const antes = await leerCitas();
    expect(antes).toHaveLength(3);

    await patchBien({ minutosMinCancelacion: 1440 });

    expect(await leerCitas()).toEqual(antes);
  });

  it('bajar maxCitasActivas a 1 con 3 citas activas del cliente no cancela ninguna', async () => {
    await tresCitas();
    const antes = await leerCitas();

    expect(await patchBien({ maxCitasActivas: 1 })).toMatchObject({ maxCitasActivas: 1 });

    expect(await leerCitas()).toEqual(antes);
  });

  it('cambiar minutosPagoAnticipo y serviciosSinAnticipo no cambia anticipoVenceEn de las PENDIENTE', async () => {
    await tresCitas();
    const antes = await leerCitas();

    await patchBien({ minutosPagoAnticipo: 15, serviciosSinAnticipo: [CORTE] });

    expect(await leerCitas()).toEqual(antes);
  });
});

describe('ADM-10, RN-13: GET /api/v1/barberias/:id y las reglas segun quien llama', () => {
  async function configurarAnticipo() {
    await patchBien({
      minutosMinCancelacion: 180,
      minutosMinAnticipacion: 60,
      diasMaxAnticipacion: 30,
      maxCitasActivas: 4,
      tipoAnticipo: 'PORCENTAJE',
      porcentajeAnticipo: 20,
      minutosPagoAnticipo: 15,
      alcanceAnticipo: 'CON_AUSENCIAS',
      serviciosSinAnticipo: [BARBA],
    });
  }

  function reglasDe(respuesta: request.Response) {
    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    return respuesta.body.datos.reglas as Record<string, unknown>;
  }

  it.each([
    ['un cliente', CLIENTE],
    ['la propietaria de otra barberia', PROPIETARIA_NORTE],
  ])('%s recibe solo las 4 reglas publicas, sin ningun campo del anticipo', async (_n, usuario) => {
    await configurarAnticipo();

    const reglas = reglasDe(await detalle(CENTRO, usuario));

    expect(reglas).toEqual({
      minutosMinCancelacion: 180,
      minutosMinAnticipacion: 60,
      diasMaxAnticipacion: 30,
      maxCitasActivas: 4,
    });
    for (const campo of CAMPOS_ANTICIPO) expect(reglas).not.toHaveProperty(campo);
  });

  it.each([
    ['el propietario', PROPIETARIO],
    ['un barbero ACTIVO', CARLOS],
  ])('%s recibe el <reglas> completo con anticipoDisponible false', async (_n, usuario) => {
    await configurarAnticipo();

    const reglas = reglasDe(await detalle(CENTRO, usuario));

    for (const campo of [...CAMPOS_PUBLICOS, ...CAMPOS_ANTICIPO]) {
      expect(reglas).toHaveProperty(campo);
    }
    expect(reglas).toMatchObject({
      minutosMinCancelacion: 180,
      anticipoActivo: false,
      tipoAnticipo: 'PORCENTAJE',
      porcentajeAnticipo: 20,
      minutosPagoAnticipo: 15,
      alcanceAnticipo: 'CON_AUSENCIAS',
      serviciosSinAnticipo: [BARBA],
      anticipoDisponible: false,
    });
  });
});
