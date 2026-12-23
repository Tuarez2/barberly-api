// Entrada de `npm run evaluar:cortes` (D-130). Lo demas, en src/herramientas/evaluar-cortes/.
import { homedir } from 'node:os';
import { join } from 'node:path';

// Antes de cargar nada: en produccion ni siquiera se lee la configuracion.
if (process.env.NODE_ENV === 'production') {
  process.stderr.write('evaluar:cortes es una herramienta local: no corre en producción.\n');
  process.exit(1);
}

const { configuracion } = await import('../src/compartido/configuracion');
const { ProveedorGemini } = await import('../src/compartido/proveedores-ia/proveedor-gemini');
const { evaluarCortes, TIEMPO_MAXIMO_EVALUACION_MS } =
  await import('../src/herramientas/evaluar-cortes/evaluar');

process.exitCode = await evaluarCortes({
  argv: process.argv.slice(2),
  entorno: process.env,
  configuracion,
  // Fuera de los tres repositorios.
  carpetaBase: join(homedir(), 'Escritorio', 'Barberly', 'evaluacion-cortes'),
  // npm cambia de carpeta; INIT_CWD es desde donde se escribio el comando.
  directorioActual: process.env.INIT_CWD ?? process.cwd(),
  escribir: (linea) => process.stdout.write(`${linea}\n`),
  // Sin modelo de respaldo: una llamada por imagen y ningun reintento.
  crearProveedor: (alUsar, modeloImagen, razonamiento) =>
    new ProveedorGemini(
      configuracion.GEMINI_API_KEY ?? '',
      configuracion.GEMINI_MODELO,
      modeloImagen,
      {
        tiempoMaximoMs: TIEMPO_MAXIMO_EVALUACION_MS,
        alUsar,
        razonamientoImagen: razonamiento ?? undefined,
      },
    ),
});
