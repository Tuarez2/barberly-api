// Identificacion opaca por barberia (HMAC-SHA256) y marcas del cliente en agenda (E4D.G, D-82, SEG-04).
// Reutiliza los calculos de retencion de D-69 (src/compartido/retencion.ts) sin duplicar formulas
// y agrupa siempre dentro de barberiaId para garantizar aislamiento estricto.
import { createHmac, timingSafeEqual } from 'node:crypto';

import { baseDatos } from './base-datos';
import { configuracion } from './configuracion';
import type { MarcaCliente } from './contrato';
import { calcularIntervaloDias, diasEntreLocal, umbralInactivoDias } from './retencion';

export const VENTANA_CERRADAS_AUSENCIAS = 5;
export const MIN_AUSENCIAS_MARCA = 2;
export const MIN_COMPLETADAS_FRECUENTE = 5;

export function contarAusenciasRecientes(cerradas: readonly { estado: string }[]): number {
  return cerradas.slice(0, VENTANA_CERRADAS_AUSENCIAS).filter((cita) => cita.estado === 'AUSENTE')
    .length;
}

const LONGITUD_HMAC_HEX = 32;

// D-82, SEG-04: clave opaca HMAC-SHA256 con secreto propio (nunca JWT_SECRETO ni sha256 sin secreto).
export function claveSinCuenta(
  telefono: string,
  secreto: string = configuracion.SECRETO_CLAVE_CLIENTE,
): string {
  const digest = createHmac('sha256', secreto)
    .update(telefono)
    .digest('hex')
    .slice(0, LONGITUD_HMAC_HEX);
  return `t:${digest}`;
}

export function claveUsuario(usuarioId: string): string {
  return `u:${usuarioId.toLowerCase()}`;
}

export function clavesIgualesSeguro(a: string, b: string): boolean {
  const bufA = Buffer.from(a.toLowerCase(), 'utf8');
  const bufB = Buffer.from(b.toLowerCase(), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export interface CitaHistorialMarca {
  id: string;
  estado: string;
  iniciaEn: Date;
}

// D-82: calcula la marca del cliente para una cita dada usando su historial previo en esa barberia
// (ordenado por iniciaEn descendente). Prioridad: AUSENCIAS > VOLVIO > PRIMERA_VISITA > FRECUENTE.
export function calcularMarcaCliente(
  iniciaEnObjetivo: Date,
  historialPrevioDesc: readonly CitaHistorialMarca[],
  zonaHoraria: string,
): MarcaCliente | null {
  const cerradas = historialPrevioDesc.filter(
    (c) => c.estado === 'COMPLETADA' || c.estado === 'AUSENTE',
  );
  const ausentesRecientes = contarAusenciasRecientes(cerradas);
  if (ausentesRecientes >= MIN_AUSENCIAS_MARCA) return 'AUSENCIAS';

  const completadas = cerradas.filter((c) => c.estado === 'COMPLETADA');
  if (completadas.length >= 1) {
    const ultimaCompletada = completadas[0]!;
    const intervalo = calcularIntervaloDias(
      completadas.map((c) => c.iniciaEn),
      zonaHoraria,
    );
    const dias = diasEntreLocal(ultimaCompletada.iniciaEn, iniciaEnObjetivo, zonaHoraria);
    if (dias >= umbralInactivoDias(intervalo)) return 'VOLVIO';
  }

  if (completadas.length === 0) return 'PRIMERA_VISITA';
  if (completadas.length >= MIN_COMPLETADAS_FRECUENTE) return 'FRECUENTE';
  return null;
}

export interface CitaParaMarca {
  id: string;
  iniciaEn: Date;
  clienteId: string | null;
  telefonoCliente: string | null;
  cliente: { id: string; telefono: string | null } | null;
}

export interface InfoClienteCita {
  clave: string | null;
  marcaCliente: MarcaCliente | null;
}

// D-82: enriquece un lote de citas de la misma barberia con clave opaca y marcaCliente en 1 sola
// consulta batch (cero N+1) y con aislamiento estricto por barberiaId.
export async function enriquecerCitasConMarcas(
  barberiaId: string,
  zonaHoraria: string,
  citas: readonly CitaParaMarca[],
): Promise<Map<string, InfoClienteCita>> {
  const resultado = new Map<string, InfoClienteCita>();
  if (citas.length === 0) return resultado;

  const clienteIds = new Set<string>();
  const telefonos = new Set<string>();
  const usuarioPorTelefono = new Map<string, string>();

  for (const cita of citas) {
    if (cita.clienteId) clienteIds.add(cita.clienteId);
    if (cita.cliente) {
      clienteIds.add(cita.cliente.id);
      if (cita.cliente.telefono) {
        telefonos.add(cita.cliente.telefono);
        usuarioPorTelefono.set(cita.cliente.telefono, cita.cliente.id);
      }
    }
    if (cita.telefonoCliente) telefonos.add(cita.telefonoCliente);
  }

  if (clienteIds.size === 0 && telefonos.size === 0) {
    for (const cita of citas) {
      resultado.set(cita.id, { clave: null, marcaCliente: null });
    }
    return resultado;
  }

  const condicionesOr: (
    | { clienteId: { in: string[] } }
    | { telefonoCliente: { in: string[] } }
    | { cliente: { telefono: { in: string[] } } }
  )[] = [];
  if (clienteIds.size > 0) condicionesOr.push({ clienteId: { in: [...clienteIds] } });
  if (telefonos.size > 0) {
    const listaTels = [...telefonos];
    condicionesOr.push({ telefonoCliente: { in: listaTels } });
    condicionesOr.push({ cliente: { telefono: { in: listaTels } } });
  }

  const historial = await baseDatos.cita.findMany({
    where: {
      barberiaId,
      estado: { in: ['COMPLETADA', 'AUSENTE'] },
      OR: condicionesOr,
    },
    orderBy: [{ iniciaEn: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      estado: true,
      iniciaEn: true,
      clienteId: true,
      telefonoCliente: true,
      cliente: { select: { id: true, telefono: true } },
    },
  });

  // Fusionar telefonos con cuenta registrada que tenga historial en esta barberia (coherente con D-69).
  for (const h of historial) {
    if (h.cliente?.telefono) {
      usuarioPorTelefono.set(h.cliente.telefono, h.cliente.id);
    }
  }

  const resolverClave = (cita: {
    clienteId: string | null;
    telefonoCliente: string | null;
    cliente: { id: string; telefono: string | null } | null;
  }): string | null => {
    if (cita.cliente) return claveUsuario(cita.cliente.id);
    if (cita.clienteId) return claveUsuario(cita.clienteId);
    if (cita.telefonoCliente) {
      const vinculado = usuarioPorTelefono.get(cita.telefonoCliente);
      if (vinculado) return claveUsuario(vinculado);
      return claveSinCuenta(cita.telefonoCliente);
    }
    return null;
  };

  const historialPorClave = new Map<string, CitaHistorialMarca[]>();
  for (const h of historial) {
    const clave = resolverClave(h);
    if (!clave) continue;
    const lista = historialPorClave.get(clave);
    const entrada: CitaHistorialMarca = { id: h.id, estado: h.estado, iniciaEn: h.iniciaEn };
    if (lista) {
      lista.push(entrada);
    } else {
      historialPorClave.set(clave, [entrada]);
    }
  }

  for (const cita of citas) {
    const clave = resolverClave(cita);
    if (!clave) {
      resultado.set(cita.id, { clave: null, marcaCliente: null });
      continue;
    }
    const delCliente = historialPorClave.get(clave) ?? [];
    const objetivoMs = cita.iniciaEn.getTime();
    const previas = delCliente.filter((h) => h.id !== cita.id && h.iniciaEn.getTime() < objetivoMs);
    const marcaCliente = calcularMarcaCliente(cita.iniciaEn, previas, zonaHoraria);
    resultado.set(cita.id, { clave, marcaCliente });
  }

  return resultado;
}
