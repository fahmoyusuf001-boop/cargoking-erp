-- One open repair card and one open Oil Change card may share a truck.
-- A second open Oil Change card for the same truck stays blocked.
DROP INDEX "SpareJobCard_one_open_per_truck";
CREATE UNIQUE INDEX "SpareJobCard_one_open_work_per_truck" ON "SpareJobCard"("truckId") WHERE status = 'OPEN' AND "deletedAt" IS NULL AND "jobType" <> 'SERVICE';
CREATE UNIQUE INDEX "SpareJobCard_one_open_service_per_truck" ON "SpareJobCard"("truckId") WHERE status = 'OPEN' AND "deletedAt" IS NULL AND "jobType" = 'SERVICE';
