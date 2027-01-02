-- Additive. Existing gate passes and trucks stay as they are.
CREATE TABLE "FieldGateTruckChange" (
    "id" TEXT NOT NULL,
    "gatePassId" TEXT NOT NULL,
    "loadingId" TEXT NOT NULL,
    "lineId" TEXT,
    "currentPlate" TEXT NOT NULL DEFAULT '',
    "requestedPlate" TEXT NOT NULL,
    "requestedTruckId" TEXT,
    "requestedOwnerName" TEXT NOT NULL DEFAULT '',
    "requestedOwnerPhone" TEXT NOT NULL DEFAULT '',
    "requestedSource" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "FieldGateTruckChange_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FieldGateTruckChange_gatePassId_status_idx" ON "FieldGateTruckChange"("gatePassId", "status");
CREATE INDEX "FieldGateTruckChange_lineId_status_idx" ON "FieldGateTruckChange"("lineId", "status");
CREATE INDEX "FieldGateTruckChange_loadingId_status_idx" ON "FieldGateTruckChange"("loadingId", "status");

ALTER TABLE "FieldGateTruckChange" ADD CONSTRAINT "FieldGateTruckChange_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "FieldLoadingTruck"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FieldGateTruckChange" ADD CONSTRAINT "FieldGateTruckChange_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FieldGateTruckChange" ADD CONSTRAINT "FieldGateTruckChange_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
