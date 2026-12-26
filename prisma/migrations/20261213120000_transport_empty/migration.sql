-- Transport trucks, trip money fields, and the existing Empty Return record.
-- TODO: import of existing DO/Excel history is not in this change.

ALTER TABLE "Truck" ADD COLUMN "trailerPlate" TEXT;
ALTER TABLE "Truck" ADD COLUMN "makeModel" TEXT;
ALTER TABLE "Truck" ADD COLUMN "year" INTEGER;
ALTER TABLE "Truck" ADD COLUMN "chassisNumber" TEXT;
ALTER TABLE "Truck" ADD COLUMN "ownerCompany" TEXT;
ALTER TABLE "Truck" ADD COLUMN "ownerOther" TEXT;
ALTER TABLE "Truck" ADD COLUMN "ownerName" TEXT;
ALTER TABLE "Truck" ADD COLUMN "ownerIdNo" TEXT;
ALTER TABLE "Truck" ADD COLUMN "kraPin" TEXT;
ALTER TABLE "Truck" ADD COLUMN "ownerPhone" TEXT;
ALTER TABLE "Truck" ADD COLUMN "driverId" TEXT;

ALTER TABLE "Driver" ADD COLUMN "idNumber" TEXT;
ALTER TABLE "Driver" ADD COLUMN "licenceNo" TEXT;

ALTER TABLE "Trip" ADD COLUMN "baseRate" DECIMAL(18,2);
ALTER TABLE "Trip" ADD COLUMN "extraTransport" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "Trip" ADD COLUMN "transporterExtra" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "Trip" ADD COLUMN "fuelPaid" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Trip" ADD COLUMN "fuelLitres" DECIMAL(18,3);
ALTER TABLE "Trip" ADD COLUMN "fuelPrice" DECIMAL(18,2);
ALTER TABLE "Trip" ADD COLUMN "fuelReceipt" TEXT;
ALTER TABLE "Trip" ADD COLUMN "fuelTotal" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "Trip" ADD COLUMN "fuelPending" JSONB;
ALTER TABLE "Trip" ADD COLUMN "paymentDue" TIMESTAMP(3);
ALTER TABLE "Trip" ADD COLUMN "extraConfirmed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Trip" ADD COLUMN "netOwed" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "Trip" ADD COLUMN "open" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "DoRecord" ADD COLUMN "guaranteeNumber" TEXT;
ALTER TABLE "DoRecord" ADD COLUMN "guaranteeDepot" TEXT;
ALTER TABLE "DoRecord" ADD COLUMN "guaranteeReleased" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "DoRecord" ADD COLUMN "guaranteeReleasedAt" TIMESTAMP(3);

ALTER TABLE "ContainerReturn" ADD COLUMN "offloadedDate" TIMESTAMP(3);
ALTER TABLE "ContainerReturn" ADD COLUMN "eirNumber" TEXT;

ALTER TABLE "Truck" ADD CONSTRAINT "Truck_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "Depot" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "Depot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Depot_name_key" ON "Depot"("name");

CREATE TABLE "OfficeAlert" (
    "id" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "blId" TEXT,
    "containerId" TEXT,
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    CONSTRAINT "OfficeAlert_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OfficeAlert_module_status_idx" ON "OfficeAlert"("module", "status");
CREATE INDEX "OfficeAlert_blId_idx" ON "OfficeAlert"("blId");
ALTER TABLE "OfficeAlert" ADD CONSTRAINT "OfficeAlert_blId_fkey" FOREIGN KEY ("blId") REFERENCES "BillOfLading"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "GuaranteeDownload" (
    "id" TEXT NOT NULL,
    "blId" TEXT NOT NULL,
    "userId" TEXT,
    "userName" TEXT NOT NULL,
    "truckPlate" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GuaranteeDownload_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GuaranteeDownload_blId_at_idx" ON "GuaranteeDownload"("blId", "at");
ALTER TABLE "GuaranteeDownload" ADD CONSTRAINT "GuaranteeDownload_blId_fkey" FOREIGN KEY ("blId") REFERENCES "BillOfLading"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SmsRecipient" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "SmsRecipient_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SmsRecipient_phone_key" ON "SmsRecipient"("phone");

CREATE TABLE "SmsOutbox" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "subjectKey" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SmsOutbox_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SmsOutbox_subjectKey_createdAt_idx" ON "SmsOutbox"("subjectKey", "createdAt");

INSERT INTO "Depot" ("id", "name", "active")
SELECT 'depot_' || substr(md5(name), 1, 20), name, true
FROM (
  SELECT DISTINCT btrim("depot") AS name FROM "ContainerReturn" WHERE "depot" IS NOT NULL AND btrim("depot") <> ''
  UNION
  SELECT DISTINCT btrim("depot") FROM "Guarantee" WHERE "depot" IS NOT NULL AND btrim("depot") <> ''
) names
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "SmsRecipient" ("id", "name", "phone", "active") VALUES
('sms_anzal', 'Anzal', '+254796235838', true),
('sms_yusuf', 'Yusuf', '+254723529885', true),
('sms_maryam', 'Maryam', '+254708370558', true),
('sms_sule', 'Sule', '+254713063809', true),
('sms_zayyana', 'Zayyana', '+254714327665', true),
('sms_farhan', 'Farhan', '+254716017355', true)
ON CONFLICT ("phone") DO NOTHING;
