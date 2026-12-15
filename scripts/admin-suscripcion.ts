import { z } from 'zod';

import { baseDatos } from '../src/compartido/base-datos';
import { ErrorNegocio } from '../src/compartido/errores';
import { ejecutarAdministracionSuscripcion } from '../src/modulos/suscripcion/administracion-local';

ejecutarAdministracionSuscripcion(process.argv.slice(2))
  .then((resultado) => {
    process.stdout.write(JSON.stringify(resultado, null, 2) + '\n');
  })
  .catch((error: unknown) => {
    const mensaje =
      error instanceof ErrorNegocio ||
      error instanceof z.ZodError ||
      (error instanceof Error && !error.name.includes('Prisma'))
        ? error.message
        : 'No se pudo completar la operación';
    process.stderr.write(mensaje + '\n');
    process.exitCode = 1;
  })
  .finally(() => baseDatos.$disconnect());
