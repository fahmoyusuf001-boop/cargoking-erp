-- Additive own-fleet allocator flag, reservations, and per-stage email dedupe.
-- Existing rows keep their current values. No table is dropped and no column is rewritten.

ALTER TABLE "User" ADD COLUMN "ownFleetAllocator" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "OwnFleetReservation" (
    "id" TEXT NOT NULL,
    "containerId" TEXT NOT NULL,
    "reservedById" TEXT NOT NULL,
    "reservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnFleetReservation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OwnFleetReservation_containerId_key" ON "OwnFleetReservation"("containerId");
CREATE INDEX "OwnFleetReservation_reservedById_idx" ON "OwnFleetReservation"("reservedById");

ALTER TABLE "OwnFleetReservation" ADD CONSTRAINT "OwnFleetReservation_containerId_fkey" FOREIGN KEY ("containerId") REFERENCES "Container"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OwnFleetReservation" ADD CONSTRAINT "OwnFleetReservation_reservedById_fkey" FOREIGN KEY ("reservedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "OwnFleetStageNotice" (
    "id" TEXT NOT NULL,
    "containerId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnFleetStageNotice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OwnFleetStageNotice_containerId_stage_key" ON "OwnFleetStageNotice"("containerId", "stage");
CREATE INDEX "OwnFleetStageNotice_stage_sentAt_idx" ON "OwnFleetStageNotice"("stage", "sentAt");

ALTER TABLE "OwnFleetStageNotice" ADD CONSTRAINT "OwnFleetStageNotice_containerId_fkey" FOREIGN KEY ("containerId") REFERENCES "Container"("id") ON DELETE CASCADE ON UPDATE CASCADE;
