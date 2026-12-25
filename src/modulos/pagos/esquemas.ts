import { z } from 'zod';

export {
  esquemaAceptarAnticipo,
  esquemaConsultaAnticipoPrevisto,
  esquemaEntradaCuentaPagos,
} from '../../compartido/contrato';
export const esquemaEvento = z.strictObject({ referencia: z.uuid(), aprobado: z.boolean() });
// El proveedor añade datos de la tarjeta y del pagador. Descartarlos antes del servicio.
export const esquemaNotificacion = z.object({
  ClientTransactionId: z.uuid(),
  TransactionId: z.number().int().positive(),
});
export const esquemaRetorno = z.strictObject({
  clientTransactionId: z.uuid(),
  id: z.coerce.number().int().positive(),
});
export const esquemaPagina = z.strictObject({
  referencia: z.uuid(),
  firma: z.string().regex(/^[0-9a-f]{64}$/),
});
export const esquemaDecision = z.strictObject({ accion: z.enum(['aprobar', 'rechazar']) });
