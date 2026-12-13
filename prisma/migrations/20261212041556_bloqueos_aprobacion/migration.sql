-- CreateEnum
CREATE TYPE "ModoBloqueos" AS ENUM ('AVISAR', 'APROBAR');

-- CreateEnum
CREATE TYPE "EstadoBloqueo" AS ENUM ('APROBADO', 'PENDIENTE');

-- AlterTable
ALTER TABLE "barberias" ADD COLUMN     "modoBloqueos" "ModoBloqueos" NOT NULL DEFAULT 'AVISAR';

-- AlterTable
ALTER TABLE "bloqueos" ADD COLUMN     "estado" "EstadoBloqueo" NOT NULL DEFAULT 'APROBADO';
