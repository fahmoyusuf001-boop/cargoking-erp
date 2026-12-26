ALTER TABLE "Trip" ADD COLUMN IF NOT EXISTS "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Trip" ADD COLUMN IF NOT EXISTS "closedAt" TIMESTAMP(3);

UPDATE "Trip"
SET "recordedAt" = COALESCE("loadingDate", "recordedAt")
WHERE "loadingDate" IS NOT NULL;

UPDATE "Trip"
SET "closedAt" = COALESCE("loadingDate", "recordedAt")
WHERE "open" = false AND "closedAt" IS NULL;

CREATE TABLE IF NOT EXISTS "TruckDelay" (
  "id" TEXT NOT NULL,
  "truckId" TEXT NOT NULL,
  "tripId" TEXT,
  "kind" TEXT NOT NULL,
  "reasonType" TEXT NOT NULL,
  "mechanicalDuration" TEXT NOT NULL DEFAULT '',
  "clientCharged" BOOLEAN,
  "clientChargeAmount" DECIMAL(18,2),
  "notes" TEXT NOT NULL DEFAULT '',
  "daysElapsed" INTEGER NOT NULL,
  "recordedById" TEXT NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TruckDelay_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "TruckDelay_truckId_recordedAt_idx" ON "TruckDelay"("truckId", "recordedAt");

DO $$ BEGIN
  ALTER TABLE "TruckDelay" ADD CONSTRAINT "TruckDelay_truckId_fkey" FOREIGN KEY ("truckId") REFERENCES "Truck"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "TruckDelay" ADD CONSTRAINT "TruckDelay_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "TruckDelay" ADD CONSTRAINT "TruckDelay_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
