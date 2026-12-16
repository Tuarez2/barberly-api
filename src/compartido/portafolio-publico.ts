import type { Prisma } from '../generado/prisma/client';

// D-74: la galería pública y las miniaturas de servicios comparten el filtro.
// Retirar o moderar una foto elimina su fila, también de estas consultas.
export function perfilDePortafolioPublico(barberiaId: string): Prisma.PerfilBarberoWhereInput {
  return {
    barberiaId,
    barberia: { activo: true, publicada: true },
    membresia: { barberiaId, estado: 'ACTIVO', usuario: { activo: true } },
  };
}
