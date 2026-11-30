// ProveedorSimulado (§8.7): determinista y sin red, para pruebas y desarrollo. No mira la imagen:
// siempre la da por util y recomienda los primeros servicios del catalogo, hasta 3 (PO-11). En
// "Pruebatelo" (IA-10, D-36) devuelve siempre la misma imagen fija, nunca la foto recibida.
import type {
  EntradaAsesorEstilo,
  ProveedorAsesorEstilo,
  SalidaAsesorEstilo,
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

  // Una copia en cada llamada: quien la recibe no puede alterar la imagen fija.
  generarPruebatelo(): Promise<SalidaPruebatelo> {
    return Promise.resolve({
      imagen: Buffer.from(IMAGEN_PRUEBATELO_SIMULADA),
      tipoMime: 'image/png',
    });
  }
}
