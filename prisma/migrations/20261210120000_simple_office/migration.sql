-- AlterTable
ALTER TABLE "BillOfLading" ADD COLUMN "dateReceived" TIMESTAMP(3),
ADD COLUMN "gateInDate" TIMESTAMP(3),
ADD COLUMN "looseWeightKg" DECIMAL(14,2),
ADD COLUMN "looseCbm" DECIMAL(14,3);

-- CreateTable
CREATE TABLE "AccountingSheet" (
    "id" TEXT NOT NULL,
    "blId" TEXT NOT NULL,
    "portCfs" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "shippingAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "shippingCurrency" TEXT NOT NULL DEFAULT 'KSH',
    "kraFacilitation" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "operations" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "transportation" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "destination" TEXT NOT NULL DEFAULT 'NAIROBI',
    "extraTransport" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "AccountingSheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingExtra" (
    "id" TEXT NOT NULL,
    "sheetId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AccountingExtra_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountingSheet_blId_key" ON "AccountingSheet"("blId");

-- AddForeignKey
ALTER TABLE "AccountingSheet" ADD CONSTRAINT "AccountingSheet_blId_fkey" FOREIGN KEY ("blId") REFERENCES "BillOfLading"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingExtra" ADD CONSTRAINT "AccountingExtra_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "AccountingSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
