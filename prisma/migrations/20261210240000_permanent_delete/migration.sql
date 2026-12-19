CREATE TABLE "DeletedFileLog" (
    "id" TEXT NOT NULL,
    "blNumber" TEXT NOT NULL,
    "consignee" TEXT NOT NULL,
    "client" TEXT NOT NULL,
    "containerNumbers" TEXT NOT NULL,
    "deletedBy" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,
    "snapshot" JSONB,
    CONSTRAINT "DeletedFileLog_pkey" PRIMARY KEY ("id")
);

INSERT INTO "DeletedFileLog" ("id", "blNumber", "consignee", "client", "containerNumbers", "deletedBy", "deletedAt", "reason", "snapshot")
SELECT
    bl.id,
    bl."blNumber",
    COALESCE(c.name, '—'),
    COALESCE(NULLIF(bl."officeClient", ''), '—'),
    COALESCE((SELECT string_agg(ct.number, ', ' ORDER BY ct.number) FROM "Container" ct WHERE ct."blId" = bl.id), ''),
    COALESCE((
        SELECT u.name FROM "AuditLog" a
        LEFT JOIN "User" u ON u.id = a."userId"
        WHERE a."blId" = bl.id AND a.action = 'DELETE'
        ORDER BY a.at DESC LIMIT 1
    ), '—'),
    bl."deletedAt",
    COALESCE((
        SELECT substring(a.summary FROM 'Reason: (.*)$') FROM "AuditLog" a
        WHERE a."blId" = bl.id AND a.action = 'DELETE'
        ORDER BY a.at DESC LIMIT 1
    ), 'Migrated from an earlier soft delete'),
    jsonb_build_object(
        'blNumber', bl."blNumber",
        'consignee', c.name,
        'client', bl."officeClient",
        'migrated', true
    )
FROM "BillOfLading" bl
LEFT JOIN "Consignee" c ON c.id = bl."consigneeId"
WHERE bl."deletedAt" IS NOT NULL;

UPDATE "Deposit" SET "blId" = NULL WHERE "blId" IN (SELECT id FROM "BillOfLading" WHERE "deletedAt" IS NOT NULL);
UPDATE "SupplierBill" SET "blId" = NULL WHERE "blId" IN (SELECT id FROM "BillOfLading" WHERE "deletedAt" IS NOT NULL);
DELETE FROM "ReceiptAllocation" WHERE "invoiceId" IN (
    SELECT id FROM "Invoice" WHERE "blId" IN (SELECT id FROM "BillOfLading" WHERE "deletedAt" IS NOT NULL)
);
DELETE FROM "Invoice" WHERE "blId" IN (SELECT id FROM "BillOfLading" WHERE "deletedAt" IS NOT NULL);
DELETE FROM "BillOfLading" WHERE "deletedAt" IS NOT NULL;

ALTER TABLE "BillOfLading" DROP COLUMN "deletedAt";

CREATE TABLE "DeleteRequest" (
    "id" TEXT NOT NULL,
    "blId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "refuseReason" TEXT,
    CONSTRAINT "DeleteRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DeleteRequest_blId_status_idx" ON "DeleteRequest"("blId", "status");

ALTER TABLE "DeleteRequest" ADD CONSTRAINT "DeleteRequest_blId_fkey" FOREIGN KEY ("blId") REFERENCES "BillOfLading"("id") ON DELETE CASCADE ON UPDATE CASCADE;
