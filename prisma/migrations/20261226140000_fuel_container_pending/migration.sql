-- Existing fuel records stay confirmed. Pending container fuel is opt-in.
ALTER TABLE "FuelRecord" ADD COLUMN "containerPending" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "FuelRecord_containerPending_idx" ON "FuelRecord"("containerPending");
