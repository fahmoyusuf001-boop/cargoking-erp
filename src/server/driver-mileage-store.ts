import { isSuperAdmin } from "@/lib/account-guards";
import { writeAudit } from "@/lib/audit";
import {
  DEFAULT_DRIVER_MILEAGE_LOCKS,
  mileageLockKey,
  mileageLockLabel,
  truckMileageLocked,
  type MileageTruck,
} from "@/lib/driver-mileage";
import { isAdmin, type Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { OfficeError } from "@/server/office-store";

export async function listDriverMileageLocks() {
  if (!prisma.driverMileageLock?.findMany) return DEFAULT_DRIVER_MILEAGE_LOCKS.map((row, index) => ({ id: `default-${index}`, ...row }));
  const rows = await prisma.driverMileageLock.findMany({ orderBy: { label: "asc" } });
  return rows.map((row) => ({ id: row.id, nameKey: row.nameKey, label: row.label }));
}

export async function driverMileageLockKeys(): Promise<string[]> {
  if (!prisma.driverMileageLock?.findMany) return DEFAULT_DRIVER_MILEAGE_LOCKS.map((row) => row.nameKey);
  const rows = await prisma.driverMileageLock.findMany({ select: { nameKey: true } });
  return rows.map((row) => row.nameKey);
}

export async function truckHasMileageLock(truck: MileageTruck | null | undefined): Promise<boolean> {
  return truckMileageLocked(truck, await driverMileageLockKeys());
}

export async function addDriverMileageLock(actor: Principal, name: string) {
  if (!isAdmin(actor) && !isSuperAdmin(actor)) throw new OfficeError("Only Admin can change Driver Mileage locks.", 403);
  const label = mileageLockLabel(name);
  const nameKey = mileageLockKey(label);
  if (!nameKey) throw new OfficeError("Enter the owner or company name to lock.");
  const existing = await prisma.driverMileageLock.findUnique({ where: { nameKey } });
  if (existing) throw new OfficeError(`${existing.label} is already locked.`);
  const saved = await prisma.driverMileageLock.create({ data: { nameKey, label } });
  await writeAudit({
    userId: actor.id,
    action: "CREATE",
    entity: "DriverMileageLock",
    entityId: saved.id,
    module: "TRANSPORT",
    summary: `Locked Driver Mileage for ${label}`,
  });
  return saved;
}

export async function removeDriverMileageLock(actor: Principal, id: string) {
  if (!isAdmin(actor) && !isSuperAdmin(actor)) throw new OfficeError("Only Admin can change Driver Mileage locks.", 403);
  const existing = id ? await prisma.driverMileageLock.findUnique({ where: { id } }) : null;
  if (!existing) throw new OfficeError("That lock was not found.", 404);
  await prisma.driverMileageLock.delete({ where: { id: existing.id } });
  await writeAudit({
    userId: actor.id,
    action: "DELETE",
    entity: "DriverMileageLock",
    entityId: existing.id,
    module: "TRANSPORT",
    summary: `Unlocked Driver Mileage for ${existing.label}`,
  });
}

/** Keep a lock when Needs Cleanup renames or merges a locked owner onto a new spelling. */
export async function carryDriverMileageLocks(fromNames: string[], toNames: string[]) {
  if (!prisma.driverMileageLock) return;
  const locks = await prisma.driverMileageLock.findMany({ select: { nameKey: true } });
  const keys = new Set(locks.map((row) => row.nameKey));
  const fromLocked = fromNames.some((name) => {
    const key = mileageLockKey(name);
    return Boolean(key) && keys.has(key);
  });
  if (!fromLocked) return;
  for (const name of toNames) {
    const label = mileageLockLabel(name);
    const nameKey = mileageLockKey(label);
    if (!nameKey || keys.has(nameKey)) continue;
    await prisma.driverMileageLock.create({ data: { nameKey, label } });
    keys.add(nameKey);
  }
}

export async function ensureDefaultDriverMileageLocks() {
  const count = await prisma.driverMileageLock.count();
  if (count) return;
  await prisma.driverMileageLock.createMany({ data: DEFAULT_DRIVER_MILEAGE_LOCKS, skipDuplicates: true });
}
