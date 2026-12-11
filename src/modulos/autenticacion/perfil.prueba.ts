// Perfil del usuario: editar nombre y telefono (T1.13, AUT-05, §11.4, D-14). El cambio de
// contrasena (AUT-06) se retiro con D-40 (T1.30); su 404 se prueba en autenticacion.prueba.ts.
// GET /usuarios/yo con `membresias[].puedeEditarHorario` (T2.5, D-44, ADM-12): el booleano del
// PerfilBarbero, o null si el rol no es BARBERO; se lee en cada peticion.
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { reiniciarLimites } from '../../compartido/limites';
import {
  crearBarberoDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA_YO = '/api/v1/usuarios/yo';

const CORREO_CLIENTE = 'cliente@barberly.test';

// El token se firma en cada llamada para que siga vigente cuando la prueba mueve la hora.
function editarPerfil(cuerpo: unknown, usuarioId: string | null = IDS_PRUEBA.cliente) {
  const peticion = request(app).patch(RUTA_YO);
  if (usuarioId) peticion.set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return peticion.send(cuerpo as object);
}

function usuario(id: string) {
  return baseDatos.usuario.findUniqueOrThrow({ where: { id } });
}

async function esperarInvalido(
  respuesta: request.Response,
  campo?: string,
): Promise<request.Response> {
  expect(respuesta.status).toBe(422);
  expect(respuesta.body.error.codigo).toBe('DATOS_INVALIDOS');
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
  if (campo) {
    expect(respuesta.body.error.detalles).toEqual(
      expect.arrayContaining([expect.objectContaining({ campo })]),
    );
  }
  return respuesta;
}

// El perfil del cliente del escenario base no cambia.
async function esperarPerfilIntacto() {
  const cliente = await usuario(IDS_PRUEBA.cliente);
  expect(cliente.nombre).toBe('Cliente');
  expect(cliente.telefono).toBe('0991234567');
  expect(cliente.correo).toBe(CORREO_CLIENTE);
}

beforeEach(async () => {
  await limpiarBase();
  reiniciarLimites();
  await escenarioBase();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('AUT-05: PATCH /api/v1/usuarios/yo', () => {
  it('AUT-05: con { telefono: "099 123 4567" } responde 200 con el telefono normalizado y el nombre intacto', async () => {
    const respuesta = await editarPerfil({ telefono: '099 123 4567' });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({
      datos: {
        id: IDS_PRUEBA.cliente,
        nombre: 'Cliente',
        correo: CORREO_CLIENTE,
        telefono: '+593991234567',
      },
    });
    const cliente = await usuario(IDS_PRUEBA.cliente);
    expect(cliente.telefono).toBe('+593991234567');
    expect(cliente.nombre).toBe('Cliente');
  });

  it('AUT-05: con solo el nombre lo cambia y deja el telefono intacto', async () => {
    const respuesta = await editarPerfil({ nombre: 'Cliente Nuevo' });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos).toEqual({
      id: IDS_PRUEBA.cliente,
      nombre: 'Cliente Nuevo',
      correo: CORREO_CLIENTE,
      telefono: '0991234567',
    });
    const cliente = await usuario(IDS_PRUEBA.cliente);
    expect(cliente.nombre).toBe('Cliente Nuevo');
    expect(cliente.telefono).toBe('0991234567');
  });

  it('AUT-05: con nombre y telefono cambia ambos', async () => {
    const respuesta = await editarPerfil({ nombre: 'Ana Pérez', telefono: '+593987654321' });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos).toMatchObject({ nombre: 'Ana Pérez', telefono: '+593987654321' });
    const cliente = await usuario(IDS_PRUEBA.cliente);
    expect(cliente.nombre).toBe('Ana Pérez');
    expect(cliente.telefono).toBe('+593987654321');
  });

  it('AUT-05: GET /usuarios/yo devuelve el perfil editado', async () => {
    await editarPerfil({ nombre: 'Cliente Nuevo', telefono: '0987654321' });

    const { body } = await request(app)
      .get(RUTA_YO)
      .set(cabeceraDePrueba(tokenDePrueba(IDS_PRUEBA.cliente)));

    expect(body.datos).toMatchObject({ nombre: 'Cliente Nuevo', telefono: '+593987654321' });
  });

  it('RNF-17: no expone la clave ni el estado de la cuenta', async () => {
    const { body } = await editarPerfil({ nombre: 'Cliente Nuevo' });

    expect(Object.keys(body.datos).sort()).toEqual(['correo', 'id', 'nombre', 'telefono']);
    expect(JSON.stringify(body)).not.toMatch(/claveHash|activo/);
  });

  it('AUT-05: con { correo: "otro@x.com" } responde 422 DATOS_INVALIDOS y el correo no cambia', async () => {
    await esperarInvalido(await editarPerfil({ correo: 'otro@x.com' }));

    await esperarPerfilIntacto();
  });

  it('AUT-05: el correo junto con un campo valido tambien se rechaza y no se aplica nada', async () => {
    await esperarInvalido(await editarPerfil({ nombre: 'Cliente Nuevo', correo: 'otro@x.com' }));

    await esperarPerfilIntacto();
  });

  it('AUT-05: con {} responde 422 DATOS_INVALIDOS', async () => {
    await esperarInvalido(await editarPerfil({}));

    await esperarPerfilIntacto();
  });

  it('§10.1: sin cuerpo responde 422 DATOS_INVALIDOS', async () => {
    await esperarInvalido(await editarPerfil(undefined));

    await esperarPerfilIntacto();
  });

  it.each([
    ['clave', { nombre: 'Cliente Nuevo', clave: 'OtraClave99' }],
    ['activo', { nombre: 'Cliente Nuevo', activo: false }],
    ['id', { nombre: 'Cliente Nuevo', id: IDS_PRUEBA.propietario }],
    ['consentimientoIaEn', { consentimientoIaEn: '2026-11-26T10:00:00Z' }],
  ])('§11.5: el campo no esperado %s responde 422 DATOS_INVALIDOS', async (_campo, cuerpo) => {
    await esperarInvalido(await editarPerfil(cuerpo));

    await esperarPerfilIntacto();
    const cliente = await usuario(IDS_PRUEBA.cliente);
    expect(cliente.activo).toBe(true);
    expect(cliente.consentimientoIaEn).toBeNull();
  });

  it('SEG-02: sin token responde 401 AUTENTICACION_REQUERIDA y no cambia nada', async () => {
    const respuesta = await editarPerfil({ nombre: 'Cliente Nuevo' }, null);

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
    await esperarPerfilIntacto();
  });

  it('D-05: un usuario inactivo con un token vigente responde 401 AUTENTICACION_REQUERIDA', async () => {
    await baseDatos.usuario.update({ where: { id: IDS_PRUEBA.cliente }, data: { activo: false } });

    const respuesta = await editarPerfil({ nombre: 'Cliente Nuevo' });

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
    expect((await usuario(IDS_PRUEBA.cliente)).nombre).toBe('Cliente');
  });

  it('D-18: con el token de un usuario que no existe responde 401', async () => {
    const respuesta = await editarPerfil({ nombre: 'Cliente Nuevo' }, idPrueba(999));

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
  });

  it('SEG-03: solo edita al usuario del token; los de esta y de otra barberia quedan intactos', async () => {
    const antes = await baseDatos.usuario.findMany({
      where: { id: { not: IDS_PRUEBA.propietario } },
      orderBy: { id: 'asc' },
    });

    const respuesta = await editarPerfil(
      { nombre: 'Propietario Nuevo', telefono: '0987654321' },
      IDS_PRUEBA.propietario,
    );

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.id).toBe(IDS_PRUEBA.propietario);
    const despues = await baseDatos.usuario.findMany({
      where: { id: { not: IDS_PRUEBA.propietario } },
      orderBy: { id: 'asc' },
    });
    expect(despues).toEqual(antes);
    const propietariaOtra = await usuario(IDS_PRUEBA.propietarioOtra);
    expect(propietariaOtra.nombre).toBe('Propietaria otra');
  });
});

describe('§11.4, D-14, D-75: validaciones de PATCH /usuarios/yo', () => {
  describe('nombre: D-75 (2 a 50, letras/espacio/apostrofo/guion, palabra <= 20, espacios colapsados)', () => {
    it.each([
      ['2 caracteres', 'Al'],
      ['tildes, ñ, apostrofo y guion', "María José O'Connor-Núñez"],
      ['palabra de 20 caracteres', 'A'.repeat(20)],
      ['50 caracteres con palabras <= 20', `${'a'.repeat(16)} ${'b'.repeat(16)} ${'c'.repeat(16)}`],
    ])('acepta %s', async (_caso, nombre) => {
      const respuesta = await editarPerfil({ nombre });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.datos.nombre).toBe(nombre);
      expect((await usuario(IDS_PRUEBA.cliente)).nombre).toBe(nombre);
    });

    it('quita los espacios de los extremos y reduce espacios repetidos a uno', async () => {
      const respuesta = await editarPerfil({ nombre: '  Ana    María   Pérez  ' });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.datos.nombre).toBe('Ana María Pérez');
      expect((await usuario(IDS_PRUEBA.cliente)).nombre).toBe('Ana María Pérez');
    });

    it('D-75: normaliza tildes en NFD a NFC y convierte apostrofo tipografico (U+2019) en apostrofo simple', async () => {
      const respuesta = await editarPerfil({ nombre: 'Jose\u0301 O\u2019Connor' });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.datos.nombre).toBe("José O'Connor");
      expect((await usuario(IDS_PRUEBA.cliente)).nombre).toBe("José O'Connor");
    });

    it('D-75: un nombre ya guardado que no cumple la regla no se revalida al editar solo telefono ni al leer perfil', async () => {
      await baseDatos.usuario.update({
        where: { id: IDS_PRUEBA.cliente },
        data: { nombre: 'cristhian.tuarez99' },
      });

      const lectura = await request(app)
        .get(RUTA_YO)
        .set(cabeceraDePrueba(tokenDePrueba(IDS_PRUEBA.cliente)));
      expect(lectura.status).toBe(200);
      expect(lectura.body.datos.nombre).toBe('cristhian.tuarez99');

      const respuesta = await editarPerfil({ telefono: '0987654321' });
      expect(respuesta.status).toBe(200);
      expect(respuesta.body.datos.nombre).toBe('cristhian.tuarez99');
      expect(respuesta.body.datos.telefono).toBe('+593987654321');
    });

    it.each([
      ['vacio', ''],
      ['1 caracter', 'A'],
      ['1 caracter con espacios', '  A  '],
      ['51 caracteres', `${'a'.repeat(16)} ${'b'.repeat(16)} ${'c'.repeat(17)}`],
      ['palabra de 21 caracteres', 'A'.repeat(21)],
      ['segunda palabra de 21 caracteres', `Ana ${'b'.repeat(21)}`],
      ['con numeros', 'Ana 99'],
      ['con punto', 'Ana P.'],
      ['con emoji', 'Ana 😊'],
      ['solo guiones', '---'],
      ['solo apostrofos', "'''"],
      ['salto de linea', 'Ana\nPérez'],
      ['tabulacion', 'Ana\tPérez'],
      ['caracter nulo', 'Ana\u0000'],
      ['caracter de formato (U+202E)', 'Ana‮Pérez'],
      ['caracter de ancho cero', 'Ana​Pérez'],
      ['no es texto', 123],
      ['null', null],
    ])('rechaza %s', async (_caso, nombre) => {
      await esperarInvalido(await editarPerfil({ nombre }), 'nombre');

      await esperarPerfilIntacto();
    });

    it('un nombre invalido no deja pasar el telefono valido que lo acompana', async () => {
      await esperarInvalido(await editarPerfil({ nombre: 'A', telefono: '0987654321' }), 'nombre');

      await esperarPerfilIntacto();
    });
  });

  describe('telefono: 7 a 15 digitos, formato ecuatoriano normalizado', () => {
    it.each([
      ['09XXXXXXXX', '0987654321', '+593987654321'],
      ['+5939XXXXXXXX', '+593987654321', '+593987654321'],
      ['con espacios', '099 123 4567', '+593991234567'],
      ['con guiones, puntos y parentesis', '(099) 123-45.67', '+593991234567'],
      ['7 digitos', '2345678', '2345678'],
      ['15 digitos', '123456789012345', '123456789012345'],
      ['internacional con +', '+14155550123', '+14155550123'],
    ])('acepta %s', async (_caso, telefono, guardado) => {
      const respuesta = await editarPerfil({ telefono });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.datos.telefono).toBe(guardado);
      expect((await usuario(IDS_PRUEBA.cliente)).telefono).toBe(guardado);
    });

    it.each([
      ['vacio', ''],
      ['6 digitos', '234567'],
      ['16 digitos', '1234567890123456'],
      ['con letras', '09912345ab'],
      ['+ en medio', '099+1234567'],
      ['no es texto', 991234567],
      ['null', null],
    ])('rechaza %s', async (_caso, telefono) => {
      await esperarInvalido(await editarPerfil({ telefono }), 'telefono');

      await esperarPerfilIntacto();
    });
  });
});

describe('D-44, ADM-12: GET /api/v1/usuarios/yo con puedeEditarHorario', () => {
  function consultarYo(usuarioId: string) {
    return request(app)
      .get(RUTA_YO)
      .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  }

  async function membresiasDe(usuarioId: string) {
    const respuesta = await consultarYo(usuarioId);
    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    return respuesta.body.datos.membresias as {
      id: string;
      rol: string;
      barberoId: string | null;
      puedeEditarHorario: boolean | null;
      barberia: { id: string; nombre: string };
    }[];
  }

  it('D-44: un barbero sin permiso trae puedeEditarHorario false; el propietario null', async () => {
    expect(await membresiasDe(IDS_PRUEBA.barbero)).toEqual([
      {
        id: expect.any(String),
        rol: 'BARBERO',
        barberoId: IDS_PRUEBA.perfilBarbero,
        puedeEditarHorario: false,
        barberia: { id: IDS_PRUEBA.barberia, nombre: 'Barberia Centro' },
      },
    ]);
    expect(await membresiasDe(IDS_PRUEBA.propietario)).toEqual([
      {
        id: expect.any(String),
        rol: 'PROPIETARIO',
        barberoId: null,
        puedeEditarHorario: null,
        barberia: { id: IDS_PRUEBA.barberia, nombre: 'Barberia Centro' },
      },
    ]);
  });

  it('D-44: con permiso trae true y, tras quitarselo el propietario por PATCH personal, false', async () => {
    await baseDatos.perfilBarbero.update({
      where: { id: IDS_PRUEBA.perfilBarbero },
      data: { puedeEditarHorario: true },
    });
    const [conPermiso] = await membresiasDe(IDS_PRUEBA.barbero);
    expect(conPermiso?.puedeEditarHorario).toBe(true);

    const quitar = await request(app)
      .patch(`/api/v1/barberias/${IDS_PRUEBA.barberia}/personal/${conPermiso!.id}`)
      .set(cabeceraDePrueba(tokenDePrueba(IDS_PRUEBA.propietario)))
      .send({ puedeEditarHorario: false });
    expect(quitar.status, JSON.stringify(quitar.body)).toBe(200);

    // Se lee en cada peticion: el mismo token ve el cambio.
    const [sinPermiso] = await membresiasDe(IDS_PRUEBA.barbero);
    expect(sinPermiso?.puedeEditarHorario).toBe(false);
  });

  it('D-44: con roles en dos barberias, null en la de propietario y el booleano en la de barbero', async () => {
    await crearBarberoDePrueba({
      usuarioId: IDS_PRUEBA.propietario,
      barberiaId: IDS_PRUEBA.otraBarberia,
      perfilId: idPrueba(310),
      servicioIds: [IDS_PRUEBA.servicioOtra],
    });
    await baseDatos.perfilBarbero.update({
      where: { id: idPrueba(310) },
      data: { puedeEditarHorario: true },
    });

    const membresias = await membresiasDe(IDS_PRUEBA.propietario);

    expect(membresias.map((m) => [m.barberia.nombre, m.rol, m.puedeEditarHorario])).toEqual([
      ['Barberia Centro', 'PROPIETARIO', null],
      ['Barberia Norte', 'BARBERO', true],
    ]);
  });
});

describe('§10.7: documentacion del perfil', () => {
  it('GET /api/v1/documentacion incluye PATCH /usuarios/yo con token de acceso', async () => {
    const { body } = await request(app).get('/api/v1/documentacion');

    const editar = body.paths['/usuarios/yo']?.patch;
    expect(Object.keys(editar?.responses ?? {})).toEqual(
      expect.arrayContaining(['200', '401', '422']),
    );
    expect(editar.security).toEqual([{ bearer: [] }]);
  });
});
