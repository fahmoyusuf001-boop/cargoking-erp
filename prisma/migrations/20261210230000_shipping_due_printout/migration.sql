CREATE TABLE "ShippingDuePrintout" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "printedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "printedById" TEXT,
    "fxRate" DECIMAL(12,4) NOT NULL,
    "fxRateOn" TEXT NOT NULL,
    "totalUsd" DECIMAL(18,2) NOT NULL,
    "totalKsh" DECIMAL(18,2) NOT NULL,
    "itemIds" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL,
    CONSTRAINT "ShippingDuePrintout_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ShippingDuePrintout_number_key" ON "ShippingDuePrintout"("number");
