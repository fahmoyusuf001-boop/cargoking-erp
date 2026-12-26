ALTER TABLE "DoRecord" ADD COLUMN IF NOT EXISTS "telexFollowUpName" TEXT;

UPDATE "DoRecord" AS record
SET "telexFollowUpName" = person."name"
FROM "User" AS person
WHERE record."telexFollowUpId" = person."id"
  AND (record."telexFollowUpName" IS NULL OR record."telexFollowUpName" = '');
