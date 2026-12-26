-- Existing confirmed loads stay delivered. New plans wait for Gate Out.
CREATE TABLE "FieldGatePass" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "locationKey" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "preparedById" TEXT NOT NULL,
    "preparedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FieldGatePass_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FieldGatePass_reference_key" ON "FieldGatePass"("reference");
CREATE INDEX "FieldGatePass_preparedAt_idx" ON "FieldGatePass"("preparedAt");

ALTER TABLE "FieldGatePass" ADD CONSTRAINT "FieldGatePass_preparedById_fkey" FOREIGN KEY ("preparedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FieldLoading" ADD COLUMN "gatePassId" TEXT;
ALTER TABLE "FieldLoading" ADD COLUMN "gateOutAt" TIMESTAMP(3);
ALTER TABLE "FieldLoading" ADD COLUMN "gateOutById" TEXT;
ALTER TABLE "FieldLoadingTruck" ADD COLUMN "gateOutAt" TIMESTAMP(3);
ALTER TABLE "FieldLoadingTruck" ADD COLUMN "gateOutById" TEXT;

ALTER TABLE "FieldLoading" ADD CONSTRAINT "FieldLoading_gatePassId_fkey" FOREIGN KEY ("gatePassId") REFERENCES "FieldGatePass"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FieldLoading" ADD CONSTRAINT "FieldLoading_gateOutById_fkey" FOREIGN KEY ("gateOutById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

UPDATE "FieldLoading" SET "gateOutAt" = "confirmedAt" WHERE "gateOutAt" IS NULL;
UPDATE "FieldLoadingTruck" AS line SET "gateOutAt" = loading."confirmedAt" FROM "FieldLoading" AS loading WHERE line."fieldLoadingId" = loading."id" AND line."gateOutAt" IS NULL;
