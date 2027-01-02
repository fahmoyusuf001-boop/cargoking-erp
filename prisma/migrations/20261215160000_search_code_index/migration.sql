CREATE INDEX IF NOT EXISTS "BillOfLading_bl_compact_idx" ON "BillOfLading" (replace(upper("blNumber"), ' ', ''));
CREATE INDEX IF NOT EXISTS "Container_number_compact_idx" ON "Container" (replace(upper("number"), ' ', ''));
