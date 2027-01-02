-- Old checkbox true stays Yes. False was "not ticked", so those files are unanswered until the next save.
ALTER TABLE "DoRecord" ALTER COLUMN "telexConfirmed" DROP NOT NULL;
ALTER TABLE "DoRecord" ALTER COLUMN "telexConfirmed" DROP DEFAULT;
UPDATE "DoRecord" SET "telexConfirmed" = NULL WHERE "telexConfirmed" = false;

ALTER TABLE "DoRecord" ADD COLUMN "telexAskedWho" TEXT;
ALTER TABLE "DoRecord" ADD COLUMN "telexFollowUpId" TEXT;
ALTER TABLE "DoRecord" ADD COLUMN "telexNoAt" TIMESTAMP(3);

ALTER TABLE "DoRecord" ADD CONSTRAINT "DoRecord_telexFollowUpId_fkey" FOREIGN KEY ("telexFollowUpId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "OfficeAlert" ADD COLUMN "userId" TEXT;
ALTER TABLE "OfficeAlert" ADD CONSTRAINT "OfficeAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "OfficeAlert_userId_status_idx" ON "OfficeAlert"("userId", "status");
