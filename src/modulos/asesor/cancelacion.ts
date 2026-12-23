// D-129: el cliente que cierra la conexion antes de tener la respuesta cancela su analisis.
import type { Response } from 'express';

export class ConsultaCancelada extends Error {
  constructor() {
    super('El cliente cerro la conexion');
    this.name = 'ConsultaCancelada';
  }
}

// Senal que se aborta si la conexion se cierra sin la respuesta escrita; el cierre normal, despues
// de responder, no la aborta. No sirve req.on('close'): en Node salta al terminar de leer el cuerpo
// aunque el cliente siga conectado. Se pide al empezar, antes de leer las fotos.
export function senalDeCliente(res: Response): AbortSignal {
  const control = new AbortController();
  const alCerrar = () => {
    if (!res.writableEnded) control.abort();
  };
  if (res.destroyed || res.closed) alCerrar();
  else res.once('close', alCerrar);
  return control.signal;
}

export function exigirClienteConectado(senal: AbortSignal): void {
  if (senal.aborted) throw new ConsultaCancelada();
}
