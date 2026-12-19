CREATE TABLE "BulkDeleteRequest" (
    "id" TEXT NOT NULL,
    "blIds" JSONB NOT NULL,
    "blNumbers" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decideNote" TEXT,

    CONSTRAINT "BulkDeleteRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BulkDeleteRequest_status_requestedAt_idx" ON "BulkDeleteRequest"("status", "requestedAt");
