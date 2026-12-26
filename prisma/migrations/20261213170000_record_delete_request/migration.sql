CREATE TABLE "RecordDeleteRequest" (
    "id" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decideNote" TEXT,

    CONSTRAINT "RecordDeleteRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RecordDeleteRequest_status_requestedAt_idx" ON "RecordDeleteRequest"("status", "requestedAt");
CREATE INDEX "RecordDeleteRequest_entity_entityId_status_idx" ON "RecordDeleteRequest"("entity", "entityId", "status");
