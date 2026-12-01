// Rutas de administracion para OpenAPI (§10.7). T2.2: PATCH /barberias/{id}, PUT y DELETE
// /barberias/{id}/portada y /barberias/{id}/barberos/{barberoId}/foto (ADM-01).
import { z } from 'zod';

import type { RegistrarDocumentacion } from '../../compartido/documentacion';
import { respuestaError, SEGURIDAD_BEARER } from '../../compartido/documentacion';
import {
  esquemaEdicionBarberiaDoc,
  esquemaEntradaImagenDoc,
  esquemaRespuestaBarberiaEditadaDoc,
  esquemaRespuestaFotoBarberoDoc,
  esquemaRespuestaPortadaDoc,
} from './esquemas';

const parametrosBarberia = z.object({
  id: z.string().meta({ description: 'Id de la barbería (UUID); otro texto responde 404' }),
});

const parametrosFoto = parametrosBarberia.extend({
  barberoId: z
    .string()
    .meta({ description: 'Id del PerfilBarbero (UUID); otro texto responde 404' }),
});

const IMAGEN =
  'Multipart con un solo archivo `imagen` (en memoria, hasta 5 MB, JPEG o PNG verificado por contenido), sin otros campos. Se guarda como JPEG de 1024 px en el lado mayor, calidad 80 y sin metadatos (§8.7). Reemplaza la anterior, que se elimina tras el commit. Si el almacén falla, la imagen anterior queda y responde 500 INTERNO. No recalcula `publicada` (RN-ADM-B). Audita.';

export const registrarAdministracion: RegistrarDocumentacion = (registro) => {
  // Dentro de la funcion: compartido/documentacion importa este modulo (ciclo de importacion).
  const ERROR_SESION = respuestaError(
    'AUTENTICACION_REQUERIDA o TOKEN_VENCIDO: sin token, token inválido o cuenta inactiva (D-05)',
  );
  const ERROR_NO_ENCONTRADO = respuestaError(
    'NO_ENCONTRADO: sin membresía ACTIVO en la barbería (cliente, otra barbería o INACTIVO), barbería inexistente o inactiva, o id que no es UUID (D-18, PO-06)',
  );
  const ERROR_ROL = respuestaError('ACCESO_DENEGADO: un barbero de la barbería (§2.4)');
  const ERROR_IMAGEN = respuestaError(
    'DATOS_INVALIDOS: sin archivo, más de 5 MB, que no es JPEG ni PNG por contenido, más de un archivo, otro campo o un campo de texto extra',
  );
  const ERROR_NO_ENCONTRADO_FOTO = respuestaError(
    'NO_ENCONTRADO: como en la barbería, y además barbero inexistente, de otra barbería o, para un barbero, el perfil de un compañero (D-41)',
  );

  registro.registerPath({
    method: 'patch',
    path: '/barberias/{id}',
    tags: ['administracion'],
    summary: 'Editar los datos de la barbería (ADM-01)',
    description:
      'Solo el propietario. Al menos uno de `nombre`, `descripcion`, `direccion` y `telefono`, con las reglas de POST /barberias; cambia solo los enviados. No recalcula `publicada` (D-07, RN-ADM-B). Audita BARBERIA_EDITADA. Responde la forma de POST /barberias más `urlPortada`.',
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      body: {
        required: true,
        content: { 'application/json': { schema: esquemaEdicionBarberiaDoc } },
      },
    },
    responses: {
      200: {
        description: 'La barbería editada',
        content: { 'application/json': { schema: esquemaRespuestaBarberiaEditadaDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
      422: respuestaError(
        'DATOS_INVALIDOS: cuerpo vacío, campo extra o un campo que no cumple las reglas de POST /barberias',
      ),
    },
  });

  registro.registerPath({
    method: 'put',
    path: '/barberias/{id}/portada',
    tags: ['administracion'],
    summary: 'Subir o reemplazar la portada (ADM-01)',
    description: `Solo el propietario. ${IMAGEN} Clave \`barberias/<id>/portada-<uuid>.jpg\`; responde \`urlPortada\` pública.`,
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosBarberia,
      body: {
        required: true,
        content: { 'multipart/form-data': { schema: esquemaEntradaImagenDoc } },
      },
    },
    responses: {
      200: {
        description: 'La URL pública de la portada nueva',
        content: { 'application/json': { schema: esquemaRespuestaPortadaDoc } },
      },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
      422: ERROR_IMAGEN,
    },
  });

  registro.registerPath({
    method: 'delete',
    path: '/barberias/{id}/portada',
    tags: ['administracion'],
    summary: 'Quitar la portada (ADM-01)',
    description:
      'Solo el propietario. Pone la portada en nulo y elimina el archivo tras el commit. 204 también sin portada.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosBarberia },
    responses: {
      204: { description: 'Portada quitada (o no había)' },
      401: ERROR_SESION,
      403: ERROR_ROL,
      404: ERROR_NO_ENCONTRADO,
    },
  });

  registro.registerPath({
    method: 'put',
    path: '/barberias/{id}/barberos/{barberoId}/foto',
    tags: ['administracion'],
    summary: 'Subir o reemplazar la foto de un barbero (ADM-01)',
    description: `El propietario, de cualquier barbero de su barbería; el barbero, solo la suya (D-41). ${IMAGEN} Clave \`barberos/<barberoId>/foto-<uuid>.jpg\`; responde \`urlFoto\` pública.`,
    security: SEGURIDAD_BEARER,
    request: {
      params: parametrosFoto,
      body: {
        required: true,
        content: { 'multipart/form-data': { schema: esquemaEntradaImagenDoc } },
      },
    },
    responses: {
      200: {
        description: 'La URL pública de la foto nueva',
        content: { 'application/json': { schema: esquemaRespuestaFotoBarberoDoc } },
      },
      401: ERROR_SESION,
      404: ERROR_NO_ENCONTRADO_FOTO,
      422: ERROR_IMAGEN,
    },
  });

  registro.registerPath({
    method: 'delete',
    path: '/barberias/{id}/barberos/{barberoId}/foto',
    tags: ['administracion'],
    summary: 'Quitar la foto de un barbero (ADM-01)',
    description:
      'El propietario o el barbero dueño del perfil (D-41). Pone la foto en nulo y elimina el archivo tras el commit. 204 también sin foto.',
    security: SEGURIDAD_BEARER,
    request: { params: parametrosFoto },
    responses: {
      204: { description: 'Foto quitada (o no había)' },
      401: ERROR_SESION,
      404: ERROR_NO_ENCONTRADO_FOTO,
    },
  });
};
