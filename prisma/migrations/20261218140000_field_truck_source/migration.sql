ALTER TABLE "FieldLoadingTruck" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT '';

UPDATE "FieldLoadingTruck"
SET "source" = 'OTHER'
WHERE "source" = '' AND "truckId" IS NULL AND COALESCE("ownerName", '') <> '';

UPDATE "FieldLoadingTruck"
SET "source" = 'REGISTERED'
WHERE "source" = '' AND "truckId" IS NOT NULL;
