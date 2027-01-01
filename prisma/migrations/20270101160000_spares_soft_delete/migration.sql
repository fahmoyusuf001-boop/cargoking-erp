-- Additive soft delete for AYG AUTO SPARES. Existing rows stay live.
ALTER TABLE "SparePart" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "SparePart" ADD COLUMN "deletedById" TEXT;
ALTER TABLE "SpareSupplier" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "SpareSupplier" ADD COLUMN "deletedById" TEXT;
ALTER TABLE "SpareCustomer" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "SpareCustomer" ADD COLUMN "deletedById" TEXT;
ALTER TABLE "SparePurchaseOrder" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "SparePurchaseOrder" ADD COLUMN "deletedById" TEXT;
ALTER TABLE "SpareReceipt" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "SpareReceipt" ADD COLUMN "deletedById" TEXT;
ALTER TABLE "SpareIssue" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "SpareIssue" ADD COLUMN "deletedById" TEXT;
ALTER TABLE "SparePayment" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "SparePayment" ADD COLUMN "deletedById" TEXT;
ALTER TABLE "SpareStockCount" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "SpareStockCount" ADD COLUMN "deletedById" TEXT;

CREATE TABLE "SpareDeleteRequest" (
    "id" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "SpareDeleteRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SpareDeleteRequest_status_requestedAt_idx" ON "SpareDeleteRequest"("status", "requestedAt");
CREATE INDEX "SpareDeleteRequest_entity_entityId_status_idx" ON "SpareDeleteRequest"("entity", "entityId", "status");
CREATE UNIQUE INDEX "SpareDeleteRequest_pending_key" ON "SpareDeleteRequest"("entity", "entityId") WHERE "status" = 'PENDING';
