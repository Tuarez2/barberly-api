-- AlterTable
ALTER TABLE "consultas_estilo" ALTER COLUMN "barberiaId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "usos_pruebatelo" ADD COLUMN     "estilo" VARCHAR(40),
ALTER COLUMN "barberiaId" DROP NOT NULL,
ALTER COLUMN "servicioId" DROP NOT NULL;
