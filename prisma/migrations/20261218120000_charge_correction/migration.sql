CREATE TABLE IF NOT EXISTS "ChargeCorrection" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "blId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "proposed" JSONB NOT NULL,
    "before" JSONB NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedByName" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decideNote" TEXT,

    CONSTRAINT "ChargeCorrection_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "ChargeCorrection" ADD CONSTRAINT "ChargeCorrection_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "PaymentRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ChargeCorrection" ADD CONSTRAINT "ChargeCorrection_blId_fkey" FOREIGN KEY ("blId") REFERENCES "BillOfLading"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "ChargeCorrection_status_requestedAt_idx" ON "ChargeCorrection"("status", "requestedAt");
CREATE INDEX IF NOT EXISTS "ChargeCorrection_paymentId_status_idx" ON "ChargeCorrection"("paymentId", "status");
CREATE INDEX IF NOT EXISTS "ChargeCorrection_blId_idx" ON "ChargeCorrection"("blId");
