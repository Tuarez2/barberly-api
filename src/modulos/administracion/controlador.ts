import type { Request, Response } from 'express';

import type { Cita, ConsultaMisRedes, MisRedes, PerfilMisRedes } from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { leerImagen } from '../../compartido/imagen-subida';
import type {
  BarberiaEditada,
  ConfiguracionBarberia,
  ConsultaCitasBarberia,
  ConsultaClientes,
  ConsultaClientesInactivos,
  EntradaRegistrarCita,
  EntradaReasignarCita,
  RespuestaClientes,
  RespuestaClientesInactivos,
  RespuestaFichaCliente,
  RespuestaCitasBarberia,
  ConsultaResumen,
  ResumenDia,
  ConsultaHorarios,
  ConsultaPersonal,
  ElementoPersonal,
  EntradaEdicionBarberia,
  EntradaVisibilidadBarberia,
  VisibilidadBarberia,
  EntradaEdicionPersonal,
  EntradaInvitacionPersonal,
  EntradaEdicionReglas,
  EntradaEdicionServicio,
  EntradaHorarios,
  EntradaServicio,
  EntradaSugerirDescripcionBarberia,
  EntradaSugerirDescripcionServicio,
  FotoBarbero,
  HorarioAtencion,
  HorariosActualizados,
  InvitacionEnviada,
  PortadaBarberia,
  RespuestaExito,
  ReglasBarberia,
  SugerenciaDescripcion,
  RespuestaPersonal,
  RespuestaServiciosGestion,
  ServicioGestion,
} from './esquemas';
import * as servicio from './servicio';
import * as redes from './redes-sociales';

function contextoDe(req: Request): servicio.ContextoAdministracion {
  // autenticar y contextoBarberia van antes en la ruta; esto solo protege si alguien los quita.
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  if (!req.contextoBarberia) {
    throw new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso');
  }
  return { usuarioId: req.usuario.id, ...req.contextoBarberia };
}

// Express tipa :barberoId como string; si faltara, el servicio responde NO_ENCONTRADO.
function barberoRuta(req: Request): string {
  return typeof req.params.barberoId === 'string' ? req.params.barberoId : '';
}

// Express tipa :servicioId como string; si faltara, el servicio responde NO_ENCONTRADO.
function servicioRuta(req: Request): string {
  return typeof req.params.servicioId === 'string' ? req.params.servicioId : '';
}

// Express tipa :membresiaId como string; si faltara, el servicio responde NO_ENCONTRADO.
function membresiaRuta(req: Request): string {
  return typeof req.params.membresiaId === 'string' ? req.params.membresiaId : '';
}

// ADM-01: 200 con la forma del 201 de POST /barberias mas urlPortada.
export async function editarBarberia(
  req: Request,
  res: Response<RespuestaExito<BarberiaEditada>>,
): Promise<void> {
  const datos = await servicio.editarBarberia(
    contextoDe(req),
    req.validado as EntradaEdicionBarberia,
  );
  res.status(200).json({ datos });
}

export async function consultarMisRedes(
  req: Request,
  res: Response<RespuestaExito<MisRedes>>,
): Promise<void> {
  const { perfil } = req.validado as ConsultaMisRedes;
  res.json({ datos: await redes.consultarMisRedes(contextoDe(req), perfil) });
}

export async function guardarMisRedes(
  req: Request,
  res: Response<RespuestaExito<MisRedes>>,
): Promise<void> {
  const perfil = res.locals.perfilRedes as PerfilMisRedes | undefined;
  res.json({
    datos: await redes.guardarMisRedes(contextoDe(req), req.validado as MisRedes, perfil),
  });
}

// O4 (D-83): pausar o reactivar la barberia (solo PROPIETARIO).
export async function actualizarVisibilidad(
  req: Request,
  res: Response<RespuestaExito<VisibilidadBarberia>>,
): Promise<void> {
  const datos = await servicio.actualizarVisibilidad(
    contextoDe(req),
    req.validado as EntradaVisibilidadBarberia,
  );
  res.status(200).json({ datos });
}

// ADM-01: multipart con un solo archivo `imagen` (5 MB, JPEG o PNG por contenido; si no, 422).
export async function ponerPortada(
  req: Request,
  res: Response<RespuestaExito<PortadaBarberia>>,
): Promise<void> {
  const contexto = contextoDe(req);
  const { imagen } = await leerImagen(req, res);
  const datos = await servicio.ponerPortada(contexto, imagen);
  res.status(200).json({ datos });
}

// 204 sin cuerpo, tambien si no habia portada.
export async function quitarPortada(req: Request, res: Response): Promise<void> {
  await servicio.quitarPortada(contextoDe(req));
  res.status(204).end();
}

// ADM-01, D-41: primero el perfil (404), despues el archivo (422).
export async function ponerFotoBarbero(
  req: Request,
  res: Response<RespuestaExito<FotoBarbero>>,
): Promise<void> {
  const contexto = contextoDe(req);
  const perfilId = await servicio.perfilConFotoEditable(contexto, barberoRuta(req));
  const { imagen } = await leerImagen(req, res);
  const datos = await servicio.ponerFotoBarbero(contexto, perfilId, imagen);
  res.status(200).json({ datos });
}

export async function quitarFotoBarbero(req: Request, res: Response): Promise<void> {
  const contexto = contextoDe(req);
  const perfilId = await servicio.perfilConFotoEditable(contexto, barberoRuta(req));
  await servicio.quitarFotoBarbero(contexto, perfilId);
  res.status(204).end();
}

// ADM-02: 201 con <servicio>.
export async function crearServicio(
  req: Request,
  res: Response<RespuestaExito<ServicioGestion>>,
): Promise<void> {
  const datos = await servicio.crearServicio(contextoDe(req), req.validado as EntradaServicio);
  res.status(201).json({ datos });
}

// ADM-02, ADM-14, RN-21: 200 con <servicio>.
export async function editarServicio(
  req: Request,
  res: Response<RespuestaExito<ServicioGestion>>,
): Promise<void> {
  const datos = await servicio.editarServicio(
    contextoDe(req),
    servicioRuta(req),
    req.validado as EntradaEdicionServicio,
  );
  res.status(200).json({ datos });
}

// Hueco 3: activos e inactivos con <servicio>.
export async function listarServicios(
  req: Request,
  res: Response<RespuestaServiciosGestion>,
): Promise<void> {
  const { datos, meta } = await servicio.listarServiciosGestion(contextoDe(req));
  res.status(200).json({ datos, meta });
}

// ADM-05, ADM-06, D-44: 200 con el horario guardado y las citas que ya no caben (RN-24). Con
// `?simular=true` (T9.15) responde lo mismo sin guardar nada.
export async function ponerHorarios(
  req: Request,
  res: Response<RespuestaExito<HorariosActualizados>>,
): Promise<void> {
  const datos = await servicio.ponerHorarios(
    contextoDe(req),
    req.validado as EntradaHorarios,
    res.locals.simular === true,
  );
  res.status(200).json({ datos });
}

// D-44: 200 con las filas de HorarioAtencion visibles para el rol.
export async function listarHorarios(
  req: Request,
  res: Response<RespuestaExito<HorarioAtencion[]>>,
): Promise<void> {
  const datos = await servicio.listarHorarios(contextoDe(req), req.validado as ConsultaHorarios);
  res.status(200).json({ datos });
}

// ADM-04: 200 con el personal paginado por nombre.
export async function listarPersonal(
  req: Request,
  res: Response<RespuestaPersonal>,
): Promise<void> {
  const { datos, meta } = await servicio.listarPersonal(
    contextoDe(req),
    req.validado as ConsultaPersonal,
  );
  res.status(200).json({ datos, meta });
}

// HU-ADM-03, RN-ADM-D: 201 con el mismo cuerpo exista o no la cuenta.
export async function invitarPersonal(
  req: Request,
  res: Response<RespuestaExito<InvitacionEnviada>>,
): Promise<void> {
  const datos = await servicio.invitarPersonal(
    contextoDe(req),
    req.validado as EntradaInvitacionPersonal,
  );
  res.status(201).json({ datos });
}

// ADM-04, ADM-12, RN-25, D-08: 200 con el elemento de personal.
export async function editarPersonal(
  req: Request,
  res: Response<RespuestaExito<ElementoPersonal>>,
): Promise<void> {
  const datos = await servicio.editarPersonal(
    contextoDe(req),
    membresiaRuta(req),
    req.validado as EntradaEdicionPersonal,
  );
  res.status(200).json({ datos });
}

// PNL-03, ADM-13: 200 con los pasos de configuracion y la causa de "no publicada".
export async function obtenerConfiguracion(
  req: Request,
  res: Response<RespuestaExito<ConfiguracionBarberia>>,
): Promise<void> {
  const datos = await servicio.obtenerConfiguracion(contextoDe(req));
  res.status(200).json({ datos });
}

// PNL-02: 200 con el resumen del dia local de la barberia.
export async function obtenerResumen(
  req: Request,
  res: Response<RespuestaExito<ResumenDia>>,
): Promise<void> {
  const datos = await servicio.obtenerResumen(contextoDe(req), req.validado as ConsultaResumen);
  res.status(200).json({ datos });
}

// ADM-08, RN-38: 200 con <citaAgenda> + precioReserva por iniciaEn descendente.
export async function listarCitas(
  req: Request,
  res: Response<RespuestaCitasBarberia>,
): Promise<void> {
  const { datos, meta } = await servicio.listarCitas(
    contextoDe(req),
    req.validado as ConsultaCitasBarberia,
  );
  res.status(200).json({ datos, meta });
}

// RES-16, D-66, SEG-04: 200 con 0 o 1 elemento { id, nombre }.
export async function buscarClientes(
  req: Request,
  res: Response<RespuestaClientes>,
): Promise<void> {
  const datos = await servicio.buscarClientes(contextoDe(req), req.validado as ConsultaClientes);
  res.status(200).json({ datos });
}

// ADM-11, PNL-02, D-69: 200 paginado con clientes que no vuelven (solo PROPIETARIO).
export async function listarClientesInactivos(
  req: Request,
  res: Response<RespuestaClientesInactivos>,
): Promise<void> {
  const resultado = await servicio.listarClientesInactivos(
    contextoDe(req),
    req.validado as ConsultaClientesInactivos,
  );
  res.status(200).json(resultado);
}

// ADM-11, PNL-02, D-82: 200 con ficha del cliente en esta barberia (solo PROPIETARIO).
export async function obtenerFichaCliente(
  req: Request,
  res: Response<RespuestaFichaCliente>,
): Promise<void> {
  const clave = typeof req.params.clave === 'string' ? req.params.clave : '';
  const datos = await servicio.obtenerFichaCliente(contextoDe(req), clave);
  res.status(200).json({ datos });
}

// RES-16, D2: 201 con la cita creada, o 200 con la ya existente para esa clave.
export async function registrarCita(
  req: Request,
  res: Response<RespuestaExito<Cita>>,
): Promise<void> {
  const { cita, creada } = await servicio.registrarCita(
    contextoDe(req),
    req.validado as EntradaRegistrarCita,
  );
  res.status(creada ? 201 : 200).json({ datos: cita });
}

// ADM-09, RN-PNL-B: 200 con la cita ya con el barbero nuevo.
export async function reasignarCita(
  req: Request,
  res: Response<RespuestaExito<Cita>>,
): Promise<void> {
  if (!req.usuario) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');
  const id = typeof req.params.id === 'string' ? req.params.id : '';
  const cita = await servicio.reasignarCita(
    req.usuario.id,
    id,
    req.validado as EntradaReasignarCita,
  );
  res.status(200).json({ datos: cita });
}

// ADM-10, ADM-15: 200 con <reglas>.
export async function actualizarReglas(
  req: Request,
  res: Response<RespuestaExito<ReglasBarberia>>,
): Promise<void> {
  const datos = await servicio.actualizarReglas(
    contextoDe(req),
    req.validado as EntradaEdicionReglas,
  );
  res.status(200).json({ datos });
}

// D-77, I1, S2: 200 con sugerencia de descripcion para un servicio (nunca guarda).
export async function sugerirDescripcionServicio(
  req: Request,
  res: Response<RespuestaExito<SugerenciaDescripcion>>,
): Promise<void> {
  const datos = await servicio.sugerirDescripcionServicio(
    contextoDe(req),
    req.validado as EntradaSugerirDescripcionServicio,
  );
  res.status(200).json({ datos });
}

// D-77, I1, S2: 200 con sugerencia de descripcion para la barberia (nunca guarda).
export async function sugerirDescripcionBarberia(
  req: Request,
  res: Response<RespuestaExito<SugerenciaDescripcion>>,
): Promise<void> {
  const datos = await servicio.sugerirDescripcionBarberia(
    contextoDe(req),
    req.validado as EntradaSugerirDescripcionBarberia,
  );
  res.status(200).json({ datos });
}
