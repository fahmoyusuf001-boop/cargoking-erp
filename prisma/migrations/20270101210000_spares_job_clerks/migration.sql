-- Record who did each job-card step, and allow only one open card per truck.
CREATE TABLE "SpareJobStepEvent" (
    "id" TEXT NOT NULL,
    "jobCardId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SpareJobStepEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SpareJobStepEvent_jobCardId_createdAt_idx" ON "SpareJobStepEvent"("jobCardId", "createdAt");

ALTER TABLE "SpareJobStepEvent" ADD CONSTRAINT "SpareJobStepEvent_jobCardId_fkey" FOREIGN KEY ("jobCardId") REFERENCES "SpareJobCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "SpareJobCard_one_open_per_truck" ON "SpareJobCard" ("truckId") WHERE "status" = 'OPEN' AND "deletedAt" IS NULL;
