ALTER TABLE "FieldLoading" ADD COLUMN IF NOT EXISTS "transportCompany" TEXT NOT NULL DEFAULT '';
ALTER TABLE "FieldLoading" DROP CONSTRAINT IF EXISTS "FieldLoading_blId_key";
DROP INDEX IF EXISTS "FieldLoading_blId_key";
CREATE INDEX IF NOT EXISTS "FieldLoading_blId_idx" ON "FieldLoading"("blId");

CREATE TABLE IF NOT EXISTS "FieldLoadingTruck" (
  "id" TEXT NOT NULL,
  "fieldLoadingId" TEXT NOT NULL,
  "containerNumber" TEXT NOT NULL DEFAULT '',
  "truckId" TEXT,
  "plate" TEXT NOT NULL DEFAULT '',
  "ownerName" TEXT NOT NULL DEFAULT '',
  "ownerPhone" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "FieldLoadingTruck_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "FieldLoadingTruck_fieldLoadingId_idx" ON "FieldLoadingTruck"("fieldLoadingId");

CREATE TABLE IF NOT EXISTS "FieldLoadCapture" (
  "id" TEXT NOT NULL,
  "fieldLoadingId" TEXT NOT NULL,
  "containerNumber" TEXT NOT NULL DEFAULT '',
  "recordedById" TEXT NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldLoadCapture_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldLoadCapture_fieldLoadingId_containerNumber_key" ON "FieldLoadCapture"("fieldLoadingId", "containerNumber");
CREATE INDEX IF NOT EXISTS "FieldLoadCapture_fieldLoadingId_idx" ON "FieldLoadCapture"("fieldLoadingId");

DO $$ BEGIN
  ALTER TABLE "FieldLoadingTruck" ADD CONSTRAINT "FieldLoadingTruck_fieldLoadingId_fkey" FOREIGN KEY ("fieldLoadingId") REFERENCES "FieldLoading"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "FieldLoadingTruck" ADD CONSTRAINT "FieldLoadingTruck_truckId_fkey" FOREIGN KEY ("truckId") REFERENCES "Truck"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "FieldLoadCapture" ADD CONSTRAINT "FieldLoadCapture_fieldLoadingId_fkey" FOREIGN KEY ("fieldLoadingId") REFERENCES "FieldLoading"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "FieldLoadCapture" ADD CONSTRAINT "FieldLoadCapture_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
