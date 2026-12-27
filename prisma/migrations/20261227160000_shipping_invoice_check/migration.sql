-- Additive shipping-invoice comparison fields on payment requests.
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceCheckStatus" TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceTotal" DECIMAL(18,2);
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceDeposit" DECIMAL(18,2);
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceDepositStatus" TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceExpected" DECIMAL(18,2);
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceCurrency" TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceTypedAmount" DECIMAL(18,2);
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceTypedCurrency" TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceDifference" DECIMAL(18,2);
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceCheckNote" TEXT NOT NULL DEFAULT '';
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceCheckedFileId" TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceFxRate" DECIMAL(18,6);
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceConversionNote" TEXT NOT NULL DEFAULT '';
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceProceedAnyway" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceProceedById" TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceProceedAt" TIMESTAMP(3);
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceAckById" TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "invoiceAckAt" TIMESTAMP(3);
