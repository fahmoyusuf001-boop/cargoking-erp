-- Existing fuel records and trips stay containerized.
ALTER TABLE "FuelRecord" ADD COLUMN "cargoType" TEXT NOT NULL DEFAULT 'CONTAINERIZED';
ALTER TABLE "FuelRecord" ADD COLUMN "loadNote" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Trip" ADD COLUMN "cargoType" TEXT NOT NULL DEFAULT 'CONTAINERIZED';
ALTER TABLE "Trip" ADD COLUMN "loadNote" TEXT NOT NULL DEFAULT '';

CREATE INDEX "FuelRecord_cargoType_blNumber_idx" ON "FuelRecord"("cargoType", "blNumber");
CREATE INDEX "Trip_cargoType_idx" ON "Trip"("cargoType");
