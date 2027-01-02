-- Earlier Transport registrations stored one owner name. Use that same name for Truck Owner and Truck Company when either is blank.
UPDATE "Truck"
SET "ownerName" = COALESCE(NULLIF(BTRIM("ownerName"), ''), NULLIF(BTRIM("transporterName"), ''), NULLIF(BTRIM("ownerOther"), ''))
WHERE COALESCE(BTRIM("ownerName"), '') = '';

UPDATE "Truck"
SET "truckCompany" = BTRIM("ownerName")
WHERE COALESCE(BTRIM("truckCompany"), '') = ''
  AND COALESCE(BTRIM("ownerName"), '') <> '';

UPDATE "Truck"
SET "ownerName" = BTRIM("truckCompany")
WHERE COALESCE(BTRIM("ownerName"), '') = ''
  AND COALESCE(BTRIM("truckCompany"), '') <> '';

INSERT INTO "FuelCompany" ("id", "name")
SELECT 'fuel-owner-' || md5(name), name
FROM (
  SELECT DISTINCT BTRIM("ownerName") AS name FROM "Truck" WHERE COALESCE(BTRIM("ownerName"), '') <> ''
  UNION
  SELECT DISTINCT BTRIM("truckCompany") AS name FROM "Truck" WHERE COALESCE(BTRIM("truckCompany"), '') <> ''
) names
ON CONFLICT ("name") DO NOTHING;
