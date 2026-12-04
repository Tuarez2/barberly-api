// Contador del asesor de estilo en el perfil (T5.8, IA-07, D-35, D-34, RN-29, SEG-02):
// GET /api/v1/usuarios/yo agrega `consultasIaRestantes` (IA_LIMITE_DIARIO menos las ConsultaEstilo
// del usuario hoy, sin bajar de 0) y `renuevaEn` (proxima medianoche de America/Guayaquil en ISO UTC).
// Especificacion: docs/especificaciones/asesor.md (Contratos), docs/decisiones.md (D-34, D-35).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { VERSION_TERMINOS_VIGENTE } from '../../compartido/contrato';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearConsultaEstiloDePrueba,
  crearConsultasEstiloDePrueba,
} from '../../pruebas/asesor-estilo';
import {
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const RUTA_YO = '/api/v1/usuarios/yo';
const CLIENTE = IDS_PRUEBA.cliente;
const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const ANA = idPrueba(107);

// America/Guayaquil es UTC-5 todo el ano. 2026-11-30 es lunes.
const DOMINGO = '2026-11-29';
const LUNES = '2026-11-30';
const MARTES = '2026-12-01';
const MIERCOLES = '2026-12-02';

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}-05:00`);
}
// Medianoche local del dia en ISO UTC (05:00Z).
const medianoche = (fecha: string) => local(fecha, '00:00:00').toISOString();

function consultarYo(usuarioId: string | null = CLIENTE) {
  const peticion = request(app).get(RUTA_YO);
  if (usuarioId) peticion.set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return peticion;
}

// Exige 200 primero para que el fallo muestre la respuesta y no un undefined.
async function contador(usuarioId: string = CLIENTE) {
  const respuesta = await consultarYo(usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  const { consultasIaRestantes, renuevaEn } = respuesta.body.datos;
  return { consultasIaRestantes, renuevaEn };
}

const consultas = (
  cantidad: number,
  creadoEn: Date,
  usuarioId: string = CLIENTE,
  barberiaId: string = CENTRO,
) => crearConsultasEstiloDePrueba(cantidad, { usuarioId, barberiaId, creadoEn });

let limiteOriginal: number;

beforeEach(async () => {
  limiteOriginal = configuracion.IA_LIMITE_DIARIO;
  configuracion.IA_LIMITE_DIARIO = 5;
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  fijarAhora(local(LUNES, '10:00:00'));
});

afterEach(() => {
  restaurarAhora();
  configuracion.IA_LIMITE_DIARIO = limiteOriginal;
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('IA-07, D-35: GET /api/v1/usuarios/yo con el contador del asesor', () => {
  it('D-35: sin consultas devuelve el limite completo y la proxima medianoche local en ISO UTC, junto al perfil de D-18', async () => {
    const respuesta = await consultarYo();

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({
      datos: {
        id: CLIENTE,
        nombre: 'Cliente',
        correo: 'cliente@barberly.test',
        telefono: '0991234567',
        urlFoto: null,
        perfilCompleto: true,
        terminosVigentes: true,
        versionTerminosVigente: VERSION_TERMINOS_VIGENTE,
        consentimientoIaEn: null,
        membresias: [],
        consultasIaRestantes: 5,
        renuevaEn: '2026-12-01T05:00:00.000Z',
        notificacionesNoLeidas: 0,
      },
    });
  });

  it('IA-07: con 2 consultas hoy y limite 5 quedan 3', async () => {
    await consultas(2, local(LUNES, '08:00:00'));

    expect(await contador()).toEqual({
      consultasIaRestantes: 3,
      renuevaEn: medianoche(MARTES),
    });
  });

  it('D-34: suma las consultas del usuario en todas las barberias', async () => {
    await consultas(1, local(LUNES, '08:00:00'), CLIENTE, CENTRO);
    await consultas(2, local(LUNES, '09:00:00'), CLIENTE, NORTE);

    expect((await contador()).consultasIaRestantes).toBe(2);
  });

  it('D-34: solo cuenta las del usuario del token, no las de otros usuarios', async () => {
    await consultas(4, local(LUNES, '08:00:00'), ANA, CENTRO);
    await consultas(1, local(LUNES, '08:30:00'), ANA, NORTE);
    await consultas(1, local(LUNES, '09:00:00'));

    expect((await contador()).consultasIaRestantes).toBe(4);
    expect((await contador(ANA)).consultasIaRestantes).toBe(0);
  });

  it('IA-07: el propietario y el barbero tambien reciben su contador', async () => {
    await consultas(1, local(LUNES, '08:00:00'), IDS_PRUEBA.propietario);

    expect(await contador(IDS_PRUEBA.propietario)).toEqual({
      consultasIaRestantes: 4,
      renuevaEn: medianoche(MARTES),
    });
    expect((await contador(IDS_PRUEBA.barbero)).consultasIaRestantes).toBe(5);
  });

  it('RN-29: con el limite usado devuelve 0', async () => {
    await consultas(5, local(LUNES, '08:00:00'));

    expect(await contador()).toEqual({
      consultasIaRestantes: 0,
      renuevaEn: medianoche(MARTES),
    });
  });

  it('D-35: con mas consultas que el limite no baja de 0', async () => {
    await consultas(7, local(LUNES, '08:00:00'));

    expect((await contador()).consultasIaRestantes).toBe(0);
  });

  it('RN-29: lee IA_LIMITE_DIARIO en cada consulta (con 2 y 1 consulta queda 1; con 2 y 3 queda 0)', async () => {
    configuracion.IA_LIMITE_DIARIO = 2;
    await consultas(1, local(LUNES, '08:00:00'));
    expect((await contador()).consultasIaRestantes).toBe(1);

    await consultas(2, local(LUNES, '09:00:00'));
    expect((await contador()).consultasIaRestantes).toBe(0);
  });

  it('D-34: las consultas de ayer no cuentan, aunque sean de las 23:59:59 locales', async () => {
    await consultas(3, local(DOMINGO, '23:59:59'));
    await consultas(1, local(LUNES, '00:00:00'));

    expect((await contador()).consultasIaRestantes).toBe(4);
  });

  it('SEG-02: sin token responde 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await consultarYo(null);

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
  });
});

describe('D-34: el dia es el calendario de America/Guayaquil (reloj cerca de medianoche)', () => {
  it('RN-29: con 5 consultas el lunes, a las 23:59:59 locales quedan 0 y renuevaEn es el martes 00:00 local (05:00 UTC)', async () => {
    await consultas(5, local(LUNES, '23:50:00'));
    fijarAhora(local(LUNES, '23:59:59'));

    expect(await contador()).toEqual({
      consultasIaRestantes: 0,
      renuevaEn: '2026-12-01T05:00:00.000Z',
    });
  });

  it('RN-29: a las 00:00:00 del martes vuelve al limite completo y renuevaEn pasa al miercoles 00:00 local', async () => {
    await consultas(5, local(LUNES, '23:50:00'));
    fijarAhora(local(MARTES, '00:00:00'));

    expect(await contador()).toEqual({
      consultasIaRestantes: 5,
      renuevaEn: medianoche(MIERCOLES),
    });
  });

  it('D-34: a las 19:30 locales del lunes (ya martes en UTC) cuenta las del lunes por la manana y renuevaEn sigue en el martes', async () => {
    await consultas(2, local(LUNES, '08:00:00')); // 13:00Z del lunes
    await consultas(1, local(LUNES, '19:10:00')); // 00:10Z del martes
    fijarAhora(local(LUNES, '19:30:00')); // 00:30Z del martes

    expect(await contador()).toEqual({
      consultasIaRestantes: 2,
      renuevaEn: medianoche(MARTES),
    });
  });

  it('D-34: a las 00:30 locales del martes no cuenta las del lunes a las 20:00 (que en UTC ya son martes)', async () => {
    await consultas(3, local(LUNES, '20:00:00')); // 01:00Z del martes
    await crearConsultaEstiloDePrueba({
      usuarioId: CLIENTE,
      barberiaId: NORTE,
      creadoEn: local(MARTES, '00:10:00'),
    });
    fijarAhora(local(MARTES, '00:30:00'));

    expect(await contador()).toEqual({
      consultasIaRestantes: 4,
      renuevaEn: medianoche(MIERCOLES),
    });
  });
});
