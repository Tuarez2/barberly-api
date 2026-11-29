-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "firebaseUid" VARCHAR(128),
ALTER COLUMN "telefono" DROP NOT NULL,
ALTER COLUMN "claveHash" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_firebaseUid_key" ON "usuarios"("firebaseUid");
