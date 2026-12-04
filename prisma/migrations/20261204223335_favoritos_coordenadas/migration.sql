-- AlterTable
ALTER TABLE "barberias" ADD COLUMN     "latitud" DECIMAL(9,6),
ADD COLUMN     "longitud" DECIMAL(9,6);

-- CreateTable
CREATE TABLE "favoritos" (
    "usuarioId" UUID NOT NULL,
    "barberiaId" UUID NOT NULL,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "favoritos_pkey" PRIMARY KEY ("usuarioId","barberiaId")
);

-- CreateIndex
CREATE INDEX "favoritos_usuarioId_creadoEn_idx" ON "favoritos"("usuarioId", "creadoEn" DESC);

-- AddForeignKey
ALTER TABLE "favoritos" ADD CONSTRAINT "favoritos_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favoritos" ADD CONSTRAINT "favoritos_barberiaId_fkey" FOREIGN KEY ("barberiaId") REFERENCES "barberias"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Coordenadas (D-58): rango valido y ambas nulas o ambas presentes.
ALTER TABLE "barberias" ADD CONSTRAINT "ck_barberias_latitud_rango" CHECK ("latitud" IS NULL OR ("latitud" >= -90 AND "latitud" <= 90));
ALTER TABLE "barberias" ADD CONSTRAINT "ck_barberias_longitud_rango" CHECK ("longitud" IS NULL OR ("longitud" >= -180 AND "longitud" <= 180));
ALTER TABLE "barberias" ADD CONSTRAINT "ck_barberias_coordenadas_juntas" CHECK (("latitud" IS NULL) = ("longitud" IS NULL));
