-- D-85 (E5.C, EST-06): las estadisticas del asesor filtran consultas por barberia y periodo.
-- DropIndex
DROP INDEX "consultas_estilo_barberiaId_idx";

-- CreateIndex
CREATE INDEX "consultas_estilo_barberiaId_creadoEn_idx" ON "consultas_estilo"("barberiaId", "creadoEn");
