CREATE TABLE "StoredFile" (
    "id" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StoredFile_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Attachment" ADD COLUMN "storedFileId" TEXT;
ALTER TABLE "Attachment" ADD COLUMN "missingNote" TEXT;
ALTER TABLE "Attachment" ALTER COLUMN "storagePath" DROP NOT NULL;

CREATE INDEX "Attachment_missingNote_idx" ON "Attachment"("missingNote");

ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_storedFileId_fkey" FOREIGN KEY ("storedFileId") REFERENCES "StoredFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
