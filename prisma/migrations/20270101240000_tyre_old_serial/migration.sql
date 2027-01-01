-- Optional old tyre serial on each fitted tyre row. Additive only.
ALTER TABLE "SpareIssueLineTyre" ADD COLUMN "oldSerial" TEXT NOT NULL DEFAULT '';
