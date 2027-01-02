-- Arrival confirmation and estimated discharge / gate-in flags.
-- Existing dates are left exactly as stored and marked confirmed so a later check cannot overwrite them.

ALTER TABLE "BillOfLading" ADD COLUMN IF NOT EXISTS "dischargeEstimated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BillOfLading" ADD COLUMN IF NOT EXISTS "dischargeConfirmed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BillOfLading" ADD COLUMN IF NOT EXISTS "gateEstimated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BillOfLading" ADD COLUMN IF NOT EXISTS "gateConfirmed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BillOfLading" ADD COLUMN IF NOT EXISTS "vesselArrivedAt" TIMESTAMP(3);
ALTER TABLE "BillOfLading" ADD COLUMN IF NOT EXISTS "vesselArrivalSource" TEXT;
ALTER TABLE "BillOfLading" ADD COLUMN IF NOT EXISTS "vesselArrivedById" TEXT;
ALTER TABLE "BillOfLading" ADD COLUMN IF NOT EXISTS "vesselArrivalHold" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Container" ADD COLUMN IF NOT EXISTS "dischargeEstimated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Container" ADD COLUMN IF NOT EXISTS "dischargeConfirmed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Container" ADD COLUMN IF NOT EXISTS "gateEstimated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Container" ADD COLUMN IF NOT EXISTS "gateConfirmed" BOOLEAN NOT NULL DEFAULT false;

UPDATE "BillOfLading" SET "dischargeConfirmed" = true WHERE "dischargeDate" IS NOT NULL AND "dischargeConfirmed" = false;
UPDATE "BillOfLading" SET "gateConfirmed" = true WHERE "gateInDate" IS NOT NULL AND "gateConfirmed" = false;
UPDATE "Container" SET "dischargeConfirmed" = true WHERE "dischargeDate" IS NOT NULL AND "dischargeConfirmed" = false;
UPDATE "Container" SET "gateConfirmed" = true WHERE "gatedInDate" IS NOT NULL AND "gateConfirmed" = false;

DO $$ BEGIN
  ALTER TABLE "BillOfLading" ADD CONSTRAINT "BillOfLading_vesselArrivedById_fkey" FOREIGN KEY ("vesselArrivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
