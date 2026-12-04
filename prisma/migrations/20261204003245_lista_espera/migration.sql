-- CreateTable
CREATE TABLE "lista_espera" (
    "id" UUID NOT NULL,
    "barberiaId" UUID NOT NULL,
    "clienteId" UUID NOT NULL,
    "servicioId" UUID NOT NULL,
    "perfilBarberoId" UUID,
    "fecha" VARCHAR(10) NOT NULL,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lista_espera_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lista_espera_barberiaId_fecha_idx" ON "lista_espera"("barberiaId", "fecha");

-- CreateIndex
CREATE INDEX "lista_espera_clienteId_fecha_idx" ON "lista_espera"("clienteId", "fecha");

-- CreateIndex
CREATE INDEX "lista_espera_servicioId_barberiaId_idx" ON "lista_espera"("servicioId", "barberiaId");

-- CreateIndex
CREATE INDEX "lista_espera_perfilBarberoId_barberiaId_idx" ON "lista_espera"("perfilBarberoId", "barberiaId");

-- CreateIndex (D-52: NULLS NOT DISTINCT evita duplicados cuando perfilBarberoId es nulo = "Cualquiera")
CREATE UNIQUE INDEX "uq_lista_espera_inscripcion" ON "lista_espera"("clienteId", "barberiaId", "servicioId", "perfilBarberoId", "fecha") NULLS NOT DISTINCT;

-- AddForeignKey
ALTER TABLE "lista_espera" ADD CONSTRAINT "lista_espera_barberiaId_fkey" FOREIGN KEY ("barberiaId") REFERENCES "barberias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "lista_espera" ADD CONSTRAINT "lista_espera_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "lista_espera" ADD CONSTRAINT "lista_espera_servicioId_barberiaId_fkey" FOREIGN KEY ("servicioId", "barberiaId") REFERENCES "servicios"("id", "barberiaId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "lista_espera" ADD CONSTRAINT "lista_espera_perfilBarberoId_barberiaId_fkey" FOREIGN KEY ("perfilBarberoId", "barberiaId") REFERENCES "perfiles_barbero"("id", "barberiaId") ON DELETE RESTRICT ON UPDATE RESTRICT;
