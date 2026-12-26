import type { Prisma } from '../generado/prisma/client';

// D-74, D-150: la galería pública y las miniaturas de servicios comparten el filtro.
// Retirar o moderar una foto elimina su fila, también de estas consultas.
// Exige `atiende: true` para no exponer el portafolio de un propietario que dejó de atender.
export function perfilDePortafolioPublico(barberiaId: string): Prisma.PerfilBarberoWhereInput {
  return {
    barberiaId,
    atiende: true,
    barberia: { activo: true, publicada: true },
    membresia: { barberiaId, estado: 'ACTIVO', usuario: { activo: true } },
  };
}
