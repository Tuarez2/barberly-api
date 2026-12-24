// Pruebas de correos propios de cuenta desde la API (AUT-01, AUT-07, D-01, D-15, D-81, T8.71).
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../app';
import { configuracion } from '../../compartido/configuracion';
import {
  FalloEnlacesFirebase,
  fijarGeneradorEnlacesFirebase,
  restaurarGeneradorEnlacesFirebase,
} from '../../compartido/enlaces-firebase';
import {
  crearEnvioCorreoMemoria,
  fijarEnvioCorreo,
  restaurarEnvioCorreo,
} from '../../compartido/envio-correo';
import { reiniciarLimites } from '../../compartido/limites';
import { registro } from '../../compartido/registro';
import { fijarAhora, restaurarAhora } from '../../compartido/reloj';
import {
  desinstalarVerificadorFirebaseDePrueba,
  instalarVerificadorFirebaseDePrueba,
  verificadorFirebaseDePrueba,
} from '../../pruebas/verificador-firebase';
import { escaparHtml } from '../../compartido/escapar-html';
import { esperarEnviosCorreoPendientes } from './servicio';

const BASE_HORA = new Date('2026-12-13T15:00:00.000Z');
const OOB_VERIFICAR = 'OOB-SECRETO-VERIF-999';
const OOB_RECUPERAR = 'OOB-SECRETO-RESET-777';

describe('Correos propios de cuenta (D-81, T8.71)', () => {
  let correoMemoria = crearEnvioCorreoMemoria();
  let generarVerificacion = vi.fn<(correo: string) => Promise<string>>();
  let generarRecuperacion = vi.fn<(correo: string) => Promise<string | null>>();

  beforeEach(() => {
    reiniciarLimites();
    fijarAhora(BASE_HORA);
    correoMemoria = crearEnvioCorreoMemoria();
    fijarEnvioCorreo(correoMemoria);
    instalarVerificadorFirebaseDePrueba();

    generarVerificacion = vi.fn(
      async () =>
        `https://barberly-f9a2b.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=${OOB_VERIFICAR}&apiKey=CLAVE-FIREBASE-SECRETA&continueUrl=https://otro.test`,
    );
    generarRecuperacion = vi.fn(
      async () =>
        `https://barberly-f9a2b.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=${OOB_RECUPERAR}&apiKey=CLAVE-FIREBASE-SECRETA`,
    );
    fijarGeneradorEnlacesFirebase({
      generarEnlaceVerificacion: generarVerificacion,
      generarEnlaceRecuperacion: generarRecuperacion,
      generarEnlaceCambioCorreo: async () => null,
    });
  });

  afterEach(async () => {
    await esperarEnviosCorreoPendientes();
    restaurarEnvioCorreo();
    desinstalarVerificadorFirebaseDePrueba();
    restaurarGeneradorEnlacesFirebase();
    restaurarAhora();
    vi.restoreAllMocks();
  });

  describe('POST /api/v1/autenticacion/correo-verificacion', () => {
    it('acepta ID token con correo SIN verificar, toma destinatario del token y envia correo hacia URL_PANEL/accion-cuenta solo con oobCode', async () => {
      verificadorFirebaseDePrueba.registrar('tok-sin-verif', {
        uid: 'uid-nuevo-1',
        correo: 'Nuevo@Barlis.test',
        correoVerificado: false,
        nombre: 'Ana Pérez',
      });

      const respuesta = await request(app)
        .post('/api/v1/autenticacion/correo-verificacion')
        .set('Host', 'malicioso.ejemplo')
        .set('Origin', 'https://malicioso.ejemplo')
        .send({ idToken: 'tok-sin-verif' });

      expect(respuesta.status).toBe(204);
      await esperarEnviosCorreoPendientes();

      expect(generarVerificacion).toHaveBeenCalledWith('nuevo@barlis.test');
      const enviados = correoMemoria.enviados();
      expect(enviados).toHaveLength(1);
      const correo = enviados[0]!;
      expect(correo.para).toBe('nuevo@barlis.test');
      expect(correo.asunto).toContain('Barlis');

      const enlaceEsperado = `${configuracion.URL_PANEL}/accion-cuenta?mode=verifyEmail&oobCode=${OOB_VERIFICAR}`;
      expect(correo.html).toContain(escaparHtml(enlaceEsperado));
      expect(correo.texto).toContain(enlaceEsperado);
      // El enlace armado por la API lleva exclusivamente mode y oobCode (nunca apiKey de firebase-admin).
      const [enlaceTexto] = correo.texto.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
      expect(enlaceTexto).toBe(enlaceEsperado);
      const urlGenerada = new URL(enlaceTexto!);
      expect(Array.from(urlGenerada.searchParams.keys()).sort()).toEqual(['mode', 'oobCode']);
      expect(urlGenerada.searchParams.get('apiKey')).toBeNull();
      // Nunca usa el Host/Origin de la peticion ni incluye apiKey ni dominio de Firebase.
      expect(correo.html).not.toContain('apiKey');
      expect(correo.texto).not.toContain('apiKey');
      expect(correo.html).not.toContain('malicioso.ejemplo');
      expect(correo.html).not.toContain('CLAVE-FIREBASE-SECRETA');
      expect(correo.html).not.toContain('firebaseapp.com');
      expect(correo.texto).not.toContain('CLAVE-FIREBASE-SECRETA');
    });

    it('escapa displayName con <a href>, <script>, mailto, dominios sin protocolo, bidi, comillas y & sin inyectar HTML ni enlaces', async () => {
      verificadorFirebaseDePrueba.registrar('tok-xss', {
        uid: 'uid-xss',
        correo: 'xss@barlis.test',
        correoVerificado: false,
        nombre:
          'Ana <a href="https://malo.test">promo</a> <script>alert(1)</script> mailto:phish@evil.com evil.com/login //otro.test \u202EO\'Connor & Co',
      });

      const respuesta = await request(app)
        .post('/api/v1/autenticacion/correo-verificacion')
        .send({ idToken: 'tok-xss' });

      expect(respuesta.status).toBe(204);
      await esperarEnviosCorreoPendientes();

      const correo = correoMemoria.enviados()[0]!;
      // Ninguna etiqueta HTML inyectada ni enlace externo (con o sin protocolo) en HTML ni texto.
      expect(correo.html).not.toContain('<script');
      expect(correo.html).not.toContain('<a href="https://malo.test"');
      expect(correo.html).not.toContain('malo.test');
      expect(correo.html).not.toContain('phish@evil.com');
      expect(correo.html).not.toContain('evil.com');
      expect(correo.html).not.toContain('otro.test');
      expect(correo.html).not.toContain('\u202E');
      expect(correo.html).toContain('&lt;script&gt;');
      expect(correo.html).toContain('&#39;');
      expect(correo.html).toContain('&amp;');

      expect(correo.texto).not.toContain('<script');
      expect(correo.texto).not.toContain('<a ');
      expect(correo.texto).not.toContain('malo.test');
      expect(correo.texto).not.toContain('phish@evil.com');
      expect(correo.texto).not.toContain('evil.com');
      expect(correo.texto).not.toContain('otro.test');
      expect(correo.texto).not.toContain('\u202E');

      // El unico enlace http(s):// en el correo es el de URL_PANEL/accion-cuenta.
      const enlaceEsperado = `${configuracion.URL_PANEL}/accion-cuenta?mode=verifyEmail&oobCode=${OOB_VERIFICAR}`;
      const enlaceHtml = escaparHtml(enlaceEsperado);
      const enlacesHtml = correo.html.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
      const enlacesTexto = correo.texto.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
      expect(enlacesHtml.length).toBeGreaterThan(0);
      expect(enlacesHtml.every((u) => u === enlaceHtml)).toBe(true);
      expect(enlacesTexto).toEqual([enlaceEsperado]);
    });

    it('si el correo ya esta verificado responde 204 sin generar enlace ni enviar correo', async () => {
      verificadorFirebaseDePrueba.registrar('tok-verif', {
        uid: 'uid-verif',
        correo: 'listo@barlis.test',
        correoVerificado: true,
        nombre: 'Luis',
      });

      const respuesta = await request(app)
        .post('/api/v1/autenticacion/correo-verificacion')
        .send({ idToken: 'tok-verif' });

      expect(respuesta.status).toBe(204);
      await esperarEnviosCorreoPendientes();
      expect(generarVerificacion).not.toHaveBeenCalled();
      expect(correoMemoria.enviados()).toHaveLength(0);
    });

    it('rechaza token invalido (401) y campos extra como correo en el cuerpo (422)', async () => {
      const sinToken = await request(app)
        .post('/api/v1/autenticacion/correo-verificacion')
        .send({ idToken: 'no-existe' });
      expect(sinToken.status).toBe(401);
      expect(sinToken.body.error.codigo).toBe('AUTENTICACION_REQUERIDA');

      const conExtra = await request(app)
        .post('/api/v1/autenticacion/correo-verificacion')
        .send({ idToken: 'tok', correo: 'otro@barlis.test' });
      expect(conExtra.status).toBe(422);
      expect(conExtra.body.error.codigo).toBe('DATOS_INVALIDOS');
    });

    it('aplica limites de 1 por minuto y 5 por hora por usuario', async () => {
      verificadorFirebaseDePrueba.registrar('tok-lim', {
        uid: 'uid-lim',
        correo: 'lim@barlis.test',
        correoVerificado: false,
      });

      // 1er envio: 204.
      const r1 = await request(app)
        .post('/api/v1/autenticacion/correo-verificacion')
        .send({ idToken: 'tok-lim' });
      expect(r1.status).toBe(204);

      // A los 30 s: 429 (limite de 1 por minuto).
      fijarAhora(new Date(BASE_HORA.getTime() + 30_000));
      const rMin = await request(app)
        .post('/api/v1/autenticacion/correo-verificacion')
        .send({ idToken: 'tok-lim' });
      expect(rMin.status).toBe(429);
      expect(rMin.body.error.codigo).toBe('DEMASIADAS_SOLICITUDES');

      // 4 envios mas separados por 2 minutos (total 5 en la hora).
      for (let i = 1; i <= 4; i += 1) {
        fijarAhora(new Date(BASE_HORA.getTime() + i * 2 * 60_000));
        const r = await request(app)
          .post('/api/v1/autenticacion/correo-verificacion')
          .send({ idToken: 'tok-lim' });
        expect(r.status).toBe(204);
      }

      // 6to envio dentro de la hora (aunque pasaron > 2 min): 429 (limite de 5 por hora).
      fijarAhora(new Date(BASE_HORA.getTime() + 12 * 60_000));
      const rHora = await request(app)
        .post('/api/v1/autenticacion/correo-verificacion')
        .send({ idToken: 'tok-lim' });
      expect(rHora.status).toBe(429);

      // Pasada 1 hora y 1 segundo: vuelve a permitir.
      fijarAhora(new Date(BASE_HORA.getTime() + 60 * 60_000 + 1_000));
      const rDespues = await request(app)
        .post('/api/v1/autenticacion/correo-verificacion')
        .send({ idToken: 'tok-lim' });
      expect(rDespues.status).toBe(204);
    });

    it('si falla el envio en segundo plano registra solo el codigo sin correo, enlace ni oobCode', async () => {
      verificadorFirebaseDePrueba.registrar('tok-err', {
        uid: 'uid-err',
        correo: 'privado@barlis.test',
        correoVerificado: false,
      });
      fijarEnvioCorreo({
        enviar: async () => {
          throw Object.assign(new Error(`Fallo con ${OOB_VERIFICAR} a privado@barlis.test`), {
            code: 'ECONNECTION',
          });
        },
      });
      const espiaError = vi.spyOn(registro, 'error').mockImplementation(() => undefined as never);

      const respuesta = await request(app)
        .post('/api/v1/autenticacion/correo-verificacion')
        .send({ idToken: 'tok-err' });
      expect(respuesta.status).toBe(204);
      await esperarEnviosCorreoPendientes();

      expect(espiaError).toHaveBeenCalledTimes(1);
      const registrado = JSON.stringify(espiaError.mock.calls);
      expect(registrado).toContain('ECONNECTION');
      expect(registrado).not.toContain('privado@barlis.test');
      expect(registrado).not.toContain(OOB_VERIFICAR);
      expect(registrado).not.toContain('accion-cuenta');
    });
  });

  describe('POST /api/v1/autenticacion/recuperar-clave', () => {
    it('responde 202 antes de esperar a Firebase/SMTP y envia el correo en segundo plano hacia /accion-cuenta', async () => {
      let soltarEnvio: () => void = () => undefined;
      let envioIniciado = false;
      fijarEnvioCorreo({
        enviar: async (mensaje) => {
          envioIniciado = true;
          await new Promise<void>((resolver) => {
            soltarEnvio = resolver;
          });
          await correoMemoria.enviar(mensaje);
        },
      });

      const respuesta = await request(app)
        .post('/api/v1/autenticacion/recuperar-clave')
        .send({ correo: 'Ana@Barlis.test' });

      // La respuesta 202 ya volvio antes de que termine el envio SMTP.
      expect(respuesta.status).toBe(202);
      expect(respuesta.body).toEqual({ datos: { enviado: true } });
      expect(correoMemoria.enviados()).toHaveLength(0);

      // Espera a que el envio en segundo plano arranque y luego lo libera.
      await vi.waitFor(() => expect(envioIniciado).toBe(true));
      soltarEnvio();
      await esperarEnviosCorreoPendientes();

      expect(generarRecuperacion).toHaveBeenCalledWith('ana@barlis.test');
      const correo = correoMemoria.enviados()[0]!;
      expect(correo.para).toBe('ana@barlis.test');
      const enlaceEsperado = `${configuracion.URL_PANEL}/accion-cuenta?mode=resetPassword&oobCode=${OOB_RECUPERAR}`;
      expect(correo.html).toContain(escaparHtml(enlaceEsperado));
      expect(correo.texto).toContain(enlaceEsperado);
      const [enlaceTexto] = correo.texto.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
      expect(enlaceTexto).toBe(enlaceEsperado);
      const urlGenerada = new URL(enlaceTexto!);
      expect(Array.from(urlGenerada.searchParams.keys()).sort()).toEqual(['mode', 'oobCode']);
      expect(urlGenerada.searchParams.get('apiKey')).toBeNull();
      expect(correo.html).not.toContain('apiKey');
      expect(correo.texto).not.toContain('apiKey');
      expect(correo.html).not.toContain('CLAVE-FIREBASE-SECRETA');
    });

    it('cuando la cuenta no existe responde el mismo 202 neutro sin enviar correo', async () => {
      generarRecuperacion.mockResolvedValueOnce(null);

      const respuesta = await request(app)
        .post('/api/v1/autenticacion/recuperar-clave')
        .send({ correo: 'nadie@barlis.test' });

      expect(respuesta.status).toBe(202);
      expect(respuesta.body).toEqual({ datos: { enviado: true } });
      await esperarEnviosCorreoPendientes();

      expect(generarRecuperacion).toHaveBeenCalledWith('nadie@barlis.test');
      expect(correoMemoria.enviados()).toHaveLength(0);
    });

    it('valida el correo y rechaza campos extra (422)', async () => {
      const invalido = await request(app)
        .post('/api/v1/autenticacion/recuperar-clave')
        .send({ correo: 'no-es-correo' });
      expect(invalido.status).toBe(422);

      const extra = await request(app)
        .post('/api/v1/autenticacion/recuperar-clave')
        .send({ correo: 'ana@barlis.test', rol: 'ADMIN' });
      expect(extra.status).toBe(422);
    });

    it('aplica limite 1/min y 5/h por correo normalizado incluso si la cuenta no existe', async () => {
      generarRecuperacion.mockResolvedValue(null);

      const r1 = await request(app)
        .post('/api/v1/autenticacion/recuperar-clave')
        .send({ correo: 'Fantasma@Barlis.test' });
      expect(r1.status).toBe(202);

      // Mismo correo en minusculas 15 s despues: 429.
      fijarAhora(new Date(BASE_HORA.getTime() + 15_000));
      const r2 = await request(app)
        .post('/api/v1/autenticacion/recuperar-clave')
        .send({ correo: 'fantasma@barlis.test' });
      expect(r2.status).toBe(429);
      expect(r2.body.error.codigo).toBe('DEMASIADAS_SOLICITUDES');

      for (let i = 1; i <= 4; i += 1) {
        fijarAhora(new Date(BASE_HORA.getTime() + i * 2 * 60_000));
        const r = await request(app)
          .post('/api/v1/autenticacion/recuperar-clave')
          .send({ correo: 'fantasma@barlis.test' });
        expect(r.status).toBe(202);
      }

      fijarAhora(new Date(BASE_HORA.getTime() + 12 * 60_000));
      const r6 = await request(app)
        .post('/api/v1/autenticacion/recuperar-clave')
        .send({ correo: 'fantasma@barlis.test' });
      expect(r6.status).toBe(429);
    });

    it('registra fallo de Firebase Admin sin exponer correo, enlace ni oobCode', async () => {
      generarRecuperacion.mockRejectedValueOnce(new FalloEnlacesFirebase('auth/internal-error'));
      const espiaError = vi.spyOn(registro, 'error').mockImplementation(() => undefined as never);

      const respuesta = await request(app)
        .post('/api/v1/autenticacion/recuperar-clave')
        .send({ correo: 'secreto@barlis.test' });
      expect(respuesta.status).toBe(202);
      await esperarEnviosCorreoPendientes();

      expect(espiaError).toHaveBeenCalledTimes(1);
      const registrado = JSON.stringify(espiaError.mock.calls);
      expect(registrado).toContain('auth/internal-error');
      expect(registrado).not.toContain('secreto@barlis.test');
      expect(registrado).not.toContain(OOB_RECUPERAR);
    });
  });
});
