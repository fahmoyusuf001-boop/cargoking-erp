-- Finish-job service decision, readings, confirmer, and linked Oil Change card.
ALTER TABLE "SpareJobCard" ADD COLUMN "jobType" TEXT NOT NULL DEFAULT 'WORK';
ALTER TABLE "SpareJobCard" ADD COLUMN "serviceDue" BOOLEAN;
ALTER TABLE "SpareJobCard" ADD COLUMN "serviceOdometerKm" INTEGER;
ALTER TABLE "SpareJobCard" ADD COLUMN "serviceEngineHours" INTEGER;
ALTER TABLE "SpareJobCard" ADD COLUMN "engineHours" INTEGER;
ALTER TABLE "SpareJobCard" ADD COLUMN "serviceConfirmedBy" TEXT NOT NULL DEFAULT '';
ALTER TABLE "SpareJobCard" ADD COLUMN "serviceJobCardId" TEXT;
ALTER TABLE "SpareJobCard" ADD COLUMN "parentJobCardId" TEXT;

CREATE INDEX "SpareJobCard_truckId_jobType_status_idx" ON "SpareJobCard"("truckId", "jobType", "status");
CREATE INDEX "SpareJobCard_serviceJobCardId_idx" ON "SpareJobCard"("serviceJobCardId");
