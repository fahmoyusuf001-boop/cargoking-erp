-- AlterTable
ALTER TABLE "BillOfLading" ADD COLUMN "finalDestinationTown" TEXT;

-- AlterTable
ALTER TABLE "AccountingSheet" ADD COLUMN "transportPerContainer" DECIMAL(18,2);
ALTER TABLE "AccountingSheet" ADD COLUMN "containerCount" INTEGER;
