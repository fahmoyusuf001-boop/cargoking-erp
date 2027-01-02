-- Spare issue truck owner and outside-truck contact. Additive columns only.
ALTER TABLE "SpareIssue" ADD COLUMN "ownerName" TEXT;
ALTER TABLE "SpareIssue" ADD COLUMN "contactName" TEXT;
ALTER TABLE "SpareIssue" ADD COLUMN "contactPhone" TEXT;
ALTER TABLE "SpareIssue" ADD COLUMN "outsideTruck" BOOLEAN NOT NULL DEFAULT false;
