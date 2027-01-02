import { Prisma, type Currency } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { visibleFileId } from "@/server/client-access";
import {
  applyDeposit,
  clientReceipt,
  depositReceived,
  disbursementPaid,
  facilitationPaid,
  invoiceIssued,
  tripCostPaid,
} from "@/lib/accounts";
import { isoDate, nairobiToday } from "@/lib/dates";
import { needsApproval, roundMoney, toKes } from "@/lib/money";
import { SUPER_ADMIN_USER_MESSAGE, isSuperAdmin, roleChangeRefusal } from "@/lib/account-guards";
import { can, canOverrideReady, type Principal } from "@/lib/permissions";
import { assertReadyAction, missingItems } from "@/lib/ready-gate";
import { canUploadSlot, slotMeta, uploadMime } from "@/lib/slots";
import { entryNumberIssue, parseContainerKind } from "@/lib/office";
import { transportTypeFromIso } from "@/lib/transport-rates";
import { parseBlMatrix, parseStatementMatrix, renderStatement, type BillableBl, type Cell } from "@/lib/statement";
import { writeAudit } from "@/lib/audit";
import { canonicalOwnerCompanyName } from "@/lib/transport";
import { getSettings, loadRecord } from "@/server/queries";
import { blInclude, toReadyInput } from "@/server/map";
import { postJournal } from "@/server/post";
import { saveUpload, uploadTooLarge } from "@/server/stored-files";

export class AppError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function day(value: string | undefined | null): Date | null {
  if (!value) return null;
  const iso = isoDate(value);
  if (!iso) return null;
  return new Date(`${iso}T12:00:00.000Z`);
}

function money(value: string | undefined): number | null {
  if (value == null || value.trim() === "") return null;
  const number = Number(value.replace(/,/g, ""));
  if (!Number.isFinite(number)) throw new AppError("Amount is not a number");
  return roundMoney(number);
}

async function onStatement(clientId: string, blNumber: string) {
  const rows = await prisma.statement.findMany({ where: { clientId }, select: { snapshot: true } });
  return rows.some((row) => ((row.snapshot as { lines?: { blNumber?: string }[] })?.lines ?? []).some((line) => line.blNumber === blNumber));
}

export async function createBl(user: Principal, fields: Record<string, string>) {
  if (!can(user, "CLEARING", "edit")) throw new AppError("You do not have access to this module", 403);
  const blNumber = fields.blNumber.trim();
  if (!blNumber) throw new AppError("BL number is required");
  const client = await resolveClient(fields);
  const consignee = await resolveConsignee(fields);
  const settings = await getSettings();
  try {
    const bl = await prisma.billOfLading.create({
      data: {
        blNumber,
        clientId: client,
        consigneeId: consignee,
        cargoType: (fields.cargoType as "CONTAINERISED" | "LOOSE" | "MIXED") || "CONTAINERISED",
        fileType: fields.fileType || "BL",
        vessel: fields.vessel || null,
        voyage: fields.voyage || null,
        eta: day(fields.eta),
        goodsDescription: fields.goodsDescription || null,
        commodityGroup: fields.commodityGroup || null,
        hsCode: fields.hsCode || null,
        cfsOrPort: fields.cfsOrPort || null,
        shippingLineId: fields.shippingLineId || null,
        freeDays: fields.freeDays ? Number(fields.freeDays) : settings.freeDaysDefault,
        allocatedToId: fields.allocatedToId || null,
        portOfLoading: fields.portOfLoading || null,
        demo: false,
      },
    });
    await prisma.customsCase.create({ data: { blId: bl.id } });
    await writeAudit({ userId: user.id, action: "CREATE", entity: "BillOfLading", entityId: bl.id, module: "CLEARING", summary: `Opened ${blNumber}` });
    return bl;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError("That BL number already exists");
    }
    throw error;
  }
}

async function resolveClient(fields: Record<string, string>) {
  if (fields.clientId) return fields.clientId;
  const name = fields.newClient?.trim();
  if (!name) throw new AppError("Choose or name a client");
  const created = await prisma.client.create({ data: { name, kraPin: fields.clientKraPin || null, demo: false } });
  return created.id;
}

async function resolveConsignee(fields: Record<string, string>) {
  if (fields.consigneeId) return fields.consigneeId;
  const name = fields.newConsignee?.trim();
  if (!name) throw new AppError("Choose or name a consignee");
  const created = await prisma.consignee.create({ data: { name, demo: false } });
  return created.id;
}

export async function updateBl(user: Principal, blId: string, fields: Record<string, string>) {
  if (!(await visibleFileId(user, blId))) throw new AppError("BL not found", 404);
  const current = await prisma.billOfLading.findUnique({ where: { id: blId } });
  if (!current) throw new AppError("BL not found", 404);
  if (fields.customsValue || fields.dutyRate || fields.exciseRate || fields.facilitationDecision) {
    if (!can(user, "ACCOUNTS", "edit")) throw new AppError("You do not have access to this module", 403);
  }
  const clearingFields = ["eta", "vessel", "voyage", "goodsDescription", "hsCode", "stage", "allocatedToId", "cargoType", "shippingLineId", "commodityGroup", "portOfLoading", "doDate", "fileType"];
  const portFields = ["freeDays", "arrivalDate", "pickupOrderDate", "cfsOrPort"];
  if (clearingFields.some((key) => key in fields) && !can(user, "CLEARING", "edit") && !canOverrideReady(user)) {
    throw new AppError("You do not have access to this module", 403);
  }
  if (portFields.some((key) => key in fields) && !can(user, "PORT", "edit") && !can(user, "CLEARING", "edit")) {
    throw new AppError("You do not have access to this module", 403);
  }
  const eta = "eta" in fields ? day(fields.eta) : undefined;
  if (eta !== undefined && isoDate(current.eta) !== isoDate(eta)) {
    await prisma.etaChange.create({
      data: { blId, oldEta: current.eta, newEta: eta, byId: user.id },
    });
    await writeAudit({
      userId: user.id,
      action: "UPDATE",
      entity: "BillOfLading",
      entityId: blId,
      module: "CLEARING",
      summary: `ETA moved from ${isoDate(current.eta) ?? "blank"} to ${isoDate(eta) ?? "blank"}`,
      before: { eta: isoDate(current.eta) },
      after: { eta: isoDate(eta) },
    });
  }
  await prisma.billOfLading.update({
    where: { id: blId },
    data: {
      eta,
      vessel: fields.vessel,
      voyage: fields.voyage,
      goodsDescription: fields.goodsDescription,
      commodityGroup: fields.commodityGroup,
      hsCode: fields.hsCode,
      portOfLoading: fields.portOfLoading,
      fileType: fields.fileType,
      stage: fields.stage as never,
      stageUpdatedAt: fields.stage ? new Date() : undefined,
      allocatedToId: fields.allocatedToId || undefined,
      cargoType: fields.cargoType as never,
      shippingLineId: fields.shippingLineId || undefined,
      doDate: "doDate" in fields ? day(fields.doDate) : undefined,
      freeDays: fields.freeDays ? Number(fields.freeDays) : undefined,
      arrivalDate: "arrivalDate" in fields ? day(fields.arrivalDate) : undefined,
      pickupOrderDate: "pickupOrderDate" in fields ? day(fields.pickupOrderDate) : undefined,
      cfsOrPort: fields.cfsOrPort,
      customsValue: "customsValue" in fields ? money(fields.customsValue) : undefined,
      dutyRate: "dutyRate" in fields ? money(fields.dutyRate) : undefined,
      exciseRate: "exciseRate" in fields ? money(fields.exciseRate) : undefined,
      facilitationDecision: fields.facilitationDecision || undefined,
      noFacilitationRelease: fields.noFacilitationRelease === "yes" ? true : undefined,
      noFacilitationLoading: fields.noFacilitationLoading === "yes" ? true : undefined,
      profitReviewedAt: fields.profitReviewed === "yes" ? new Date() : undefined,
      depositRequestedAt: fields.depositRequested === "yes" ? new Date() : undefined,
      escortRequired: fields.escortRequired === "yes" ? true : fields.escortRequired === "no" ? false : undefined,
      remarshallingIncurred: fields.remarshallingIncurred === "yes" ? true : fields.remarshallingIncurred === "no" ? false : undefined,
    },
  });
  if ("customsValue" in fields || "dutyRate" in fields) {
    await writeAudit({
      userId: user.id,
      action: "UPDATE",
      entity: "BillOfLading",
      entityId: blId,
      module: "ACCOUNTS",
      moneyRecord: true,
      summary: "Updated duty inputs",
      after: { customsValue: fields.customsValue, dutyRate: fields.dutyRate },
    });
  }
}

export async function addContainer(user: Principal, blId: string, fields: Record<string, string>) {
  if (!can(user, "CLEARING", "edit")) throw new AppError("You do not have access to this module", 403);
  const kind = parseContainerKind(fields.containerType);
  if (!fields.number || !fields.size || !kind) throw new AppError("Number, size and container type are required");
  await prisma.container.create({
    data: {
      blId,
      number: fields.number.trim(),
      size: fields.size.trim(),
      containerType: kind,
      transportType: kind === "OPEN_TOP" || kind === "FLAT_RACK" || kind === "REEFER" ? kind : fields.dg === "yes" ? "DG" : "NORMAL",
      seal: fields.seal || null,
      weightKg: fields.weightKg ? Number(fields.weightKg) : null,
      status: fields.status || "EXPECTED",
      station: fields.station || null,
      dischargeDate: day(fields.dischargeDate),
      location: fields.location || null,
      dg: fields.dg === "yes",
      shortLanding: fields.shortLanding === "yes",
    },
  });
  const saved = await prisma.container.findFirst({ where: { blId, number: fields.number.trim() }, select: { id: true } });
  if (saved) {
    const { raiseSpecialCargoAlert } = await import("@/server/special-cargo");
    await raiseSpecialCargoAlert(saved.id);
  }
}

export async function addLoose(user: Principal, blId: string, fields: Record<string, string>) {
  if (!can(user, "CLEARING", "edit") && !can(user, "TRANSPORT", "edit")) throw new AppError("You do not have access to this module", 403);
  await prisma.looseCargoLine.create({
    data: {
      blId,
      packageType: fields.packageType || "Pieces",
      pieces: Number(fields.pieces || 0),
      weightKg: Number(fields.weightKg || 0),
      cbm: fields.cbm ? Number(fields.cbm) : null,
      marks: fields.marks || null,
      trucksPlanned: fields.trucksPlanned ? Number(fields.trucksPlanned) : null,
    },
  });
}

export async function saveCustoms(user: Principal, blId: string, fields: Record<string, string>) {
  if (!can(user, "CLEARING", "edit")) throw new AppError("You do not have access to this module", 403);
  const current = await prisma.customsCase.findUnique({ where: { blId }, select: { entryNumber: true } });
  const entryIssue = entryNumberIssue(fields.entryNumber, current?.entryNumber);
  if (entryIssue) throw new AppError(entryIssue);
  await prisma.customsCase.upsert({
    where: { blId },
    create: {
      blId,
      idfNumber: fields.idfNumber || null,
      idfDate: day(fields.idfDate),
      icmsRef: fields.icmsRef || null,
      entryNumber: fields.entryNumber || null,
      entryDate: day(fields.entryDate),
      releaseDate: day(fields.releaseDate),
      kebsStatus: fields.kebsStatus || null,
      cocNumber: fields.cocNumber || null,
      dutyPaymentRef: can(user, "ACCOUNTS", "edit") ? fields.dutyPaymentRef || null : null,
      scanningBooked: fields.scanningBooked === "yes",
      scanningDone: fields.scanningDone === "yes",
    },
    update: {
      idfNumber: fields.idfNumber || null,
      idfDate: day(fields.idfDate),
      icmsRef: fields.icmsRef || null,
      entryNumber: fields.entryNumber || null,
      entryDate: day(fields.entryDate),
      releaseDate: day(fields.releaseDate),
      kebsStatus: fields.kebsStatus || null,
      cocNumber: fields.cocNumber || null,
      scanningBooked: fields.scanningBooked === "yes",
      scanningDone: fields.scanningDone === "yes",
      ...(can(user, "ACCOUNTS", "edit") ? { dutyPaymentRef: fields.dutyPaymentRef || null } : {}),
    },
  });
}

export async function addHold(user: Principal, blId: string, fields: Record<string, string>) {
  if (!can(user, "CLEARING", "edit")) throw new AppError("You do not have access to this module", 403);
  await prisma.hold.create({ data: { blId, authority: fields.authority || "KRA", reason: fields.reason || "Hold" } });
}

export async function clearHold(user: Principal, holdId: string, note: string) {
  if (!can(user, "CLEARING", "edit")) throw new AppError("You do not have access to this module", 403);
  await prisma.hold.update({ where: { id: holdId }, data: { clearedAt: new Date(), clearNote: note || null } });
}

export async function addCharge(user: Principal, blId: string, fields: Record<string, string>) {
  if (!can(user, "ACCOUNTS", "edit")) throw new AppError("You do not have access to this module", 403);
  const amount = money(fields.amount);
  const settings = await getSettings();
  const currency = (fields.currency === "USD" ? "USD" : "KES") as Currency;
  const fxRate = currency === "USD" ? Number(fields.fxRate || settings.fxRate) : 1;
  const kes = amount == null ? 0 : toKes(amount, currency, fxRate);
  const status = fields.status || (amount == null ? "UNPRICED" : "PRICED");
  await prisma.chargeLine.create({
    data: {
      blId,
      tripId: fields.tripId || null,
      kind: fields.kind || "OTHER",
      chargeClass: (fields.chargeClass as "DISBURSEMENT" | "FEE" | "TRIP_COST" | "FACILITATION") || "FEE",
      label: fields.label || fields.kind || "Charge",
      amount,
      currency,
      fxRate,
      status: status as never,
      supplierRef: fields.supplierRef || null,
    },
  });
  if (kes > settings.paymentApprovalLimitKes && !canOverrideReady(user) && status === "PAID") {
    throw new AppError("This payment is above the approval limit");
  }
  await writeAudit({
    userId: user.id,
    action: "CREATE",
    entity: "ChargeLine",
    entityId: blId,
    module: "ACCOUNTS",
    moneyRecord: true,
    summary: `Charge ${fields.kind || "line"} ${amount ?? "unpriced"} ${currency}`,
  });
}

export async function markChargePaid(user: Principal, chargeId: string, fields: Record<string, string>) {
  if (!can(user, "ACCOUNTS", "edit")) throw new AppError("You do not have access to this module", 403);
  const charge = await prisma.chargeLine.findUnique({ where: { id: chargeId } });
  if (!charge?.amount) throw new AppError("Charge has no amount");
  if (charge.status === "PAID") throw new AppError("This charge is already paid");
  const settings = await getSettings();
  const kes = toKes(Number(charge.amount), charge.currency, Number(charge.fxRate));
  const proof = await prisma.attachment.count({ where: { slotKey: `payment:${charge.id}`, superseded: false } });
  if (settings.paidRequiresProof && proof === 0 && fields.force !== "owner") {
    throw new AppError("Attach the payment proof before marking this paid");
  }
  if (needsApproval(kes, settings.paymentApprovalLimitKes, canOverrideReady(user))) {
    await prisma.chargeLine.update({ where: { id: chargeId }, data: { status: "PENDING_APPROVAL" } });
    return;
  }
  await prisma.chargeLine.update({
    where: { id: chargeId },
    data: { status: "PAID", paidAt: new Date(), paymentRef: fields.paymentRef || null, verified: true },
  });
  const method = fields.method || "BANK";
  const lines =
    charge.chargeClass === "TRIP_COST"
      ? tripCostPaid(Number(charge.amount), method, charge.currency)
      : charge.chargeClass === "DISBURSEMENT"
        ? disbursementPaid(Number(charge.amount), method, charge.currency)
        : null;
  if (lines) {
    await postJournal({
      date: new Date(),
      memo: `Paid ${charge.label}`,
      currency: charge.currency,
      fxRate: Number(charge.fxRate),
      source: charge.chargeClass === "TRIP_COST" ? "TRIP_COST" : "DISBURSEMENT",
      sourceId: charge.id,
      blId: charge.blId,
      userId: user.id,
      lines,
    });
  }
  await writeAudit({
    userId: user.id,
    action: "UPDATE",
    entity: "ChargeLine",
    entityId: charge.id,
    module: "ACCOUNTS",
    moneyRecord: true,
    summary: `Marked paid ${charge.label}`,
    before: { status: charge.status },
    after: { status: "PAID", ref: fields.paymentRef },
  });
}

export async function addTrip(user: Principal, blId: string, fields: Record<string, string>) {
  if (!can(user, "TRANSPORT", "edit")) throw new AppError("You do not have access to this module", 403);
  if (fields.amount) throw new AppError("You do not have access to this module", 403);
  const destination = await prisma.destination.findFirst({ where: { name: fields.destinationName } });
  const outside = fields.outsideNairobi ? fields.outsideNairobi === "yes" : destination ? destination.outsideNairobi : false;
  if (fields.containerId) {
    const { assertReservedContainerTruck } = await import("@/server/own-fleet-reserve-truck");
    const { OfficeError } = await import("@/server/office-store");
    try {
      await assertReservedContainerTruck({ containerId: fields.containerId, truckId: fields.truckId || null, otherTruck: !fields.truckId });
    } catch (error) {
      if (error instanceof OfficeError) throw new AppError(error.message, error.status);
      throw error;
    }
  }
  await prisma.trip.create({
    data: {
      blId,
      containerId: fields.containerId || null,
      looseLineId: fields.looseLineId || null,
      piecesLoaded: fields.piecesLoaded ? Number(fields.piecesLoaded) : null,
      tonnesLoaded: fields.tonnesLoaded ? Number(fields.tonnesLoaded) : null,
      truckId: fields.truckId || null,
      driverId: fields.driverId || null,
      outsideTransporter: fields.outsideTransporter ? canonicalOwnerCompanyName(fields.outsideTransporter) : null,
      destinationName: fields.destinationName || "Nairobi",
      outsideNairobi: outside,
      outsideReason: fields.outsideReason || null,
      deliverySite: fields.deliverySite || null,
      destinationToConfirm: fields.destinationToConfirm === "yes",
      status: (fields.status as never) || "PLANNED",
      loadingDate: day(fields.loadingDate),
      deliveryDate: day(fields.deliveryDate),
      podAttached: fields.pod === "yes",
      extraWaived: fields.extraWaived === "yes",
      extraWaiveReason: fields.extraWaiveReason || null,
      driverMileage: false,
      driverMileageAmount: 0,
    },
  });
}

export async function saveGuarantee(user: Principal, blId: string, fields: Record<string, string>) {
  if (fields.amount || fields.refundAmount) {
    if (!can(user, "ACCOUNTS", "edit")) throw new AppError("You do not have access to this module", 403);
  }
  if (!can(user, "GUARANTEES", "edit") && !can(user, "ACCOUNTS", "edit")) {
    throw new AppError("You do not have access to this module", 403);
  }
  const container = await prisma.container.findFirst({ where: { id: fields.containerId, blId } });
  if (!container) throw new AppError("Container not found", 404);
  const data = {
    blId,
    containerId: container.id,
    depot: fields.depot || null,
    guaranteeType: fields.guaranteeType || null,
    expiryDate: day(fields.expiryDate),
    expiryVerified: fields.expiryVerified === "yes",
    dropStatus: (fields.dropStatus as "PENDING" | "DROPPED" | "CONFIRMED") || "PENDING",
    dropDate: day(fields.dropDate),
    confirmedAt: fields.dropStatus === "CONFIRMED" ? new Date() : null,
    ...(can(user, "ACCOUNTS", "edit")
      ? {
          amount: "amount" in fields ? money(fields.amount) : undefined,
          refundAmount: "refundAmount" in fields ? money(fields.refundAmount) : undefined,
          refundStatus: (fields.refundStatus as never) || undefined,
          currency: (fields.currency === "USD" ? "USD" : "KES") as Currency,
        }
      : {}),
  };
  await prisma.guarantee.upsert({
    where: { containerId: container.id },
    create: { ...data, amount: can(user, "ACCOUNTS", "edit") ? money(fields.amount) : null },
    update: data,
  });
  if (fields.amount) {
    await writeAudit({
      userId: user.id,
      action: "UPDATE",
      entity: "Guarantee",
      entityId: container.id,
      module: "ACCOUNTS",
      moneyRecord: true,
      summary: `Guarantee amount updated for ${container.number}`,
    });
  }
}

export async function addFacilitation(user: Principal, blId: string, fields: Record<string, string>) {
  if (!can(user, "ACCOUNTS", "edit") && !canOverrideReady(user)) throw new AppError("You do not have access to this module", 403);
  const settings = await getSettings();
  const amount = money(fields.amount);
  if (amount == null) throw new AppError("Amount is required");
  const currency = (fields.currency === "USD" ? "USD" : "KES") as Currency;
  const fxRate = currency === "USD" ? Number(fields.fxRate || settings.fxRate) : 1;
  const kes = toKes(amount, currency, fxRate);
  const pending = needsApproval(kes, settings.facilitationApprovalLimitKes, canOverrideReady(user));
  const billed = fields.billedToClient === "yes";
  const entry = await prisma.facilitationEntry.create({
    data: {
      blId,
      amount,
      currency,
      fxRate,
      paidAt: day(fields.paidAt) ?? new Date(),
      paidTo: fields.paidTo || "Other",
      paidById: fields.paidById || user.id,
      stage: fields.stage || "release",
      reason: fields.reason || "Facilitation",
      approvedById: pending ? null : user.id,
      pendingApproval: pending,
      billedToClient: billed,
      billLabel: billed ? fields.billLabel || settings.facilitationBillLabel : null,
    },
  });
  if (!pending) {
    await postJournal({
      date: day(fields.paidAt) ?? new Date(),
      memo: `Facilitation ${fields.paidTo || ""}`.trim(),
      currency,
      fxRate,
      source: "FACILITATION",
      sourceId: entry.id,
      blId,
      userId: user.id,
      lines: facilitationPaid(amount, "MPESA", currency, billed),
    });
  }
  await writeAudit({
    userId: user.id,
    action: "CREATE",
    entity: "FacilitationEntry",
    entityId: entry.id,
    module: "ACCOUNTS",
    moneyRecord: true,
    summary: pending ? "Facilitation awaiting approval" : "Facilitation recorded",
  });
}

export async function addNote(user: Principal, blId: string, body: string) {
  if (!body.trim()) throw new AppError("Note is empty");
  await prisma.note.create({ data: { blId, body: body.trim(), byId: user.id } });
}

export async function waiveItem(user: Principal, blId: string, itemKey: string, reason: string) {
  if (!reason.trim()) throw new AppError("A reason is required");
  if (!canOverrideReady(user) && !can(user, "ACCOUNTS", "edit") && !can(user, "CLEARING", "edit") && !can(user, "TRANSPORT", "edit") && !can(user, "GUARANTEES", "edit") && !can(user, "PORT", "edit") && !can(user, "DOCUMENTS", "edit")) {
    throw new AppError("You do not have access to this module", 403);
  }
  await prisma.checklistWaiver.upsert({
    where: { blId_itemKey: { blId, itemKey } },
    create: { blId, itemKey, reason, byId: user.id },
    update: { reason, byId: user.id },
  });
}

export async function uploadSlot(user: Principal, blId: string, slotKey: string, file: File) {
  if (!(await visibleFileId(user, blId))) throw new AppError("BL not found", 404);
  const meta = slotMeta(slotKey);
  if (!canUploadSlot(user, slotKey)) {
    throw new AppError("You do not have access to this module", 403);
  }
  const mime = uploadMime(file.type, file.name);
  if (!mime) throw new AppError("Upload a PDF, JPG, PNG or a phone photo");
  const bytes = Buffer.from(await file.arrayBuffer());
  const tooBig = uploadTooLarge(bytes.length);
  if (tooBig) throw new AppError(tooBig);
  const stored = await saveUpload({ bytes, mimeType: mime, fileName: file.name, uploadedById: user.id });
  const existing = await prisma.attachment.findMany({ where: { blId, slotKey } });
  const version = existing.reduce((max, row) => Math.max(max, row.version), 0) + 1;
  await prisma.attachment.updateMany({ where: { blId, slotKey, superseded: false }, data: { superseded: true } });
  const saved = await prisma.attachment.create({
    data: {
      blId,
      slotKey,
      module: meta.module,
      financial: meta.financial,
      fileName: file.name,
      storedFileId: stored.id,
      mimeType: mime,
      sizeBytes: bytes.length,
      version,
      uploadedById: user.id,
    },
  });
  if (slotKey.startsWith("pod:")) {
    await prisma.trip.update({ where: { id: slotKey.slice(4) }, data: { podAttached: true } }).catch(() => undefined);
  }
  await writeAudit({
    userId: user.id,
    action: "CREATE",
    entity: "Attachment",
    entityId: saved.id,
    module: meta.financial ? "ACCOUNTS" : meta.module,
    moneyRecord: meta.financial,
    blId,
    summary: `Uploaded ${file.name} to ${slotKey} (v${version})`,
  });
  return saved;
}

export async function readyAction(user: Principal, blId: string, action: "ready" | "close" | "override-ready" | "override-close", reason?: string) {
  const loaded = await loadRecord(user, blId);
  if (!loaded) throw new AppError("BL not found", 404);
  const settings = await getSettings();
  const record = await prisma.billOfLading.findUniqueOrThrow({ where: { id: loaded.full.id }, include: blInclude });
  const listed = await onStatement(record.clientId, record.blNumber);
  const missing = missingItems(toReadyInput(record, settings, listed), { paidRequiresProof: settings.paidRequiresProof });
  const decision = assertReadyAction({ user, missingKeys: missing.map((item) => item.key), action, reason });
  if (!decision.ok) throw new AppError(decision.error, decision.status);
  if (action === "close" || action === "override-close") {
    await prisma.billOfLading.update({
      where: { id: blId },
      data: {
        closedAt: new Date(),
        closeReason: reason || null,
        stage: "CLOSURE",
        readyOverride: action === "override-close",
        overrideReason: action === "override-close" ? reason : undefined,
        overrideById: action === "override-close" ? user.id : undefined,
        overrideAt: action === "override-close" ? new Date() : undefined,
        overrideSnapshot: action === "override-close" ? missing.map((item) => item.key) : undefined,
      },
    });
  } else {
    await prisma.billOfLading.update({
      where: { id: blId },
      data: {
        readyOverride: action === "override-ready",
        overrideReason: action === "override-ready" ? reason : null,
        overrideById: action === "override-ready" ? user.id : null,
        overrideAt: action === "override-ready" ? new Date() : null,
        overrideSnapshot: action === "override-ready" ? missing.map((item) => item.key) : undefined,
        stage: record.stage === "CLOSURE" ? record.stage : "INVOICING",
      },
    });
  }
  await writeAudit({
    userId: user.id,
    action: action.startsWith("override") ? "OVERRIDE" : "UPDATE",
    entity: "BillOfLading",
    entityId: blId,
    module: "ADMIN",
    moneyRecord: false,
    summary: action.startsWith("override") ? `Owner override: ${reason}` : `Marked ${action}`,
    after: { missing: missing.map((item) => item.key), reason },
  });
}

export async function issueInvoice(user: Principal, blId: string) {
  if (!can(user, "ACCOUNTS", "edit")) throw new AppError("You do not have access to this module", 403);
  const existing = await prisma.invoice.findFirst({ where: { blId, status: { not: "VOID" } } });
  if (existing) throw new AppError("This BL already has an invoice");
  const bl = await prisma.billOfLading.findUnique({ where: { id: blId }, include: { charges: true, facilitation: true, client: true } });
  if (!bl) throw new AppError("BL not found", 404);
  const settings = await getSettings();
  const lines: { description: string; lineType: string; amount: number; chargeLineId?: string }[] = [];
  let disbursements = 0;
  let agency = 0;
  let transport = 0;
  let facilitationRecharge = 0;
  for (const charge of bl.charges) {
    if (charge.amount == null || charge.status === "UNPRICED" || charge.status === "NOT_APPLICABLE" || charge.status === "TO_CONFIRM") continue;
    const amount = toKes(Number(charge.amount), charge.currency, Number(charge.fxRate));
    if (charge.chargeClass === "DISBURSEMENT") {
      disbursements += amount;
      lines.push({ description: charge.label, lineType: "DISBURSEMENT", amount, chargeLineId: charge.id });
    } else if (charge.chargeClass === "FEE") {
      if (charge.kind === "TRANSPORT" || charge.kind === "CANTER" || charge.kind === "EXTRA_TRANSPORT") transport += amount;
      else agency += amount;
      lines.push({ description: charge.label, lineType: "FEE", amount, chargeLineId: charge.id });
    }
  }
  for (const entry of bl.facilitation) {
    if (!entry.billedToClient || entry.pendingApproval) continue;
    const amount = toKes(Number(entry.amount), entry.currency, Number(entry.fxRate));
    facilitationRecharge += amount;
    lines.push({ description: entry.billLabel || settings.facilitationBillLabel, lineType: "FEE", amount });
  }
  const feeBase = agency + transport + facilitationRecharge;
  const vat = settings.tax.vatOnFees ? roundMoney(feeBase * settings.tax.vatRate) : 0;
  if (vat) lines.push({ description: "VAT on fees", lineType: "VAT", amount: vat });
  if (lines.length === 0) throw new AppError("There are no priced lines to invoice");
  const count = await prisma.invoice.count();
  const number = `${settings.invoicePrefix}-${new Date().getUTCFullYear()}-${String(count + 1).padStart(4, "0")}`;
  const due = new Date();
  due.setUTCDate(due.getUTCDate() + bl.client.creditTermsDays);
  const invoice = await prisma.invoice.create({
    data: {
      number,
      clientId: bl.clientId,
      blId,
      status: "ISSUED",
      currency: "KES",
      fxRate: 1,
      issuedAt: new Date(),
      dueAt: due,
      lines: { create: lines.map((line, index) => ({ ...line, sort: index })) },
    },
  });
  await postJournal({
    date: new Date(),
    memo: `Invoice ${number}`,
    currency: "KES",
    fxRate: 1,
    source: "INVOICE",
    sourceId: invoice.id,
    blId,
    userId: user.id,
    lines: invoiceIssued({ disbursements, agency, transport, facilitationRecharge, vat }),
  });
  await writeAudit({ userId: user.id, action: "CREATE", entity: "Invoice", entityId: invoice.id, module: "ACCOUNTS", moneyRecord: true, summary: `Issued ${number}` });
  return invoice;
}

export async function recordDeposit(user: Principal, fields: Record<string, string>) {
  if (!can(user, "ACCOUNTS", "edit")) throw new AppError("You do not have access to this module", 403);
  const amount = money(fields.amount);
  if (!amount || !fields.clientId) throw new AppError("Client and amount are required");
  const currency = (fields.currency === "USD" ? "USD" : "KES") as Currency;
  const settings = await getSettings();
  const fxRate = currency === "USD" ? Number(fields.fxRate || settings.fxRate) : 1;
  const method = fields.method || "BANK";
  const journal = await postJournal({
    date: day(fields.receivedAt) ?? new Date(),
    memo: `Client deposit ${fields.reference || ""}`.trim(),
    currency,
    fxRate,
    source: "DEPOSIT",
    blId: fields.blId || null,
    userId: user.id,
    lines: depositReceived(amount, method, currency),
  });
  await prisma.deposit.create({
    data: {
      clientId: fields.clientId,
      blId: fields.blId || null,
      amount,
      currency,
      fxRate,
      receivedAt: day(fields.receivedAt) ?? new Date(),
      method,
      reference: fields.reference || "DEPOSIT",
      journalId: journal.id,
    },
  });
  if (fields.blId) {
    await prisma.billOfLading.update({ where: { id: fields.blId }, data: { depositRequestedAt: new Date() } });
  }
  await writeAudit({ userId: user.id, action: "CREATE", entity: "Deposit", entityId: journal.id, module: "ACCOUNTS", moneyRecord: true, summary: `Deposit ${amount} ${currency}` });
}

export async function recordReceipt(user: Principal, fields: Record<string, string>) {
  if (!can(user, "ACCOUNTS", "edit")) throw new AppError("You do not have access to this module", 403);
  const invoice = await prisma.invoice.findUnique({ where: { id: fields.invoiceId }, include: { lines: true, receipts: true } });
  if (!invoice) throw new AppError("Invoice not found", 404);
  const amount = money(fields.amount);
  if (!amount) throw new AppError("Amount is required");
  const currency = invoice.currency;
  const method = fields.method || "BANK";
  const count = await prisma.receipt.count();
  const journal = await postJournal({
    date: new Date(),
    memo: `Receipt for ${invoice.number}`,
    currency,
    fxRate: Number(invoice.fxRate),
    source: "RECEIPT",
    blId: invoice.blId,
    userId: user.id,
    lines: clientReceipt(amount, method, currency),
  });
  const receipt = await prisma.receipt.create({
    data: {
      number: `CK-RCT-${new Date().getUTCFullYear()}-${String(count + 1).padStart(4, "0")}`,
      clientId: invoice.clientId,
      amount,
      currency,
      fxRate: Number(invoice.fxRate),
      receivedAt: new Date(),
      method,
      reference: fields.reference || "RECEIPT",
      journalId: journal.id,
      allocations: { create: [{ invoiceId: invoice.id, amount }] },
    },
  });
  const total = invoice.lines.reduce((sum, line) => sum + Number(line.amount), 0);
  const paid = invoice.receipts.reduce((sum, line) => sum + Number(line.amount), 0) + amount;
  await prisma.invoice.update({ where: { id: invoice.id }, data: { status: paid + 0.001 >= total ? "PAID" : "PARTIAL" } });
  await writeAudit({ userId: user.id, action: "CREATE", entity: "Receipt", entityId: receipt.id, module: "ACCOUNTS", moneyRecord: true, summary: `Receipt ${amount} against ${invoice.number}` });
}

export async function applyClientDeposit(user: Principal, invoiceId: string) {
  if (!can(user, "ACCOUNTS", "edit")) throw new AppError("You do not have access to this module", 403);
  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, include: { lines: true, receipts: true, bl: true } });
  if (!invoice) throw new AppError("Invoice not found", 404);
  const total = invoice.lines.reduce((sum, line) => sum + Number(line.amount), 0);
  const paid = invoice.receipts.reduce((sum, line) => sum + Number(line.amount), 0);
  const due = roundMoney(total - paid);
  if (due <= 0) throw new AppError("Invoice is already settled");
  const deposits = await prisma.deposit.findMany({ where: { clientId: invoice.clientId } });
  const held = deposits.reduce((sum, deposit) => sum + toKes(Number(deposit.amount), deposit.currency, Number(deposit.fxRate)), 0);
  const appliedAlready = 0;
  const available = roundMoney(held - appliedAlready);
  const amount = Math.min(due, available);
  if (amount <= 0) throw new AppError("No deposit is available to apply");
  await postJournal({
    date: new Date(),
    memo: `Apply deposit to ${invoice.number}`,
    currency: "KES",
    fxRate: 1,
    source: "RECEIPT",
    blId: invoice.blId,
    userId: user.id,
    lines: applyDeposit(amount),
  });
  const count = await prisma.receipt.count();
  await prisma.receipt.create({
    data: {
      number: `CK-DEP-${new Date().getUTCFullYear()}-${String(count + 1).padStart(4, "0")}`,
      clientId: invoice.clientId,
      amount,
      currency: "KES",
      fxRate: 1,
      receivedAt: new Date(),
      method: "DEPOSIT",
      reference: "Applied deposit",
      allocations: { create: [{ invoiceId: invoice.id, amount }] },
    },
  });
  await prisma.invoice.update({ where: { id: invoice.id }, data: { status: amount + 0.001 >= due ? "PAID" : "PARTIAL" } });
}

export async function saveStatement(user: Principal, fields: Record<string, string>, bls: BillableBl[]) {
  if (!can(user, "ACCOUNTS", "edit")) throw new AppError("You do not have access to this module", 403);
  const settings = await getSettings();
  const model = renderStatement({
    title: fields.title || `STATEMENT FROM ${fields.periodStart || ""}`,
    clientName: fields.clientName || "Client",
    bls,
    showPayments: settings.statementShowPayments,
    payments: [],
  });
  const latest = await prisma.statement.findFirst({ where: { clientId: fields.clientId, number: fields.number || model.title }, orderBy: { version: "desc" } });
  if (latest?.status === "LOCKED") throw new AppError("This statement is locked. Start a new version.");
  const version = (latest?.version ?? 0) + 1;
  return prisma.statement.create({
    data: {
      clientId: fields.clientId,
      number: fields.number || `ST-${fields.periodStart || "draft"}`,
      version,
      periodStart: day(fields.periodStart) ?? new Date(),
      periodEnd: day(fields.periodEnd) ?? new Date(),
      status: "DRAFT",
      showPayments: settings.statementShowPayments,
      snapshot: model,
      createdById: user.id,
    },
  });
}

export async function lockStatement(user: Principal, id: string, reason: string | undefined, blocking: number) {
  if (!can(user, "ACCOUNTS", "edit") && !canOverrideReady(user)) throw new AppError("You do not have access to this module", 403);
  if (blocking > 0) {
    if (!canOverrideReady(user)) throw new AppError("Statement checks must pass before it can be locked", 409);
    if (!reason || reason.trim().length < 8) throw new AppError("The owner must record a reason to lock with open checks");
  }
  await prisma.statement.update({
    where: { id },
    data: { status: "LOCKED", lockedAt: new Date(), overrideReason: reason || null },
  });
  await writeAudit({ userId: user.id, action: "UPDATE", entity: "Statement", entityId: id, module: "ACCOUNTS", moneyRecord: true, summary: blocking ? `Locked with override: ${reason}` : "Statement locked" });
}

export async function importBlRows(user: Principal, rows: Cell[][], confirm: boolean) {
  if (!can(user, "CLEARING", "edit")) throw new AppError("You do not have access to this module", 403);
  const parsed = parseBlMatrix(rows);
  if (!confirm) return { preview: parsed, written: 0 };
  let written = 0;
  for (const row of parsed) {
    const clientName = row.client || "Imported client";
    const consigneeName = row.consignee || clientName;
    let client = await prisma.client.findFirst({ where: { name: clientName } });
    if (!client) client = await prisma.client.create({ data: { name: clientName } });
    let consignee = await prisma.consignee.findFirst({ where: { name: consigneeName } });
    if (!consignee) consignee = await prisma.consignee.create({ data: { name: consigneeName } });
    const existing = await prisma.billOfLading.findUnique({ where: { blNumber: row.blNumber }, include: { customs: true } });
    const entryIssue = entryNumberIssue(row.entryNumber, existing?.officeEntryNumber || existing?.customs?.entryNumber);
    if (entryIssue) throw new AppError(entryIssue);
    const bl =
      existing ??
      (await prisma.billOfLading.create({
        data: {
          blNumber: row.blNumber,
          clientId: client.id,
          consigneeId: consignee.id,
          cargoType: row.cargoType,
          eta: day(row.eta),
          goodsDescription: row.description,
          shippingLineId: null,
        },
      }));
    if (!existing) await prisma.customsCase.create({ data: { blId: bl.id, entryNumber: row.entryNumber || null } });
    if (row.containerNumber) {
      const isoType = transportTypeFromIso(row.containerType) || transportTypeFromIso(row.size);
      const kind = parseContainerKind(row.containerType) || (isoType === "OPEN_TOP" ? "OPEN_TOP" : isoType === "FLAT_RACK" ? "FLAT_RACK" : isoType === "REEFER" ? "REEFER" : null);
      if (!kind) throw new AppError(`Container ${row.containerNumber} on ${row.blNumber} has no container type. Choose General, High Cube, Reefer, Open Top, Flat Rack or Tank.`);
      const transportType = isoType || (kind === "OPEN_TOP" || kind === "FLAT_RACK" || kind === "REEFER" ? kind : "NORMAL");
      await prisma.container.upsert({
        where: { blId_number: { blId: bl.id, number: row.containerNumber } },
        create: { blId: bl.id, number: row.containerNumber, size: row.size || "40", containerType: kind, transportType, seal: row.seal },
        update: { size: row.size || "40", containerType: kind, transportType },
      });
      const saved = await prisma.container.findUnique({ where: { blId_number: { blId: bl.id, number: row.containerNumber } }, select: { id: true } });
      if (saved) {
        const { raiseSpecialCargoAlert } = await import("@/server/special-cargo");
        await raiseSpecialCargoAlert(saved.id);
      }
    }
    if (row.cargoType !== "CONTAINERISED" && row.pieces) {
      await prisma.looseCargoLine.create({
        data: { blId: bl.id, packageType: row.packageType || "Pieces", pieces: row.pieces, weightKg: row.weightKg || 0, cbm: row.cbm },
      });
    }
    written += 1;
  }
  return { preview: parsed, written };
}

export async function importStatementRows(user: Principal, rows: Cell[][], clientId: string, confirm: boolean) {
  if (!can(user, "ACCOUNTS", "edit")) throw new AppError("You do not have access to this module", 403);
  const parsed = parseStatementMatrix(rows);
  for (const line of parsed.lines) {
    const stored = await prisma.billOfLading.findUnique({ where: { blNumber: line.blNumber }, include: { customs: true } });
    const entryIssue = entryNumberIssue(line.entryNumber, stored?.officeEntryNumber || stored?.customs?.entryNumber);
    if (entryIssue) throw new AppError(entryIssue);
  }
  if (!confirm) return { preview: parsed };
  const client = await prisma.client.findUnique({ where: { id: clientId } });
  if (!client) throw new AppError("Client not found", 404);
  const number = parsed.title || `IMPORT-${nairobiToday()}`;
  const latest = await prisma.statement.findFirst({ where: { clientId, number }, orderBy: { version: "desc" } });
  await prisma.statement.create({
    data: {
      clientId,
      number,
      version: (latest?.version ?? 0) + 1,
      periodStart: new Date(),
      periodEnd: new Date(),
      status: "DRAFT",
      snapshot: {
        title: parsed.title || number,
        clientName: client.name,
        columns: ["CONSIGNEE NAME", "ENTRY NUMBER", "BL NUMBER", "DESCRIPTION", "CNTR SIZE", "AMOUNT"],
        lines: parsed.lines,
        total: parsed.sheetTotal,
        payments: [],
        balance: null,
        demo: false,
      },
      createdById: user.id,
    },
  });
  return { preview: parsed };
}

export async function saveUserRoles(actor: Principal, userId: string, roleKeys: string[]) {
  if (!isSuperAdmin(actor)) throw new AppError(SUPER_ADMIN_USER_MESSAGE, 403);
  const target = await prisma.user.findUnique({ where: { id: userId }, include: { roles: { include: { role: true } } } });
  if (!target) throw new AppError("Account not found", 404);
  const owners = await prisma.userRole.findMany({ where: { role: { key: "OWNER" } }, select: { userId: true } });
  const refusal = roleChangeRefusal({
    targetEmail: target.email,
    targetRoleKeys: target.roles.map((row) => row.role.key),
    nextRole: roleKeys.includes("OWNER") ? "OWNER" : roleKeys[0] || "OTHER",
    adminCount: new Set(owners.map((row) => row.userId)).size,
  });
  if (refusal) throw new AppError(refusal, 403);
  const roles = await prisma.role.findMany({ where: { key: { in: roleKeys } } });
  await prisma.userRole.deleteMany({ where: { userId } });
  await prisma.userRole.createMany({ data: roles.map((role) => ({ userId, roleId: role.id })) });
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "User", entityId: userId, module: "ADMIN", summary: `Roles set to ${roleKeys.join(", ")}` });
}

export async function saveSettings(user: Principal, value: unknown) {
  if (!can(user, "ADMIN", "edit")) throw new AppError("You do not have access to this module", 403);
  await prisma.setting.upsert({ where: { key: "app" }, create: { key: "app", value: value as never }, update: { value: value as never } });
  await writeAudit({ userId: user.id, action: "UPDATE", entity: "Setting", entityId: "app", module: "ADMIN", summary: "Settings updated" });
}

export async function addTruck(user: Principal, fields: Record<string, string>) {
  if (!can(user, "TRANSPORT", "edit")) throw new AppError("You do not have access to this module", 403);
  const { duplicateTruckMessage, findTruckByPlate, normalizeTruckPlate, registeredTruckOwner, truckOwnerFieldsIssue } = await import("@/lib/truck-registry");
  const plate = normalizeTruckPlate(fields.registration || "");
  if (!plate) throw new AppError("Truck Number is required");
  const ownFleet = fields.ownFleet !== "no";
  const transporterName = canonicalOwnerCompanyName(fields.transporterName || "");
  const namesIssue = truckOwnerFieldsIssue({
    ownerName: transporterName || (ownFleet ? "CARGOKING EXPRESS LTD" : ""),
    ownerCompany: ownFleet ? "CARGOKING" : "OTHER",
    transporterName,
    truckCompany: ownFleet ? "CARGOKING EXPRESS LTD" : transporterName,
  });
  if (namesIssue) throw new AppError(namesIssue);
  const { guardSimilarOwnerNames } = await import("@/server/similar-owner-name");
  try {
    await guardSimilarOwnerNames(user, [transporterName || (ownFleet ? "CARGOKING EXPRESS LTD" : "")].filter(Boolean), fields.confirmSimilar === "1");
  } catch (error) {
    throw new AppError(error instanceof Error ? error.message : "A similar name already exists.");
  }
  const existing = findTruckByPlate(await prisma.truck.findMany({ select: { id: true, registration: true, ownerName: true, ownerCompany: true, ownerOther: true, transporterName: true, truckCompany: true } }), plate);
  if (existing) throw new AppError(duplicateTruckMessage(existing.registration, registeredTruckOwner(existing)));
  await prisma.truck.create({
    data: {
      registration: plate,
      truckType: fields.truckType || "Flatbed",
      ownFleet,
      status: fields.status || "AVAILABLE",
      transporterName: transporterName || (ownFleet ? "CARGOKING EXPRESS LTD" : null),
      ownerCompany: ownFleet ? "CARGOKING" : "OTHER",
      insuranceExpiry: day(fields.insuranceExpiry),
      inspectionExpiry: day(fields.inspectionExpiry),
    },
  });
}

export async function addSupplierBill(user: Principal, fields: Record<string, string>) {
  if (!can(user, "ACCOUNTS", "edit")) throw new AppError("You do not have access to this module", 403);
  const amount = money(fields.amount);
  if (!amount || !fields.supplier || !fields.invoiceNo) throw new AppError("Supplier, invoice number and amount are required");
  try {
    await prisma.supplierBill.create({
      data: {
        supplier: fields.supplier.trim(),
        invoiceNo: fields.invoiceNo.trim(),
        blId: fields.blId || null,
        amount,
        currency: fields.currency === "USD" ? "USD" : "KES",
        fxRate: Number(fields.fxRate || 1),
        billDate: day(fields.billDate) ?? new Date(),
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError("This supplier invoice number is already on file");
    }
    throw error;
  }
}
