// Pruebas de limpiarArchivos (T8.25, RN-20, RN-27, RN-31, RN-AGE-A, D-22, D-60).
// Funcion pura probada directamente contra barberly_prueba, sin arrancar pg-boss.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { baseDatos } from '../compartido/base-datos';
import { registro } from '../compartido/registro';
import { fijarAhora, restaurarAhora } from '../compartido/reloj';
import {
  type AlmacenArchivosDePrueba,
  desinstalarAlmacenDePrueba,
  instalarAlmacenDePrueba,
} from '../pruebas/almacen-archivos';
import {
  crearCitaDePrueba,
  crearUsuarioDePrueba,
  escenarioBase,
  IDS_PRUEBA,
  idPrueba,
  limpiarBase,
} from '../pruebas/fabricas';
import { LIMITE_BARRIDO_POR_EJECUCION, limpiarArchivos } from './limpiar-archivos';

const CENTRO = IDS_PRUEBA.barberia;
const NORTE = IDS_PRUEBA.otraBarberia;
const CARLOS = IDS_PRUEBA.perfilBarbero;
const ANDRES = IDS_PRUEBA.perfilBarberoOtra;
const CORTE = IDS_PRUEBA.servicioCorte;
const CORTE_NORTE = IDS_PRUEBA.servicioOtra;
const CLIENTE = IDS_PRUEBA.cliente;
const ANA = idPrueba(107);

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;
const AHORA = new Date('2026-12-20T10:00:00-05:00');
// terminaEn exacto en el que la foto cumple 7 dias.
const LIMITE = new Date(AHORA.getTime() - 7 * DIA);

type Estado = 'PENDIENTE' | 'CONFIRMADA' | 'COMPLETADA' | 'AUSENTE' | 'CANCELADA';

let almacen: AlmacenArchivosDePrueba;
let duracionCorte: number;
let duracionCorteNorte: number;

interface OpcionesCita {
  terminaEn: Date;
  estado?: Estado;
  norte?: boolean;
  nombreCliente?: string;
  telefonoCliente?: string;
}

// Cita cuyo terminaEn es exactamente el indicado (iniciaEn = terminaEn - duracion).
async function citaTerminaEn(opciones: OpcionesCita) {
  const norte = opciones.norte === true;
  const duracion = norte ? duracionCorteNorte : duracionCorte;
  return crearCitaDePrueba({
    barberiaId: norte ? NORTE : CENTRO,
    perfilBarberoId: norte ? ANDRES : CARLOS,
    servicioId: norte ? CORTE_NORTE : CORTE,
    clienteId: opciones.nombreCliente ? null : norte ? ANA : CLIENTE,
    nombreCliente: opciones.nombreCliente,
    telefonoCliente: opciones.telefonoCliente,
    iniciaEn: new Date(opciones.terminaEn.getTime() - duracion * MINUTO),
    estado: opciones.estado ?? 'CONFIRMADA',
    anticipoVenceEn: opciones.estado === 'PENDIENTE' ? new Date(AHORA.getTime() + DIA) : null,
  });
}

const claveDe = (citaId: string, nombre = 'referencia.jpg') => `citas/${citaId}/${nombre}`;

// Cita con foto sembrada en el almacen y en la columna.
async function citaConFoto(opciones: OpcionesCita) {
  const sinFoto = await citaTerminaEn(opciones);
  const clave = claveDe(sinFoto.id);
  await almacen.sembrar(clave);
  const cita = await baseDatos.cita.update({
    where: { id: sinFoto.id },
    data: { archivoFotoReferencia: clave },
  });
  return { cita, clave };
}

const fila = (id: string) => baseDatos.cita.findUniqueOrThrow({ where: { id } });
const vecesEliminada = (clave: string) => almacen.eliminados.filter((c) => c === clave).length;

beforeEach(async () => {
  await limpiarBase();
  await escenarioBase();
  await crearUsuarioDePrueba({ id: ANA, nombre: 'Ana', correo: 'ana@barberly.test' });
  duracionCorte = (await baseDatos.servicio.findUniqueOrThrow({ where: { id: CORTE } }))
    .duracionMinutos;
  duracionCorteNorte = (await baseDatos.servicio.findUniqueOrThrow({ where: { id: CORTE_NORTE } }))
    .duracionMinutos;
  almacen = instalarAlmacenDePrueba();
  fijarAhora(AHORA);
});

afterEach(() => {
  vi.restoreAllMocks();
  restaurarAhora();
  desinstalarAlmacenDePrueba();
});

afterAll(async () => {
  await limpiarBase();
});

describe('D-60: constante del barrido', () => {
  it('LIMITE_BARRIDO_POR_EJECUCION es 500', () => {
    expect(LIMITE_BARRIDO_POR_EJECUCION).toBe(500);
  });
});

describe('RN-31, RN-20, D-60: reclamo de fotos de citas no finales vencidas', () => {
  it('terminaEn + 7 dias - 1 minuto: no borra nada', async () => {
    const { cita, clave } = await citaConFoto({
      terminaEn: new Date(LIMITE.getTime() + MINUTO),
    });

    const resultado = await limpiarArchivos();

    expect(resultado).toEqual({ vencidas: 0, huerfanas: 0, fallidas: 0, noReconocidas: 0 });
    expect((await fila(cita.id)).archivoFotoReferencia).toBe(clave);
    expect(almacen.eliminados).toEqual([]);
    expect(await almacen.listar('citas/')).toEqual([clave]);
  });

  it('terminaEn + 7 dias + 1 minuto: columna nula, estado intacto y archivo eliminado', async () => {
    const { cita, clave } = await citaConFoto({
      terminaEn: new Date(LIMITE.getTime() - MINUTO),
    });

    const resultado = await limpiarArchivos();

    expect(resultado).toEqual({ vencidas: 1, huerfanas: 0, fallidas: 0, noReconocidas: 0 });
    const despues = await fila(cita.id);
    expect(despues.archivoFotoReferencia).toBeNull();
    expect(despues.estado).toBe('CONFIRMADA');
    expect(almacen.eliminados).toEqual([clave]);
    expect(await almacen.listar('citas/')).toEqual([]);
  });

  it.each<Estado>(['PENDIENTE', 'CONFIRMADA'])(
    'RN-31: cita %s vencida pierde la foto sin cambiar de estado',
    async (estado) => {
      const { cita, clave } = await citaConFoto({
        terminaEn: new Date(LIMITE.getTime() - MINUTO),
        estado,
      });

      const resultado = await limpiarArchivos();

      expect(resultado.vencidas).toBe(1);
      const despues = await fila(cita.id);
      expect(despues.estado).toBe(estado);
      expect(despues.archivoFotoReferencia).toBeNull();
      expect(almacen.eliminados).toEqual([clave]);
    },
  );

  it('RN-AGE-A: dos ejecuciones en paralelo eliminan la foto vencida una sola vez', async () => {
    const { cita, clave } = await citaConFoto({
      terminaEn: new Date(LIMITE.getTime() - MINUTO),
    });

    const [a, b] = await Promise.all([limpiarArchivos(), limpiarArchivos()]);

    expect(a.vencidas + b.vencidas).toBe(1);
    // La ejecucion que no obtuvo el candado no hace nada.
    const vacio = { vencidas: 0, huerfanas: 0, fallidas: 0, noReconocidas: 0 };
    expect([a, b].filter((r) => JSON.stringify(r) === JSON.stringify(vacio))).toHaveLength(1);
    expect(vecesEliminada(clave)).toBe(1);
    expect((await fila(cita.id)).archivoFotoReferencia).toBeNull();
  });
});

describe('RN-31, D-60: barrido de citas/', () => {
  it('cita final con archivo aun en citas/ se borra (reintento)', async () => {
    const estados = ['COMPLETADA', 'AUSENTE', 'CANCELADA'] as const;
    for (const [i, estado] of estados.entries()) {
      const cita = await citaTerminaEn({
        terminaEn: new Date(AHORA.getTime() - (i + 1) * DIA),
        estado,
      });
      await almacen.sembrar(claveDe(cita.id, `${estado.toLowerCase()}.jpg`));
    }
    expect(await almacen.listar('citas/')).toHaveLength(3);

    const resultado = await limpiarArchivos();

    expect(resultado).toEqual({ vencidas: 0, huerfanas: 3, fallidas: 0, noReconocidas: 0 });
    expect(await almacen.listar('citas/')).toEqual([]);
  });

  it('cita inexistente: la clave se borra', async () => {
    const clave = claveDe(idPrueba(9001));
    await almacen.sembrar(clave);

    const resultado = await limpiarArchivos();

    expect(resultado.huerfanas).toBe(1);
    expect(almacen.eliminados).toEqual([clave]);
  });

  it('clave que no coincide con la columna de una cita vencida se borra', async () => {
    // No vencida: conserva su foto.
    const vigente = await citaConFoto({ terminaEn: new Date(LIMITE.getTime() + 2 * DIA) });
    // Vencida sin foto en la columna: su clave en citas/ es huerfana.
    const vencida = await citaTerminaEn({
      terminaEn: new Date(LIMITE.getTime() - DIA),
      estado: 'PENDIENTE',
    });
    const claveVieja = claveDe(vencida.id, 'vieja.jpg');
    await almacen.sembrar(claveVieja);

    const resultado = await limpiarArchivos();

    expect(resultado.huerfanas).toBe(1);
    expect(almacen.eliminados).toEqual([claveVieja]);
    expect((await fila(vigente.cita.id)).archivoFotoReferencia).toBe(vigente.clave);
    expect(await almacen.listar('citas/')).toEqual([vigente.clave]);
  });

  it('cita activa no vencida con clave distinta a la columna NO se borra', async () => {
    const activa = await citaTerminaEn({
      terminaEn: new Date(AHORA.getTime() + 2 * DIA),
      estado: 'CONFIRMADA',
    });
    const claveColumna = claveDe(activa.id, 'actual.jpg');
    const claveOtra = claveDe(activa.id, 'subida-en-curso.jpg');
    await almacen.sembrar(claveColumna);
    await almacen.sembrar(claveOtra);
    await baseDatos.cita.update({
      where: { id: activa.id },
      data: { archivoFotoReferencia: claveColumna },
    });

    const resultado = await limpiarArchivos();

    expect(resultado).toEqual({ vencidas: 0, huerfanas: 0, fallidas: 0, noReconocidas: 0 });
    expect(almacen.eliminados).toEqual([]);
    expect(await almacen.listar('citas/')).toEqual([claveColumna, claveOtra].sort());
  });

  it('claves sin id de cita reconocible no se borran y suman a noReconocidas', async () => {
    await almacen.sembrar('citas/no-es-uuid/x.jpg');
    await almacen.sembrar('citas/x.jpg');

    const resultado = await limpiarArchivos();

    expect(resultado).toEqual({ vencidas: 0, huerfanas: 0, fallidas: 0, noReconocidas: 2 });
    expect(almacen.eliminados).toEqual([]);
    expect(await almacen.listar('citas/')).toEqual(['citas/no-es-uuid/x.jpg', 'citas/x.jpg']);
  });

  it('limiteBarrido: 2 con 3 huerfanas borra 2 y la siguiente ejecucion borra 1', async () => {
    for (const n of [9101, 9102, 9103]) await almacen.sembrar(claveDe(idPrueba(n)));

    const primera = await limpiarArchivos({ limiteBarrido: 2 });
    expect(primera.huerfanas).toBe(2);
    expect(await almacen.listar('citas/')).toHaveLength(1);

    const segunda = await limpiarArchivos({ limiteBarrido: 2 });
    expect(segunda.huerfanas).toBe(1);
    expect(await almacen.listar('citas/')).toEqual([]);
  });
});

describe('RN-AGE-A, D-60: fallos al eliminar', () => {
  it('borrado que falla: columna ya nula, fallidas 1; la siguiente ejecucion lo borra sin tocar la cita', async () => {
    const { cita, clave } = await citaConFoto({
      terminaEn: new Date(LIMITE.getTime() - MINUTO),
    });
    almacen.fallarAlEliminar(true);

    const primera = await limpiarArchivos();

    expect(primera.fallidas).toBe(1);
    expect(primera.vencidas).toBe(0);
    const tras1 = await fila(cita.id);
    expect(tras1.archivoFotoReferencia).toBeNull();
    expect(await almacen.listar('citas/')).toEqual([clave]);

    almacen.fallarAlEliminar(false);
    const segunda = await limpiarArchivos();

    expect(segunda).toEqual({ vencidas: 0, huerfanas: 1, fallidas: 0, noReconocidas: 0 });
    expect(almacen.eliminados).toEqual([clave]);
    expect(await almacen.listar('citas/')).toEqual([]);
    const tras2 = await fila(cita.id);
    expect(tras2.actualizadoEn).toEqual(tras1.actualizadoEn);
    expect(tras2.estado).toBe('CONFIRMADA');
  });
});

describe('RN-27, SEG-04: registro sin datos sensibles', () => {
  it('el log solo lleva ids, codigo de error y conteos; nunca la clave ni nombre o telefono', async () => {
    const llamadas: unknown[][] = [];
    for (const nivel of ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const) {
      vi.spyOn(registro, nivel).mockImplementation(((...argumentos: unknown[]) => {
        llamadas.push(argumentos);
      }) as never);
    }
    const { cita, clave } = await citaConFoto({
      terminaEn: new Date(LIMITE.getTime() - MINUTO),
      nombreCliente: 'Cliente Secreto',
      telefonoCliente: '+593999111222',
    });
    vi.spyOn(almacen, 'eliminar').mockRejectedValue(
      Object.assign(new Error(`fallo con ${clave} de Cliente Secreto +593999111222`), {
        code: 'EACCES',
      }),
    );

    const resultado = await limpiarArchivos();

    expect(resultado.fallidas).toBeGreaterThanOrEqual(1);
    expect(llamadas.length).toBeGreaterThan(0);
    // Se serializa lo que el log recibiria, incluidos los mensajes de los errores.
    const texto = JSON.stringify(llamadas, (_clave, valor: unknown) =>
      valor instanceof Error ? { mensaje: valor.message, ...valor } : valor,
    );
    expect(texto).toContain(cita.id);
    expect(texto).toContain('EACCES');
    expect(texto).not.toContain('referencia.jpg');
    expect(texto).not.toContain(clave);
    expect(texto).not.toContain('Cliente Secreto');
    expect(texto).not.toContain('593999111222');
  });

  it('RN-27: si listar falla, el error que sale no lleva la ruta ni citas/ y el log tampoco', async () => {
    const llamadas: unknown[][] = [];
    for (const nivel of ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const) {
      vi.spyOn(registro, nivel).mockImplementation(((...argumentos: unknown[]) => {
        llamadas.push(argumentos);
      }) as never);
    }
    const ruta = `/srv/almacen/citas/${idPrueba(9201)}`;
    vi.spyOn(almacen, 'listar').mockRejectedValue(
      Object.assign(new Error(`EACCES: permission denied, scandir '${ruta}'`), {
        code: 'EACCES',
      }),
    );

    const error = await limpiarArchivos().then(
      () => null,
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(Error);
    const mensaje = (error as Error).message;
    expect(mensaje).toContain('EACCES');
    expect(mensaje).not.toContain('/srv');
    expect(mensaje).not.toContain('citas/');
    expect(mensaje).not.toContain(idPrueba(9201));
    const texto = JSON.stringify(llamadas, (_clave, valor: unknown) =>
      valor instanceof Error ? { mensaje: valor.message, ...valor } : valor,
    );
    expect(texto).not.toContain('/srv');
    expect(texto).not.toContain('citas/');
  });

  it('RN-31: cita final cuya columna aun apunta a una clave existente: el barrido la borra sin tocar la cita', async () => {
    const cita = await citaTerminaEn({
      terminaEn: new Date(AHORA.getTime() - 2 * DIA),
      estado: 'CANCELADA',
    });
    const clave = claveDe(cita.id, 'antigua.jpg');
    await almacen.sembrar(clave);
    const antes = await baseDatos.cita.update({
      where: { id: cita.id },
      data: { archivoFotoReferencia: clave },
    });

    const resultado = await limpiarArchivos();

    expect(resultado).toEqual({ vencidas: 0, huerfanas: 1, fallidas: 0, noReconocidas: 0 });
    expect(almacen.eliminados).toEqual([clave]);
    expect(await almacen.listar('citas/')).toEqual([]);
    const despues = await fila(cita.id);
    expect(despues.actualizadoEn).toEqual(antes.actualizadoEn);
    expect(despues.archivoFotoReferencia).toBe(clave);
  });
});

describe('SEG-04: aislamiento entre barberias', () => {
  it('los datos de otra barberia no interfieren: cada cita se evalua por si misma', async () => {
    const vencidaCentro = await citaConFoto({ terminaEn: new Date(LIMITE.getTime() - MINUTO) });
    const vencidaNorte = await citaConFoto({
      terminaEn: new Date(LIMITE.getTime() - MINUTO),
      norte: true,
    });
    const vigenteNorte = await citaConFoto({
      // Desplazada una duracion completa para no cruzarse con vencidaNorte (mismo barbero).
      terminaEn: new Date(LIMITE.getTime() + MINUTO + duracionCorteNorte * MINUTO),
      norte: true,
      estado: 'PENDIENTE',
    });
    const vigenteCentro = await citaConFoto({
      terminaEn: new Date(AHORA.getTime() + 3 * DIA),
    });

    const resultado = await limpiarArchivos();

    expect(resultado).toEqual({ vencidas: 2, huerfanas: 0, fallidas: 0, noReconocidas: 0 });
    expect((await fila(vencidaCentro.cita.id)).archivoFotoReferencia).toBeNull();
    expect((await fila(vencidaNorte.cita.id)).archivoFotoReferencia).toBeNull();
    expect((await fila(vigenteNorte.cita.id)).archivoFotoReferencia).toBe(vigenteNorte.clave);
    expect((await fila(vigenteCentro.cita.id)).archivoFotoReferencia).toBe(vigenteCentro.clave);
    expect(await almacen.listar('citas/')).toEqual(
      [vigenteCentro.clave, vigenteNorte.clave].sort(),
    );
  });
});
