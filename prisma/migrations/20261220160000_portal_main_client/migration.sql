CREATE TABLE IF NOT EXISTS "PortalMainClient" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortalMainClient_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PortalMainClient_name_key" ON "PortalMainClient"("name");

ALTER TABLE "ClientPortalAccess" ADD COLUMN IF NOT EXISTS "mainClientKey" TEXT;
CREATE INDEX IF NOT EXISTS "ClientPortalAccess_mainClientKey_idx" ON "ClientPortalAccess"("mainClientKey");

INSERT INTO "PortalMainClient" ("id", "name")
VALUES
  ('portal-main-kaish', 'KAISH'),
  ('portal-main-smart', 'SMART'),
  ('portal-main-summer', 'SUMMER'),
  ('portal-main-orient', 'ORIENT'),
  ('portal-main-bashir', 'BASHIR'),
  ('portal-main-robert', 'ROBERT')
ON CONFLICT ("name") DO NOTHING;
