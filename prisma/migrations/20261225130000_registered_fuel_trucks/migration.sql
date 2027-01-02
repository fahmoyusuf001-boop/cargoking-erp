-- CreateTable
CREATE TABLE "RegisteredTruck" (
    "id" TEXT NOT NULL,
    "truckNumber" TEXT NOT NULL,
    "truckOwner" TEXT NOT NULL,
    "truckCompany" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegisteredTruck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RegisteredTruck_truckNumber_key" ON "RegisteredTruck"("truckNumber");

-- CreateIndex
CREATE INDEX "RegisteredTruck_truckCompany_idx" ON "RegisteredTruck"("truckCompany");

-- AlterTable
ALTER TABLE "FuelRecord" ADD COLUMN "registeredTruckId" TEXT;

-- CreateIndex
CREATE INDEX "FuelRecord_registeredTruckId_idx" ON "FuelRecord"("registeredTruckId");

-- AddForeignKey
ALTER TABLE "FuelRecord" ADD CONSTRAINT "FuelRecord_registeredTruckId_fkey" FOREIGN KEY ("registeredTruckId") REFERENCES "RegisteredTruck"("id") ON DELETE SET NULL ON UPDATE CASCADE;
