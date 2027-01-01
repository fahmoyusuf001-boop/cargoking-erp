-- One-time form tokens and short payload dedupe for double submits. Additive only.
CREATE TABLE "FormSubmitGuard" (
    "id" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "token" TEXT,
    "userKey" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "httpStatus" INTEGER,
    "location" TEXT,
    "contentType" TEXT,
    "bodyText" TEXT,
    "setCookie" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "FormSubmitGuard_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FormSubmitGuard_dedupeKey_key" ON "FormSubmitGuard"("dedupeKey");
CREATE INDEX "FormSubmitGuard_userKey_payloadHash_createdAt_idx" ON "FormSubmitGuard"("userKey", "payloadHash", "createdAt");
CREATE INDEX "FormSubmitGuard_createdAt_idx" ON "FormSubmitGuard"("createdAt");
