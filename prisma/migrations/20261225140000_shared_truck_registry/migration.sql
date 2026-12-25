-- AlterTable
ALTER TABLE "Truck" ADD COLUMN "truckCompany" TEXT;

-- Backfill a company label from the existing Transport owner fields. Owner name stays blank until the office completes it.
UPDATE "Truck"
SET "truckCompany" = CASE
  WHEN "ownerCompany" = 'CARGOKING' THEN 'Cargoking Express Limited'
  WHEN "ownerCompany" = 'NEXUS' THEN 'Nexus'
  WHEN COALESCE(NULLIF(BTRIM("ownerOther"), ''), '') <> '' THEN BTRIM("ownerOther")
  WHEN COALESCE(NULLIF(BTRIM("transporterName"), ''), '') <> '' THEN BTRIM("transporterName")
  ELSE NULL
END
WHERE "truckCompany" IS NULL;

-- AlterTable
ALTER TABLE "FuelRecord" ADD COLUMN "truckId" TEXT;

UPDATE "FuelRecord" AS fuel
SET "truckId" = truck.id
FROM "Truck" AS truck
WHERE REPLACE(UPPER(fuel."truckNumber"), ' ', '') = truck.registration;

-- DropForeignKey
ALTER TABLE "FuelRecord" DROP CONSTRAINT IF EXISTS "FuelRecord_registeredTruckId_fkey";

-- DropIndex
DROP INDEX IF EXISTS "FuelRecord_registeredTruckId_idx";

-- AlterTable
ALTER TABLE "FuelRecord" DROP COLUMN IF EXISTS "registeredTruckId";

-- DropTable
DROP TABLE IF EXISTS "RegisteredTruck";

-- CreateIndex
CREATE INDEX "FuelRecord_truckId_idx" ON "FuelRecord"("truckId");

-- AddForeignKey
ALTER TABLE "FuelRecord" ADD CONSTRAINT "FuelRecord_truckId_fkey" FOREIGN KEY ("truckId") REFERENCES "Truck"("id") ON DELETE SET NULL ON UPDATE CASCADE;
