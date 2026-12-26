-- AlterTable
ALTER TABLE "EpraFuelPrice" ADD COLUMN "buyingPricePerLitre" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "FuelRecord" ADD COLUMN "basePumpPricePerLitre" DECIMAL(12,2);
ALTER TABLE "FuelRecord" ADD COLUMN "discountPerLitre" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "FuelRecord" ADD COLUMN "buyingPricePerLitre" DECIMAL(12,2);

-- Existing fuel rows were charged at the pump price with no discount.
UPDATE "FuelRecord" SET "basePumpPricePerLitre" = "pricePerLitre" WHERE "basePumpPricePerLitre" IS NULL;

-- CreateTable
CREATE TABLE "FuelCompanyDiscount" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "companyName" TEXT NOT NULL,
    "discountPerLitre" INTEGER NOT NULL,
    "approvedBy" TEXT NOT NULL,
    "approvedAt" TIMESTAMP(3) NOT NULL,
    "cycleStart" TEXT NOT NULL,
    "reviewStatus" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FuelCompanyDiscount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FuelCompanyDiscount_cycleStart_companyName_idx" ON "FuelCompanyDiscount"("cycleStart", "companyName");
