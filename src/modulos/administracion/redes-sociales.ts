import { baseDatos } from '../../compartido/base-datos';
import type { MisRedes } from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import { redesDisponibles } from '../../compartido/redes-sociales';
import type { ContextoAdministracion } from './servicio';

const noEncontrado = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese recurso');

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

export async function consultarMisRedes(contexto: ContextoAdministracion): Promise<MisRedes> {
  const membresia = await baseDatos.membresia.findFirst({
    where: membresiaPropia(contexto),
    select: {
      redesPropietario: true,
      publicarRedes: true,
      perfilBarbero: { select: { redesSociales: true } },
    },
  });
  if (!membresia) throw noEncontrado();
  if (contexto.rol === 'PROPIETARIO') {
    return {
      enlaces: redesDisponibles(membresia.redesPropietario) ?? {},
      publicar: membresia.publicarRedes,
    };
  }
  if (!membresia.perfilBarbero) throw noEncontrado();
  return { enlaces: redesDisponibles(membresia.perfilBarbero.redesSociales) ?? {}, publicar: true };
}

export async function guardarMisRedes(
  contexto: ContextoAdministracion,
  datos: MisRedes,
): Promise<MisRedes> {
  const enlaces = redesDisponibles(datos.enlaces) ?? {};
  const donde = membresiaPropia(contexto);
  if (contexto.rol === 'PROPIETARIO') {
    const { count } = await baseDatos.membresia.updateMany({
      where: donde,
      data: { redesPropietario: enlaces, publicarRedes: datos.publicar },
    });
    if (count !== 1) throw noEncontrado();
    return { enlaces, publicar: datos.publicar };
  }

  const { count } = await baseDatos.perfilBarbero.updateMany({
    where: { barberiaId: contexto.barberiaId, membresia: donde },
    data: { redesSociales: enlaces },
  });
  if (count !== 1) throw noEncontrado();
  return { enlaces, publicar: true };
}
