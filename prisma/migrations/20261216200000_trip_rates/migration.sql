ALTER TABLE "Trip" ADD COLUMN IF NOT EXISTS "baseRateOverridden" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "TripRate" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "nameKey" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "amount" DECIMAL(18,2),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TripRate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TripRate_nameKey_key" ON "TripRate"("nameKey");
CREATE INDEX IF NOT EXISTS "TripRate_active_name_idx" ON "TripRate"("active", "name");

CREATE TABLE IF NOT EXISTS "TripRateChange" (
  "id" TEXT NOT NULL,
  "rateId" TEXT NOT NULL,
  "amount" DECIMAL(18,2),
  "active" BOOLEAN NOT NULL,
  "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "byId" TEXT,
  "note" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "TripRateChange_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "TripRateChange_rateId_effectiveFrom_idx" ON "TripRateChange"("rateId", "effectiveFrom");
DO $$ BEGIN
  ALTER TABLE "TripRateChange" ADD CONSTRAINT "TripRateChange_rateId_fkey" FOREIGN KEY ("rateId") REFERENCES "TripRate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "TripRateChange" ADD CONSTRAINT "TripRateChange_byId_fkey" FOREIGN KEY ("byId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

INSERT INTO "TripRate" ("id", "name", "nameKey", "active", "amount", "createdAt")
SELECT
  md5(picked.key),
  CASE picked.key WHEN 'nairobi' THEN 'Nairobi' WHEN 'eldoret' THEN 'Eldoret' ELSE picked.name END,
  picked.key,
  true,
  CASE picked.key WHEN 'nairobi' THEN 145000 WHEN 'eldoret' THEN 280000 ELSE NULL END,
  CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT ON (key) key, name
  FROM (
    SELECT
      btrim(regexp_replace("destinationName", '\s+', ' ', 'g')) AS name,
      lower(btrim(regexp_replace("destinationName", '\s+', ' ', 'g'))) AS key
    FROM "Trip"
    WHERE "destinationName" IS NOT NULL AND btrim("destinationName") <> ''
  ) cleaned
  WHERE key <> ''
  ORDER BY key, (name = upper(name)), char_length(name)
) picked
ON CONFLICT ("nameKey") DO NOTHING;

INSERT INTO "TripRate" ("id", "name", "nameKey", "active", "amount", "createdAt")
VALUES
  (md5('nairobi'), 'Nairobi', 'nairobi', true, 145000, CURRENT_TIMESTAMP),
  (md5('eldoret'), 'Eldoret', 'eldoret', true, 280000, CURRENT_TIMESTAMP)
ON CONFLICT ("nameKey") DO NOTHING;

UPDATE "TripRate" SET "amount" = 145000 WHERE "nameKey" = 'nairobi' AND ("amount" IS NULL OR "amount" = 0);
UPDATE "TripRate" SET "amount" = 280000 WHERE "nameKey" = 'eldoret' AND ("amount" IS NULL OR "amount" = 0);

INSERT INTO "TripRateChange" ("id", "rateId", "amount", "active", "effectiveFrom", "note")
SELECT md5(r."nameKey" || '-seed'), r.id, r.amount, r.active, r."createdAt", 'Seeded'
FROM "TripRate" r
WHERE NOT EXISTS (SELECT 1 FROM "TripRateChange" c WHERE c."rateId" = r.id);
