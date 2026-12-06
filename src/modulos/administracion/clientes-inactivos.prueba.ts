// E4D.B, T10.8 (ADM-11, PNL-02, D-69, SEG-04): GET /barberias/:id/clientes/inactivos y aviso
// CLIENTES_INACTIVOS en GET /barberias/:id/resumen.
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import { registro } from '../../compartido/registro';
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
const AHORA = new Date('2026-12-06T15:00:00.000Z'); // 10:00 America/Guayaquil

function haceDias(dias: number): Date {
  return new Date(AHORA.getTime() - dias * MS_DIA);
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

describe('T10.8 (D-69, SEG-04): GET /barberias/:id/clientes/inactivos', () => {
  it('exige autenticacion (401), rol PROPIETARIO (403 a barbero) y aisla barberia ajena (404)', async () => {
    const sinToken = await request(app).get(
      `/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/inactivos`,
    );
    expect(sinToken.status).toBe(401);

    const comoBarbero = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/inactivos`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.barbero)}`);
    expect(comoBarbero.status).toBe(403);

    const otroProp = await crearUsuarioDePrueba({ correo: 'ajeno@barberly.test' });
    await crearBarberiaDePrueba({ propietarioId: otroProp.id, nombre: 'Otra Barberia' });
    const ajeno = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/inactivos`)
      .set('Authorization', `Bearer ${tokenDePrueba(otroProp.id)}`);
    expect(ajeno.status).toBe(404);
  });

  it('incluye clientes con cuenta y sin cuenta agrupados por telefono, excluye los que tienen cita futura activa y ordena recientes vs mas_dias con paginacion', async () => {
    const tokenProp = tokenDePrueba(IDS_PRUEBA.propietario);

    // Segundo barbero en la misma barberia para probar barberoHabitual.
    const usuarioBarbero2 = await crearUsuarioDePrueba({ correo: 'barbero2@barberly.test' });
    const barbero2 = await crearBarberoDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      usuarioId: usuarioBarbero2.id,
      nombreVisible: 'Carlos',
      servicioIds: [IDS_PRUEBA.servicioCorte],
    });

    // 1) Cliente con cuenta (1 cita hace 44 dias -> intervalo 28, umbral 42 -> exceso = +2 dias).
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: haceDias(44),
      estado: 'COMPLETADA',
    });

    // 2) Cliente con cuenta reciente (citas cada 14 dias; ultima hace 31 dias -> umbral 30 -> exceso = +1 dia).
    // Debe aparecer PRIMERO en orden=recientes (mas facil de recuperar).
    const clienteFrecuente = await crearUsuarioDePrueba({
      correo: 'frecuente@barberly.test',
      nombre: 'Diego Frecuente',
      telefono: '+593991112233',
    });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: barbero2.perfil.id,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: clienteFrecuente.id,
      iniciaEn: haceDias(45),
      estado: 'COMPLETADA',
    });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: barbero2.perfil.id,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: clienteFrecuente.id,
      iniciaEn: haceDias(31),
      estado: 'COMPLETADA',
    });

    // 3) Cliente sin cuenta (walk-in) agrupado por telefono: 3 citas (2 con barbero2, la ultima con barbero1)
    // Intervalo = 20 dias, umbral = 30, ultima hace 60 dias -> exceso = +30 dias; barberoHabitual = Carlos.
    const telWalkin = '+593987654321';
    for (const [dias, barberoId] of [
      [100, barbero2.perfil.id],
      [80, barbero2.perfil.id],
      [60, IDS_PRUEBA.perfilBarbero],
    ] as const) {
      await baseDatos.cita.create({
        data: {
          barberiaId: IDS_PRUEBA.barberia,
          clienteId: null,
          nombreCliente: 'Mateo Sin Cuenta',
          telefonoCliente: telWalkin,
          perfilBarberoId: barberoId,
          servicioId: IDS_PRUEBA.servicioCorte,
          iniciaEn: haceDias(dias),
          terminaEn: new Date(haceDias(dias).getTime() + 30 * 60_000),
          precioReserva: 10,
          duracionReserva: 30,
          estado: 'COMPLETADA',
        },
      });
    }

    // 4) Cliente con cuenta inactivo hace 50 dias PERO ya tiene cita futura activa -> excluido.
    const clienteConFutura = await crearUsuarioDePrueba({
      correo: 'confutura@barberly.test',
      nombre: 'Luis Con Cita',
      telefono: '+593990001122',
    });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: clienteConFutura.id,
      iniciaEn: haceDias(50),
      estado: 'COMPLETADA',
    });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: clienteConFutura.id,
      iniciaEn: new Date(AHORA.getTime() + 2 * MS_DIA),
      estado: 'CONFIRMADA',
    });

    // 5) Cliente con 1 cita hace 41 dias (< umbral 42) -> todavia no cuenta como inactivo.
    const clienteAunNo = await crearUsuarioDePrueba({
      correo: 'aunno@barberly.test',
      nombre: 'Pedro Activo',
    });
    await crearCitaDePrueba({
      barberiaId: IDS_PRUEBA.barberia,
      perfilBarberoId: IDS_PRUEBA.perfilBarbero,
      servicioId: IDS_PRUEBA.servicioCorte,
      clienteId: clienteAunNo.id,
      iniciaEn: haceDias(41),
      estado: 'COMPLETADA',
    });

    const infoSpy = vi.spyOn(registro, 'info');
    const warnSpy = vi.spyOn(registro, 'warn');
    const errorSpy = vi.spyOn(registro, 'error');

    // Orden por defecto ('recientes'): Diego (+1) -> Cliente base (+2) -> Mateo (+30).
    const resRecientes = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/inactivos?pagina=1&limite=2`)
      .set('Authorization', `Bearer ${tokenProp}`);

    expect(resRecientes.status).toBe(200);
    expect(resRecientes.body.meta).toEqual({ pagina: 1, limite: 2, total: 3 });
    expect(resRecientes.body.datos.map((c: { nombre: string }) => c.nombre)).toEqual([
      'Diego Frecuente',
      'Cliente',
    ]);
    expect(resRecientes.body.datos[0]).toMatchObject({
      nombre: 'Diego Frecuente',
      telefono: '+593991112233',
      intervaloDias: 14,
      diasSinVenir: 31,
      barberoHabitual: { id: barbero2.perfil.id, nombreVisible: 'Carlos' },
    });

    // Pagina 2 trae a Mateo Sin Cuenta con barberoHabitual Carlos (2 vs 1) aunque su ultimo corte fue con barbero1.
    const resPagina2 = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/inactivos?pagina=2&limite=2`)
      .set('Authorization', `Bearer ${tokenProp}`);

    expect(resPagina2.status).toBe(200);
    expect(resPagina2.body.datos).toHaveLength(1);
    expect(resPagina2.body.datos[0]).toMatchObject({
      nombre: 'Mateo Sin Cuenta',
      telefono: telWalkin,
      intervaloDias: 20,
      diasSinVenir: 60,
      ultimoCorte: {
        barbero: { id: IDS_PRUEBA.perfilBarbero },
        servicio: { id: IDS_PRUEBA.servicioCorte },
      },
      barberoHabitual: { id: barbero2.perfil.id, nombreVisible: 'Carlos' },
    });
    // La clave opaca nunca expone el telefono en crudo.
    expect(resPagina2.body.datos[0].clave).not.toContain('987654321');

    // Orden mas_dias: Mateo (60) -> Cliente Prueba (44) -> Diego (31).
    const resMasDias = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/inactivos?orden=mas_dias`)
      .set('Authorization', `Bearer ${tokenProp}`);
    expect(resMasDias.status).toBe(200);
    expect(resMasDias.body.datos.map((c: { nombre: string }) => c.nombre)).toEqual([
      'Mateo Sin Cuenta',
      'Cliente',
      'Diego Frecuente',
    ]);

    // Resumen incluye el aviso CLIENTES_INACTIVOS con cantidad = 3.
    const resumen = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/resumen`)
      .set('Authorization', `Bearer ${tokenProp}`);
    expect(resumen.status).toBe(200);
    expect(resumen.body.datos.avisos).toContainEqual({
      tipo: 'CLIENTES_INACTIVOS',
      cantidad: 3,
    });

    // Privacidad: ningun telefono en logs ni en registros de auditoria.
    const textosLog = JSON.stringify([
      ...infoSpy.mock.calls,
      ...warnSpy.mock.calls,
      ...errorSpy.mock.calls,
    ]);
    expect(textosLog).not.toContain(telWalkin);
    expect(textosLog).not.toContain('+593991112233');
    expect(await baseDatos.registroAuditoria.count()).toBe(0);
  });

  it('aislamiento entre barberias: nunca incluye ni mezcla citas de otra barberia', async () => {
    const prop2 = await crearUsuarioDePrueba({ correo: 'prop2@barberly.test' });
    const usuarioBarbero2 = await crearUsuarioDePrueba({ correo: 'barbero-otra@barberly.test' });
    const { barberia: barberia2, servicios: servicios2 } = await crearBarberiaDePrueba({
      propietarioId: prop2.id,
      nombre: 'Barberia Vecina',
    });
    const barbero2 = await crearBarberoDePrueba({
      barberiaId: barberia2.id,
      usuarioId: usuarioBarbero2.id,
      nombreVisible: 'Hugo',
      servicioIds: [servicios2[0]!.id],
    });

    // El cliente tiene citas completadas SOLO en barberia2 hace 60 dias.
    await crearCitaDePrueba({
      barberiaId: barberia2.id,
      perfilBarberoId: barbero2.perfil.id,
      servicioId: servicios2[0]!.id,
      clienteId: IDS_PRUEBA.cliente,
      iniciaEn: haceDias(60),
      estado: 'COMPLETADA',
    });

    const resBarberia1 = await request(app)
      .get(`/api/v1/barberias/${IDS_PRUEBA.barberia}/clientes/inactivos`)
      .set('Authorization', `Bearer ${tokenDePrueba(IDS_PRUEBA.propietario)}`);
    expect(resBarberia1.status).toBe(200);
    expect(resBarberia1.body.datos).toEqual([]);
    expect(resBarberia1.body.meta.total).toBe(0);

    const resBarberia2 = await request(app)
      .get(`/api/v1/barberias/${barberia2.id}/clientes/inactivos`)
      .set('Authorization', `Bearer ${tokenDePrueba(prop2.id)}`);
    expect(resBarberia2.status).toBe(200);
    expect(resBarberia2.body.meta.total).toBe(1);
  });
});
