import { baseDatos } from '../../compartido/base-datos';
import type { MisRedes, PerfilMisRedes } from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { redesDisponibles } from '../../compartido/redes-sociales';
import type { ContextoAdministracion } from './servicio';

const noEncontrado = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso');
const accesoDenegado = () =>
  new ErrorNegocio('ACCESO_DENEGADO', 403, 'Solo el propietario puede gestionar estas redes');

function resolverObjetivo(
  contexto: ContextoAdministracion,
  perfil?: PerfilMisRedes,
): PerfilMisRedes {
  const objetivo: PerfilMisRedes =
    perfil ?? (contexto.rol === 'PROPIETARIO' ? 'propietario' : 'barbero');
  if (objetivo === 'propietario' && contexto.rol !== 'PROPIETARIO') throw accesoDenegado();
  return objetivo;
}

function membresiaPropia(contexto: ContextoAdministracion) {
  return {
    barberiaId: contexto.barberiaId,
    usuarioId: contexto.usuarioId,
    rol: contexto.rol,
    estado: 'ACTIVO' as const,
    barberia: { activo: true },
    usuario: { activo: true },
  };
}

export async function consultarMisRedes(
  contexto: ContextoAdministracion,
  perfil?: PerfilMisRedes,
): Promise<MisRedes> {
  const objetivo = resolverObjetivo(contexto, perfil);
  const membresia = await baseDatos.membresia.findFirst({
    where: membresiaPropia(contexto),
    select: {
      redesPropietario: true,
      publicarRedes: true,
      perfilBarbero: { select: { atiende: true, redesSociales: true } },
    },
  });
  if (!membresia) throw noEncontrado();
  if (objetivo === 'propietario') {
    return {
      enlaces: redesDisponibles(membresia.redesPropietario) ?? {},
      publicar: membresia.publicarRedes,
    };
  }
  if (!membresia.perfilBarbero || !membresia.perfilBarbero.atiende) throw noEncontrado();
  return { enlaces: redesDisponibles(membresia.perfilBarbero.redesSociales) ?? {}, publicar: true };
}

export async function guardarMisRedes(
  contexto: ContextoAdministracion,
  datos: MisRedes,
  perfil?: PerfilMisRedes,
): Promise<MisRedes> {
  const objetivo = resolverObjetivo(contexto, perfil);
  const enlaces = redesDisponibles(datos.enlaces) ?? {};
  const donde = membresiaPropia(contexto);
  if (objetivo === 'propietario') {
    const { count } = await baseDatos.membresia.updateMany({
      where: donde,
      data: { redesPropietario: enlaces, publicarRedes: datos.publicar },
    });
    if (count !== 1) throw noEncontrado();
    return { enlaces, publicar: datos.publicar };
  }

  const { count } = await baseDatos.perfilBarbero.updateMany({
    where: { barberiaId: contexto.barberiaId, atiende: true, membresia: donde },
    data: { redesSociales: enlaces },
  });
  if (count !== 1) throw noEncontrado();
  return { enlaces, publicar: true };
}
