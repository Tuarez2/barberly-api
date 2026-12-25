// E4D.AG (D-115, T10.155): lectura publica sin sesion. Los ocho GET aceptan invitado; un token malo
// nunca se degrada a invitado; el invitado solo ve barberias activas y publicadas; las demas rutas
// siguen exigiendo sesion; limites por IP solo para invitados.
import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { VERSION_TERMINOS_VIGENTE } from '../../compartido/contrato';
import { LIMITE_LECTURA_PUBLICA_POR_MINUTO, reiniciarLimites } from '../../compartido/limites';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarAlmacenDePrueba,
  instalarAlmacenDePrueba,
} from '../../pruebas/almacen-archivos';
import {
  crearCitaDePrueba,
  crearFavoritoDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const AHORA = new Date('2026-12-10T15:00:00.000Z');
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const CLIENTE = IDS_PRUEBA.cliente;
const PROPIETARIO = IDS_PRUEBA.propietario;
const BARBERO = IDS_PRUEBA.barbero;
const RUTA = '/api/v1/barberias';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;

// Las ocho lecturas publicas (D-115, D-123) de la barberia `id`.
const lecturas = (id: string = CENTRO, perfilId: string = CARLOS): [string, string][] => [
  ['listado', `${RUTA}`],
  ['detalle', `${RUTA}/${id}`],
  ['servicios', `${RUTA}/${id}/servicios`],
  ['barberos', `${RUTA}/${id}/barberos`],
  ['próximos turnos', `${RUTA}/${id}/barberos/proximos-turnos`],
  ['perfil del barbero', `${RUTA}/${id}/barberos/${perfilId}`],
  ['portafolio', `${RUTA}/${id}/barberos/${perfilId}/portafolio`],
  ['reseñas', `${RUTA}/${id}/resenas`],
];

function ids(respuesta: request.Response): string[] {
  return (respuesta.body.datos as { id: string }[]).map((fila) => fila.id);
}

async function crearFoto(perfilBarberoId: string, barberiaId: string) {
  return baseDatos.fotoPortafolio.create({
    data: {
      id: randomUUID(),
      perfilBarberoId,
      barberiaId,
      clave: `barberos/${perfilBarberoId}/portafolio-${randomUUID()}.jpg`,
      estilo: 'fade',
      descripcion: null,
      consentimientoPor: BARBERO,
      consentimientoEn: AHORA,
      creadaEn: AHORA,
    },
  });
}

async function crearResena(clienteId: string, barberiaId: string, perfilBarberoId: string) {
  const cita = await crearCitaDePrueba({
    barberiaId,
    perfilBarberoId,
    servicioId: IDS_PRUEBA.servicioCorte,
    clienteId,
    iniciaEn: new Date(AHORA.getTime() - 5 * 24 * 60 * 60 * 1000),
    completadaEn: new Date(AHORA.getTime() - 5 * 24 * 60 * 60 * 1000),
    estado: 'COMPLETADA',
  });
  return baseDatos.resena.create({
    data: {
      citaId: cita.id,
      barberiaId,
      clienteId,
      perfilBarberoId,
      calificacion: 5,
      comentario: 'Excelente corte',
      creadoEn: new Date(AHORA.getTime() - 24 * 60 * 60 * 1000),
    },
  });
}

beforeEach(async () => {
  await limpiarBase();
  reiniciarLimites();
  fijarAhora(AHORA);
  instalarAlmacenDePrueba();
  await escenarioBase();
  await crearHorarioDePrueba({ barberiaId: CENTRO });
  await crearHorarioDePrueba({ barberiaId: NORTE });
  await crearFoto(CARLOS, CENTRO);
  await crearResena(CLIENTE, CENTRO, CARLOS);
});

afterEach(() => {
  restaurarAhora();
  desinstalarAlmacenDePrueba();
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
});

afterAll(() => baseDatos.$disconnect());

describe('D-115: lectura publica sin sesion', () => {
  it.each(lecturas())('GET %s sin token responde 200', async (_nombre, ruta) => {
    const respuesta = await request(app).get(ruta);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  });

  it('el listado sin token trae las barberias publicadas con esFavorita siempre false', async () => {
    await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: CENTRO });

    const invitado = await request(app).get(RUTA);
    const conSesion = await request(app)
      .get(RUTA)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    expect(ids(invitado).sort()).toEqual([CENTRO, NORTE].sort());
    expect(
      (invitado.body.datos as { esFavorita: boolean }[]).every((fila) => fila.esFavorita === false),
    ).toBe(true);
    const centro = (conSesion.body.datos as { id: string; esFavorita: boolean }[]).find(
      (fila) => fila.id === CENTRO,
    );
    expect(centro?.esFavorita).toBe(true);
  });

  it('el detalle sin token no trae esFavorita verdadera, reglas completas, publicada ni activo', async () => {
    await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: CENTRO });

    const respuesta = await request(app).get(`${RUTA}/${CENTRO}`);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos.esFavorita).toBe(false);
    expect(respuesta.body.datos).not.toHaveProperty('publicada');
    expect(respuesta.body.datos).not.toHaveProperty('activo');
    expect(respuesta.body.datos.reglas).not.toHaveProperty('serviciosSinAnticipo');
  });

  it.each(['sin publicar', 'inactiva'] as const)(
    'una barbería %s es 404 para el invitado en todas las lecturas y sale del listado',
    async (caso) => {
      await baseDatos.barberia.update({
        where: { id: NORTE },
        data: caso === 'sin publicar' ? { publicada: false } : { activo: false },
      });
      await crearFoto(IDS_PRUEBA.perfilBarberoOtra, NORTE);

      const listado = await request(app).get(RUTA);
      expect(ids(listado)).toEqual([CENTRO]);

      for (const [nombre, ruta] of lecturas(NORTE, IDS_PRUEBA.perfilBarberoOtra).slice(1)) {
        const respuesta = await request(app).get(ruta);
        expect(respuesta.status, nombre).toBe(404);
        expect(respuesta.body.error.codigo, nombre).toBe('NO_ENCONTRADO');
      }
    },
  );

  it('el perfil del barbero de una barbería sin publicar es 404 para el invitado aunque exista un propietario', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });

    const respuesta = await request(app).get(`${RUTA}/${CENTRO}/barberos/${CARLOS}`);

    expect(respuesta.status).toBe(404);
  });

  it('un miembro con sesión sigue viendo su barbería sin publicar', async () => {
    await baseDatos.barberia.update({ where: { id: CENTRO }, data: { publicada: false } });
    const propietario = cabeceraDePrueba(tokenDePrueba(PROPIETARIO));
    const barbero = cabeceraDePrueba(tokenDePrueba(BARBERO));

    const detalle = await request(app).get(`${RUTA}/${CENTRO}`).set(propietario);
    expect(detalle.status).toBe(200);
    expect(detalle.body.datos).toMatchObject({ publicada: false, activo: true });
    for (const ruta of [
      `${RUTA}/${CENTRO}/servicios`,
      `${RUTA}/${CENTRO}/barberos`,
      `${RUTA}/${CENTRO}/barberos/${CARLOS}/portafolio`,
      `${RUTA}/${CENTRO}/resenas`,
    ]) {
      expect((await request(app).get(ruta).set(propietario)).status, ruta).toBe(200);
    }
    expect(
      (await request(app).get(`${RUTA}/${CENTRO}/barberos/${CARLOS}`).set(barbero)).status,
    ).toBe(200);
    // Un usuario sin membresia en esa barbería, aunque tenga sesión, no la ve.
    const ajeno = cabeceraDePrueba(tokenDePrueba(IDS_PRUEBA.propietarioOtra));
    expect((await request(app).get(`${RUTA}/${CENTRO}`).set(ajeno)).status).toBe(404);
  });

  it('las reseñas del invitado no exponen nombre completo, correo, teléfono ni ids de usuario', async () => {
    const respuesta = await request(app).get(`${RUTA}/${CENTRO}/resenas`);

    expect(respuesta.status).toBe(200);
    const texto = JSON.stringify(respuesta.body);
    expect(texto).not.toContain('cliente@barberly.test');
    expect(texto).not.toContain('0991234567');
    expect(texto).not.toContain(CLIENTE);
    const [resena] = respuesta.body.datos as Record<string, unknown>[];
    expect(resena).toMatchObject({ autor: 'Cliente', esPropia: false, editableHastaEn: null });
    expect(Object.keys(resena!).sort()).toEqual(
      [
        'actualizadoEn',
        'autor',
        'barbero',
        'calificacion',
        'citaId',
        'comentario',
        'creadoEn',
        'editableHastaEn',
        'esPropia',
        'id',
        'servicio',
      ].sort(),
    );
  });

  it('el portafolio del invitado no trae el respaldo de consentimiento', async () => {
    const respuesta = await request(app).get(`${RUTA}/${CENTRO}/barberos/${CARLOS}/portafolio`);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.datos).toHaveLength(1);
    expect(respuesta.body.datos[0]).not.toHaveProperty('consentimiento');
  });
});

describe('D-115: un token presente se valida igual que siempre', () => {
  it.each(lecturas())('GET %s con token vencido es 401 TOKEN_VENCIDO', async (_n, ruta) => {
    const respuesta = await request(app)
      .get(ruta)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE, -60)));

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('TOKEN_VENCIDO');
  });

  it.each(lecturas())('GET %s con token inválido es 401, nunca invitado', async (_n, ruta) => {
    const respuesta = await request(app).get(ruta).set('Authorization', 'Bearer basura');
    const sinEsquema = await request(app).get(ruta).set('Authorization', 'basura');

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
    expect(sinEsquema.status).toBe(401);
  });

  it('un usuario inactivo con token es 401 y uno con términos pendientes es 403', async () => {
    await crearUsuarioDePrueba({
      id: '00000000-0000-4000-8000-000000000901',
      correo: 'inactivo@barberly.test',
      activo: false,
    });
    await crearUsuarioDePrueba({
      id: '00000000-0000-4000-8000-000000000902',
      correo: 'terminos@barberly.test',
      versionTerminos: `${VERSION_TERMINOS_VIGENTE}-anterior`,
    });

    const inactivo = await request(app)
      .get(RUTA)
      .set(cabeceraDePrueba(tokenDePrueba('00000000-0000-4000-8000-000000000901')));
    const terminos = await request(app)
      .get(RUTA)
      .set(cabeceraDePrueba(tokenDePrueba('00000000-0000-4000-8000-000000000902')));

    expect(inactivo.status).toBe(401);
    expect(terminos.status).toBe(403);
    expect(terminos.body.error.codigo).toBe('TERMINOS_PENDIENTES');
  });
});

describe('D-115: lo privado sigue exigiendo sesión', () => {
  it('favoritas=true sin sesión es 401 AUTENTICACION_REQUERIDA y con sesión sigue funcionando', async () => {
    await crearFavoritoDePrueba({ usuarioId: CLIENTE, barberiaId: CENTRO });

    const invitado = await request(app).get(`${RUTA}?favoritas=true`);
    const conSesion = await request(app)
      .get(`${RUTA}?favoritas=true`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    expect(invitado.status).toBe(401);
    expect(invitado.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
    expect(conSesion.status).toBe(200);
    expect(ids(conSesion)).toEqual([CENTRO]);
  });

  it.each([
    ['disponibilidad', 'get', `${RUTA}/${CENTRO}/disponibilidad`],
    ['días con disponibilidad', 'get', `${RUTA}/${CENTRO}/disponibilidad/dias`],
    ['mis citas', 'get', '/api/v1/citas/mias'],
    ['marcar favorita', 'put', `${RUTA}/${CENTRO}/favorito`],
    ['quitar favorita', 'delete', `${RUTA}/${CENTRO}/favorito`],
    ['servicios con inactivos', 'get', `${RUTA}/${CENTRO}/servicios?incluirInactivos=true`],
  ] as const)('%s sin token es 401', async (_nombre, metodo, ruta) => {
    const respuesta = await request(app)[metodo](ruta);

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
  });
});

describe('D-115: Cache-Control private, no-store en las ocho lecturas públicas', () => {
  const NO_GUARDAR = 'private, no-store';
  const INEXISTENTE = '00000000-0000-4000-8000-0000000000ff';

  it.each(lecturas())('GET %s sin token (200) lo lleva', async (_n, ruta) => {
    const respuesta = await request(app).get(ruta);

    expect(respuesta.status).toBe(200);
    expect(respuesta.headers['cache-control']).toBe(NO_GUARDAR);
  });

  it.each(lecturas())('GET %s con sesión (200) lo lleva', async (_n, ruta) => {
    const respuesta = await request(app)
      .get(ruta)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)));

    expect(respuesta.status).toBe(200);
    expect(respuesta.headers['cache-control']).toBe(NO_GUARDAR);
  });

  it.each(lecturas(INEXISTENTE, INEXISTENTE).slice(1))(
    'GET %s de una barbería inexistente (404) lo lleva',
    async (_n, ruta) => {
      const respuesta = await request(app).get(ruta);

      expect(respuesta.status).toBe(404);
      expect(respuesta.headers['cache-control']).toBe(NO_GUARDAR);
    },
  );

  it.each(lecturas())('GET %s con token vencido (401) lo lleva', async (_n, ruta) => {
    const respuesta = await request(app)
      .get(ruta)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE, -60)));

    expect(respuesta.status).toBe(401);
    expect(respuesta.headers['cache-control']).toBe(NO_GUARDAR);
  });

  it('favoritas=true sin sesión (401 AUTENTICACION_REQUERIDA) lo lleva', async () => {
    const respuesta = await request(app).get(`${RUTA}?favoritas=true`);

    expect(respuesta.status).toBe(401);
    expect(respuesta.headers['cache-control']).toBe(NO_GUARDAR);
  });

  it('el límite por IP (429) también lo lleva', async () => {
    configuracion.PROXIES_CONFIABLES = 1;
    const desde = () =>
      request(app).get(`${RUTA}/no-es-uuid`).set('X-Forwarded-For', '203.0.113.50');

    for (let i = 0; i < LIMITE_LECTURA_PUBLICA_POR_MINUTO; i += 1) await desde();
    const excedida = await desde();

    expect(excedida.status).toBe(429);
    expect(excedida.headers['cache-control']).toBe(NO_GUARDAR);
  });
});

describe('D-115: límites por IP solo para invitados', () => {
  const rutaBarata = (n: number) =>
    // Un id que no es UUID responde 404 sin tocar la base: cuenta igual en el límite.
    n % 2 === 0 ? `${RUTA}/no-es-uuid` : `${RUTA}/no-es-uuid/resenas`;

  it('120 peticiones por minuto sumando los GET públicos; la 121 es 429 y otra IP no se afecta', async () => {
    configuracion.PROXIES_CONFIABLES = 1;
    const desde = (ip: string, ruta: string) => request(app).get(ruta).set('X-Forwarded-For', ip);

    for (let i = 0; i < LIMITE_LECTURA_PUBLICA_POR_MINUTO; i += 1) {
      expect((await desde('203.0.113.7', rutaBarata(i))).status).toBe(404);
    }
    const excedida = await desde('203.0.113.7', `${RUTA}/${CENTRO}`);
    const otraIp = await desde('203.0.113.8', `${RUTA}/${CENTRO}`);

    expect(excedida.status).toBe(429);
    expect(excedida.body.error.codigo).toBe('DEMASIADAS_SOLICITUDES');
    expect(otraIp.status).toBe(200);
  });

  it('los usuarios con sesión no cuentan en el límite público', async () => {
    configuracion.PROXIES_CONFIABLES = 1;
    const cabecera = cabeceraDePrueba(tokenDePrueba(CLIENTE));

    for (let i = 0; i < LIMITE_LECTURA_PUBLICA_POR_MINUTO + 5; i += 1) {
      const respuesta = await request(app)
        .get(rutaBarata(i))
        .set(cabecera)
        .set('X-Forwarded-For', '203.0.113.9');
      expect(respuesta.status).toBe(404);
    }
    const invitadoMismaIp = await request(app)
      .get(`${RUTA}/${CENTRO}`)
      .set('X-Forwarded-For', '203.0.113.9');

    expect(invitadoMismaIp.status).toBe(200);
  });

  it('libreHoy=true: 30 por minuto por IP sin sesión, no por la clave compartida «anonimo»', async () => {
    configuracion.PROXIES_CONFIABLES = 1;
    const libreHoy = (ip: string) =>
      request(app).get(`${RUTA}?libreHoy=true`).set('X-Forwarded-For', ip);

    for (let i = 0; i < 30; i += 1) {
      expect((await libreHoy('198.51.100.1')).status).toBe(200);
    }

    expect((await libreHoy('198.51.100.1')).status).toBe(429);
    // Otra IP de invitado no comparte el cupo.
    expect((await libreHoy('198.51.100.2')).status).toBe(200);
    // Un usuario con sesión tiene su propio cupo, aunque venga de la IP agotada.
    const conSesion = await request(app)
      .get(`${RUTA}?libreHoy=true`)
      .set(cabeceraDePrueba(tokenDePrueba(CLIENTE)))
      .set('X-Forwarded-For', '198.51.100.1');
    expect(conSesion.status).toBe(200);
  });

  it('D-144: sin sesión, libreManana comparte con libreHoy el cupo por IP', async () => {
    configuracion.PROXIES_CONFIABLES = 1;
    const pedir = (filtro: string) =>
      request(app).get(`${RUTA}?${filtro}=true`).set('X-Forwarded-For', '198.51.100.7');

    for (let i = 0; i < 30; i += 1) {
      expect((await pedir(i % 2 ? 'libreHoy' : 'libreManana')).status).toBe(200);
    }

    expect((await pedir('libreManana')).status).toBe(429);
  });

  it('sin proxies confiables un X-Forwarded-For inventado no cambia de cupo', async () => {
    configuracion.PROXIES_CONFIABLES = 0;
    const libreHoy = (ip: string) =>
      request(app).get(`${RUTA}?libreHoy=true`).set('X-Forwarded-For', ip);

    for (let i = 0; i < 30; i += 1) {
      expect((await libreHoy(`198.51.100.${i + 1}`)).status).toBe(200);
    }

    expect((await libreHoy('198.51.100.200')).status).toBe(429);
  });

  it('las direcciones IPv6 de una misma subred comparten cupo', async () => {
    configuracion.PROXIES_CONFIABLES = 1;
    const libreHoy = (ip: string) =>
      request(app).get(`${RUTA}?libreHoy=true`).set('X-Forwarded-For', ip);

    for (let i = 0; i < 30; i += 1) {
      expect((await libreHoy(`2001:db8:abcd:12:0:0:0:${i + 1}`)).status).toBe(200);
    }

    expect((await libreHoy('2001:db8:abcd:12:ffff:0:0:1')).status).toBe(429);
  });

  it('libreHoy: IPv6 de subredes distintas (/56) no comparten cupo', async () => {
    configuracion.PROXIES_CONFIABLES = 1;
    const libreHoy = (ip: string) =>
      request(app).get(`${RUTA}?libreHoy=true`).set('X-Forwarded-For', ip);

    for (let i = 0; i < 30; i += 1) {
      expect((await libreHoy(`2001:db8:abcd:12:0:0:0:${i + 1}`)).status).toBe(200);
    }

    expect((await libreHoy('2001:db8:abcd:12:0:0:0:99')).status).toBe(429);
    // Cambia el tercer grupo (dentro del /56 sigue siendo el mismo) y el segundo bloque de 56 bits.
    expect((await libreHoy('2001:db8:abcd:1300:0:0:0:1')).status).toBe(200);
    expect((await libreHoy('2001:db8:abce:12:0:0:0:1')).status).toBe(200);
  });

  it('lectura pública: IPv6 de la misma subred comparten límite y las de otra subred no', async () => {
    configuracion.PROXIES_CONFIABLES = 1;
    const desde = (ip: string, ruta: string) => request(app).get(ruta).set('X-Forwarded-For', ip);

    for (let i = 0; i < LIMITE_LECTURA_PUBLICA_POR_MINUTO; i += 1) {
      expect((await desde(`2001:db8:abcd:12:0:0:0:${i + 1}`, rutaBarata(i))).status).toBe(404);
    }

    expect((await desde('2001:db8:abcd:12:ffff:0:0:1', rutaBarata(0))).status).toBe(429);
    expect((await desde('2001:db8:abce:12:0:0:0:1', rutaBarata(0))).status).toBe(404);
  });

  it('crear los limitadores no emite ERR_ERL_KEY_GEN_IPV6 (la clave ya agrupa IPv6)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      vi.resetModules();
      await import('../../compartido/limites');
      const mensajes = [...error.mock.calls, ...aviso.mock.calls].map((llamada) =>
        llamada.map(String).join(' '),
      );
      expect(mensajes.filter((m) => m.includes('ERR_ERL_KEY_GEN_IPV6'))).toEqual([]);
    } finally {
      error.mockRestore();
      aviso.mockRestore();
    }
  });
});
