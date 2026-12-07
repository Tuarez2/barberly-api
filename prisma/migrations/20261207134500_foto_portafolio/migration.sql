-- CreateTable
CREATE TABLE "fotos_portafolio" (
    "id" UUID NOT NULL,
    "perfilBarberoId" UUID NOT NULL,
    "barberiaId" UUID NOT NULL,
    "clave" VARCHAR(255) NOT NULL,
    "estilo" VARCHAR(40) NOT NULL,
    "descripcion" VARCHAR(120),
    "consentimientoPor" UUID NOT NULL,
    "consentimientoEn" TIMESTAMPTZ(3) NOT NULL,
    "creadaEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fotos_portafolio_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fotos_portafolio_clave_key" ON "fotos_portafolio"("clave");

-- CreateIndex
CREATE INDEX "idx_fotos_portafolio_barberia_estilo_creada" ON "fotos_portafolio"("barberiaId", "estilo", "creadaEn" DESC);

-- CreateIndex
CREATE INDEX "idx_fotos_portafolio_perfil_creada_id" ON "fotos_portafolio"("perfilBarberoId", "creadaEn" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "fotos_portafolio_consentimientoPor_idx" ON "fotos_portafolio"("consentimientoPor");

-- AddForeignKey
ALTER TABLE "fotos_portafolio" ADD CONSTRAINT "fotos_portafolio_perfilBarberoId_barberiaId_fkey" FOREIGN KEY ("perfilBarberoId", "barberiaId") REFERENCES "perfiles_barbero"("id", "barberiaId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "fotos_portafolio" ADD CONSTRAINT "fotos_portafolio_barberiaId_fkey" FOREIGN KEY ("barberiaId") REFERENCES "barberias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "fotos_portafolio" ADD CONSTRAINT "fotos_portafolio_consentimientoPor_fkey" FOREIGN KEY ("consentimientoPor") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
