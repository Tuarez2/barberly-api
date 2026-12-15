-- CreateEnum
CREATE TYPE "EstadoDevolucion" AS ENUM ('EN_REVERSO', 'PENDIENTE', 'MARCADA', 'RECIBIDA', 'RECLAMADA', 'REVERTIDA');

-- AlterTable
ALTER TABLE "pagos" ADD COLUMN     "anticipoCobradoEn" TIMESTAMPTZ(3),
ADD COLUMN     "devolucionEstado" "EstadoDevolucion",
ADD COLUMN     "devolucionMarcadaEn" TIMESTAMPTZ(3),
ADD COLUMN     "devolucionRecordadaEn" TIMESTAMPTZ(3),
ADD COLUMN     "devolucionVenceEn" TIMESTAMPTZ(3),
ADD COLUMN     "devolucionVencidaAvisadaEn" TIMESTAMPTZ(3),
ADD COLUMN     "devolucionVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "pagos_barberiaId_devolucionEstado_devolucionVenceEn_idx" ON "pagos"("barberiaId", "devolucionEstado", "devolucionVenceEn");

-- CreateIndex
CREATE INDEX "pagos_devolucionEstado_devolucionVenceEn_idx" ON "pagos"("devolucionEstado", "devolucionVenceEn");

-- CreateIndex
CREATE INDEX "registros_auditoria_barberiaId_entidadId_tipoEntidad_idx" ON "registros_auditoria"("barberiaId", "entidadId", "tipoEntidad");

-- Los pagos anteriores a B ya registraban la aprobación y el reverso en auditoría.
UPDATE "pagos" p
SET "anticipoCobradoEn" = a."creadoEn"
FROM (
  SELECT "barberiaId", "entidadId", min("creadoEn") AS "creadoEn"
  FROM "registros_auditoria"
  WHERE "tipoEntidad" = 'Pago' AND "accion" IN ('ANTICIPO_APROBADO', 'ANTICIPO_TARDIO')
  GROUP BY "barberiaId", "entidadId"
) a
WHERE p."barberiaId" = a."barberiaId" AND p."id" = a."entidadId" AND p."tipo" = 'ANTICIPO';

-- Los reversos iniciados por A que quedaron sin confirmar pasan a la gestión manual.
UPDATE "pagos" p
SET "devolucionEstado" = 'PENDIENTE',
    "devolucionVersion" = 1,
    "devolucionVenceEn" = (
      SELECT ((dia + interval '1 day' - interval '1 millisecond') AT TIME ZONE 'America/Guayaquil')
      FROM generate_series(
        date_trunc('day', p."reembolsoPendienteEn" AT TIME ZONE 'America/Guayaquil') + interval '1 day',
        date_trunc('day', p."reembolsoPendienteEn" AT TIME ZONE 'America/Guayaquil') + interval '8 days',
        interval '1 day'
      ) AS fecha(dia)
      WHERE extract(isodow FROM dia) <= 5
      ORDER BY dia
      OFFSET 4 LIMIT 1
    )
WHERE p."tipo" = 'ANTICIPO' AND p."estado" = 'PENDIENTE' AND p."reembolsoPendienteEn" IS NOT NULL;

UPDATE "pagos" p
SET "devolucionEstado" = 'REVERTIDA', "devolucionVersion" = 1
WHERE p."tipo" = 'ANTICIPO' AND p."estado" = 'REEMBOLSADO'
  AND EXISTS (
    SELECT 1 FROM "registros_auditoria" a
    WHERE a."barberiaId" = p."barberiaId" AND a."entidadId" = p."id"
      AND a."tipoEntidad" = 'Pago' AND a."accion" = 'ANTICIPO_REEMBOLSADO'
  );

INSERT INTO "registros_auditoria"
  ("id", "barberiaId", "entidadId", "tipoEntidad", "accion", "creadoEn", "despues")
SELECT gen_random_uuid(), p."barberiaId", p."id", 'Pago', 'DEVOLUCION_ANTICIPO', fechas.fecha,
       jsonb_build_object('citaId', p."citaId", 'estado', p."devolucionEstado", 'version', 1,
         'fecha', to_char(fechas.fecha AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
FROM "pagos" p
CROSS JOIN LATERAL (
  SELECT COALESCE(p."reembolsoPendienteEn", min(a."creadoEn")) AS fecha
  FROM "registros_auditoria" a
  WHERE a."barberiaId" = p."barberiaId" AND a."entidadId" = p."id"
    AND a."tipoEntidad" = 'Pago' AND a."accion" = 'ANTICIPO_REEMBOLSADO'
) fechas
WHERE p."devolucionEstado" IN ('PENDIENTE', 'REVERTIDA');
