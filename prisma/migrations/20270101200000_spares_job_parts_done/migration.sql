-- Keep a job card on the parts step until the clerk finishes it.
ALTER TABLE "SpareJobCard" ADD COLUMN "partsDone" BOOLEAN NOT NULL DEFAULT false;
