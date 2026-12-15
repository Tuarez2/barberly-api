import { parseArgs } from 'node:util';
import { z } from 'zod';

import { BARBERIAS_DEMO } from '../../../prisma/semilla-demo-datos';
import { baseDatos } from '../../compartido/base-datos';
import {
  esquemaPlanSuscripcion,
  esquemaSeleccionBarberos,
  esquemaUuid,
} from '../../compartido/contrato';
import { administrarSuscripcion, type AccionAdministrativa } from './servicio';

export async function ejecutarAdministracionSuscripcion(argumentos: string[]) {
  const { values: opciones, positionals: posiciones } = parseArgs({
    allowPositionals: true,
    args: argumentos,
    options: {
      barberia: { type: 'string', multiple: true },
      demo: { type: 'boolean' },
      hasta: { type: 'string' },
      plan: { type: 'string' },
      barbero: { type: 'string', multiple: true },
      motivo: { type: 'string' },
      operador: { type: 'string' },
      confirmar: { type: 'boolean' },
    },
  });
  if (posiciones.length !== 1) throw new Error('Indica activar, cambiar-plan o extender');
  const accion = z.enum(['activar', 'cambiar-plan', 'extender']).parse(posiciones[0]);
  const operador = z.string().trim().min(1).max(120).parse(opciones.operador);
  const motivo = z.string().trim().min(1).max(500).parse(opciones.motivo);
  const ids = z.array(esquemaUuid).parse(opciones.barberia ?? []);
  if (opciones.demo) {
    if (accion !== 'extender') throw new Error('--demo solo se admite para extender');
    const demo = await baseDatos.barberia.findMany({
      where: {
        activo: true,
        OR: BARBERIAS_DEMO.map(({ nombre, direccion }) => ({ nombre, direccion })),
      },
      select: { id: true },
    });
    if (!demo.length) throw new Error('No se encontraron barberías de la semilla demo');
    ids.push(...demo.map(({ id }) => id));
  }
  if (!ids.length) throw new Error('Indica al menos un --barberia UUID o usa --demo');
  if (accion === 'extender' ? opciones.plan || opciones.barbero : opciones.hasta) {
    throw new Error('Los argumentos no corresponden a la acción');
  }
  const entrada: AccionAdministrativa =
    accion === 'extender'
      ? { accion, hasta: z.iso.date().parse(opciones.hasta) }
      : {
          accion,
          plan: esquemaPlanSuscripcion.parse(opciones.plan?.toUpperCase()),
          perfilesActivos: esquemaSeleccionBarberos.optional().parse(opciones.barbero),
        };
  const aplicar = opciones.confirmar === true;
  const cambios = await administrarSuscripcion(ids, entrada, { operador, motivo }, aplicar);
  return { simulacion: !aplicar, cambios };
}
