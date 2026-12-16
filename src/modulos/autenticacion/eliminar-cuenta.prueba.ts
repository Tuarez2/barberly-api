// T8.12 (E4B.E, D-53, D-56, RNF-22, RN-CTA-B, RN-CTA-C): eliminacion y anonimizacion de cuenta,
// reautenticacion reciente, bloqueos, atomicidad, aislamiento y concurrencia con POST /citas.
import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  fijarVerificadorFirebase,
  restaurarVerificadorFirebase,
} from '../../compartido/verificador-firebase';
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
  crearCitaDePrueba,
  crearDispositivoPushDePrueba,
  crearFavoritoDePrueba,
  crearHorarioDePrueba,
  crearSesionDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  limpiarBase,
} from '../../pruebas/fabricas';
import { tokenDePrueba } from '../../pruebas/sesiones';

const AHORA = new Date('2026-12-04T15:00:00.000Z'); // vie 4 dic 10:00 Guayaquil
const AHORA_SEG = Math.floor(AHORA.getTime() / 1000);
const CITA_FUTURA = new Date('2026-12-06T15:00:00.000Z');
const CITA_PASADA = new Date('2026-12-01T15:00:00.000Z');

let almacen!: AlmacenArchivosDePrueba;

function fijarFirebase(uid: string, authTime: number | null = AHORA_SEG - 30) {
  fijarVerificadorFirebase({
    verificarIdToken: async () => ({
      uid,
      correo: `${uid}@barberly.test`,
      correoVerificado: true,
      authTime: authTime ?? undefined,
    }),
  });
}

beforeEach(async () => {
  await limpiarBase();
  fijarAhora(AHORA);
  almacen = instalarAlmacenDePrueba();
  instalarEnvioNotificacionesDePrueba();
  await escenarioBase();
  await crearHorarioDePrueba({
    barberiaId: IDS_PRUEBA.barberia,
    perfilBarberoId: IDS_PRUEBA.perfilBarbero,
  });
  await baseDatos.usuario.update({
    where: { id: IDS_PRUEBA.cliente },
    data: { firebaseUid: 'uid-cliente' },
  });
  await baseDatos.usuario.update({
    where: { id: IDS_PRUEBA.barbero },
    data: { firebaseUid: 'uid-barbero' },
  });
  await baseDatos.usuario.update({
    where: { id: IDS_PRUEBA.propietario },
    data: { firebaseUid: 'uid-propietario' },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  restaurarAhora();
  restaurarVerificadorFirebase();
  desinstalarAlmacenDePrueba();
  desinstalarEnvioNotificacionesDePrueba();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('T8.12 (D-56): validaciones, reautenticacion reciente y lista blanca de terminos', () => {
  it('rechaza confirmacion invalida (422) y token viejo, ajeno o sin auth_time (401 REAUTENTICACION_REQUERIDA)', async () => {
    const token = tokenDePrueba(IDS_PRUEBA.cliente);

    const sinConfirmacion = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${token}`)
      .send({ idToken: 'tok', confirmacion: 'eliminar' });
    expect(sinConfirmacion.status).toBe(422);

    const campoExtra = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${token}`)
      .send({ idToken: 'tok', confirmacion: 'ELIMINAR', extra: true });
    expect(campoExtra.status).toBe(422);

    // auth_time hace 5 min y 1 segundo -> REAUTENTICACION_REQUERIDA
    fijarFirebase('uid-cliente', AHORA_SEG - 301);
    const viejo = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${token}`)
      .send({ idToken: 'tok', confirmacion: 'ELIMINAR' });
    expect(viejo.status).toBe(401);
    expect(viejo.body.error.codigo).toBe('REAUTENTICACION_REQUERIDA');

    // Token de otra cuenta Firebase -> REAUTENTICACION_REQUERIDA
    fijarFirebase('uid-barbero', AHORA_SEG - 10);
    const ajeno = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${token}`)
      .send({ idToken: 'tok', confirmacion: 'ELIMINAR' });
    expect(ajeno.status).toBe(401);
    expect(ajeno.body.error.codigo).toBe('REAUTENTICACION_REQUERIDA');

    // Sin authTime -> REAUTENTICACION_REQUERIDA
    fijarFirebase('uid-cliente', null);
    const sinAuthTime = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${token}`)
      .send({ idToken: 'tok', confirmacion: 'ELIMINAR' });
    expect(sinAuthTime.status).toBe(401);
    expect(sinAuthTime.body.error.codigo).toBe('REAUTENTICACION_REQUERIDA');

    // Cuenta sigue intacta.
    const usuario = await baseDatos.usuario.findUniqueOrThrow({
      where: { id: IDS_PRUEBA.cliente },
    });
    expect(usuario.activo).toBe(true);
  });

  it('D-53: un usuario con TERMINOS_PENDIENTES puede eliminar su cuenta (lista blanca)', async () => {
    const pendiente = await crearUsuarioDePrueba({
      correo: 'pendiente@barberly.test',
      firebaseUid: 'uid-pendiente',
      versionTerminos: null,
      terminosAceptadosEn: null,
    });
    fijarFirebase('uid-pendiente', AHORA_SEG - 300); // exactamente 5 min: permitido

    const respuesta = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${tokenDePrueba(pendiente.id)}`)
      .send({ idToken: 'tok-reciente', confirmacion: 'ELIMINAR' });

    expect(respuesta.status).toBe(204);
    const fila = await baseDatos.usuario.findUniqueOrThrow({ where: { id: pendiente.id } });
    expect(fila.activo).toBe(false);
    expect(fila.firebaseUid).toBeNull();
  });
});

describe('T8.12 (RN-CTA-B): bloqueos de propietario activo y barbero con citas futuras', () => {
  it('bloquea con 409 PROPIETARIO_CON_BARBERIA_ACTIVA y permite si la barberia ya esta inactiva', async () => {
    fijarFirebase('uid-propietario');
    const token = tokenDePrueba(IDS_PRUEBA.propietario);

    const bloqueado = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${token}`)
      .send({ idToken: 'tok', confirmacion: 'ELIMINAR' });

    expect(bloqueado.status).toBe(409);
    expect(bloqueado.body.error.codigo).toBe('PROPIETARIO_CON_BARBERIA_ACTIVA');
    expect(bloqueado.body.error.detalles.barberias).toEqual([
      { id: IDS_PRUEBA.barberia, nombre: 'Barberia Centro' },
    ]);

    // Al desactivar la barberia, ya puede eliminar su cuenta.
    await baseDatos.barberia.update({
      where: { id: IDS_PRUEBA.barberia },
      data: { activo: false },
    });

    const permitido = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${token}`)
      .send({ idToken: 'tok', confirmacion: 'ELIMINAR' });
    expect(permitido.status).toBe(204);
  });

  it('bloquea con 409 CUENTA_BARBERO_CON_CITAS si tiene citas futuras activas, pero ignora pasadas y PENDIENTE vencidas', async () => {
    fijarFirebase('uid-barbero');
    const token = tokenDePrueba(IDS_PRUEBA.barbero);

    const citaFutura = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: CITA_FUTURA,
      estado: 'CONFIRMADA',
    });

    const bloqueado = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${token}`)
      .send({ idToken: 'tok', confirmacion: 'ELIMINAR' });

    expect(bloqueado.status).toBe(409);
    expect(bloqueado.body.error.codigo).toBe('CUENTA_BARBERO_CON_CITAS');
    expect(bloqueado.body.error.detalles).toEqual({ totalCitas: 1 });

    // Quitamos la futura activa y dejamos una pasada y una PENDIENTE vencida.
    await baseDatos.cita.update({ where: { id: citaFutura.id }, data: { estado: 'CANCELADA' } });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: CITA_PASADA,
      estado: 'COMPLETADA',
    });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: new Date('2026-12-07T15:00:00.000Z'),
      estado: 'PENDIENTE',
      anticipoVenceEn: new Date(AHORA.getTime() - 60_000),
    });

    const permitido = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${token}`)
      .send({ idToken: 'tok', confirmacion: 'ELIMINAR' });

    expect(permitido.status).toBe(204);
    // La barberia pierde a su unico barbero activo -> deja de estar publicada (D-07).
    const barberia = await baseDatos.barberia.findUniqueOrThrow({
      where: { id: IDS_PRUEBA.barberia },
    });
    expect(barberia.publicada).toBe(false);
  });
});

describe('T8.12 (RN-CTA-C): eliminacion completa, atomicidad y aislamiento', () => {
  it('cancela citas futuras avisando al barbero, borra auxiliares/archivos/sesiones, anonimiza, conserva historicos y no toca a otros usuarios', async () => {
    const sesionCliente = await crearSesionDePrueba({ usuarioId: IDS_PRUEBA.cliente });
    const sesionOtro = await crearSesionDePrueba({ usuarioId: IDS_PRUEBA.barbero });

    const claveFotoPerfil = `usuarios/${IDS_PRUEBA.cliente}/foto-perfil.jpg`;
    const claveFotoRef = `citas/futura/ref.jpg`;
    await almacen.sembrar(claveFotoPerfil);
    await almacen.sembrar(claveFotoRef);

    await baseDatos.usuario.update({
      where: { id: IDS_PRUEBA.cliente },
      data: { archivoFoto: claveFotoPerfil, consentimientoIaEn: AHORA },
    });

    await crearDispositivoPushDePrueba({
      usuarioId: IDS_PRUEBA.cliente,
      token: 'ExponentPushToken[cliente-del]',
    });
    await crearDispositivoPushDePrueba({
      usuarioId: IDS_PRUEBA.barbero,
      token: 'ExponentPushToken[barbero-del]',
    });

    await baseDatos.preferenciaNotificacion.createMany({
      data: [
        { usuarioId: IDS_PRUEBA.cliente, recordatorios: false },
        { usuarioId: IDS_PRUEBA.barbero, recordatorios: true },
      ],
    });
    await baseDatos.notificacion.createMany({
      data: [
        {
          usuarioId: IDS_PRUEBA.cliente,
          tipo: 'CITA_CREADA',
          titulo: 'Hola',
          cuerpo: 'Aviso cliente',
          datos: { tipo: 'CITA_CREADA', citaId: randomUUID() },
        },
        {
          usuarioId: IDS_PRUEBA.barbero,
          tipo: 'CITA_CREADA',
          titulo: 'Hola barbero',
          cuerpo: 'Aviso barbero',
          datos: { tipo: 'CITA_CREADA', citaId: randomUUID() },
        },
      ],
    });
    await baseDatos.listaEspera.create({
      data: {
        clienteId: IDS_PRUEBA.cliente,
        barberiaId: IDS_PRUEBA.barberia,
        servicioId: IDS_PRUEBA.servicioCorte,
        fecha: '2026-12-10',
      },
    });
    await baseDatos.membresia.create({
      data: {
        usuarioId: IDS_PRUEBA.cliente,
        barberiaId: IDS_PRUEBA.otraBarberia,
        rol: 'BARBERO',
        estado: 'INVITADO',
      },
    });

    const citaFutura = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: CITA_FUTURA,
      estado: 'CONFIRMADA',
      archivoFotoReferencia: claveFotoRef,
    });
    const citaPasada = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: CITA_PASADA,
      estado: 'COMPLETADA',
    });
    const pago = await baseDatos.pago.create({
      data: {
        citaId: citaPasada.id,
        barberiaId: IDS_PRUEBA.barberia,
        tipo: 'FINAL',
        metodo: 'EFECTIVO',
        monto: '8.00',
        estado: 'APROBADO',
      },
    });
    const consulta = await baseDatos.consultaEstilo.create({
      data: {
        usuarioId: IDS_PRUEBA.cliente,
        barberiaId: IDS_PRUEBA.barberia,
        rasgos: { formaRostro: 'ovalado' },
        recomendaciones: [],
      },
    });

    fijarFirebase('uid-cliente');
    const res = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${sesionCliente.tokenAcceso}`)
      .send({ idToken: 'tok-ok', confirmacion: 'ELIMINAR' });

    expect(res.status).toBe(204);

    // Esperar a los avisos asincronos post-commit.
    for (let i = 0; i < 20 && envioNotificacionesDePrueba.enviados.length === 0; i += 1) {
      await new Promise((r) => setTimeout(r, 20));
    }

    // Usuario anonimizado.
    const anonimo = await baseDatos.usuario.findUniqueOrThrow({
      where: { id: IDS_PRUEBA.cliente },
    });
    expect(anonimo).toMatchObject({
      nombre: 'Usuario eliminado',
      correo: `eliminado-${IDS_PRUEBA.cliente}@barberly.invalid`,
      telefono: null,
      firebaseUid: null,
      claveHash: null,
      archivoFoto: null,
      consentimientoIaEn: null,
      activo: false,
    });

    // Cita futura cancelada; cita pasada, pago y consulta conservados.
    const futuraActualizada = await baseDatos.cita.findUniqueOrThrow({
      where: { id: citaFutura.id },
    });
    expect(futuraActualizada.estado).toBe('CANCELADA');
    expect(futuraActualizada.motivoCancelacion).toBe('Cuenta eliminada');
    expect(futuraActualizada.canceladaPorId).toBe(IDS_PRUEBA.cliente);
    expect(futuraActualizada.archivoFotoReferencia).toBeNull();

    expect(await baseDatos.cita.findUnique({ where: { id: citaPasada.id } })).not.toBeNull();
    expect(await baseDatos.pago.findUnique({ where: { id: pago.id } })).not.toBeNull();
    expect(
      await baseDatos.consultaEstilo.findUnique({ where: { id: consulta.id } }),
    ).not.toBeNull();

    // Auxiliares y sesiones del cliente borrados; membresia inactiva.
    expect(await baseDatos.listaEspera.count({ where: { clienteId: IDS_PRUEBA.cliente } })).toBe(0);
    expect(
      await baseDatos.dispositivoPush.count({ where: { usuarioId: IDS_PRUEBA.cliente } }),
    ).toBe(0);
    expect(await baseDatos.notificacion.count({ where: { usuarioId: IDS_PRUEBA.cliente } })).toBe(
      0,
    );
    expect(
      await baseDatos.preferenciaNotificacion.count({ where: { usuarioId: IDS_PRUEBA.cliente } }),
    ).toBe(0);
    expect(
      await baseDatos.tokenRenovacion.count({ where: { usuarioId: IDS_PRUEBA.cliente } }),
    ).toBe(0);
    expect(
      await baseDatos.membresia.count({
        where: { usuarioId: IDS_PRUEBA.cliente, estado: { not: 'INACTIVO' } },
      }),
    ).toBe(0);

    // Archivos borrados del almacen.
    expect(almacen.eliminados).toEqual(expect.arrayContaining([claveFotoPerfil, claveFotoRef]));

    // Barbero recibio aviso CITA_CANCELADA (push y bandeja); cliente no.
    expect(
      envioNotificacionesDePrueba.enviados.some(
        (e) =>
          e.tokens.includes('ExponentPushToken[barbero-del]') &&
          e.aviso.datos.tipo === 'CITA_CANCELADA',
      ),
    ).toBe(true);
    expect(
      await baseDatos.notificacion.count({
        where: { usuarioId: IDS_PRUEBA.barbero, tipo: 'CITA_CANCELADA' },
      }),
    ).toBe(1);

    // Auditoria sin datos personales.
    const auditoria = await baseDatos.registroAuditoria.findFirst({
      where: { accion: 'ELIMINAR_CUENTA', entidadId: IDS_PRUEBA.cliente },
    });
    expect(auditoria).not.toBeNull();
    expect(JSON.stringify(auditoria)).not.toContain('cliente@barberly.test');
    expect(JSON.stringify(auditoria)).not.toContain('0991234567');

    // Tokens anteriores ya no sirven.
    const yo = await request(app)
      .get('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${sesionCliente.tokenAcceso}`);
    expect(yo.status).toBe(401);
    expect(yo.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');

    const renovar = await request(app)
      .post('/api/v1/autenticacion/renovar')
      .send({ tokenRenovacion: sesionCliente.tokenRenovacion });
    expect(renovar.status).toBe(401);

    // Aislamiento: el barbero conserva su sesion, preferencias, dispositivo y aviso previo.
    const yoBarbero = await request(app)
      .get('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${sesionOtro.tokenAcceso}`);
    expect(yoBarbero.status).toBe(200);
    expect(
      await baseDatos.preferenciaNotificacion.count({ where: { usuarioId: IDS_PRUEBA.barbero } }),
    ).toBe(1);
    expect(
      await baseDatos.dispositivoPush.count({ where: { usuarioId: IDS_PRUEBA.barbero } }),
    ).toBe(1);
  });

  it('RN-CTA-C, D-58: borra las filas Favorito del usuario y no toca las de otro usuario', async () => {
    fijarFirebase('uid-cliente');
    await crearFavoritoDePrueba({ usuarioId: IDS_PRUEBA.cliente, barberiaId: IDS_PRUEBA.barberia });
    await crearFavoritoDePrueba({
      usuarioId: IDS_PRUEBA.cliente,
      barberiaId: IDS_PRUEBA.otraBarberia,
    });
    await crearFavoritoDePrueba({ usuarioId: IDS_PRUEBA.barbero, barberiaId: IDS_PRUEBA.barberia });

    const respuesta = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.cliente)}`)
      .send({ idToken: 'tok', confirmacion: 'ELIMINAR' });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);
    expect(await baseDatos.favorito.count({ where: { usuarioId: IDS_PRUEBA.cliente } })).toBe(0);
    expect(await baseDatos.favorito.count({ where: { usuarioId: IDS_PRUEBA.barbero } })).toBe(1);
  });

  it('si algo falla dentro de la transaccion, hace rollback completo sin dejar nada a medias', async () => {
    const claveFoto = `usuarios/${IDS_PRUEBA.cliente}/foto-rollback.jpg`;
    await almacen.sembrar(claveFoto);
    await baseDatos.usuario.update({
      where: { id: IDS_PRUEBA.cliente },
      data: { archivoFoto: claveFoto },
    });
    const citaFutura = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: CITA_FUTURA,
      estado: 'CONFIRMADA',
    });
    await crearSesionDePrueba({ usuarioId: IDS_PRUEBA.cliente });

    // Forzamos un fallo en la auditoria final dentro de la transaccion.
    const originalTransaction = baseDatos.$transaction.bind(baseDatos);
    vi.spyOn(baseDatos, '$transaction').mockImplementation(((fn: unknown, opts?: unknown) => {
      if (typeof fn !== 'function')
        return (originalTransaction as (...a: unknown[]) => unknown)(fn, opts);
      return originalTransaction(async (tx) => {
        const proxyTx = new Proxy(tx, {
          get(target, prop) {
            if (prop === 'registroAuditoria') {
              return {
                ...target.registroAuditoria,
                create: async () => {
                  throw new Error('fallo simulado en auditoria');
                },
              };
            }
            return Reflect.get(target, prop);
          },
        });
        return (fn as (tx: unknown) => Promise<unknown>)(proxyTx);
      }, opts as never);
    }) as typeof baseDatos.$transaction);

    fijarFirebase('uid-cliente');
    const res = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.cliente)}`)
      .send({ idToken: 'tok', confirmacion: 'ELIMINAR' });

    expect(res.status).toBe(500);

    // Todo permanece intacto tras el rollback.
    const usuario = await baseDatos.usuario.findUniqueOrThrow({
      where: { id: IDS_PRUEBA.cliente },
    });
    expect(usuario.activo).toBe(true);
    expect(usuario.correo).toBe('cliente@barberly.test');
    expect(usuario.archivoFoto).toBe(claveFoto);
    const cita = await baseDatos.cita.findUniqueOrThrow({ where: { id: citaFutura.id } });
    expect(cita.estado).toBe('CONFIRMADA');
    expect(
      await baseDatos.tokenRenovacion.count({ where: { usuarioId: IDS_PRUEBA.cliente } }),
    ).toBe(1);
    expect(almacen.eliminados).toEqual([]);
    expect(envioNotificacionesDePrueba.enviados).toHaveLength(0);
  });

  it('un barbero sin citas futuras anonimiza cada PerfilBarbero (activo o pasado), borra su foto del almacen y conserva las citas pasadas con "Barbero eliminado"', async () => {
    const claveFotoBarberoActivo = `barberias/${IDS_PRUEBA.barberia}/barberos/${IDS_PRUEBA.perfilBarbero}.jpg`;
    await almacen.sembrar(claveFotoBarberoActivo);
    await baseDatos.perfilBarbero.update({
      where: { id: IDS_PRUEBA.perfilBarbero },
      data: {
        nombreVisible: 'Carlos El Barbero',
        archivoFoto: claveFotoBarberoActivo,
        redesSociales: { instagram: 'https://instagram.com/carlos-ejemplo' },
        puedeEditarHorario: true,
      },
    });

    // Segunda membresia pasada (INACTIVO) donde fue barbero en otra barberia: tambien debe anonimizarse.
    const claveFotoBarberoPasado = `barberias/${IDS_PRUEBA.otraBarberia}/barberos/pasado.jpg`;
    await almacen.sembrar(claveFotoBarberoPasado);
    const membresiaPasada = await baseDatos.membresia.create({
      data: {
        usuarioId: IDS_PRUEBA.barbero,
        barberiaId: IDS_PRUEBA.otraBarberia,
        rol: 'BARBERO',
        estado: 'INACTIVO',
      },
    });
    const perfilBarberoPasado = await baseDatos.perfilBarbero.create({
      data: {
        membresiaId: membresiaPasada.id,
        barberiaId: IDS_PRUEBA.otraBarberia,
        nombreVisible: 'Carlos Anterior',
        archivoFoto: claveFotoBarberoPasado,
        puedeEditarHorario: true,
      },
    });

    // Cita pasada completada con pago asociado.
    const citaPasada = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: CITA_PASADA,
      estado: 'COMPLETADA',
    });
    await baseDatos.pago.create({
      data: {
        barberiaId: IDS_PRUEBA.barberia,
        citaId: citaPasada.id,
        monto: '10.00',
        tipo: 'FINAL',
        metodo: 'EFECTIVO',
        estado: 'APROBADO',
      },
    });

    fijarFirebase('uid-barbero');
    const res = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.barbero)}`)
      .send({ idToken: 'tok-barbero', confirmacion: 'ELIMINAR' });

    expect(res.status).toBe(204);

    // Ambos registros PerfilBarbero se conservan anonimizados (sin nombre personal ni foto).
    const perfilActivoDespues = await baseDatos.perfilBarbero.findUniqueOrThrow({
      where: { id: IDS_PRUEBA.perfilBarbero },
    });
    expect(perfilActivoDespues.nombreVisible).toBe('Barbero eliminado');
    expect(perfilActivoDespues.archivoFoto).toBeNull();
    expect(perfilActivoDespues.redesSociales).toEqual({});
    expect(perfilActivoDespues.puedeEditarHorario).toBe(false);

    const perfilPasadoDespues = await baseDatos.perfilBarbero.findUniqueOrThrow({
      where: { id: perfilBarberoPasado.id },
    });
    expect(perfilPasadoDespues.nombreVisible).toBe('Barbero eliminado');
    expect(perfilPasadoDespues.archivoFoto).toBeNull();
    expect(perfilPasadoDespues.puedeEditarHorario).toBe(false);

    // Sus fotos se borraron del almacen tras el commit.
    expect(almacen.eliminados).toEqual(
      expect.arrayContaining([claveFotoBarberoActivo, claveFotoBarberoPasado]),
    );
    expect(await almacen.listar('barberias/')).toEqual([]);

    // Las citas pasadas (y pagos) siguen existiendo y muestran "Barbero eliminado".
    const tokenCliente = tokenDePrueba(IDS_PRUEBA.cliente);
    const misCitas = await request(app)
      .get('/api/v1/citas/mias?estado=COMPLETADA')
      .set('Authorization', `Bearer ${tokenCliente}`);
    expect(misCitas.status).toBe(200);
    expect(misCitas.body.datos).toHaveLength(1);
    expect(misCitas.body.datos[0].id).toBe(citaPasada.id);
    expect(misCitas.body.datos[0].barbero.nombreVisible).toBe('Barbero eliminado');

    const detalle = await request(app)
      .get(`/api/v1/citas/${citaPasada.id}`)
      .set('Authorization', `Bearer ${tokenCliente}`);
    expect(detalle.status).toBe(200);
    expect(detalle.body.datos.barbero.nombreVisible).toBe('Barbero eliminado');
    expect(detalle.body.datos.barbero.urlFoto).toBeNull();

    const pagoConservado = await baseDatos.pago.findFirst({ where: { citaId: citaPasada.id } });
    expect(pagoConservado).not.toBeNull();
  });
});

describe('T8.12 (concurrencia): POST /citas y DELETE /usuarios/yo simultaneos sobre el mismo barbero', () => {
  it('nunca deja una cuenta eliminada con una cita futura asignada', async () => {
    const tokenCliente = tokenDePrueba(IDS_PRUEBA.cliente);
    const tokenBarbero = tokenDePrueba(IDS_PRUEBA.barbero);
    fijarFirebase('uid-barbero');

    const [resReserva, resEliminar] = await Promise.all([
      request(app).post('/api/v1/citas').set('Authorization', `Bearer ${tokenCliente}`).send({
        barberiaId: IDS_PRUEBA.barberia,
        servicioId: IDS_PRUEBA.servicioCorte,
        barberoId: IDS_PRUEBA.perfilBarbero,
        iniciaEn: CITA_FUTURA.toISOString(),
        claveIdempotencia: randomUUID(),
      }),
      request(app)
        .delete('/api/v1/usuarios/yo')
        .set('Authorization', `Bearer ${tokenBarbero}`)
        .send({ idToken: 'tok-barbero', confirmacion: 'ELIMINAR' }),
    ]);

    const barbero = await baseDatos.usuario.findUniqueOrThrow({
      where: { id: IDS_PRUEBA.barbero },
    });
    const citasFuturas = await baseDatos.cita.count({
      where: {
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        estado: { in: ['PENDIENTE', 'CONFIRMADA'] },
        iniciaEn: { gt: AHORA },
      },
    });

    if (resEliminar.status === 204) {
      // Gano la eliminacion: la reserva tuvo que fallar y no existe ninguna cita futura.
      expect(resReserva.status).toBeGreaterThanOrEqual(400);
      expect(barbero.activo).toBe(false);
      expect(citasFuturas).toBe(0);
    } else {
      // Gano la reserva: la eliminacion respondio CUENTA_BARBERO_CON_CITAS y la cuenta sigue activa.
      expect(resReserva.status).toBe(201);
      expect(resEliminar.status).toBe(409);
      expect(resEliminar.body.error.codigo).toBe('CUENTA_BARBERO_CON_CITAS');
      expect(barbero.activo).toBe(true);
      expect(citasFuturas).toBe(1);
    }
  });
});

describe('D-74 (T10.23): eliminar cuenta de barbero borra su portafolio en todas sus barberias', () => {
  it('borra filas y archivos de portafolio del barbero en barberias activas e inactivas sin tocar otros barberos', async () => {
    const tokenBarbero = tokenDePrueba(IDS_PRUEBA.barbero);
    fijarFirebase('uid-barbero');

    // Segunda membresia del mismo barbero en Norte (en estado INACTIVO) con su propio PerfilBarbero.
    const membresiaNorte = await baseDatos.membresia.create({
      data: {
        usuarioId: IDS_PRUEBA.barbero,
        barberiaId: IDS_PRUEBA.otraBarberia,
        rol: 'BARBERO',
        estado: 'INACTIVO',
      },
    });
    const perfilNorte = await baseDatos.perfilBarbero.create({
      data: {
        membresiaId: membresiaNorte.id,
        barberiaId: IDS_PRUEBA.otraBarberia,
        nombreVisible: 'Carlos Norte',
      },
    });

    const claveCentro = `barberos/${IDS_PRUEBA.perfilBarbero}/portafolio-${randomUUID()}.jpg`;
    const claveNorte = `barberos/${perfilNorte.id}/portafolio-${randomUUID()}.jpg`;
    const claveAjena = `barberos/${IDS_PRUEBA.perfilBarberoOtra}/portafolio-${randomUUID()}.jpg`;
    const contenido = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    await almacen.guardar(claveCentro, contenido, 'image/jpeg');
    await almacen.guardar(claveNorte, contenido, 'image/jpeg');
    await almacen.guardar(claveAjena, contenido, 'image/jpeg');

    const fotoCentro = await baseDatos.fotoPortafolio.create({
      data: {
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        barberiaId: IDS_PRUEBA.barberia,
        clave: claveCentro,
        estilo: 'fade',
        consentimientoPor: IDS_PRUEBA.barbero,
        consentimientoEn: AHORA,
        creadaEn: AHORA,
      },
    });
    const fotoNorte = await baseDatos.fotoPortafolio.create({
      data: {
        perfilBarberoId: perfilNorte.id,
        barberiaId: IDS_PRUEBA.otraBarberia,
        clave: claveNorte,
        estilo: 'taper',
        consentimientoPor: IDS_PRUEBA.barbero,
        consentimientoEn: AHORA,
        creadaEn: AHORA,
      },
    });
    const fotoAjena = await baseDatos.fotoPortafolio.create({
      data: {
        perfilBarberoId: IDS_PRUEBA.perfilBarberoOtra,
        barberiaId: IDS_PRUEBA.otraBarberia,
        clave: claveAjena,
        estilo: 'fade',
        consentimientoPor: IDS_PRUEBA.barberoOtra,
        consentimientoEn: AHORA,
        creadaEn: AHORA,
      },
    });

    const respuesta = await request(app)
      .delete('/api/v1/usuarios/yo')
      .set('Authorization', `Bearer ${tokenBarbero}`)
      .send({ idToken: 'tok-barbero', confirmacion: 'ELIMINAR' });

    expect(respuesta.status).toBe(204);
    expect(await baseDatos.fotoPortafolio.findUnique({ where: { id: fotoCentro.id } })).toBeNull();
    expect(await baseDatos.fotoPortafolio.findUnique({ where: { id: fotoNorte.id } })).toBeNull();
    expect(
      await baseDatos.fotoPortafolio.findUnique({ where: { id: fotoAjena.id } }),
    ).not.toBeNull();
    const clavesRestantes = await almacen.listar('');
    expect(clavesRestantes).not.toContain(claveCentro);
    expect(clavesRestantes).not.toContain(claveNorte);
    expect(clavesRestantes).toContain(claveAjena);
  });
});
