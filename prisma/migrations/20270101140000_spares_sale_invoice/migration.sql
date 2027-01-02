-- Sale invoices and credit terms. Additive columns only.
ALTER TABLE "SpareIssue" ADD COLUMN "invoiceStatus" TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE "SpareIssue" ADD COLUMN "invoiceNo" TEXT;
ALTER TABLE "SpareIssue" ADD COLUMN "mpesaCode" TEXT;
ALTER TABLE "SpareIssue" ADD COLUMN "creditTerm" TEXT;
ALTER TABLE "SpareIssue" ADD COLUMN "dueDate" TIMESTAMP(3);
ALTER TABLE "SpareIssue" ADD COLUMN "creditApprovedById" TEXT;
ALTER TABLE "SpareIssue" ADD COLUMN "creditApprovedAt" TIMESTAMP(3);
ALTER TABLE "SpareIssue" ADD COLUMN "creditRequestedById" TEXT;
ALTER TABLE "SpareIssue" ADD COLUMN "paidKes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SpareIssue" ADD COLUMN "invoicedAt" TIMESTAMP(3);
ALTER TABLE "SpareIssue" ADD COLUMN "invoicedById" TEXT;
