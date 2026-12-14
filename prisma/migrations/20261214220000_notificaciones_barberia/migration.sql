-- AlterTable (E4D.I, D-84, RN-NOT-E): barberiaId nullable para aislar la bandeja del panel del propietario respecto a la app.
ALTER TABLE "notificaciones" ADD COLUMN "barberiaId" UUID;

-- Backfill (D-84): rellena barberiaId en filas existentes de avisos de bloqueos al propietario cuya barberia exista.
UPDATE "notificaciones" AS n
SET "barberiaId" = (n."datos"->>'barberiaId')::uuid
FROM "barberias" AS b
WHERE n."barberiaId" IS NULL
  AND n."tipo" IN ('BLOQUEO_CREADO', 'BLOQUEO_POR_APROBAR')
  AND (n."datos"->>'barberiaId') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  AND b."id" = (n."datos"->>'barberiaId')::uuid;

-- CreateIndex
CREATE INDEX "idx_notificaciones_usuario_barberia_creado_id" ON "notificaciones"("usuarioId", "barberiaId", "creadoEn" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "idx_notificaciones_usuario_barberia_no_leidas" ON "notificaciones"("usuarioId", "barberiaId") WHERE ("leidaEn" IS NULL);

-- AddForeignKey
ALTER TABLE "notificaciones" ADD CONSTRAINT "notificaciones_barberiaId_fkey" FOREIGN KEY ("barberiaId") REFERENCES "barberias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
