import type { Request, Response } from 'express';
import { z } from 'zod';

import type {
  ConsultaDevoluciones,
  EntradaCuentaPagos,
  EntradaMarcarDevolucion,
  EntradaResponderDevolucion,
} from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { esquemaDecision, esquemaPagina, esquemaRetorno } from './esquemas';
import * as devolucionServicio from './devoluciones';
import * as servicio from './servicio';

export async function cuenta(req: Request, res: Response) {
  const datos = await servicio.estadoCuenta(req.contextoBarberia!.barberiaId);
  res.json({ datos });
}
export async function conectar(req: Request, res: Response) {
  const datos = await servicio.conectar(
    req.contextoBarberia!.barberiaId,
    req.usuario!.id,
    req.validado as EntradaCuentaPagos,
  );
  res.json({ datos });
}
export async function anticipo(req: Request, res: Response) {
  const id = z.uuid().safeParse(req.params.id);
  if (!id.success) throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa cita');
  const datos = await servicio.iniciarCobro(req.usuario!.id, id.data);
  res.set('Cache-Control', 'no-store').status(201).json({ datos });
}
function idDevolucion(valor: unknown) {
  const id = z.uuid().safeParse(valor);
  if (!id.success) throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos esa devolución');
  return id.data.toLowerCase();
}

export async function devoluciones(req: Request, res: Response) {
  res
    .set('Cache-Control', 'no-store')
    .json(
      await devolucionServicio.listarDevoluciones(
        req.contextoBarberia!.barberiaId,
        req.validado as ConsultaDevoluciones,
      ),
    );
}

export async function marcarDevolucion(req: Request, res: Response) {
  const datos = await devolucionServicio.marcarDevolucion(
    req.contextoBarberia!.barberiaId,
    idDevolucion(req.params.pagoId),
    req.usuario!.id,
    req.validado as EntradaMarcarDevolucion,
  );
  res.set('Cache-Control', 'no-store').json({ datos });
}

export async function devolucion(req: Request, res: Response) {
  const datos = await devolucionServicio.consultarDevolucion(
    req.usuario!.id,
    idDevolucion(req.params.id),
  );
  res.set('Cache-Control', 'no-store').json({ datos });
}

export async function responderDevolucion(req: Request, res: Response) {
  const datos = await devolucionServicio.responderDevolucion(
    req.usuario!.id,
    idDevolucion(req.params.id),
    req.validado as EntradaResponderDevolucion,
  );
  res.set('Cache-Control', 'no-store').json({ datos });
}

export async function webhook(req: Request, res: Response) {
  const cuerpo = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  res.json(await servicio.webhook(cuerpo, req.get('X-Firma') ?? ''));
}
export async function retorno(req: Request, res: Response) {
  const aviso = req.validado as z.infer<typeof esquemaRetorno>;
  await servicio.retorno(aviso.clientTransactionId, aviso.id);
  res.type('text').send('Modo de prueba. Regresa a Barlis para ver el estado de la cita.');
}

export async function prueba(req: Request, res: Response) {
  const { referencia, firma } = req.validado as z.infer<typeof esquemaPagina>;
  const monto = await servicio.validarPagina(referencia, firma);
  res.set('Cache-Control', 'no-store').type('html').send(`<!doctype html>
  <html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Anticipo de prueba · Barlis</title>
  <style>body{background:#f4efe6;color:#1b1a17;font:1.1rem system-ui;margin:0;padding:1.5rem}
  main{max-width:25rem;margin:10vh auto}strong{color:#9e2a2b}h1{font:700 2.2rem Georgia}
  button{width:100%;padding:1rem;border:1px solid #9e2a2b;border-radius:12px;font:inherit;margin-top:1rem;background:#9e2a2b;color:white;cursor:pointer}
  button+button{color:#9e2a2b;background:transparent}</style></head>
  <body><main><strong>MODO DE PRUEBA</strong><h1>Anticipo de $${monto}</h1>
  <p>Simula el pago de tu reserva en Barlis. No se cobrará dinero.</p>
  <form method="post"><button name="accion" value="aprobar">Aprobar</button>
  <button name="accion" value="rechazar">Rechazar</button></form></main></body></html>`);
}
export async function decidir(req: Request, res: Response) {
  const { referencia, firma } = req.validado as z.infer<typeof esquemaPagina>;
  const entrada = esquemaDecision.safeParse(req.body);
  if (!entrada.success) throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Selecciona una opción');
  await servicio.simular(referencia, firma, entrada.data.accion === 'aprobar');
  res
    .set('Cache-Control', 'no-store')
    .type('text')
    .send('MODO DE PRUEBA · Regresa a Barlis para consultar el estado de tu reserva.');
}

export async function abrir(req: Request, res: Response) {
  const { referencia, firma } = req.validado as z.infer<typeof esquemaPagina>;
  const url = await servicio.abrirPayphone(referencia, firma);
  const destino = url.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'origin' }).type('html')
    .send(`<!doctype html>
    <html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Anticipo de prueba · Barlis</title></head><body style="font:1.2rem system-ui;margin:2rem">
    <main><strong>MODO DE PRUEBA</strong><h1>Anticipo de reserva</h1>
    <p>Usa exclusivamente los datos de prueba de Payphone.</p>
    <a href="${destino}" referrerpolicy="origin">Continuar en Payphone</a></main></body></html>`);
}
