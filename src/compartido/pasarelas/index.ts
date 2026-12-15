import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

import { configuracion, type Configuracion } from '../configuracion';
import { ErrorNegocio } from '../errores';
import { type Credenciales, sinPasarela } from './cuentas';

export type Cobro = { referencia: string; monto: string; cuenta: Credenciales };
export type AvisoPago = { referencia: string; transaccion: string; aprobado?: boolean };
export interface PasarelaPagos {
  preparar(cobro: Cobro): Promise<string>;
  confirmar(cobro: Cobro, aviso: AvisoPago): Promise<boolean>;
  devolver(cobro: Cobro): Promise<boolean>;
}
// P13: futura integracion de DeUna, sin proveedor seleccionable.
export type PasarelaDeUna = PasarelaPagos;

const secretoMemoria = randomBytes(32);
function secreto() {
  if (configuracion.NODE_ENV === 'test' && !configuracion.PAGOS_SECRETO_WEBHOOK)
    return secretoMemoria;
  if (!configuracion.PAGOS_SECRETO_WEBHOOK) throw sinPasarela();
  return configuracion.PAGOS_SECRETO_WEBHOOK;
}
export function firmarAviso(cuerpo: Buffer) {
  return createHmac('sha256', secreto()).update(cuerpo).digest('hex');
}
export function verificarFirma(cuerpo: Buffer, firma: string) {
  if (
    !/^[a-f0-9]{64}$/.test(firma) ||
    !timingSafeEqual(Buffer.from(firma, 'hex'), Buffer.from(firmarAviso(cuerpo), 'hex'))
  ) {
    throw new ErrorNegocio('FIRMA_INVALIDA', 401, 'Firma inválida');
  }
}
function firmaPagina(referencia: string, token?: string) {
  return createHmac('sha256', token ?? secreto())
    .update('pagina:' + referencia)
    .digest('hex');
}
export function paginaValida(referencia: string, firma: string, token?: string) {
  return (
    /^[a-f0-9]{64}$/.test(firma) &&
    timingSafeEqual(Buffer.from(firma, 'hex'), Buffer.from(firmaPagina(referencia, token), 'hex'))
  );
}
export function enlacePayphone({ referencia, cuenta }: Cobro) {
  const firma = firmaPagina(referencia, cuenta.token);
  return `${configuracion.PAGOS_URL_PUBLICA}/api/v1/pagos/abrir?referencia=${referencia}&firma=${firma}`;
}
export function enlacePrueba(referencia: string) {
  const firma = firmaPagina(referencia);
  return `${configuracion.PAGOS_URL_PUBLICA}/api/v1/pagos/prueba?referencia=${referencia}&firma=${firma}`;
}

export class PasarelaSimulada implements PasarelaPagos {
  async preparar({ referencia }: Cobro) {
    return enlacePrueba(referencia);
  }
  async confirmar(_cobro: Cobro, aviso: AvisoPago) {
    if (aviso.aprobado === undefined) throw sinPasarela();
    return aviso.aprobado;
  }
  async devolver(_cobro: Cobro) {
    return true;
  }
}
export class PasarelaMemoria extends PasarelaSimulada {
  readonly devoluciones = new Set<string>();
  override async devolver({ referencia }: Cobro) {
    this.devoluciones.add(referencia);
    return true;
  }
}

const origenPayphone = 'https://pay.payphonetodoesposible.com';
async function enviar(ruta: string, token: string, cuerpo: object): Promise<unknown> {
  try {
    const respuesta = await fetch(origenPayphone + '/api/' + ruta, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(4500),
      redirect: 'error',
    });
    if (respuesta.ok) return await respuesta.json();
  } catch {
    // No propagar cuerpos, cabeceras ni errores de transporte al registro.
  }
  throw new ErrorNegocio('ANTICIPO_NO_DISPONIBLE', 503, 'La pasarela no está disponible');
}
function centavos(monto: string) {
  // El protocolo de Payphone exige un entero JSON. Decimal(10,2) cabe en un entero seguro.
  return parseInt(monto.replace('.', ''), 10);
}
const respuestaConfirmacion = z.object({
  transactionId: z.number().int(),
  clientTransactionId: z.string(),
  currency: z.literal('USD'),
  statusCode: z.number().int(),
  transactionStatus: z.string(),
  amount: z.number().int(),
  storeId: z.string().optional(),
});

export class PasarelaPayphone implements PasarelaPagos {
  async preparar({ referencia, monto, cuenta }: Cobro) {
    const importe = centavos(monto);
    const respuesta = await enviar('button/Prepare', cuenta.token, {
      clientTransactionId: referencia,
      storeId: cuenta.tienda,
      currency: 'USD',
      amount: importe,
      amountWithoutTax: importe,
      reference: 'Anticipo de prueba',
      responseUrl: configuracion.PAGOS_URL_PUBLICA + '/api/v1/pagos/retorno',
    });
    const datos = z.object({ payWithCard: z.url() }).safeParse(respuesta);
    if (!datos.success || new URL(datos.data.payWithCard).origin !== origenPayphone)
      throw sinPasarela();
    const url = new URL(datos.data.payWithCard);
    if (url.username || url.password) throw sinPasarela();
    return url.href;
  }

  async confirmar({ referencia, monto, cuenta }: Cobro, aviso: AvisoPago) {
    const id = z.coerce.number().int().positive().safeParse(aviso.transaccion);
    if (!id.success) throw sinPasarela();
    const respuesta = await enviar('button/V2/Confirm', cuenta.token, {
      id: id.data,
      clientTxId: referencia,
    });
    const resultado = respuestaConfirmacion.safeParse(respuesta);
    if (!resultado.success) throw sinPasarela();
    const datos = resultado.data;
    if (
      datos.transactionId !== id.data ||
      datos.clientTransactionId !== referencia ||
      datos.amount !== centavos(monto) ||
      (datos.storeId !== undefined && datos.storeId !== cuenta.tienda)
    )
      throw sinPasarela();
    if (datos.statusCode === 3 && datos.transactionStatus === 'Approved') return true;
    if (datos.statusCode === 2 && datos.transactionStatus === 'Canceled') return false;
    throw sinPasarela();
  }

  async devolver({ referencia, cuenta }: Cobro) {
    return (await enviar('Reverse/Client', cuenta.token, { clientId: referencia })) === true;
  }
}
// Modo `desactivada` (produccion sin Payphone): ningun metodo cobra, confirma ni devuelve.
export class PasarelaDesactivada implements PasarelaPagos {
  async preparar(): Promise<string> {
    throw sinPasarela();
  }
  async confirmar(): Promise<boolean> {
    throw sinPasarela();
  }
  async devolver(): Promise<boolean> {
    throw sinPasarela();
  }
}
const pasarelas: Record<Configuracion['PASARELA_PAGOS'] & string, PasarelaPagos> = {
  desactivada: new PasarelaDesactivada(),
  memoria: new PasarelaMemoria(),
  simulada: new PasarelaSimulada(),
  payphone: new PasarelaPayphone(),
};
export function pasarelaActual(): PasarelaPagos {
  return pasarelas[configuracion.PASARELA_PAGOS];
}
