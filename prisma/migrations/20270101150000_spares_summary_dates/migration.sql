-- Summary dashboard dates. Additive index and backfill only.
CREATE INDEX "SpareIssue_invoicedAt_idx" ON "SpareIssue"("invoicedAt");

UPDATE "SpareIssue"
SET "invoicedAt" = "decidedAt"
WHERE "kind" = 'ISSUE'
  AND "status" = 'APPROVED'
  AND "invoicedAt" IS NULL
  AND "decidedAt" IS NOT NULL;

UPDATE "SpareIssue"
SET "dueDate" = "decidedAt"
WHERE "payMode" = 'CREDIT'
  AND "status" = 'APPROVED'
  AND "dueDate" IS NULL
  AND "decidedAt" IS NOT NULL;
