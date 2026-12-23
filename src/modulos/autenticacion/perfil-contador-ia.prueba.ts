// Contador de simulaciones del asesor en el perfil (T5.8, T8.33, T10.67, IA-07, D-35, D-76, D-102,
// RN-28, RN-29, SEG-02): GET /api/v1/usuarios/yo devuelve `pruebasIaRestantes`
// (IA_LIMITE_PRUEBATELO_MENSUAL menos los UsoPruebatelo del usuario en el mes, sin bajar de 0) y
// `renuevaEn` (dia 1 del mes siguiente a las 00:00 de America/Guayaquil en ISO UTC). Ya no devuelve
// `consultasIaRestantes`: el analisis no tiene contador visible. `consentimientoIaEn` es null si el
// consentimiento es anterior a IA_CONSENTIMIENTO_VIGENTE_DESDE.
// Especificacion: docs/especificaciones/asesor.md (Contratos), docs/decisiones.md (D-35, D-76, D-102).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { VERSION_TERMINOS_VIGENTE } from '../../compartido/contrato';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import { crearUsosPruebateloDePrueba } from '../../pruebas/asesor-estilo';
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
const ANA = idPrueba(107);

// America/Guayaquil es UTC-5 todo el ano. 2026-11-30 (lunes) es el ultimo dia de noviembre y
// 2026-12-01 (martes) el primero de diciembre.
const DOMINGO = '2026-11-29';
const LUNES = '2026-11-30';
const MARTES = '2026-12-01';

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}-05:00`);
}
// D-76: el dia 1 del mes siguiente a las 00:00 locales, en ISO UTC (05:00Z).
const INICIO_DICIEMBRE = '2026-12-01T05:00:00.000Z';
const INICIO_ENERO = '2027-01-01T05:00:00.000Z';

function consultarYo(usuarioId: string | null = CLIENTE) {
  const peticion = request(app).get(RUTA_YO);
  if (usuarioId) peticion.set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return peticion;
}

// Exige 200 primero para que el fallo muestre la respuesta y no un undefined.
async function contador(usuarioId: string = CLIENTE) {
  const respuesta = await consultarYo(usuarioId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  const { pruebasIaRestantes, renuevaEn } = respuesta.body.datos;
  return { pruebasIaRestantes, renuevaEn };
}

const usos = (cantidad: number, creadoEn: Date, usuarioId: string = CLIENTE) =>
  crearUsosPruebateloDePrueba(cantidad, { usuarioId, creadoEn });

let limitePruebasOriginal: number;
let vigenteDesdeOriginal: Date;

beforeEach(async () => {
  limitePruebasOriginal = configuracion.IA_LIMITE_PRUEBATELO_MENSUAL;
  vigenteDesdeOriginal = configuracion.IA_CONSENTIMIENTO_VIGENTE_DESDE;
  configuracion.IA_LIMITE_PRUEBATELO_MENSUAL = 6;
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  fijarAhora(local(LUNES, '10:00:00'));
});

afterEach(() => {
  restaurarAhora();
  configuracion.IA_LIMITE_PRUEBATELO_MENSUAL = limitePruebasOriginal;
  configuracion.IA_CONSENTIMIENTO_VIGENTE_DESDE = vigenteDesdeOriginal;
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('IA-07, D-35, D-102: GET /api/v1/usuarios/yo con el contador de simulaciones', () => {
  it('D-102: sin usos devuelve las 6 simulaciones y el inicio del mes siguiente en ISO UTC, sin contador de consultas, junto al perfil de D-18', async () => {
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
        pruebasIaRestantes: 6,
        renuevaEn: INICIO_DICIEMBRE,
        limitesIa: { analisisDiarios: 5, simulacionesMensuales: 6 },
        notificacionesNoLeidas: 0,
      },
    });
  });

  it('D-36, D-76: descuenta los UsoPruebatelo del mes, no cuenta los del mes pasado y no baja de 0', async () => {
    await usos(1, local(DOMINGO, '12:00:00'));
    await usos(3, local('2026-10-31', '23:59:59'));
    expect((await contador()).pruebasIaRestantes).toBe(5);

    await usos(7, local(LUNES, '08:00:00'));
    expect((await contador()).pruebasIaRestantes).toBe(0);
  });

  it('solo cuenta los usos del usuario del token, no los de otros usuarios', async () => {
    await usos(4, local(LUNES, '08:00:00'), ANA);
    await usos(1, local(LUNES, '09:00:00'));

    expect((await contador()).pruebasIaRestantes).toBe(5);
    expect((await contador(ANA)).pruebasIaRestantes).toBe(2);
  });

  it('IA-07: el propietario y el barbero tambien reciben su contador', async () => {
    await usos(1, local(LUNES, '08:00:00'), IDS_PRUEBA.propietario);

    expect(await contador(IDS_PRUEBA.propietario)).toEqual({
      pruebasIaRestantes: 5,
      renuevaEn: INICIO_DICIEMBRE,
    });
    expect((await contador(IDS_PRUEBA.barbero)).pruebasIaRestantes).toBe(6);
  });

  it('RN-29: lee IA_LIMITE_PRUEBATELO_MENSUAL en cada consulta', async () => {
    configuracion.IA_LIMITE_PRUEBATELO_MENSUAL = 2;
    await usos(1, local(LUNES, '08:00:00'));
    expect((await contador()).pruebasIaRestantes).toBe(1);

    await usos(2, local(LUNES, '09:00:00'));
    expect((await contador()).pruebasIaRestantes).toBe(0);
  });

  it('SEG-02: sin token responde 401 AUTENTICACION_REQUERIDA', async () => {
    const respuesta = await consultarYo(null);

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');
  });
});

describe('D-76: el mes es el calendario de America/Guayaquil (reloj cerca del cambio de mes)', () => {
  it('con 6 simulaciones el 30 de noviembre, a las 23:59:59 locales quedan 0 y renuevaEn es el 1 de diciembre 00:00 local (05:00 UTC)', async () => {
    await usos(6, local(LUNES, '23:50:00'));
    fijarAhora(local(LUNES, '23:59:59'));

    expect(await contador()).toEqual({ pruebasIaRestantes: 0, renuevaEn: INICIO_DICIEMBRE });
  });

  it('a las 00:00:00 del 1 de diciembre vuelve al limite completo y renuevaEn pasa al 1 de enero 00:00 local', async () => {
    await usos(6, local(LUNES, '23:50:00'));
    fijarAhora(local(MARTES, '00:00:00'));

    expect(await contador()).toEqual({ pruebasIaRestantes: 6, renuevaEn: INICIO_ENERO });
  });

  it('a las 19:30 locales del 30 de noviembre (ya diciembre en UTC) cuenta las de esa manana y renuevaEn sigue en el 1 de diciembre', async () => {
    await usos(2, local(LUNES, '08:00:00')); // 13:00Z del lunes
    await usos(1, local(LUNES, '19:10:00')); // 00:10Z del martes
    fijarAhora(local(LUNES, '19:30:00')); // 00:30Z del martes

    expect(await contador()).toEqual({ pruebasIaRestantes: 3, renuevaEn: INICIO_DICIEMBRE });
  });
});

describe('RN-28, D-102: consentimientoIaEn con fecha de corte', () => {
  const CONSENTIMIENTO = new Date('2026-11-01T15:00:00.000Z');

  it('devuelve la fecha si es posterior al corte y null si es anterior', async () => {
    await baseDatos.usuario.update({
      where: { id: CLIENTE },
      data: { consentimientoIaEn: CONSENTIMIENTO },
    });

    configuracion.IA_CONSENTIMIENTO_VIGENTE_DESDE = new Date('2026-10-01T00:00:00-05:00');
    const vigente = await consultarYo();
    expect(vigente.body.datos.consentimientoIaEn).toBe(CONSENTIMIENTO.toISOString());

    configuracion.IA_CONSENTIMIENTO_VIGENTE_DESDE = new Date('2026-12-17T00:00:00-05:00');
    const anterior = await consultarYo();
    expect(anterior.body.datos.consentimientoIaEn).toBeNull();
  });
});
