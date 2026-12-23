// Registrar cita por el personal (T9.7, RES-16, D-66, D-67, RN-PNL-C, NOT-02, SEG-04, D2, D-18, D-41):
// GET /api/v1/barberias/:id/clientes y POST /api/v1/barberias/:id/citas.
// Especificacion: docs/especificaciones/panel-2.md (API; Avisos de las acciones del panel; Criterios
// "Registrar cita"). Los avisos se capturan con el doble de src/pruebas/envio-notificaciones.ts.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { configuracion } from '../../compartido/configuracion';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba as envio,
  instalarEnvioNotificacionesDePrueba,
} from '../../pruebas/envio-notificaciones';
import {
  crearBarberiaDePrueba,
  crearBarberoDePrueba,
  crearBloqueoDePrueba,
  crearCitaDePrueba,
  crearDispositivoPushDePrueba,
  crearHorarioDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { capturarRegistro } from '../../pruebas/rastros';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';

const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero; // Centro
const ANDRES = IDS_PRUEBA.perfilBarberoOtra; // Norte
const CORTE = IDS_PRUEBA.servicioCorte; // Centro, 30 min
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const PROPIETARIO = IDS_PRUEBA.propietario;
const PROPIETARIA_NORTE = IDS_PRUEBA.propietarioOtra;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const USUARIO_LUIS = idPrueba(106);
const LUIS = idPrueba(303); // Perfil de Luis en Centro
const ANA = idPrueba(107); // Cliente con cuenta, otro usuario
const DUENO_LIMITE = idPrueba(120); // Propietario aparte para la prueba del limite de GET clientes
const BARBERIA_LIMITE = idPrueba(210);

const TELEFONO_CLIENTE = '+593991234567'; // el del CLIENTE con cuenta
const TELEFONO_ANA = '+593987654321';
const TELEFONO_MANUAL = '+593991234567'; // el que el panel escribe a mano en los casos de privacidad
const NOMBRE_MANUAL = 'Ana Pérez';

const T_LUIS = 'ExponentPushToken[luis]';
const T_CARLOS = 'ExponentPushToken[carlos]';
const T_CLIENTE = 'ExponentPushToken[cliente]';
const T_PROPIETARIO = 'ExponentPushToken[propietario]';
const T_ANDRES = 'ExponentPushToken[andres]';
const T_PROPIETARIA_NORTE = 'ExponentPushToken[propietaria-norte]';

// 2026-12-01 es martes; America/Guayaquil es UTC-5 todo el ano.
const GUAYAQUIL = '-05:00';
const HOY = '2026-12-01';
const MARTES = '2026-12-08';
const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}:00${GUAYAQUIL}`);
const AHORA = local(HOY, '10:00');
const iso = (fecha: string, hora: string) => local(fecha, hora).toISOString();

let numeroPrueba = 0;
let ip = '10.9.0.1';
const proxiesOriginales = configuracion.PROXIES_CONFIABLES;
let numeroClave = 0;
const nuevaClave = () => idPrueba(910_000 + ++numeroClave);

type Cuerpo = Record<string, unknown>;

// Por defecto: cita a nombre de una persona sin cuenta, con Luis el martes siguiente a las 10:00.
function cuerpo(cambios: Cuerpo = {}): Cuerpo {
  return {
    servicioId: CORTE,
    barberoId: LUIS,
    iniciaEn: iso(MARTES, '10:00'),
    claveIdempotencia: nuevaClave(),
    nombreCliente: NOMBRE_MANUAL,
    telefonoCliente: TELEFONO_MANUAL,
    ...cambios,
  };
}
// Igual, pero vinculada a la cuenta del cliente (D-66).
function cuerpoConCuenta(cambios: Cuerpo = {}): Cuerpo {
  const resto = cuerpo(cambios);
  if (!('nombreCliente' in cambios)) delete resto.nombreCliente;
  if (!('telefonoCliente' in cambios)) delete resto.telefonoCliente;
  return { ...resto, clienteId: CLIENTE, ...cambios };
}
function sinCampo(campo: string, base: Cuerpo = cuerpo({ claveIdempotencia: nuevaClave() })) {
  const copia = { ...base };
  delete copia[campo];
  return copia;
}

function registrar(datos: Cuerpo = cuerpo(), usuarioId: string = PROPIETARIO, barberiaId = CENTRO) {
  return request(app)
    .post(`/api/v1/barberias/${barberiaId}/citas`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)))
    .send(datos);
}
// Exige 201 primero: mientras la ruta no exista, el fallo muestra el 404 y no un TypeError.
async function crear(
  datos: Cuerpo = cuerpo(),
  usuarioId: string = PROPIETARIO,
  barberiaId: string = CENTRO,
) {
  const respuesta = await registrar(datos, usuarioId, barberiaId);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
  return respuesta.body.datos as { id: string; estado: string };
}
// Control para los casos 404 y de rechazo: una cita valida a otra hora prueba que la ruta existe.
async function control() {
  await crear(cuerpo({ iniciaEn: iso(MARTES, '16:00') }));
}

function buscarClientes(
  telefono: string | undefined,
  usuarioId: string = PROPIETARIO,
  barberiaId = CENTRO,
) {
  const solicitud = request(app)
    .get(`/api/v1/barberias/${barberiaId}/clientes`)
    .set('X-Forwarded-For', ip)
    .set(cabeceraDePrueba(tokenDePrueba(usuarioId)));
  return telefono === undefined ? solicitud : solicitud.query({ telefono });
}

function esperarError(respuesta: request.Response, estado: number, codigo: string) {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(estado);
  expect(respuesta.body.error.codigo).toBe(codigo);
  expect(respuesta.body.error.mensaje).toEqual(expect.any(String));
  expect(respuesta.body.datos).toBeUndefined();
}
const esperarNoEncontrado = (respuesta: request.Response) =>
  esperarError(respuesta, 404, 'NO_ENCONTRADO');
function esperarInvalido(respuesta: request.Response) {
  esperarError(respuesta, 422, 'DATOS_INVALIDOS');
  expect(respuesta.body.error.detalles).toEqual(expect.any(Array));
}

const citasEnBase = () => baseDatos.cita.findMany({ orderBy: { creadoEn: 'asc' } });
const auditoriasPersonal = () =>
  baseDatos.registroAuditoria.findMany({ where: { accion: 'CITA_REGISTRADA_POR_PERSONAL' } });

const avisosA = (token: string) => envio.avisosA(token);
const destinos = () => [...new Set(envio.enviados.flatMap((capturado) => capturado.tokens))].sort();

beforeAll(() => {
  configuracion.PROXIES_CONFIABLES = 1;
});

beforeEach(async () => {
  numeroClave = 0;
  numeroPrueba += 1;
  ip = `10.9.${Math.floor(numeroPrueba / 250)}.${(numeroPrueba % 250) + 1}`;
  await limpiarBase();
  // Centro (propietario; Carlos) y Norte (propietaria otra; Andres), publicadas; mas el cliente.
  await escenarioBase();
  await baseDatos.usuario.update({
    where: { id: CLIENTE },
    data: { telefono: TELEFONO_CLIENTE },
  });
  await crearUsuarioDePrueba({
    id: ANA,
    nombre: 'Ana',
    correo: 'ana@barberly.test',
    telefono: TELEFONO_ANA,
  });
  await crearUsuarioDePrueba({ id: USUARIO_LUIS, nombre: 'Luis', correo: 'luis@barberly.test' });
  await crearBarberoDePrueba({
    usuarioId: USUARIO_LUIS,
    barberiaId: CENTRO,
    perfilId: LUIS,
    nombreVisible: 'Luis',
    servicioIds: [CORTE],
  });
  // D-31: cada barbero necesita horario propio.
  await crearHorarioDePrueba({ barberiaId: CENTRO, perfilBarberoId: CARLOS });
  await crearHorarioDePrueba({ barberiaId: CENTRO, perfilBarberoId: LUIS });
  await crearHorarioDePrueba({ barberiaId: NORTE, perfilBarberoId: ANDRES });
  for (const [usuarioId, token] of [
    [USUARIO_LUIS, T_LUIS],
    [USUARIO_CARLOS, T_CARLOS],
    [CLIENTE, T_CLIENTE],
    [PROPIETARIO, T_PROPIETARIO],
    [IDS_PRUEBA.barberoOtra, T_ANDRES],
    [PROPIETARIA_NORTE, T_PROPIETARIA_NORTE],
  ] as const) {
    await crearDispositivoPushDePrueba({ usuarioId, token });
  }
  instalarEnvioNotificacionesDePrueba();
  fijarAhora(AHORA);
});

afterEach(() => {
  restaurarAhora();
  desinstalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  configuracion.PROXIES_CONFIABLES = proxiesOriginales;
  await limpiarBase();
});

// Cita previa del usuario en una barberia (la condicion de GET clientes, D-66).
function citaPrevia(clienteId: string, barberiaId = CENTRO) {
  return barberiaId === CENTRO
    ? crearCitaDePrueba({
        barberiaId,
        perfilBarberoId: CARLOS,
        servicioId: CORTE,
        clienteId,
        iniciaEn: local(MARTES, '15:00'),
      })
    : crearCitaDePrueba({
        barberiaId,
        perfilBarberoId: ANDRES,
        servicioId: CORTE_NORTE,
        clienteId,
        iniciaEn: local(MARTES, '15:00'),
      });
}

describe('RES-16, D-66, SEG-04: GET /api/v1/barberias/:id/clientes', () => {
  it('RES-16: con el telefono de un usuario con una cita previa aqui responde 200 [{ id, nombre }]', async () => {
    await citaPrevia(CLIENTE);

    const respuesta = await buscarClientes(TELEFONO_CLIENTE);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body).toEqual({ datos: [{ id: CLIENTE, nombre: 'Cliente' }] });
  });

  it('RES-16: normaliza el telefono local 09... a +593 como en el registro', async () => {
    await citaPrevia(CLIENTE);

    const respuesta = await buscarClientes('0991234567');

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.datos).toEqual([{ id: CLIENTE, nombre: 'Cliente' }]);
  });

  it('D-18: un barbero de la barberia tambien puede consultar', async () => {
    await citaPrevia(CLIENTE);

    const respuesta = await buscarClientes(TELEFONO_CLIENTE, USUARIO_LUIS);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body.datos).toEqual([{ id: CLIENTE, nombre: 'Cliente' }]);
  });

  it('SEG-04: un usuario con cuenta pero sin citas aqui da [] (no revela la cuenta)', async () => {
    await citaPrevia(CLIENTE); // control: la ruta responde con datos para otro telefono

    const respuesta = await buscarClientes(TELEFONO_ANA);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body).toEqual({ datos: [] });
    expect((await buscarClientes(TELEFONO_CLIENTE)).body.datos).toHaveLength(1);
  });

  it('SEG-04: un usuario con citas solo en otra barberia da []', async () => {
    await citaPrevia(ANA, NORTE);

    const respuesta = await buscarClientes(TELEFONO_ANA);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body).toEqual({ datos: [] });
    // Control: desde Norte si lo ve.
    const desdeNorte = await buscarClientes(TELEFONO_ANA, PROPIETARIA_NORTE, NORTE);
    expect(desdeNorte.body.datos).toEqual([{ id: ANA, nombre: 'Ana' }]);
  });

  it('un telefono sin ningun usuario da [] con la misma forma', async () => {
    await citaPrevia(CLIENTE);

    const respuesta = await buscarClientes('+593911111111');

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body).toEqual({ datos: [] });
  });

  it('solo devuelve un Usuario activo: con la cuenta desactivada da []', async () => {
    await citaPrevia(CLIENTE);
    await baseDatos.usuario.update({ where: { id: CLIENTE }, data: { activo: false } });

    const respuesta = await buscarClientes(TELEFONO_CLIENTE);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body).toEqual({ datos: [] });
  });

  it.each([['abc'], ['12345'], ['+5939912']])(
    'telefono invalido (%s) → DATOS_INVALIDOS',
    async (telefono) => {
      esperarInvalido(await buscarClientes(telefono));
    },
  );

  it('sin telefono → DATOS_INVALIDOS', async () => {
    esperarInvalido(await buscarClientes(undefined));
  });

  it('sin token → 401', async () => {
    const respuesta = await request(app)
      .get(`/api/v1/barberias/${CENTRO}/clientes`)
      .set('X-Forwarded-For', ip)
      .query({ telefono: TELEFONO_CLIENTE });
    expect(respuesta.status).toBe(401);
  });

  it('D-18: un usuario sin membresia en la barberia recibe NO_ENCONTRADO', async () => {
    await citaPrevia(CLIENTE);
    esperarNoEncontrado(await buscarClientes(TELEFONO_CLIENTE, CLIENTE));
  });

  it('aislamiento: la propietaria y el barbero de otra barberia reciben NO_ENCONTRADO en Centro', async () => {
    await citaPrevia(CLIENTE);
    esperarNoEncontrado(await buscarClientes(TELEFONO_CLIENTE, PROPIETARIA_NORTE));
    esperarNoEncontrado(await buscarClientes(TELEFONO_CLIENTE, IDS_PRUEBA.barberoOtra));
    // Control: el propietario de Centro si.
    expect((await buscarClientes(TELEFONO_CLIENTE)).status).toBe(200);
  });

  it('aislamiento: el propietario de Centro consultando Norte recibe NO_ENCONTRADO', async () => {
    await citaPrevia(ANA, NORTE);
    esperarNoEncontrado(await buscarClientes(TELEFONO_ANA, PROPIETARIO, NORTE));
    expect((await buscarClientes(TELEFONO_ANA, PROPIETARIA_NORTE, NORTE)).status).toBe(200);
  });

  it('SEG-04: el telefono consultado no aparece en lo que registra el logger', async () => {
    await citaPrevia(CLIENTE);
    const captura = capturarRegistro();
    try {
      const respuesta = await buscarClientes(TELEFONO_CLIENTE);
      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
      await buscarClientes('0991234567');
    } finally {
      captura.restaurar();
    }
    const texto = captura.lineas.join('\n');
    expect(texto).not.toContain('991234567');
  });

  it('SEG-04: el limite es de 30 solicitudes por minuto por usuario: la 31 da 429 DEMASIADAS_SOLICITUDES', async () => {
    // Propietario propio para no compartir el contador con las demas pruebas del archivo.
    await crearUsuarioDePrueba({
      id: DUENO_LIMITE,
      nombre: 'Dueno limite',
      correo: 'limite@barberly.test',
    });
    await crearBarberiaDePrueba({ id: BARBERIA_LIMITE, propietarioId: DUENO_LIMITE });

    for (let intento = 1; intento <= 30; intento += 1) {
      const respuesta = await buscarClientes(TELEFONO_CLIENTE, DUENO_LIMITE, BARBERIA_LIMITE);
      expect(respuesta.status, `solicitud ${intento}: ${JSON.stringify(respuesta.body)}`).toBe(200);
    }
    const excedida = await buscarClientes(TELEFONO_CLIENTE, DUENO_LIMITE, BARBERIA_LIMITE);

    esperarError(excedida, 429, 'DEMASIADAS_SOLICITUDES');
  });
});

describe('RES-16, D-67, RN-PNL-C: POST /api/v1/barberias/:id/citas', () => {
  it('RES-16: P registra una cita a nombre de una persona sin cuenta: 201 { datos } CONFIRMADA con clienteId nulo', async () => {
    const respuesta = await registrar();

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(Object.keys(respuesta.body)).toEqual(['datos']);
    expect(respuesta.body.datos).toMatchObject({
      id: expect.any(String),
      estado: 'CONFIRMADA',
      iniciaEn: iso(MARTES, '10:00'),
      terminaEn: iso(MARTES, '10:30'),
      precioReserva: '8.00',
      duracionReserva: 30,
      servicio: { id: CORTE, nombre: 'Corte clasico' },
      barbero: { id: LUIS, nombreVisible: 'Luis' },
    });
    const fila = await baseDatos.cita.findUniqueOrThrow({ where: { id: respuesta.body.datos.id } });
    expect(fila).toMatchObject({
      barberiaId: CENTRO,
      clienteId: null,
      nombreCliente: NOMBRE_MANUAL,
      telefonoCliente: TELEFONO_MANUAL,
      perfilBarberoId: LUIS,
      estado: 'CONFIRMADA',
    });
  });

  it('RES-16, notas: guarda las notas de hasta 200 caracteres', async () => {
    const datos = await crear(cuerpo({ notas: 'a'.repeat(200) }));

    expect((await baseDatos.cita.findUniqueOrThrow({ where: { id: datos.id } })).notas).toBe(
      'a'.repeat(200),
    );
  });

  it('D-66: con clienteId de un usuario con cita previa aqui queda vinculada a su cuenta', async () => {
    await citaPrevia(CLIENTE);

    const datos = await crear(cuerpoConCuenta());

    expect(await baseDatos.cita.findUniqueOrThrow({ where: { id: datos.id } })).toMatchObject({
      clienteId: CLIENTE,
      perfilBarberoId: LUIS,
      estado: 'CONFIRMADA',
    });
  });

  it('D-66: un clienteId sin cita previa en esta barberia no es valido (misma condicion que GET clientes) → NO_ENCONTRADO', async () => {
    await control();

    esperarNoEncontrado(await registrar(cuerpoConCuenta({ clienteId: ANA })));
    expect(await baseDatos.cita.count({ where: { clienteId: ANA } })).toBe(0);
  });

  it('D-67, RN-PNL-C: con anticipoActivo y a 10 minutos del inicio (RN-10: bloque de 15) nace CONFIRMADA, sin Pago y sin aplicar minutosMinAnticipacion', async () => {
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { anticipoActivo: true, montoAnticipo: '3.00', minutosMinAnticipacion: 60 },
    });

    fijarAhora(local(HOY, '10:05')); // el inicio 10:15 cae en un bloque de 15 min (RN-10)

    const respuesta = await registrar(cuerpo({ iniciaEn: iso(HOY, '10:15') }));

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(respuesta.body.datos.estado).toBe('CONFIRMADA');
    const fila = await baseDatos.cita.findUniqueOrThrow({ where: { id: respuesta.body.datos.id } });
    expect(fila).toMatchObject({ estado: 'CONFIRMADA', clienteId: null, anticipoVenceEn: null });
    expect(await baseDatos.pago.count()).toBe(0);
  });

  it('RN-PNL-C: B registra en su propia agenda y recibe 201', async () => {
    const respuesta = await registrar(cuerpo({ barberoId: CARLOS }), USUARIO_CARLOS);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(respuesta.body.datos.barbero).toMatchObject({ id: CARLOS });
  });

  it('D-41: B con el barberoId de un companero recibe NO_ENCONTRADO y no se crea nada', async () => {
    await registrar(
      cuerpo({ barberoId: CARLOS, iniciaEn: iso(MARTES, '16:00') }),
      USUARIO_CARLOS,
    ).then((r) => expect(r.status, JSON.stringify(r.body)).toBe(201)); // control
    const antes = await baseDatos.cita.count();

    esperarNoEncontrado(await registrar(cuerpo({ barberoId: LUIS }), USUARIO_CARLOS));

    expect(await baseDatos.cita.count()).toBe(antes);
  });

  it('RN-PNL-C: HORARIO_PASADO cuando iniciaEn ya paso', async () => {
    await control();

    esperarError(await registrar(cuerpo({ iniciaEn: iso(HOY, '09:00') })), 422, 'HORARIO_PASADO');
    expect(await baseDatos.cita.count()).toBe(1);
  });

  it('RN-05, RN-PNL-C: FUERA_DE_HORARIO fuera del horario del barbero', async () => {
    await control();

    esperarError(
      await registrar(cuerpo({ iniciaEn: iso(MARTES, '20:00') })),
      422,
      'FUERA_DE_HORARIO',
    );
  });

  it('RN-26, RN-PNL-C: BARBERO_NO_DISPONIBLE dentro de un bloqueo del barbero', async () => {
    await crearBloqueoDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: LUIS,
      iniciaEn: local(MARTES, '10:00'),
      terminaEn: local(MARTES, '12:00'),
    });
    await control();

    esperarError(await registrar(cuerpo()), 409, 'BARBERO_NO_DISPONIBLE');
    expect(await baseDatos.cita.count()).toBe(1);
  });

  it('RN-04, RN-PNL-C: HORARIO_OCUPADO con una cita activa de Luis; una que termina a las 10:00 no choca con otra que empieza a las 10:00', async () => {
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: LUIS,
      servicioId: CORTE,
      clienteId: null,
      nombreCliente: 'Otro',
      telefonoCliente: '+593911111111',
      iniciaEn: local(MARTES, '10:00'),
    });

    esperarError(
      await registrar(cuerpo({ iniciaEn: iso(MARTES, '10:15') })),
      409,
      'HORARIO_OCUPADO',
    );
    await crear(cuerpo({ iniciaEn: iso(MARTES, '10:30') })); // empieza cuando la otra termina
    await crear(cuerpo({ iniciaEn: iso(MARTES, '09:30') })); // termina cuando la otra empieza
  });

  it('RN-08, D-66: CRUCE_DEL_CLIENTE solo con clienteId; sin clienteId no se valida cruce', async () => {
    await citaPrevia(CLIENTE);
    await crear(cuerpoConCuenta({ barberoId: LUIS, iniciaEn: iso(MARTES, '10:00') }));

    esperarError(
      await registrar(cuerpoConCuenta({ barberoId: CARLOS, iniciaEn: iso(MARTES, '10:00') })),
      409,
      'CRUCE_DEL_CLIENTE',
    );
    // Sin clienteId, la misma persona (mismo nombre y telefono) a la misma hora con otro barbero entra.
    await crear(cuerpo({ barberoId: LUIS, iniciaEn: iso(MARTES, '11:00') }));
    await crear(cuerpo({ barberoId: CARLOS, iniciaEn: iso(MARTES, '11:00') }));
  });

  it('RES-16: sin clienteId ni nombre/telefono → DATOS_INVALIDOS', async () => {
    await control();
    const base = cuerpo();
    delete base.nombreCliente;
    delete base.telefonoCliente;

    esperarInvalido(await registrar(base));
  });

  it('RES-16: clienteId y nombreCliente a la vez → DATOS_INVALIDOS', async () => {
    await citaPrevia(CLIENTE);

    esperarInvalido(
      await registrar(cuerpo({ clienteId: CLIENTE, iniciaEn: iso(MARTES, '11:00') })),
    );
    expect(await baseDatos.cita.count()).toBe(1);
  });

  it('RES-16: clienteId con telefonoCliente (sin nombre) tambien es DATOS_INVALIDOS', async () => {
    await citaPrevia(CLIENTE);
    const datos = cuerpo({ clienteId: CLIENTE });
    delete datos.nombreCliente;

    esperarInvalido(await registrar(datos));
  });

  it('RES-16: nombreCliente sin telefonoCliente (y al reves) → DATOS_INVALIDOS', async () => {
    esperarInvalido(await registrar(sinCampo('telefonoCliente')));
    esperarInvalido(await registrar(sinCampo('nombreCliente')));
  });

  it.each<[string, Cuerpo]>([
    ['nombreCliente de 1 caracter', { nombreCliente: 'A' }],
    [
      'nombreCliente de 51 caracteres',
      { nombreCliente: `${'a'.repeat(16)} ${'b'.repeat(16)} ${'c'.repeat(17)}` },
    ],
    ['nombreCliente con palabra de 21 caracteres', { nombreCliente: 'a'.repeat(21) }],
    ['nombreCliente con numeros', { nombreCliente: 'Pedro 99' }],
    ['nombreCliente con punto', { nombreCliente: 'Ana P.' }],
    ['telefonoCliente que no es +593', { telefonoCliente: 'abc' }],
    ['notas de 201 caracteres', { notas: 'a'.repeat(201) }],
    ['servicioId que no es UUID', { servicioId: 'x' }],
    ['barberoId que no es UUID', { barberoId: 'x' }],
    ['iniciaEn que no es fecha', { iniciaEn: 'manana' }],
    ['campo extra', { precio: '1.00' }],
  ])('DATOS_INVALIDOS con %s', async (_nombre, cambios) => {
    await control();

    esperarInvalido(await registrar(cuerpo(cambios)));
    expect(await baseDatos.cita.count()).toBe(1);
  });

  it('D-75: nombreCliente acepta apostrofo, guion, tildes, NFD, apostrofo tipografico y reduce espacios repetidos', async () => {
    const respuesta = await registrar(
      cuerpo({ nombreCliente: '  Jose\u0301   O\u2019Connor-Núñez  ' }),
    );

    expect(respuesta.status).toBe(201);
    const guardada = await baseDatos.cita.findUniqueOrThrow({
      where: { id: respuesta.body.datos.id },
    });
    expect(guardada.nombreCliente).toBe("José O'Connor-Núñez");
  });

  it('D2: claveIdempotencia es obligatoria: sin ella → DATOS_INVALIDOS', async () => {
    await control();

    esperarInvalido(await registrar(sinCampo('claveIdempotencia')));
    expect(await baseDatos.cita.count()).toBe(1);
  });

  it.each([['no-es-uuid'], [''], ['12345678']])(
    'D2: claveIdempotencia que no es UUID (%j) → DATOS_INVALIDOS',
    async (clave) => {
      await control();

      esperarInvalido(await registrar(cuerpo({ claveIdempotencia: clave })));
      expect(await baseDatos.cita.count()).toBe(1);
    },
  );

  it('sin token → 401', async () => {
    const respuesta = await request(app)
      .post(`/api/v1/barberias/${CENTRO}/citas`)
      .set('X-Forwarded-For', ip)
      .send(cuerpo());
    expect(respuesta.status).toBe(401);
  });

  it('D-18: un usuario sin membresia en la barberia recibe NO_ENCONTRADO', async () => {
    await control();

    esperarNoEncontrado(await registrar(cuerpo(), CLIENTE));
    expect(await baseDatos.cita.count()).toBe(1);
  });

  it('aislamiento: la propietaria de Norte no registra en Centro → NO_ENCONTRADO', async () => {
    await control();

    esperarNoEncontrado(await registrar(cuerpo(), PROPIETARIA_NORTE, CENTRO));
    expect(await baseDatos.cita.count()).toBe(1);
  });

  it('aislamiento: el propietario de Centro no registra en Norte → NO_ENCONTRADO', async () => {
    await control();

    esperarNoEncontrado(
      await registrar(cuerpo({ servicioId: CORTE_NORTE, barberoId: ANDRES }), PROPIETARIO, NORTE),
    );
    expect(await baseDatos.cita.count()).toBe(1);
  });

  it('aislamiento: el barbero o el servicio de otra barberia dentro de Centro → NO_ENCONTRADO', async () => {
    await control();

    esperarNoEncontrado(await registrar(cuerpo({ barberoId: ANDRES })));
    esperarNoEncontrado(await registrar(cuerpo({ servicioId: CORTE_NORTE })));
    expect(await baseDatos.cita.count()).toBe(1);
  });

  it('aislamiento: un clienteId ajeno a Centro (cita solo en Norte) → NO_ENCONTRADO', async () => {
    await citaPrevia(ANA, NORTE);
    await control();

    esperarNoEncontrado(await registrar(cuerpoConCuenta({ clienteId: ANA })));
  });
});

describe('RES-16, D2: idempotencia de POST /barberias/:id/citas', () => {
  it('D2: un reintento con la misma clave responde 200 con la misma cita y no crea otra', async () => {
    const clave = nuevaClave();
    const primera = await crear(cuerpo({ claveIdempotencia: clave }));

    const segunda = await registrar(cuerpo({ claveIdempotencia: clave }));

    expect(segunda.status, JSON.stringify(segunda.body)).toBe(200);
    expect(segunda.body.datos.id).toBe(primera.id);
    expect(await baseDatos.cita.count()).toBe(1);
  });

  it('D2: el reintento responde 200 con la misma cita aunque el cuerpo cambie, sin revalidar', async () => {
    const clave = nuevaClave();
    const primera = await crear(cuerpo({ claveIdempotencia: clave }));

    const segunda = await registrar(
      cuerpo({
        claveIdempotencia: clave,
        iniciaEn: iso(HOY, '09:00'), // pasado: una cita nueva daria HORARIO_PASADO
        barberoId: CARLOS,
        nombreCliente: 'Otra Persona',
      }),
    );

    expect(segunda.status, JSON.stringify(segunda.body)).toBe(200);
    expect(segunda.body.datos.id).toBe(primera.id);
    expect(segunda.body.datos.iniciaEn).toBe(iso(MARTES, '10:00'));
    expect(await baseDatos.cita.count()).toBe(1);
    expect(await auditoriasPersonal()).toHaveLength(1);
  });

  it('D2: el reintento con clienteId tambien responde 200 con la misma cita', async () => {
    await citaPrevia(CLIENTE);
    const clave = nuevaClave();
    const primera = await crear(cuerpoConCuenta({ claveIdempotencia: clave }));

    const segunda = await registrar(cuerpoConCuenta({ claveIdempotencia: clave }));

    expect(segunda.status, JSON.stringify(segunda.body)).toBe(200);
    expect(segunda.body.datos.id).toBe(primera.id);
    expect(await baseDatos.cita.count({ where: { clienteId: CLIENTE } })).toBe(2);
  });

  it('D-41, D2: B reusa la clave de una cita que P registro para otro barbero: no la recibe (NO_ENCONTRADO) y la cita queda intacta', async () => {
    const clave = nuevaClave();
    const deCarlos = await crear(cuerpo({ claveIdempotencia: clave, barberoId: CARLOS }));
    const antes = await baseDatos.cita.findUniqueOrThrow({ where: { id: deCarlos.id } });

    const respuesta = await registrar(
      cuerpo({ claveIdempotencia: clave, barberoId: LUIS, iniciaEn: iso(MARTES, '11:00') }),
      USUARIO_LUIS,
    );

    esperarNoEncontrado(respuesta);
    expect(JSON.stringify(respuesta.body)).not.toContain(deCarlos.id);
    expect(await baseDatos.cita.findUniqueOrThrow({ where: { id: deCarlos.id } })).toEqual(antes);
    expect(await baseDatos.cita.count()).toBe(1);
  });

  it('D2: el reintento no vuelve a avisar', async () => {
    const clave = nuevaClave();
    await crear(cuerpo({ claveIdempotencia: clave }));
    await envio.esperar(() => avisosA(T_LUIS).length > 0, 'CITA_CREADA para Luis');

    await registrar(cuerpo({ claveIdempotencia: clave }));
    await envio.esperarSilencio();

    expect(avisosA(T_LUIS)).toHaveLength(1);
  });

  it('D2: la misma clave en otra barberia no es la misma cita (la clave es por barberia)', async () => {
    const clave = nuevaClave();
    const primera = await crear(cuerpo({ claveIdempotencia: clave }));

    const enNorte = await registrar(
      cuerpo({ claveIdempotencia: clave, servicioId: CORTE_NORTE, barberoId: ANDRES }),
      PROPIETARIA_NORTE,
      NORTE,
    );

    expect(enNorte.status, JSON.stringify(enNorte.body)).toBe(201);
    expect(enNorte.body.datos.id).not.toBe(primera.id);
    expect(await baseDatos.cita.count()).toBe(2);
  });

  it('D2: doble envio en paralelo con la misma clave y sin clienteId: una cita, un 201 y un 200', async () => {
    const datos = cuerpo({ claveIdempotencia: nuevaClave() });

    const respuestas = await Promise.all([registrar(datos), registrar(datos)]);

    expect(respuestas.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(respuestas[0]?.body.datos.id).toBe(respuestas[1]?.body.datos.id);
    expect(await citasEnBase()).toHaveLength(1);
    expect(await auditoriasPersonal()).toHaveLength(1);
  });

  it('D2: doble envio en paralelo con la misma clave y con clienteId: una cita, un 201 y un 200', async () => {
    await citaPrevia(CLIENTE);
    const datos = cuerpoConCuenta({ claveIdempotencia: nuevaClave() });

    const respuestas = await Promise.all([registrar(datos), registrar(datos)]);

    expect(respuestas.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(respuestas[0]?.body.datos.id).toBe(respuestas[1]?.body.datos.id);
    expect(await baseDatos.cita.count({ where: { perfilBarberoId: LUIS } })).toBe(1);
    expect(await auditoriasPersonal()).toHaveLength(1);
  });
});

describe('PO-05, RES-16: concurrencia de POST /barberias/:id/citas', () => {
  const OPCIONES_LENTAS = 60_000;

  it(
    'PO-05: dos POST en paralelo con claves distintas al mismo horario y barbero: un 201 y un HORARIO_OCUPADO',
    async () => {
      const respuestas = await Promise.all([registrar(cuerpo()), registrar(cuerpo())]);

      expect(respuestas.filter((r) => r.status === 201)).toHaveLength(1);
      const ocupadas = respuestas.filter((r) => r.body.error?.codigo === 'HORARIO_OCUPADO');
      expect(ocupadas).toHaveLength(1);
      expect(ocupadas[0]?.status).toBe(409);
      expect(await baseDatos.cita.count({ where: { perfilBarberoId: LUIS } })).toBe(1);
    },
    OPCIONES_LENTAS,
  );

  it(
    'PO-05: 10 POST en paralelo con claves distintas, que se solapan en parte (10:00 y 10:15): un 201 y 9 HORARIO_OCUPADO',
    async () => {
      const respuestas = await Promise.all(
        Array.from({ length: 10 }, (_, n) =>
          registrar(cuerpo({ iniciaEn: iso(MARTES, n % 2 === 0 ? '10:00' : '10:15') })),
        ),
      );

      expect(respuestas.filter((r) => r.status === 201)).toHaveLength(1);
      expect(respuestas.filter((r) => r.body.error?.codigo === 'HORARIO_OCUPADO')).toHaveLength(9);
      expect(await baseDatos.cita.count({ where: { perfilBarberoId: LUIS } })).toBe(1);
    },
    OPCIONES_LENTAS,
  );
});

describe('NOT-02, RN-NOT-A, RN-NOT-B: avisos de Registrar cita', () => {
  it('D-67: P registra para una persona sin cuenta: Luis recibe CITA_CREADA con { tipo, citaId } y nadie mas', async () => {
    const cita = await crear();

    await envio.esperar(() => avisosA(T_LUIS).length > 0, 'CITA_CREADA para Luis');
    expect(avisosA(T_LUIS)).toEqual([
      {
        titulo: expect.any(String),
        cuerpo: expect.any(String),
        datos: { tipo: 'CITA_CREADA', citaId: cita.id },
      },
    ]);
    expect(avisosA(T_LUIS)[0]?.titulo.trim()).not.toBe('');
    // Ni el propietario (quien actua), ni Carlos, ni el cliente, ni Norte.
    expect(destinos()).toEqual([T_LUIS]);
  });

  it('D-66: con clienteId, el cliente vinculado recibe CITA_CREADA ademas de Luis; el propietario no', async () => {
    await citaPrevia(CLIENTE);
    envio.reiniciar();

    const cita = await crear(cuerpoConCuenta());

    await envio.esperar(
      () => avisosA(T_LUIS).length > 0 && avisosA(T_CLIENTE).length > 0,
      'CITA_CREADA para Luis y el cliente',
    );
    expect(avisosA(T_LUIS)).toEqual([
      expect.objectContaining({
        titulo: 'Nueva cita',
        datos: { tipo: 'CITA_CREADA', citaId: cita.id },
      }),
    ]);
    // D-126: el cliente recibe «Cita confirmada» y el aviso nombra la barberia.
    expect(avisosA(T_CLIENTE)).toEqual([
      expect.objectContaining({
        titulo: 'Cita confirmada',
        cuerpo: expect.stringContaining('en Barberia Centro · '),
        datos: { tipo: 'CITA_CREADA', citaId: cita.id },
      }),
    ]);
    expect(destinos()).toEqual([T_LUIS, T_CLIENTE].sort());
  });

  it('RN-NOT-B: cuando B registra en su propia agenda sin clienteId no se avisa a nadie', async () => {
    await crear(cuerpo({ barberoId: CARLOS }), USUARIO_CARLOS);

    await envio.esperarSilencio();

    expect(envio.enviados).toEqual([]);
  });

  it('RN-NOT-B: cuando B registra en su propia agenda con clienteId solo avisa al cliente, no al propio B', async () => {
    await citaPrevia(CLIENTE);
    envio.reiniciar();

    const cita = await crear(cuerpoConCuenta({ barberoId: CARLOS }), USUARIO_CARLOS);

    await envio.esperar(() => avisosA(T_CLIENTE).length > 0, 'CITA_CREADA para el cliente');
    expect(avisosA(T_CLIENTE)).toEqual([
      expect.objectContaining({ datos: { tipo: 'CITA_CREADA', citaId: cita.id } }),
    ]);
    expect(destinos()).toEqual([T_CLIENTE]);
  });

  it('RN-NOT-A: el aviso sale despues del commit: al enviar, la cita ya se lee en la base', async () => {
    envio.alEnviar(({ aviso }) =>
      'citaId' in aviso.datos
        ? baseDatos.cita.findUnique({ where: { id: aviso.datos.citaId } })
        : Promise.resolve(null),
    );

    const cita = await crear();

    await envio.esperar(() => envio.observaciones.length > 0, 'CITA_CREADA para Luis');
    for (const vista of await Promise.all(envio.observaciones)) {
      expect(vista).toMatchObject({ id: cita.id, estado: 'CONFIRMADA' });
    }
  });

  it.each(['excepcion', 'rechazo'] as const)(
    'RN-NOT-A: con EnvioNotificaciones fallando (%s) responde 201 y la cita queda guardada',
    async (fallo) => {
      envio.fallar(fallo);

      const respuesta = await registrar();

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
      await envio.esperar(() => envio.enviados.length > 0, 'el intento de envio');
      expect(
        await baseDatos.cita.findUnique({ where: { id: respuesta.body.datos.id } }),
      ).toMatchObject({ estado: 'CONFIRMADA' });
    },
  );

  it('una solicitud rechazada (HORARIO_OCUPADO, HORARIO_PASADO, 404) no avisa a nadie', async () => {
    await crearCitaDePrueba({
      barberiaId: CENTRO,
      perfilBarberoId: LUIS,
      servicioId: CORTE,
      clienteId: null,
      nombreCliente: 'Otro',
      telefonoCliente: '+593911111111',
      iniciaEn: local(MARTES, '10:00'),
    });

    esperarError(await registrar(cuerpo()), 409, 'HORARIO_OCUPADO');
    esperarError(await registrar(cuerpo({ iniciaEn: iso(HOY, '09:00') })), 422, 'HORARIO_PASADO');
    esperarNoEncontrado(await registrar(cuerpo(), PROPIETARIA_NORTE));
    await envio.esperarSilencio();
    expect(envio.enviados).toEqual([]);
    // Control: la ruta responde 201 con otro horario.
    await crear(cuerpo({ iniciaEn: iso(MARTES, '16:00') }));
    await envio.esperar(() => avisosA(T_LUIS).length > 0, 'CITA_CREADA para Luis');
  });

  it('aislamiento: registrar en Norte avisa solo a Andres; nada a Centro', async () => {
    const cita = await crear(
      cuerpo({ servicioId: CORTE_NORTE, barberoId: ANDRES }),
      PROPIETARIA_NORTE,
      NORTE,
    );

    await envio.esperar(() => avisosA(T_ANDRES).length > 0, 'CITA_CREADA para Andres');
    expect(avisosA(T_ANDRES)).toEqual([
      expect.objectContaining({ datos: { tipo: 'CITA_CREADA', citaId: cita.id } }),
    ]);
    expect(destinos()).toEqual([T_ANDRES]);
  });
});

describe('SEG-04, RES-16: auditoria y privacidad de POST /barberias/:id/citas', () => {
  it('RES-16: audita CITA_REGISTRADA_POR_PERSONAL con actor, barberia y la cita, sin nombre ni telefono', async () => {
    const cita = await crear();

    const registros = await auditoriasPersonal();
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      accion: 'CITA_REGISTRADA_POR_PERSONAL',
      actorId: PROPIETARIO,
      barberiaId: CENTRO,
      entidadId: cita.id,
    });
    const texto = JSON.stringify(registros[0]);
    expect(texto).not.toContain('991234567');
    expect(texto).not.toContain('Ana');
    expect(texto).not.toContain('Pérez');
    expect(texto).not.toContain('telefonoCliente');
    expect(texto).not.toContain('nombreCliente');
  });

  it('SEG-04: con clienteId la auditoria guarda solo ids y tampoco lleva telefono ni nombre', async () => {
    await citaPrevia(CLIENTE);

    const cita = await crear(cuerpoConCuenta());

    const [registro] = await auditoriasPersonal();
    expect(registro).toMatchObject({ actorId: PROPIETARIO, entidadId: cita.id });
    const texto = JSON.stringify(registro);
    expect(texto).not.toContain('991234567');
    expect(texto).not.toContain('Cliente');
    expect(texto).not.toContain('telefonoCliente');
    expect(texto).not.toContain('nombreCliente');
  });

  it('RES-16: una solicitud rechazada no deja registro de auditoria', async () => {
    await control();

    esperarError(await registrar(cuerpo({ iniciaEn: iso(HOY, '09:00') })), 422, 'HORARIO_PASADO');

    expect(await auditoriasPersonal()).toHaveLength(1);
  });

  it('SEG-04: ni el nombre ni el telefono aparecen en lo que registra el logger (201, error y reintento)', async () => {
    const captura = capturarRegistro();
    try {
      const clave = nuevaClave();
      const primera = await registrar(cuerpo({ claveIdempotencia: clave }));
      expect(primera.status, JSON.stringify(primera.body)).toBe(201);
      await registrar(cuerpo({ claveIdempotencia: clave })); // reintento
      await registrar(cuerpo({ iniciaEn: iso(HOY, '09:00') })); // error de negocio
      await registrar(cuerpo({ nombreCliente: 'A' })); // validacion
      await envio.esperarSilencio();
    } finally {
      captura.restaurar();
    }

    const texto = captura.lineas.join('\n');
    expect(texto).not.toContain('991234567');
    expect(texto).not.toContain('Pérez');
    expect(texto).not.toContain(NOMBRE_MANUAL);
  });
});

describe('D-116: el personal registra citas aunque el cliente no tenga teléfono', () => {
  it('P registra una cita de un cliente con cuenta y sin teléfono: 201, sin TELEFONO_REQUERIDO', async () => {
    await citaPrevia(CLIENTE);
    await baseDatos.usuario.update({ where: { id: CLIENTE }, data: { telefono: null } });

    const respuesta = await registrar(cuerpoConCuenta());

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
    expect(await baseDatos.cita.count({ where: { clienteId: CLIENTE } })).toBe(2);
  });
});
