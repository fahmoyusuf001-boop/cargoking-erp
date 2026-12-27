-- Additive log so a monthly report email is sent once, and a failed send can be retried.
CREATE TABLE "MonthlyReportSend" (
    "id" TEXT NOT NULL,
    "monthKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT NOT NULL DEFAULT '',
    "recipients" TEXT NOT NULL DEFAULT '',
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MonthlyReportSend_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MonthlyReportSend_monthKey_key" ON "MonthlyReportSend"("monthKey");
