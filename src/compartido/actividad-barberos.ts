// Intervalos en que cada barbero estuvo ACTIVO (RN-EST-B, D-85): un barbero desactivado a mitad del
// periodo cuenta sus minutos disponibles y reservados solo mientras su membresia estuvo ACTIVO.
// No hay historial en Membresia, asi que se reconstruye de la auditoria:
// - `Membresia`: INVITACION_ACEPTADA, INVITACION_RECHAZADA y PERSONAL_EDITADO con `estado` en
//   `antes`/`despues`.
// - `Usuario`: ELIMINAR_CUENTA deja todas sus membresias INACTIVO.
// Antes del primer evento vale su `antes.estado`; sin eventos, el estado actual desde el alta de la
// membresia. El propietario que atiende cuenta siempre.
import type { Intervalo } from './ocupacion';
import { baseDatos } from './base-datos';

const ACCIONES_MEMBRESIA = ['INVITACION_ACEPTADA', 'INVITACION_RECHAZADA', 'PERSONAL_EDITADO'];

export interface MembresiaBarbero {
  perfilBarberoId: string;
  membresiaId: string;
  usuarioId: string;
  rol: string;
  estado: string;
  creadoEn: Date;
}

interface Cambio {
  en: number;
  antes: string | null;
  despues: string;
}

function estadoDe(valor: unknown): string | null {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return null;
  const estado = (valor as Record<string, unknown>).estado;
  return typeof estado === 'string' ? estado : null;
}

// Devuelve, por PerfilBarbero, los tramos ACTIVO recortados a [desde, hasta).
export async function intervalosActividad(
  membresias: MembresiaBarbero[],
  desde: Date,
  hasta: Date,
): Promise<Map<string, Intervalo[]>> {
  const resultado = new Map<string, Intervalo[]>();
  if (membresias.length === 0) return resultado;
  const inicioMs = desde.getTime();
  const finMs = hasta.getTime();

  const [eventosMembresia, eliminaciones] = await Promise.all([
    baseDatos.registroAuditoria.findMany({
      where: {
        tipoEntidad: 'Membresia',
        accion: { in: ACCIONES_MEMBRESIA },
        entidadId: { in: membresias.map((m) => m.membresiaId) },
        creadoEn: { lt: hasta },
      },
      orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
      select: { entidadId: true, creadoEn: true, antes: true, despues: true },
    }),
    baseDatos.registroAuditoria.findMany({
      where: {
        tipoEntidad: 'Usuario',
        accion: 'ELIMINAR_CUENTA',
        entidadId: { in: membresias.map((m) => m.usuarioId) },
        creadoEn: { lt: hasta },
      },
      select: { entidadId: true, creadoEn: true },
    }),
  ]);

  for (const membresia of membresias) {
    if (membresia.rol === 'PROPIETARIO') {
      resultado.set(membresia.perfilBarberoId, [[inicioMs, finMs]]);
      continue;
    }
    const cambios: Cambio[] = [];
    for (const evento of eventosMembresia) {
      if (evento.entidadId !== membresia.membresiaId) continue;
      const despues = estadoDe(evento.despues);
      if (despues === null) continue;
      cambios.push({ en: evento.creadoEn.getTime(), antes: estadoDe(evento.antes), despues });
    }
    for (const eliminacion of eliminaciones) {
      if (eliminacion.entidadId !== membresia.usuarioId) continue;
      cambios.push({ en: eliminacion.creadoEn.getTime(), antes: null, despues: 'INACTIVO' });
    }
    cambios.sort((a, b) => a.en - b.en);

    let estado = cambios.length > 0 ? (cambios[0]!.antes ?? membresia.estado) : membresia.estado;
    let desdeTramo = membresia.creadoEn.getTime();
    const tramos: Intervalo[] = [];
    const cerrar = (finTramo: number) => {
      if (estado !== 'ACTIVO') return;
      const a = Math.max(desdeTramo, inicioMs);
      const b = Math.min(finTramo, finMs);
      if (a < b) tramos.push([a, b]);
    };
    for (const cambio of cambios) {
      cerrar(cambio.en);
      estado = cambio.despues;
      desdeTramo = Math.max(cambio.en, membresia.creadoEn.getTime());
    }
    cerrar(finMs);
    resultado.set(membresia.perfilBarberoId, tramos);
  }
  return resultado;
}
