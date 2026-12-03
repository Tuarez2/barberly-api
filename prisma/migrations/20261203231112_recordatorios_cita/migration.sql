-- AlterTable
ALTER TABLE "citas" ADD COLUMN     "recordatorio1hEnviadoEn" TIMESTAMPTZ(3),
ADD COLUMN     "recordatorio24hEnviadoEn" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "citas_estado_iniciaEn_idx" ON "citas"("estado", "iniciaEn");

-- CreateIndex
CREATE INDEX "citas_estado_anticipoVenceEn_idx" ON "citas"("estado", "anticipoVenceEn");
