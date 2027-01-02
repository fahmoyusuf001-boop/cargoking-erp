-- Last service date, readings, calculated km and days, and the service note.
ALTER TABLE "SpareJobCard" ADD COLUMN "lastServiceDate" TIMESTAMP(3);
ALTER TABLE "SpareJobCard" ADD COLUMN "lastServiceOdometerKm" INTEGER;
ALTER TABLE "SpareJobCard" ADD COLUMN "serviceKmSince" INTEGER;
ALTER TABLE "SpareJobCard" ADD COLUMN "serviceDaysSince" INTEGER;
ALTER TABLE "SpareJobCard" ADD COLUMN "serviceNote" TEXT NOT NULL DEFAULT '';
