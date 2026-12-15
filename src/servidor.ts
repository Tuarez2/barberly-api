import { validarInicioPagos } from './compartido/pasarelas/cuentas';
import { app } from './app';
import { baseDatos } from './compartido/base-datos';
import { configuracion } from './compartido/configuracion';
import { resumenConfiguracionIa } from './compartido/proveedores-ia/variables';
import { registro } from './compartido/registro';
import { detenerTareas, iniciarTareas } from './tareas';

await validarInicioPagos();
const servidor = app.listen(configuracion.PUERTO, () => {
  registro.info(`API en el puerto ${configuracion.PUERTO}`);
  registro.info(resumenConfiguracionIa(configuracion), 'Configuracion de IA efectiva');
  void iniciarTareas().catch((error: unknown) => {
    registro.error(
      { error: error instanceof Error ? error.message : 'desconocido' },
      'Fallo critico al iniciar las tareas programadas',
    );
    process.exit(1);
  });
});
// Evita cierres a los 5 s (default de Node) en sockets keep-alive reutilizados por OkHttp/Android.
servidor.keepAliveTimeout = 65_000;
servidor.headersTimeout = 66_000;

// Registra rechazos de Node antes de Express (sin cabeceras ni cuerpo, RN-27).
// Se usa `errorRed` (no `codigo`) porque el registro redacta la clave `codigo`.
servidor.on('clientError', (error: NodeJS.ErrnoException, socket) => {
  const errorRed = error.code ?? error.name ?? 'DESCONOCIDO';
  registro.warn({ modulo: 'servidor', errorRed }, 'Error de cliente HTTP antes de Express');
  if (errorRed === 'ECONNRESET' || !socket.writable) {
    socket.destroy();
    return;
  }
  socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

let cerrando = false;

async function cerrarOrdenadamente(senal: NodeJS.Signals): Promise<void> {
  if (cerrando) return;
  cerrando = true;
  registro.info({ senal }, 'Deteniendo API');
  try {
    await new Promise<void>((resolver, rechazar) => {
      servidor.close((error) => (error ? rechazar(error) : resolver()));
    });
    await detenerTareas();
    await baseDatos.$disconnect();
    process.exit(0);
  } catch (error) {
    registro.error(
      { error: error instanceof Error ? error.message : 'desconocido' },
      'Error al detener la API',
    );
    process.exit(1);
  }
}

process.on('SIGINT', () => {
  void cerrarOrdenadamente('SIGINT');
});
process.on('SIGTERM', () => {
  void cerrarOrdenadamente('SIGTERM');
});
