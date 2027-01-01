-- Job cards for CK/NEXUS trucks. Additive only.
ALTER TABLE "User" ADD COLUMN "jobCardClerk" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "SpareIssue" ADD COLUMN "jobCardId" TEXT;
ALTER TABLE "SpareIssueLine" ADD COLUMN "oldPartQty" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SpareIssueLine" ADD COLUMN "oldPartReturned" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SpareIssueLine" ADD COLUMN "noOldPart" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SpareIssueLine" ADD COLUMN "noOldPartReason" TEXT;
ALTER TABLE "SpareIssueLine" ADD COLUMN "noOldPartApproved" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SpareIssueLine" ADD COLUMN "noOldPartById" TEXT;
ALTER TABLE "SpareIssueLine" ADD COLUMN "oldPartPhotoMime" TEXT;
ALTER TABLE "SpareIssueLine" ADD COLUMN "oldPartPhotoName" TEXT;
ALTER TABLE "SpareIssueLine" ADD COLUMN "oldPartPhotoBytes" BYTEA;

CREATE TABLE "SpareJobCardSeq" (
    "year" INTEGER NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "SpareJobCardSeq_pkey" PRIMARY KEY ("year")
);

CREATE TABLE "SpareJobPerson" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "SpareJobPerson_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SpareJobPerson_kind_name_phone_key" ON "SpareJobPerson"("kind", "name", "phone");

CREATE TABLE "SpareJobCard" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "truckId" TEXT NOT NULL,
    "plate" TEXT NOT NULL,
    "ownerName" TEXT NOT NULL,
    "trailerNo" TEXT NOT NULL DEFAULT '',
    "driverName" TEXT NOT NULL DEFAULT '',
    "driverPhone" TEXT NOT NULL DEFAULT '',
    "mechanicName" TEXT NOT NULL DEFAULT '',
    "mechanicPhone" TEXT NOT NULL DEFAULT '',
    "supervisorName" TEXT NOT NULL DEFAULT '',
    "supervisorPhone" TEXT NOT NULL DEFAULT '',
    "odometerKm" INTEGER NOT NULL DEFAULT 0,
    "odometerWarn" BOOLEAN NOT NULL DEFAULT false,
    "complaint" TEXT NOT NULL DEFAULT '',
    "findings" TEXT NOT NULL DEFAULT '',
    "workDone" TEXT NOT NULL DEFAULT '',
    "noPartsNeeded" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "timeIn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "timeOut" TIMESTAMP(3),
    "openedById" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "deletedById" TEXT,
    CONSTRAINT "SpareJobCard_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SpareJobCard_number_key" ON "SpareJobCard"("number");
CREATE UNIQUE INDEX "SpareJobCard_year_seq_key" ON "SpareJobCard"("year", "seq");
CREATE INDEX "SpareJobCard_status_openedAt_idx" ON "SpareJobCard"("status", "openedAt");
CREATE INDEX "SpareJobCard_plate_openedAt_idx" ON "SpareJobCard"("plate", "openedAt");

CREATE TABLE "SpareJobPhoto" (
    "id" TEXT NOT NULL,
    "jobCardId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SpareJobPhoto_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpareJobSignature" (
    "id" TEXT NOT NULL,
    "jobCardId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "signerName" TEXT NOT NULL,
    "signerPhone" TEXT NOT NULL DEFAULT '',
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paper" BOOLEAN NOT NULL DEFAULT false,
    "paperConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "paperConfirmedById" TEXT,
    "paperConfirmedAt" TIMESTAMP(3),
    "imageMime" TEXT,
    "imageBytes" BYTEA,
    CONSTRAINT "SpareJobSignature_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SpareJobSignature_jobCardId_role_key" ON "SpareJobSignature"("jobCardId", "role");

CREATE TABLE "SpareJobChangeRequest" (
    "id" TEXT NOT NULL,
    "jobCardId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    CONSTRAINT "SpareJobChangeRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SpareJobChangeRequest_status_requestedAt_idx" ON "SpareJobChangeRequest"("status", "requestedAt");

ALTER TABLE "SpareIssue" ADD CONSTRAINT "SpareIssue_jobCardId_fkey" FOREIGN KEY ("jobCardId") REFERENCES "SpareJobCard"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SpareJobCard" ADD CONSTRAINT "SpareJobCard_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "SpareStore"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpareJobCard" ADD CONSTRAINT "SpareJobCard_truckId_fkey" FOREIGN KEY ("truckId") REFERENCES "Truck"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SpareJobPhoto" ADD CONSTRAINT "SpareJobPhoto_jobCardId_fkey" FOREIGN KEY ("jobCardId") REFERENCES "SpareJobCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpareJobSignature" ADD CONSTRAINT "SpareJobSignature_jobCardId_fkey" FOREIGN KEY ("jobCardId") REFERENCES "SpareJobCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpareJobChangeRequest" ADD CONSTRAINT "SpareJobChangeRequest_jobCardId_fkey" FOREIGN KEY ("jobCardId") REFERENCES "SpareJobCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
