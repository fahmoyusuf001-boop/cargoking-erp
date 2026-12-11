ALTER TABLE "BillOfLading" ADD COLUMN "dangerousCargo" BOOLEAN;
ALTER TABLE "BillOfLading" ADD COLUMN "imdgClass" TEXT;
ALTER TABLE "BillOfLading" ADD COLUMN "unNumber" TEXT;
ALTER TABLE "BillOfLading" ADD COLUMN "dangerousConfirmedBy" TEXT;
ALTER TABLE "BillOfLading" ADD COLUMN "dangerousConfirmedAt" TIMESTAMP(3);
