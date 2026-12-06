-- AlterTable
ALTER TABLE "preferencias_notificacion"
    ADD COLUMN "volver" BOOLEAN,
    ADD COLUMN "volverPreguntadoVeces" SMALLINT NOT NULL DEFAULT 0,
    ADD COLUMN "volverPreguntadoCitaId" UUID,
    ADD CONSTRAINT "chk_preferencias_volver_preguntado_veces"
        CHECK ("volverPreguntadoVeces" >= 0 AND "volverPreguntadoVeces" <= 2);

-- CreateTable
CREATE TABLE "recordatorios_volver" (
    "id" UUID NOT NULL,
    "usuarioId" UUID NOT NULL,
    "barberiaId" UUID NOT NULL,
    "ultimaCitaId" UUID NOT NULL,
    "enviadoEn" TIMESTAMPTZ(3) NOT NULL,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recordatorios_volver_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recordatorios_volver_usuarioId_barberiaId_key" ON "recordatorios_volver"("usuarioId", "barberiaId");

-- CreateIndex
CREATE INDEX "recordatorios_volver_barberiaId_idx" ON "recordatorios_volver"("barberiaId");

-- AddForeignKey
ALTER TABLE "recordatorios_volver" ADD CONSTRAINT "recordatorios_volver_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "recordatorios_volver" ADD CONSTRAINT "recordatorios_volver_barberiaId_fkey" FOREIGN KEY ("barberiaId") REFERENCES "barberias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
