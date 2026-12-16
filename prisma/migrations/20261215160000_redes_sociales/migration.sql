ALTER TABLE "barberias" ADD COLUMN "redesSociales" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "perfiles_barbero" ADD COLUMN "redesSociales" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "membresias"
  ADD COLUMN "redesPropietario" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "publicarRedes" BOOLEAN NOT NULL DEFAULT false;
