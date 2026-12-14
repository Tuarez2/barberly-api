// E4D.G, T10.29 (ADM-11, AGE-01, PNL-02, RN-37, SEG-04, D-57, D-69, D-82):
// Pruebas de marcas de cliente en agenda, ficha del cliente, clave opaca HMAC-SHA256 y aislamiento.
import { createHash } from 'node:crypto';

import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { calcularMarcaCliente, claveSinCuenta } from '../../compartido/clientes-barberia';
import { esquemaConfiguracion } from '../../compartido/configuracion';
import { formatearNombreCorto } from '../../compartido/contrato';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  crearBarberiaDePrueba,
  crearBarberoDePrueba,
  crearCitaDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  limpiarBase,
} from '../../pruebas/fabricas';
import { tokenDePrueba } from '../../pruebas/sesiones';

const MS_DIA = 24 * 60 * 60 * 1000;
const ZONA = 'America/Guayaquil';
const AHORA = new Date('2026-12-10T15:00:00.000Z'); // 10:00 Guayaquil
const FECHA_HOY = '2026-12-10';

function haceDias(dias: number, horaUtc = 16): Date {
  const d = new Date(AHORA.getTime() - dias * MS_DIA);
  d.setUTCHours(horaUtc, 0, 0, 0);
  return d;
}

function enHoras(horas: number): Date {
  return new Date(AHORA.getTime() + horas * 60 * 60 * 1000);
}

beforeEach(async () => {
  await limpiarBase();
  fijarAhora(AHORA);
  await escenarioBase();
});

afterEach(() => {
  restaurarAhora();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await limpiarBase();
  await baseDatos.$disconnect();
});

describe('T10.29 (D-82, SEG-04): clave HMAC-SHA256, configuracion y formato D-57', () => {
  it('claveSinCuenta no contiene el telefono, no coincide con sha256 sin secreto y depende del secreto', () => {
    const telefono = '+593991234567';
    const claveA = claveSinCuenta(telefono, 'secreto-de-prueba-uno-con-al-menos-32-caracteres');
    const claveB = claveSinCuenta(telefono, 'secreto-de-prueba-dos-con-al-menos-32-caracteres');
    const shaSinSecreto = `t:${createHash('sha256').update(telefono).digest('hex').slice(0, 32)}`;

    expect(claveA).toMatch(/^t:[0-9a-f]{32}$/);
    expect(claveA).not.toContain('991234567');
    expect(claveA).not.toContain('593');
    expect(claveA).not.toBe(shaSinSecreto);
    expect(claveA).not.toBe(claveB);
    expect(claveSinCuenta(telefono, 'secreto-de-prueba-uno-con-al-menos-32-caracteres')).toBe(
      claveA,
    );
  });

  it('en produccion SECRETO_CLAVE_CLIENTE es obligatorio (>= 32) y nunca puede reutilizar JWT_SECRETO', () => {
    const baseProd = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/barberly',
      JWT_SECRETO: 'jwt-secreto-produccion-con-mas-de-32-caracteres',
      ALMACEN_TIPO: 'memoria',
      IA_PROVEEDOR: 'gemini',
      GEMINI_API_KEY: 'clave-gemini-valida',
      ENVIO_CORREO: 'memoria',
      URL_PANEL: 'https://panel.barlis.app',
    };

    const sinSecreto = esquemaConfiguracion.safeParse(baseProd);
    expect(sinSecreto.success).toBe(false);

    const igualAJwt = esquemaConfiguracion.safeParse({
      ...baseProd,
      SECRETO_CLAVE_CLIENTE: baseProd.JWT_SECRETO,
    });
    expect(igualAJwt.success).toBe(false);

    const valido = esquemaConfiguracion.safeParse({
      ...baseProd,
      SECRETO_CLAVE_CLIENTE: 'secreto-clave-cliente-independiente-32-caracteres',
    });
    expect(valido.success).toBe(true);
  });

  it('formatearNombreCorto (D-57) acorta apellido y protege vacios o cuentas inactivas', () => {
    expect(formatearNombreCorto('Mateo Vera')).toBe('Mateo V.');
    expect(formatearNombreCorto('Ana')).toBe('Ana');
    expect(formatearNombreCorto('Carlos Mendoza Perez')).toBe('Carlos M.');
    expect(formatearNombreCorto('Mateo Vera', false)).toBe('Cliente de Barlis');
    expect(formatearNombreCorto(null)).toBe('Cliente de Barlis');
  });
});

describe('T10.29 (D-82): reglas y prioridad de marcaCliente', () => {
  it('aplica exactamente AUSENCIAS > VOLVIO > PRIMERA_VISITA > FRECUENTE', () => {
    // 0 completadas -> PRIMERA_VISITA
    expect(calcularMarcaCliente(AHORA, [], ZONA)).toBe('PRIMERA_VISITA');

    // 2 ausencias previas y 0 completadas -> AUSENCIAS gana sobre PRIMERA_VISITA
    expect(
      calcularMarcaCliente(
        AHORA,
        [
          { id: '1', estado: 'AUSENTE', iniciaEn: haceDias(5) },
          { id: '2', estado: 'AUSENTE', iniciaEn: haceDias(12) },
        ],
        ZONA,
      ),
    ).toBe('AUSENCIAS');

    // 4 completadas recientes -> null (aun no es frecuente)
    expect(
      calcularMarcaCliente(
        AHORA,
        [
          { id: '1', estado: 'COMPLETADA', iniciaEn: haceDias(10) },
          { id: '2', estado: 'COMPLETADA', iniciaEn: haceDias(24) },
          { id: '3', estado: 'COMPLETADA', iniciaEn: haceDias(38) },
          { id: '4', estado: 'COMPLETADA', iniciaEn: haceDias(52) },
        ],
        ZONA,
      ),
    ).toBeNull();

    // 5 completadas recientes -> FRECUENTE
    expect(
      calcularMarcaCliente(
        AHORA,
        [
          { id: '1', estado: 'COMPLETADA', iniciaEn: haceDias(10) },
          { id: '2', estado: 'COMPLETADA', iniciaEn: haceDias(24) },
          { id: '3', estado: 'COMPLETADA', iniciaEn: haceDias(38) },
          { id: '4', estado: 'COMPLETADA', iniciaEn: haceDias(52) },
          { id: '5', estado: 'COMPLETADA', iniciaEn: haceDias(66) },
        ],
        ZONA,
      ),
    ).toBe('FRECUENTE');

    // 5 completadas pero ultima hace 60 dias (intervalo 14 -> umbral 30) -> VOLVIO gana sobre FRECUENTE
    expect(
      calcularMarcaCliente(
        AHORA,
        [
          { id: '1', estado: 'COMPLETADA', iniciaEn: haceDias(60) },
          { id: '2', estado: 'COMPLETADA', iniciaEn: haceDias(74) },
          { id: '3', estado: 'COMPLETADA', iniciaEn: haceDias(88) },
          { id: '4', estado: 'COMPLETADA', iniciaEn: haceDias(102) },
          { id: '5', estado: 'COMPLETADA', iniciaEn: haceDias(116) },
        ],
        ZONA,
      ),
    ).toBe('VOLVIO');

    // 2 ausencias en ultimas 5 cerradas + inactividad larga -> AUSENCIAS gana sobre VOLVIO
    expect(
      calcularMarcaCliente(
        AHORA,
        [
          { id: '1', estado: 'AUSENTE', iniciaEn: haceDias(10) },
          { id: '2', estado: 'AUSENTE', iniciaEn: haceDias(20) },
          { id: '3', estado: 'COMPLETADA', iniciaEn: haceDias(90) },
        ],
        ZONA,
      ),
    ).toBe('AUSENCIAS');

    // 2 ausencias viejas fuera de las ultimas 5 cerradas (5 completadas recientes) -> FRECUENTE
    expect(
      calcularMarcaCliente(
        AHORA,
        [
          { id: '1', estado: 'COMPLETADA', iniciaEn: haceDias(5) },
          { id: '2', estado: 'COMPLETADA', iniciaEn: haceDias(15) },
          { id: '3', estado: 'COMPLETADA', iniciaEn: haceDias(25) },
          { id: '4', estado: 'COMPLETADA', iniciaEn: haceDias(35) },
          { id: '5', estado: 'COMPLETADA', iniciaEn: haceDias(45) },
          { id: '6', estado: 'AUSENTE', iniciaEn: haceDias(60) },
          { id: '7', estado: 'AUSENTE', iniciaEn: haceDias(70) },
        ],
        ZONA,
      ),
    ).toBe('FRECUENTE');
  });

  it('GET /barberias/:id/agenda calcula marcas en batch (sin N+1) y aisla estrictamente otra barberia', async () => {
    const tokenProp = tokenDePrueba(IDS_PRUEBA.propietario);

    // Segunda barberia para verificar aislamiento total.
    const otroProp = await crearUsuarioDePrueba({ correo: 'prop2@barberly.test' });
    const { barberia: barberia2 } = await crearBarberiaDePrueba({
      propietarioId: otroProp.id,
      nombre: 'Barberia Vecina',
    });
    const serv2 = await baseDatos.servicio.create({
      data: {
        barberiaId: barberia2.id,
        nombre: 'Corte B2',
        precio: '10.00',
        duracionMinutos: 30,
      },
    });
    const uBarb2 = await crearUsuarioDePrueba({ correo: 'barb2@barberly.test' });
    const { perfil: barb2 } = await crearBarberoDePrueba({
      barberiaId: barberia2.id,
      usuarioId: uBarb2.id,
      nombreVisible: 'Vecino',
      servicioIds: [serv2.id],
    });

    // Cliente 1: nuevo en barberia 1, pero con 5 completadas y 2 ausencias en barberia 2.
    const cliAislado = await crearUsuarioDePrueba({
      correo: 'aislado@barberly.test',
      nombre: 'Marco Diaz',
      telefono: '+593991111111',
    });
    for (let i = 1; i <= 5; i += 1) {
      await crearCitaDePrueba({
        barberiaId: barberia2.id,
        perfilBarberoId: barb2.id,
        servicioId: serv2.id,
        clienteId: cliAislado.id,
        estado: 'COMPLETADA',
        iniciaEn: haceDias(i * 7),
      });
    }
    await crearCitaDePrueba({
      barberiaId: barberia2.id,
      perfilBarberoId: barb2.id,
      servicioId: serv2.id,
      clienteId: cliAislado.id,
      estado: 'AUSENTE',
      iniciaEn: haceDias(2),
    });
    await crearCitaDePrueba({
      barberiaId: barberia2.id,
      perfilBarberoId: barb2.id,
      servicioId: serv2.id,
      clienteId: cliAislado.id,
      estado: 'AUSENTE',
      iniciaEn: haceDias(4),
    });

    // Cliente 2: FRECUENTE en barberia 1 (5 completadas recientes).
    const cliFrecuente = await crearUsuarioDePrueba({
      correo: 'frecuente@barberly.test',
      nombre: 'Luis Paredes',
      telefono: '+593992222222',
    });
    for (let i = 1; i <= 5; i += 1) {
      await crearCitaDePrueba({
        barberiaId: IDS_PRUEBA.barberia,
        perfilBarberoId: IDS_PRUEBA.perfilBarbero,
        servicioId: IDS_PRUEBA.servicioCorte,
        clienteId: cliFrecuente.id,
        estado: 'COMPLETADA',
        iniciaEn: haceDias(i * 10),
      });
    }

    // Cliente 3: VOLVIO en barberia 1 (1 completada hace 45 dias -> umbral 42).
    const cliVolvio = await crearUsuarioDePrueba({
      correo: 'volvio@barberly.test',
      nombre: 'Pedro Castro',
      telefono: '+593993333333',
    });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: cliVolvio.id,
      estado: 'COMPLETADA',
      iniciaEn: haceDias(45),
    });

    // Cliente 4 (sin cuenta): AUSENCIAS en barberia 1 (2 ausencias previas).
    const telAusente = '+593994444444';
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: null,
      nombreCliente: 'Diego Sin Cuenta',
      telefonoCliente: telAusente,
      estado: 'AUSENTE',
      iniciaEn: haceDias(8),
    });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: null,
      nombreCliente: 'Diego Sin Cuenta',
      telefonoCliente: telAusente,
      estado: 'AUSENTE',
      iniciaEn: haceDias(3),
    });

    // Citas de hoy en barberia 1 para los 4 clientes.
    const c1 = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: cliAislado.id,
      estado: 'CONFIRMADA',
      iniciaEn: enHoras(1),
    });
    const c2 = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: cliFrecuente.id,
      estado: 'CONFIRMADA',
      iniciaEn: enHoras(2),
    });
    const c3 = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: cliVolvio.id,
      estado: 'CONFIRMADA',
      iniciaEn: enHoras(3),
    });
    const c4 = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: null,
      nombreCliente: 'Diego Sin Cuenta',
      telefonoCliente: telAusente,
      estado: 'CONFIRMADA',
      iniciaEn: enHoras(4),
    });

    const espia = vi.spyOn(baseDatos.cita, 'findMany');
    const resp = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/agenda?fecha=${FECHA_HOY}`)
      .set('Authorization', `Bearer ${tokenProp}`);

    expect(resp.status).toBe(200);
    // Sin N+1: solo 1 consulta de citas del dia + 1 consulta batch de historial para los 4 clientes.
    expect(espia).toHaveBeenCalledTimes(2);

    const citasDia = resp.body.datos.dias[0].citas as {
      id: string;
      marcaCliente: string | null;
      cliente: { clave: string | null };
    }[];
    const porId = new Map(citasDia.map((c) => [c.id, c]));

    expect(porId.get(c1.id)?.marcaCliente).toBe('PRIMERA_VISITA');
    expect(porId.get(c2.id)?.marcaCliente).toBe('FRECUENTE');
    expect(porId.get(c3.id)?.marcaCliente).toBe('VOLVIO');
    expect(porId.get(c4.id)?.marcaCliente).toBe('AUSENCIAS');
    expect(porId.get(c4.id)?.cliente.clave).toBe(claveSinCuenta(telAusente));
  });
});

describe('T10.29 (D-82, SEG-04, RN-37): GET /api/v1/barberias/:id/clientes/:clave', () => {
  it('exige PROPIETARIO (401/403), da 404 para barberia ajena o cliente sin historial en esta barberia y nunca expone correo', async () => {
    const tokenProp = tokenDePrueba(IDS_PRUEBA.propietario);
    const tokenBarbero = tokenDePrueba(IDS_PRUEBA.barbero);

    // Cliente con cita solo en otra barberia.
    const otroProp = await crearUsuarioDePrueba({ correo: 'otro-prop@barberly.test' });
    const { barberia: barberia2 } = await crearBarberiaDePrueba({
      propietarioId: otroProp.id,
      nombre: 'Otra',
    });
    const serv2 = await baseDatos.servicio.create({
      data: {
        barberiaId: barberia2.id,
        nombre: 'Corte Ajeno',
        precio: '10.00',
        duracionMinutos: 30,
      },
    });
    const uBarb2 = await crearUsuarioDePrueba({ correo: 'otro-barb@barberly.test' });
    const { perfil: barb2 } = await crearBarberoDePrueba({
      barberiaId: barberia2.id,
      usuarioId: uBarb2.id,
      servicioIds: [serv2.id],
    });
    const clienteAjeno = await crearUsuarioDePrueba({
      correo: 'privado.ajeno@barberly.test',
      nombre: 'Jorge Ajeno',
      telefono: '+593995555555',
    });
    await crearCitaDePrueba({
      barberiaId: barberia2.id,
      perfilBarberoId: barb2.id,
      servicioId: serv2.id,
      clienteId: clienteAjeno.id,
      estado: 'COMPLETADA',
      iniciaEn: haceDias(5),
    });

    const claveAjena = `u:${clienteAjeno.id}`;
    expect(
      (await request(app).get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/${claveAjena}`))
        .status,
    ).toBe(401);

    expect(
      (
        await request(app)
          .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/${claveAjena}`)
          .set('Authorization', `Bearer ${tokenBarbero}`)
      ).status,
    ).toBe(403);

    // Mismo usuario sin citas en barberia 1 -> 404 (no revela que existe).
    expect(
      (
        await request(app)
          .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/${claveAjena}`)
          .set('Authorization', `Bearer ${tokenProp}`)
      ).status,
    ).toBe(404);

    // Clave malformada o inexistente -> 404.
    expect(
      (
        await request(app)
          .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/invalida`)
          .set('Authorization', `Bearer ${tokenProp}`)
      ).status,
    ).toBe(404);
  });

  it('calcula historial, gastos solo con pagos APROBADO (excluyendo REEMBOLSADO), D-69, proxima cita y omite correo', async () => {
    const tokenProp = tokenDePrueba(IDS_PRUEBA.propietario);
    const correoSecreto = 'correo.secreto.cliente@barberly.test';
    const cliente = await crearUsuarioDePrueba({
      correo: correoSecreto,
      nombre: 'Mateo Vera',
      telefono: '+593996666666',
    });

    const c1 = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: cliente.id,
      estado: 'COMPLETADA',
      iniciaEn: haceDias(30),
    });
    const c2 = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioBarba,
      clienteId: cliente.id,
      estado: 'COMPLETADA',
      iniciaEn: haceDias(10),
    });
    const c3 = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: cliente.id,
      estado: 'CANCELADA',
      iniciaEn: haceDias(20),
    });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: cliente.id,
      estado: 'AUSENTE',
      iniciaEn: haceDias(5),
    });
    const proxima = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: cliente.id,
      estado: 'CONFIRMADA',
      iniciaEn: enHoras(24),
    });

    // Pagos: $12.00 APROBADO + $8.00 APROBADO = $20.00 (promedio $10.00).
    // El REEMBOLSADO de $5.00 en la cancelada NO debe contarse (ajuste C / RN-37).
    await baseDatos.pago.createMany({
      data: [
        {
          barberiaId: IDS_PRUEBA.barberia,
          citaId: c1.id,
          tipo: 'FINAL',
          metodo: 'EFECTIVO',
          monto: '12.00',
          estado: 'APROBADO',
        },
        {
          barberiaId: IDS_PRUEBA.barberia,
          citaId: c2.id,
          tipo: 'FINAL',
          metodo: 'TRANSFERENCIA',
          monto: '8.00',
          estado: 'APROBADO',
        },
        {
          barberiaId: IDS_PRUEBA.barberia,
          citaId: c3.id,
          tipo: 'ANTICIPO',
          metodo: 'TARJETA',
          monto: '5.00',
          estado: 'REEMBOLSADO',
        },
      ],
    });

    const resp = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/u:${cliente.id}`)
      .set('Authorization', `Bearer ${tokenProp}`);

    expect(resp.status).toBe(200);
    const cuerpoTexto = JSON.stringify(resp.body);
    expect(cuerpoTexto).not.toContain('correo');
    expect(cuerpoTexto).not.toContain(correoSecreto);

    expect(resp.body.datos).toEqual({
      clave: `u:${cliente.id}`,
      nombre: 'Mateo Vera',
      telefono: '+593996666666',
      marcaCliente: null,
      visitasCompletadas: 2,
      cancelaciones: 1,
      ausencias: 1,
      gastoTotal: '20.00',
      gastoPromedio: '10.00',
      ultimaVisita: {
        fecha: c2.iniciaEn.toISOString(),
        servicio: { id: IDS_PRUEBA.servicioBarba, nombre: 'Barba' },
        barbero: { id: IDS_PRUEBA.perfilBarbero, nombreVisible: 'Carlos' },
      },
      intervaloDias: 20,
      proximaCita: {
        id: proxima.id,
        iniciaEn: proxima.iniciaEn.toISOString(),
        estado: 'CONFIRMADA',
        servicio: { id: IDS_PRUEBA.servicioCorte, nombre: 'Corte clasico' },
        barbero: { id: IDS_PRUEBA.perfilBarbero, nombreVisible: 'Carlos' },
      },
      ultimoServicio: { id: IDS_PRUEBA.servicioBarba, nombre: 'Barba' },
    });
  });

  it('funciona para cliente sin cuenta mediante su clave HMAC t:<hmac> (coherente con /clientes/inactivos)', async () => {
    const tokenProp = tokenDePrueba(IDS_PRUEBA.propietario);
    const telefono = '+593997777777';

    const cita = await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: null,
      nombreCliente: 'Roberto Sin Cuenta',
      telefonoCliente: telefono,
      estado: 'COMPLETADA',
      iniciaEn: haceDias(50),
    });
    await baseDatos.pago.create({
      data: {
        barberiaId: IDS_PRUEBA.barberia,
        citaId: cita.id,
        tipo: 'FINAL',
        metodo: 'EFECTIVO',
        monto: '15.00',
        estado: 'APROBADO',
      },
    });

    const inactivos = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/inactivos`)
      .set('Authorization', `Bearer ${tokenProp}`);
    expect(inactivos.status).toBe(200);
    const clave = inactivos.body.datos[0].clave as string;
    expect(clave).toBe(claveSinCuenta(telefono));

    const ficha = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/${clave}`)
      .set('Authorization', `Bearer ${tokenProp}`);
    expect(ficha.status).toBe(200);
    expect(ficha.body.datos).toMatchObject({
      clave,
      nombre: 'Roberto Sin Cuenta',
      telefono,
      visitasCompletadas: 1,
      gastoTotal: '15.00',
      gastoPromedio: '15.00',
      intervaloDias: 28,
    });
  });
});
