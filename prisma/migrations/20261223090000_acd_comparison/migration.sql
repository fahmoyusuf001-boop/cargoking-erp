-- CreateTable
CREATE TABLE "AcdComparison" (
    "id" TEXT NOT NULL,
    "contentKey" TEXT NOT NULL,
    "recordDate" TIMESTAMP(3),
    "consignee" TEXT NOT NULL DEFAULT '',
    "clientGroup" TEXT NOT NULL DEFAULT '',
    "reference" TEXT NOT NULL DEFAULT '',
    "searchText" TEXT NOT NULL DEFAULT '',
    "originalFobUsd" DOUBLE PRECISION,
    "originalDutyKes" DOUBLE PRECISION,
    "acdFobUsd" DOUBLE PRECISION,
    "acdDutyKes" DOUBLE PRECISION,
    "fobCutUsd" DOUBLE PRECISION,
    "fobCutPct" DOUBLE PRECISION,
    "dutyDiffKes" DOUBLE PRECISION,
    "steep" BOOLEAN NOT NULL DEFAULT false,
    "flagReason" TEXT NOT NULL DEFAULT '',
    "sourceLabel" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "AcdComparison_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcdComparisonLine" (
    "id" TEXT NOT NULL,
    "comparisonId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "hsCode" TEXT NOT NULL DEFAULT '',
    "grossKg" DOUBLE PRECISION,
    "originalFobUsd" DOUBLE PRECISION,
    "originalFobPerKg" DOUBLE PRECISION,
    "originalDutyKes" DOUBLE PRECISION,
    "acdFobUsd" DOUBLE PRECISION,
    "acdFobPerKg" DOUBLE PRECISION,
    "acdDutyKes" DOUBLE PRECISION,
    "reductionPct" DOUBLE PRECISION,

    CONSTRAINT "AcdComparisonLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AcdComparison_contentKey_key" ON "AcdComparison"("contentKey");

-- CreateIndex
CREATE INDEX "AcdComparison_recordDate_idx" ON "AcdComparison"("recordDate");

-- CreateIndex
CREATE INDEX "AcdComparison_consignee_idx" ON "AcdComparison"("consignee");

-- CreateIndex
CREATE INDEX "AcdComparison_reference_idx" ON "AcdComparison"("reference");

-- CreateIndex
CREATE INDEX "AcdComparisonLine_comparisonId_idx" ON "AcdComparisonLine"("comparisonId");

-- AddForeignKey
ALTER TABLE "AcdComparisonLine" ADD CONSTRAINT "AcdComparisonLine_comparisonId_fkey" FOREIGN KEY ("comparisonId") REFERENCES "AcdComparison"("id") ON DELETE CASCADE ON UPDATE CASCADE;
