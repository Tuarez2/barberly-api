-- CreateTable
CREATE TABLE "usos_pruebatelo" (
    "id" UUID NOT NULL,
    "usuarioId" UUID NOT NULL,
    "barberiaId" UUID NOT NULL,
    "servicioId" UUID NOT NULL,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "usos_pruebatelo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "usos_pruebatelo_usuarioId_creadoEn_idx" ON "usos_pruebatelo"("usuarioId", "creadoEn");

-- CreateIndex
CREATE INDEX "usos_pruebatelo_barberiaId_idx" ON "usos_pruebatelo"("barberiaId");

-- CreateIndex
CREATE INDEX "usos_pruebatelo_servicioId_barberiaId_idx" ON "usos_pruebatelo"("servicioId", "barberiaId");

-- AddForeignKey
ALTER TABLE "usos_pruebatelo" ADD CONSTRAINT "usos_pruebatelo_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "usos_pruebatelo" ADD CONSTRAINT "usos_pruebatelo_barberiaId_fkey" FOREIGN KEY ("barberiaId") REFERENCES "barberias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "usos_pruebatelo" ADD CONSTRAINT "usos_pruebatelo_servicioId_barberiaId_fkey" FOREIGN KEY ("servicioId", "barberiaId") REFERENCES "servicios"("id", "barberiaId") ON DELETE RESTRICT ON UPDATE RESTRICT;
