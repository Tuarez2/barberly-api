// Cancelacion tardia de la barberia (E4B.L, D-80): la cancela el personal (canceladaPorId ni nulo ni
// el cliente) con menos de 120 minutos (fijo) entre canceladaEn e iniciaEn. A 120 exactos no es
// tardia. Ni el cliente ni el sistema (anticipo vencido) cuentan.
export const MINUTOS_CANCELACION_TARDIA = 120;

export interface CitaCancelable {
  estado: string;
  iniciaEn: Date;
  canceladaEn: Date | null;
  canceladaPorId: string | null;
  clienteId: string | null;
}

export function esCancelacionTardia(cita: CitaCancelable): boolean {
  if (cita.estado !== 'CANCELADA' || !cita.canceladaEn || !cita.canceladaPorId) return false;
  if (cita.canceladaPorId === cita.clienteId) return false;
  const antelacion = cita.iniciaEn.getTime() - cita.canceladaEn.getTime();
  return antelacion < MINUTOS_CANCELACION_TARDIA * 60_000;
}
