-- Truck inspections and the compulsory job-card close report. Additive only.
ALTER TABLE "SpareJobCard" ADD COLUMN "inspectionReport" TEXT NOT NULL DEFAULT '';

CREATE TABLE "TruckInspection" (
    "id" TEXT NOT NULL,
    "truckId" TEXT NOT NULL,
    "plate" TEXT NOT NULL,
    "driverName" TEXT NOT NULL,
    "driverPhone" TEXT NOT NULL DEFAULT '',
    "odometerKm" INTEGER NOT NULL,
    "odometerWarn" BOOLEAN NOT NULL DEFAULT false,
    "inspectedById" TEXT NOT NULL,
    "inspectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hasDamage" BOOLEAN NOT NULL DEFAULT false,
    "signatureMime" TEXT,
    "signatureBytes" BYTEA,
    "deletedAt" TIMESTAMP(3),
    "deletedById" TEXT,
    CONSTRAINT "TruckInspection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TruckInspectionItem" (
    "id" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "photoMime" TEXT,
    "photoBytes" BYTEA,
    CONSTRAINT "TruckInspectionItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TruckInspectionAlert" (
    "id" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "actionNote" TEXT NOT NULL DEFAULT '',
    "actionById" TEXT,
    "actionAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TruckInspectionAlert_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TruckInspectionChangeRequest" (
    "id" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    CONSTRAINT "TruckInspectionChangeRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TruckInspection_truckId_inspectedAt_idx" ON "TruckInspection"("truckId", "inspectedAt");
CREATE INDEX "TruckInspection_inspectedAt_idx" ON "TruckInspection"("inspectedAt");
CREATE INDEX "TruckInspection_hasDamage_inspectedAt_idx" ON "TruckInspection"("hasDamage", "inspectedAt");
CREATE UNIQUE INDEX "TruckInspectionItem_inspectionId_itemKey_key" ON "TruckInspectionItem"("inspectionId", "itemKey");
CREATE INDEX "TruckInspectionAlert_status_createdAt_idx" ON "TruckInspectionAlert"("status", "createdAt");
CREATE INDEX "TruckInspectionChangeRequest_status_requestedAt_idx" ON "TruckInspectionChangeRequest"("status", "requestedAt");

ALTER TABLE "TruckInspection" ADD CONSTRAINT "TruckInspection_truckId_fkey" FOREIGN KEY ("truckId") REFERENCES "Truck"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TruckInspectionItem" ADD CONSTRAINT "TruckInspectionItem_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "TruckInspection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TruckInspectionAlert" ADD CONSTRAINT "TruckInspectionAlert_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "TruckInspection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TruckInspectionChangeRequest" ADD CONSTRAINT "TruckInspectionChangeRequest_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "TruckInspection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
