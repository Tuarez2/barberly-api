// Pruebas de la semilla de demostración (chore/semilla-demo): guardia de entorno, conteos,
// restricciones de BD, citas hoy/pasadas/futuras, clientes inactivos (D-69), vinculación Firebase,
// rotación y fallback de imágenes locales, y limpieza de AlmacenLocal.
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import request from 'supertest';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';

import { sembrarDemo, verificarEntornoDemo } from '../../prisma/semilla-demo';
import { app } from '../app';
import {
  AlmacenLocal,
  fijarAlmacenArchivos,
  restaurarAlmacenArchivos,
} from '../compartido/almacen-archivos';
import { baseDatos } from '../compartido/base-datos';
import { ESTILOS_CORTE, VERSION_TERMINOS_VIGENTE } from '../compartido/contrato';
import { AlmacenArchivosDePrueba } from './almacen-archivos';
import { crearSesionDePrueba } from './fabricas';

// Lunes 2026-12-07 10:30 America/Guayaquil (15:30 UTC): dentro de jornada de todas las barberías.
const LUNES_EN_JORNADA = new Date('2026-12-07T15:30:00.000Z');
// Domingo 2026-12-06 07:15 America/Guayaquil (12:15 UTC): antes de apertura en domingo.
const DOMINGO_ANTES_APERTURA = new Date('2026-12-06T12:15:00.000Z');

// La semilla solo usa fotos reales del portafolio (no genera recuadros, A12). Las fotos locales de
// prisma/semilla-imagenes no se versionan, asi que las pruebas crean su propia carpeta temporal.
async function jpgDePrueba() {
  return sharp({
    create: { width: 32, height: 32, channels: 3, background: { r: 20, g: 30, b: 40 } },
  })
    .jpeg()
    .toBuffer();
}

async function carpetaConPortafolio(): Promise<string> {
  const carpeta = await mkdtemp(join(tmpdir(), 'barberly-semilla-fotos-'));
  const jpg = await jpgDePrueba();
  for (const estilo of ESTILOS_CORTE) {
    await mkdir(join(carpeta, 'portafolio', estilo.codigo), { recursive: true });
    await writeFile(join(carpeta, 'portafolio', estilo.codigo, '01.jpg'), jpg);
  }
  return carpeta;
}

describe('Semilla de demostración (chore/semilla-demo)', () => {
  afterEach(() => {
    restaurarAlmacenArchivos();
  });

  it('verificarEntornoDemo rechaza producción y hosts no locales', () => {
    expect(() =>
      verificarEntornoDemo('production', 'postgresql://user:pass@localhost:5432/barberly'),
    ).toThrow(/producción/i);
    expect(() =>
      verificarEntornoDemo('development', 'postgresql://user:pass@db.remota.com:5432/barberly'),
    ).toThrow(/localhost|127\.0\.0\.1/);
    expect(() =>
      verificarEntornoDemo('development', 'postgresql://user:pass@localhost:5432/barberly'),
    ).not.toThrow();
    expect(() =>
      verificarEntornoDemo('test', 'postgresql://user:pass@127.0.0.1:5432/barberly_prueba'),
    ).not.toThrow();
  });

  it('siembra 5 barberías, servicios, barberos, portafolios, citas, pagos, reseñas, inactivos y cuentas vinculadas', async () => {
    const almacen = new AlmacenArchivosDePrueba();
    fijarAlmacenArchivos(almacen);
    const carpetaImagenes = await carpetaConPortafolio();
    onTestFinished(() => rm(carpetaImagenes, { recursive: true, force: true }));

    const resultado = await sembrarDemo({
      tamanoImagen: 64,
      carpetaImagenes,
      ahora: LUNES_EN_JORNADA,
      correosPropietarios: ['dueno.real@correo.com', 'dueno2.real@correo.com'],
      correosBarberos: ['dueno.real@correo.com', 'barbero.real@correo.com'],
      correosClientes: ['cliente.real@correo.com', 'cliente2.real@correo.com'],
      silencioso: true,
    });

    // 5 barberías: 4 publicadas y 1 sin publicar (Cuenca)
    expect(resultado.conteos.barberias).toBe(5);
    expect(resultado.conteos.barberiasPublicadas).toBe(4);
    expect(resultado.citaEnCursoCreada).toBe(true);

    const barberias = await baseDatos.barberia.findMany({ orderBy: { nombre: 'asc' } });
    expect(barberias).toHaveLength(5);
    expect(barberias.filter((b) => !b.publicada)).toHaveLength(1);
    expect(barberias.every((b) => b.archivoPortada?.startsWith(`barberias/${b.id}/portada-`))).toBe(
      true,
    );

    // Servicios (4 a 6 por barbería)
    const conteoServicios = await baseDatos.servicio.groupBy({
      by: ['barberiaId'],
      _count: { _all: true },
    });
    for (const fila of conteoServicios) {
      expect(fila._count._all).toBeGreaterThanOrEqual(4);
      expect(fila._count._all).toBeLessThanOrEqual(7);
    }

    // Barberos (1 inactivo con portafolio + activos + 2 barberos vinculados)
    expect(resultado.conteos.barberosInactivos).toBe(1);
    expect(resultado.conteos.barberosActivos).toBeGreaterThanOrEqual(14);
    expect(resultado.conteos.fotosPortafolio).toBeGreaterThanOrEqual(90);

    // Citas en todos los estados, sin cuenta y con notas; sin ConsultaEstilo, UsoPruebatelo ni foto de referencia
    const { citasPorEstado } = resultado.conteos;
    expect(citasPorEstado.COMPLETADA).toBeGreaterThanOrEqual(35);
    expect(citasPorEstado.CONFIRMADA).toBeGreaterThanOrEqual(5);
    expect(citasPorEstado.PENDIENTE).toBeGreaterThanOrEqual(5);
    expect(citasPorEstado.CANCELADA).toBeGreaterThanOrEqual(4);
    expect(citasPorEstado.AUSENTE).toBeGreaterThanOrEqual(4);
    expect(resultado.conteos.pagos).toBe(citasPorEstado.COMPLETADA);

    const [
      citasSinCuenta,
      citasConNotas,
      citasConFotoRef,
      consultasEstilo,
      usosPruebatelo,
      usuariosSinTerminos,
      notifsLeidas,
      notifsNoLeidas,
    ] = await Promise.all([
      baseDatos.cita.count({ where: { clienteId: null, nombreCliente: { not: null } } }),
      baseDatos.cita.count({ where: { notas: { not: null } } }),
      baseDatos.cita.count({ where: { archivoFotoReferencia: { not: null } } }),
      baseDatos.consultaEstilo.count(),
      baseDatos.usoPruebatelo.count(),
      baseDatos.usuario.count({
        where: {
          OR: [
            { versionTerminos: { not: VERSION_TERMINOS_VIGENTE } },
            { terminosAceptadosEn: null },
          ],
        },
      }),
      baseDatos.notificacion.count({ where: { leidaEn: { not: null } } }),
      baseDatos.notificacion.count({ where: { leidaEn: null } }),
    ]);
    expect(citasSinCuenta).toBeGreaterThanOrEqual(4);
    expect(citasConNotas).toBeGreaterThanOrEqual(5);
    expect(citasConFotoRef).toBe(0);
    expect(consultasEstilo).toBe(0);
    expect(usosPruebatelo).toBe(0);
    expect(usuariosSinTerminos).toBe(0);
    expect(notifsLeidas).toBeGreaterThanOrEqual(2);
    expect(notifsNoLeidas).toBeGreaterThanOrEqual(3);

    // Reseñas, reporte, bloqueos, lista de espera, favoritos e imágenes en almacén
    expect(resultado.conteos.resenas).toBeGreaterThanOrEqual(20);
    const resenasSembradas = await baseDatos.resena.findMany({ select: { comentario: true } });
    const comentarios = resenasSembradas.map((r) => r.comentario).filter(Boolean);
    expect(new Set(comentarios).size).toBe(comentarios.length);
    expect(resultado.conteos.reportesResena).toBe(1);
    expect(resultado.conteos.bloqueos).toBe(2);
    expect(resultado.conteos.listaEspera).toBe(4);
    expect(resultado.conteos.favoritos).toBe(10);
    expect(almacen.guardados.length).toBeGreaterThanOrEqual(
      5 +
        resultado.conteos.barberosActivos +
        resultado.conteos.barberosInactivos +
        resultado.conteos.fotosPortafolio,
    );

    // Vinculación Firebase: 2 clientes + 2 propietarios + 2 barberos = 6 entradas.
    // dueno.real quedó como PROPIETARIO en Guayaquil y BARBERO en Manta (distinta barbería).
    expect(resultado.cuentasVinculadas).toHaveLength(6);
    const duenoReal = await baseDatos.usuario.findUniqueOrThrow({
      where: { correo: 'dueno.real@correo.com' },
      include: { membresias: true },
    });
    expect(duenoReal.firebaseUid).toBeNull();
    expect(duenoReal.claveHash).toBeNull();
    expect(duenoReal.nombre).not.toMatch(/Propietario|Barbero/i);
    expect(duenoReal.membresias).toHaveLength(2);
    const barberoReal = await baseDatos.usuario.findUniqueOrThrow({
      where: { correo: 'barbero.real@correo.com' },
    });
    expect(barberoReal.nombre).not.toMatch(/Propietario|Barbero/i);
    expect(new Set(duenoReal.membresias.map((m) => m.barberiaId)).size).toBe(2);

    // SEMILLA_CORREOS_CLIENTES: el primer cliente real reemplaza a cliente1 y hereda citas pasadas,
    // citas próximas, reseñas y favoritos, sin clave propia ni firebaseUid.
    const clienteReal = await baseDatos.usuario.findUniqueOrThrow({
      where: { correo: 'cliente.real@correo.com' },
      include: { citas: true, resenas: true, favoritos: true },
    });
    expect(clienteReal.firebaseUid).toBeNull();
    expect(clienteReal.claveHash).toBeNull();
    expect(clienteReal.citas.some((c) => c.estado === 'COMPLETADA')).toBe(true);
    expect(
      clienteReal.citas.some(
        (c) =>
          (c.estado === 'PENDIENTE' || c.estado === 'CONFIRMADA') && c.iniciaEn > LUNES_EN_JORNADA,
      ),
    ).toBe(true);
    expect(clienteReal.resenas.length).toBeGreaterThanOrEqual(1);
    expect(clienteReal.favoritos.length).toBeGreaterThanOrEqual(1);

    // Clientes que no vuelven (D-69) detectados por el endpoint real en Guayaquil
    const guayaquil = barberias.find((b) => b.nombre === 'Fades del Malecón')!;
    const propietario1 = await baseDatos.usuario.findUniqueOrThrow({
      where: { correo: 'propietario1@barberly.test' },
    });
    const sesion = await crearSesionDePrueba({ usuarioId: propietario1.id });
    const resInactivos = await request(app)
      .get(`/api/v1/barberias/${guayaquil.id}/clientes/inactivos`)
      .set('Authorization', `Bearer ${sesion.tokenAcceso}`);
    expect(resInactivos.status).toBe(200);
    expect((resInactivos.body.datos as unknown[]).length).toBeGreaterThanOrEqual(3);
  }, 30_000);

  it('omite la cita en curso con aviso fuera de horario (domingo temprano), rota imágenes locales con fallback y limpia AlmacenLocal', async () => {
    const carpetaTemp = await mkdtemp(join(tmpdir(), 'barberly-semilla-demo-'));
    const carpetaImagenes = join(carpetaTemp, 'imagenes');
    const carpetaAlmacen = join(carpetaTemp, 'almacen');

    try {
      await mkdir(join(carpetaImagenes, 'portadas'), { recursive: true });
      await mkdir(join(carpetaImagenes, 'portafolio', 'fade'), { recursive: true });

      const jpgValido = await jpgDePrueba();

      await writeFile(join(carpetaImagenes, 'portadas', '01-local.jpg'), jpgValido);
      await writeFile(join(carpetaImagenes, 'portadas', 'ignorar.txt'), 'no es imagen');
      // Archivo corrupto con extensión .jpg para probar el aviso y fallback sin abortar
      await writeFile(join(carpetaImagenes, 'portafolio', 'fade', 'corrupta.jpg'), 'no-es-jpeg');

      const almacenLocal = new AlmacenLocal(carpetaAlmacen);
      await almacenLocal.guardar('barberias/huerfana/portada-vieja.jpg', jpgValido);
      fijarAlmacenArchivos(almacenLocal);

      const resultado = await sembrarDemo({
        tamanoImagen: 64,
        carpetaImagenes,
        ahora: DOMINGO_ANTES_APERTURA,
        silencioso: true,
      });

      // Fuera de horario: cita en curso omitida con aviso claro
      expect(resultado.citaEnCursoCreada).toBe(false);
      expect(resultado.avisos.some((a) => a.includes('Cita "en curso" omitida'))).toBe(true);
      // Archivo corrupto generó aviso sin abortar, y sin fotos válidas no se siembran recuadros (A12)
      expect(resultado.avisos.some((a) => a.includes('corrupta.jpg'))).toBe(true);
      expect(resultado.conteos.fotosPortafolio).toBe(0);
      // El almacén local fue limpiado antes de sembrar (la huérfana ya no existe)
      const clavesFinales = await almacenLocal.listar('');
      expect(clavesFinales).not.toContain('barberias/huerfana/portada-vieja.jpg');
      expect(clavesFinales.some((clave) => clave.includes('/portafolio-'))).toBe(false);
      expect(clavesFinales.some((clave) => clave.startsWith('barberias/'))).toBe(true);
    } finally {
      await rm(carpetaTemp, { recursive: true, force: true });
    }
  }, 30_000);
});
