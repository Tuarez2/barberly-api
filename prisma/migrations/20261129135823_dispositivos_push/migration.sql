-- CreateEnum
CREATE TYPE "PlataformaPush" AS ENUM ('ANDROID', 'IOS');

-- CreateTable
CREATE TABLE "dispositivos_push" (
    "id" UUID NOT NULL,
    "usuarioId" UUID NOT NULL,
    "token" VARCHAR(200) NOT NULL,
    "plataforma" "PlataformaPush" NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "ultimoUsoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "dispositivos_push_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "dispositivos_push_token_key" ON "dispositivos_push"("token");

-- CreateIndex
CREATE INDEX "dispositivos_push_usuarioId_idx" ON "dispositivos_push"("usuarioId");

-- AddForeignKey
ALTER TABLE "dispositivos_push" ADD CONSTRAINT "dispositivos_push_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
