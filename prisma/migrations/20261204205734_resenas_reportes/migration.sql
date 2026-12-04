-- CreateEnum
CREATE TYPE "EstadoReporteResena" AS ENUM ('PENDIENTE', 'REVISADO', 'DESCARTADO');

-- AlterTable
ALTER TABLE "barberias" ADD COLUMN     "calificacionPromedio" DECIMAL(3,2) NOT NULL DEFAULT 0,
ADD COLUMN     "totalResenas" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "citas" ADD COLUMN     "completadaEn" TIMESTAMPTZ(3),
ADD COLUMN     "resenaSolicitadaEn" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "resenas" (
    "id" UUID NOT NULL,
    "citaId" UUID NOT NULL,
    "barberiaId" UUID NOT NULL,
    "clienteId" UUID NOT NULL,
    "perfilBarberoId" UUID NOT NULL,
    "calificacion" SMALLINT NOT NULL,
    "comentario" VARCHAR(500),
    "oculta" BOOLEAN NOT NULL DEFAULT false,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "resenas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reportes_resena" (
    "id" UUID NOT NULL,
    "resenaId" UUID NOT NULL,
    "barberiaId" UUID NOT NULL,
    "reportadoPorId" UUID NOT NULL,
    "motivo" VARCHAR(300) NOT NULL,
    "estado" "EstadoReporteResena" NOT NULL DEFAULT 'PENDIENTE',
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reportes_resena_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "resenas_citaId_key" ON "resenas"("citaId");

-- CreateIndex
CREATE INDEX "resenas_barberiaId_oculta_creadoEn_idx" ON "resenas"("barberiaId", "oculta", "creadoEn" DESC);

-- CreateIndex
CREATE INDEX "resenas_perfilBarberoId_idx" ON "resenas"("perfilBarberoId");

-- CreateIndex
CREATE INDEX "resenas_clienteId_idx" ON "resenas"("clienteId");

-- CreateIndex
CREATE UNIQUE INDEX "resenas_citaId_barberiaId_key" ON "resenas"("citaId", "barberiaId");

-- CreateIndex
CREATE INDEX "reportes_resena_barberiaId_estado_creadoEn_idx" ON "reportes_resena"("barberiaId", "estado", "creadoEn" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "reportes_resena_resenaId_reportadoPorId_key" ON "reportes_resena"("resenaId", "reportadoPorId");

-- CreateIndex
CREATE INDEX "citas_estado_completadaEn_idx" ON "citas"("estado", "completadaEn");

-- AddForeignKey
ALTER TABLE "resenas" ADD CONSTRAINT "resenas_citaId_barberiaId_fkey" FOREIGN KEY ("citaId", "barberiaId") REFERENCES "citas"("id", "barberiaId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "resenas" ADD CONSTRAINT "resenas_barberiaId_fkey" FOREIGN KEY ("barberiaId") REFERENCES "barberias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "resenas" ADD CONSTRAINT "resenas_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "resenas" ADD CONSTRAINT "resenas_perfilBarberoId_barberiaId_fkey" FOREIGN KEY ("perfilBarberoId", "barberiaId") REFERENCES "perfiles_barbero"("id", "barberiaId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "reportes_resena" ADD CONSTRAINT "reportes_resena_resenaId_fkey" FOREIGN KEY ("resenaId") REFERENCES "resenas"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "reportes_resena" ADD CONSTRAINT "reportes_resena_barberiaId_fkey" FOREIGN KEY ("barberiaId") REFERENCES "barberias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "reportes_resena" ADD CONSTRAINT "reportes_resena_reportadoPorId_fkey" FOREIGN KEY ("reportadoPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Backfill: citas COMPLETADA existentes reciben actualizadoEn como completadaEn (D-57).
UPDATE "citas" SET "completadaEn" = "actualizadoEn" WHERE "estado" = 'COMPLETADA' AND "completadaEn" IS NULL;

-- CheckConstraint: calificacion entera entre 1 y 5, promedio en [0, 5] y conteo >= 0 (RN-RES-A).
ALTER TABLE "resenas" ADD CONSTRAINT "ck_resenas_calificacion" CHECK ("calificacion" BETWEEN 1 AND 5);
ALTER TABLE "barberias" ADD CONSTRAINT "ck_barberias_calificacion_promedio" CHECK ("calificacionPromedio" >= 0 AND "calificacionPromedio" <= 5);
ALTER TABLE "barberias" ADD CONSTRAINT "ck_barberias_total_resenas" CHECK ("totalResenas" >= 0);
