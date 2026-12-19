CREATE TABLE "ProfitCharge" (
    "id" TEXT NOT NULL,
    "blId" TEXT NOT NULL,
    "amountKsh" DECIMAL(18,2) NOT NULL,
    "invoiceRef" TEXT,
    "storedFileId" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProfitCharge_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProfitCharge_blId_key" ON "ProfitCharge"("blId");

ALTER TABLE "ProfitCharge" ADD CONSTRAINT "ProfitCharge_blId_fkey" FOREIGN KEY ("blId") REFERENCES "BillOfLading"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProfitCharge" ADD CONSTRAINT "ProfitCharge_storedFileId_fkey" FOREIGN KEY ("storedFileId") REFERENCES "StoredFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
