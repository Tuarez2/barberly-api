-- CreateEnum
CREATE TYPE "TipoUsoIaAsistida" AS ENUM ('PORTAFOLIO', 'SERVICIO', 'BARBERIA');

-- CreateTable
CREATE TABLE "usos_ia_asistida" (
    "id" UUID NOT NULL,
    "barberiaId" UUID NOT NULL,
    "tipo" "TipoUsoIaAsistida" NOT NULL,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usos_ia_asistida_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "usos_ia_asistida_barberiaId_creadoEn_idx" ON "usos_ia_asistida"("barberiaId", "creadoEn");

-- AddForeignKey
ALTER TABLE "usos_ia_asistida" ADD CONSTRAINT "usos_ia_asistida_barberiaId_fkey" FOREIGN KEY ("barberiaId") REFERENCES "barberias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
