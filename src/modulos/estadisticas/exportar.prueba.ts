// T6.9 (E5.C, EST-08, HU-EST-03, RN-EST-D, D-85): GET /barberias/:id/estadisticas/exportar.
// - Mismos valores que /estadisticas y /demanda; solo agregados (ni nombres de clientes ni teléfonos).
// - BOM UTF-8, `seccion,concepto,valor` y fórmulas neutralizadas con un apóstrofo.
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../../app';
import { baseDatos } from '../../compartido/base-datos';
import {
  esquemaRespuestaDemandaEstadisticas,
  esquemaRespuestaEstadisticas,
} from '../../compartido/contrato';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import { crearCitaDePrueba, escenarioBase, IDS_PRUEBA, limpiarBase } from '../../pruebas/fabricas';
import { tokenDePrueba } from '../../pruebas/sesiones';

const AHORA = new Date('2026-12-16T17:00:00.000Z');
const BARBERIA = IDS_PRUEBA.barberia;
const base = `/api/v1/barberias/${BARBERIA}/estadisticas`;
const auth = (usuarioId: string) => ({ Authorization: `Bearer ${tokenDePrueba(usuarioId)}` });
const local = (fecha: string, hora: string) => new Date(`${fecha}T${hora}:00.000-05:00`);
const NOMBRE_PELIGROSO = '=HYPERLINK("http://x.test","y")';

async function citaPagada(fecha: string, monto: string) {
  const cita = await crearCitaDePrueba({
    barberiaId: BARBERIA,
    perfilBarberoId: IDS_PRUEBA.perfilBarbero,
    servicioId: IDS_PRUEBA.servicioCorte,
    clienteId: null,
    nombreCliente: 'Pedro Reservado',
    telefonoCliente: '+593991234567',
    iniciaEn: local(fecha, '10:00'),
    estado: 'COMPLETADA',
  });
  await baseDatos.pago.create({
    data: {
      citaId: cita.id,
      barberiaId: BARBERIA,
      tipo: 'FINAL',
      metodo: 'EFECTIVO',
      monto,
      estado: 'APROBADO',
    },
  });
}

// Parser mínimo de CSV RFC 4180 (comillas dobles), solo para la prueba.
function filasCsv(texto: string): string[][] {
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = '';
  let entreComillas = false;
  for (let i = 0; i < texto.length; i++) {
    const caracter = texto[i];
    if (entreComillas) {
      if (caracter === '"' && texto[i + 1] === '"') {
        celda += '"';
        i++;
      } else if (caracter === '"') entreComillas = false;
      else celda += caracter;
    } else if (caracter === '"') entreComillas = true;
    else if (caracter === ',') {
      fila.push(celda);
      celda = '';
    } else if (caracter === '\r' && texto[i + 1] === '\n') {
      fila.push(celda);
      filas.push(fila);
      fila = [];
      celda = '';
      i++;
    } else celda += caracter;
  }
  if (celda !== '' || fila.length > 0) filas.push([...fila, celda]);
  return filas;
}

const valor = (filas: string[][], seccion: string, concepto: string) =>
  filas.find((fila) => fila[0] === seccion && fila[1] === concepto)?.[2];

beforeEach(async () => {
  fijarAhora(AHORA);
  await limpiarBase();
  await escenarioBase();
  await baseDatos.membresia.updateMany({ data: { creadoEn: new Date('2026-01-01T00:00:00Z') } });
});

afterEach(() => {
  restaurarAhora();
});

describe('HU-EST-03, RN-EST-D (T6.9): exportar CSV', () => {
  it('BOM, cabecera, mismos valores que el panel y fórmulas neutralizadas', async () => {
    await baseDatos.perfilBarbero.update({
      where: { id: IDS_PRUEBA.perfilBarbero },
      data: { nombreVisible: NOMBRE_PELIGROSO },
    });
    await baseDatos.servicio.update({
      where: { id: IDS_PRUEBA.servicioCorte },
      data: { nombre: '+Corte, "premium"' },
    });
    await citaPagada('2026-12-02', '8.00');
    await citaPagada('2026-11-05', '10.00');

    const respuesta = await request(app)
      .get(`${base}/exportar`)
      .query({ periodo: 'mes' })
      .set(auth(IDS_PRUEBA.propietario));

    expect(respuesta.status).toBe(200);
    expect(respuesta.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(respuesta.headers['content-disposition']).toBe(
      'attachment; filename="estadisticas-2026-12-01-2026-12-16.csv"',
    );
    expect(respuesta.headers['cache-control']).toBe('no-store');
    const texto = respuesta.text;
    expect(texto.charCodeAt(0)).toBe(0xfeff);
    expect(texto.slice(1).startsWith('seccion,concepto,valor\r\n')).toBe(true);

    // Celda con fórmula: apóstrofo delante; todo texto entre comillas RFC 4180; el dinero sin ellas.
    expect(texto).toContain(
      `"ingresos_por_barbero","'=HYPERLINK(""http://x.test"",""y"")",8.00\r\n`,
    );
    expect(texto).toContain(`"servicios_mas_ingresos","'+Corte, ""premium""",8.00\r\n`);
    // RN-EST-D: solo agregados.
    expect(texto).not.toContain('Pedro');
    expect(texto).not.toContain('991234567');

    const filas = filasCsv(texto.slice(1));
    const estadisticas = esquemaRespuestaEstadisticas.parse(
      (await request(app).get(base).query({ periodo: 'mes' }).set(auth(IDS_PRUEBA.propietario)))
        .body,
    ).datos;
    const demanda = esquemaRespuestaDemandaEstadisticas.parse(
      (
        await request(app)
          .get(`${base}/demanda`)
          .query({ periodo: 'mes' })
          .set(auth(IDS_PRUEBA.propietario))
      ).body,
    ).datos;

    expect(valor(filas, 'periodo', 'desde')).toBe('2026-12-01');
    expect(valor(filas, 'periodo', 'barbero')).toBe('Todos');
    expect(valor(filas, 'tarjetas', 'ingresos_actual')).toBe(estadisticas.tarjetas.ingresos.actual);
    expect(valor(filas, 'tarjetas', 'ingresos_anterior')).toBe('10.00');
    expect(valor(filas, 'tarjetas', 'ingresos_variacion')).toBe(
      String(estadisticas.tarjetas.ingresos.variacion),
    );
    expect(valor(filas, 'tarjetas', 'ocupacion_variacion')).toBe('');
    expect(valor(filas, 'ingresos_por_dia', '2026-12-02')).toBe('8.00');
    expect(valor(filas, 'ingresos_por_metodo', 'EFECTIVO')).toBe('8.00');
    expect(valor(filas, 'ocupacion', 'total')).toBe(String(demanda.ocupacion.total));
    expect(valor(filas, 'cancelaciones', 'total')).toBe(String(demanda.cancelaciones.total));
    expect(valor(filas, 'clientes', 'nuevos')).toBe(String(demanda.clientes.nuevos));
    expect(valor(filas, 'asesor', 'consultas')).toBe('0');
    // El valor negativo es número, no texto: no lleva apóstrofo.
    expect(valor(filas, 'tarjetas', 'ingresos_variacion')).toBe('-20');
  });

  it("RN-EST-D: con ';' como separador (Excel en español) ningún texto queda partido en una fórmula", async () => {
    await baseDatos.perfilBarbero.update({
      where: { id: IDS_PRUEBA.perfilBarbero },
      data: { nombreVisible: 'x;=1+1' },
    });
    await baseDatos.servicio.update({
      where: { id: IDS_PRUEBA.servicioCorte },
      data: { nombre: ' ＝SUMA(1)' },
    });
    await citaPagada('2026-12-02', '8.00');

    const texto = (
      await request(app)
        .get(`${base}/exportar`)
        .query({ periodo: 'mes' })
        .set(auth(IDS_PRUEBA.propietario))
    ).text;

    expect(texto).toContain(`"ingresos_por_barbero","x;=1+1",8.00\r\n`);
    expect(texto).toContain(`"servicios_mas_ingresos","' ＝SUMA(1)",8.00\r\n`);
    // Toda celda de texto va entre comillas: partida por ';', ningún trozo arranca una celda nueva.
    for (const fila of filasCsv(texto.slice(1)).slice(1)) {
      expect(fila).toHaveLength(3);
    }
    for (const linea of texto.slice(1).split('\r\n').slice(1)) {
      if (linea === '') continue;
      expect(linea.startsWith('"')).toBe(true);
    }
  });

  it('otra barbería → 404, barbero → 403, sin token → 401, rango inválido → 422', async () => {
    const pedir = (usuarioId: string, consulta: Record<string, string> = { periodo: 'mes' }) =>
      request(app).get(`${base}/exportar`).query(consulta).set(auth(usuarioId));
    expect((await pedir(IDS_PRUEBA.propietarioOtra)).status).toBe(404);
    expect((await pedir(IDS_PRUEBA.barbero)).status).toBe(403);
    expect((await request(app).get(`${base}/exportar`)).status).toBe(401);
    expect(
      (await pedir(IDS_PRUEBA.propietario, { periodo: 'rango', desde: '2026-12-10' })).status,
    ).toBe(422);
  });
});
