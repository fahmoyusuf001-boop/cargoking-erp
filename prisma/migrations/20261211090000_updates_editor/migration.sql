ALTER TABLE "User" ADD COLUMN "updatesEditor" BOOLEAN NOT NULL DEFAULT false;
UPDATE "User" SET "updatesEditor" = true
WHERE lower("email") IN ('alice.muye@cargokingexp.co.ke', 'fatma.ladan@cargokingexp.co.ke');
