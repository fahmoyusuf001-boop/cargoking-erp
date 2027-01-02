-- Paid at was typed in Nairobi and saved with new Date(value) on a UTC server,
-- so the wall-clock digits were stored as UTC and displayed three hours late.
-- The "DO Paid by" audit is the true instant. These two rows match that audit
-- to the minute. Rows already stored with clockTime are left unchanged.

UPDATE "DoRecord"
SET "paidAt" = "paidAt" - INTERVAL '3 hours'
WHERE "blId" = 'cmxitvvr00009p14t0tf7tace'
  AND "paidAt" = TIMESTAMP '2026-12-11 20:25:00';

UPDATE "PaymentRequest"
SET "paidAt" = "paidAt" - INTERVAL '3 hours'
WHERE id = 'cmxj8hklr0016sd4t1mm8bh7r'
  AND "paidAt" = TIMESTAMP '2026-12-11 20:25:00';

UPDATE "DoRecord"
SET "paidAt" = "paidAt" - INTERVAL '3 hours'
WHERE "blId" = 'cmxiyipfd002clv4ud2vvu4rp'
  AND "paidAt" = TIMESTAMP '2026-12-11 20:17:00';

UPDATE "PaymentRequest"
SET "paidAt" = "paidAt" - INTERVAL '3 hours'
WHERE id = 'cmxj57voc002vpn4s68eflixl'
  AND "paidAt" = TIMESTAMP '2026-12-11 20:17:00';

INSERT INTO "AuditLog" (id, action, entity, "entityId", module, "moneyRecord", summary, "blId")
SELECT
  'paid-at-nairobi-142604414717',
  'UPDATE',
  'DoRecord',
  'cmxj9cam1000xp7470ic4umrz',
  'DELIVERY',
  true,
  'Corrected DO Paid at for 142604414717 from 2026-12-11 20:25 stored as UTC to 17:25 UTC. The DO Paid audit is 20:26 Nairobi, so the typed time was Nairobi, not UTC. It now shows 20:25 Nairobi.',
  'cmxitvvr00009p14t0tf7tace'
WHERE EXISTS (SELECT 1 FROM "BillOfLading" WHERE id = 'cmxitvvr00009p14t0tf7tace')
  AND NOT EXISTS (SELECT 1 FROM "AuditLog" WHERE id = 'paid-at-nairobi-142604414717');

INSERT INTO "AuditLog" (id, action, entity, "entityId", module, "moneyRecord", summary, "blId")
SELECT
  'paid-at-nairobi-280249111',
  'UPDATE',
  'DoRecord',
  'cmxj90n0b000ap747v03hsoa7',
  'DELIVERY',
  true,
  'Corrected DO Paid at for 280249111 from 2026-12-11 20:17 stored as UTC to 17:17 UTC. The DO Paid audit is 20:17 Nairobi, so the typed time was Nairobi, not UTC. It now shows 20:17 Nairobi.',
  'cmxiyipfd002clv4ud2vvu4rp'
WHERE EXISTS (SELECT 1 FROM "BillOfLading" WHERE id = 'cmxiyipfd002clv4ud2vvu4rp')
  AND NOT EXISTS (SELECT 1 FROM "AuditLog" WHERE id = 'paid-at-nairobi-280249111');
