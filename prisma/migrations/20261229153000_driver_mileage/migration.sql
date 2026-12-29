-- Additive. Existing trips keep driverMileage = false and amount 0, so net owed does not change.
ALTER TABLE "Trip" ADD COLUMN "driverMileage" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Trip" ADD COLUMN "driverMileageAmount" DECIMAL(18,2) NOT NULL DEFAULT 0;

CREATE TABLE "DriverMileageLock" (
    "id" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DriverMileageLock_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DriverMileageLock_nameKey_key" ON "DriverMileageLock"("nameKey");

INSERT INTO "DriverMileageLock" ("id", "nameKey", "label") VALUES
  ('dmlock_cargoking', 'cargoking', 'CARGOKING'),
  ('dmlock_cargoking_express_ltd', 'cargoking express ltd', 'CARGOKING EXPRESS LTD'),
  ('dmlock_nexus', 'nexus', 'NEXUS'),
  ('dmlock_yusuf_abdullahi_nexus', 'yusuf abdullahi nexus', 'YUSUF ABDULLAHI NEXUS'),
  ('dmlock_yusuf_nexus', 'yusuf nexus', 'YUSUF/NEXUS'),
  ('dmlock_anzal', 'anzal', 'ANZAL'),
  ('dmlock_anzal_cking', 'anzal cking', 'ANZAL CKING'),
  ('dmlock_maryam', 'maryam', 'MARYAM'),
  ('dmlock_maryam_cking', 'maryam cking', 'MARYAM CKING'),
  ('dmlock_meryam', 'meryam', 'MERYAM'),
  ('dmlock_meryam_cking', 'meryam cking', 'MERYAM CKING'),
  ('dmlock_suleiman_abdi', 'suleiman abdi', 'SULEIMAN ABDI'),
  ('dmlock_adan_reys', 'adan reys', 'ADAN REYS');
