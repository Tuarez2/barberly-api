import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { z } from 'zod';

import { baseDatos } from '../base-datos';
import { configuracion, type Configuracion } from '../configuracion';
import { ErrorNegocio } from '../errores';
import { registro } from '../registro';

const credenciales = z.strictObject({ token: z.string().min(8), tienda: z.string().min(5) });
export type Credenciales = z.infer<typeof credenciales>;
type Contexto = { barberiaId: string; proveedor: string; versionClave: number; id: string };
export const sinPasarela = () =>
  new ErrorNegocio(
    'ANTICIPO_NO_DISPONIBLE',
    409,
    'Conecta una cuenta de prueba válida para el anticipo',
  );
const clavePrueba = randomBytes(32);
function claveActual(version: number) {
  if (version !== configuracion.PAGOS_VERSION_CLAVE) throw sinPasarela();
  if (configuracion.PAGOS_CLAVE_CIFRADO)
    return Buffer.from(configuracion.PAGOS_CLAVE_CIFRADO, 'base64');
  if (configuracion.NODE_ENV === 'test') return clavePrueba;
  throw sinPasarela();
}
function datosAutenticados(cuenta: Contexto) {
  return Buffer.from(
    [cuenta.id, cuenta.barberiaId, cuenta.proveedor, cuenta.versionClave].join(':'),
  );
}

export function cifrar(cuenta: Contexto, datos: Credenciales) {
  const nonce = randomBytes(12);
  const cifrador = createCipheriv('aes-256-gcm', claveActual(cuenta.versionClave), nonce);
  cifrador.setAAD(datosAutenticados(cuenta));
  const cuerpo = Buffer.concat([cifrador.update(JSON.stringify(datos), 'utf8'), cifrador.final()]);
  return Buffer.concat([nonce, cifrador.getAuthTag(), cuerpo]).toString('base64');
}

export function descifrar(cuenta: Contexto & { cifrado: string }) {
  try {
    const contenido = Buffer.from(cuenta.cifrado, 'base64');
    const descifrador = createDecipheriv(
      'aes-256-gcm',
      claveActual(cuenta.versionClave),
      contenido.subarray(0, 12),
    );
    descifrador.setAAD(datosAutenticados(cuenta));
    descifrador.setAuthTag(contenido.subarray(12, 28));
    const plano = Buffer.concat([descifrador.update(contenido.subarray(28)), descifrador.final()]);
    return credenciales.parse(JSON.parse(plano.toString('utf8')));
  } catch {
    throw sinPasarela();
  }
}

export function validarEntornoPagos(datos: Configuracion) {
  const proveedor = datos.PASARELA_PAGOS;
  if (
    datos.NODE_ENV === 'production' &&
    ['simulada', 'memoria'].includes(proveedor ?? 'desactivada')
  )
    throw new Error('En producción PASARELA_PAGOS no puede ser simulada ni memoria');
  if (proveedor === 'memoria' && datos.NODE_ENV !== 'test')
    throw new Error('La pasarela memoria solo admite pruebas');
  if (
    datos.PAGOS_CLAVE_CIFRADO &&
    [datos.JWT_SECRETO, datos.SECRETO_CLAVE_CLIENTE, datos.PAGOS_SECRETO_WEBHOOK].includes(
      datos.PAGOS_CLAVE_CIFRADO,
    )
  )
    throw new Error('PAGOS_CLAVE_CIFRADO debe ser una clave independiente');
  if (
    datos.PAGOS_SECRETO_WEBHOOK &&
    [datos.JWT_SECRETO, datos.SECRETO_CLAVE_CLIENTE].includes(datos.PAGOS_SECRETO_WEBHOOK)
  )
    throw new Error('PAGOS_SECRETO_WEBHOOK debe ser independiente');
  const url = new URL(datos.PAGOS_URL_PUBLICA);
  if (url.origin !== datos.PAGOS_URL_PUBLICA)
    throw new Error('PAGOS_URL_PUBLICA debe contener solo el origen de la API');
  if (proveedor === 'payphone') {
    if (!datos.PAGOS_CLAVE_CIFRADO) throw new Error('Payphone requiere PAGOS_CLAVE_CIFRADO');
    if (
      url.protocol !== 'https:' ||
      isIP(url.hostname) ||
      !url.hostname.includes('.') ||
      /\.(localhost|local|internal|invalid|test)$/.test(url.hostname)
    )
      throw new Error('Payphone requiere PAGOS_URL_PUBLICA con un dominio HTTPS público');
  }
}

// Evita aceptar un nombre de dominio que solo apunta a la red privada o local.
const reservadas = new BlockList();
const reservadasV6 = new BlockList();
for (const rango of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
  '::/3',
  '4000::/2',
  '8000::/1',
  '2001:db8::/32',
]) {
  const [red, bits] = rango.split('/');
  if (red!.includes(':')) reservadasV6.addSubnet(red!, Number(bits), 'ipv6');
  else reservadas.addSubnet(red!, Number(bits));
}
async function resolverDominio(dominio: string) {
  return lookup(dominio, { all: true });
}

export async function validarInicioPagos(resolver = resolverDominio) {
  validarEntornoPagos(configuracion);
  if (configuracion.PASARELA_PAGOS === 'desactivada') return;
  if (configuracion.PASARELA_PAGOS !== 'payphone') return;
  const cuentas = await baseDatos.cuentaPagos.findMany({
    where: { proveedor: 'payphone', activa: true },
  });
  let disponibles = 0;
  for (const cuenta of cuentas) {
    try {
      descifrar(cuenta);
      disponibles += 1;
    } catch {
      await baseDatos.cuentaPagos.updateMany({
        where: { id: cuenta.id, barberiaId: cuenta.barberiaId, activa: true },
        data: { activa: false },
      });
      registro.error(
        { cuentaId: cuenta.id, barberiaId: cuenta.barberiaId },
        'Cuenta Payphone desactivada: no se pudieron descifrar sus credenciales',
      );
    }
  }
  if (!disponibles) return;
  const destinos = await resolver(new URL(configuracion.PAGOS_URL_PUBLICA).hostname).catch(
    () => [],
  );
  if (
    !destinos.length ||
    destinos.some((d) =>
      d.family === 6 ? reservadasV6.check(d.address, 'ipv6') : reservadas.check(d.address),
    )
  )
    throw new Error('PAGOS_URL_PUBLICA debe resolver a direcciones públicas para Payphone');
}
