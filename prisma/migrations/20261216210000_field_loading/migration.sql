CREATE TABLE IF NOT EXISTS "FieldLoading" (
  "id" TEXT NOT NULL,
  "blId" TEXT NOT NULL,
  "loadedOn" TIMESTAMP(3) NOT NULL,
  "loadedByName" TEXT NOT NULL,
  "loadedById" TEXT,
  "trucks" TEXT NOT NULL DEFAULT '',
  "notes" TEXT NOT NULL DEFAULT '',
  "confirmedById" TEXT NOT NULL,
  "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldLoading_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldLoading_blId_key" ON "FieldLoading"("blId");
CREATE INDEX IF NOT EXISTS "FieldLoading_loadedOn_idx" ON "FieldLoading"("loadedOn");
CREATE INDEX IF NOT EXISTS "FieldLoading_confirmedAt_idx" ON "FieldLoading"("confirmedAt");

DO $$ BEGIN
  ALTER TABLE "FieldLoading" ADD CONSTRAINT "FieldLoading_blId_fkey" FOREIGN KEY ("blId") REFERENCES "BillOfLading"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "FieldLoading" ADD CONSTRAINT "FieldLoading_loadedById_fkey" FOREIGN KEY ("loadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "FieldLoading" ADD CONSTRAINT "FieldLoading_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
