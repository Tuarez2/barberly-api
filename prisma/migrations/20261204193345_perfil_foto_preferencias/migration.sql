-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "archivoFoto" VARCHAR(255);

-- CreateTable
CREATE TABLE "preferencias_notificacion" (
    "usuarioId" UUID NOT NULL,
    "recordatorios" BOOLEAN NOT NULL DEFAULT true,
    "listaEspera" BOOLEAN NOT NULL DEFAULT true,
    "resenas" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "preferencias_notificacion_pkey" PRIMARY KEY ("usuarioId")
);

-- AddForeignKey
ALTER TABLE "preferencias_notificacion" ADD CONSTRAINT "preferencias_notificacion_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
