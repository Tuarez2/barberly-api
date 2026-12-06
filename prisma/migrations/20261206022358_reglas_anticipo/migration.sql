-- CreateEnum
CREATE TYPE "TipoAnticipo" AS ENUM ('FIJO', 'PORCENTAJE');

-- CreateEnum
CREATE TYPE "AlcanceAnticipo" AS ENUM ('TODOS', 'CON_AUSENCIAS');

-- AlterTable
ALTER TABLE "barberias" ADD COLUMN     "alcanceAnticipo" "AlcanceAnticipo" NOT NULL DEFAULT 'TODOS',
ADD COLUMN     "minutosPagoAnticipo" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "porcentajeAnticipo" INTEGER,
ADD COLUMN     "tipoAnticipo" "TipoAnticipo" NOT NULL DEFAULT 'FIJO';

-- AlterTable
ALTER TABLE "servicios" ADD COLUMN     "sinAnticipo" BOOLEAN NOT NULL DEFAULT false;

-- Restricciones CHECK (ADM-10, ADM-15, D-61 a D-65). Sustituyen a las de rango más laxas de la migración inicial.
ALTER TABLE "barberias"
    DROP CONSTRAINT "ck_barberias_minutos_cancelacion",
    DROP CONSTRAINT "ck_barberias_minutos_anticipacion",
    DROP CONSTRAINT "ck_barberias_dias_anticipacion",
    DROP CONSTRAINT "ck_barberias_max_citas_activas",
    DROP CONSTRAINT "ck_barberias_anticipo",
    DROP CONSTRAINT "ck_barberias_monto_anticipo";

ALTER TABLE "barberias"
    ADD CONSTRAINT "ck_barberias_minutos_cancelacion" CHECK ("minutosMinCancelacion" BETWEEN 0 AND 2880 AND "minutosMinCancelacion" % 15 = 0),
    ADD CONSTRAINT "ck_barberias_minutos_anticipacion" CHECK ("minutosMinAnticipacion" BETWEEN 0 AND 1440 AND "minutosMinAnticipacion" % 15 = 0),
    ADD CONSTRAINT "ck_barberias_dias_anticipacion" CHECK ("diasMaxAnticipacion" BETWEEN 1 AND 90),
    ADD CONSTRAINT "ck_barberias_max_citas_activas" CHECK ("maxCitasActivas" BETWEEN 1 AND 10),
    ADD CONSTRAINT "ck_barberias_monto_anticipo" CHECK ("montoAnticipo" IS NULL OR ("montoAnticipo" >= 1.00 AND "montoAnticipo" <= 999.99)),
    ADD CONSTRAINT "ck_barberias_porcentaje_anticipo" CHECK ("porcentajeAnticipo" IS NULL OR "porcentajeAnticipo" BETWEEN 1 AND 100),
    ADD CONSTRAINT "ck_barberias_minutos_pago_anticipo" CHECK ("minutosPagoAnticipo" IN (15, 30, 60)),
    ADD CONSTRAINT "ck_barberias_anticipo_fijo" CHECK ("anticipoActivo" = FALSE OR "tipoAnticipo" <> 'FIJO' OR "montoAnticipo" IS NOT NULL),
    ADD CONSTRAINT "ck_barberias_anticipo_porcentaje" CHECK ("anticipoActivo" = FALSE OR "tipoAnticipo" <> 'PORCENTAJE' OR "porcentajeAnticipo" IS NOT NULL);
