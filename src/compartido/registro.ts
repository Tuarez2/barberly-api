import pino from 'pino';

// Un error de PostgreSQL puede traer la fila completa ("Failing row contains (...)"): se tapa.
const FILA_FALLIDA = /Failing row contains \([^)]*\)/g;
const ocultarFila = (texto: unknown) =>
  typeof texto === 'string'
    ? texto.replace(FILA_FALLIDA, 'Failing row contains ([oculto])')
    : texto;

export const registro = pino({
  serializers: {
    err: (error: Error) => {
      const serializado = pino.stdSerializers.err(error);
      return {
        ...serializado,
        message: ocultarFila(serializado.message),
        stack: ocultarFila(serializado.stack),
      };
    },
  },
  level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
  redact: {
    paths: [
      ...[
        'tienda',
        'token',
        'cifrado',
        'PAGOS_CLAVE_CIFRADO',
        'PAGOS_SECRETO_WEBHOOK',
        'urlPago',
        'firma',
      ].flatMap((campo) => [campo, `*.${campo}`, `*.*.${campo}`]),
      'authorization',
      'clave',
      'tokenHash',
      'claveHash',
      'tokenAcceso',
      'tokenRenovacion',
      'imagen',
      'codigo',
      'codigoHash',
      'claveNueva',
      'claveActual',
      'oobCode',
      'idToken',
      'CORREO_SMTP_CLAVE',
      'FIREBASE_CUENTA_SERVICIO_JSON',
      '*.authorization',
      '*.clave',
      '*.tokenHash',
      '*.claveHash',
      '*.tokenAcceso',
      '*.tokenRenovacion',
      '*.imagen',
      '*.codigo',
      '*.codigoHash',
      '*.claveNueva',
      '*.claveActual',
      '*.oobCode',
      '*.idToken',
      // Privacidad (D-67): datos de clientes sin cuenta, tambien en cuerpos y errores.
      'telefono',
      'nombreCliente',
      'telefonoCliente',
      '*.telefono',
      '*.nombreCliente',
      '*.telefonoCliente',
      '*.*.telefono',
      '*.*.nombreCliente',
      '*.*.telefonoCliente',
      'err.detail',
      'err.meta',
    ],
    censor: '[oculto]',
  },
});
