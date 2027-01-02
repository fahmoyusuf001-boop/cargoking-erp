import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import type { Principal } from "@/lib/permissions";
import { cityKey, displayCity } from "@/lib/transport";
import {
  OPEN_TOP_ADJUSTMENT,
  parseTransportType,
  quoteTransport,
  transportTypeFromIso,
  transportTypeFromStored,
  underRateCard,
  type TransportRateRow,
} from "@/lib/transport-rates";
import { OfficeError } from "@/server/office-store";

export async function listTransportRateCards(): Promise<TransportRateRow[]> {
  if (!prisma.transportRateCard?.findMany) return [];
  const rows = await prisma.transportRateCard.findMany({ orderBy: [{ destination: "asc" }, { containerType: "asc" }] });
  return rows.map((row) => ({
    containerType: row.containerType,
    destinationKey: row.destinationKey,
    destination: row.destination,
    amountKes: Number(row.amountKes),
    permitKes: Number(row.permitKes),
  }));
}

export async function saveTransportRateCard(actor: Principal, input: { containerType: string; destination: string; amountKes: string; permitKes: string }) {
  if (!isAdmin(actor) && !isSuperAdmin(actor)) throw new OfficeError("Only an admin can change the transport rate card", 403);
  const containerType = parseTransportType(input.containerType);
  const destination = displayCity(input.destination).toUpperCase();
  const amountKes = Math.round(Number(input.amountKes) || 0);
  const permitKes = Math.round(Number(input.permitKes) || 0);
  if (!containerType) throw new OfficeError("Choose a container type");
  if (!destination) throw new OfficeError("Enter a destination");
  if (!(amountKes > 0)) throw new OfficeError("Enter the rate per container");
  if (permitKes < 0) throw new OfficeError("Permit amount cannot be negative");
  const destinationKey = cityKey(destination);
  await prisma.transportRateCard.upsert({
    where: { containerType_destinationKey: { containerType, destinationKey } },
    create: { containerType, destination, destinationKey, amountKes, permitKes, updatedById: actor.id },
    update: { destination, amountKes, permitKes, updatedById: actor.id },
  });
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: "UPDATE",
      entity: "TransportRateCard",
      entityId: `${containerType}:${destinationKey}`,
      module: "ADMIN",
      moneyRecord: true,
      summary: `Transport rate ${containerType} ${destination}: KSH ${amountKes}${permitKes ? ` + permit ${permitKes}` : ""}`,
    },
  });
}

export async function saveContainerTransportType(actor: Principal, containerId: string, transportType: string) {
  const type = parseTransportType(transportType);
  if (!type) throw new OfficeError("Choose NORMAL, OPEN TOP, FLAT RACK, OOG, DG or REEFER");
  const container = await prisma.container.findUnique({ where: { id: containerId }, select: { id: true, blId: true, number: true, transportType: true } });
  if (!container) throw new OfficeError("Container not found", 404);
  await prisma.container.update({ where: { id: container.id }, data: { transportType: type } });
  const { raiseSpecialCargoAlert } = await import("@/server/special-cargo");
  await raiseSpecialCargoAlert(container.id);
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: "UPDATE",
      entity: "Container",
      entityId: container.id,
      module: "CLEARING",
      blId: container.blId,
      summary: `Set ${container.number} transport type from ${container.transportType} to ${type}`,
      before: { transportType: container.transportType },
      after: { transportType: type },
    },
  });
  return container.blId;
}

export function detectedTransportType(containerType: string | null | undefined, size: string | null | undefined, dg?: boolean): string {
  return transportTypeFromStored({ containerType, size, dg, transportType: transportTypeFromIso(containerType) || transportTypeFromIso(size) });
}

export async function quoteBlTransport(blId: string, destination: string) {
  const [containers, rates, extras] = await Promise.all([
    prisma.container.findMany({ where: { blId }, select: { transportType: true, containerType: true, dg: true, size: true } }),
    listTransportRateCards(),
    prisma.accountingExtra.findMany({ where: { sheet: { blId } }, select: { description: true } }),
  ]);
  const quote = quoteTransport({ containers, destination, rates });
  const adjusted = extras.some((row) => row.description.startsWith(OPEN_TOP_ADJUSTMENT));
  return { quote, adjusted, rates };
}

export async function applyQuotedTransport<T extends { destination: string; transportation: number; transportPerContainer?: number | null; containerCount?: number | null; transportLabel?: string | null }>(blId: string, draft: T): Promise<T & { transportBlock?: string | null }> {
  const { quote, adjusted } = await quoteBlTransport(blId, draft.destination);
  if (adjusted) return { ...draft, transportBlock: null };
  if (quote.blocked) return { ...draft, transportBlock: quote.blocked, transportLabel: "TRANSPORTATION" };
  const stored = draft.transportPerContainer ?? null;
  const approved = stored != null && underRateCard(stored, quote.perContainer)
    ? await prisma.transportRateOverride.findFirst({ where: { blId, status: "APPROVED", enteredRate: stored } })
    : null;
  if (approved && stored != null) {
    return { ...draft, transportLabel: quote.label.replace(/KSH [\d,]+/, `KSH ${stored.toLocaleString("en-KE")}`), transportBlock: null };
  }
  return {
    ...draft,
    transportation: quote.total,
    transportPerContainer: quote.perContainer,
    containerCount: quote.lines.reduce((sum, line) => sum + line.count, 0) || draft.containerCount,
    transportLabel: quote.label,
    transportBlock: null,
  };
}

export async function assertTransportRateAllowed(actor: Principal, blId: string, destination: string, enteredRate: number) {
  const { quote, adjusted } = await quoteBlTransport(blId, destination);
  if (adjusted) return quote;
  if (quote.blocked) throw new OfficeError(quote.blocked);
  const cardRate = quote.perContainer ?? 0;
  if (!underRateCard(enteredRate, cardRate)) return quote;
  const approved = await prisma.transportRateOverride.findFirst({
    where: { blId, status: "APPROVED", enteredRate, destination },
    orderBy: { decidedAt: "desc" },
  });
  if (approved) return quote;
  const pending = await prisma.transportRateOverride.findFirst({ where: { blId, status: "PENDING" } });
  if (!pending) {
    await prisma.transportRateOverride.create({
      data: {
        blId,
        destination,
        enteredRate,
        cardRate,
        requestedById: actor.id,
      },
    });
    await prisma.officeAlert.create({
      data: {
        module: "ACCOUNTS",
        kind: "TRANSPORT_UNDER_RATE",
        blId,
        message: `Transport rate KSH ${enteredRate.toLocaleString("en-KE")} is below the rate card KSH ${cardRate.toLocaleString("en-KE")} for ${destination}. Super Admin approval is required.`,
        status: "OPEN",
      },
    });
  }
  throw new OfficeError(`Transport rate KSH ${enteredRate.toLocaleString("en-KE")} is below the rate card KSH ${cardRate.toLocaleString("en-KE")}. Admin approval is required before this statement can be saved.`);
}

export async function listPendingTransportRateOverrides() {
  return prisma.transportRateOverride.findMany({
    where: { status: "PENDING" },
    include: { bl: { select: { blNumber: true } } },
    orderBy: { createdAt: "asc" },
  });
}

export async function countPendingTransportRateOverrides() {
  return prisma.transportRateOverride.count({ where: { status: "PENDING" } });
}

export async function decideTransportRateOverride(actor: Principal, id: string, decision: "APPROVE" | "REJECT", note: string) {
  if (!isAdmin(actor) && !isSuperAdmin(actor)) throw new OfficeError("Only an admin can decide a transport rate", 403);
  const row = await prisma.transportRateOverride.findUnique({ where: { id } });
  if (!row || row.status !== "PENDING") throw new OfficeError("That rate request is no longer waiting");
  await prisma.transportRateOverride.update({
    where: { id },
    data: { status: decision === "APPROVE" ? "APPROVED" : "REJECTED", decidedById: actor.id, decidedAt: new Date(), decisionNote: note.trim() || null },
  });
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: decision === "APPROVE" ? "APPROVE" : "REJECT",
      entity: "TransportRateOverride",
      entityId: id,
      module: "ACCOUNTS",
      moneyRecord: true,
      blId: row.blId,
      summary: `${decision === "APPROVE" ? "Approved" : "Rejected"} transport rate KSH ${Number(row.enteredRate)} below card KSH ${Number(row.cardRate)}`,
    },
  });
}
