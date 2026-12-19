CREATE TABLE IF NOT EXISTS "FieldDoFollowUp" (
  "id" TEXT NOT NULL,
  "blId" TEXT NOT NULL,
  "chasedAt" TIMESTAMP(3) NOT NULL,
  "chasedByName" TEXT NOT NULL,
  "chasedById" TEXT,
  "note" TEXT NOT NULL,
  "recordedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldDoFollowUp_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "FieldDoFollowUp_blId_chasedAt_idx" ON "FieldDoFollowUp"("blId", "chasedAt");

DO $$ BEGIN
  ALTER TABLE "FieldDoFollowUp" ADD CONSTRAINT "FieldDoFollowUp_blId_fkey" FOREIGN KEY ("blId") REFERENCES "BillOfLading"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "FieldDoFollowUp" ADD CONSTRAINT "FieldDoFollowUp_chasedById_fkey" FOREIGN KEY ("chasedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "FieldDoFollowUp" ADD CONSTRAINT "FieldDoFollowUp_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
