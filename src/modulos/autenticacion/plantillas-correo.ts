// Plantillas HTML y texto plano en español con la marca Barlis para correos de cuenta (D-81, D-151).
// El displayName lo escribe el usuario: se escapa en HTML (& < > " ') y se sanea en HTML y texto
// para impedir etiquetas o enlaces inyectados (el unico enlace del correo es el de URL_PANEL).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { AdjuntoCorreo, MensajeCorreo } from '../../compartido/envio-correo';
import { escaparHtml } from '../../compartido/escapar-html';

export const CID_LOGO_CORREO = 'logo-barlis';

const COLORES = {
  fondo: '#F4EFE6',
  superficie: '#FBF8F2',
  tinta: '#1B1A17',
  secundario: '#5C574E',
  borde: '#DDD5C6',
  bordeSecundario: '#A89F8E',
  primario: '#9E2A2B',
  sobrePrimario: '#F4EFE6',
  laton: '#B08D57',
  latonTexto: '#7A5C2E',
} as const;

const FUENTE_TEXTO = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const FUENTE_TITULO = "Georgia,'Times New Roman',serif";

// Franja superior de barbería (24 segmentos alternando rojo, fondo, latón y fondo).
const FRANJA_BARBERIA = Array.from(
  { length: 6 },
  () =>
    `<td style="height:6px;line-height:6px;font-size:0;background-color:${COLORES.primario};">&nbsp;</td>` +
    `<td style="height:6px;line-height:6px;font-size:0;background-color:${COLORES.fondo};">&nbsp;</td>` +
    `<td style="height:6px;line-height:6px;font-size:0;background-color:${COLORES.laton};">&nbsp;</td>` +
    `<td style="height:6px;line-height:6px;font-size:0;background-color:${COLORES.fondo};">&nbsp;</td>`,
).join('');

let logoCorreoCache: Buffer | null = null;

// Resuelve assets/marca/logo-correo.png tanto en desarrollo (src/modulos/autenticacion)
// como compilado en dist/ (dist/servidor.js).
function cargarLogoCorreo(): Buffer {
  if (logoCorreoCache) return logoCorreoCache;
  const directorioActual = dirname(fileURLToPath(import.meta.url));
  const candidatas = [
    resolve(directorioActual, '../../../assets/marca/logo-correo.png'),
    resolve(directorioActual, '../assets/marca/logo-correo.png'),
    resolve(process.cwd(), 'assets/marca/logo-correo.png'),
  ];
  const ruta = candidatas.find((candidata) => existsSync(candidata));
  if (!ruta) {
    throw new Error('No se encontró assets/marca/logo-correo.png para los correos de Barlis');
  }
  logoCorreoCache = readFileSync(ruta);
  return logoCorreoCache;
}

function adjuntoLogo(): AdjuntoCorreo {
  return {
    nombreArchivo: 'logo-barlis.png',
    contenido: cargarLogoCorreo(),
    tipoContenido: 'image/png',
    cid: CID_LOGO_CORREO,
  };
}

// Quita caracteres de control, bidi/formato invisibles (\p{Cf}) y cualquier patron auto-enlazable
// (URLs con o sin esquema, protocol-relative, www., mailto:, correos y dominios) para que ningun
// cliente de correo convierta texto del displayName en un enlace clicable.
function neutralizarEnlaces(texto: string): string {
  return texto
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/(?:https?|ftp|javascript|data|mailto):\/\/\S*/gi, '')
    .replace(/(?:mailto|javascript|data|https?|ftp):\S*/gi, '')
    .replace(/\/\/\S*/g, '')
    .replace(/(?:^|[^a-z0-9-])www\.\S*/gi, ' ')
    .replace(/\S+@\S+/g, '')
    .replace(/[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}-]+)+(?:\/\S*)?/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

// Para texto plano: ademas de neutralizar enlaces, quita delimitadores HTML (< > ") conservando '.
function sanitizarNombreTexto(nombre: string | undefined): string {
  if (!nombre) return '';
  return neutralizarEnlaces(nombre).replace(/[<>"]/g, '').replace(/\s+/g, ' ').trim();
}

// Para HTML: neutraliza esquemas/URLs y escapa estrictamente & < > " '.
function sanitizarNombreHtml(nombre: string | undefined): string {
  if (!nombre) return '';
  const limpio = neutralizarEnlaces(nombre);
  return limpio ? escaparHtml(limpio) : '';
}

interface RecuadroNota {
  rotulo: string;
  texto: string;
}

interface DatosPlantilla {
  para: string;
  asunto: string;
  vistaPrevia: string;
  rotulo: string;
  tituloAntes: string;
  tituloCursiva: string;
  tituloDespues?: string;
  saludoHtml: string;
  saludoTexto: string;
  parrafos: readonly string[];
  // El aviso de correo cambiado no lleva boton ni enlace.
  boton?: { etiqueta: string; enlace: string };
  recuadro?: RecuadroNota;
  notaSeguridad: string;
}

function htmlBoton(boton: { etiqueta: string; enlace: string }): string {
  const enlaceHtml = escaparHtml(boton.enlace);
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:22px 0 24px;">
                <tr>
                  <td style="background-color:${COLORES.primario};border-radius:12px;">
                    <a href="${enlaceHtml}" style="display:inline-block;padding:15px 28px;font-family:${FUENTE_TEXTO};font-size:16px;line-height:1.2;font-weight:600;color:${COLORES.sobrePrimario};text-decoration:none;border-radius:12px;">${escaparHtml(boton.etiqueta)}</a>
                  </td>
                </tr>
              </table>`;
}

function htmlRecuadro(recuadro: RecuadroNota): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px;">
                <tr>
                  <td style="border:1.5px dashed ${COLORES.bordeSecundario};border-radius:12px;padding:14px 16px;">
                    <div style="font-family:${FUENTE_TEXTO};font-size:11px;line-height:1.3;font-weight:600;letter-spacing:0.09em;color:${COLORES.latonTexto};margin:0 0 4px;">${escaparHtml(recuadro.rotulo)}</div>
                    <div style="font-family:${FUENTE_TEXTO};font-size:15px;line-height:1.5;color:${COLORES.tinta};">${escaparHtml(recuadro.texto)}</div>
                  </td>
                </tr>
              </table>`;
}

function htmlEnlaceRespaldo(enlace: string): string {
  const enlaceHtml = escaparHtml(enlace);
  return `<div style="font-family:${FUENTE_TEXTO};font-size:12px;line-height:1.5;color:${COLORES.secundario};margin:0 0 18px;">¿El botón no abre? Copia este enlace:<br /><span style="color:${COLORES.tinta};word-break:break-all;">${enlaceHtml}</span></div>`;
}

function construirCorreo(datos: DatosPlantilla): MensajeCorreo {
  const tituloDespues = datos.tituloDespues ?? '.';
  const tituloTexto = `${datos.tituloAntes}${datos.tituloCursiva}${tituloDespues}`;
  const tituloHtml = `${escaparHtml(datos.tituloAntes)}<i style="font-style:italic;">${escaparHtml(datos.tituloCursiva)}</i>${escaparHtml(tituloDespues)}`;
  const parrafosHtml = datos.parrafos
    .map(
      (p) =>
        `<p style="margin:0 0 10px;font-family:${FUENTE_TEXTO};font-size:16px;line-height:1.55;color:${COLORES.secundario};">${escaparHtml(p)}</p>`,
    )
    .join('');
  const botonHtml = datos.boton ? htmlBoton(datos.boton) : '';
  const recuadroHtml = datos.recuadro ? htmlRecuadro(datos.recuadro) : '';
  const respaldoHtml = datos.boton ? htmlEnlaceRespaldo(datos.boton.enlace) : '';

  const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escaparHtml(datos.asunto)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:${COLORES.fondo};font-family:${FUENTE_TEXTO};color:${COLORES.tinta};">
    <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${COLORES.fondo};mso-hide:all;">${escaparHtml(datos.vistaPrevia)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:${COLORES.fondo};">
      <tr>
        <td align="center" style="padding:24px 12px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;margin:0 auto;">
            <tr>
              <td>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:${COLORES.superficie};border:1px solid ${COLORES.borde};border-radius:16px;overflow:hidden;">
                  <tr>
                    <td style="background-color:${COLORES.tinta};padding:20px 24px 16px;">
                      <img src="cid:${CID_LOGO_CORREO}" alt="Barlis" width="94" height="30" style="display:block;border:0;width:94px;height:30px;font-family:${FUENTE_TITULO};font-size:22px;font-weight:700;color:${COLORES.fondo};" />
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                        <tr>${FRANJA_BARBERIA}</tr>
                      </table>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:28px 24px 24px;">
                      <div style="font-family:${FUENTE_TEXTO};font-size:11px;line-height:1.3;font-weight:600;letter-spacing:0.09em;color:${COLORES.latonTexto};margin:0 0 8px;">${escaparHtml(datos.rotulo)}</div>
                      <h1 style="margin:0 0 16px;font-family:${FUENTE_TITULO};font-size:28px;line-height:1.15;font-weight:700;color:${COLORES.tinta};">${tituloHtml}</h1>
                      <p style="margin:0 0 10px;font-family:${FUENTE_TEXTO};font-size:16px;line-height:1.5;font-weight:600;color:${COLORES.tinta};">${datos.saludoHtml}</p>
                      ${parrafosHtml}
                      ${botonHtml}
                      ${recuadroHtml}
                      ${respaldoHtml}
                      <div style="border-top:1px solid ${COLORES.borde};padding-top:14px;font-family:${FUENTE_TEXTO};font-size:12px;line-height:1.5;color:${COLORES.secundario};">${escaparHtml(datos.notaSeguridad)}</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:14px 0;font-family:${FUENTE_TEXTO};font-size:12px;line-height:1.4;color:${COLORES.secundario};">Barlis · <span style="font-family:${FUENTE_TITULO};font-style:italic;font-size:13px;">Reserva tu corte</span></td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const texto = [
    'Barlis',
    '',
    tituloTexto,
    '',
    datos.saludoTexto,
    '',
    ...datos.parrafos,
    '',
    ...(datos.boton ? [`${datos.boton.etiqueta}: ${datos.boton.enlace}`, ''] : []),
    ...(datos.recuadro ? [`${datos.recuadro.rotulo}: ${datos.recuadro.texto}`, ''] : []),
    datos.notaSeguridad,
    '',
    'Barlis · Reserva tu corte',
  ].join('\n');

  return {
    para: datos.para,
    asunto: datos.asunto,
    html,
    texto,
    adjuntos: [adjuntoLogo()],
  };
}

export function plantillaVerificarCorreo(entrada: {
  para: string;
  nombre?: string;
  enlace: string;
}): MensajeCorreo {
  const nombreHtml = sanitizarNombreHtml(entrada.nombre);
  const nombreTexto = sanitizarNombreTexto(entrada.nombre);
  return construirCorreo({
    para: entrada.para,
    asunto: 'Ya casi entras a Barlis — confirma tu correo',
    vistaPrevia: 'Solo falta saber que este correo es tuyo. Es un toque y listo.',
    rotulo: 'TU CUENTA',
    tituloAntes: 'Ya casi ',
    tituloCursiva: 'entras',
    saludoHtml: nombreHtml ? `Hola, ${nombreHtml}:` : 'Hola:',
    saludoTexto: nombreTexto ? `Hola, ${nombreTexto}:` : 'Hola:',
    parrafos: ['Solo falta saber que este correo es tuyo. Es un toque y listo.'],
    boton: { etiqueta: 'Confirmar mi correo', enlace: entrada.enlace },
    recuadro: {
      rotulo: 'DESPUÉS',
      texto: 'Vuelve a la pantalla donde creaste tu cuenta. Entrarás automáticamente.',
    },
    notaSeguridad:
      '¿No creaste una cuenta en Barlis? Ignora este mensaje y no pasará nada. El enlace sirve una sola vez.',
  });
}

export function plantillaRecuperarClave(entrada: { para: string; enlace: string }): MensajeCorreo {
  return construirCorreo({
    para: entrada.para,
    asunto: 'A cualquiera se le olvida — crea una contraseña nueva en Barlis',
    vistaPrevia: 'Crea una contraseña nueva y sigue con lo tuyo.',
    rotulo: 'TU CONTRASEÑA',
    tituloAntes: 'A cualquiera se le ',
    tituloCursiva: 'olvida',
    saludoHtml: 'Hola:',
    saludoTexto: 'Hola:',
    parrafos: [
      'Crea una contraseña nueva y sigue con lo tuyo.',
      'Al guardarla cerraremos tu sesión en todos tus dispositivos.',
    ],
    boton: { etiqueta: 'Crear contraseña nueva', enlace: entrada.enlace },
    notaSeguridad: '¿No la pediste? Ignora este correo: tu contraseña actual sigue funcionando.',
  });
}

// D-139: enlace al correo nuevo; el correo cambia solo al abrirlo.
export function plantillaCambiarCorreo(entrada: {
  para: string;
  nombre: string;
  enlace: string;
}): MensajeCorreo {
  const nombreHtml = sanitizarNombreHtml(entrada.nombre);
  const nombreTexto = sanitizarNombreTexto(entrada.nombre);
  return construirCorreo({
    para: entrada.para,
    asunto: 'Correo nuevo en Barlis — confirma esta dirección',
    vistaPrevia: 'Pediste entrar a Barlis con esta dirección. El cambio se hace al tocar el botón.',
    rotulo: 'TU CORREO',
    tituloAntes: 'Correo ',
    tituloCursiva: 'nuevo',
    saludoHtml: nombreHtml ? `Hola, ${nombreHtml}:` : 'Hola:',
    saludoTexto: nombreTexto ? `Hola, ${nombreTexto}:` : 'Hola:',
    parrafos: ['Pediste entrar a Barlis con esta dirección. El cambio se hace al tocar el botón.'],
    boton: { etiqueta: 'Usar este correo', enlace: entrada.enlace },
    recuadro: {
      rotulo: 'DESPUÉS',
      texto: 'Vuelve a Barlis y toca «Ya lo confirmé».',
    },
    notaSeguridad:
      '¿No pediste este cambio? Ignora este correo: tu cuenta sigue como está. El enlace sirve una sola vez.',
  });
}

// El correo nuevo nunca se escribe completo.
function ocultarCorreo(correo: string): string {
  const limpio = correo.replace(/[\p{Cc}\p{Cf}]+/gu, '').trim();
  const [usuario = '', dominio = ''] = limpio.split('@');
  return `${usuario.slice(0, 1)}•••@${dominio}`;
}

// D-139: aviso al correo anterior. Sin enlaces.
export function plantillaCorreoCambiado(entrada: {
  para: string;
  nombre: string;
  correoNuevo: string;
}): MensajeCorreo {
  const nombreHtml = sanitizarNombreHtml(entrada.nombre);
  const nombreTexto = sanitizarNombreTexto(entrada.nombre);
  return construirCorreo({
    para: entrada.para,
    asunto: 'Tu correo de acceso en Barlis cambió',
    vistaPrevia: `Ahora entras a Barlis con ${ocultarCorreo(entrada.correoNuevo)}.`,
    rotulo: 'SEGURIDAD',
    tituloAntes: 'Tu correo de acceso ',
    tituloCursiva: 'cambió',
    saludoHtml: nombreHtml ? `Hola, ${nombreHtml}:` : 'Hola:',
    saludoTexto: nombreTexto ? `Hola, ${nombreTexto}:` : 'Hola:',
    parrafos: [
      `Ahora entras a Barlis con ${ocultarCorreo(entrada.correoNuevo)}.`,
      'Si fuiste tú, no tienes que hacer nada.',
    ],
    recuadro: {
      rotulo: 'SI NO FUISTE TÚ',
      texto:
        'Busca el aviso de Firebase que llegó a este correo, usa su enlace para deshacer el cambio y luego cambia tu contraseña.',
    },
    notaSeguridad: 'Este mensaje no lleva enlaces, por tu seguridad.',
  });
}
