// Intervalos en que cada barbero estuvo ACTIVO (RN-EST-B, D-85, D-150): un barbero desactivado a
// mitad del periodo cuenta sus minutos disponibles y reservados solo mientras su membresia estuvo
// ACTIVO (y, en el propietario que atiende, mientras `atiende` estuvo en true a la vez).
// No hay historial en Membresia ni en PerfilBarbero, asi que se reconstruye de la auditoria:
// - `Membresia`: INVITACION_ACEPTADA, INVITACION_RECHAZADA y PERSONAL_EDITADO (`estado` y `atiende`
//   en `antes`/`despues`).
// - `Suscripcion`: SUSCRIPCION_ACTIVADA y SUSCRIPCION_PLAN_CAMBIADO (`perfilesDesactivados` apaga
//   `atiende`).
// - `Usuario`: ELIMINAR_CUENTA deja todas sus membresias INACTIVO.
import type { Intervalo } from './ocupacion';
import { baseDatos } from './base-datos';

const ACCIONES_MEMBRESIA = ['INVITACION_ACEPTADA', 'INVITACION_RECHAZADA', 'PERSONAL_EDITADO'];
const ACCIONES_SUSCRIPCION = ['SUSCRIPCION_ACTIVADA', 'SUSCRIPCION_PLAN_CAMBIADO'];

export interface MembresiaBarbero {
  perfilBarberoId: string;
  barberiaId: string;
  membresiaId: string;
  usuarioId: string;
  rol: string;
  estado: string;
  creadoEn: Date;
  atiende: boolean;
  perfilCreadoEn: Date;
}

interface CambioEstado {
  en: number;
  antes: string | null;
  despues: string;
}

interface CambioAtiende {
  en: number;
  antes: boolean | null;
  despues: boolean;
}

function estadoDe(valor: unknown): string | null {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return null;
  const estado = (valor as Record<string, unknown>).estado;
  return typeof estado === 'string' ? estado : null;
}

function atiendeDe(valor: unknown): boolean | null {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return null;
  const atiende = (valor as Record<string, unknown>).atiende;
  return typeof atiende === 'boolean' ? atiende : null;
}

function perfilesDesactivadosDe(valor: unknown): string[] {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return [];
  const lista = (valor as Record<string, unknown>).perfilesDesactivados;
  if (!Array.isArray(lista)) return [];
  return lista.filter((id): id is string => typeof id === 'string');
}

function intersectarIntervalos(a: Intervalo[], b: Intervalo[]): Intervalo[] {
  const salida: Intervalo[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const [a0, a1] = a[i]!;
    const [b0, b1] = b[j]!;
    const inicio = Math.max(a0, b0);
    const fin = Math.min(a1, b1);
    if (inicio < fin) salida.push([inicio, fin]);
    if (a1 <= b1) i += 1;
    else j += 1;
  }
  return salida;
}

// Devuelve, por PerfilBarbero, los tramos ACTIVO (y `atiende` para PROPIETARIO) recortados a
// [desde, hasta).
export async function intervalosActividad(
  membresias: MembresiaBarbero[],
  desde: Date,
  hasta: Date,
): Promise<Map<string, Intervalo[]>> {
  const resultado = new Map<string, Intervalo[]>();
  if (membresias.length === 0) return resultado;
  const inicioMs = desde.getTime();
  const finMs = hasta.getTime();
  const barberiasPropietarios = [
    ...new Set(membresias.filter((m) => m.rol === 'PROPIETARIO').map((m) => m.barberiaId)),
  ];

  const [eventosMembresia, eliminaciones, eventosSuscripcion] = await Promise.all([
    baseDatos.registroAuditoria.findMany({
      where: {
        tipoEntidad: 'Membresia',
        accion: { in: ACCIONES_MEMBRESIA },
        entidadId: { in: membresias.map((m) => m.membresiaId) },
      },
      orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
      select: { entidadId: true, creadoEn: true, antes: true, despues: true },
    }),
    baseDatos.registroAuditoria.findMany({
      where: {
        tipoEntidad: 'Usuario',
        accion: 'ELIMINAR_CUENTA',
        entidadId: { in: membresias.map((m) => m.usuarioId) },
      },
      select: { entidadId: true, creadoEn: true },
    }),
    barberiasPropietarios.length > 0
      ? baseDatos.registroAuditoria.findMany({
          where: {
            tipoEntidad: 'Suscripcion',
            accion: { in: ACCIONES_SUSCRIPCION },
            barberiaId: { in: barberiasPropietarios },
          },
          orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
          select: { barberiaId: true, creadoEn: true, despues: true },
        })
      : Promise.resolve([]),
  ]);

  for (const membresia of membresias) {
    const cambiosEstado: CambioEstado[] = [];
    for (const evento of eventosMembresia) {
      if (evento.entidadId !== membresia.membresiaId) continue;
      const despues = estadoDe(evento.despues);
      if (despues === null) continue;
      cambiosEstado.push({ en: evento.creadoEn.getTime(), antes: estadoDe(evento.antes), despues });
    }
    for (const eliminacion of eliminaciones) {
      if (eliminacion.entidadId !== membresia.usuarioId) continue;
      cambiosEstado.push({ en: eliminacion.creadoEn.getTime(), antes: null, despues: 'INACTIVO' });
    }
    cambiosEstado.sort((a, b) => a.en - b.en);

    let estado =
      cambiosEstado.length > 0 ? (cambiosEstado[0]!.antes ?? membresia.estado) : membresia.estado;
    let desdeTramo = membresia.creadoEn.getTime();
    const tramosMembresia: Intervalo[] = [];
    const cerrarMembresia = (finTramo: number) => {
      if (estado !== 'ACTIVO') return;
      const a = Math.max(desdeTramo, inicioMs);
      const b = Math.min(finTramo, finMs);
      if (a < b) tramosMembresia.push([a, b]);
    };
    for (const cambio of cambiosEstado) {
      cerrarMembresia(cambio.en);
      estado = cambio.despues;
      desdeTramo = Math.max(cambio.en, membresia.creadoEn.getTime());
    }
    cerrarMembresia(finMs);

    if (membresia.rol !== 'PROPIETARIO') {
      resultado.set(membresia.perfilBarberoId, tramosMembresia);
      continue;
    }

    // D-150: el propietario cuenta solo desde que atiende y respetando las pausas, siempre que su
    // membresia tambien estuviera ACTIVO.
    const cambiosAtiende: CambioAtiende[] = [];
    for (const evento of eventosMembresia) {
      if (evento.entidadId !== membresia.membresiaId) continue;
      const despues = atiendeDe(evento.despues);
      if (despues === null) continue;
      cambiosAtiende.push({
        en: evento.creadoEn.getTime(),
        antes: atiendeDe(evento.antes),
        despues,
      });
    }
    for (const evento of eventosSuscripcion) {
      if (evento.barberiaId !== membresia.barberiaId) continue;
      if (!perfilesDesactivadosDe(evento.despues).includes(membresia.perfilBarberoId)) continue;
      cambiosAtiende.push({ en: evento.creadoEn.getTime(), antes: true, despues: false });
    }
    cambiosAtiende.sort((a, b) => a.en - b.en);

    const perfilInicioMs = membresia.perfilCreadoEn.getTime();
    let atiende =
      cambiosAtiende.length > 0
        ? (cambiosAtiende[0]!.antes ?? membresia.atiende)
        : membresia.atiende;
    let desdeAtiende = perfilInicioMs;
    const tramosAtiende: Intervalo[] = [];
    const cerrarAtiende = (finTramo: number) => {
      if (!atiende) return;
      const a = Math.max(desdeAtiende, inicioMs);
      const b = Math.min(finTramo, finMs);
      if (a < b) tramosAtiende.push([a, b]);
    };
    for (const cambio of cambiosAtiende) {
      cerrarAtiende(cambio.en);
      atiende = cambio.despues;
      desdeAtiende = Math.max(cambio.en, perfilInicioMs);
    }
    cerrarAtiende(finMs);

    resultado.set(membresia.perfilBarberoId, intersectarIntervalos(tramosMembresia, tramosAtiende));
  }
  return resultado;
}
