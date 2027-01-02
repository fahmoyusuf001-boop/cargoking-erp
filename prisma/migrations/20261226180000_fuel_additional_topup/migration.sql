-- Existing fuel records keep their litres and cost. Top-up columns start empty.
ALTER TABLE "FuelRecord" ADD COLUMN "initialLitres" DECIMAL(12,2);
ALTER TABLE "FuelRecord" ADD COLUMN "additionalLitres" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "FuelRecord" ADD COLUMN "additionalPricePerLitre" DECIMAL(12,2);
ALTER TABLE "FuelRecord" ADD COLUMN "additionalTotalCost" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "FuelRecord" ADD COLUMN "additionalGivenByName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "FuelRecord" ADD COLUMN "additionalApprovedBy" TEXT NOT NULL DEFAULT '';
ALTER TABLE "FuelRecord" ADD COLUMN "additionalIssuedAt" TIMESTAMP(3);
