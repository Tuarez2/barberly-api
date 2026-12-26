// T10.340 (D-151): pruebas de las 4 plantillas de correo con identidad Barlis, adjunto inline PNG,
// saneo de nombres con HTML/enlaces, saludo sin nombre, vista previa y un solo destino de enlace.
import nodemailer from 'nodemailer';
import { describe, expect, it, vi } from 'vitest';

import { crearEnvioCorreoSmtp } from '../../compartido/envio-correo';
import {
  CID_LOGO_CORREO,
  plantillaCambiarCorreo,
  plantillaCorreoCambiado,
  plantillaRecuperarClave,
  plantillaVerificarCorreo,
} from './plantillas-correo';

const ENLACE = 'https://panel.barlis.test/accion-cuenta?mode=verifyEmail&oobCode=ABC123';
const NOMBRE_MALICIOSO =
  'Luis <script>alert(1)</script> <a href="https://evil.test">x</a> _evil.test/phish evil.test/a mailto:a@b.co \u202EO\'Brien & Co';

function enlacesHref(html: string): string[] {
  return Array.from(html.matchAll(/href="([^"]+)"/g), (m) => m[1] ?? '');
}

describe('T10.340 (D-151): plantillas de correo Barlis', () => {
  it('las 4 plantillas incluyen el logo PNG inline (cid), alt Barlis, ancho <= 520 px y vista previa oculta', () => {
    const correos = [
      plantillaVerificarCorreo({ para: 'u@barlis.test', nombre: 'Cristhian', enlace: ENLACE }),
      plantillaRecuperarClave({ para: 'u@barlis.test', enlace: ENLACE }),
      plantillaCambiarCorreo({ para: 'u@barlis.test', nombre: 'Cristhian', enlace: ENLACE }),
      plantillaCorreoCambiado({
        para: 'u@barlis.test',
        nombre: 'Cristhian',
        correoNuevo: 'nuevo@gmail.com',
      }),
    ];

    for (const correo of correos) {
      expect(correo.html).toContain(`src="cid:${CID_LOGO_CORREO}"`);
      expect(correo.html).toContain('alt="Barlis"');
      expect(correo.html).toContain('max-width:520px');
      expect(correo.html).toContain('display:none');
      expect(correo.html).toContain('Barlis ·');
      expect(correo.texto).toContain('Barlis · Reserva tu corte');

      expect(correo.adjuntos).toHaveLength(1);
      const adjunto = correo.adjuntos![0]!;
      expect(adjunto.cid).toBe(CID_LOGO_CORREO);
      expect(adjunto.tipoContenido).toBe('image/png');
      // Firma mágica PNG: 89 50 4E 47
      expect(adjunto.contenido.subarray(0, 4).toString('hex')).toBe('89504e47');
    }
  });

  it('sanea nombres con HTML/enlaces en las plantillas con nombre y usa "Hola:" cuando falta o queda vacío', () => {
    const conHtml = [
      plantillaVerificarCorreo({ para: 'u@barlis.test', nombre: NOMBRE_MALICIOSO, enlace: ENLACE }),
      plantillaCambiarCorreo({ para: 'u@barlis.test', nombre: NOMBRE_MALICIOSO, enlace: ENLACE }),
      plantillaCorreoCambiado({
        para: 'u@barlis.test',
        nombre: NOMBRE_MALICIOSO,
        correoNuevo: 'nuevo@gmail.com',
      }),
    ];

    for (const correo of conHtml) {
      expect(correo.html).not.toContain('<script');
      expect(correo.html).not.toContain('evil.test');
      expect(correo.html).not.toContain('a@b.co');
      expect(correo.html).not.toContain('\u202E');
      expect(correo.html).toContain('&lt;script&gt;');
      expect(correo.texto).not.toContain('<script');
      expect(correo.texto).not.toContain('evil.test');
    }

    const sinNombre = [
      plantillaVerificarCorreo({ para: 'u@barlis.test', enlace: ENLACE }),
      plantillaVerificarCorreo({
        para: 'u@barlis.test',
        nombre: 'https://solo.enlace',
        enlace: ENLACE,
      }),
      plantillaRecuperarClave({ para: 'u@barlis.test', enlace: ENLACE }),
      plantillaCambiarCorreo({ para: 'u@barlis.test', nombre: '', enlace: ENLACE }),
      plantillaCorreoCambiado({ para: 'u@barlis.test', nombre: '', correoNuevo: 'c@gmail.com' }),
    ];

    for (const correo of sinNombre) {
      expect(correo.html).toContain('>Hola:</p>');
      expect(correo.texto).toContain('\nHola:\n');
    }
  });

  it('un solo destino de enlace en las 3 plantillas con botón y cero enlaces en correo cambiado', () => {
    for (const correo of [
      plantillaVerificarCorreo({ para: 'u@barlis.test', nombre: 'Ana', enlace: ENLACE }),
      plantillaRecuperarClave({ para: 'u@barlis.test', enlace: ENLACE }),
      plantillaCambiarCorreo({ para: 'u@barlis.test', nombre: 'Ana', enlace: ENLACE }),
    ]) {
      const hrefs = enlacesHref(correo.html);
      expect(hrefs).toEqual([ENLACE.replace(/&/g, '&amp;')]);
      const urlsTexto = correo.texto.match(/https?:\/\/\S+/g) ?? [];
      expect(urlsTexto).toEqual([ENLACE]);
    }

    const cambiado = plantillaCorreoCambiado({
      para: 'u@barlis.test',
      nombre: 'Ana',
      correoNuevo: 'cristhian@gmail.com',
    });
    expect(enlacesHref(cambiado.html)).toEqual([]);
    expect(cambiado.html).not.toMatch(/https?:\/\//);
    expect(cambiado.texto).not.toMatch(/https?:\/\//);
    expect(cambiado.html).toContain('c•••@gmail.com');
    expect(cambiado.html).not.toContain('cristhian@gmail.com');
  });

  it('el envio SMTP reenvia los adjuntos en linea (cid y contentDisposition inline) a nodemailer', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: 'test-1' });
    const espia = vi
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue({ sendMail } as unknown as ReturnType<typeof nodemailer.createTransport>);

    try {
      const correo = plantillaVerificarCorreo({
        para: 'u@barlis.test',
        nombre: 'Ana',
        enlace: ENLACE,
      });
      await crearEnvioCorreoSmtp().enviar(correo);

      expect(sendMail).toHaveBeenCalledTimes(1);
      const [opciones] = sendMail.mock.calls[0]!;
      expect(opciones.attachments).toHaveLength(1);
      expect(opciones.attachments[0]).toMatchObject({
        filename: 'logo-barlis.png',
        contentType: 'image/png',
        cid: CID_LOGO_CORREO,
        contentDisposition: 'inline',
      });
      expect(Buffer.isBuffer(opciones.attachments[0].content)).toBe(true);
    } finally {
      espia.mockRestore();
    }
  });
});
