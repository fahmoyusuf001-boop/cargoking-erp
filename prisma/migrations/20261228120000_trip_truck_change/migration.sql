-- Additive. Existing trips, trucks, fuel records and payments stay as they are.
CREATE TABLE "TripTruckChange" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "currentTruckId" TEXT,
    "currentPlate" TEXT NOT NULL DEFAULT '',
    "currentOwner" TEXT NOT NULL DEFAULT '',
    "currentDriverId" TEXT,
    "currentDriverName" TEXT NOT NULL DEFAULT '',
    "proposedTruckId" TEXT,
    "proposedPlate" TEXT NOT NULL,
    "proposedOwner" TEXT NOT NULL DEFAULT '',
    "proposedCompany" TEXT NOT NULL DEFAULT '',
    "proposedPhone" TEXT NOT NULL DEFAULT '',
    "proposedDriverId" TEXT,
    "registerNew" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL,
    "updateFuel" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "TripTruckChange_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TripTruckChange_status_requestedAt_idx" ON "TripTruckChange"("status", "requestedAt");
CREATE INDEX "TripTruckChange_tripId_status_idx" ON "TripTruckChange"("tripId", "status");
CREATE UNIQUE INDEX "TripTruckChange_tripId_pending_key" ON "TripTruckChange"("tripId") WHERE "status" = 'PENDING';

ALTER TABLE "TripTruckChange" ADD CONSTRAINT "TripTruckChange_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TripTruckChange" ADD CONSTRAINT "TripTruckChange_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TripTruckChange" ADD CONSTRAINT "TripTruckChange_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
