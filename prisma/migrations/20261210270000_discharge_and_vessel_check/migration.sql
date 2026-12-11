ALTER TABLE "BillOfLading" ADD COLUMN "dischargeDate" TIMESTAMP(3);

UPDATE "BillOfLading" SET "dischargeDate" = "gateInDate" WHERE "gateInDate" IS NOT NULL AND "dischargeDate" IS NULL;

UPDATE "Container" AS c
SET "gatedInDate" = bl."gateInDate"
FROM "BillOfLading" AS bl
WHERE c."blId" = bl.id AND c."gatedInDate" IS NULL AND bl."gateInDate" IS NOT NULL;

UPDATE "Container" AS c
SET "dischargeDate" = bl."dischargeDate"
FROM "BillOfLading" AS bl
WHERE c."blId" = bl.id AND c."dischargeDate" IS NULL AND bl."dischargeDate" IS NOT NULL AND c."containerType" = 'REEFER';

CREATE TABLE "VesselCheck" (
    "id" TEXT NOT NULL,
    "blId" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "berth" TEXT,
    "detail" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "VesselCheck_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "VesselCheck_blId_checkedAt_idx" ON "VesselCheck"("blId", "checkedAt");

ALTER TABLE "VesselCheck" ADD CONSTRAINT "VesselCheck_blId_fkey" FOREIGN KEY ("blId") REFERENCES "BillOfLading"("id") ON DELETE CASCADE ON UPDATE CASCADE;
