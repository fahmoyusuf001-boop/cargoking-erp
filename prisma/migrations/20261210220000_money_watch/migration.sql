ALTER TABLE "BillOfLading" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "signupRejectReason" TEXT;

ALTER TABLE "BillOfLading" ADD COLUMN "entryStatus" TEXT;
ALTER TABLE "BillOfLading" ADD COLUMN "officeEntryNumber" TEXT;
ALTER TABLE "BillOfLading" ADD COLUMN "entryStation" TEXT;

ALTER TABLE "Container" ADD COLUMN "gatedInDate" TIMESTAMP(3);

ALTER TABLE "DoRecord" ADD COLUMN "telexAt" TIMESTAMP(3);
ALTER TABLE "DoRecord" ADD COLUMN "issued" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "DoRecord" ADD COLUMN "issuedAt" TIMESTAMP(3);
ALTER TABLE "DoRecord" ADD COLUMN "issuedByName" TEXT;
ALTER TABLE "DoRecord" ADD COLUMN "paidAt" TIMESTAMP(3);
ALTER TABLE "DoRecord" ADD COLUMN "paidByName" TEXT;
ALTER TABLE "DoRecord" ADD COLUMN "lodgedAt" TIMESTAMP(3);
ALTER TABLE "DoRecord" ADD COLUMN "lodgedByName" TEXT;

ALTER TABLE "ContainerReturn" ADD COLUMN "dropConfirmed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ContainerReturn" ADD COLUMN "deadline" TIMESTAMP(3);

CREATE TABLE "ReminderSend" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "subjectKey" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReminderSend_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReminderSend_kind_subjectKey_dayKey_key" ON "ReminderSend"("kind", "subjectKey", "dayKey");

UPDATE "ContainerReturn" SET "dropConfirmed" = true WHERE "dateReturned" IS NOT NULL;
