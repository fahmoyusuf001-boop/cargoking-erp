-- Truck service history written from the job card service-due YES and NO paths.
CREATE TABLE "TruckServiceRecord" (
    "id" TEXT NOT NULL,
    "truckId" TEXT NOT NULL,
    "lastServiceDate" TIMESTAMP(3) NOT NULL,
    "lastServiceKm" INTEGER,
    "sourceJobCardId" TEXT,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TruckServiceRecord_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TruckServiceRecord_truckId_recordedAt_idx" ON "TruckServiceRecord"("truckId", "recordedAt");

ALTER TABLE "TruckServiceRecord" ADD CONSTRAINT "TruckServiceRecord_truckId_fkey" FOREIGN KEY ("truckId") REFERENCES "Truck"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
