-- AlterTable
ALTER TABLE "barberias" ALTER COLUMN "minutosPagoAnticipo" SET DEFAULT 15;

-- AlterTable
ALTER TABLE "citas" ADD COLUMN     "anticipoAceptadoEn" TIMESTAMPTZ(3),
ADD COLUMN     "politicaAnticipo" JSONB;

-- AlterTable
ALTER TABLE "pagos" ADD COLUMN     "cuentaPagosId" UUID,
ADD COLUMN     "reembolsoPendienteEn" TIMESTAMPTZ(3),
ADD COLUMN     "transaccionPasarela" VARCHAR(120),
ADD COLUMN     "urlPago" TEXT;

-- CreateTable
CREATE TABLE "cuentas_pagos" (
    "id" UUID NOT NULL,
    "barberiaId" UUID NOT NULL,
    "proveedor" VARCHAR(16) NOT NULL,
    "cifrado" TEXT NOT NULL,
    "versionClave" INTEGER NOT NULL,
    "ultimosCuatro" CHAR(4) NOT NULL,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cuentas_pagos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_pagos_id_barberiaId_key" ON "cuentas_pagos"("id", "barberiaId");

-- CreateIndex
CREATE UNIQUE INDEX "uq_cuenta_pago_activa" ON "cuentas_pagos"("barberiaId", "proveedor") WHERE (activa);

-- CreateIndex
CREATE UNIQUE INDEX "pagos_transaccionPasarela_key" ON "pagos"("transaccionPasarela");

-- CreateIndex
CREATE INDEX "pagos_cuentaPagosId_barberiaId_idx" ON "pagos"("cuentaPagosId", "barberiaId");

-- CreateIndex
CREATE INDEX "pagos_reembolsoPendienteEn_idx" ON "pagos"("reembolsoPendienteEn");

-- AddForeignKey
ALTER TABLE "cuentas_pagos" ADD CONSTRAINT "cuentas_pagos_barberiaId_fkey" FOREIGN KEY ("barberiaId") REFERENCES "barberias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_cuentaPagosId_barberiaId_fkey" FOREIGN KEY ("cuentaPagosId", "barberiaId") REFERENCES "cuentas_pagos"("id", "barberiaId") ON DELETE RESTRICT ON UPDATE CASCADE;
