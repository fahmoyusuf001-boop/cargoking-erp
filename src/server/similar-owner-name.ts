import { isSuperAdmin } from "@/lib/account-guards";
import { writeAudit } from "@/lib/audit";
import { similarExistingName, similarNameMessage } from "@/lib/owner-name";
import { isAdmin, type Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { ownerKey } from "@/lib/transport";
import { OfficeError } from "@/server/office-store";

export async function existingOwnerCompanyNames(): Promise<string[]> {
  const [trucks, companies, fuel, loads] = await Promise.all([
    prisma.truck.findMany({ select: { ownerName: true, truckCompany: true, transporterName: true, ownerOther: true } }),
    prisma.fuelCompany.findMany({ select: { name: true } }),
    prisma.fuelRecord.findMany({ select: { truckOwner: true, truckCompany: true } }),
    prisma.fieldLoadingTruck.findMany({ select: { ownerName: true } }),
  ]);
  const names = new Map<string, string>();
  const add = (value: string | null | undefined) => {
    const key = ownerKey(value);
    if (!key || names.has(key)) return;
    names.set(key, (value || "").trim());
  };
  for (const truck of trucks) {
    add(truck.ownerName);
    add(truck.truckCompany);
    add(truck.transporterName);
    add(truck.ownerOther);
  }
  for (const company of companies) add(company.name);
  for (const row of fuel) {
    add(row.truckOwner);
    add(row.truckCompany);
  }
  for (const row of loads) add(row.ownerName);
  return [...names.values()];
}

export async function guardSimilarOwnerNames(
  actor: Principal,
  names: string[],
  confirm: boolean,
  ignore: string[] = [],
) {
  const existing = (await existingOwnerCompanyNames()).filter((name) => !ignore.some((skip) => ownerKey(skip) === ownerKey(name)));
  for (const name of names) {
    if (ignore.some((skip) => ownerKey(skip) === ownerKey(name))) continue;
    const similar = similarExistingName(name, existing);
    if (!similar) continue;
    const admin = isAdmin(actor) || isSuperAdmin(actor);
    if (admin && confirm) {
      await writeAudit({
        userId: actor.id,
        action: "UPDATE",
        entity: "OwnerName",
        entityId: name,
        module: "TRANSPORT",
        summary: `Confirmed ${name} is a different owner or company from similar name ${similar}`,
      });
      continue;
    }
    throw new OfficeError(similarNameMessage(similar));
  }
}
