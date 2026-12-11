// ProveedorSimulado (§8.7): determinista y sin red, para pruebas y desarrollo. No mira las fotos:
// siempre la da por util y recomienda los primeros servicios del catalogo, hasta 3 (PO-11). En
// "Pruebatelo" (IA-10, D-36) devuelve siempre la misma imagen fija, nunca la foto recibida.
import type {
  EntradaAsesorEstilo,
  EntradaAsesorEstilos,
  ProveedorAsesorEstilo,
  SalidaAsesorEstilo,
  SalidaAsesorEstilos,
  SalidaPruebatelo,
} from './proveedor';

// PNG de 8x8 de un solo color (74 bytes).
const IMAGEN_PRUEBATELO_SIMULADA = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGOw0lPDihiGlgQA5IsjgduVrMUAAAAASUVORK5CYII=',
  'base64',
);

export class ProveedorSimulado implements ProveedorAsesorEstilo {
  analizar(entrada: EntradaAsesorEstilo): Promise<SalidaAsesorEstilo> {
    return Promise.resolve({
      imagenUtil: true,
      rasgos: {
        formaRostro: 'ovalado',
        tipoCabello: 'liso',
        largoCabello: 'corto',
        notas: 'Análisis simulado',
      },
      recomendaciones: entrada.catalogo.slice(0, 3).map((servicio) => ({
        servicioId: servicio.id,
        motivo: `${servicio.nombre} va bien con un rostro ovalado y cabello liso corto`,
      })),
    });
  }

  analizarEstilos(entrada: EntradaAsesorEstilos): Promise<SalidaAsesorEstilos> {
    return Promise.resolve({
      imagenUtil: true,
      rasgos: {
        formaRostro: 'ovalado',
        tipoCabello: 'liso',
        largoCabello: 'corto',
        notas: 'Análisis simulado',
      },
      recomendaciones: entrada.estilos.slice(0, 3).map((estilo) => ({
        codigoEstilo: estilo.codigo,
        motivo: `${estilo.nombre} va bien con un rostro ovalado y cabello liso corto`,
      })),
    });
  }

  // Una copia en cada llamada: quien la recibe no puede alterar la imagen fija.
  generarPruebatelo(): Promise<SalidaPruebatelo> {
    return Promise.resolve({
      imagen: Buffer.from(IMAGEN_PRUEBATELO_SIMULADA),
      tipoMime: 'image/png',
    });
  }
}
