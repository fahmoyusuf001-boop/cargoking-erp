-- Additive. Existing trips, fuel records, payments and truck-change requests stay as they are.
ALTER TABLE "Trip" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "Trip" ADD COLUMN "deletedById" TEXT;
ALTER TABLE "Trip" ADD COLUMN "deleteReason" TEXT NOT NULL DEFAULT '';

CREATE INDEX "Trip_deletedAt_idx" ON "Trip"("deletedAt");
CREATE INDEX "Trip_containerId_idx" ON "Trip"("containerId");

-- One active trip per container. Soft-deleted trips are ignored so the same container can be recorded again.
CREATE UNIQUE INDEX "Trip_containerId_active_key" ON "Trip"("containerId") WHERE "deletedAt" IS NULL AND "containerId" IS NOT NULL;

ALTER TABLE "Trip" ADD CONSTRAINT "Trip_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "TripDeleteRequest" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "container" TEXT NOT NULL DEFAULT '',
    "blNumber" TEXT NOT NULL DEFAULT '',
    "truckPlate" TEXT NOT NULL DEFAULT '',
    "truckOwner" TEXT NOT NULL DEFAULT '',
    "loadedOn" TEXT NOT NULL DEFAULT '',
    "baseRate" DECIMAL(18,2),
    "fuelTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "fuelLinked" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "TripDeleteRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TripDeleteRequest_status_requestedAt_idx" ON "TripDeleteRequest"("status", "requestedAt");
CREATE INDEX "TripDeleteRequest_tripId_status_idx" ON "TripDeleteRequest"("tripId", "status");
CREATE UNIQUE INDEX "TripDeleteRequest_tripId_pending_key" ON "TripDeleteRequest"("tripId") WHERE "status" = 'PENDING';

ALTER TABLE "TripDeleteRequest" ADD CONSTRAINT "TripDeleteRequest_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TripDeleteRequest" ADD CONSTRAINT "TripDeleteRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TripDeleteRequest" ADD CONSTRAINT "TripDeleteRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
