// Doble de ProveedorAsesorEstilo, imagenes de prueba y fabrica de ConsultaEstilo (T5.3, §8.7,
// docs/especificaciones/asesor.md). Nunca llama a Gemini: delega en ProveedorSimulado o responde lo
// que la prueba le pida. Se instala con el mismo patron de EnvioNotificaciones.
//
// Contrato esperado en src/compartido/proveedores-ia/ (lo crea asesor-ia):
//   src/compartido/proveedores-ia/proveedor.ts
//     interface ServicioCatalogoAsesor { id: string; nombre: string; descripcion?: string; etiquetasEstilo?: string }
//     interface EntradaAsesorEstilo { imagen: Buffer; tipoMime: 'image/jpeg' | 'image/png'; catalogo: ServicioCatalogoAsesor[] }
//     interface RasgosAsesorEstilo { formaRostro: string; tipoCabello: string; largoCabello: string; notas?: string }
//     interface SalidaAsesorEstilo { imagenUtil: boolean; rasgos: RasgosAsesorEstilo; recomendaciones: { servicioId: string; motivo: string }[] }
//     interface ProveedorAsesorEstilo { analizar(entrada: EntradaAsesorEstilo): Promise<SalidaAsesorEstilo> }
//     proveedorAsesorEstilo(), fijarProveedorAsesorEstilo(proveedor), restaurarProveedorAsesorEstilo()
//   src/compartido/proveedores-ia/proveedor-simulado.ts
//     class ProveedorSimulado implements ProveedorAsesorEstilo (determinista: imagenUtil true y los
//     primeros servicios del catalogo, hasta 3)
//   src/compartido/configuracion.ts: IA_LIMITE_ANALISIS_MENSUAL (5) e IA_TIEMPO_MAXIMO_MS (15000), leidos en
//   cada consulta para que las pruebas puedan cambiarlos en caliente.
//
// Pruebatelo (T5.7, IA-10, D-36), ademas:
//   ProveedorAsesorEstilo.generarPruebatelo({ imagen: Buffer, tipoMime, servicio: ServicioCatalogoAsesor })
//     → Promise<{ imagen: Buffer; tipoMime: 'image/jpeg' | 'image/png' }>
//   ProveedorSimulado.generarPruebatelo: imagen fija determinista (no la foto recibida).
//   configuracion.IA_LIMITE_PRUEBATELO_MENSUAL (2), leido en cada solicitud.
//   Modelo Prisma UsoPruebatelo (baseDatos.usoPruebatelo): id, usuarioId, barberiaId, servicioId,
//   creadoEn, actualizadoEn.
import { crc32, deflateSync } from 'node:zlib';

import { baseDatos } from '../compartido/base-datos';
import { reiniciarLimites } from '../compartido/limites';
import {
  type EntradaAsesorEstilo,
  type EntradaAsesorEstilos,
  type EntradaPruebatelo,
  type EstiloPedido,
  fijarProveedorAsesorEstilo,
  type ProveedorAsesorEstilo,
  restaurarProveedorAsesorEstilo,
  type SalidaAsesorEstilo,
  type SalidaAsesorEstilos,
  type SalidaPruebatelo,
} from '../compartido/proveedores-ia/proveedor';
import { ProveedorSimulado } from '../compartido/proveedores-ia/proveedor-simulado';
import {
  crearBarberiaDePrueba,
  crearBarberoDePrueba,
  crearUsuarioDePrueba,
  idPrueba,
  IDS_PRUEBA,
} from './fabricas';

// ---------------------------------------------------------------------------------------------
// Imagenes. El relleno repite MARCA_ROSTRO para poder buscar su contenido en logs, base y disco.

export const MARCA_ROSTRO = 'ROSTRO-PRIVADO-b4rb3rly-7f3a9c';
// Marca de la imagen que "genera" el doble en generarPruebatelo (RN-IA-B).
export const MARCA_GENERADA = 'PRUEBATELO-GENERADA-b4rb3rly-2e81d5';
export const UN_MB = 1024 * 1024;
export const CINCO_MB = 5 * UN_MB;

// JPEG real de 8x8 (Pillow, calidad 80).
const JPEG_BASE = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDiKKKK8A9o/9k=',
  'base64',
);
const COM_MAXIMO = 0xffff + 2; // FF FE + longitud (2 bytes) + 65533 de datos

const relleno = (bytes: number, marca: string = MARCA_ROSTRO) =>
  Buffer.alloc(bytes, marca, 'latin1');

// JPEG valido de exactamente `bytes`: segmentos de comentario (COM) con la marca tras el SOI.
export function jpegDePrueba(bytes = 4096): Buffer {
  let resto = bytes - JPEG_BASE.length;
  if (resto < 4)
    throw new Error(`Un JPEG de prueba necesita al menos ${JPEG_BASE.length + 4} bytes`);
  const segmentos: Buffer[] = [];
  while (resto > 0) {
    let total = Math.min(resto, COM_MAXIMO);
    if (resto - total > 0 && resto - total < 4) total -= 4;
    const cabecera = Buffer.from([0xff, 0xfe, 0, 0]);
    cabecera.writeUInt16BE(total - 2, 2);
    segmentos.push(cabecera, relleno(total - 4));
    resto -= total;
  }
  return Buffer.concat([JPEG_BASE.subarray(0, 2), ...segmentos, JPEG_BASE.subarray(2)]);
}

function trozoPng(tipo: string, datos: Buffer): Buffer {
  const longitud = Buffer.alloc(4);
  longitud.writeUInt32BE(datos.length);
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'latin1'), datos]);
  const control = Buffer.alloc(4);
  control.writeUInt32BE(crc32(cuerpo) >>> 0);
  return Buffer.concat([longitud, cuerpo, control]);
}

// PNG valido de 1x1 de exactamente `bytes`: un trozo privado y auxiliar (prVt) con la marca.
export function pngDePrueba(bytes = 4096, marca: string = MARCA_ROSTRO): Buffer {
  const firma = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(1, 0);
  cabecera.writeUInt32BE(1, 4);
  cabecera.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB, sin entrelazado
  const ihdr = trozoPng('IHDR', cabecera);
  const idat = trozoPng('IDAT', deflateSync(Buffer.from([0, 120, 80, 40])));
  const iend = trozoPng('IEND', Buffer.alloc(0));
  const datosRelleno = bytes - (firma.length + ihdr.length + idat.length + iend.length + 12);
  if (datosRelleno < 0) throw new Error('Tamano de PNG de prueba demasiado pequeno');
  return Buffer.concat([firma, ihdr, trozoPng('prVt', relleno(datosRelleno, marca)), idat, iend]);
}

// GIF de 1x1 seguido de la marca.
export function gifDePrueba(): Buffer {
  return Buffer.concat([
    Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'),
    relleno(2048),
  ]);
}

// La imagen "generada" por el doble en generarPruebatelo: PNG con MARCA_GENERADA.
export function imagenGeneradaDePrueba(bytes = 32 * 1024): Buffer {
  return pngDePrueba(bytes, MARCA_GENERADA);
}

// PDF (se envia con nombre .jpg y tipo image/jpeg para probar la verificacion por contenido).
export function pdfDePrueba(): Buffer {
  return Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% ', 'latin1'),
    relleno(2048),
    Buffer.from('\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1'),
  ]);
}

// ---------------------------------------------------------------------------------------------
// Salidas del proveedor

export const RASGOS_PRUEBA = {
  formaRostro: 'ovalado',
  tipoCabello: 'liso',
  largoCabello: 'corto',
  notas: 'Frente amplia y cejas marcadas',
} as const;

export const motivoDePrueba = (indice: number) => `Encaja con tu rostro ovalado (${indice + 1})`;

export function salidaDePrueba(
  servicioIds: string[],
  cambios: Partial<SalidaAsesorEstilo> = {},
): SalidaAsesorEstilo {
  return {
    imagenUtil: true,
    rasgos: { ...RASGOS_PRUEBA },
    recomendaciones: servicioIds.map((servicioId, indice) => ({
      servicioId,
      motivo: motivoDePrueba(indice),
    })),
    ...cambios,
  };
}

export function salidaEstilosDePrueba(
  codigos: string[],
  cambios: Partial<SalidaAsesorEstilos> = {},
): SalidaAsesorEstilos {
  return {
    imagenUtil: true,
    rasgos: { ...RASGOS_PRUEBA },
    recomendaciones: codigos.map((codigoEstilo, indice) => ({
      codigoEstilo,
      motivo: motivoDePrueba(indice),
    })),
    ...cambios,
  };
}

// ---------------------------------------------------------------------------------------------
// Doble

// imagen y tipoMime son los de la foto de frente; fotos trae todas con su rol (D-76).
export interface LlamadaFoto {
  rol: string;
  imagen: Buffer;
  tipoMime: string;
}

export interface LlamadaAsesor {
  imagen: Buffer;
  tipoMime: string;
  fotos: LlamadaFoto[];
  catalogo: EntradaAsesorEstilo['catalogo'];
}

export interface LlamadaAsesorEstilos {
  imagen: Buffer;
  tipoMime: string;
  fotos: LlamadaFoto[];
  estilos: EstiloPedido[];
}

export interface LlamadaPruebatelo {
  imagen: Buffer;
  tipoMime: string;
  estilo: EstiloPedido;
  tipoCabello: EntradaPruebatelo['tipoCabello'];
}

// Copias: el servicio pone a ceros los buffers originales al terminar (RN-27).
function copiarFotos(fotos: EntradaAsesorEstilo['fotos']) {
  const copias = fotos.map((foto) => ({
    rol: foto.rol,
    imagen: Buffer.from(foto.imagen),
    tipoMime: foto.tipoMime,
  }));
  const frente = copias[0];
  return {
    imagen: frente?.imagen ?? Buffer.alloc(0),
    tipoMime: frente?.tipoMime ?? '',
    fotos: copias,
  };
}

type Comportamiento =
  | { tipo: 'simulado' }
  | { tipo: 'salida'; salida: unknown }
  | { tipo: 'rechazo'; mensaje: string }
  | { tipo: 'excepcion'; mensaje: string }
  | { tipo: 'colgado' };

const PAUSA_MS = 10;
const ESPERA_MAXIMA_MS = 3_000;
const dormir = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

class ProveedorAsesorDePrueba implements ProveedorAsesorEstilo {
  readonly llamadas: LlamadaAsesor[] = [];
  readonly llamadasEstilos: LlamadaAsesorEstilos[] = [];
  readonly llamadasPruebatelo: LlamadaPruebatelo[] = [];
  private comportamiento: Comportamiento = { tipo: 'simulado' };
  private comportamientoPruebatelo: Comportamiento = { tipo: 'simulado' };
  private pausa: Promise<void> | null = null;
  private soltarPausa: (() => void) | null = null;
  private readonly simulado = new ProveedorSimulado();

  // No es async: 'excepcion' lanza antes de devolver la promesa.
  analizar(entrada: EntradaAsesorEstilo): Promise<SalidaAsesorEstilo> {
    this.llamadas.push({
      ...copiarFotos(entrada.fotos),
      catalogo: structuredClone(entrada.catalogo),
    });
    const comportamiento = this.comportamiento;
    if (comportamiento.tipo === 'excepcion') throw new Error(comportamiento.mensaje);
    const resultado = (): Promise<SalidaAsesorEstilo> => {
      switch (comportamiento.tipo) {
        case 'simulado':
          return this.simulado.analizar(entrada);
        case 'salida':
          return Promise.resolve(structuredClone(comportamiento.salida) as SalidaAsesorEstilo);
        case 'rechazo':
          return Promise.reject(new Error(comportamiento.mensaje));
        case 'colgado':
          return new Promise<SalidaAsesorEstilo>(() => undefined);
      }
    };
    return this.pausa ? this.pausa.then(resultado) : resultado();
  }

  analizarEstilos(entrada: EntradaAsesorEstilos): Promise<SalidaAsesorEstilos> {
    this.llamadasEstilos.push({
      ...copiarFotos(entrada.fotos),
      estilos: entrada.estilos.map((estilo) => ({ ...estilo })),
    });
    const comportamiento = this.comportamiento;
    if (comportamiento.tipo === 'excepcion') throw new Error(comportamiento.mensaje);
    const resultado = (): Promise<SalidaAsesorEstilos> => {
      switch (comportamiento.tipo) {
        case 'simulado':
          return this.simulado.analizarEstilos(entrada);
        case 'salida':
          return Promise.resolve(structuredClone(comportamiento.salida) as SalidaAsesorEstilos);
        case 'rechazo':
          return Promise.reject(new Error(comportamiento.mensaje));
        case 'colgado':
          return new Promise<SalidaAsesorEstilos>(() => undefined);
      }
    };
    return this.pausa ? this.pausa.then(resultado) : resultado();
  }

  // Pruebatelo (D-36, D-50): por defecto delega en ProveedorSimulado.generarPruebatelo.
  generarPruebatelo(entrada: EntradaPruebatelo): Promise<SalidaPruebatelo> {
    this.llamadasPruebatelo.push({
      imagen: Buffer.from(entrada.imagen),
      tipoMime: entrada.tipoMime,
      estilo: { ...entrada.estilo },
      tipoCabello: entrada.tipoCabello,
    });
    const comportamiento = this.comportamientoPruebatelo;
    if (comportamiento.tipo === 'excepcion') throw new Error(comportamiento.mensaje);
    const resultado = (): Promise<SalidaPruebatelo> => {
      switch (comportamiento.tipo) {
        case 'simulado':
          return this.simulado.generarPruebatelo();
        case 'salida': {
          const salida = comportamiento.salida as SalidaPruebatelo;
          return Promise.resolve(
            Buffer.isBuffer(salida.imagen)
              ? { ...salida, imagen: Buffer.from(salida.imagen) }
              : (structuredClone(salida) as SalidaPruebatelo),
          );
        }
        case 'rechazo':
          return Promise.reject(new Error(comportamiento.mensaje));
        case 'colgado':
          return new Promise<SalidaPruebatelo>(() => undefined);
      }
    };
    return this.pausa ? this.pausa.then(resultado) : resultado();
  }

  // generarPruebatelo devuelve tal cual lo que se le pase (por defecto, imagenGeneradaDePrueba()).
  responderPruebatelo(
    salida: unknown = { imagen: imagenGeneradaDePrueba(), tipoMime: 'image/png' },
  ): void {
    this.comportamientoPruebatelo = { tipo: 'salida', salida };
  }

  fallarPruebatelo(
    fallo: 'rechazo' | 'excepcion',
    mensaje = 'Modelo de imagen simulado caido',
  ): void {
    this.comportamientoPruebatelo = { tipo: fallo, mensaje };
  }

  colgarPruebatelo(): void {
    this.comportamientoPruebatelo = { tipo: 'colgado' };
  }

  // Delega en ProveedorSimulado (por defecto).
  simular(): void {
    this.comportamiento = { tipo: 'simulado' };
  }

  // Devuelve tal cual lo que se le pase, aunque no cumpla el esquema.
  responder(salida: unknown): void {
    this.comportamiento = { tipo: 'salida', salida };
  }

  fallar(fallo: 'rechazo' | 'excepcion', mensaje = 'Proveedor de IA simulado caido'): void {
    this.comportamiento = { tipo: fallo, mensaje };
  }

  // Nunca responde (para el tiempo maximo).
  colgar(): void {
    this.comportamiento = { tipo: 'colgado' };
  }

  // Las llamadas siguientes esperan a liberar() antes de responder.
  pausar(): void {
    this.pausa = new Promise((resolver) => {
      this.soltarPausa = resolver;
    });
  }

  liberar(): void {
    this.soltarPausa?.();
    this.pausa = null;
    this.soltarPausa = null;
  }

  async esperarLlamadas(cantidad: number): Promise<void> {
    const limite = Date.now() + ESPERA_MAXIMA_MS;
    while (this.llamadas.length < cantidad && Date.now() < limite) await dormir(PAUSA_MS);
    if (this.llamadas.length < cantidad) {
      throw new Error(
        `ProveedorAsesorEstilo recibio ${this.llamadas.length} llamadas; se esperaban ${cantidad}`,
      );
    }
  }

  async esperarLlamadasEstilos(cantidad: number): Promise<void> {
    const limite = Date.now() + ESPERA_MAXIMA_MS;
    while (this.llamadasEstilos.length < cantidad && Date.now() < limite) await dormir(PAUSA_MS);
    if (this.llamadasEstilos.length < cantidad) {
      throw new Error(
        `ProveedorAsesorEstilo recibio ${this.llamadasEstilos.length} llamadas de estilos; se esperaban ${cantidad}`,
      );
    }
  }

  reiniciar(): void {
    this.liberar();
    this.llamadas.length = 0;
    this.llamadasEstilos.length = 0;
    this.llamadasPruebatelo.length = 0;
    this.comportamiento = { tipo: 'simulado' };
    this.comportamientoPruebatelo = { tipo: 'simulado' };
  }
}

export const proveedorAsesorDePrueba = new ProveedorAsesorDePrueba();

export function instalarProveedorAsesorDePrueba(): void {
  // D-129: cada caso empieza sin intentos al asesor acumulados.
  reiniciarLimites();
  proveedorAsesorDePrueba.reiniciar();
  contadorConsultas = 0;
  contadorUsos = 0;
  fijarProveedorAsesorEstilo(proveedorAsesorDePrueba);
}

// El ProveedorSimulado de produccion, sin doble en medio (PO-11).
export function instalarProveedorSimulado(): void {
  reiniciarLimites();
  fijarProveedorAsesorEstilo(new ProveedorSimulado());
}

export function desinstalarProveedorAsesorDePrueba(): void {
  proveedorAsesorDePrueba.reiniciar();
  restaurarProveedorAsesorEstilo();
}

// ---------------------------------------------------------------------------------------------
// Fabrica de ConsultaEstilo (para llenar el limite diario sin pasar por la API)

let contadorConsultas = 0;

interface DatosConsultaEstilo {
  usuarioId: string;
  barberiaId?: string | null;
  creadoEn: Date;
  recomendaciones?: (
    { servicioId: string; motivo: string } | { codigoEstilo: string; motivo: string }
  )[];
}

export async function crearConsultaEstiloDePrueba(datos: DatosConsultaEstilo) {
  contadorConsultas += 1;
  return baseDatos.consultaEstilo.create({
    data: {
      id: idPrueba(900_000 + contadorConsultas),
      usuarioId: datos.usuarioId,
      barberiaId: datos.barberiaId ?? null,
      rasgos: { ...RASGOS_PRUEBA },
      recomendaciones: datos.recomendaciones ?? [],
      creadoEn: datos.creadoEn,
    },
  });
}

export async function crearConsultasEstiloDePrueba(
  cantidad: number,
  datos: DatosConsultaEstilo,
): Promise<void> {
  for (let n = 0; n < cantidad; n += 1) await crearConsultaEstiloDePrueba(datos);
}

// ---------------------------------------------------------------------------------------------
// Fabrica de UsoPruebatelo (T5.7, T5.11, D-36, D-50): llena el limite de 2 al dia sin pasar por la API.

let contadorUsos = 0;

interface DatosUsoPruebatelo {
  usuarioId: string;
  barberiaId?: string | null;
  servicioId?: string | null;
  estilo?: string | null;
  creadoEn: Date;
}

export async function crearUsosPruebateloDePrueba(
  cantidad: number,
  datos: DatosUsoPruebatelo,
): Promise<void> {
  for (let n = 0; n < cantidad; n += 1) {
    contadorUsos += 1;
    await baseDatos.usoPruebatelo.create({
      data: {
        id: idPrueba(950_000 + contadorUsos),
        usuarioId: datos.usuarioId,
        barberiaId: datos.barberiaId ?? null,
        servicioId: datos.servicioId ?? null,
        estilo: datos.estilo ?? 'fade',
        creadoEn: datos.creadoEn,
      },
    });
  }
}

// D-131: hace que una barberia ofrezca esos cortes (un servicio activo y el barbero que lo atiende).
export async function ofrecerCortesDePrueba(
  codigos: string[],
  {
    barberiaId = IDS_PRUEBA.barberia,
    perfilBarberoId = IDS_PRUEBA.perfilBarbero,
    id,
    nombre = 'Corte a pedido',
    precio = '12.00',
    duracionMinutos = 45,
  }: {
    barberiaId?: string;
    perfilBarberoId?: string;
    id?: string;
    nombre?: string;
    precio?: string;
    duracionMinutos?: number;
  } = {},
) {
  const servicio = await baseDatos.servicio.create({
    data: {
      ...(id ? { id } : {}),
      barberiaId,
      nombre,
      precio,
      duracionMinutos,
      etiquetasEstilo: codigos,
    },
  });
  await baseDatos.servicioBarbero.create({
    data: { barberiaId, perfilBarberoId, servicioId: servicio.id },
  });
  return servicio;
}

// D-131: una tercera barberia publicada que ofrece cortes, para probar el asesor sin barberia sin
// tocar las del escenario base.
export async function crearBarberiaQueOfreceDePrueba(
  codigos = ['taper', 'side-part', 'crew-cut', 'texturizado', 'fade'],
) {
  const propietarioId = idPrueba(991);
  const barberoId = idPrueba(992);
  const barberiaId = idPrueba(993);
  const perfilBarberoId = idPrueba(994);
  await crearUsuarioDePrueba({
    id: propietarioId,
    nombre: 'Propietario oferta',
    correo: 'propietario.oferta@barberly.test',
  });
  await crearUsuarioDePrueba({
    id: barberoId,
    nombre: 'Barbero oferta',
    correo: 'barbero.oferta@barberly.test',
  });
  await crearBarberiaDePrueba({
    id: barberiaId,
    propietarioId,
    nombre: 'Barberia Oferta',
    servicios: [],
  });
  await crearBarberoDePrueba({
    usuarioId: barberoId,
    barberiaId,
    perfilId: perfilBarberoId,
    nombreVisible: 'Luis',
    servicioIds: [],
  });
  await baseDatos.barberia.update({ where: { id: barberiaId }, data: { publicada: true } });
  await ofrecerCortesDePrueba(codigos, { barberiaId, perfilBarberoId });
}
