import type { Prisma } from "@prisma/client";
import { addDays, daysBetween, etaMonthKey, isoDate, nairobiToday } from "@/lib/dates";
import type { FullBl, PayWord } from "@/lib/bl-view";
import { calculateDuty, summariseJob, toKes, type CurrencyCode } from "@/lib/money";
import { missingItems, readyDecision, type ReadyInput } from "@/lib/ready-gate";
import { mergeSettings, type AppSettings } from "@/lib/settings";
import { stageLabel } from "@/lib/stages";

export const blInclude = {
  client: true,
  consignee: true,
  shippingLine: true,
  allocatedTo: true,
  vesselArrivedBy: { select: { name: true } },
  containers: { include: { guarantee: true }, orderBy: { number: "asc" as const } },
  looseLines: true,
  trips: { where: { deletedAt: null }, include: { truck: true, driver: true } },
  charges: true,
  attachments: true,
  guarantees: true,
  facilitation: { orderBy: { paidAt: "asc" as const } },
  invoices: { include: { lines: true, receipts: true } },
  holds: true,
  waivers: true,
  etaChanges: { orderBy: { at: "desc" as const } },
  customs: true,
  deposits: true,
  notes: { orderBy: { createdAt: "desc" as const } },
} satisfies Prisma.BillOfLadingInclude;

export type BlRecord = Prisma.BillOfLadingGetPayload<{ include: typeof blInclude }>;

function num(value: Prisma.Decimal | number | null | undefined): number | null {
  if (value == null) return null;
  return Number(value);
}

function payWord(status?: string | null): PayWord {
  if (status === "PAID" || status === "BILLED_SEPARATELY") return "recorded";
  if (status === "NOT_APPLICABLE") return "not_required";
  return "pending";
}

function activeSlots(bl: BlRecord): string[] {
  return bl.attachments.filter((attachment) => !attachment.superseded).map((attachment) => attachment.slotKey);
}

export function toReadyInput(bl: BlRecord, settings: AppSettings, onStatement: boolean, now = nairobiToday()): ReadyInput {
  const slots = activeSlots(bl);
  const has = (slot: string) => slots.includes(slot);
  return {
    cargoType: bl.cargoType,
    clientKraPin: bl.client.kraPin,
    eta: isoDate(bl.eta),
    goodsDescription: bl.goodsDescription,
    allocatedToId: bl.allocatedToId,
    cfsOrPort: bl.cfsOrPort,
    arrivalDate: isoDate(bl.arrivalDate),
    pickupOrderDate: isoDate(bl.pickupOrderDate),
    doDate: isoDate(bl.doDate),
    freeDays: bl.freeDays,
    customsValue: num(bl.customsValue),
    dutyRate: num(bl.dutyRate),
    containers: bl.containers.map((container) => ({
      number: container.number,
      size: container.size,
      type: container.containerType,
      dischargeDate: isoDate(container.dischargeDate),
    })),
    looseLines: bl.looseLines.map((line) => {
      const delivered = bl.trips
        .filter((trip) => trip.looseLineId === line.id && trip.status === "DELIVERED")
        .reduce((sum, trip) => sum + (trip.piecesLoaded ?? 0), 0);
      return {
        packageType: line.packageType,
        pieces: line.pieces,
        weightKg: Number(line.weightKg),
        deliveredPieces: delivered,
      };
    }),
    customs: {
      idfNumber: bl.customs?.idfNumber ?? null,
      entryNumber: bl.customs?.entryNumber ?? null,
      entryDate: isoDate(bl.customs?.entryDate),
      releaseDate: isoDate(bl.customs?.releaseDate),
    },
    holdsOpen: bl.holds.filter((hold) => !hold.clearedAt).length,
    trips: bl.trips.map((trip) => {
      const extra = bl.charges.find((charge) => charge.tripId === trip.id && charge.kind === "EXTRA_TRANSPORT");
      const extraAmount = num(extra?.amount);
      const extraAttached = extra ? has(`charge:${extra.id}`) : false;
      return {
        destination: trip.destinationName,
        outsideNairobi: trip.outsideNairobi,
        carrier: trip.truck?.registration || trip.outsideTransporter || null,
        loadingDate: isoDate(trip.loadingDate),
        deliveryDate: isoDate(trip.deliveryDate),
        pod: trip.podAttached || has(`pod:${trip.id}`),
        extraRecorded: extraAmount != null && extraAmount > 0 && extraAttached && extra?.status !== "UNPRICED" && extra?.status !== "TO_CONFIRM",
        extraWaived: trip.extraWaived,
      };
    }),
    charges: bl.charges.map((charge) => ({
      kind: charge.kind,
      amount: num(charge.amount),
      status: charge.status,
      invoiceAttached: has(`charge:${charge.id}`),
      paymentAttached: has(`payment:${charge.id}`),
    })),
    slots,
    guarantees: bl.containers.map((container) => {
      const guarantee = container.guarantee;
      return {
        depot: guarantee?.depot ?? null,
        expiryDate: isoDate(guarantee?.expiryDate),
        letterAttached: has(`guarantee_letter:${container.id}`),
        dropStatus: guarantee?.dropStatus ?? "PENDING",
        dropDate: isoDate(guarantee?.dropDate),
        eirAttached: has(`eir_empty:${container.id}`),
        refundStatus: guarantee?.refundStatus ?? "NOT_REQUESTED",
      };
    }),
    flags: {
      depositRequested: !!bl.depositRequestedAt || bl.deposits.length > 0,
      depositReceived: bl.deposits.length > 0,
      invoiceIssued: bl.invoices.some((invoice) => invoice.status === "ISSUED" || invoice.status === "PARTIAL" || invoice.status === "PAID"),
      balanceReceived: invoiceSettled(bl),
      profitReviewed: !!bl.profitReviewedAt,
      facilitationReleaseOk:
        bl.noFacilitationRelease ||
        bl.facilitation.some((entry) => entry.stage.toLowerCase().includes("release") && !entry.pendingApproval),
      facilitationLoadingOk:
        bl.noFacilitationLoading ||
        bl.facilitation.some((entry) => entry.stage.toLowerCase().includes("load") && !entry.pendingApproval),
      facilitationDecided: bl.facilitationDecision === "ABSORBED" || bl.facilitationDecision === "BILLED",
      onStatement,
      remarshallingIncurred: bl.remarshallingIncurred,
      escortRequired: bl.escortRequired,
    },
    waivers: bl.waivers.map((waiver) => ({ itemKey: waiver.itemKey, reason: waiver.reason })),
    now,
  };
}

function invoiceSettled(bl: BlRecord): boolean {
  const live = bl.invoices.filter((invoice) => invoice.status !== "VOID" && invoice.status !== "DRAFT");
  if (live.length === 0) return false;
  return live.every((invoice) => {
    const total = invoice.lines.reduce((sum, line) => sum + Number(line.amount), 0);
    const paid = invoice.receipts.reduce((sum, allocation) => sum + Number(allocation.amount), 0);
    return paid + 0.001 >= total;
  });
}

export function jobFigures(bl: BlRecord) {
  let disbursementsKes = 0;
  let agencyFeesKes = 0;
  let transportFeesKes = 0;
  let extraTransportBilledKes = 0;
  let tripCostsKes = 0;
  for (const charge of bl.charges) {
    const amount = num(charge.amount);
    if (amount == null || charge.status === "UNPRICED" || charge.status === "TO_CONFIRM" || charge.status === "NOT_APPLICABLE") continue;
    const kes = toKes(amount, charge.currency, Number(charge.fxRate));
    if (charge.chargeClass === "DISBURSEMENT") disbursementsKes += kes;
    else if (charge.chargeClass === "TRIP_COST") tripCostsKes += kes;
    else if (charge.kind === "TRANSPORT" || charge.kind === "CANTER") transportFeesKes += kes;
    else if (charge.kind === "EXTRA_TRANSPORT") extraTransportBilledKes += kes;
    else if (charge.chargeClass === "FEE") agencyFeesKes += kes;
  }
  let facilitationAbsorbedKes = 0;
  let facilitationBilledKes = 0;
  for (const entry of bl.facilitation) {
    if (entry.pendingApproval) continue;
    const kes = toKes(Number(entry.amount), entry.currency, Number(entry.fxRate));
    if (entry.billedToClient) facilitationBilledKes += kes;
    else facilitationAbsorbedKes += kes;
  }
  return summariseJob({
    disbursementsKes,
    agencyFeesKes,
    transportFeesKes,
    extraTransportBilledKes,
    tripCostsKes,
    facilitationAbsorbedKes,
    facilitationBilledKes,
  });
}

export function toFullBl(
  bl: BlRecord,
  names: Map<string, string>,
  settings: AppSettings,
  onStatement: boolean,
  now = nairobiToday(),
): FullBl {
  const readyInput = toReadyInput(bl, settings, onStatement, now);
  const missing = missingItems(readyInput, { paidRequiresProof: settings.paidRequiresProof });
  const decision = readyDecision(missing, {
    active: bl.readyOverride,
    snapshot: Array.isArray(bl.overrideSnapshot) ? (bl.overrideSnapshot as string[]) : null,
  });
  const slots = activeSlots(bl);
  const has = (slot: string) => slots.includes(slot);
  const discharges = bl.containers.map((container) => isoDate(container.dischargeDate)).filter((date): date is string => !!date);
  const clockStart = bl.cargoType === "LOOSE" ? isoDate(bl.arrivalDate) : discharges.sort()[0] ?? isoDate(bl.arrivalDate);
  const freeDaysEnd = clockStart ? addDays(clockStart, bl.freeDays) : null;
  const pickedInTime = !!(freeDaysEnd && bl.pickupOrderDate && isoDate(bl.pickupOrderDate)! <= freeDaysEnd);
  const freeDaysLeft = freeDaysEnd && !pickedInTime && !bl.closedAt ? daysBetween(now, freeDaysEnd) : null;
  const openGuarantees = bl.guarantees.filter((guarantee) => guarantee.dropStatus !== "CONFIRMED" && guarantee.expiryDate);
  const guaranteeDays = openGuarantees.map((guarantee) => daysBetween(now, isoDate(guarantee.expiryDate)!));
  const guaranteeDaysLeft = guaranteeDays.length ? Math.min(...guaranteeDays) : null;
  const entryAnchor = clockStart;
  const entryOverdue = !!(
    entryAnchor &&
    !bl.customs?.entryNumber &&
    daysBetween(entryAnchor, now) >= settings.entryDeadlineDays &&
    !bl.closedAt
  );
  const invoiceOverdue = bl.invoices.some((invoice) => {
    if (invoice.status === "VOID" || invoice.status === "DRAFT" || invoice.status === "PAID") return false;
    const total = invoice.lines.reduce((sum, line) => sum + Number(line.amount), 0);
    const paid = invoice.receipts.reduce((sum, line) => sum + Number(line.amount), 0);
    const due = isoDate(invoice.dueAt);
    return total - paid > 0.5 && !!due && due < now;
  });
  const duty =
    bl.customsValue != null && bl.dutyRate != null
      ? calculateDuty({
          customsValue: Number(bl.customsValue),
          dutyRate: Number(bl.dutyRate),
          exciseRate: Number(bl.exciseRate ?? settings.tax.exciseDefault),
          idfRate: settings.tax.idfRate,
          rdlRate: settings.tax.rdlRate,
          vatRate: settings.tax.vatRate,
          vatBase: settings.tax.vatBase,
        })
      : null;
  const profit = jobFigures(bl);
  const chargeStatus = (kind: string) => bl.charges.find((charge) => charge.kind === kind)?.status;
  const deadlines = [freeDaysLeft != null ? freeDaysEnd : null, guaranteeDaysLeft != null ? openGuarantees.map((g) => isoDate(g.expiryDate)).sort()[0] : null]
    .filter((date): date is string => !!date)
    .sort();

  return {
    id: bl.id,
    blNumber: bl.blNumber,
    fileType: bl.fileType,
    clientName: bl.client.name,
    consigneeName: bl.consignee.name,
    cargoType: bl.cargoType,
    stage: bl.stage,
    stageLabel: stageLabel(bl.stage),
    vessel: bl.vessel,
    voyage: bl.voyage,
    vesselArrivedAt: bl.vesselArrivedAt ? bl.vesselArrivedAt.toISOString() : null,
    vesselArrivalSource: bl.vesselArrivalSource,
    vesselArrivalHold: bl.vesselArrivalHold,
    vesselArrivedByName: bl.vesselArrivedBy?.name ?? null,
    shippingLine: bl.shippingLine?.name ?? null,
    cfsOrPort: bl.cfsOrPort,
    goodsDescription: bl.goodsDescription,
    commodityGroup: bl.commodityGroup,
    hsCode: bl.hsCode,
    eta: isoDate(bl.eta),
    etaMonth: etaMonthKey(isoDate(bl.eta)),
    arrivalDate: isoDate(bl.arrivalDate),
    pickupOrderDate: isoDate(bl.pickupOrderDate),
    doDate: isoDate(bl.doDate),
    freeDays: bl.freeDays,
    freeDaysEnd,
    freeDaysLeft,
    allocatedTo: bl.allocatedTo?.name ?? null,
    allocatedToId: bl.allocatedToId,
    closed: !!bl.closedAt,
    ready: decision.ready && !bl.closedAt,
    readyViaOverride: decision.viaOverride,
    overrideReason: bl.overrideReason,
    missing,
    deadline: deadlines[0] ?? null,
    entryOverdue,
    guaranteeDaysLeft,
    invoiceOverdue,
    remarshallingRisk: freeDaysLeft != null && freeDaysLeft < 0 && !bl.pickupOrderDate,
    containers: bl.containers.map((container) => {
      const discharge = isoDate(container.dischargeDate);
      const end = discharge ? addDays(discharge, bl.freeDays) : null;
      const guarantee = container.guarantee;
      return {
        id: container.id,
        number: container.number,
        size: container.size,
        type: container.containerType,
        transportType: container.transportType,
        seal: container.seal,
        weightKg: num(container.weightKg),
        status: container.status,
        station: container.station,
        dischargeDate: discharge,
        dischargeEstimated: Boolean(container.dischargeEstimated),
        location: container.location,
        dg: container.dg,
        shortLanding: container.shortLanding,
        freeDaysEnd: end,
        daysLeft: end ? daysBetween(now, end) : null,
        guarantee: guarantee
          ? {
              depot: guarantee.depot,
              type: guarantee.guaranteeType,
              expiryDate: isoDate(guarantee.expiryDate),
              expiryVerified: guarantee.expiryVerified,
              dropStatus: guarantee.dropStatus,
              dropDate: isoDate(guarantee.dropDate),
              refundStatus: guarantee.refundStatus === "RECEIVED" ? "recorded" : guarantee.refundStatus === "NOT_APPLICABLE" ? "not_required" : "pending",
              amount: num(guarantee.amount),
              refundAmount: num(guarantee.refundAmount),
              currency: guarantee.currency,
            }
          : null,
      };
    }),
    looseLines: bl.looseLines.map((line) => {
      const deliveredPieces = bl.trips
        .filter((trip) => trip.looseLineId === line.id && trip.status === "DELIVERED")
        .reduce((sum, trip) => sum + (trip.piecesLoaded ?? 0), 0);
      const deliveredTonnes = bl.trips
        .filter((trip) => trip.looseLineId === line.id && trip.status === "DELIVERED")
        .reduce((sum, trip) => sum + Number(trip.tonnesLoaded ?? 0), 0);
      return {
        id: line.id,
        packageType: line.packageType,
        pieces: line.pieces,
        deliveredPieces,
        remainingPieces: Math.max(0, line.pieces - deliveredPieces),
        weightKg: Number(line.weightKg),
        deliveredTonnes,
        cbm: num(line.cbm),
        marks: line.marks,
      };
    }),
    trips: bl.trips.map((trip) => {
      const extra = bl.charges.find((charge) => charge.tripId === trip.id && charge.kind === "EXTRA_TRANSPORT");
      const costs = bl.charges
        .filter((charge) => charge.tripId === trip.id && charge.chargeClass === "TRIP_COST" && charge.amount != null)
        .map((charge) => ({ kind: charge.kind, amount: Number(charge.amount), currency: charge.currency }));
      let extraStatus: FullBl["trips"][number]["extraStatus"] = "not_required";
      if (trip.extraWaived) extraStatus = "waived";
      else if (trip.outsideNairobi) {
        const amount = num(extra?.amount);
        extraStatus = amount != null && amount > 0 && has(`charge:${extra?.id}`) ? "recorded" : extra && amount == null ? "rate_needed" : "missing";
      }
      return {
        id: trip.id,
        destination: trip.destinationName,
        outsideNairobi: trip.outsideNairobi,
        deliverySite: trip.deliverySite,
        status: trip.status,
        loadingDate: isoDate(trip.loadingDate),
        deliveryDate: isoDate(trip.deliveryDate),
        pod: trip.podAttached || has(`pod:${trip.id}`),
        truck: trip.truck?.registration ?? null,
        driver: trip.driver?.name ?? null,
        outsideTransporter: trip.outsideTransporter,
        pieces: trip.piecesLoaded,
        tonnes: num(trip.tonnesLoaded),
        extraStatus,
        extraAmount: num(extra?.amount),
        costs,
      };
    }),
    customs: {
      idfNumber: bl.customs?.idfNumber ?? null,
      idfDate: isoDate(bl.customs?.idfDate),
      icmsRef: bl.customs?.icmsRef ?? null,
      entryNumber: bl.customs?.entryNumber ?? null,
      entryDate: isoDate(bl.customs?.entryDate),
      releaseDate: isoDate(bl.customs?.releaseDate),
      kebsStatus: bl.customs?.kebsStatus ?? null,
      dutyPaymentRef: bl.customs?.dutyPaymentRef ?? null,
      scanningBooked: bl.customs?.scanningBooked ?? false,
      scanningDone: bl.customs?.scanningDone ?? false,
    },
    holds: bl.holds.map((hold) => ({
      id: hold.id,
      authority: hold.authority,
      reason: hold.reason,
      placedAt: isoDate(hold.placedAt) ?? "",
      clearedAt: isoDate(hold.clearedAt),
    })),
    charges: bl.charges.map((charge) => ({
      id: charge.id,
      kind: charge.kind,
      label: charge.label,
      amount: num(charge.amount),
      currency: charge.currency,
      fxRate: Number(charge.fxRate),
      status: charge.status,
      chargeClass: charge.chargeClass,
      paidAt: isoDate(charge.paidAt),
      paymentRef: charge.paymentRef,
    })),
    duty,
    facilitation: bl.facilitation.map((entry) => ({
      id: entry.id,
      amount: Number(entry.amount),
      currency: entry.currency,
      fxRate: Number(entry.fxRate),
      paidAt: isoDate(entry.paidAt) ?? "",
      paidTo: entry.paidTo,
      paidBy: names.get(entry.paidById) ?? "Staff",
      stage: entry.stage,
      reason: entry.reason,
      approvedBy: entry.approvedById ? names.get(entry.approvedById) ?? "Owner" : null,
      pendingApproval: entry.pendingApproval,
      billedToClient: entry.billedToClient,
      billLabel: entry.billLabel,
    })),
    invoices: bl.invoices.map((invoice) => {
      const total = invoice.lines.reduce((sum, line) => sum + Number(line.amount), 0);
      const paid = invoice.receipts.reduce((sum, line) => sum + Number(line.amount), 0);
      return {
        number: invoice.number,
        status: invoice.status,
        total,
        currency: invoice.currency,
        dueAt: isoDate(invoice.dueAt),
        balance: Math.round((total - paid) * 100) / 100,
      };
    }),
    deposits: bl.deposits.map((deposit) => ({
      amount: Number(deposit.amount),
      currency: deposit.currency,
      fxRate: Number(deposit.fxRate),
      receivedAt: isoDate(deposit.receivedAt) ?? "",
      method: deposit.method,
      reference: deposit.reference,
    })),
    profit: { spent: profit.spent, billed: profit.billed, profit: profit.profit },
    clientBalance: bl.invoices.reduce((sum, invoice) => {
      const total = invoice.lines.reduce((inner, line) => inner + Number(line.amount), 0);
      const paid = invoice.receipts.reduce((inner, line) => inner + Number(line.amount), 0);
      return sum + total - paid;
    }, 0),
    paymentWords: {
      shipping: payWord(chargeStatus("SHIPPING_LOCAL")),
      port: payWord(chargeStatus("CFS_HANDLING")),
      duty: payWord(chargeStatus("IMPORT_DUTY")),
    },
    attachments: bl.attachments
      .slice()
      .sort((a, b) => b.version - a.version)
      .map((attachment) => ({
        id: attachment.id,
        slotKey: attachment.slotKey,
        module: attachment.module,
        financial: attachment.financial,
        fileName: attachment.fileName,
        missingNote: attachment.missingNote,
        version: attachment.version,
        uploadedBy: names.get(attachment.uploadedById) ?? "Staff",
        uploadedAt: attachment.uploadedAt.toISOString(),
        superseded: attachment.superseded,
      })),
    slotFilled: Object.fromEntries(
      ["bl_copy", "commercial_invoice", "packing_list", "client_instruction", "idf", "coc", "entry", "release_order", "delivery_order", "pickup_order", "gate_pass", "eir_full"].map(
        (slot) => [slot, has(slot)],
      ),
    ),
    notes: bl.notes.map((note) => ({
      id: note.id,
      body: note.body,
      by: names.get(note.byId) ?? "Staff",
      at: note.createdAt.toISOString(),
    })),
    etaChanges: bl.etaChanges.map((change) => ({
      oldEta: isoDate(change.oldEta),
      newEta: isoDate(change.newEta),
      by: names.get(change.byId) ?? "Staff",
      at: change.at.toISOString(),
    })),
  };
}

export function settingsFrom(value: unknown): AppSettings {
  return mergeSettings(value);
}

export type { CurrencyCode };
