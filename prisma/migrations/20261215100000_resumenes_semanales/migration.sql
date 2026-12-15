-- D-85 (E5.C, IA-12, RN-EST-E): resumen semanal del propietario.
-- CreateEnum
CREATE TYPE "EstadoResumenSemanal" AS ENUM ('GENERANDO', 'LISTO');

-- CreateEnum
CREATE TYPE "OrigenResumenSemanal" AS ENUM ('IA', 'PLANTILLA');

-- CreateTable
CREATE TABLE "resumenes_semanales" (
    "id" UUID NOT NULL,
    "barberiaId" UUID NOT NULL,
    "semanaInicio" DATE NOT NULL,
    "estado" "EstadoResumenSemanal" NOT NULL DEFAULT 'GENERANDO',
    "origen" "OrigenResumenSemanal",
    "texto" VARCHAR(600),
    "recomendacion" VARCHAR(200),
    "datos" JSONB,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resumenes_semanales_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "resumenes_semanales_barberiaId_semanaInicio_key" ON "resumenes_semanales"("barberiaId", "semanaInicio");

-- AddForeignKey
ALTER TABLE "resumenes_semanales" ADD CONSTRAINT "resumenes_semanales_barberiaId_fkey" FOREIGN KEY ("barberiaId") REFERENCES "barberias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Una fila LISTO siempre tiene origen, texto y recomendacion.
ALTER TABLE "resumenes_semanales" ADD CONSTRAINT "ck_resumenes_semanales_listo_completo" CHECK (
  "estado" <> 'LISTO' OR ("origen" IS NOT NULL AND "texto" IS NOT NULL AND "recomendacion" IS NOT NULL)
);
