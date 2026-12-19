CREATE TABLE IF NOT EXISTS "TripPaymentBatch" (
  "id" TEXT NOT NULL,
  "paidOn" TIMESTAMP(3) NOT NULL,
  "mode" TEXT NOT NULL,
  "chequeNumber" TEXT NOT NULL DEFAULT '',
  "reference" TEXT NOT NULL DEFAULT '',
  "total" DECIMAL(18,2) NOT NULL,
  "proofFileId" TEXT,
  "paidById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TripPaymentBatch_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "TripPayment" ADD COLUMN IF NOT EXISTS "batchId" TEXT;
CREATE INDEX IF NOT EXISTS "TripPayment_batchId_idx" ON "TripPayment"("batchId");
DO $$ BEGIN
  ALTER TABLE "TripPaymentBatch" ADD CONSTRAINT "TripPaymentBatch_proofFileId_fkey" FOREIGN KEY ("proofFileId") REFERENCES "StoredFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "TripPaymentBatch" ADD CONSTRAINT "TripPaymentBatch_paidById_fkey" FOREIGN KEY ("paidById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "TripPayment" ADD CONSTRAINT "TripPayment_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "TripPaymentBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
