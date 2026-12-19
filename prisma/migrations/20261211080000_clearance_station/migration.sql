ALTER TABLE "BillOfLading" ADD COLUMN "clearanceStation" TEXT DEFAULT 'CNT/PORT CLEARANCE';
ALTER TABLE "BillOfLading" ADD COLUMN "clearanceStationOther" TEXT;
UPDATE "BillOfLading" SET "clearanceStation" = 'CNT/PORT CLEARANCE' WHERE "clearanceStation" IS NULL OR btrim("clearanceStation") = '';
