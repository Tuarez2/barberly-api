-- D-139: huella del correo anterior.
ALTER TABLE "usuarios" ADD COLUMN "correoAnteriorHash" VARCHAR(64);
