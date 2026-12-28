import { isoDate, nairobiToday } from "@/lib/dates";
import { compactCode, inDeliveryFiles, moduleNotice, updatesFacts, type SearchModule, type SearchNotice, type ShipmentFacts } from "@/lib/module-search";
import { can } from "@/lib/permissions";
import type { Principal } from "@/lib/permissions";
import { clientLabel } from "@/lib/office";
import { prisma } from "@/lib/prisma";
import { officeAccessWhere } from "@/server/client-access";

function earliest(values: (Date | null | undefined)[]): string | null {
  const dates = values.map((value) => isoDate(value)).filter((value): value is string => Boolean(value)).sort();
  return dates[0] || null;
}

export async function findShipment(user: Principal, query: string): Promise<ShipmentFacts | null> {
  const needle = compactCode(query);
  if (needle.length < 3) return null;
  const like = `%${needle}%`;
  const ids = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "BillOfLading"
    WHERE replace(upper("blNumber"), ' ', '') LIKE ${like}
    UNION
    SELECT "blId" AS id FROM "Container"
    WHERE replace(upper(number), ' ', '') LIKE ${like}
    LIMIT 20
  `;
  if (!ids.length) return null;
  const access = await officeAccessWhere(user, "any");
  const rows = await prisma.billOfLading.findMany({
    where: { AND: [{ id: { in: ids.map((row) => row.id) } }, access] },
    include: {
      containers: { select: { number: true, size: true, containerType: true, dischargeDate: true, gatedInDate: true } },
      doRecord: true,
      payments: { where: { kind: "DO" }, orderBy: { submittedAt: "desc" } },
      trips: { where: { deletedAt: null }, select: { id: true }, take: 1 },
      containerDeposit: { select: { refunded: true, paidOn: true, refundedOn: true } },
    },
  });
  if (!rows.length) return null;
  const exact = rows.find((row) => compactCode(row.blNumber) === needle || row.containers.some((container) => compactCode(container.number) === needle));
  const row = exact || [...rows].sort((a, b) => a.blNumber.length - b.blNumber.length)[0];
  const payment = row.payments[0];
  const rejected = row.payments.find((item) => item.status === "REJECTED");
  const pending = row.payments.find((item) => item.status === "PENDING");
  const approved = row.payments.find((item) => item.status === "APPROVED");
  const discharge = earliest(row.containers.map((container) => container.dischargeDate)) || isoDate(row.dischargeDate);
  const gate = earliest(row.containers.map((container) => container.gatedInDate)) || isoDate(row.gateInDate);
  const today = nairobiToday();
  const paid = Boolean(row.doRecord?.paid);
  return {
    id: row.id,
    blNumber: row.blNumber,
    client: clientLabel(row.officeClient, row.officeClientOther),
    vessel: row.vessel || "",
    recordedOn: isoDate(row.dateReceived) || isoDate(row.createdAt),
    eta: isoDate(row.eta),
    arrivalDate: isoDate(row.arrivalDate),
    dischargeDate: discharge,
    gateInDate: gate,
    closedAt: isoDate(row.closedAt),
    containerNumbers: row.containers.map((container) => container.number),
    inDelivery: inDeliveryFiles({ gateInDate: gate, dischargeDate: discharge, containerGateIn: gate, containerDischarge: discharge }),
    issued: Boolean(row.doRecord?.issued),
    issuedAt: row.doRecord?.issuedAt ?? null,
    paid,
    paidAt: row.doRecord?.paidAt ?? null,
    telexNo: row.doRecord?.telexConfirmed === false,
    telexNoAt: row.doRecord?.telexNoAt ?? null,
    awaitingAccounts: Boolean(pending) && !row.doRecord?.issued,
    requestedAt: pending?.submittedAt ?? payment?.submittedAt ?? null,
    awaitingPay: Boolean(approved) && !paid && !row.doRecord?.issued,
    approvedAt: approved?.reviewedAt ?? null,
    rejected: Boolean(rejected) && !pending && !approved && !paid,
    rejectedAt: rejected?.reviewedAt ?? null,
    hasTrip: row.trips.length > 0,
    inEmpty: row.cargoType === "CONTAINERISED" && Boolean(approved || paid),
    depositState: row.containerDeposit ? (row.containerDeposit.refunded ? "refunded" : "pending") : "none",
    depositSince: isoDate(row.containerDeposit?.paidOn),
    depositRefundedOn: isoDate(row.containerDeposit?.refundedOn),
    updatesTab: updatesFacts({
      entryNumber: row.officeEntryNumber,
      eta: isoDate(row.eta),
      dischargeDate: discharge,
      gateInDate: gate,
      today,
    }),
  };
}

export async function searchInModule(user: Principal, module: SearchModule, query: string): Promise<SearchNotice | null> {
  const q = query.trim();
  if (q.length < 3) return null;
  const file = await findShipment(user, q);
  return moduleNotice(module, file, {
    delivery: can(user, "DELIVERY", "view"),
    updates: can(user, "CLEARING", "view") || can(user, "CLEARING", "edit"),
    transport: can(user, "TRANSPORT", "view"),
    empty: can(user, "EMPTY", "view"),
    accounts: can(user, "ACCOUNTS", "view"),
  });
}
