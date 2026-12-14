-- AlterTable (D-83, O4: visibilidad temporal independiente de publicada D-07)
ALTER TABLE "barberias" ADD COLUMN     "visibleParaClientes" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "fechaRegresoEn" TIMESTAMPTZ(3);

-- Restricción CHECK (D-83): si es visible para clientes, fechaRegresoEn debe ser NULL.
ALTER TABLE "barberias"
    ADD CONSTRAINT "ck_barberias_fecha_regreso" CHECK ("visibleParaClientes" = FALSE OR "fechaRegresoEn" IS NULL);
