-- Tyre serial tracking and inspection serial checks. Additive only.
ALTER TABLE "SpareIssue" ADD COLUMN "tyreSerialHold" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SpareIssue" ADD COLUMN "tyreSerialOk" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SpareIssue" ADD COLUMN "tyreSerialWarning" TEXT;

ALTER TABLE "SpareIssueLine" ADD COLUMN "oldTyreSerial" TEXT;

ALTER TABLE "TruckInspectionItem" ADD COLUMN "expectedSerial" TEXT NOT NULL DEFAULT '';
ALTER TABLE "TruckInspectionItem" ADD COLUMN "expectedCondition" TEXT NOT NULL DEFAULT '';
ALTER TABLE "TruckInspectionItem" ADD COLUMN "serialSeen" TEXT NOT NULL DEFAULT '';
ALTER TABLE "TruckInspectionItem" ADD COLUMN "conditionSeen" TEXT NOT NULL DEFAULT '';
ALTER TABLE "TruckInspectionItem" ADD COLUMN "serialMatches" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "SpareIssueLineTyre" (
    "id" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "serial" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "condition" TEXT NOT NULL,
    CONSTRAINT "SpareIssueLineTyre_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TyreFitment" (
    "id" TEXT NOT NULL,
    "truckId" TEXT,
    "plate" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "serial" TEXT NOT NULL,
    "condition" TEXT NOT NULL,
    "fittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "odometerKm" INTEGER,
    "issueId" TEXT,
    "issueLineId" TEXT,
    "jobCardId" TEXT,
    "fittedById" TEXT NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedReason" TEXT,
    "removedById" TEXT,
    CONSTRAINT "TyreFitment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SpareIssueLineTyre_serial_idx" ON "SpareIssueLineTyre"("serial");
CREATE INDEX "SpareIssueLineTyre_lineId_idx" ON "SpareIssueLineTyre"("lineId");
CREATE INDEX "TyreFitment_serial_idx" ON "TyreFitment"("serial");
CREATE INDEX "TyreFitment_truckId_removedAt_idx" ON "TyreFitment"("truckId", "removedAt");
CREATE INDEX "TyreFitment_plate_removedAt_idx" ON "TyreFitment"("plate", "removedAt");

ALTER TABLE "SpareIssueLineTyre" ADD CONSTRAINT "SpareIssueLineTyre_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "SpareIssueLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TyreFitment" ADD CONSTRAINT "TyreFitment_truckId_fkey" FOREIGN KEY ("truckId") REFERENCES "Truck"("id") ON DELETE SET NULL ON UPDATE CASCADE;
