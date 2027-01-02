ALTER TABLE "PaymentRequest" ADD COLUMN "approvedAmount" DECIMAL(18,2);
ALTER TABLE "PaymentRequest" ADD COLUMN "paidAmount" DECIMAL(18,2);
ALTER TABLE "PaymentRequest" ADD COLUMN "additional" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PaymentRequest" ADD COLUMN "paidAt" TIMESTAMP(3);
ALTER TABLE "PaymentRequest" ADD COLUMN "paidByName" TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN "duplicateOverrideReason" TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN "duplicateOverrideById" TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN "duplicateOverrideAt" TIMESTAMP(3);

UPDATE "PaymentRequest" SET "additional" = true WHERE "kind" = 'EXTRA';
UPDATE "PaymentRequest" SET "approvedAmount" = "amount" WHERE "status" = 'APPROVED';
UPDATE "PaymentRequest" AS p
SET "paidAmount" = p."amount",
    "paidAt" = d."paidAt",
    "paidByName" = d."paidByName"
FROM "DoRecord" AS d
WHERE p."blId" = d."blId" AND p."kind" = 'DO' AND d."paid" = true;

CREATE TABLE "PaymentEvent" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PaymentEvent_paymentId_at_idx" ON "PaymentEvent"("paymentId", "at");
ALTER TABLE "PaymentEvent" ADD CONSTRAINT "PaymentEvent_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "PaymentRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
