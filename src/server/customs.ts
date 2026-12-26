import { prisma } from "@/lib/prisma";
import { canUseCustoms, isAdmin, type Principal } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import { normalizeClientKey } from "@/lib/client-access";
import { OfficeError } from "@/server/office-store";
import seed from "@/lib/duty/current-rates-seed.json";

const RATES_KEY = "customs:currentRates";

export function assertCustoms(user: Principal | null | undefined): asserts user is Principal {
  if (!user || !canUseCustoms(user)) throw new OfficeError("Customs Desk is not on your account", 403);
}

function seesClient(userId: string, clientKey: string, rows: { userId: string; clientKey: string }[]) {
  const key = normalizeClientKey(clientKey);
  if (rows.some((row) => row.userId === userId && row.clientKey === "ALL")) return true;
  const handlers = rows.filter((row) => row.clientKey === key);
  if (!handlers.length) return true;
  return handlers.some((row) => row.userId === userId);
}

export async function listCustomsJobs(user: Principal) {
  assertCustoms(user);
  const jobs = await prisma.customsCalculation.findMany({ orderBy: { updatedAt: "desc" }, take: 100 });
  if (isAdmin(user) || isSuperAdmin(user)) return jobs;
  const rows = await prisma.clientAssignment.findMany({ where: { module: "CUSTOMS" }, select: { userId: true, clientKey: true } });
  return jobs.filter((job) => seesClient(user.id, job.clientKey, rows));
}

export async function saveCustomsJob(user: Principal, input: { id?: string; kind: string; clientKey: string; consignee: string; blNumber: string; payload: unknown }) {
  assertCustoms(user);
  const clientKey = normalizeClientKey(input.clientKey);
  if (!clientKey) throw new OfficeError("Choose a client");
  if (!(isAdmin(user) || isSuperAdmin(user))) {
    const rows = await prisma.clientAssignment.findMany({ where: { module: "CUSTOMS" }, select: { userId: true, clientKey: true } });
    if (!seesClient(user.id, clientKey, rows)) throw new OfficeError("That client is not on your Customs Desk list", 403);
  }
  const data = { kind: input.kind === "LOOSE" ? "LOOSE" : "DUTY", clientKey, consignee: input.consignee.slice(0, 120), blNumber: input.blNumber.slice(0, 40), payload: input.payload as object, createdById: user.id };
  if (input.id) {
    const existing = await prisma.customsCalculation.findUnique({ where: { id: input.id } });
    if (!existing) throw new OfficeError("Calculation not found", 404);
    if (!(isAdmin(user) || isSuperAdmin(user))) {
      const rows = await prisma.clientAssignment.findMany({ where: { module: "CUSTOMS" }, select: { userId: true, clientKey: true } });
      if (!seesClient(user.id, existing.clientKey, rows)) throw new OfficeError("Calculation not found", 404);
    }
    return prisma.customsCalculation.update({ where: { id: input.id }, data });
  }
  return prisma.customsCalculation.create({ data });
}

export async function getCustomsRates() {
  const saved = await prisma.setting.findUnique({ where: { key: RATES_KEY } });
  if (saved && Array.isArray(saved.value)) return saved.value;
  return (seed as { entries: unknown[] }).entries;
}

export async function saveCustomsRates(user: Principal, entries: unknown[]) {
  assertCustoms(user);
  if (!isAdmin(user) && !isSuperAdmin(user)) throw new OfficeError("Only an admin can change current rates", 403);
  await prisma.setting.upsert({ where: { key: RATES_KEY }, update: { value: entries as object }, create: { key: RATES_KEY, value: entries as object } });
}
