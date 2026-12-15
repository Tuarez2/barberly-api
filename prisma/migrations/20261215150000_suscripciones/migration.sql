-- CreateEnum
CREATE TYPE "PlanSuscripcion" AS ENUM ('BASICO', 'PRO');

-- CreateEnum
CREATE TYPE "EstadoSuscripcion" AS ENUM ('PRUEBA', 'GRACIA', 'SUSPENDIDA', 'ACTIVA');

-- AlterTable
ALTER TABLE "perfiles_barbero" ADD COLUMN     "atiende" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "suscripciones" (
    "barberiaId" UUID NOT NULL,
    "plan" "PlanSuscripcion" NOT NULL,
    "estado" "EstadoSuscripcion" NOT NULL,
    "pruebaInicioEn" TIMESTAMPTZ(3) NOT NULL,
    "pruebaVenceEn" TIMESTAMPTZ(3) NOT NULL,
    "graciaDias" INTEGER NOT NULL,
    "graciaVenceEn" TIMESTAMPTZ(3) NOT NULL,
    "periodoInicioEn" TIMESTAMPTZ(3),
    "periodoVenceEn" TIMESTAMPTZ(3),
    "suspendidaEn" TIMESTAMPTZ(3),
    "retenerHastaEn" TIMESTAMPTZ(3),
    "ultimoAvisoPruebaDias" INTEGER,

    CONSTRAINT "suscripciones_pkey" PRIMARY KEY ("barberiaId")
);

-- CreateTable
CREATE TABLE "pagos_suscripcion" (
    "id" UUID NOT NULL,
    "barberiaId" UUID NOT NULL,
    "propietarioId" UUID NOT NULL,
    "plan" "PlanSuscripcion" NOT NULL,
    "monto" DECIMAL(10,2) NOT NULL,
    "perfilesActivos" UUID[],
    "venceEn" TIMESTAMPTZ(3) NOT NULL,
    "confirmadoEn" TIMESTAMPTZ(3),

    CONSTRAINT "pagos_suscripcion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "suscripciones_estado_graciaVenceEn_idx" ON "suscripciones"("estado", "graciaVenceEn");

-- CreateIndex
CREATE INDEX "pagos_suscripcion_barberiaId_venceEn_idx" ON "pagos_suscripcion"("barberiaId", "venceEn");

-- AddForeignKey
ALTER TABLE "suscripciones" ADD CONSTRAINT "suscripciones_barberiaId_fkey" FOREIGN KEY ("barberiaId") REFERENCES "barberias"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_suscripcion" ADD CONSTRAINT "pagos_suscripcion_barberiaId_fkey" FOREIGN KEY ("barberiaId") REFERENCES "suscripciones"("barberiaId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Las barberías existentes empiezan la prueba en el mismo instante de migración.
INSERT INTO "suscripciones"
  ("barberiaId", "plan", "estado", "pruebaInicioEn", "pruebaVenceEn", "graciaDias", "graciaVenceEn")
SELECT "id", 'PRO', 'PRUEBA', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + interval '720 hours',
       5, CURRENT_TIMESTAMP + interval '840 hours'
FROM "barberias";

ALTER TABLE "suscripciones" ADD CONSTRAINT "ck_suscripciones_plazos"
CHECK ("pruebaVenceEn" > "pruebaInicioEn" AND "graciaDias" > 0
  AND ("periodoInicioEn" IS NULL) = ("periodoVenceEn" IS NULL)
  AND "graciaVenceEn" > COALESCE("periodoVenceEn", "pruebaVenceEn")
  AND ("periodoVenceEn" IS NULL OR "periodoVenceEn" > "periodoInicioEn"));

ALTER TABLE "pagos_suscripcion" ADD CONSTRAINT "ck_pagos_suscripcion_monto" CHECK ("monto" >= 0);
