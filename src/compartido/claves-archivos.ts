// Helpers compartidos para claves del almacen y errores de limpieza (RN-31, RN-27).
// Nunca devuelven la clave ni el mensaje del error: pueden traer rutas de disco o datos del cliente.

// Id de la cita en una clave `citas/<citaId>/...`; null si no tiene esa forma.
export function citaDeClave(clave: string): string | null {
  const [carpeta, citaId] = clave.split('/');
  return carpeta === 'citas' && citaId !== undefined && citaId !== '' ? citaId : null;
}

export function codigoDeError(error: unknown): string {
  if (!(error instanceof Error)) return 'desconocido';
  const codigo: unknown = (error as Error & { code?: unknown }).code;
  return typeof codigo === 'string' ? codigo : error.name;
}
