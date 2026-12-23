-- AlterTable
ALTER TABLE "AcdComparison" ADD COLUMN "missingDocsReason" TEXT NOT NULL DEFAULT '';
ALTER TABLE "AcdComparison" ADD COLUMN "missingDocsBy" TEXT NOT NULL DEFAULT '';
ALTER TABLE "AcdComparison" ADD COLUMN "scannerRisk" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AcdComparison" ADD COLUMN "scannerRiskNote" TEXT NOT NULL DEFAULT '';
