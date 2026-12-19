CREATE TABLE "AlertEmailLog" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recipient" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "containerCount" INTEGER NOT NULL,
    "totalUsd" INTEGER NOT NULL,
    "result" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "AlertEmailLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AlertEmailLog_at_idx" ON "AlertEmailLog"("at");

INSERT INTO "Setting" ("key", "value")
VALUES ('detentionAlertEmail', '{"email":"cargokingken@gmail.com"}')
ON CONFLICT ("key") DO NOTHING;
