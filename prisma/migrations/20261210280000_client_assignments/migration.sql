ALTER TABLE "User" ADD COLUMN "requestedClients" TEXT;

CREATE TABLE "ClientAssignment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "clientKey" TEXT NOT NULL,
    CONSTRAINT "ClientAssignment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ClientAssignment_userId_module_clientKey_key" ON "ClientAssignment"("userId", "module", "clientKey");
CREATE INDEX "ClientAssignment_module_clientKey_idx" ON "ClientAssignment"("module", "clientKey");

ALTER TABLE "ClientAssignment" ADD CONSTRAINT "ClientAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
