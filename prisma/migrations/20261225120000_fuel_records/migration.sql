-- CreateTable
CREATE TABLE "FuelCompany" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FuelCompany_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EpraFuelPrice" (
    "id" TEXT NOT NULL,
    "pricePerLitre" DECIMAL(12,2) NOT NULL,
    "cycleStart" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,
    "updatedByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EpraFuelPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FuelRecord" (
    "id" TEXT NOT NULL,
    "fuelingDate" TEXT NOT NULL,
    "truckNumber" TEXT NOT NULL,
    "truckOwner" TEXT NOT NULL,
    "truckCompany" TEXT NOT NULL,
    "containerNumber" TEXT NOT NULL,
    "containerKey" TEXT NOT NULL,
    "blNumber" TEXT NOT NULL DEFAULT '',
    "consignee" TEXT NOT NULL DEFAULT '',
    "litres" DECIMAL(12,2) NOT NULL,
    "pricePerLitre" DECIMAL(12,2) NOT NULL,
    "totalCost" DECIMAL(14,2) NOT NULL,
    "givenBy" TEXT NOT NULL,
    "approvedBy" TEXT NOT NULL,
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedByName" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "FuelRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FuelCompany_name_key" ON "FuelCompany"("name");

-- CreateIndex
CREATE INDEX "EpraFuelPrice_cycleStart_idx" ON "EpraFuelPrice"("cycleStart");

-- CreateIndex
CREATE INDEX "FuelRecord_fuelingDate_idx" ON "FuelRecord"("fuelingDate");

-- CreateIndex
CREATE INDEX "FuelRecord_containerKey_idx" ON "FuelRecord"("containerKey");

-- CreateIndex
CREATE INDEX "FuelRecord_truckCompany_idx" ON "FuelRecord"("truckCompany");

-- CreateIndex
CREATE INDEX "FuelRecord_truckNumber_idx" ON "FuelRecord"("truckNumber");

INSERT INTO "FuelCompany" ("id", "name") VALUES
  ('fuel-company-cargoking', 'Cargoking Express Limited'),
  ('fuel-company-bsh', 'BSH Logistics');
