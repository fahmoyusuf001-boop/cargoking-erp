-- Record when a store clerk hands over an approved job card part. Additive only.
ALTER TABLE "SpareIssueLine" ADD COLUMN "handedOverAt" TIMESTAMP(3);
ALTER TABLE "SpareIssueLine" ADD COLUMN "handedOverById" TEXT;
