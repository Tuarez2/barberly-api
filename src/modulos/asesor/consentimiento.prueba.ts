// Consentimiento del asesor de estilo (T5.2, IA-01, RN-28, D-31): PUT /usuarios/yo/consentimiento-ia
// con { consentimiento: boolean }. true guarda la fecha (si ya habia, la conserva); false la pone en
// nulo. Ambos cambios quedan en RegistroAuditoria sin barberia (es un dato del usuario).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import { escenarioBase, IDS_PRUEBA, idPrueba, limpiarBase } from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA_CONSENTIMIENTO = '/api/v1/usuarios/yo/consentimiento-ia';
const RUTA_YO = '/api/v1/usuarios/yo';

const PRIMER_INSTANTE = new Date('2026-11-26T15:00:00.000Z');
const SEGUNDO_INSTANTE = new Date('2026-11-27T18:30:00.000Z');

// El token se firma en cada llamada para que siga vigente aunque la prueba fije la hora.
function cambiarConsentimiento(cuerpo: unknown, usuarioId: string | null = IDS_PRUEBA.cliente) {
  const peticion = request(app).put(RUTA_CONSENTIMIENTO);
  if (usuarioId) peticion.set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return peticion.send(cuerpo as object);
}

async function consentimientoGuardado(usuarioId: string = IDS_PRUEBA.cliente) {
  const fila = await baseDatos.usuario.findUniqueOrThrow({ where: { id: usuarioId } });
  return fila.consentimientoIaEn;
}

function auditoriaDe(usuarioId: string) {
  return baseDatos.registroAuditoria.findMany({
    where: { entidadId: usuarioId },
    orderBy: { creadoEn: 'asc' },
  });
}

async function esperarInvalido(respuesta: request.Response) {
  expect(respuesta.status).toBe(422);
  expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
  expect(await consentimientoGuardado()).toBeNull();
  expect(await auditoriaDe(IDS_PRUEBA.cliente)).toHaveLength(0);
}

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  fijarAhora(PRIMER_INSTANTE);
});

afterEach(() => {
  restaurarAhora();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('IA-01, RN-28: PUT /api/v1/usuarios/yo/consentimiento-ia', () => {
  it('RN-28: con { consentimiento: true } responde 200 con la fecha de ahora y la guarda', async () => {
    const respuesta = await cambiarConsentimiento({ consentimiento: true });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({
      datos: { consentimientoIaEn: PRIMER_INSTANTE.toISOString() },
    });
    expect((await consentimientoGuardado())?.toISOString()).toBe(PRIMER_INSTANTE.toISOString());
  });

  it('RN-28: repetir { consentimiento: true } conserva la fecha original', async () => {
    await cambiarConsentimiento({ consentimiento: true });
    fijarAhora(SEGUNDO_INSTANTE);

    const respuesta = await cambiarConsentimiento({ consentimiento: true });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.consentimientoIaEn).toBe(PRIMER_INSTANTE.toISOString());
    expect((await consentimientoGuardado())?.toISOString()).toBe(PRIMER_INSTANTE.toISOString());
  });

  it('RN-28: con { consentimiento: false } lo retira y la fecha queda en null', async () => {
    await cambiarConsentimiento({ consentimiento: true });

    const respuesta = await cambiarConsentimiento({ consentimiento: false });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ datos: { consentimientoIaEn: null } });
    expect(await consentimientoGuardado()).toBeNull();
  });

  it('RN-28: tras retirarlo, darlo de nuevo guarda la fecha nueva', async () => {
    await cambiarConsentimiento({ consentimiento: true });
    await cambiarConsentimiento({ consentimiento: false });
    fijarAhora(SEGUNDO_INSTANTE);

    const respuesta = await cambiarConsentimiento({ consentimiento: true });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.consentimientoIaEn).toBe(SEGUNDO_INSTANTE.toISOString());
    expect((await consentimientoGuardado())?.toISOString()).toBe(SEGUNDO_INSTANTE.toISOString());
  });

  it('RN-28: retirarlo sin haberlo dado responde 200 con null', async () => {
    const respuesta = await cambiarConsentimiento({ consentimiento: false });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ datos: { consentimientoIaEn: null } });
    expect(await consentimientoGuardado()).toBeNull();
  });

  it('IA-01: GET /usuarios/yo refleja el consentimiento dado y retirado', async () => {
    const yo = () =>
      request(app)
        .get(RUTA_YO)
        .set(cabeceraDePrueba(tokenDePrueba(IDS_PRUEBA.cliente)));

    await cambiarConsentimiento({ consentimiento: true });
    const conConsentimiento = await yo();
    await cambiarConsentimiento({ consentimiento: false });
    const sinConsentimiento = await yo();

    expect(conConsentimiento.status).toBe(200);
    expect(conConsentimiento.body.datos.consentimientoIaEn).toBe(PRIMER_INSTANTE.toISOString());
    expect(sinConsentimiento.status).toBe(200);
    expect(sinConsentimiento.body.datos.consentimientoIaEn).toBeNull();
  });

  it('RN-28: dar y retirar quedan en RegistroAuditoria del usuario, sin barberia', async () => {
    await cambiarConsentimiento({ consentimiento: true });
    fijarAhora(SEGUNDO_INSTANTE);
    await cambiarConsentimiento({ consentimiento: false });

    const registros = await auditoriaDe(IDS_PRUEBA.cliente);

    expect(registros).toHaveLength(2);
    for (const registro of registros) {
      expect(registro).toMatchObject({
        barberiaId: null,
        actorId: IDS_PRUEBA.cliente,
        tipoEntidad: 'Usuario',
        entidadId: IDS_PRUEBA.cliente,
      });
      expect(registro.accion).toEqual(expect.any(String));
    }
    const [dado, retirado] = registros;
    expect(dado?.accion).not.toBe(retirado?.accion);
    expect(dado?.despues).toMatchObject({ consentimientoIaEn: PRIMER_INSTANTE.toISOString() });
    expect(retirado?.antes).toMatchObject({ consentimientoIaEn: PRIMER_INSTANTE.toISOString() });
    expect(retirado?.despues).toMatchObject({ consentimientoIaEn: null });
  });

  it('D-31: cualquier usuario autenticado puede darlo (el propietario de otra barberia tambien)', async () => {
    const respuesta = await cambiarConsentimiento(
      { consentimiento: true },
      IDS_PRUEBA.propietarioOtra,
    );

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.consentimientoIaEn).toBe(PRIMER_INSTANTE.toISOString());
    expect((await consentimientoGuardado(IDS_PRUEBA.propietarioOtra))?.toISOString()).toBe(
      PRIMER_INSTANTE.toISOString(),
    );
  });

  it('SEG-03: solo cambia al usuario del token; los de esta y de otra barberia quedan intactos', async () => {
    const respuesta = await cambiarConsentimiento({ consentimiento: true }, IDS_PRUEBA.cliente);

    expect(respuesta.status).toBe(200);
    expect(await consentimientoGuardado()).not.toBeNull();
    for (const id of [
      IDS_PRUEBA.propietario,
      IDS_PRUEBA.barbero,
      IDS_PRUEBA.propietarioOtra,
      IDS_PRUEBA.barberoOtra,
    ]) {
      expect(await consentimientoGuardado(id)).toBeNull();
    }
    const ajenos = await baseDatos.registroAuditoria.count({
      where: { entidadId: { not: IDS_PRUEBA.cliente } },
    });
    expect(ajenos).toBe(0);
  });

  it('SEG-02: sin token responde 401 AUTENTICACION_REQUERIDA y no cambia nada', async () => {
    const respuesta = await cambiarConsentimiento({ consentimiento: true }, null);

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
    expect(await consentimientoGuardado()).toBeNull();
    expect(await auditoriaDe(IDS_PRUEBA.cliente)).toHaveLength(0);
  });

  it('D-18: con el token de un usuario que no existe responde 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await cambiarConsentimiento({ consentimiento: true }, idPrueba(999));

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
  });

  it('§11.5: un campo extra responde 422 DATOS_INVALIDOS y no cambia nada', async () => {
    await esperarInvalido(
      await cambiarConsentimiento({
        consentimiento: true,
        consentimientoIaEn: '2020-01-01T00:00:00.000Z',
      }),
    );
  });

  it.each([
    ['texto "true"', 'true'],
    ['numero 1', 1],
    ['null', null],
    ['un objeto', { valor: true }],
  ])(
    '§11.4: consentimiento como %s responde 422 DATOS_INVALIDOS',
    async (_caso, consentimiento) => {
      await esperarInvalido(await cambiarConsentimiento({ consentimiento }));
    },
  );

  it.each([
    ['sin cuerpo', undefined],
    ['un cuerpo vacio', {}],
  ])('§10.1: con %s responde 422 DATOS_INVALIDOS', async (_caso, cuerpo) => {
    await esperarInvalido(await cambiarConsentimiento(cuerpo));
  });
});
