-- AlterTable
ALTER TABLE "AcdComparison" ADD COLUMN "estimated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AcdComparison" ADD COLUMN "advisory" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "AcdComparisonLine" ADD COLUMN "advisory" TEXT NOT NULL DEFAULT '';
ALTER TABLE "AcdComparisonLine" ADD COLUMN "benchmarkLow" DOUBLE PRECISION;
ALTER TABLE "AcdComparisonLine" ADD COLUMN "benchmarkHigh" DOUBLE PRECISION;
ALTER TABLE "AcdComparisonLine" ADD COLUMN "benchmarkSource" TEXT NOT NULL DEFAULT '';
ALTER TABLE "AcdComparisonLine" ADD COLUMN "priceLinks" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "PriceLookupCache" (
    "queryKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceLookupCache_pkey" PRIMARY KEY ("queryKey")
);
