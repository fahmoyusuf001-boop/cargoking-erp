-- AlterTable
ALTER TABLE "Container" ADD COLUMN "transportType" TEXT NOT NULL DEFAULT 'NORMAL';

UPDATE "Container"
SET "transportType" = CASE
  WHEN "dg" = true THEN 'DG'
  WHEN "containerType" = 'OPEN_TOP' THEN 'OPEN_TOP'
  WHEN "containerType" = 'FLAT_RACK' THEN 'FLAT_RACK'
  WHEN "containerType" = 'REEFER' THEN 'REEFER'
  ELSE 'NORMAL'
END;

-- CreateTable
CREATE TABLE "TransportRateCard" (
    "id" TEXT NOT NULL,
    "containerType" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "destinationKey" TEXT NOT NULL,
    "amountKes" DECIMAL(18,2) NOT NULL,
    "permitKes" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "TransportRateCard_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TransportRateCard_containerType_destinationKey_key" ON "TransportRateCard"("containerType", "destinationKey");
CREATE INDEX "TransportRateCard_destinationKey_idx" ON "TransportRateCard"("destinationKey");

INSERT INTO "TransportRateCard" ("id", "containerType", "destination", "destinationKey", "amountKes", "permitKes", "updatedAt")
SELECT 'trc_normal_' || "nameKey", 'NORMAL', "name", "nameKey", "amount", 0, CURRENT_TIMESTAMP
FROM "TripRate"
WHERE "active" = true AND "amount" IS NOT NULL
ON CONFLICT ("containerType", "destinationKey") DO NOTHING;

INSERT INTO "TransportRateCard" ("id", "containerType", "destination", "destinationKey", "amountKes", "permitKes", "updatedAt")
VALUES ('trc_open_top_nairobi', 'OPEN_TOP', 'NAIROBI', 'nairobi', 200000, 0, CURRENT_TIMESTAMP)
ON CONFLICT ("containerType", "destinationKey") DO NOTHING;

-- CreateTable
CREATE TABLE "TransportRateOverride" (
    "id" TEXT NOT NULL,
    "blId" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "enteredRate" DECIMAL(18,2) NOT NULL,
    "cardRate" DECIMAL(18,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TransportRateOverride_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TransportRateOverride_status_createdAt_idx" ON "TransportRateOverride"("status", "createdAt");
CREATE INDEX "TransportRateOverride_blId_status_idx" ON "TransportRateOverride"("blId", "status");

ALTER TABLE "TransportRateOverride" ADD CONSTRAINT "TransportRateOverride_blId_fkey" FOREIGN KEY ("blId") REFERENCES "BillOfLading"("id") ON DELETE CASCADE ON UPDATE CASCADE;
