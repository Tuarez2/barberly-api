// E4D.BR «Dueño que también corta» (D-150, T10.336, T10.337):
// - POST /barberias con tambienAtiende (true/false/omitido) y rechazo en PATCH /barberias/:id.
// - PATCH /barberias/:id/personal/:membresiaId con atiende: activar, repetir (idempotente), dos
//   activaciones simultaneas, quitar (conserva perfil, rol y estado), reactivar (puedeEditarHorario=true),
//   cupo lleno / suspendida (LIMITE_BARBEROS), citas futuras (BARBERO_CON_CITAS), otro propietario (403),
//   propietario sin perfil intacto.
// - Ajuste 3: propietario inactivo sin perfil reinvitado que acepta no queda como barbero; propietario
//   que dejo de atender y es reactivado sigue sin atender.
// - Publicar barberia solo con el dueno, reservar con el, portafolio propio (sin editar ajenos),
//   redes separadas (?perfil=barbero vs propietario), > 50 bloqueos ajenos, bloqueos sin aviso ni
//   aprobacion, un solo push por cita y ocupacion (actividad-barberos) con altas y pausas.
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  type AlmacenArchivosDePrueba,
  desinstalarAlmacenDePrueba,
  instalarAlmacenDePrueba,
} from '../../pruebas/almacen-archivos';
import {
  desinstalarEnvioNotificacionesDePrueba,
  envioNotificacionesDePrueba,
  instalarEnvioNotificacionesDePrueba,
} from '../../pruebas/envio-notificaciones';
import {
  crearBarberoDePrueba,
  crearCitaDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../../pruebas/fabricas';
import { cabeceraDePrueba, tokenDePrueba } from '../../pruebas/sesiones';
import { esperarAvisosBloqueoEnCurso } from '../notificaciones/servicio';

const RUTA = '/api/v1/barberias';
const CENTRO = IDS_PRUEBA.barberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const CORTE = IDS_PRUEBA.servicioCorte;
const PROPIETARIO = IDS_PRUEBA.propietario;
const USUARIO_CARLOS = IDS_PRUEBA.barbero;
const CLIENTE = IDS_PRUEBA.cliente;

const OTRO_PROPIETARIO = idPrueba(191);
const MEMBRESIA_OTRO_PROPIETARIO = idPrueba(691);

const HOY = '2026-12-01'; // martes
const MANANA = '2026-12-02'; // miercoles

function local(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00-05:00`);
}

async function ponerPlanBasico(barberiaId: string): Promise<void> {
  await baseDatos.suscripcion.update({
    where: { barberiaId },
    data: {
      plan: 'BASICO',
      estado: 'ACTIVA',
      periodoInicioEn: local(HOY, '00:00'),
      periodoVenceEn: local('2027-01-01', '00:00'),
      graciaVenceEn: local('2027-01-08', '00:00'),
    },
  });
}

function sesion(usuarioId: string) {
  return cabeceraDePrueba(tokenDePrueba(usuarioId));
}

async function pngDePrueba(): Promise<Buffer> {
  return sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: 30, g: 30, b: 30 } },
  })
    .png()
    .toBuffer();
}

let almacen: AlmacenArchivosDePrueba;
let membresiaPropietarioId: string;

beforeEach(async () => {
  await limpiarBase();
  fijarAhora(local(HOY, '09:00'));
  almacen = instalarAlmacenDePrueba();
  instalarEnvioNotificacionesDePrueba();
  await escenarioBase();
  const membresia = await baseDatos.membresia.findFirstOrThrow({
    where: { barberiaId: CENTRO, usuarioId: PROPIETARIO, rol: 'PROPIETARIO' },
    select: { id: true },
  });
  membresiaPropietarioId = membresia.id;
});

afterEach(async () => {
  await esperarAvisosBloqueoEnCurso();
  desinstalarAlmacenDePrueba();
  desinstalarEnvioNotificacionesDePrueba();
  restaurarAhora();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('D-150 (T10.336) · POST /barberias con tambienAtiende', () => {
  it('con tambienAtiende: true crea PerfilBarbero en la misma transaccion y aparece en GET /usuarios/yo', async () => {
    const res = await request(app)
      .post(RUTA)
      .set(sesion(CLIENTE))
      .send({
        nombre: 'Barbería Sola',
        direccion: 'Av. Central 100',
        telefono: '0991234567',
        tambienAtiende: true,
      })
      .expect(201);

    const barberiaId = res.body.datos.id as string;
    expect(res.body.datos.publicada).toBe(false);
    expect(res.body.datos.membresia.rol).toBe('PROPIETARIO');

    const perfil = await baseDatos.perfilBarbero.findFirst({
      where: { barberiaId, membresiaId: res.body.datos.membresia.id },
    });
    expect(perfil).not.toBeNull();
    expect(perfil?.nombreVisible).toBe('Cliente');
    expect(perfil?.puedeEditarHorario).toBe(true);
    expect(perfil?.atiende).toBe(true);

    const yo = await request(app).get('/api/v1/usuarios/yo').set(sesion(CLIENTE)).expect(200);
    const membresia = yo.body.datos.membresias.find(
      (m: { barberia: { id: string } }) => m.barberia.id === barberiaId,
    );
    expect(membresia.rol).toBe('PROPIETARIO');
    expect(membresia.barberoId).toBe(perfil?.id);
    expect(membresia.puedeEditarHorario).toBe(true);

    // PATCH /barberias/:id no acepta tambienAtiende (incluso acompañado de otro campo válido).
    await request(app)
      .patch(`${RUTA}/${barberiaId}`)
      .set(sesion(CLIENTE))
      .send({ nombre: 'Otro nombre', tambienAtiende: false })
      .expect(422);
  });

  it('con tambienAtiende: false u omitido no crea perfil y GET /usuarios/yo devuelve barberoId null', async () => {
    const res = await request(app)
      .post(RUTA)
      .set(sesion(CLIENTE))
      .send({
        nombre: 'Solo Admin',
        direccion: 'Calle Norte 200',
        telefono: '0991234568',
        tambienAtiende: false,
      })
      .expect(201);

    const perfiles = await baseDatos.perfilBarbero.count({
      where: { barberiaId: res.body.datos.id },
    });
    expect(perfiles).toBe(0);

    const yo = await request(app).get('/api/v1/usuarios/yo').set(sesion(CLIENTE)).expect(200);
    const membresia = yo.body.datos.membresias.find(
      (m: { barberia: { id: string } }) => m.barberia.id === res.body.datos.id,
    );
    expect(membresia.rol).toBe('PROPIETARIO');
    expect(membresia.barberoId).toBeNull();
    expect(membresia.puedeEditarHorario).toBeNull();
  });
});

describe('D-150 (T10.336) · PATCH personal con atiende', () => {
  it('activar, repetir idempotente, editar servicios/nombreVisible, quitar sin borrar perfil y reactivar conservando datos', async () => {
    // Propietario sin perfil sigue igual que hoy: serviciosIds y nombreVisible dan 422.
    await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ serviciosIds: [CORTE] })
      .expect(422);

    // Activar por primera vez.
    const activado = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: true, serviciosIds: [CORTE], nombreVisible: 'Propietario Corta' })
      .expect(200);

    const perfilId = activado.body.datos.barbero.id as string;
    expect(activado.body.datos.rol).toBe('PROPIETARIO');
    expect(activado.body.datos.estado).toBe('ACTIVO');
    expect(activado.body.datos.barbero).toMatchObject({
      nombreVisible: 'Propietario Corta',
      puedeEditarHorario: true,
      servicios: [CORTE],
    });

    // Repetir atiende: true es idempotente y no vuelve a exigir cupo aunque el plan este lleno.
    await ponerPlanBasico(CENTRO);
    const uExtra = await crearUsuarioDePrueba({
      id: idPrueba(192),
      nombre: 'Extra',
      correo: 'extra-cupo@barberly.test',
    });
    await crearBarberoDePrueba({
      barberiaId: CENTRO,
      usuarioId: uExtra.id,
      perfilId: idPrueba(392),
      nombreVisible: 'Extra',
      servicioIds: [],
    });
    // Ya hay 3 perfiles activos (Carlos, Extra, Propietario) en plan BASICO (limite 3).
    const repetido = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: true })
      .expect(200);
    expect(repetido.body.datos.barbero.id).toBe(perfilId);

    // puedeEditarHorario sigue sin aplicar a propietarios.
    await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ puedeEditarHorario: false })
      .expect(422);

    // Quitar apaga atiende sin borrar el perfil ni cambiar rol/estado.
    const quitado = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: false })
      .expect(200);
    expect(quitado.body.datos.rol).toBe('PROPIETARIO');
    expect(quitado.body.datos.estado).toBe('ACTIVO');
    expect(quitado.body.datos.barbero).toBeNull();

    // Repetir atiende: false es idempotente.
    await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: false })
      .expect(200);

    // GET /usuarios/yo devuelve barberoId null al dejar de atender.
    const yoSin = await request(app)
      .get('/api/v1/usuarios/yo')
      .set(sesion(PROPIETARIO))
      .expect(200);
    const mSin = yoSin.body.datos.membresias.find(
      (m: { barberia: { id: string } }) => m.barberia.id === CENTRO,
    );
    expect(mSin.barberoId).toBeNull();
    expect(mSin.puedeEditarHorario).toBeNull();

    // Fuerza puedeEditarHorario=false en BD para comprobar que reactivar con atiende:true lo restaura.
    await baseDatos.perfilBarbero.update({
      where: { id: perfilId },
      data: { puedeEditarHorario: false },
    });
    const reactivado = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: true })
      .expect(200);
    expect(reactivado.body.datos.barbero.id).toBe(perfilId);
    expect(reactivado.body.datos.barbero.puedeEditarHorario).toBe(true);
    expect(reactivado.body.datos.barbero.servicios).toEqual([CORTE]);

    // Auditoria registro los cambios de atiende.
    const auditorias = await baseDatos.registroAuditoria.findMany({
      where: { barberiaId: CENTRO, entidadId: membresiaPropietarioId, accion: 'PERSONAL_EDITADO' },
    });
    expect(auditorias.length).toBeGreaterThanOrEqual(3);
  });

  it('dos activaciones simultaneas son seguras y crean un solo PerfilBarbero', async () => {
    const [r1, r2] = await Promise.all([
      request(app)
        .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
        .set(sesion(PROPIETARIO))
        .send({ atiende: true }),
      request(app)
        .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
        .set(sesion(PROPIETARIO))
        .send({ atiende: true }),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r1.body.datos.barbero.id).toBe(r2.body.datos.barbero.id);
    const total = await baseDatos.perfilBarbero.count({
      where: { membresiaId: membresiaPropietarioId },
    });
    expect(total).toBe(1);
  });

  it('cupo lleno y suscripcion suspendida responden 409 LIMITE_BARBEROS', async () => {
    await ponerPlanBasico(CENTRO);
    for (const [idx, correo] of [
      [193, 'b2@barberly.test'],
      [194, 'b3@barberly.test'],
    ] as const) {
      const u = await crearUsuarioDePrueba({ id: idPrueba(idx), nombre: `B${idx}`, correo });
      await crearBarberoDePrueba({
        barberiaId: CENTRO,
        usuarioId: u.id,
        perfilId: idPrueba(idx + 200),
        nombreVisible: `B${idx}`,
        servicioIds: [],
      });
    }
    // 3 activos en BASICO: el cuarto falla con LIMITE_BARBEROS.
    const lleno = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: true })
      .expect(409);
    expect(lleno.body.error.codigo).toBe('LIMITE_BARBEROS');

    // Con suscripcion SUSPENDIDA (incluso en plan PRO con cupo), tambien responde LIMITE_BARBEROS.
    await baseDatos.suscripcion.update({
      where: { barberiaId: CENTRO },
      data: {
        plan: 'PRO',
        estado: 'SUSPENDIDA',
        suspendidaEn: local(HOY, '00:00'),
        retenerHastaEn: local('2027-03-01', '00:00'),
      },
    });
    const suspendida = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: true })
      .expect(409);
    expect(suspendida.body.error.codigo).toBe('LIMITE_BARBEROS');
  });

  it('citas futuras impiden atiende: false con 409 BARBERO_CON_CITAS', async () => {
    const activado = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: true, serviciosIds: [CORTE] })
      .expect(200);
    const perfilId = activado.body.datos.barbero.id as string;

    await crearCitaDePrueba({
      barberiaId: CENTRO,
      clienteId: CLIENTE,
      perfilBarberoId: perfilId,
      servicioId: CORTE,
      iniciaEn: local(MANANA, '10:00'),
      estado: 'CONFIRMADA',
    });

    const res = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: false })
      .expect(409);
    expect(res.body.error.codigo).toBe('BARBERO_CON_CITAS');
    expect(res.body.error.detalles).toHaveLength(1);
  });

  it('otro propietario no puede activar ni desactivar atiende en la membresia ajena (403)', async () => {
    await crearUsuarioDePrueba({
      id: OTRO_PROPIETARIO,
      nombre: 'Segundo Dueño',
      correo: 'segundo-dueno@barberly.test',
    });
    await baseDatos.membresia.create({
      data: {
        id: MEMBRESIA_OTRO_PROPIETARIO,
        usuarioId: OTRO_PROPIETARIO,
        barberiaId: CENTRO,
        rol: 'PROPIETARIO',
        estado: 'ACTIVO',
      },
    });

    const res = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(OTRO_PROPIETARIO))
      .send({ atiende: true })
      .expect(403);
    expect(res.body.error.codigo).toBe('ACCESO_DENEGADO');

    // En un barbero comun, atiende da 422.
    const membresiaCarlos = await baseDatos.membresia.findFirstOrThrow({
      where: { barberiaId: CENTRO, usuarioId: USUARIO_CARLOS },
      select: { id: true },
    });
    await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaCarlos.id}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: false })
      .expect(422);
  });

  it('ajuste 3: propietario inactivo sin perfil reinvitado que acepta no queda como barbero ni pide cupo', async () => {
    await ponerPlanBasico(CENTRO);
    for (const [idx, correo] of [
      [195, 'cupo2@barberly.test'],
      [196, 'cupo3@barberly.test'],
    ] as const) {
      const u = await crearUsuarioDePrueba({ id: idPrueba(idx), nombre: `C${idx}`, correo });
      await crearBarberoDePrueba({
        barberiaId: CENTRO,
        usuarioId: u.id,
        perfilId: idPrueba(idx + 200),
        nombreVisible: `C${idx}`,
        servicioIds: [],
      });
    }
    // Segundo propietario INACTIVO sin perfil, reinvitado por el propietario activo.
    await crearUsuarioDePrueba({
      id: OTRO_PROPIETARIO,
      nombre: 'Ex Dueño',
      correo: 'ex-dueno@barberly.test',
    });
    await baseDatos.membresia.create({
      data: {
        id: MEMBRESIA_OTRO_PROPIETARIO,
        usuarioId: OTRO_PROPIETARIO,
        barberiaId: CENTRO,
        rol: 'PROPIETARIO',
        estado: 'INACTIVO',
      },
    });
    await request(app)
      .post(`${RUTA}/${CENTRO}/personal/invitaciones`)
      .set(sesion(PROPIETARIO))
      .send({ correo: 'ex-dueno@barberly.test' })
      .expect(201);

    // Con cupo lleno (3/3), acepta su invitacion: queda PROPIETARIO ACTIVO sin perfil ni barberoId.
    const aceptada = await request(app)
      .patch(`/api/v1/invitaciones/${MEMBRESIA_OTRO_PROPIETARIO}`)
      .set(sesion(OTRO_PROPIETARIO))
      .send({ respuesta: 'ACEPTAR' })
      .expect(200);
    expect(aceptada.body.datos.rol).toBe('PROPIETARIO');
    expect(aceptada.body.datos.estado).toBe('ACTIVO');
    expect(aceptada.body.datos.barberoId).toBeNull();
    const perfiles = await baseDatos.perfilBarbero.count({
      where: { membresiaId: MEMBRESIA_OTRO_PROPIETARIO },
    });
    expect(perfiles).toBe(0);
  });

  it('ajuste 3: propietario que dejo de atender y es reactivado con estado ACTIVO sigue sin atender', async () => {
    await crearUsuarioDePrueba({
      id: OTRO_PROPIETARIO,
      nombre: 'Socia',
      correo: 'socia@barberly.test',
    });
    await baseDatos.membresia.create({
      data: {
        id: MEMBRESIA_OTRO_PROPIETARIO,
        usuarioId: OTRO_PROPIETARIO,
        barberiaId: CENTRO,
        rol: 'PROPIETARIO',
        estado: 'ACTIVO',
      },
    });
    // Socia activa perfil y luego deja de atender (atiende=false).
    await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${MEMBRESIA_OTRO_PROPIETARIO}`)
      .set(sesion(OTRO_PROPIETARIO))
      .send({ atiende: true })
      .expect(200);
    await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${MEMBRESIA_OTRO_PROPIETARIO}`)
      .set(sesion(OTRO_PROPIETARIO))
      .send({ atiende: false })
      .expect(200);
    // Propietario principal la desactiva y luego la reactiva con estado ACTIVO.
    await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${MEMBRESIA_OTRO_PROPIETARIO}`)
      .set(sesion(PROPIETARIO))
      .send({ estado: 'INACTIVO' })
      .expect(200);
    const reactivada = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${MEMBRESIA_OTRO_PROPIETARIO}`)
      .set(sesion(PROPIETARIO))
      .send({ estado: 'ACTIVO' })
      .expect(200);
    expect(reactivada.body.datos.estado).toBe('ACTIVO');
    expect(reactivada.body.datos.barbero).toBeNull();

    const yo = await request(app)
      .get('/api/v1/usuarios/yo')
      .set(sesion(OTRO_PROPIETARIO))
      .expect(200);
    const m = yo.body.datos.membresias.find(
      (item: { barberia: { id: string } }) => item.barberia.id === CENTRO,
    );
    expect(m.barberoId).toBeNull();
  });
});

describe('D-150 (T10.337) · Publicacion, reserva, portafolio, redes, bloqueos, avisos y ocupacion', () => {
  it('publica una barberia con solo el dueno atendiendo y permite reservar con el', async () => {
    const creada = await request(app)
      .post(RUTA)
      .set(sesion(CLIENTE))
      .send({
        nombre: 'Barbería Unipersonal',
        direccion: 'Av. Principal 50',
        telefono: '0991112233',
        latitud: -2.18,
        longitud: -79.89,
        tambienAtiende: true,
      })
      .expect(201);
    const barberiaId = creada.body.datos.id as string;
    const membresiaId = creada.body.datos.membresia.id as string;
    const yo = await request(app).get('/api/v1/usuarios/yo').set(sesion(CLIENTE)).expect(200);
    const duenoBarberoId = yo.body.datos.membresias.find(
      (m: { barberia: { id: string } }) => m.barberia.id === barberiaId,
    ).barberoId as string;

    const servicio = await request(app)
      .post(`${RUTA}/${barberiaId}/servicios`)
      .set(sesion(CLIENTE))
      .send({ nombre: 'Corte', precio: '10.00', duracionMinutos: 30 })
      .expect(201);
    const servicioId = servicio.body.datos.id as string;

    await request(app)
      .put(`${RUTA}/${barberiaId}/horarios`)
      .set(sesion(CLIENTE))
      .send({
        horarios: [{ diaSemana: 3, horaApertura: '09:00', horaCierre: '18:00' }],
      })
      .expect(200);
    await request(app)
      .put(`${RUTA}/${barberiaId}/horarios`)
      .set(sesion(CLIENTE))
      .send({
        barberoId: duenoBarberoId,
        horarios: [{ diaSemana: 3, horaApertura: '09:00', horaCierre: '18:00' }],
      })
      .expect(200);

    // Asignar el servicio al dueno dispara publicacion (D-07).
    await request(app)
      .patch(`${RUTA}/${barberiaId}/personal/${membresiaId}`)
      .set(sesion(CLIENTE))
      .send({ serviciosIds: [servicioId] })
      .expect(200);

    const dbBarberia = await baseDatos.barberia.findUniqueOrThrow({
      where: { id: barberiaId },
      select: { publicada: true },
    });
    expect(dbBarberia.publicada).toBe(true);

    // Otro cliente reserva con el dueno.
    const otroCliente = await crearUsuarioDePrueba({
      id: idPrueba(197),
      nombre: 'Pedro',
      correo: 'pedro-reserva@barberly.test',
    });
    const reserva = await request(app)
      .post('/api/v1/citas')
      .set(sesion(otroCliente.id))
      .send({
        barberiaId,
        servicioId,
        barberoId: duenoBarberoId,
        iniciaEn: local(MANANA, '10:00').toISOString(),
        claveIdempotencia: idPrueba(991),
      })
      .expect(201);
    expect(reserva.body.datos.barbero.id).toBe(duenoBarberoId);
  });

  it('portafolio y redes propias: edita los suyos sin tocar los de propietario ni los de otros barberos', async () => {
    // Sin perfil activo, ?perfil=barbero responde 404.
    await request(app)
      .get(`${RUTA}/${CENTRO}/mis-redes?perfil=barbero`)
      .set(sesion(PROPIETARIO))
      .expect(404);
    // Barbero pidiendo ?perfil=propietario responde 403.
    await request(app)
      .get(`${RUTA}/${CENTRO}/mis-redes?perfil=propietario`)
      .set(sesion(USUARIO_CARLOS))
      .expect(403);

    const activado = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: true })
      .expect(200);
    const perfilDuenoId = activado.body.datos.barbero.id as string;

    // Redes separadas: propietario vs barbero.
    const redesPropietario = { instagram: 'https://instagram.com/dueno.negocio' };
    const redesBarbero = { instagram: 'https://instagram.com/dueno.cortes' };
    await request(app)
      .put(`${RUTA}/${CENTRO}/mis-redes`)
      .set(sesion(PROPIETARIO))
      .send({ enlaces: redesPropietario, publicar: true })
      .expect(200);
    await request(app)
      .put(`${RUTA}/${CENTRO}/mis-redes?perfil=barbero`)
      .set(sesion(PROPIETARIO))
      .send({ enlaces: redesBarbero, publicar: true })
      .expect(200);

    const leerProp = await request(app)
      .get(`${RUTA}/${CENTRO}/mis-redes`)
      .set(sesion(PROPIETARIO))
      .expect(200);
    const leerBarb = await request(app)
      .get(`${RUTA}/${CENTRO}/mis-redes?perfil=barbero`)
      .set(sesion(PROPIETARIO))
      .expect(200);
    expect(leerProp.body.datos).toEqual({ enlaces: redesPropietario, publicar: true });
    expect(leerBarb.body.datos).toEqual({ enlaces: redesBarbero, publicar: true });

    // Portafolio propio: sube, edita y elimina.
    const img = await pngDePrueba();
    const subida = await request(app)
      .post(`${RUTA}/${CENTRO}/barberos/${perfilDuenoId}/portafolio`)
      .set(sesion(PROPIETARIO))
      .field('estilo', 'fade')
      .field('consentimiento', 'true')
      .attach('imagen', img, { filename: 'corte.png', contentType: 'image/png' })
      .expect(201);
    const fotoId = subida.body.datos.id as string;

    const editada = await request(app)
      .patch(`${RUTA}/${CENTRO}/portafolio/${fotoId}`)
      .set(sesion(PROPIETARIO))
      .send({ estilo: 'taper', descripcion: 'Trabajo propio' })
      .expect(200);
    expect(editada.body.datos.estilo).toBe('taper');

    // Mientras atiende, el cliente ve su portafolio público; al dejar de atender, recibe 404.
    await request(app)
      .get(`${RUTA}/${CENTRO}/barberos/${perfilDuenoId}/portafolio`)
      .set(sesion(CLIENTE))
      .expect(200);
    await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: false })
      .expect(200);
    await request(app)
      .get(`${RUTA}/${CENTRO}/barberos/${perfilDuenoId}/portafolio`)
      .set(sesion(CLIENTE))
      .expect(404);
    // El propietario vuelve a activar para probar el resto del flujo.
    await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: true })
      .expect(200);

    // No puede subir al portafolio de Carlos (404).
    await request(app)
      .post(`${RUTA}/${CENTRO}/barberos/${CARLOS}/portafolio`)
      .set(sesion(PROPIETARIO))
      .field('estilo', 'fade')
      .field('consentimiento', 'true')
      .attach('imagen', img, { filename: 'ajeno.png', contentType: 'image/png' })
      .expect(404);

    await request(app)
      .delete(`${RUTA}/${CENTRO}/portafolio/${fotoId}`)
      .set(sesion(PROPIETARIO))
      .expect(204);
    expect(await almacen.listar('')).toHaveLength(0);
  });

  it('bloqueos: con > 50 bloqueos ajenos ve los suyos; sus bloqueos nacen APROBADO sin avisos; cita suya envia 1 solo push', async () => {
    const activado = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: true, serviciosIds: [CORTE] })
      .expect(200);
    const perfilDuenoId = activado.body.datos.barbero.id as string;

    // Horario propio del dueno y modoBloqueos APROBAR.
    await request(app)
      .put(`${RUTA}/${CENTRO}/horarios`)
      .set(sesion(PROPIETARIO))
      .send({
        barberoId: perfilDuenoId,
        horarios: [
          { diaSemana: 2, horaApertura: '09:00', horaCierre: '18:00' },
          { diaSemana: 3, horaApertura: '09:00', horaCierre: '18:00' },
        ],
      })
      .expect(200);
    await baseDatos.barberia.update({
      where: { id: CENTRO },
      data: { modoBloqueos: 'APROBAR' },
    });

    // Dispositivo push del propietario.
    await baseDatos.dispositivoPush.create({
      data: { usuarioId: PROPIETARIO, token: 'ExponentPushToken[dueno]', plataforma: 'ANDROID' },
    });

    // 55 bloqueos personales de Carlos (ajenos).
    const inicioBase = local(MANANA, '09:00').getTime();
    await baseDatos.bloqueo.createMany({
      data: Array.from({ length: 55 }, (_, i) => ({
        barberiaId: CENTRO,
        perfilBarberoId: CARLOS,
        iniciaEn: new Date(inicioBase + i * 24 * 60 * 60 * 1000),
        terminaEn: new Date(inicioBase + i * 24 * 60 * 60 * 1000 + 30 * 60 * 1000),
        motivo: `Ajeno ${i}`,
        estado: 'APROBADO',
      })),
    });

    // Bloqueo propio del dueno: nace APROBADO sin pedir aprobacion ni enviar aviso/push.
    const bloqueoPropio = await request(app)
      .post(`${RUTA}/${CENTRO}/bloqueos`)
      .set(sesion(PROPIETARIO))
      .send({
        barberoId: perfilDuenoId,
        iniciaEn: local(MANANA, '14:00').toISOString(),
        terminaEn: local(MANANA, '15:00').toISOString(),
        motivo: 'Almuerzo',
      })
      .expect(201);
    expect(bloqueoPropio.body.datos.estado).toBe('APROBADO');
    expect(bloqueoPropio.body.datos.barberoId).toBe(perfilDuenoId);
    await esperarAvisosBloqueoEnCurso();
    expect(envioNotificacionesDePrueba.enviados).toHaveLength(0);

    // Con barberoId del dueno, GET bloqueos filtra en SQL y devuelve su bloqueo pese a los 55 ajenos.
    const lista = await request(app)
      .get(`${RUTA}/${CENTRO}/bloqueos?barberoId=${perfilDuenoId}&limite=50`)
      .set(sesion(PROPIETARIO))
      .expect(200);
    expect(lista.body.datos.some((b: { id: string }) => b.id === bloqueoPropio.body.datos.id)).toBe(
      true,
    );
    expect(
      lista.body.datos.every(
        (b: { barberoId: string | null }) => b.barberoId === null || b.barberoId === perfilDuenoId,
      ),
    ).toBe(true);

    // Cita de un cliente con el dueno -> exactamente 1 push al dueno; cancelacion en < 24 h -> 1 push.
    const cita = await request(app)
      .post('/api/v1/citas')
      .set(sesion(CLIENTE))
      .send({
        barberiaId: CENTRO,
        servicioId: CORTE,
        barberoId: perfilDuenoId,
        iniciaEn: local(MANANA, '10:00').toISOString(),
        claveIdempotencia: idPrueba(992),
      })
      .expect(201);
    await esperarAvisosBloqueoEnCurso();
    const pushesCreacion = envioNotificacionesDePrueba.enviados.filter((m) =>
      m.tokens.includes('ExponentPushToken[dueno]'),
    );
    expect(pushesCreacion).toHaveLength(1);

    envioNotificacionesDePrueba.enviados.length = 0;
    await request(app)
      .patch(`/api/v1/citas/${cita.body.datos.id}/cancelar`)
      .set(sesion(CLIENTE))
      .send({ motivo: 'No puedo ir' })
      .expect(200);
    await esperarAvisosBloqueoEnCurso();
    const pushesCancelacion = envioNotificacionesDePrueba.enviados.filter((m) =>
      m.tokens.includes('ExponentPushToken[dueno]'),
    );
    expect(pushesCancelacion).toHaveLength(1);
  });

  it('ocupacion (actividad-barberos): cuenta al dueno solo desde que atiende y respeta pausas', async () => {
    // Periodo de consulta: 2026-12-01 (mar) a 2026-12-04 (vie).
    // Horario de 09:00 a 11:00 (120 min/dia) mar-vie.
    const lunes = local('2026-11-30', '08:00');
    await baseDatos.membresia.update({
      where: { id: membresiaPropietarioId },
      data: { creadoEn: lunes },
    });

    // Activa el miercoles 2026-12-02 a las 08:00.
    fijarAhora(local('2026-12-02', '08:00'));
    const activado = await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: true, serviciosIds: [CORTE] })
      .expect(200);
    const perfilDuenoId = activado.body.datos.barbero.id as string;

    // Pone 2 horas diarias mar-vie.
    await request(app)
      .put(`${RUTA}/${CENTRO}/horarios`)
      .set(sesion(PROPIETARIO))
      .send({
        barberoId: perfilDuenoId,
        horarios: [2, 3, 4, 5].map((diaSemana) => ({
          diaSemana,
          horaApertura: '09:00',
          horaCierre: '11:00',
        })),
      })
      .expect(200);

    // Pausa el jueves 2026-12-03 a las 08:00 (antes de abrir el jueves).
    fijarAhora(local('2026-12-03', '08:00'));
    await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: false })
      .expect(200);

    // Reactiva el viernes 2026-12-04 a las 08:00.
    fijarAhora(local('2026-12-04', '08:00'));
    await request(app)
      .patch(`${RUTA}/${CENTRO}/personal/${membresiaPropietarioId}`)
      .set(sesion(PROPIETARIO))
      .send({ atiende: true })
      .expect(200);

    // Ajusta las marcas de auditoria y creadoEn del perfil a los instantes simulados
    // (Prisma @default(now()) usa el reloj de PostgreSQL).
    await baseDatos.perfilBarbero.update({
      where: { id: perfilDuenoId },
      data: { creadoEn: local('2026-12-02', '08:00') },
    });
    const auditorias = await baseDatos.registroAuditoria.findMany({
      where: { barberiaId: CENTRO, entidadId: membresiaPropietarioId, accion: 'PERSONAL_EDITADO' },
      orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
    });
    const fechas = [
      local('2026-12-02', '08:00'),
      local('2026-12-03', '08:00'),
      local('2026-12-04', '08:00'),
    ];
    for (let i = 0; i < fechas.length; i += 1) {
      await baseDatos.registroAuditoria.update({
        where: { id: auditorias[i]!.id },
        data: { creadoEn: fechas[i]! },
      });
    }

    // Consulta demanda del 1 al 4 de dic: solo miercoles (120 min) y viernes (120 min) = 240 min
    // (no martes ni jueves, que darian 480 min si contara todo el periodo).
    fijarAhora(local('2026-12-05', '10:00'));
    const demanda = await request(app)
      .get(
        `${RUTA}/${CENTRO}/estadisticas/demanda?periodo=rango&desde=2026-12-01&hasta=2026-12-04&barberoId=${perfilDuenoId}`,
      )
      .set(sesion(PROPIETARIO))
      .expect(200);

    const filaDueno = demanda.body.datos.ocupacion.porBarbero.find(
      (b: { barberoId: string }) => b.barberoId === perfilDuenoId,
    );
    expect(filaDueno.minutosDisponibles).toBe(240);
  });
});
