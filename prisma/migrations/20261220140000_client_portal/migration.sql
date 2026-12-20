ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "clientRequestNote" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "portalSuspended" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "ClientPortalAccess" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "clientId" TEXT,
  "consigneeId" TEXT,
  CONSTRAINT "ClientPortalAccess_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ClientPortalAccess_userId_idx" ON "ClientPortalAccess"("userId");
CREATE INDEX IF NOT EXISTS "ClientPortalAccess_clientId_idx" ON "ClientPortalAccess"("clientId");
CREATE INDEX IF NOT EXISTS "ClientPortalAccess_consigneeId_idx" ON "ClientPortalAccess"("consigneeId");

DO $$ BEGIN
  ALTER TABLE "ClientPortalAccess" ADD CONSTRAINT "ClientPortalAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ClientPortalAccess" ADD CONSTRAINT "ClientPortalAccess_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ClientPortalAccess" ADD CONSTRAINT "ClientPortalAccess_consigneeId_fkey" FOREIGN KEY ("consigneeId") REFERENCES "Consignee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
