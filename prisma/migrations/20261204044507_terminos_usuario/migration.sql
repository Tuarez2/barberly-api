-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "terminosAceptadosEn" TIMESTAMPTZ(3),
ADD COLUMN     "versionTerminos" VARCHAR(20);
