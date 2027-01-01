-- Optional extra alert inbox for own-fleet mail. Existing users stay unchanged.
ALTER TABLE "User" ADD COLUMN "alertEmail" TEXT;
