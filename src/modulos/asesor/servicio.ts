// Asesor de estilo (T5.2, IA-01, RN-28, D-31). Consentimiento: PUT /usuarios/yo/consentimiento-ia.
// true guarda ahora (si ya habia fecha, la conserva); false la pone en nulo. Cada cambio queda en
// RegistroAuditoria sin barberia: es un dato del usuario, no de una barberia.
import { baseDatos } from '../../compartido/base-datos';
import { ErrorNegocio } from '../../compartido/errores';
import { ahora } from '../../compartido/reloj';
import type { DatosConsentimientoIa, EntradaConsentimientoIa } from './esquemas';

function enIso(fecha: Date | null): string | null {
  return fecha ? fecha.toISOString() : null;
}

export async function cambiarConsentimientoIa(
  usuarioId: string,
  entrada: EntradaConsentimientoIa,
): Promise<DatosConsentimientoIa> {
  const instante = ahora();
  return baseDatos.$transaction(async (tx) => {
    // Serializa los cambios del mismo usuario: dos PUT a la vez no auditan dos veces.
    await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${usuarioId}::uuid FOR UPDATE`;
    const actual = await tx.usuario.findUnique({
      where: { id: usuarioId },
      select: { consentimientoIaEn: true },
    });
    // autenticar ya comprobo que existe; esto solo cubre un borrado entre medio.
    if (!actual) throw new ErrorNegocio('AUTENTICACION_REQUERIDA', 401, 'Debes iniciar sesión');

    const antes = actual.consentimientoIaEn;
    const despues = entrada.consentimiento ? (antes ?? instante) : null;
    // Repetir el mismo valor no cambia nada ni se audita.
    if (enIso(antes) === enIso(despues)) return { consentimientoIaEn: enIso(despues) };

    await tx.usuario.update({ where: { id: usuarioId }, data: { consentimientoIaEn: despues } });
    await tx.registroAuditoria.create({
      data: {
        barberiaId: null,
        actorId: usuarioId,
        accion: entrada.consentimiento ? 'CONSENTIMIENTO_IA_DADO' : 'CONSENTIMIENTO_IA_RETIRADO',
        tipoEntidad: 'Usuario',
        entidadId: usuarioId,
        antes: { consentimientoIaEn: enIso(antes) },
        despues: { consentimientoIaEn: enIso(despues) },
      },
    });
    return { consentimientoIaEn: enIso(despues) };
  });
}
