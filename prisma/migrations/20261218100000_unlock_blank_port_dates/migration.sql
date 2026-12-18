-- A blank save must not stay locked. Real dates are left exactly as they are.
UPDATE "Container" SET "dischargeConfirmed" = false WHERE "dischargeConfirmed" = true AND "dischargeDate" IS NULL;
UPDATE "Container" SET "gateConfirmed" = false WHERE "gateConfirmed" = true AND "gatedInDate" IS NULL;
UPDATE "BillOfLading" SET "dischargeConfirmed" = false WHERE "dischargeConfirmed" = true AND "dischargeDate" IS NULL;
UPDATE "BillOfLading" SET "gateConfirmed" = false WHERE "gateConfirmed" = true AND "gateInDate" IS NULL;
