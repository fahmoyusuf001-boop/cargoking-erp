-- Delivery Order, empty returns and statement months. Safe on an existing database.
-- Does not create a schema and does not delete rows.

ALTER TABLE "User" ADD COLUMN "requestedRoleKey" TEXT;
ALTER TABLE "User" ADD COLUMN "requestedRoleOther" TEXT;

ALTER TABLE "BillOfLading" ADD COLUMN "officeClient" TEXT;
ALTER TABLE "BillOfLading" ADD COLUMN "officeClientOther" TEXT;

ALTER TABLE "AccountingSheet" ADD COLUMN "entryNumber" TEXT;

ALTER TABLE "AuditLog" ADD COLUMN "blId" TEXT;
CREATE INDEX "AuditLog_blId_idx" ON "AuditLog"("blId");

CREATE TABLE "PaymentRequest" (
    "id" TEXT NOT NULL,
    "blId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "chargeType" TEXT NOT NULL,
    "description" TEXT,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'KSH',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "rejectReason" TEXT,
    "submittedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PaymentRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DoRecord" (
    "id" TEXT NOT NULL,
    "blId" TEXT NOT NULL,
    "paid" BOOLEAN NOT NULL DEFAULT false,
    "lodged" BOOLEAN NOT NULL DEFAULT false,
    "telexConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "telexConfirmedBy" TEXT,
    "doExpiry" TIMESTAMP(3),
    "guaranteeExpiry" TIMESTAMP(3),
    CONSTRAINT "DoRecord_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ContainerReturn" (
    "id" TEXT NOT NULL,
    "containerId" TEXT NOT NULL,
    "dateReturned" TIMESTAMP(3),
    "confirmedBy" TEXT,
    "depot" TEXT,
    CONSTRAINT "ContainerReturn_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StatementMonth" (
    "id" TEXT NOT NULL,
    "monthKey" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    CONSTRAINT "StatementMonth_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DoRecord_blId_key" ON "DoRecord"("blId");
CREATE UNIQUE INDEX "ContainerReturn_containerId_key" ON "ContainerReturn"("containerId");
CREATE UNIQUE INDEX "StatementMonth_monthKey_key" ON "StatementMonth"("monthKey");
CREATE INDEX "PaymentRequest_blId_status_idx" ON "PaymentRequest"("blId", "status");

ALTER TABLE "PaymentRequest" ADD CONSTRAINT "PaymentRequest_blId_fkey" FOREIGN KEY ("blId") REFERENCES "BillOfLading"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DoRecord" ADD CONSTRAINT "DoRecord_blId_fkey" FOREIGN KEY ("blId") REFERENCES "BillOfLading"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContainerReturn" ADD CONSTRAINT "ContainerReturn_containerId_fkey" FOREIGN KEY ("containerId") REFERENCES "Container"("id") ON DELETE CASCADE ON UPDATE CASCADE;
