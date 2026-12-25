-- E4D.BP (D-149, T10.332): sesiones identificadas por sesionId, cliente (APP/PANEL) e iniciadaEn.
CREATE TYPE "ClienteSesion" AS ENUM ('APP', 'PANEL');

ALTER TABLE "tokens_renovacion"
  ADD COLUMN "sesionId" UUID,
  ADD COLUMN "cliente" "ClienteSesion" NOT NULL DEFAULT 'APP',
  ADD COLUMN "iniciadaEn" TIMESTAMPTZ(3);

-- Cada fila actual es su propia sesion e iniciadaEn = creadoEn.
UPDATE "tokens_renovacion"
SET
  "sesionId" = "id",
  "iniciadaEn" = "creadoEn";

-- Las filas de dispositivo 'panel web' quedan como PANEL y revocadas (sus duenos entran una vez mas).
UPDATE "tokens_renovacion"
SET
  "cliente" = 'PANEL',
  "revocadoEn" = COALESCE("revocadoEn", CURRENT_TIMESTAMP)
WHERE "dispositivo" = 'panel web';

ALTER TABLE "tokens_renovacion"
  ALTER COLUMN "sesionId" SET NOT NULL,
  ALTER COLUMN "iniciadaEn" SET NOT NULL,
  ALTER COLUMN "iniciadaEn" SET DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "tokens_renovacion_sesionId_idx" ON "tokens_renovacion"("sesionId");
CREATE INDEX "tokens_renovacion_expiraEn_idx" ON "tokens_renovacion"("expiraEn");
