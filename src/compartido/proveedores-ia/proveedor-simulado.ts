// ProveedorSimulado (§8.7): determinista y sin red, para pruebas y desarrollo. No mira la imagen:
// siempre la da por util y recomienda los primeros servicios del catalogo, hasta 3 (PO-11).
import type { EntradaAsesorEstilo, ProveedorAsesorEstilo, SalidaAsesorEstilo } from './proveedor';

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
}
