-- Additive tyre register, checks, and fitment details. Existing TyreFitment and SpareIssueLineTyre rows stay.
ALTER TABLE "TyreFitment" ADD COLUMN "tyreUnitId" TEXT;
ALTER TABLE "TyreFitment" ADD COLUMN "driverName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "TyreFitment" ADD COLUMN "driverPhone" TEXT NOT NULL DEFAULT '';
ALTER TABLE "TyreFitment" ADD COLUMN "removedOdometerKm" INTEGER;
ALTER TABLE "TyreFitment" ADD COLUMN "returnPhotoMime" TEXT;
ALTER TABLE "TyreFitment" ADD COLUMN "returnPhotoBytes" BYTEA;

CREATE TABLE "TyreUnit" (
    "id" TEXT NOT NULL,
    "serial" TEXT NOT NULL,
    "brand" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "supplier" TEXT NOT NULL,
    "costKes" INTEGER NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IN_STORE',
    "partId" TEXT,
    "receiptId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TyreUnit_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TyreUnit_serial_key" ON "TyreUnit"("serial");
CREATE INDEX "TyreUnit_status_idx" ON "TyreUnit"("status");

CREATE TABLE "TyreCheck" (
    "id" TEXT NOT NULL,
    "truckId" TEXT NOT NULL,
    "plate" TEXT NOT NULL,
    "driverName" TEXT NOT NULL,
    "driverPhone" TEXT NOT NULL DEFAULT '',
    "odometerKm" INTEGER NOT NULL,
    "checkedById" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TyreCheck_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TyreCheck_truckId_checkedAt_idx" ON "TyreCheck"("truckId", "checkedAt");

CREATE TABLE "TyreCheckLine" (
    "id" TEXT NOT NULL,
    "checkId" TEXT NOT NULL,
    "tyreUnitId" TEXT,
    "position" TEXT NOT NULL,
    "expectedSerial" TEXT NOT NULL,
    "expectedKind" TEXT NOT NULL DEFAULT '',
    "foundSerial" TEXT NOT NULL,
    "serialMatches" BOOLEAN NOT NULL,
    "treadMm" INTEGER,
    "pressure" INTEGER,
    "mismatch" BOOLEAN NOT NULL DEFAULT false,
    "photoMime" TEXT,
    "photoBytes" BYTEA,
    "inspectionId" TEXT,
    CONSTRAINT "TyreCheckLine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TyreCheckLine_checkId_idx" ON "TyreCheckLine"("checkId");
CREATE INDEX "TyreFitment_tyreUnitId_idx" ON "TyreFitment"("tyreUnitId");

ALTER TABLE "TyreFitment" ADD CONSTRAINT "TyreFitment_tyreUnitId_fkey" FOREIGN KEY ("tyreUnitId") REFERENCES "TyreUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TyreCheck" ADD CONSTRAINT "TyreCheck_truckId_fkey" FOREIGN KEY ("truckId") REFERENCES "Truck"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TyreCheckLine" ADD CONSTRAINT "TyreCheckLine_checkId_fkey" FOREIGN KEY ("checkId") REFERENCES "TyreCheck"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TyreCheckLine" ADD CONSTRAINT "TyreCheckLine_tyreUnitId_fkey" FOREIGN KEY ("tyreUnitId") REFERENCES "TyreUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
