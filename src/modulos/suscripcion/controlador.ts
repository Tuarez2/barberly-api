import type { Request, Response } from 'express';

import type { EntradaPagoSuscripcion } from '../../compartido/contrato';
import * as servicio from './servicio';

export async function consultar(req: Request, res: Response) {
  res.set('Cache-Control', 'no-store').json({
    datos: await servicio.consultarSuscripcion(req.contextoBarberia!.barberiaId),
  });
}

export async function prepararPago(req: Request, res: Response) {
  const datos = await servicio.prepararPago(
    req.contextoBarberia!.barberiaId,
    req.usuario!.id,
    req.validado as EntradaPagoSuscripcion,
  );
  res.set('Cache-Control', 'no-store').status(201).json({ datos });
}

export async function paginaPrueba(req: Request, res: Response) {
  const { referencia, firma } = req.validado as { referencia: string; firma: string };
  const orden = await servicio.consultarPago(referencia, firma);
  const plan = orden.plan === 'PRO' ? 'Pro' : 'Básico';
  const contenido = orden.confirmadoEn
    ? '<p>El plan ya está activo. Regresa al panel.</p>'
    : `<p>Activa un mes del plan ${plan} en la simulación. No se cobrará dinero.</p>
       <form method="post"><button type="submit">Confirmar pago de prueba</button></form>`;
  res
    .set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
    .type('html')
    .send(
      `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
    <title>Suscripción Barlis</title><body><main><h1>MODO DE PRUEBA</h1>${contenido}</main></body></html>`,
    );
}

export async function confirmarPrueba(req: Request, res: Response) {
  const { referencia, firma } = req.validado as { referencia: string; firma: string };
  await servicio.confirmarPago(referencia, firma);
  res
    .set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
    .type('text')
    .send('MODO DE PRUEBA. Plan activado. Regresa al panel para consultar la suscripción.');
}
