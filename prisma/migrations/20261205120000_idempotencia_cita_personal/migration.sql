-- Idempotencia de POST /barberias/:id/citas (RES-16, D2): citas creadas por el personal
-- (sin cliente) no las cubre @@unique([clienteId, claveIdempotencia]) porque NULL no colisiona.
CREATE UNIQUE INDEX "uq_citas_idempotencia_personal"
  ON "citas" ("barberiaId", "claveIdempotencia")
  WHERE "clienteId" IS NULL AND "claveIdempotencia" IS NOT NULL;
