import { esquemaRedesSociales, type RedesSociales } from './contrato';

// Los campos vacíos se omiten y ningún valor sin validar se publica.
export function redesDisponibles(valor: unknown): RedesSociales | undefined {
  const redes = esquemaRedesSociales.safeParse(valor);
  if (!redes.success) return undefined;
  const enlaces = Object.entries(redes.data).flatMap(([red, enlace]) => {
    if (!enlace) return [];
    const url = new URL(enlace);
    const idFacebook =
      red === 'facebook' && /^\/profile\.php$/i.test(url.pathname)
        ? url.searchParams.get('id')
        : null;
    url.search = '';
    url.hash = '';
    if (idFacebook) url.searchParams.set('id', idFacebook);
    return [[red, url.href] as const];
  });
  return enlaces.length > 0 ? Object.fromEntries(enlaces) : undefined;
}
