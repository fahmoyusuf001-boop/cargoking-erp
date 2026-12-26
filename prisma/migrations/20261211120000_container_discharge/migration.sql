-- Keep the file-level discharge and gate-in columns. Copy each one onto
-- containers that do not already have that date, then record how many
-- containers are discharged. The old columns are left as they were.
ALTER TABLE "BillOfLading" ADD COLUMN "dischargeStatus" TEXT NOT NULL DEFAULT 'NONE_DISCHARGED';
ALTER TABLE "BillOfLading" ADD COLUMN "dischargedCount" INTEGER;

UPDATE "Container" AS c
SET "dischargeDate" = b."dischargeDate"
FROM "BillOfLading" AS b
WHERE c."blId" = b.id
  AND c."dischargeDate" IS NULL
  AND b."dischargeDate" IS NOT NULL;

UPDATE "Container" AS c
SET "gatedInDate" = b."gateInDate"
FROM "BillOfLading" AS b
WHERE c."blId" = b.id
  AND c."gatedInDate" IS NULL
  AND b."gateInDate" IS NOT NULL;

UPDATE "BillOfLading" AS b
SET "dischargeStatus" = 'DISCHARGED',
    "dischargedCount" = sub.n
FROM (
  SELECT "blId", COUNT(*)::int AS n
  FROM "Container"
  WHERE "dischargeDate" IS NOT NULL
  GROUP BY "blId"
) AS sub
WHERE b.id = sub."blId"
  AND sub.n > 0;
