-- TAXQ60143400 already has a paid DO payment. Keep the stored 2 × 145,000 transport line
-- and add one +110,000 adjustment so the statement total moves from 1,113,226 to 1,223,226.
-- Idempotent: skips when the BL is absent or the adjustment is already on the sheet.

UPDATE "Container"
SET "transportType" = 'OPEN_TOP'
WHERE "blId" IN (SELECT "id" FROM "BillOfLading" WHERE "blNumber" = 'TAXQ60143400')
  AND "transportType" <> 'OPEN_TOP';

INSERT INTO "AccountingExtra" ("id", "sheetId", "description", "amount", "sort")
SELECT
  'taxq60143400_open_top_adj',
  sheet."id",
  'OPEN TOP TRANSPORT ADJUSTMENT (2 × KSH 55,000 — NAIROBI)',
  110000,
  COALESCE((SELECT MAX(extra."sort") FROM "AccountingExtra" extra WHERE extra."sheetId" = sheet."id"), -1) + 1
FROM "AccountingSheet" sheet
JOIN "BillOfLading" bl ON bl."id" = sheet."blId"
WHERE bl."blNumber" = 'TAXQ60143400'
  AND NOT EXISTS (
    SELECT 1 FROM "AccountingExtra" extra
    WHERE extra."sheetId" = sheet."id"
      AND extra."description" LIKE 'OPEN TOP TRANSPORT ADJUSTMENT%'
  );

INSERT INTO "AuditLog" ("id", "at", "userId", "action", "entity", "entityId", "module", "moneyRecord", "summary", "before", "after", "blId")
SELECT
  'taxq60143400_open_top_audit',
  CURRENT_TIMESTAMP,
  NULL,
  'UPDATE',
  'AccountingSheet',
  sheet."id",
  'ACCOUNTS',
  true,
  'TAXQ60143400: containers set to OPEN_TOP. DO payment already recorded, so transport stays 290,000 and an adjustment of +110,000 was added. Statement total 1,113,226 to 1,223,226.',
  '{"transportation":290000,"transportPerContainer":145000,"containerCount":2,"totalKsh":1113226}'::jsonb,
  '{"transportType":"OPEN_TOP","adjustmentKes":110000,"totalKsh":1223226,"transportationUnchanged":290000}'::jsonb,
  bl."id"
FROM "AccountingSheet" sheet
JOIN "BillOfLading" bl ON bl."id" = sheet."blId"
WHERE bl."blNumber" = 'TAXQ60143400'
  AND NOT EXISTS (SELECT 1 FROM "AuditLog" WHERE "id" = 'taxq60143400_open_top_audit');
