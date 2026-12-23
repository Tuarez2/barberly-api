// «Corte ofrecido» (D-131): la unica condicion para decir que una barberia hace un corte. Un
// servicio activo lo marca y tiene al menos un barbero que atiende, con membresia ACTIVO y usuario
// activo. Sin una barberia ya validada, ademas, la barberia acepta reservas. La usan el asesor y
// «Donde hacertelo».
import { Prisma } from '../generado/prisma/client';
import { baseDatos } from './base-datos';
import { ESTILOS_CORTE } from './contrato';
import { sqlBarberiaAceptaReservas } from './publicacion';
import { ahora } from './reloj';

// Sobre el alias `s` de "servicios".
export const SQL_SERVICIO_OFRECIDO = Prisma.sql`s."activo" AND EXISTS (
  SELECT 1
  FROM "servicios_barbero" sb
  JOIN "perfiles_barbero" pb
    ON pb."id" = sb."perfilBarberoId" AND pb."barberiaId" = sb."barberiaId"
  JOIN "membresias" m ON m."id" = pb."membresiaId"
  JOIN "usuarios" u ON u."id" = m."usuarioId"
  WHERE sb."barberiaId" = s."barberiaId"
    AND sb."servicioId" = s."id"
    AND pb."atiende" AND m."estado" = 'ACTIVO'
    AND u."activo"
)`;

type Estilo = (typeof ESTILOS_CORTE)[number];

const RECOMENDABLES: Estilo[] = ESTILOS_CORTE.filter((estilo) => estilo.recomendable);

// Sobre los alias `b` de "barberias" y `s` de "servicios".
function sqlOfertaRecomendable() {
  const codigos = RECOMENDABLES.map((estilo) => estilo.codigo);
  return Prisma.sql`
    FROM "barberias" b
    JOIN "servicios" s ON s."barberiaId" = b."id"
    WHERE ${sqlBarberiaAceptaReservas(ahora().toISOString())}
      AND s."etiquetasEstilo" && ${codigos}::text[]
      AND ${SQL_SERVICIO_OFRECIDO}`;
}

// ¿Hay algun corte recomendable ofrecido? Para avisar antes de pedir las fotos: barato, se detiene
// en el primero.
export async function hayCortesOfrecidos(): Promise<boolean> {
  const [fila] = await baseDatos.$queryRaw<{ hay: boolean }[]>`
    SELECT EXISTS (SELECT 1 ${sqlOfertaRecomendable()}) AS "hay"`;
  return fila?.hay === true;
}

// Los cortes recomendables que ofrece alguna barberia, en el orden de la lista.
export async function cortesOfrecidos(): Promise<Estilo[]> {
  const filas = await baseDatos.$queryRaw<{ codigo: string }[]>`
    SELECT DISTINCT unnest(s."etiquetasEstilo") AS "codigo" ${sqlOfertaRecomendable()}`;
  const ofrecidos = new Set(filas.map((fila) => fila.codigo));
  return RECOMENDABLES.filter((estilo) => ofrecidos.has(estilo.codigo));
}

// Los servicios ofrecidos de una barberia que ya se comprobo que acepta reservas, del mas barato al
// mas caro (empate: duracion, nombre, id): el primero que marca un corte es el que lo lleva.
export async function idsServiciosOfrecidos(barberiaId: string): Promise<string[]> {
  const filas = await baseDatos.$queryRaw<{ id: string }[]>`
    SELECT s."id" FROM "servicios" s
    WHERE s."barberiaId" = ${barberiaId}::uuid AND ${SQL_SERVICIO_OFRECIDO}
    ORDER BY s."precio" ASC, s."duracionMinutos" ASC, s."nombre" ASC, s."id" ASC`;
  return filas.map((fila) => fila.id);
}
