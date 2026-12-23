// ProveedorSimulado (§8.7): determinista y sin red, para pruebas y desarrollo. No mira las fotos:
// siempre la da por util y recomienda los primeros servicios del catalogo, hasta 3 (PO-11), con un
// texto creible por estilo (D-128). En "Pruebatelo" (IA-10, D-36) devuelve siempre la misma imagen
// fija, nunca la foto recibida. Puede tardar a proposito (IA_SIMULADO_DEMORA_MS, D-129).
import { type CodigoEstiloCorte, esCodigoEstiloCorte } from '../contrato';
import { FICHAS_CORTE } from '../fichas-corte/fichas';
import { IMAGEN_PRUEBATELO_SIMULADA } from './imagen-simulada';
import type {
  EntradaAsesorEstilo,
  EntradaAsesorEstilos,
  OpcionesLlamadaAsesor,
  ProveedorAsesorEstilo,
  SalidaAsesorEstilo,
  SalidaAsesorEstilos,
  SalidaPruebatelo,
} from './proveedor';

// Los que no estan aqui usan el texto general.
const MOTIVOS: Partial<Record<CodigoEstiloCorte, string>> = {
  fade: 'Te deja un contorno limpio y da más presencia a la parte de arriba.',
  'fade-bajo': 'Aporta orden sin perder densidad y se ve bien muchos días seguidos.',
  'fade-alto': 'Marca un contraste fresco que lleva la mirada hacia arriba.',
  taper: 'Te da un acabado prolijo y discreto que crece de forma pareja.',
  undercut: 'Resalta el largo de arriba y te deja variar el peinado según el día.',
  'buzz-cut': 'Es práctico y fresco: casi no te pide tiempo frente al espejo.',
  pompadour: 'Suma altura y carácter, y estiliza todo el conjunto.',
  quiff: 'Da movimiento al frente y un aire actual sin verse rígido.',
  'crew-cut': 'Se mantiene ordenado con muy poco y deja la frente despejada.',
  'french-crop': 'El frente recto enmarca tu mirada y se acomoda en segundos.',
  'side-part': 'Proyecta una imagen pulida que funciona en el trabajo y fuera de él.',
  'slick-back': 'Despeja el rostro y te da un estilo elegante y seguro.',
  mohicano: 'Destaca el centro y te da un estilo atrevido con mucha energía.',
  cesar: 'Enmarca la frente con líneas simples y casi no pide peinado.',
  'flat-top': 'Crea una silueta firme y definida con mucha personalidad.',
  mullet: 'Suma largo atrás y un aire libre y original.',
  texturizado: 'Aporta movimiento y volumen natural sin verse muy arreglado.',
  'afro-natural': 'Luce tu rizo con forma y volumen, cómodo y con mucha presencia.',
};

// Un servicio sin etiqueta de estilo no tiene ficha: texto general y sin indicacion.
const MOTIVO_SIN_ETIQUETA = 'Es un servicio fácil de llevar que te deja con un acabado cuidado.';

const RASGOS = { formaRostro: 'ovalado', tipoCabello: 'liso', largoCabello: 'corto' };

function textosDe(codigo: string) {
  if (!esCodigoEstiloCorte(codigo)) return { motivo: MOTIVO_SIN_ETIQUETA };
  return {
    motivo: MOTIVOS[codigo] ?? MOTIVO_SIN_ETIQUETA,
    indicacionBarbero: FICHAS_CORTE[codigo]?.indicacionBase,
  };
}

// Espera la demora configurada. Al abortar la senal deja de esperar y limpia el temporizador.
function demorar(ms: number, senal?: AbortSignal): Promise<void> {
  if (ms === 0) return Promise.resolve();
  return new Promise((resolver, rechazar) => {
    const cancelar = () => {
      clearTimeout(temporizador);
      rechazar(new Error('Llamada simulada cancelada'));
    };
    const temporizador = setTimeout(() => {
      senal?.removeEventListener('abort', cancelar);
      resolver();
    }, ms);
    if (senal?.aborted) cancelar();
    else senal?.addEventListener('abort', cancelar, { once: true });
  });
}

export class ProveedorSimulado implements ProveedorAsesorEstilo {
  private readonly demoraMs: number;

  constructor({ demoraMs = 0 }: { demoraMs?: number } = {}) {
    this.demoraMs = demoraMs;
  }

  async analizar(
    entrada: EntradaAsesorEstilo,
    opciones?: OpcionesLlamadaAsesor,
  ): Promise<SalidaAsesorEstilo> {
    await demorar(this.demoraMs, opciones?.senal);
    return {
      imagenUtil: true,
      rasgos: { ...RASGOS },
      recomendaciones: entrada.catalogo.slice(0, 3).map((servicio) => {
        const codigo = servicio.etiquetasEstilo?.split(',').find(esCodigoEstiloCorte);
        return { servicioId: servicio.id, ...textosDe(codigo ?? '') };
      }),
    };
  }

  async analizarEstilos(
    entrada: EntradaAsesorEstilos,
    opciones?: OpcionesLlamadaAsesor,
  ): Promise<SalidaAsesorEstilos> {
    await demorar(this.demoraMs, opciones?.senal);
    return {
      imagenUtil: true,
      rasgos: { ...RASGOS },
      recomendaciones: entrada.estilos.slice(0, 3).map((estilo) => ({
        codigoEstilo: estilo.codigo,
        ...textosDe(estilo.codigo),
      })),
    };
  }

  // Una copia en cada llamada: quien la recibe no puede alterar la imagen fija.
  async generarPruebatelo(): Promise<SalidaPruebatelo> {
    await demorar(this.demoraMs);
    return {
      imagen: Buffer.from(IMAGEN_PRUEBATELO_SIMULADA),
      tipoMime: 'image/png',
    };
  }
}
