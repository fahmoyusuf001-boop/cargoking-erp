CREATE TABLE "CustomsCalculation" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "clientKey" TEXT NOT NULL,
    "consignee" TEXT NOT NULL DEFAULT '',
    "blNumber" TEXT NOT NULL DEFAULT '',
    "payload" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomsCalculation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CustomsCalculation_clientKey_updatedAt_idx" ON "CustomsCalculation"("clientKey", "updatedAt");
