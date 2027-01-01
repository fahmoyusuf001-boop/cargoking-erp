import { prisma } from "@/lib/prisma";

export async function lastDriversByTruck(truckIds: string[]) {
  const ids = [...new Set(truckIds.filter(Boolean))];
  const result: Record<string, { lastDriverName: string; lastDriverPhone: string }> = {};
  if (!ids.length) return result;
  const [trucks, jobs, inspections] = await Promise.all([
    prisma.truck.findMany({
      where: { id: { in: ids } },
      select: { id: true, driver: { select: { name: true, phone: true } } },
    }),
    prisma.spareJobCard.findMany({
      where: { truckId: { in: ids }, deletedAt: null },
      orderBy: { openedAt: "desc" },
      select: { truckId: true, driverName: true, driverPhone: true },
      take: 500,
    }),
    prisma.truckInspection.findMany({
      where: { truckId: { in: ids }, deletedAt: null },
      orderBy: { inspectedAt: "desc" },
      select: { truckId: true, driverName: true, driverPhone: true },
      take: 500,
    }),
  ]);
  for (const truck of trucks) {
    if (truck.driver?.name) {
      result[truck.id] = { lastDriverName: truck.driver.name, lastDriverPhone: truck.driver.phone || "" };
    }
  }
  for (const job of jobs) {
    if (result[job.truckId]?.lastDriverName) continue;
    if (job.driverName) result[job.truckId] = { lastDriverName: job.driverName, lastDriverPhone: job.driverPhone || "" };
  }
  for (const row of inspections) {
    if (result[row.truckId]?.lastDriverName) continue;
    if (row.driverName) result[row.truckId] = { lastDriverName: row.driverName, lastDriverPhone: row.driverPhone || "" };
  }
  return result;
}
