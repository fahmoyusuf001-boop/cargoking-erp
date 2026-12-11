import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { buildReports, type DraftEntry } from "@/lib/accounts";
import { projectBl, projectBlSummary, type FullBl } from "@/lib/bl-view";
import { nairobiToday, monthRange } from "@/lib/dates";
import { fieldRestricted, type Principal } from "@/lib/permissions";
import { officeAccessWhere } from "@/server/client-access";
import { blInclude, settingsFrom, toFullBl, type BlRecord } from "@/server/map";

async function nameMap() {
  const users = await prisma.user.findMany({ select: { id: true, name: true } });
  return new Map(users.map((user) => [user.id, user.name]));
}

function blsInSnapshot(snapshot: unknown): string[] {
  const lines = (snapshot as { lines?: { blNumber?: string }[] } | null)?.lines ?? [];
  return lines.map((line) => line.blNumber).filter((value): value is string => !!value);
}

export async function getSettings() {
  const row = await prisma.setting.findUnique({ where: { key: "app" } });
  return settingsFrom(row?.value);
}

export async function loadFullRecords(where: Prisma.BillOfLadingWhereInput = {}): Promise<FullBl[]> {
  const [rows, names, settings, statements] = await Promise.all([
    prisma.billOfLading.findMany({ where, include: blInclude, orderBy: { eta: "asc" } }),
    nameMap(),
    getSettings(),
    prisma.statement.findMany({ select: { clientId: true, snapshot: true } }),
  ]);
  const listed = new Map<string, Set<string>>();
  for (const statement of statements) {
    const set = listed.get(statement.clientId) ?? new Set<string>();
    for (const blNumber of blsInSnapshot(statement.snapshot)) set.add(blNumber);
    listed.set(statement.clientId, set);
  }
  return rows.map((row) => toFullBl(row, names, settings, listed.get(row.clientId)?.has(row.blNumber) ?? false));
}

export async function loadRecord(user: Principal, idOrNumber: string): Promise<{ record: BlRecord; full: FullBl } | null> {
  const access = await officeAccessWhere(user, "any");
  const row = await prisma.billOfLading.findFirst({
    where: { AND: [{ OR: [{ id: idOrNumber }, { blNumber: idOrNumber }] }, access] },
    include: blInclude,
  });
  if (!row) return null;
  const [names, settings, statements] = await Promise.all([
    nameMap(),
    getSettings(),
    prisma.statement.findMany({ where: { clientId: row.clientId }, select: { snapshot: true } }),
  ]);
  const listed = statements.some((statement) => blsInSnapshot(statement.snapshot).includes(row.blNumber));
  return { record: row, full: toFullBl(row, names, settings, listed) };
}

async function visibleWhere(user: Principal, where: Prisma.BillOfLadingWhereInput = {}): Promise<Prisma.BillOfLadingWhereInput> {
  const access = await officeAccessWhere(user, "any");
  const scoped = fieldRestricted(user) ? { AND: [where, { allocatedToId: user.id }] } : where;
  return { AND: [scoped, access] };
}

export async function filesFor(user: Principal, where: Prisma.BillOfLadingWhereInput = {}) {
  const full = await loadFullRecords(await visibleWhere(user, where));
  return full.map((bl) => ({ full: bl, summary: projectBlSummary(bl, user), view: projectBl(bl, user) }));
}

export async function monthBundle(user: Principal, month: string) {
  const { start, end } = monthRange(month);
  const rows = await filesFor(user, { eta: { gte: start, lt: end } });
  const noEta = month === nairobiToday().slice(0, 7) ? await filesFor(user, { eta: null, closedAt: null }) : [];
  return { rows, noEta };
}

export async function searchFiles(user: Principal, q: string) {
  const query = q.trim();
  const rows = await filesFor(user, {
    OR: [
      { blNumber: { contains: query, mode: "insensitive" } },
      { goodsDescription: { contains: query, mode: "insensitive" } },
      { vessel: { contains: query, mode: "insensitive" } },
      { voyage: { contains: query, mode: "insensitive" } },
      { shippingLine: { name: { contains: query, mode: "insensitive" } } },
      { consignee: { name: { contains: query, mode: "insensitive" } } },
      { client: { name: { contains: query, mode: "insensitive" } } },
      { customs: { entryNumber: { contains: query, mode: "insensitive" } } },
      { containers: { some: { number: { contains: query, mode: "insensitive" } } } },
    ],
  });
  return rows.slice(0, 40);
}

export async function accountsSummary() {
  const { reports } = await accountsReports();
  return {
    trialBalance: reports.trialBalance,
    profitAndLoss: reports.profitAndLoss,
    balanceSheet: reports.balanceSheet,
  };
}

export async function accountsReports() {
  const entries = await prisma.journalEntry.findMany({ include: { lines: { include: { account: true } } }, orderBy: { date: "asc" } });
  const drafts: DraftEntry[] = entries.map((entry) => ({
    currency: entry.currency,
    fxRate: Number(entry.fxRate),
    lines: entry.lines.map((line) => ({
      account: line.account.code as DraftEntry["lines"][number]["account"],
      debit: Number(line.debit),
      credit: Number(line.credit),
    })),
  }));
  return { entries, reports: buildReports(drafts) };
}

export async function referenceData() {
  const [clients, consignees, lines, destinations, trucks, drivers, users, accounts] = await Promise.all([
    prisma.client.findMany({ orderBy: { name: "asc" } }),
    prisma.consignee.findMany({ orderBy: { name: "asc" } }),
    prisma.shippingLine.findMany({ orderBy: { name: "asc" } }),
    prisma.destination.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.truck.findMany({ orderBy: { registration: "asc" } }),
    prisma.driver.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, include: { roles: { include: { role: true } } } }),
    prisma.account.findMany({ orderBy: { code: "asc" } }),
  ]);
  return { clients, consignees, lines, destinations, trucks, drivers, users, accounts };
}
