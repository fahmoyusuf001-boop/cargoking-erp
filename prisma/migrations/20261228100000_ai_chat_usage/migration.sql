-- Additive daily AI Assistant usage. Does not alter existing ERP tables.
CREATE TABLE IF NOT EXISTS "AiChatUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiChatUsage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AiChatUsage_userId_day_key" ON "AiChatUsage"("userId", "day");
CREATE INDEX IF NOT EXISTS "AiChatUsage_day_idx" ON "AiChatUsage"("day");
