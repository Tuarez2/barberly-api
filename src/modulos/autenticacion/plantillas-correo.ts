// Plantillas HTML y texto plano en español con la marca Barlis para correos de cuenta (D-81).
// El displayName lo escribe el usuario: se escapa en HTML (& < > " ') y se sanea en HTML y texto
// para impedir etiquetas o enlaces inyectados (el unico enlace del correo es el de URL_PANEL).
import type { MensajeCorreo } from '../../compartido/envio-correo';
import { escaparHtml } from '../../compartido/escapar-html';

const COLORES = {
  fondo: '#F4EFE6',
  superficie: '#FBF8F2',
  tinta: '#1B1A17',
  secundario: '#5C574E',
  borde: '#DDD5C6',
  primario: '#9E2A2B',
  sobrePrimario: '#F4EFE6',
} as const;

// Quita caracteres de control, bidi/formato invisibles (\p{Cf}) y cualquier patron auto-enlazable
// (URLs con o sin esquema, protocol-relative, www., mailto:, correos y dominios) para que ningun
// cliente de correo convierta texto del displayName en un enlace clicable.
function neutralizarEnlaces(texto: string): string {
  return texto
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/\b(?:https?|ftp|javascript|data|mailto):\/\/\S*/gi, '')
    .replace(/\b(?:mailto|javascript|data|https?|ftp):\S*/gi, '')
    .replace(/\/\/\S*/g, '')
    .replace(/\bwww\.\S*/gi, '')
    .replace(/\S+@\S+/g, '')
    .replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?\b/gi, '')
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

interface DatosPlantilla {
  para: string;
  asunto: string;
  titulo: string;
  saludoHtml: string;
  saludoTexto: string;
  parrafos: readonly string[];
  // El aviso de correo cambiado no lleva boton ni enlace.
  boton?: { etiqueta: string; enlace: string };
  notaSeguridad: string;
}

function htmlBoton(boton: { etiqueta: string; enlace: string }): string {
  const enlaceHtml = escaparHtml(boton.enlace);
  return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px 0;">
            <tr>
              <td style="border-radius:10px;background-color:${COLORES.primario};">
                <a href="${enlaceHtml}" style="display:inline-block;padding:13px 22px;font-size:15px;font-weight:600;color:${COLORES.sobrePrimario};text-decoration:none;">${escaparHtml(boton.etiqueta)}</a>
              </td>
            </tr>
          </table>
          <p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:${COLORES.secundario};">Si el botón no funciona, copia y pega este enlace en tu navegador:</p>
          <p style="margin:0 0 20px;font-size:12px;line-height:1.5;word-break:break-all;color:${COLORES.tinta};">${enlaceHtml}</p>`;
}

function construirCorreo(datos: DatosPlantilla): MensajeCorreo {
  const tituloHtml = escaparHtml(datos.titulo);
  const botonHtml = datos.boton ? htmlBoton(datos.boton) : '';
  const parrafosHtml = datos.parrafos
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:${COLORES.secundario};">${escaparHtml(p)}</p>`,
    )
    .join('');

  const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escaparHtml(datos.asunto)}</title>
  </head>
  <body style="margin:0;padding:24px 16px;background-color:${COLORES.fondo};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${COLORES.tinta};">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;">
      <tr>
        <td style="padding:0 0 16px;">
          <span style="font-family:Georgia,'Times New Roman',serif;font-size:26px;font-weight:700;letter-spacing:-0.02em;color:${COLORES.tinta};">Barlis</span>
        </td>
      </tr>
      <tr>
        <td style="background-color:${COLORES.superficie};border:1px solid ${COLORES.borde};border-radius:14px;padding:28px 24px;">
          <h1 style="margin:0 0 12px;font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:1.25;color:${COLORES.tinta};">${tituloHtml}</h1>
          <p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:${COLORES.tinta};">${datos.saludoHtml}</p>
          ${parrafosHtml}
          ${botonHtml}
          <p style="margin:0;padding-top:16px;border-top:1px solid ${COLORES.borde};font-size:12px;line-height:1.5;color:${COLORES.secundario};">${escaparHtml(datos.notaSeguridad)}</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const texto = [
    'Barlis',
    '',
    datos.titulo,
    '',
    datos.saludoTexto,
    '',
    ...datos.parrafos,
    '',
    ...(datos.boton ? [`${datos.boton.etiqueta}: ${datos.boton.enlace}`, ''] : []),
    datos.notaSeguridad,
  ].join('\n');

  return { para: datos.para, asunto: datos.asunto, html, texto };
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
    asunto: 'Verifica tu correo en Barlis',
    titulo: 'Verifica tu correo',
    saludoHtml: nombreHtml ? `Hola, ${nombreHtml}:` : 'Hola:',
    saludoTexto: nombreTexto ? `Hola, ${nombreTexto}:` : 'Hola:',
    parrafos: [
      'Confirma tu dirección de correo para terminar de activar tu cuenta en Barlis.',
      'Cuando termines, vuelve a la app y toca «Ya verifiqué» (o entra al panel web si eres propietario).',
    ],
    boton: { etiqueta: 'Verificar mi correo', enlace: entrada.enlace },
    notaSeguridad:
      'Si no creaste una cuenta en Barlis, puedes ignorar este correo. El enlace es de un solo uso y caduca automáticamente.',
  });
}

export function plantillaRecuperarClave(entrada: { para: string; enlace: string }): MensajeCorreo {
  return construirCorreo({
    para: entrada.para,
    asunto: 'Restablece tu contraseña en Barlis',
    titulo: 'Crea una nueva contraseña',
    saludoHtml: 'Hola:',
    saludoTexto: 'Hola:',
    parrafos: [
      'Recibimos una solicitud para restablecer la contraseña de tu cuenta en Barlis.',
      'Abre el siguiente enlace para elegir una contraseña nueva.',
    ],
    boton: { etiqueta: 'Crear nueva contraseña', enlace: entrada.enlace },
    notaSeguridad:
      'Si no pediste cambiar tu contraseña, puedes ignorar este correo con tranquilidad: tu contraseña actual seguirá funcionando.',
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
    asunto: 'Confirma tu correo nuevo en Barlis',
    titulo: 'Confirma tu correo nuevo',
    saludoHtml: nombreHtml ? `Hola, ${nombreHtml}:` : 'Hola:',
    saludoTexto: nombreTexto ? `Hola, ${nombreTexto}:` : 'Hola:',
    parrafos: [
      'Pediste entrar a Barlis con esta dirección de correo.',
      'El cambio se hace al abrir el enlace. Después, vuelve a la app y toca «Ya lo confirmé».',
    ],
    boton: { etiqueta: 'Usar este correo', enlace: entrada.enlace },
    notaSeguridad:
      'Si no pediste este cambio, ignora este correo: la cuenta sigue como está. El enlace es de un solo uso y caduca automáticamente.',
  });
}

// El correo nuevo nunca se escribe completo.
function ocultarCorreo(correo: string): string {
  const [usuario = '', dominio = ''] = correo.split('@');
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
    asunto: 'El correo de tu cuenta de Barlis cambió',
    titulo: 'Tu correo de acceso cambió',
    saludoHtml: nombreHtml ? `Hola, ${nombreHtml}:` : 'Hola:',
    saludoTexto: nombreTexto ? `Hola, ${nombreTexto}:` : 'Hola:',
    parrafos: [
      `Desde ahora tu cuenta de Barlis usa ${ocultarCorreo(entrada.correoNuevo)} para entrar.`,
      'Si fuiste tú, no tienes que hacer nada.',
    ],
    notaSeguridad:
      'Si no fuiste tú: a este correo llega también un aviso de Firebase con un enlace para deshacer el cambio. Después, cambia tu contraseña.',
  });
}
