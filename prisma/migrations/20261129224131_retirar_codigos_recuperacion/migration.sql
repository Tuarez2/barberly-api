/*
  Warnings:

  - You are about to drop the `codigos_recuperacion` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "codigos_recuperacion" DROP CONSTRAINT "codigos_recuperacion_usuarioId_fkey";

-- DropTable
DROP TABLE "codigos_recuperacion";
