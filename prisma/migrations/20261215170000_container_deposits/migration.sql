ALTER TABLE "DoRecord" ADD COLUMN IF NOT EXISTS "containerDepositNeeded" BOOLEAN;

CREATE TABLE IF NOT EXISTS "RoleGrant" (
  "id" TEXT NOT NULL,
  "roleId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  CONSTRAINT "RoleGrant_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "RoleGrant_roleId_key_key" ON "RoleGrant"("roleId", "key");
DO $$ BEGIN
  ALTER TABLE "RoleGrant" ADD CONSTRAINT "RoleGrant_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "ContainerDeposit" (
  "id" TEXT NOT NULL,
  "blId" TEXT NOT NULL,
  "shippingLine" TEXT NOT NULL,
  "amount" DECIMAL(18,2) NOT NULL,
  "currency" TEXT NOT NULL,
  "approvedBy" TEXT NOT NULL,
  "paidOn" TIMESTAMP(3) NOT NULL,
  "proofFileId" TEXT,
  "enteredById" TEXT NOT NULL,
  "enteredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "refunded" BOOLEAN NOT NULL DEFAULT false,
  "collectedBy" TEXT,
  "refundedOn" TIMESTAMP(3),
  "amountReceived" DECIMAL(18,2),
  "shortReason" TEXT,
  "overNote" TEXT,
  "refundProofId" TEXT,
  "refundedById" TEXT,
  "refundedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ContainerDeposit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ContainerDeposit_blId_key" ON "ContainerDeposit"("blId");
CREATE INDEX IF NOT EXISTS "ContainerDeposit_refunded_paidOn_idx" ON "ContainerDeposit"("refunded", "paidOn");
CREATE INDEX IF NOT EXISTS "ContainerDeposit_shippingLine_idx" ON "ContainerDeposit"("shippingLine");
DO $$ BEGIN
  ALTER TABLE "ContainerDeposit" ADD CONSTRAINT "ContainerDeposit_blId_fkey" FOREIGN KEY ("blId") REFERENCES "BillOfLading"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "ContainerDeposit" ADD CONSTRAINT "ContainerDeposit_proofFileId_fkey" FOREIGN KEY ("proofFileId") REFERENCES "StoredFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "ContainerDeposit" ADD CONSTRAINT "ContainerDeposit_enteredById_fkey" FOREIGN KEY ("enteredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "ContainerDeposit" ADD CONSTRAINT "ContainerDeposit_refundProofId_fkey" FOREIGN KEY ("refundProofId") REFERENCES "StoredFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "ContainerDeposit" ADD CONSTRAINT "ContainerDeposit_refundedById_fkey" FOREIGN KEY ("refundedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
