import { writeAudit } from "@/lib/audit";
import { isSuperAdmin } from "@/lib/account-guards";
import {
  canApproveSparePrice,
  canApproveSpares,
  canProposeSparePrice,
  canReceiveSpares,
  canWorkSpareJobCard,
  canSeeSpareCost,
  canSeeSpareProfit,
  canSeeSpareStockValue,
  canSeeSpareSummaryCost,
  canSeeSpares,
  canSeeSparesSummary,
  canUseSparesAccounts,
  isAdmin,
  type Principal,
} from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_SPARE_DUPLICATE_DAYS,
  DEFAULT_SPARE_WARNING_DAYS,
  normalizeSparePlate,
  spareBillToName,
  spareCustomerMatchesOwner,
  spareDueDate,
  spareDaysAgo,
  spareDuplicateDays,
  spareDuplicateWarning,
  spareInvoiceOverdue,
  sparePreviousIssue,
  spareRepeatLevel,
  spareSoftRepeatWarning,
  spareBalanceToCome,
  spareBelowCostMessage,
  spareFloorCostKes,
  spareHasApprovedPrice,
  spareIsLowStock,
  spareIsOutsideTruck,
  spareOwnerKey,
  spareMarginKes,
  spareNotYetStocked,
  spareGrossMarginPercent,
  spareMarginPercent,
  spareNeedsSellingPrice,
  sparePriceBelowCost,
  spareWarningDays,
  SPARE_NO_PRICE_YET,
  SPARE_SELL_BELOW_COST,
  SPARES_SETTINGS_KEY,
  SPARES_STORE_LOCATION,
  SPARES_STORE_NAME,
  weightedSpareCost,
  type SpareIssueHistory,
} from "@/lib/spares";
import { addDays, nairobiToday } from "@/lib/dates";
import {
  spareCreditAgingBucket,
  spareDateInRange,
  spareIsSlowMoving,
  spareLastTwelveMonths,
  spareMarginPct,
  spareMonthKey,
  sparePeriodRange,
  spareSoldAt,
} from "@/lib/spares-summary";
import { OfficeError } from "@/server/office-store";

function money(value: unknown): number {
  const amount = Math.round(Number(value));
  if (!Number.isFinite(amount)) throw new OfficeError("Enter an amount in shillings");
  return amount;
}

function qty(value: unknown): number {
  const amount = Math.round(Number(value));
  if (!Number.isFinite(amount) || amount <= 0) throw new OfficeError("Enter a quantity greater than zero");
  return amount;
}

/** Cost at the time of sale. Approval stores a provisional cost; the invoice locks the current unit cost. */
async function stampSaleCost(tx: { spareIssueLine: typeof prisma.spareIssueLine; sparePart: typeof prisma.sparePart }, issueId: string) {
  const lines = await tx.spareIssueLine.findMany({ where: { issueId }, include: { part: true } });
  for (const line of lines) {
    await tx.spareIssueLine.update({ where: { id: line.id }, data: { unitCostKes: line.part.costKes } });
  }
}

async function audit(user: Principal, action: string, entity: string, entityId: string, summary: string, before?: unknown, after?: unknown) {
  await writeAudit({ userId: user.id, action, entity, entityId, summary, before, after, moneyRecord: true });
}

export async function readSpareRepeatSettings(): Promise<{ duplicateDays: number; warningDays: number }> {
  const row = await prisma.setting.findUnique({ where: { key: SPARES_SETTINGS_KEY } });
  const raw = row?.value && typeof row.value === "object" ? row.value as { duplicateDays?: unknown; warningDays?: unknown } : {};
  const duplicateDays = raw.duplicateDays == null ? DEFAULT_SPARE_DUPLICATE_DAYS : spareDuplicateDays(raw.duplicateDays);
  const warningDays = raw.warningDays == null ? Math.max(DEFAULT_SPARE_WARNING_DAYS, duplicateDays) : spareWarningDays(raw.warningDays, duplicateDays);
  return { duplicateDays, warningDays };
}

export async function readSpareDuplicateDays(): Promise<number> {
  return (await readSpareRepeatSettings()).duplicateDays;
}

export async function saveSpareDuplicateDays(user: Principal, days: string, warningDaysInput = "") {
  if (!isAdmin(user) && !isSuperAdmin(user)) throw new OfficeError("Only an admin can change the repeat-issue window", 403);
  const duplicateDays = spareDuplicateDays(days);
  if (Math.round(Number(days)) !== duplicateDays) throw new OfficeError("Enter the repeat-issue window in days");
  const warningRaw = warningDaysInput.trim() || String(DEFAULT_SPARE_WARNING_DAYS);
  const warningDays = spareWarningDays(warningRaw, duplicateDays);
  if (Math.round(Number(warningRaw)) !== warningDays) throw new OfficeError("Enter the warning window in days, at least as long as the block window");
  const value = { duplicateDays, warningDays };
  await prisma.setting.upsert({
    where: { key: SPARES_SETTINGS_KEY },
    create: { key: SPARES_SETTINGS_KEY, value },
    update: { value },
  });
  await writeAudit({ userId: user.id, action: "UPDATE", entity: "Setting", entityId: SPARES_SETTINGS_KEY, module: "ADMIN", summary: `AYG AUTO SPARES repeat windows: block ${duplicateDays} days, warning ${warningDays} days`, after: value });
  return value;
}

export async function spareRepeatCheck(user: Principal, plateInput: string, partId: string, truckId = "") {
  if (!canReceiveSpares(user) && !canApproveSpares(user)) throw new OfficeError("You cannot check a repeat issue", 403);
  let plate = normalizeSparePlate(plateInput);
  if (truckId) {
    const truck = await prisma.truck.findUnique({ where: { id: truckId } });
    if (truck) plate = normalizeSparePlate(truck.registration);
  }
  const part = partId ? await prisma.sparePart.findUnique({ where: { id: partId } }) : null;
  if (!plate || !part) return { level: null, message: "" };
  const settings = await readSpareRepeatSettings();
  const history = await spareIssueHistory();
  const match = sparePreviousIssue(history, plate, part.id, new Date(), settings.warningDays, part.code);
  if (!match) return { level: null, message: "" };
  const level = spareRepeatLevel(spareDaysAgo(match.at), settings.duplicateDays, settings.warningDays);
  if (level === "block") {
    return { level, message: spareDuplicateWarning({ days: settings.duplicateDays, plate, partCode: part.code, previousAt: match.at, invoiceNo: match.invoiceNo, jobCardNo: match.jobCardNo }) };
  }
  if (level === "warn") {
    return { level, message: spareSoftRepeatWarning({ plate, previousAt: match.at, invoiceNo: match.invoiceNo, jobCardNo: match.jobCardNo }) };
  }
  return { level: null, message: "" };
}

async function spareIssueHistory(): Promise<SpareIssueHistory[]> {
  const recent = await prisma.spareIssue.findMany({
    where: { status: "APPROVED", deletedAt: null, kind: { in: ["ISSUE", "SALE"] } },
    include: { lines: { include: { part: true } } },
    orderBy: { decidedAt: "desc" },
    take: 500,
  });
  return recent.filter((issue) => issue.kind !== "SALE" || issue.invoiceStatus === "INVOICED").flatMap((issue) => issue.lines.map((line) => ({
    plate: issue.plate,
    partId: line.partId,
    partCode: line.part.code,
    at: issue.invoicedAt || issue.decidedAt || issue.createdAt,
    status: issue.status,
    invoiceNo: issue.invoiceNo,
    jobCardNo: issue.jobCardNo,
  })));
}

export async function ensureSparesStore() {
  const existing = await prisma.spareStore.findFirst({ where: { active: true }, orderBy: { createdAt: "asc" } });
  if (existing) {
    if (existing.name !== SPARES_STORE_NAME) {
      return prisma.spareStore.update({ where: { id: existing.id }, data: { name: SPARES_STORE_NAME } });
    }
    return existing;
  }
  return prisma.spareStore.create({ data: { name: SPARES_STORE_NAME, location: SPARES_STORE_LOCATION } });
}

export async function setSparesManager(actor: Principal, userId: string, enabled: boolean) {
  if (!isAdmin(actor) && !isSuperAdmin(actor)) throw new OfficeError("Only an admin can change the Spares manager flag", 403);
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) throw new OfficeError("User not found", 404);
  if (target.sparesManager === enabled) return;
  await prisma.user.update({ where: { id: userId }, data: { sparesManager: enabled } });
  await audit(actor, "UPDATE", "User", userId, `${enabled ? "Made" : "Removed"} Spares manager for ${target.email}`, { sparesManager: target.sparesManager }, { sparesManager: enabled });
}

export async function sparesHome(user: Principal, query = "") {
  if (!canSeeSpares(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  const store = await ensureSparesStore();
  const seeCost = canSeeSpareCost(user);
  const seeProfit = canSeeSpareProfit(user);
  const { searchSpareParts } = await import("@/server/spares-catalog");
  const searched = await searchSpareParts(user, query);
  const parts = await prisma.sparePart.findMany({
    where: { active: true, deletedAt: null },
    include: { stock: { where: { storeId: store.id } } },
    orderBy: { code: "asc" },
  });
  const matchedIds = new Set(searched.results.map((row) => row.id));
  const visible = query.trim() ? parts.filter((part) => matchedIds.has(part.id)) : parts;
  const pendingIssues = canApproveSpares(user) ? await prisma.spareIssue.count({ where: { status: "PENDING", deletedAt: null } }) : 0;
  const pendingCounts = canApproveSpares(user) ? await prisma.spareStockCount.count({ where: { status: "PENDING", deletedAt: null } }) : 0;
  const pendingPrices = canApproveSparePrice(user) ? await prisma.sparePart.count({ where: { pendingSellPriceKes: { not: null }, deletedAt: null } }) : 0;
  const needPriceCount = canProposeSparePrice(user) ? await countSparePartsNeedingPrice() : 0;
  const { receivedQty } = await spareReceiptStats();
  const lowStock = visible.filter((part) => spareIsLowStock({
    qty: part.stock[0]?.qty ?? 0,
    reorderLevel: part.reorderLevel,
    receivedQty: receivedQty.get(part.id) || 0,
  })).length;
  const notYetStocked = visible.filter((part) => spareNotYetStocked(receivedQty.get(part.id) || 0)).length;
  return {
    store,
    seeCost,
    seeProfit,
    pendingIssues,
    pendingCounts,
    pendingPrices,
    needPriceCount,
    lowStock,
    notYetStocked,
    search: searched,
    parts: visible.map((part) => ({
      id: part.id,
      code: part.code,
      name: part.name,
      category: part.category,
      fits: part.fits,
      shelfLocation: part.shelfLocation,
      unit: part.unit,
      reorderLevel: part.reorderLevel,
      qty: part.stock[0]?.qty ?? 0,
      sellPriceKes: part.sellPriceKes,
      hasApprovedPrice: spareHasApprovedPrice(part.sellPriceKes),
      similar: searched.results.find((row) => row.id === part.id)?.similar || [],
      ...(seeCost ? { costKes: part.costKes } : {}),
      ...(seeProfit ? { marginKes: part.sellPriceKes - part.costKes } : {}),
    })),
  };
}

export async function saveSparePart(user: Principal, input: {
  category: string;
  name?: string;
  unit: string;
  reorderLevel: string;
  barcode?: string;
  code?: string;
  fits?: string;
  partType?: string;
  position?: string;
  makeModel?: string;
  sizeSpec?: string;
  oemNumbers?: string;
  brand?: string;
  compatibleModels?: string;
  aliases?: string;
  shelfLocation?: string;
}) {
  const { saveCatalogSparePart } = await import("@/server/spares-catalog");
  return saveCatalogSparePart(user, {
    category: input.category,
    fits: input.fits || "BOTH",
    partType: input.partType || input.name || "",
    position: input.position,
    makeModel: input.makeModel,
    sizeSpec: input.sizeSpec,
    oemNumbers: input.oemNumbers,
    brand: input.brand,
    compatibleModels: input.compatibleModels,
    aliases: input.aliases,
    shelfLocation: input.shelfLocation,
    unit: input.unit,
    reorderLevel: input.reorderLevel,
    barcode: input.barcode,
  });
}

export async function suggestSpareCode(category: string, fits = "BOTH") {
  const { suggestCatalogSpareCode } = await import("@/server/spares-catalog");
  return suggestCatalogSpareCode(category, fits);
}

export async function createSpareOrder(user: Principal, input: { supplierName: string; partId: string; qty: string; unitCostKes: string; notes?: string }) {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can raise a purchase order", 403);
  const store = await ensureSparesStore();
  const supplierName = input.supplierName.trim();
  if (!supplierName) throw new OfficeError("Enter the supplier");
  const part = await prisma.sparePart.findUnique({ where: { id: input.partId } });
  if (!part || part.deletedAt) throw new OfficeError("Choose a part");
  const supplier = (await prisma.spareSupplier.findFirst({ where: { name: supplierName, deletedAt: null } }))
    || await prisma.spareSupplier.create({ data: { name: supplierName } });
  const order = await prisma.sparePurchaseOrder.create({
    data: {
      storeId: store.id,
      supplierId: supplier.id,
      notes: (input.notes || "").trim() || null,
      createdById: user.id,
      lines: { create: { partId: part.id, qtyOrdered: qty(input.qty), unitCostKes: money(input.unitCostKes) } },
    },
  });
  await audit(user, "CREATE", "SparePurchaseOrder", order.id, `Purchase order for ${part.code} from ${supplier.name}`);
  return order;
}

export async function spareOrderForEdit(user: Principal, id: string) {
  if (!isSuperAdmin(user)) throw new OfficeError("Only a Super Admin can edit a purchase order", 403);
  const order = await prisma.sparePurchaseOrder.findUnique({
    where: { id },
    include: { supplier: true, lines: { include: { part: true } } },
  });
  if (!order || order.deletedAt) throw new OfficeError("Purchase order not found", 404);
  const { spareOrderStillOpen } = await import("@/lib/spare-order-edit");
  if (!spareOrderStillOpen(order.status, order.lines)) throw new OfficeError("This purchase order has nothing left to receive");
  return {
    id: order.id,
    supplier: order.supplier.name,
    status: order.status,
    lines: order.lines.map((line) => ({
      id: line.id,
      code: line.part.code,
      name: line.part.name,
      qtyOrdered: line.qtyOrdered,
      qtyReceived: line.qtyReceived,
      unitCostKes: line.unitCostKes,
    })),
  };
}

export async function editSpareOrder(user: Principal, input: { orderId: string; supplierName: string; lines: { id: string; qtyOrdered: string; unitCostKes: string }[] }) {
  if (!isSuperAdmin(user)) throw new OfficeError("Only a Super Admin can edit a purchase order", 403);
  const { spareOrderEditIssue, spareOrderLineLocked, spareOrderStillOpen } = await import("@/lib/spare-order-edit");
  const order = await prisma.sparePurchaseOrder.findUnique({
    where: { id: input.orderId },
    include: { supplier: true, lines: { include: { part: true } } },
  });
  if (!order || order.deletedAt) throw new OfficeError("Purchase order not found", 404);
  if (!spareOrderStillOpen(order.status, order.lines)) throw new OfficeError("This purchase order has nothing left to receive");
  const issue = spareOrderEditIssue({
    supplier: input.supplierName,
    lines: order.lines.map((line) => ({ id: line.id, qtyOrdered: line.qtyOrdered, qtyReceived: line.qtyReceived, unitCostKes: line.unitCostKes })),
    next: input.lines,
  });
  if (issue) throw new OfficeError(issue);
  const supplierName = input.supplierName.trim();
  const supplier = (await prisma.spareSupplier.findFirst({ where: { name: supplierName, deletedAt: null } }))
    || await prisma.spareSupplier.create({ data: { name: supplierName } });
  const changes: { field: string; before: unknown; after: unknown }[] = [];
  if (supplier.id !== order.supplierId) changes.push({ field: "supplier", before: order.supplier.name, after: supplier.name });
  await prisma.$transaction(async (tx) => {
    if (supplier.id !== order.supplierId) {
      await tx.sparePurchaseOrder.update({ where: { id: order.id }, data: { supplierId: supplier.id } });
    }
    for (const line of order.lines) {
      if (spareOrderLineLocked(line)) continue;
      const asked = input.lines.find((row) => row.id === line.id);
      if (!asked) continue;
      const qtyOrdered = Math.round(Number(asked.qtyOrdered));
      const unitCostKes = Math.round(Number(asked.unitCostKes));
      if (qtyOrdered !== line.qtyOrdered) changes.push({ field: `${line.part.code} qty ordered`, before: line.qtyOrdered, after: qtyOrdered });
      if (unitCostKes !== line.unitCostKes) changes.push({ field: `${line.part.code} unit cost`, before: line.unitCostKes, after: unitCostKes });
      if (qtyOrdered !== line.qtyOrdered || unitCostKes !== line.unitCostKes) {
        await tx.sparePurchaseLine.update({ where: { id: line.id }, data: { qtyOrdered, unitCostKes } });
      }
    }
    const fresh = await tx.sparePurchaseLine.findMany({ where: { orderId: order.id } });
    const done = fresh.every((line) => line.qtyReceived >= line.qtyOrdered);
    const any = fresh.some((line) => line.qtyReceived > 0);
    await tx.sparePurchaseOrder.update({ where: { id: order.id }, data: { status: done ? "RECEIVED" : any ? "PARTIAL" : "ORDERED" } });
    for (const change of changes) {
      await writeAudit({
        userId: user.id,
        action: "UPDATE",
        entity: "SparePurchaseOrder",
        entityId: order.id,
        summary: `${user.name} changed ${change.field} on purchase order ${order.id} from ${change.before} to ${change.after}`,
        before: { [change.field]: change.before },
        after: { [change.field]: change.after },
        moneyRecord: true,
      }, tx);
    }
  });
  return { id: order.id, changes: changes.length };
}

export async function listOpenSpareOrders(user: Principal) {
  if (!canReceiveSpares(user) && !canUseSparesAccounts(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  const seeCost = canSeeSpareCost(user) || canUseSparesAccounts(user);
  const orders = await prisma.sparePurchaseOrder.findMany({
    where: { status: { in: ["ORDERED", "PARTIAL"] }, deletedAt: null },
    include: { supplier: true, lines: { include: { part: true } } },
    orderBy: { createdAt: "desc" },
  });
  return orders.map((order) => ({
    id: order.id,
    supplier: order.supplier.name,
    status: order.status,
    lines: order.lines.map((line) => ({
      id: line.id,
      partId: line.partId,
      code: line.part.code,
      name: line.part.name,
      category: line.part.category,
      partType: line.part.partType,
      qtyOrdered: line.qtyOrdered,
      qtyReceived: line.qtyReceived,
      qtyBalance: spareBalanceToCome(line.qtyOrdered, line.qtyReceived),
      ...(seeCost ? { unitCostKes: line.unitCostKes } : {}),
    })),
    qtyBalance: order.lines.reduce((sum, line) => sum + spareBalanceToCome(line.qtyOrdered, line.qtyReceived), 0),
  }));
}

export async function spareOrderDetail(user: Principal, id: string) {
  if (!canReceiveSpares(user) && !canApproveSpares(user) && !canUseSparesAccounts(user)) {
    throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  }
  const seeCost = canSeeSpareCost(user) || canUseSparesAccounts(user);
  const order = await prisma.sparePurchaseOrder.findUnique({
    where: { id },
    include: { supplier: true, lines: { include: { part: true } }, receipts: { where: { deletedAt: null }, orderBy: { receivedAt: "desc" } } },
  });
  if (!order || order.deletedAt) throw new OfficeError("Purchase order not found", 404);
  return {
    id: order.id,
    supplier: order.supplier.name,
    status: order.status,
    qtyBalance: order.lines.reduce((sum, line) => sum + spareBalanceToCome(line.qtyOrdered, line.qtyReceived), 0),
    lines: order.lines.map((line) => ({
      id: line.id,
      code: line.part.code,
      name: line.part.name,
      qtyOrdered: line.qtyOrdered,
      qtyReceived: line.qtyReceived,
      qtyBalance: spareBalanceToCome(line.qtyOrdered, line.qtyReceived),
      ...(seeCost ? { unitCostKes: line.unitCostKes } : {}),
    })),
    receipts: order.receipts.map((receipt) => ({ id: receipt.id, invoiceNumber: receipt.invoiceNumber })),
  };
}

export async function spareReceiptDetail(user: Principal, id: string) {
  if (!canReceiveSpares(user) && !canApproveSpares(user) && !canUseSparesAccounts(user)) {
    throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  }
  const seeCost = canSeeSpareCost(user) || canUseSparesAccounts(user);
  const receipt = await prisma.spareReceipt.findUnique({
    where: { id },
    include: { order: { include: { supplier: true } }, lines: true },
  });
  if (!receipt || receipt.deletedAt) throw new OfficeError("Receipt not found", 404);
  const parts = await prisma.sparePart.findMany({ where: { id: { in: receipt.lines.map((line) => line.partId) } } });
  return {
    id: receipt.id,
    invoiceNumber: receipt.invoiceNumber,
    supplier: receipt.order.supplier.name,
    orderId: receipt.orderId,
    receivedAt: receipt.receivedAt,
    lines: receipt.lines.map((line) => {
      const part = parts.find((row) => row.id === line.partId);
      return {
        id: line.id,
        code: part?.code || "",
        name: part?.name || "",
        qty: line.qty,
        ...(seeCost ? { unitCostKes: line.unitCostKes } : {}),
      };
    }),
  };
}

export async function listSpareOrders(user: Principal) {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can see purchase orders", 403);
  const seeCost = canSeeSpareCost(user);
  const orders = await prisma.sparePurchaseOrder.findMany({
    where: { deletedAt: null },
    include: { supplier: true, lines: { include: { part: true } } },
    orderBy: { createdAt: "desc" },
    take: 80,
  });
  return orders.map((order) => ({
    id: order.id,
    supplier: order.supplier.name,
    status: order.status,
    qtyBalance: order.lines.reduce((sum, line) => sum + spareBalanceToCome(line.qtyOrdered, line.qtyReceived), 0),
    lines: order.lines.map((line) => ({
      id: line.id,
      code: line.part.code,
      name: line.part.name,
      qtyOrdered: line.qtyOrdered,
      qtyReceived: line.qtyReceived,
      qtyBalance: spareBalanceToCome(line.qtyOrdered, line.qtyReceived),
      ...(seeCost ? { unitCostKes: line.unitCostKes } : {}),
    })),
  }));
}

export async function receiveSpareOrder(user: Principal, input: { orderId: string; invoiceNumber: string; lines: { lineId: string; qty: string }[]; photo?: { bytes: Buffer; mime: string; name: string } | null; form?: FormData }) {
  if (!canReceiveSpares(user)) throw new OfficeError("You cannot receive stock", 403);
  const invoiceNumber = input.invoiceNumber.trim();
  if (!invoiceNumber) throw new OfficeError("Enter the supplier invoice number");
  if (input.photo && input.photo.bytes.length > 2_000_000) throw new OfficeError("Invoice photo must be under 2 MB");
  const order = await prisma.sparePurchaseOrder.findUnique({ where: { id: input.orderId }, include: { lines: true, supplier: true } });
  if (!order || order.deletedAt) throw new OfficeError("Purchase order not found", 404);
  const receiptLines: { partId: string; qty: number; unitCostKes: number; lineId: string }[] = [];
  for (const asked of input.lines) {
    const line = order.lines.find((item) => item.id === asked.lineId);
    if (!line) continue;
    const received = Math.round(Number(asked.qty) || 0);
    if (received <= 0) continue;
    if (line.qtyReceived + received > line.qtyOrdered) throw new OfficeError("Received quantity is more than the order");
    receiptLines.push({ partId: line.partId, qty: received, unitCostKes: line.unitCostKes, lineId: line.id });
  }
  if (!receiptLines.length) throw new OfficeError("Enter the quantity received");
  if (input.form) {
    const { receiveTyreSerials } = await import("@/server/tyre-desk");
    await receiveTyreSerials(user, input.form, receiptLines.map((line) => ({
      lineId: line.lineId,
      qty: line.qty,
      partId: line.partId,
      unitCostKes: line.unitCostKes,
      supplier: order.supplier.name,
    })));
  }
  const store = await ensureSparesStore();
  await prisma.$transaction(async (tx) => {
    const receipt = await tx.spareReceipt.create({
      data: {
        orderId: order.id,
        storeId: store.id,
        invoiceNumber,
        invoiceMime: input.photo?.mime || null,
        invoiceName: input.photo?.name || null,
        invoiceBytes: input.photo?.bytes ? Uint8Array.from(input.photo.bytes) : null,
        receivedById: user.id,
        lines: { create: receiptLines.map((line) => ({ partId: line.partId, qty: line.qty, unitCostKes: line.unitCostKes })) },
      },
    });
    let owed = 0;
    for (const line of receiptLines) {
      const stock = await tx.spareStock.upsert({
        where: { storeId_partId: { storeId: store.id, partId: line.partId } },
        update: {},
        create: { storeId: store.id, partId: line.partId, qty: 0 },
      });
      const part = await tx.sparePart.findUniqueOrThrow({ where: { id: line.partId } });
      const nextQty = stock.qty + line.qty;
      await tx.spareStock.update({ where: { id: stock.id }, data: { qty: nextQty } });
      await tx.sparePart.update({ where: { id: part.id }, data: { costKes: weightedSpareCost(stock.qty, part.costKes, line.qty, line.unitCostKes), codeLocked: true } });
      await tx.sparePurchaseLine.update({ where: { id: line.lineId }, data: { qtyReceived: { increment: line.qty } } });
      owed += line.qty * line.unitCostKes;
    }
    await tx.spareSupplier.update({ where: { id: order.supplierId }, data: { balanceKes: { increment: owed } } });
    const fresh = await tx.sparePurchaseLine.findMany({ where: { orderId: order.id } });
    const done = fresh.every((line) => line.qtyReceived >= line.qtyOrdered);
    const any = fresh.some((line) => line.qtyReceived > 0);
    await tx.sparePurchaseOrder.update({ where: { id: order.id }, data: { status: done ? "RECEIVED" : any ? "PARTIAL" : "ORDERED" } });
    await writeAudit({ userId: user.id, action: "RECEIVE", entity: "SpareReceipt", entityId: receipt.id, summary: `Received invoice ${invoiceNumber} from ${order.supplier.name}`, moneyRecord: true }, tx);
  });
  const receivedParts = await prisma.sparePart.findMany({
    where: { id: { in: [...new Set(receiptLines.map((line) => line.partId))] }, deletedAt: null },
    select: { id: true, sellPriceKes: true, pendingSellPriceKes: true },
  });
  const needPriceCount = receivedParts.filter((part) => spareNeedsSellingPrice({
    receivedQty: 1,
    sellPriceKes: part.sellPriceKes,
    pendingSellPriceKes: part.pendingSellPriceKes,
  })).length;
  return { needPriceCount, received: receiptLines.map((line) => ({ lineId: line.lineId, partId: line.partId })) };
}

async function resolveSpareBillTo(input: {
  customerId: string;
  ownerName: string;
  contactName: string;
  contactPhone: string;
  outside: boolean;
}) {
  if (input.customerId) {
    const chosen = await prisma.spareCustomer.findUnique({ where: { id: input.customerId } });
    if (!chosen || chosen.deletedAt) throw new OfficeError("Choose who pays");
    return chosen;
  }
  const customers = await prisma.spareCustomer.findMany({ where: { deletedAt: null } });
  if (!input.outside) {
    const billName = spareBillToName(input.ownerName);
    const matched = customers.find((customer) => spareCustomerMatchesOwner(customer.name, input.ownerName));
    if (matched) return matched;
    if (!billName) throw new OfficeError("Choose who pays");
    return prisma.spareCustomer.create({ data: { name: billName } });
  }
  const phone = input.contactPhone.trim();
  const names = [input.ownerName, input.contactName].map((value) => value.trim().toLowerCase()).filter(Boolean);
  const matched = customers.find((customer) => (phone && (customer.phone || "").trim() === phone) || names.includes(customer.name.trim().toLowerCase()));
  if (matched) return matched;
  const createdName = input.ownerName.trim() || input.contactName.trim();
  if (!createdName) throw new OfficeError("Choose who pays");
  return prisma.spareCustomer.create({ data: { name: createdName, phone: phone || null } });
}

export async function requestSpareIssue(user: Principal, input: {
  customerId?: string;
  truckId?: string;
  plate: string;
  jobCardNo?: string;
  jobCardId?: string;
  allowJobCardClerk?: boolean;
  ownerName?: string;
  contactName?: string;
  contactPhone?: string;
  dueDate?: string;
  kind: string;
  payMode: string;
  lines: { partId: string; qty: string; tyres?: { serial: string; position: string; condition: string; oldSerial?: string }[] }[];
  newTyresFitted?: string;
}) {
  if (!canReceiveSpares(user) && !(input.allowJobCardClerk && canWorkSpareJobCard(user))) {
    throw new OfficeError("You cannot raise an issue or sale", 403);
  }
  const store = await ensureSparesStore();
  let plate = normalizeSparePlate(input.plate);
  let truckId = (input.truckId || "").trim() || null;
  let ownerName = (input.ownerName || "").trim();
  const contactName = (input.contactName || "").trim();
  const contactPhone = (input.contactPhone || "").trim();
  if (truckId) {
    const truck = await prisma.truck.findUnique({ where: { id: truckId } });
    if (!truck) throw new OfficeError("Choose a truck");
    plate = normalizeSparePlate(truck.registration);
    ownerName = (truck.ownerName || truck.truckCompany || truck.transporterName || "").trim();
  } else {
    if (!ownerName) throw new OfficeError("Enter the owner / company");
    if (!contactName) throw new OfficeError("Enter the driver or owner name");
    if (!contactPhone) throw new OfficeError("Enter the phone number");
  }
  if (!plate) throw new OfficeError("Enter the truck plate");
  const customer = await resolveSpareBillTo({
    customerId: input.customerId || "",
    ownerName,
    contactName,
    contactPhone,
    outside: spareIsOutsideTruck({ typedPlate: !truckId, ownerName }),
  });
  const outsideTruck = spareIsOutsideTruck({ typedPlate: !truckId, ownerName });
  let jobCardId = (input.jobCardId || "").trim() || null;
  let jobCardNo = (input.jobCardNo || "").trim() || null;
  if (!outsideTruck) {
    const { SPARE_CK_NEXUS_USE_JOB_CARD } = await import("@/lib/spares-jobs");
    if (!input.allowJobCardClerk) throw new OfficeError(SPARE_CK_NEXUS_USE_JOB_CARD);
    if (!jobCardId) throw new OfficeError("Pick an open job card for this CK or NEXUS truck");
    const card = await prisma.spareJobCard.findUnique({ where: { id: jobCardId } });
    if (!card || card.deletedAt || card.status !== "OPEN") throw new OfficeError("Pick an open job card for this truck");
    if (truckId && card.truckId !== truckId) throw new OfficeError("That job card is for a different truck");
    jobCardNo = card.number;
    plate = card.plate;
    truckId = card.truckId;
    ownerName = card.ownerName;
  } else {
    jobCardId = null;
  }
  const kind = input.kind === "RETURN" ? "RETURN" : input.kind === "SALE" ? "SALE" : "ISSUE";
  let payMode = kind === "SALE" ? "UNSET" : input.payMode === "CASH" || input.payMode === "MPESA" ? input.payMode : input.payMode === "CREDIT" ? "CREDIT" : outsideTruck ? "CASH" : "CREDIT";
  if (kind !== "SALE" && outsideTruck && payMode === "CREDIT") {
    if (!contactName) throw new OfficeError("Enter the contact name for outside-truck credit");
    if (!contactPhone) throw new OfficeError("Enter the contact phone for outside-truck credit");
    if (!(input.dueDate || "").trim()) throw new OfficeError("Enter the credit due date");
  }
  const lines = input.lines.map((line) => ({ partId: line.partId, qty: qty(line.qty) })).filter((line) => line.partId);
  if (!lines.length) throw new OfficeError("Add at least one part");
  if (!input.allowJobCardClerk && kind !== "RETURN") {
    const { findOpenJobCardPartRequest } = await import("@/server/spares-jobs");
    const { spareAlreadyRequestedOnJobCard } = await import("@/lib/spares-jobs");
    for (const line of lines) {
      const existing = await findOpenJobCardPartRequest({ truckId, plate, partId: line.partId });
      if (existing) throw new OfficeError(spareAlreadyRequestedOnJobCard(existing.number));
    }
  }
  const settings = await readSpareRepeatSettings();
  const days = settings.duplicateDays;
  const history = await spareIssueHistory();
  const parts = await prisma.sparePart.findMany({ where: { id: { in: lines.map((line) => line.partId) } }, select: { id: true, code: true, name: true, category: true, partType: true, sellPriceKes: true, deletedAt: true } });
  const tyreHold = { hold: false, warning: "" };
  const { spareIsConsumablePart } = await import("@/lib/spares-jobs");
  if (kind !== "RETURN") {
    const unpriced = parts.find((part) => part.deletedAt || !spareHasApprovedPrice(part.sellPriceKes));
    if (unpriced) throw new OfficeError(`${unpriced.code} has ${SPARE_NO_PRICE_YET}. Set a selling price before Issue or Sale.`);
    await assertSpareLinesNotBelowCost(parts.map((part) => ({ partId: part.id, code: part.code, sellPriceKes: part.sellPriceKes })));
  }
  const previous = kind === "RETURN" ? [] : lines.flatMap((line) => {
    const code = parts.find((part) => part.id === line.partId)?.code || "";
    const match = sparePreviousIssue(history, plate, line.partId, new Date(), settings.warningDays, code);
    if (!match) return [];
    const level = spareRepeatLevel(spareDaysAgo(match.at), settings.duplicateDays, settings.warningDays);
    return level ? [{ ...match, partCode: code, level }] : [];
  });
  const blocked = previous.filter((row) => row.level === "block");
  const warned = previous.filter((row) => row.level === "warn");
  const duplicateHold = blocked.length > 0;
  const issue = await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: customer.id,
      truckId,
      plate,
      jobCardNo,
      jobCardId,
      ownerName: ownerName || null,
      contactName: contactName || null,
      contactPhone: contactPhone || null,
      outsideTruck,
      kind,
      payMode,
      dueDate: kind !== "SALE" && payMode === "CREDIT" && (input.dueDate || "").trim() ? new Date(`${(input.dueDate || "").trim()}T12:00:00.000Z`) : undefined,
      duplicateHold,
      tyreSerialHold: tyreHold.hold,
      tyreSerialWarning: tyreHold.warning || null,
      requestedById: user.id,
      lines: { create: lines.map((line) => {
        const code = parts.find((part) => part.id === line.partId)?.code || "";
        const consumable = Boolean(jobCardId) && spareIsConsumablePart(code);
        return { partId: line.partId, qty: line.qty, noOldPart: consumable, noOldPartReason: consumable ? "Consumable" : null };
      }) },
    },
  });
  await audit(user, "CREATE", "SpareIssue", issue.id, `${kind} request for ${plate}${ownerName ? ` · ${ownerName}` : ""}${outsideTruck ? " · Outside truck" : ""}${duplicateHold ? ` · repeat within ${days} days` : ""}`);
  const warning = tyreHold.hold
    ? tyreHold.warning
    : blocked[0]
    ? spareDuplicateWarning({
        days,
        plate,
        partCode: blocked[0].partCode || "",
        previousAt: blocked[0].at,
        invoiceNo: blocked[0].invoiceNo,
        jobCardNo: blocked[0].jobCardNo,
      })
    : warned[0]
      ? spareSoftRepeatWarning({ plate, previousAt: warned[0].at, invoiceNo: warned[0].invoiceNo, jobCardNo: warned[0].jobCardNo })
      : "";
  return { issue, duplicateHold, warning, softWarning: !duplicateHold && Boolean(warned[0]), days, tyreSerialHold: tyreHold.hold };
}

export async function decideSpareIssue(user: Principal, issueId: string, decision: "approve" | "reject", duplicateOk: boolean, note = "", tyreSerialOk = false) {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can approve this", 403);
  const issue = await prisma.spareIssue.findUnique({ where: { id: issueId }, include: { lines: { include: { part: true, tyres: true } }, customer: true } });
  if (!issue || issue.deletedAt || issue.status !== "PENDING") throw new OfficeError("That request is no longer waiting");
  if (decision === "reject") {
    await prisma.spareIssue.update({ where: { id: issue.id }, data: { status: "REJECTED", decidedById: user.id, decidedAt: new Date(), decisionNote: note.trim() || null } });
    await audit(user, "REJECT", "SpareIssue", issue.id, `Rejected ${issue.kind} for ${issue.plate}`);
    return;
  }
  if (issue.duplicateHold && !duplicateOk) {
    const days = await readSpareDuplicateDays();
    throw new OfficeError(`This part was issued to the same truck within ${days} days. A Spares manager or admin must confirm the repeat.`);
  }
  if (issue.tyreSerialHold && !tyreSerialOk) {
    throw new OfficeError(issue.tyreSerialWarning || "This tyre serial is already fitted on another truck. A Spares manager must approve.");
  }
  if (issue.kind !== "RETURN") {
    await assertSpareLinesNotBelowCost(issue.lines.map((line) => ({
      partId: line.partId,
      code: line.part.code,
      sellPriceKes: line.unitPriceKes || line.part.sellPriceKes,
    })));
  }
  if (issue.jobCardId) {
    const { spareOldPartReady } = await import("@/lib/spares-jobs");
    for (const line of issue.lines) {
      if (line.noOldPart && !line.noOldPartApproved) {
        await prisma.spareIssueLine.update({ where: { id: line.id }, data: { noOldPartApproved: true, noOldPartById: user.id } });
        line.noOldPartApproved = true;
      }
      if (!spareOldPartReady(line)) {
        throw new OfficeError(`Record the old part returned for ${line.part.code}, or approve No old part, before approving this issue.`);
      }
    }
  }
  await prisma.$transaction(async (tx) => {
    let total = 0;
    for (const line of issue.lines) {
      const stock = await tx.spareStock.findUnique({ where: { storeId_partId: { storeId: issue.storeId, partId: line.partId } } });
      const onHand = stock?.qty ?? 0;
      if (issue.kind !== "RETURN" && onHand < line.qty) throw new OfficeError(`${line.part.code} has only ${onHand} in stock`);
      const nextQty = issue.kind === "RETURN" ? onHand + line.qty : onHand - line.qty;
      if (stock) await tx.spareStock.update({ where: { id: stock.id }, data: { qty: nextQty } });
      else await tx.spareStock.create({ data: { storeId: issue.storeId, partId: line.partId, qty: nextQty } });
      await tx.spareIssueLine.update({
        where: { id: line.id },
        data: { unitCostKes: line.part.costKes, unitPriceKes: line.part.sellPriceKes },
      });
      await tx.sparePart.update({ where: { id: line.partId }, data: { codeLocked: true } });
      total += line.qty * line.part.sellPriceKes;
    }
    if (issue.kind !== "SALE" && issue.payMode === "CREDIT") {
      const delta = issue.kind === "RETURN" ? -total : total;
      await tx.spareCustomer.update({ where: { id: issue.customerId }, data: { balanceKes: { increment: delta } } });
    }
    const decidedAt = new Date();
    await tx.spareIssue.update({
      where: { id: issue.id },
      data: {
        status: "APPROVED",
        decidedById: user.id,
        decidedAt,
        duplicateOk: issue.duplicateHold ? true : issue.duplicateOk,
        tyreSerialOk: issue.tyreSerialHold ? true : issue.tyreSerialOk,
        decisionNote: note.trim() || null,
        invoiceStatus: issue.kind === "SALE" ? "AWAITING_PAYMENT" : issue.invoiceStatus,
        invoicedAt: issue.kind === "SALE" ? issue.invoicedAt : decidedAt,
        dueDate: issue.kind !== "SALE" && issue.payMode === "CREDIT" && !issue.dueDate ? new Date(`${addDays(nairobiToday(decidedAt), 7)}T12:00:00.000Z`) : issue.dueDate,
      },
    });
    await writeAudit({ userId: user.id, action: "APPROVE", entity: "SpareIssue", entityId: issue.id, summary: `Approved ${issue.kind} for ${issue.plate}`, moneyRecord: true }, tx);
  });
  const { applyApprovedTyreFitments } = await import("@/server/tyres");
  await applyApprovedTyreFitments(user, issue);
}

export async function submitSpareCount(user: Principal, lines: { partId: string; countedQty: string }[]) {
  if (!canReceiveSpares(user)) throw new OfficeError("You cannot submit a stock count", 403);
  const store = await ensureSparesStore();
  const prepared = [];
  for (const line of lines) {
    const counted = Math.round(Number(line.countedQty));
    if (!line.partId || !Number.isFinite(counted) || counted < 0) continue;
    const stock = await prisma.spareStock.findUnique({ where: { storeId_partId: { storeId: store.id, partId: line.partId } } });
    prepared.push({ partId: line.partId, systemQty: stock?.qty ?? 0, countedQty: counted });
  }
  if (!prepared.length) throw new OfficeError("Enter at least one counted quantity");
  const count = await prisma.spareStockCount.create({
    data: { storeId: store.id, countedById: user.id, lines: { create: prepared } },
  });
  await audit(user, "CREATE", "SpareStockCount", count.id, `Stock count submitted with ${prepared.length} parts`);
  return count;
}

export async function decideSpareCount(user: Principal, countId: string, decision: "approve" | "reject") {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can approve a stock adjustment", 403);
  const count = await prisma.spareStockCount.findUnique({ where: { id: countId }, include: { lines: true } });
  if (!count || count.deletedAt || count.status !== "PENDING") throw new OfficeError("That count is no longer waiting");
  if (decision === "reject") {
    await prisma.spareStockCount.update({ where: { id: count.id }, data: { status: "REJECTED", decidedById: user.id, decidedAt: new Date() } });
    await audit(user, "REJECT", "SpareStockCount", count.id, "Rejected stock count");
    return;
  }
  await prisma.$transaction(async (tx) => {
    for (const line of count.lines) {
      await tx.spareStock.upsert({
        where: { storeId_partId: { storeId: count.storeId, partId: line.partId } },
        update: { qty: line.countedQty },
        create: { storeId: count.storeId, partId: line.partId, qty: line.countedQty },
      });
    }
    await tx.spareStockCount.update({ where: { id: count.id }, data: { status: "APPROVED", decidedById: user.id, decidedAt: new Date() } });
    await writeAudit({ userId: user.id, action: "APPROVE", entity: "SpareStockCount", entityId: count.id, summary: "Approved stock count adjustment", moneyRecord: true }, tx);
  });
}

async function spareReceiptStats() {
  const lines = await prisma.spareReceiptLine.findMany({
    where: { receipt: { deletedAt: null } },
    select: { partId: true, qty: true, unitCostKes: true, receipt: { select: { receivedAt: true } } },
    orderBy: { receipt: { receivedAt: "desc" } },
  });
  const receivedQty = new Map<string, number>();
  const latestCost = new Map<string, number>();
  const receiptsByPart = new Map<string, { qty: number; unitCostKes: number; receivedAt: Date }[]>();
  for (const line of lines) {
    receivedQty.set(line.partId, (receivedQty.get(line.partId) || 0) + line.qty);
    if (!latestCost.has(line.partId)) latestCost.set(line.partId, line.unitCostKes);
    const list = receiptsByPart.get(line.partId) || [];
    list.push({ qty: line.qty, unitCostKes: line.unitCostKes, receivedAt: line.receipt.receivedAt });
    receiptsByPart.set(line.partId, list);
  }
  return { receivedQty, latestCost, receiptsByPart };
}

async function sparePartFloorCost(partId: string): Promise<number> {
  const store = await ensureSparesStore();
  const part = await prisma.sparePart.findUnique({
    where: { id: partId },
    include: { stock: { where: { storeId: store.id } } },
  });
  if (!part) return 0;
  const { latestCost, receiptsByPart } = await spareReceiptStats();
  return spareFloorCostKes({
    stockQty: part.stock[0]?.qty ?? 0,
    receipts: receiptsByPart.get(part.id) || [],
    latestReceiptCostKes: latestCost.get(part.id),
    partCostKes: part.costKes,
  });
}

async function assertSparePriceAboveCost(partId: string, priceKes: number) {
  const cost = await sparePartFloorCost(partId);
  if (sparePriceBelowCost(priceKes, cost)) throw new OfficeError(spareBelowCostMessage(cost));
}

async function assertSpareLinesNotBelowCost(lines: { partId: string; code: string; sellPriceKes: number }[]) {
  for (const line of lines) {
    const cost = await sparePartFloorCost(line.partId);
    if (sparePriceBelowCost(line.sellPriceKes, cost)) {
      throw new OfficeError(`${line.code}: ${SPARE_SELL_BELOW_COST}`);
    }
  }
}

export async function proposeSparePrice(user: Principal, partId: string, sellPriceKes: string) {
  if (!canProposeSparePrice(user)) throw new OfficeError("Only a spares clerk or manager can propose a price", 403);
  const price = money(sellPriceKes);
  if (price <= 0) throw new OfficeError("Enter a selling price greater than zero");
  const part = await prisma.sparePart.findUnique({ where: { id: partId } });
  if (!part || part.deletedAt) throw new OfficeError("Part not found", 404);
  await assertSparePriceAboveCost(part.id, price);
  await prisma.sparePart.update({ where: { id: part.id }, data: { pendingSellPriceKes: price, pendingPriceById: user.id, pendingPriceAt: new Date() } });
  await audit(user, "UPDATE", "SparePart", part.id, `Proposed price ${price} for ${part.code}`, { sellPriceKes: part.sellPriceKes }, { pendingSellPriceKes: price });
}

export async function proposeSparePrices(user: Principal, rows: { partId: string; sellPriceKes: string }[]) {
  if (!canProposeSparePrice(user)) throw new OfficeError("Only a spares clerk or manager can propose a price", 403);
  const filled = rows.filter((row) => row.partId && String(row.sellPriceKes || "").trim());
  if (!filled.length) throw new OfficeError("Enter a selling price on at least one part");
  let saved = 0;
  const errors: { partId: string; code: string; message: string }[] = [];
  for (const row of filled) {
    try {
      await proposeSparePrice(user, row.partId, row.sellPriceKes);
      saved += 1;
    } catch (error) {
      const part = await prisma.sparePart.findUnique({ where: { id: row.partId }, select: { code: true } });
      errors.push({
        partId: row.partId,
        code: part?.code || row.partId,
        message: error instanceof OfficeError ? error.message : "Could not save that price",
      });
    }
  }
  return { saved, errors };
}

export async function decideSparePrice(user: Principal, partId: string, decision: "approve" | "reject", editedPrice?: string) {
  if (!canApproveSparePrice(user)) throw new OfficeError("Only the Spares manager or an admin can approve a price", 403);
  const part = await prisma.sparePart.findUnique({ where: { id: partId } });
  if (!part || part.deletedAt || part.pendingSellPriceKes == null) throw new OfficeError("No price is waiting");
  const proposer = part.pendingPriceById ? await prisma.user.findUnique({ where: { id: part.pendingPriceById }, select: { name: true } }) : null;
  const proposedBy = proposer?.name || "a clerk";
  if (decision === "reject") {
    await prisma.sparePart.update({ where: { id: part.id }, data: { pendingSellPriceKes: null, pendingPriceById: null, pendingPriceAt: null } });
    await audit(user, "REJECT", "SparePart", part.id, `Rejected price ${part.pendingSellPriceKes} for ${part.code}, proposed by ${proposedBy}`, { pendingSellPriceKes: part.pendingSellPriceKes, proposedBy }, { sellPriceKes: part.sellPriceKes });
    return;
  }
  const approved = String(editedPrice || "").trim() ? money(editedPrice || "") : part.pendingSellPriceKes;
  if (approved <= 0) throw new OfficeError("Enter a selling price greater than zero");
  await assertSparePriceAboveCost(part.id, approved);
  await prisma.sparePart.update({
    where: { id: part.id },
    data: { sellPriceKes: approved, pendingSellPriceKes: null, pendingPriceById: null, pendingPriceAt: null },
  });
  await audit(user, "APPROVE", "SparePart", part.id, `Approved price ${approved} for ${part.code}, proposed by ${proposedBy}`, { sellPriceKes: part.sellPriceKes, pendingSellPriceKes: part.pendingSellPriceKes, proposedBy }, { sellPriceKes: approved, approvedBy: user.name });
}

export async function decideSparePrices(user: Principal, partIds: string[], decision: "approve" | "reject") {
  if (!canApproveSparePrice(user)) throw new OfficeError("Only the Spares manager or an admin can approve a price", 403);
  const ids = [...new Set(partIds.map((id) => id.trim()).filter(Boolean))];
  if (!ids.length) throw new OfficeError("Select at least one pending price");
  let decided = 0;
  const errors: string[] = [];
  for (const partId of ids) {
    try {
      await decideSparePrice(user, partId, decision);
      decided += 1;
    } catch (error) {
      errors.push(error instanceof OfficeError ? error.message : "Could not decide that price");
    }
  }
  if (!decided && errors.length) throw new OfficeError(errors[0]);
  return { decided, errors };
}

function issueTotal(lines: { qty: number; unitPriceKes: number }[]): number {
  return lines.reduce((sum, line) => sum + line.qty * line.unitPriceKes, 0);
}

async function applyCustomerPayment(customerId: string, amount: number, invoiceId?: string) {
  const open = await prisma.spareIssue.findMany({
    where: {
      customerId,
      deletedAt: null,
      kind: "SALE",
      payMode: "CREDIT",
      invoiceStatus: "INVOICED",
      ...(invoiceId ? { id: invoiceId } : {}),
    },
    include: { lines: true },
    orderBy: { dueDate: "asc" },
  });
  let left = amount;
  for (const invoice of open) {
    if (left <= 0) break;
    const due = Math.max(0, issueTotal(invoice.lines) - invoice.paidKes);
    if (!due) continue;
    const applied = Math.min(due, left);
    await prisma.spareIssue.update({ where: { id: invoice.id }, data: { paidKes: { increment: applied } } });
    left -= applied;
  }
}

export async function listSaleInvoices(user: Principal) {
  if (!canReceiveSpares(user) && !canApproveSpares(user) && !canUseSparesAccounts(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  const rows = await prisma.spareIssue.findMany({
    where: { kind: "SALE", status: "APPROVED", deletedAt: null },
    include: { customer: true, lines: true },
    orderBy: { decidedAt: "desc" },
    take: 40,
  });
  const today = nairobiToday();
  const notes = await spareRepeatNotes(rows.map((row) => row.id));
  return rows.map((row) => {
    const totalKes = issueTotal(row.lines);
    return {
      id: row.id,
      plate: row.plate,
      ownerName: row.ownerName,
      outsideTruck: row.outsideTruck,
      customer: row.customer.name,
      invoiceStatus: row.invoiceStatus,
      payMode: row.payMode,
      invoiceNo: row.invoiceNo,
      totalKes,
      paidKes: row.paidKes,
      dueDate: row.dueDate,
      overdue: spareInvoiceOverdue({ payMode: row.payMode, invoiceStatus: row.invoiceStatus, dueDate: row.dueDate, paidKes: row.paidKes, totalKes }, today),
      repeatNote: notes.get(row.id) || "",
    };
  });
}

async function spareRepeatNotes(issueIds: string[]): Promise<Map<string, string>> {
  const notes = new Map<string, string>();
  if (!issueIds.length) return notes;
  const settings = await readSpareRepeatSettings();
  const history = await spareIssueHistory();
  const issues = await prisma.spareIssue.findMany({ where: { id: { in: issueIds } }, include: { lines: { include: { part: true } } } });
  for (const issue of issues) {
    const earlier = history.filter((row) => {
      const at = row.at instanceof Date ? row.at : new Date(row.at);
      const sold = issue.invoicedAt || issue.decidedAt || issue.createdAt;
      return at.getTime() < sold.getTime();
    });
    for (const line of issue.lines) {
      const match = sparePreviousIssue(earlier, issue.plate, line.partId, issue.createdAt, settings.warningDays, line.part.code);
      if (!match) continue;
      const level = spareRepeatLevel(spareDaysAgo(match.at, issue.createdAt), settings.duplicateDays, settings.warningDays);
      if (level === "warn") notes.set(issue.id, spareSoftRepeatWarning({ plate: issue.plate, previousAt: match.at, invoiceNo: match.invoiceNo, jobCardNo: match.jobCardNo, now: issue.createdAt }));
      if (level === "block") notes.set(issue.id, spareDuplicateWarning({ days: settings.duplicateDays, plate: issue.plate, partCode: line.part.code, previousAt: match.at, invoiceNo: match.invoiceNo, jobCardNo: match.jobCardNo }));
    }
  }
  return notes;
}

export async function saleInvoiceDraft(user: Principal, id: string) {
  if (!canReceiveSpares(user) && !canApproveSpares(user)) throw new OfficeError("You cannot open this sale", 403);
  const issue = await prisma.spareIssue.findUnique({ where: { id }, include: { customer: true, lines: { include: { part: true } } } });
  if (!issue || issue.deletedAt || issue.kind !== "SALE" || issue.status !== "APPROVED") throw new OfficeError("This sale is not approved yet", 404);
  const notes = await spareRepeatNotes([issue.id]);
  return { ...issue, repeatNote: notes.get(issue.id) || "" };
}

export async function chooseSalePayment(user: Principal, input: { issueId: string; payMode: string; mpesaCode?: string; creditTerm?: string; customDate?: string; contactName?: string; contactPhone?: string }) {
  if (!canReceiveSpares(user)) throw new OfficeError("Only the clerk generates the invoice", 403);
  const issue = await prisma.spareIssue.findUnique({ where: { id: input.issueId }, include: { lines: true } });
  if (!issue || issue.deletedAt || issue.kind !== "SALE" || issue.status !== "APPROVED") throw new OfficeError("Approve the sale before the invoice");
  if (issue.invoiceStatus === "INVOICED") throw new OfficeError("This invoice is already issued");
  const saleLines = await prisma.spareIssueLine.findMany({ where: { issueId: issue.id }, include: { part: true } });
  await assertSpareLinesNotBelowCost(saleLines.map((line) => ({
    partId: line.partId,
    code: line.part.code,
    sellPriceKes: line.unitPriceKes || line.part.sellPriceKes,
  })));
  const payMode = input.payMode === "CASH" || input.payMode === "MPESA" || input.payMode === "CREDIT" ? input.payMode : "";
  if (!payMode) throw new OfficeError("Choose CASH, MPESA, or CREDIT");
  const total = issueTotal(issue.lines);
  if (payMode === "CREDIT") {
    let due = "";
    try {
      due = spareDueDate(input.creditTerm || "", nairobiToday(), input.customDate || "");
    } catch (error) {
      throw new OfficeError(error instanceof Error ? error.message : "Choose a credit term");
    }
    const contactName = (input.contactName || issue.contactName || "").trim();
    const contactPhone = (input.contactPhone || issue.contactPhone || "").trim();
    if (issue.outsideTruck) {
      if (!contactName) throw new OfficeError("Enter the contact name for outside-truck credit");
      if (!contactPhone) throw new OfficeError("Enter the contact phone for outside-truck credit");
      if (!due) throw new OfficeError("Enter the credit due date");
    }
    await prisma.spareIssue.update({
      where: { id: issue.id },
      data: {
        payMode: "CREDIT",
        invoiceStatus: "CREDIT_PENDING",
        creditTerm: input.creditTerm || "",
        dueDate: new Date(`${due}T12:00:00.000Z`),
        creditRequestedById: user.id,
        contactName: contactName || issue.contactName,
        contactPhone: contactPhone || issue.contactPhone,
        mpesaCode: null,
      },
    });
    await audit(user, "UPDATE", "SpareIssue", issue.id, `Credit requested for sale ${issue.plate}, due ${due}${issue.outsideTruck ? " · Outside truck, admin approval required" : ""}`);
    return { creditPending: true };
  }
  const invoiceNo = `AYG-${nairobiToday().replace(/-/g, "")}-${issue.id.slice(-4).toUpperCase()}`;
  await prisma.$transaction(async (tx) => {
    await stampSaleCost(tx, issue.id);
    await tx.spareIssue.update({
      where: { id: issue.id },
      data: {
        payMode,
        invoiceStatus: "INVOICED",
        invoiceNo,
        mpesaCode: payMode === "MPESA" ? (input.mpesaCode || "").trim() || null : null,
        paidKes: total,
        invoicedAt: new Date(),
        invoicedById: user.id,
      },
    });
  });
  await audit(user, "UPDATE", "SpareIssue", issue.id, `Invoice ${invoiceNo} ${payMode} for ${issue.plate}`);
  return { creditPending: false };
}

export async function decideSaleCredit(user: Principal, issueId: string, decision: "approve" | "reject", creditTerm?: string, customDate?: string) {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can approve credit", 403);
  const issue = await prisma.spareIssue.findUnique({ where: { id: issueId }, include: { lines: true } });
  if (!issue || issue.deletedAt || issue.invoiceStatus !== "CREDIT_PENDING") throw new OfficeError("No credit is waiting");
  if (issue.outsideTruck && !isAdmin(user) && !isSuperAdmin(user)) throw new OfficeError("Outside truck credit needs Admin approval", 403);
  if (issue.creditRequestedById === user.id) throw new OfficeError("The clerk who asked for credit cannot approve it");
  if (decision === "reject") {
    await prisma.spareIssue.update({ where: { id: issue.id }, data: { invoiceStatus: "AWAITING_PAYMENT", payMode: "UNSET", creditTerm: null, dueDate: null, creditRequestedById: null } });
    await audit(user, "REJECT", "SpareIssue", issue.id, `Rejected credit for ${issue.plate}${issue.outsideTruck ? " · Outside truck" : ""}`);
    return;
  }
  let due = issue.dueDate ? issue.dueDate.toISOString().slice(0, 10) : "";
  if (creditTerm) {
    try {
      due = spareDueDate(creditTerm, nairobiToday(), customDate || "");
    } catch (error) {
      throw new OfficeError(error instanceof Error ? error.message : "Choose a credit term");
    }
  }
  if (!due) throw new OfficeError("Choose a credit term");
  const creditLines = await prisma.spareIssueLine.findMany({ where: { issueId: issue.id }, include: { part: true } });
  await assertSpareLinesNotBelowCost(creditLines.map((line) => ({
    partId: line.partId,
    code: line.part.code,
    sellPriceKes: line.unitPriceKes || line.part.sellPriceKes,
  })));
  const total = issueTotal(issue.lines);
  const invoiceNo = issue.invoiceNo || `AYG-${nairobiToday().replace(/-/g, "")}-${issue.id.slice(-4).toUpperCase()}`;
  await prisma.$transaction(async (tx) => {
    await stampSaleCost(tx, issue.id);
    await tx.spareCustomer.update({ where: { id: issue.customerId }, data: { balanceKes: { increment: total } } });
    await tx.spareIssue.update({
      where: { id: issue.id },
      data: {
        invoiceStatus: "INVOICED",
        invoiceNo,
        creditTerm: creditTerm || issue.creditTerm,
        dueDate: new Date(`${due}T12:00:00.000Z`),
        creditApprovedById: user.id,
        creditApprovedAt: new Date(),
        invoicedAt: new Date(),
        invoicedById: user.id,
      },
    });
    await writeAudit({ userId: user.id, action: "APPROVE", entity: "SpareIssue", entityId: issue.id, summary: `Approved credit for ${issue.plate}, due ${due}${issue.outsideTruck ? " · Outside truck" : ""}`, moneyRecord: true }, tx);
  });
}

export async function listOverdueSpareInvoices(user: Principal) {
  if (!canApproveSpares(user) && !canUseSparesAccounts(user)) throw new OfficeError("Not allowed", 403);
  const today = nairobiToday();
  const rows = await prisma.spareIssue.findMany({
    where: { kind: "SALE", payMode: "CREDIT", invoiceStatus: "INVOICED", deletedAt: null },
    include: { customer: true, lines: true },
    orderBy: { dueDate: "asc" },
  });
  return rows.flatMap((row) => {
    const totalKes = issueTotal(row.lines);
    if (!spareInvoiceOverdue({ payMode: row.payMode, invoiceStatus: row.invoiceStatus, dueDate: row.dueDate, paidKes: row.paidKes, totalKes }, today)) return [];
    return [{ id: row.id, invoiceNo: row.invoiceNo, customer: row.customer.name, plate: row.plate, dueDate: row.dueDate, balanceKes: totalKes - row.paidKes }];
  });
}

export async function listSpareCreditCustomerBalances(user: Principal) {
  if (!canApproveSpares(user) && !canUseSparesAccounts(user)) throw new OfficeError("Only a Spares manager or Accounts can see customer balances", 403);
  const customers = await prisma.spareCustomer.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    select: { id: true, name: true, balanceKes: true },
  });
  return customers;
}

export async function listRecentCreditIssues(user: Principal) {
  if (!canApproveSpares(user) && !canUseSparesAccounts(user)) throw new OfficeError("Only a Spares manager or Accounts can see credit issues", 403);
  const rows = await prisma.spareIssue.findMany({
    where: { kind: "ISSUE", status: "APPROVED", payMode: "CREDIT", deletedAt: null },
    include: { lines: { include: { part: { select: { code: true, name: true } } } } },
    orderBy: { decidedAt: "desc" },
    take: 20,
  });
  return rows.map((row) => ({
    id: row.id,
    at: row.decidedAt || row.createdAt,
    jobCardNo: row.jobCardNo || "—",
    plate: row.plate,
    parts: row.lines.map((line) => `${line.part.code} ${line.part.name} x${line.qty}`).join(", "),
    totalKes: row.lines.reduce((sum, line) => sum + line.qty * (line.unitPriceKes || 0), 0),
    paidKes: row.paidKes,
    payMode: row.payMode,
    invoiceStatus: row.invoiceStatus,
    status: row.status,
    kind: row.kind,
  }));
}

export async function listPendingSaleCredit(user: Principal) {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can approve credit", 403);
  const rows = await prisma.spareIssue.findMany({
    where: { kind: "SALE", invoiceStatus: "CREDIT_PENDING", deletedAt: null },
    include: { customer: true, lines: { include: { part: true } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((row) => ({
    id: row.id,
    plate: row.plate,
    customer: row.customer.name,
    creditTerm: row.creditTerm,
    dueDate: row.dueDate,
    ownerName: row.ownerName,
    outsideTruck: row.outsideTruck,
    contactName: row.contactName,
    contactPhone: row.contactPhone,
    totalKes: issueTotal(row.lines),
    lines: row.lines.map((line) => `${line.part.code} x${line.qty}`).join(", "),
  }));
}

export async function recordSparePayment(user: Principal, input: { customerId?: string; supplierId?: string; invoiceId?: string; amountKes: string; method: string; reference?: string }) {
  if (!canUseSparesAccounts(user)) throw new OfficeError("Only Accounts, a Spares manager, or an admin can record a payment", 403);
  const amount = money(input.amountKes);
  if (amount <= 0) throw new OfficeError("Enter a payment amount");
  const method = input.method === "MPESA" || input.method === "BANK" ? input.method : "CASH";
  if (input.customerId) {
    const customer = await prisma.spareCustomer.findUnique({ where: { id: input.customerId } });
    if (!customer || customer.deletedAt) throw new OfficeError("Choose a customer");
    await prisma.spareCustomer.update({ where: { id: customer.id }, data: { balanceKes: { decrement: amount } } });
    await applyCustomerPayment(customer.id, amount, input.invoiceId);
    const payment = await prisma.sparePayment.create({ data: { customerId: customer.id, amountKes: amount, method, reference: (input.reference || "").trim() || null, recordedById: user.id } });
    await audit(user, "CREATE", "SparePayment", payment.id, `Customer payment ${amount} from ${customer.name}`);
    return;
  }
  if (input.supplierId) {
    const supplier = await prisma.spareSupplier.findUnique({ where: { id: input.supplierId } });
    if (!supplier || supplier.deletedAt) throw new OfficeError("Choose a supplier");
    await prisma.spareSupplier.update({ where: { id: supplier.id }, data: { balanceKes: { decrement: amount } } });
    const payment = await prisma.sparePayment.create({ data: { supplierId: supplier.id, amountKes: amount, method, reference: (input.reference || "").trim() || null, recordedById: user.id } });
    await audit(user, "CREATE", "SparePayment", payment.id, `Supplier payment ${amount} to ${supplier.name}`);
    return;
  }
  throw new OfficeError("Choose a customer or a supplier");
}

export async function addSpareCustomer(user: Principal, name: string, phone?: string) {
  if (!canReceiveSpares(user) && !canUseSparesAccounts(user)) throw new OfficeError("You cannot add a customer", 403);
  const clean = name.trim();
  if (!clean) throw new OfficeError("Enter the customer name");
  const customer = await prisma.spareCustomer.create({ data: { name: clean, phone: (phone || "").trim() || null } });
  await audit(user, "CREATE", "SpareCustomer", customer.id, `Added customer ${customer.name}`);
  return customer;
}

export async function sparesAccounts(user: Principal) {
  if (!canUseSparesAccounts(user)) throw new OfficeError("Accounts access is required", 403);
  const [customers, suppliers, receipts, payments] = await Promise.all([
    prisma.spareCustomer.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" } }),
    prisma.spareSupplier.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" } }),
    prisma.spareReceipt.findMany({ where: { deletedAt: null }, include: { order: { include: { supplier: true } }, lines: true }, orderBy: { receivedAt: "desc" }, take: 30 }),
    prisma.sparePayment.findMany({ where: { deletedAt: null }, orderBy: { recordedAt: "desc" }, take: 40 }),
  ]);
  const today = new Date();
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  const todays = payments.filter((row) => row.recordedAt >= start);
  const cashIssues = await prisma.spareIssue.findMany({
    where: { status: "APPROVED", deletedAt: null, payMode: { in: ["CASH", "MPESA"] }, decidedAt: { gte: start } },
    include: { lines: true },
  });
  const cash = cashIssues.filter((row) => row.payMode === "CASH" && row.kind !== "RETURN").reduce((sum, row) => sum + row.lines.reduce((lineSum, line) => lineSum + line.qty * line.unitPriceKes, 0), 0)
    + todays.filter((row) => row.method === "CASH" && row.customerId).reduce((sum, row) => sum + row.amountKes, 0);
  const mpesa = cashIssues.filter((row) => row.payMode === "MPESA" && row.kind !== "RETURN").reduce((sum, row) => sum + row.lines.reduce((lineSum, line) => lineSum + line.qty * line.unitPriceKes, 0), 0)
    + todays.filter((row) => row.method === "MPESA" && row.customerId).reduce((sum, row) => sum + row.amountKes, 0);
  return {
    customers,
    suppliers,
    receipts: receipts.map((row) => ({
      id: row.id,
      invoiceNumber: row.invoiceNumber,
      supplier: row.order.supplier.name,
      receivedAt: row.receivedAt,
      amountKes: row.lines.reduce((sum, line) => sum + line.qty * line.unitCostKes, 0),
      hasPhoto: Boolean(row.invoiceBytes),
    })),
    payments: payments.map((row) => ({
      id: row.id,
      amountKes: row.amountKes,
      method: row.method,
      recordedAt: row.recordedAt,
    })),
    cashToday: cash,
    mpesaToday: mpesa,
  };
}

export async function sparesReports(user: Principal) {
  if (!canSeeSpares(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  const seeCost = canSeeSpareCost(user) || canUseSparesAccounts(user);
  const seeProfit = canSeeSpareProfit(user);
  const issues = await prisma.spareIssue.findMany({
    where: { status: "APPROVED", deletedAt: null },
    include: { lines: { include: { part: true } }, customer: true },
  });
  const trucks = new Map<string, { plate: string; spendKes: number; costKes: number }>();
  const parts = new Map<string, { code: string; name: string; qty: number; salesKes: number; costKes: number }>();
  const spendByFits = { primeMoverKes: 0, trailerKes: 0, bothKes: 0 };
  for (const issue of issues) {
    const sign = issue.kind === "RETURN" ? -1 : 1;
    const truck = trucks.get(issue.plate) || { plate: issue.plate, spendKes: 0, costKes: 0 };
    for (const line of issue.lines) {
      truck.spendKes += sign * line.qty * line.unitPriceKes;
      truck.costKes += sign * line.qty * line.unitCostKes;
      const spend = sign * line.qty * line.unitPriceKes;
      if (line.part.fits === "PRIME_MOVER") spendByFits.primeMoverKes += spend;
      else if (line.part.fits === "TRAILER") spendByFits.trailerKes += spend;
      else spendByFits.bothKes += spend;
      const part = parts.get(line.partId) || { code: line.part.code, name: line.part.name, qty: 0, salesKes: 0, costKes: 0 };
      part.qty += sign * line.qty;
      part.salesKes += sign * line.qty * line.unitPriceKes;
      part.costKes += sign * line.qty * line.unitCostKes;
      parts.set(line.partId, part);
    }
    trucks.set(issue.plate, truck);
  }
  const store = await ensureSparesStore();
  const stock = await prisma.sparePart.findMany({ where: { deletedAt: null }, include: { stock: { where: { storeId: store.id } } }, orderBy: { code: "asc" } });
  const { receivedQty } = await spareReceiptStats();
  const stockValue = stock.reduce((sum, part) => sum + (part.stock[0]?.qty ?? 0) * part.costKes, 0);
  const monthStart = `${nairobiToday().slice(0, 7)}-01`;
  const monthIssues = issues.filter((issue) => spareDateInRange(spareSoldAt(issue), monthStart, nairobiToday()));
  const profitByPart = new Map<string, { code: string; name: string; profitKes: number }>();
  for (const issue of monthIssues) {
    const sign = issue.kind === "RETURN" ? -1 : 1;
    for (const line of issue.lines) {
      const row = profitByPart.get(line.partId) || { code: line.part.code, name: line.part.name, profitKes: 0 };
      row.profitKes += sign * line.qty * (line.unitPriceKes - line.unitCostKes);
      profitByPart.set(line.partId, row);
    }
  }
  return {
    seeCost,
    seeProfit,
    topTrucks: [...trucks.values()].sort((a, b) => b.spendKes - a.spendKes).slice(0, 20).map((row) => ({
      plate: row.plate,
      spendKes: row.spendKes,
      ...(seeCost ? { costKes: row.costKes } : {}),
    })),
    topParts: [...parts.values()].sort((a, b) => b.qty - a.qty).slice(0, 20).map((row) => ({
      code: row.code,
      name: row.name,
      qty: row.qty,
      ...(seeCost ? { costKes: row.costKes } : {}),
    })),
    lowStock: stock.filter((part) => spareIsLowStock({
      qty: part.stock[0]?.qty ?? 0,
      reorderLevel: part.reorderLevel,
      receivedQty: receivedQty.get(part.id) || 0,
    })).map((part) => ({
      code: part.code,
      name: part.name,
      qty: part.stock[0]?.qty ?? 0,
      reorderLevel: part.reorderLevel,
    })),
    notYetStocked: stock.filter((part) => spareNotYetStocked(receivedQty.get(part.id) || 0)).length,
    seeStockValue: canSeeSpareStockValue(user),
    stockValueKes: canSeeSpareStockValue(user) ? stockValue : null,
    profit: seeProfit ? [...profitByPart.values()].sort((a, b) => b.profitKes - a.profitKes) : [],
    spendByFits,
  };
}

export async function spareStatement(user: Principal, customerId: string) {
  if (!canSeeSpares(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  const customer = await prisma.spareCustomer.findUnique({ where: { id: customerId } });
  if (!customer || customer.deletedAt) throw new OfficeError("Customer not found", 404);
  const issues = await prisma.spareIssue.findMany({
    where: { customerId, status: "APPROVED", deletedAt: null },
    include: { lines: { include: { part: true } } },
    orderBy: { decidedAt: "asc" },
  });
  const payments = await prisma.sparePayment.findMany({ where: { customerId, deletedAt: null }, orderBy: { recordedAt: "asc" } });
  const rows = [
    ...issues.map((issue) => {
      const amount = issue.lines.reduce((sum, line) => sum + line.qty * line.unitPriceKes, 0);
      const creditSale = issue.payMode === "CREDIT" && (issue.kind !== "SALE" || issue.invoiceStatus === "INVOICED");
      const totalKes = issue.lines.reduce((sum, line) => sum + line.qty * line.unitPriceKes, 0);
      const overdue = spareInvoiceOverdue({ payMode: issue.payMode, invoiceStatus: issue.invoiceStatus, dueDate: issue.dueDate, paidKes: issue.paidKes, totalKes }, nairobiToday());
      const due = issue.dueDate ? ` · due ${issue.dueDate.toISOString().slice(0, 10)}` : "";
      return {
        at: issue.invoicedAt || issue.decidedAt || issue.createdAt,
        ref: issue.invoiceNo || issue.jobCardNo || issue.plate,
        detail: `${issue.kind} ${issue.plate} · ${issue.lines.map((line) => `${line.part.code} x${line.qty}`).join(", ")}${due}${overdue ? " · OVERDUE" : ""}`,
        debit: creditSale && issue.kind !== "RETURN" ? amount : 0,
        credit: creditSale && issue.kind === "RETURN" ? amount : 0,
        overdue,
      };
    }),
    ...payments.map((payment) => ({
      at: payment.recordedAt,
      ref: payment.reference || payment.method,
      detail: `Payment ${payment.method}`,
      debit: 0,
      credit: payment.amountKes,
    })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  let balance = 0;
  return {
    customer,
    rows: rows.map((row) => {
      balance += row.debit - row.credit;
      return { ...row, balance };
    }),
    balanceKes: customer.balanceKes,
  };
}

export async function listSpareApprovals(user: Principal) {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can approve", 403);
  const seeCost = canSeeSpareCost(user);
  const settings = await readSpareRepeatSettings();
  const days = settings.duplicateDays;
  const history = await spareIssueHistory();
  const [issues, counts] = await Promise.all([
    prisma.spareIssue.findMany({ where: { status: "PENDING", deletedAt: null }, include: { customer: true, lines: { include: { part: true, tyres: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.spareStockCount.findMany({ where: { status: "PENDING", deletedAt: null }, include: { lines: { include: { part: true } } }, orderBy: { createdAt: "asc" } }),
  ]);
  return {
    duplicateDays: days,
    warningDays: settings.warningDays,
    issues: issues.map((issue) => {
      const previous = issue.lines.flatMap((line) => {
        const match = sparePreviousIssue(history, issue.plate, line.partId, new Date(), settings.warningDays, line.part.code);
        if (!match) return [];
        const level = spareRepeatLevel(spareDaysAgo(match.at), settings.duplicateDays, settings.warningDays);
        return level ? [{ partCode: line.part.code, at: match.at, invoiceNo: match.invoiceNo || null, jobCardNo: match.jobCardNo || null, level }] : [];
      });
      const blocked = previous.find((row) => row.level === "block");
      const warned = previous.find((row) => row.level === "warn");
      return {
      id: issue.id,
      kind: issue.kind,
      plate: issue.plate,
      ownerName: issue.ownerName,
      outsideTruck: issue.outsideTruck,
      contactName: issue.contactName,
      contactPhone: issue.contactPhone,
      customer: issue.customer.name,
      jobCardNo: issue.jobCardNo,
      jobCardId: issue.jobCardId,
      oldPartReady: !issue.jobCardId || issue.lines.every((line) => line.oldPartReturned || (line.noOldPart && line.noOldPartApproved)),
      payMode: issue.payMode,
      duplicateHold: issue.duplicateHold || Boolean(blocked),
      tyreSerialHold: issue.tyreSerialHold,
      tyreSerialWarning: issue.tyreSerialWarning || "",
      duplicateWarning: blocked ? spareDuplicateWarning({ days, plate: issue.plate, partCode: blocked.partCode, previousAt: blocked.at, invoiceNo: blocked.invoiceNo, jobCardNo: blocked.jobCardNo }) : "",
      softWarning: !blocked && warned ? spareSoftRepeatWarning({ plate: issue.plate, previousAt: warned.at, invoiceNo: warned.invoiceNo, jobCardNo: warned.jobCardNo }) : "",
      previous,
      lines: issue.lines.map((line) => ({
        code: line.part.code,
        name: line.part.name,
        qty: line.qty,
        sellPriceKes: line.part.sellPriceKes,
        tyres: line.tyres.map((tyre) => `${tyre.serial} · ${tyre.position} · ${tyre.condition}`),
        ...(seeCost ? { costKes: line.part.costKes } : {}),
      })),
    };
    }),
    counts: counts.map((count) => ({
      id: count.id,
      lines: count.lines.map((line) => ({ code: line.part.code, name: line.part.name, systemQty: line.systemQty, countedQty: line.countedQty, gap: line.countedQty - line.systemQty })),
    })),
  };
}


export async function countSparePartsNeedingPrice(): Promise<number> {
  const { receivedQty } = await spareReceiptStats();
  const parts = await prisma.sparePart.findMany({
    where: { active: true, deletedAt: null },
    select: { id: true, sellPriceKes: true, pendingSellPriceKes: true },
  });
  return parts.filter((part) => spareNeedsSellingPrice({
    receivedQty: receivedQty.get(part.id) || 0,
    sellPriceKes: part.sellPriceKes,
    pendingSellPriceKes: part.pendingSellPriceKes,
  })).length;
}

export async function listSparePrices(user: Principal) {
  if (!canProposeSparePrice(user) && !canApproveSparePrice(user)) throw new OfficeError("Price changes are for spares clerks, the Spares manager and admin", 403);
  const seeCost = canSeeSpareCost(user) || canApproveSparePrice(user);
  const seeProfit = canSeeSpareProfit(user);
  const store = await ensureSparesStore();
  const { receivedQty, latestCost, receiptsByPart } = await spareReceiptStats();
  const parts = await prisma.sparePart.findMany({
    where: { active: true, deletedAt: null },
    include: { stock: { where: { storeId: store.id } } },
    orderBy: { name: "asc" },
  });
  return parts.map((part) => {
    const latestReceiptCostKes = latestCost.get(part.id) ?? part.costKes;
    const qtyOnHand = part.stock[0]?.qty ?? 0;
    const received = receivedQty.get(part.id) || 0;
    const floorCostKes = spareFloorCostKes({
      stockQty: qtyOnHand,
      receipts: receiptsByPart.get(part.id) || [],
      latestReceiptCostKes,
      partCostKes: part.costKes,
    });
    return {
      id: part.id,
      code: part.code,
      name: part.name,
      unit: part.unit,
      qty: qtyOnHand,
      receivedQty: received,
      sellPriceKes: part.sellPriceKes,
      pendingSellPriceKes: part.pendingSellPriceKes,
      needsSellingPrice: spareNeedsSellingPrice({
        receivedQty: received,
        sellPriceKes: part.sellPriceKes,
        pendingSellPriceKes: part.pendingSellPriceKes,
      }),
      floorCostKes,
      latestReceiptCostKes: seeCost ? latestReceiptCostKes : undefined,
      ...(seeCost ? { costKes: part.costKes, latestReceiptCostKes } : {}),
      ...((seeProfit || canApproveSparePrice(user)) ? {
        marginKes: spareMarginKes(part.sellPriceKes, part.costKes),
        pendingMarginKes: part.pendingSellPriceKes != null ? spareMarginKes(part.pendingSellPriceKes, floorCostKes) : null,
        pendingMarginPercent: part.pendingSellPriceKes != null ? spareGrossMarginPercent(part.pendingSellPriceKes, floorCostKes) : null,
      } : {}),
    };
  });
}

export async function spareLookups() {
  const store = await ensureSparesStore();
  const [customers, trucks, parts] = await Promise.all([
    prisma.spareCustomer.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" } }),
    prisma.truck.findMany({ select: { id: true, registration: true, ownerName: true, truckCompany: true, transporterName: true }, orderBy: { registration: "asc" }, take: 300 }),
    prisma.sparePart.findMany({ where: { active: true, deletedAt: null }, include: { stock: { where: { storeId: store.id } } }, orderBy: { code: "asc" } }),
  ]);
  return {
    customers,
    trucks: trucks.map((truck) => ({
      id: truck.id,
      registration: truck.registration,
      ownerName: truck.ownerName || truck.truckCompany || truck.transporterName || "",
    })),
    categories: await (await import("@/server/spares-catalog")).listSpareCatalog(),
    parts: parts.map((part) => ({ id: part.id, code: part.code, name: part.name, category: part.category, partType: part.partType, qty: part.stock[0]?.qty ?? 0, sellPriceKes: part.sellPriceKes, hasApprovedPrice: spareHasApprovedPrice(part.sellPriceKes), unit: part.unit })),
    jobCards: await prisma.spareJobCard.findMany({ where: { status: "OPEN", deletedAt: null }, select: { id: true, number: true, truckId: true, plate: true }, orderBy: { openedAt: "desc" } }),
  };
}

export async function spareReceiptPhoto(user: Principal, id: string) {
  if (!canUseSparesAccounts(user) && !canApproveSpares(user)) throw new OfficeError("Not allowed", 403);
  const receipt = await prisma.spareReceipt.findUnique({ where: { id } });
  if (!receipt || receipt.deletedAt || !receipt.invoiceBytes) throw new OfficeError("No invoice photo", 404);
  return receipt;
}

export async function sparePendingInvoice(user: Principal, id: string) {
  const { canShareSparePendingInvoice } = await import("@/lib/permissions");
  const { sparePendingUnpaid } = await import("@/lib/spares");
  if (!canShareSparePendingInvoice(user)) throw new OfficeError("Only a Spares manager or admin can open a pending invoice", 403);
  const issue = await prisma.spareIssue.findUnique({ where: { id }, include: { customer: true, lines: { include: { part: true } } } });
  if (!issue || issue.deletedAt) throw new OfficeError("That invoice was not found", 404);
  const totalKes = issueTotal(issue.lines);
  if (!sparePendingUnpaid({ kind: issue.kind, status: issue.status, payMode: issue.payMode, invoiceStatus: issue.invoiceStatus, paidKes: issue.paidKes, totalKes })) {
    throw new OfficeError("This invoice is not pending unpaid", 404);
  }
  return { ...issue, totalKes, balanceKes: Math.max(0, totalKes - issue.paidKes) };
}

export async function spareIssueReceipt(user: Principal, id: string) {
  if (!canSeeSpares(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  const issue = await prisma.spareIssue.findUnique({ where: { id }, include: { customer: true, lines: { include: { part: true } }, store: true } });
  if (!issue || issue.deletedAt || issue.status !== "APPROVED") throw new OfficeError("Receipt is ready after approval", 404);
  if (issue.kind === "SALE" && issue.invoiceStatus !== "INVOICED") throw new OfficeError("Generate the invoice after payment or credit approval", 404);
  return issue;
}

type SummaryLine = { partId: string; qty: number; unitCostKes: number; unitPriceKes: number; part: { code: string; name: string } };
type SummaryIssue = {
  kind: string;
  status: string;
  payMode: string;
  invoiceStatus: string;
  invoicedAt: Date | null;
  decidedAt: Date | null;
  dueDate: Date | null;
  paidKes: number;
  invoiceNo: string | null;
  plate: string;
  customer: { name: string };
  lines: SummaryLine[];
};

function lineSales(lines: { qty: number; unitPriceKes: number }[]): number {
  return lines.reduce((sum, line) => sum + line.qty * line.unitPriceKes, 0);
}

function lineCost(lines: { qty: number; unitCostKes: number }[]): number {
  return lines.reduce((sum, line) => sum + line.qty * line.unitCostKes, 0);
}

function emptyMonth(month: string) {
  return { month, salesKes: 0, costKes: 0, profitKes: 0, purchasesKes: 0, cashKes: 0, mpesaKes: 0, creditKes: 0 };
}

export async function sparesSummary(user: Principal, query: { period?: string; from?: string; to?: string } = {}) {
  if (!canSeeSparesSummary(user)) throw new OfficeError("The Summary dashboard is not on your account", 403);
  const today = nairobiToday();
  const period = sparePeriodRange({ ...query, today });
  const seeCost = canSeeSpareSummaryCost(user);
  const seeStockValue = canSeeSpareStockValue(user);
  const seeProfit = canSeeSpareProfit(user);
  const seePurchases = seeCost;
  const store = await ensureSparesStore();
  const [issues, receipts, parts, counts] = await Promise.all([
    prisma.spareIssue.findMany({
      where: { status: "APPROVED", deletedAt: null },
      include: { lines: { include: { part: true } }, customer: true },
    }),
    prisma.spareReceipt.findMany({ where: { deletedAt: null }, include: { lines: true, order: { include: { supplier: true } } } }),
    prisma.sparePart.findMany({ where: { active: true, deletedAt: null }, include: { stock: { where: { storeId: store.id } } }, orderBy: { code: "asc" } }),
    prisma.spareStockCount.findMany({ where: { status: "APPROVED", deletedAt: null }, include: { lines: true } }),
  ]);

  const months = spareLastTwelveMonths(today).map(emptyMonth);
  const monthMap = new Map(months.map((row) => [row.month, row]));
  const pay = { cashKes: 0, mpesaKes: 0, creditKes: 0 };
  const partsSales = new Map<string, { code: string; name: string; qty: number; salesKes: number; profitKes: number }>();
  let salesKes = 0;
  let costKes = 0;

  const soldIssues = issues as SummaryIssue[];
  for (const issue of soldIssues) {
    const soldAt = spareSoldAt(issue);
    if (!soldAt) continue;
    const sign = issue.kind === "RETURN" ? -1 : 1;
    const sale = sign * lineSales(issue.lines);
    const cost = sign * lineCost(issue.lines);
    const month = spareMonthKey(soldAt);
    const bucket = month ? monthMap.get(month) : undefined;
    if (bucket) {
      bucket.salesKes += sale;
      bucket.costKes += cost;
      bucket.profitKes += sale - cost;
      if (issue.kind !== "RETURN") {
        if (issue.payMode === "CASH") bucket.cashKes += sale;
        else if (issue.payMode === "MPESA") bucket.mpesaKes += sale;
        else bucket.creditKes += sale;
      }
    }
    if (!spareDateInRange(soldAt, period.from, period.to)) continue;
    salesKes += sale;
    costKes += cost;
    if (issue.kind !== "RETURN") {
      if (issue.payMode === "CASH") pay.cashKes += sale;
      else if (issue.payMode === "MPESA") pay.mpesaKes += sale;
      else pay.creditKes += sale;
    }
    for (const line of issue.lines) {
      const row = partsSales.get(line.partId) || { code: line.part.code, name: line.part.name, qty: 0, salesKes: 0, profitKes: 0 };
      row.qty += sign * line.qty;
      row.salesKes += sign * line.qty * line.unitPriceKes;
      row.profitKes += sign * line.qty * (line.unitPriceKes - line.unitCostKes);
      partsSales.set(line.partId, row);
    }
  }

  let purchasesKes = 0;
  const purchaseRows: { receivedAt: Date; supplier: string; invoiceNumber: string; amountKes: number }[] = [];
  for (const receipt of receipts) {
    const amount = receipt.lines.reduce((sum, line) => sum + line.qty * line.unitCostKes, 0);
    const month = spareMonthKey(receipt.receivedAt);
    const bucket = month ? monthMap.get(month) : undefined;
    if (bucket) bucket.purchasesKes += amount;
    if (!spareDateInRange(receipt.receivedAt, period.from, period.to)) continue;
    purchasesKes += amount;
    purchaseRows.push({ receivedAt: receipt.receivedAt, supplier: receipt.order.supplier.name, invoiceNumber: receipt.invoiceNumber, amountKes: amount });
  }

  const lastSold = new Map<string, string>();
  for (const issue of soldIssues) {
    const soldAt = spareSoldAt(issue);
    if (!soldAt || issue.kind === "RETURN") continue;
    const day = nairobiToday(soldAt);
    for (const line of issue.lines) {
      const prev = lastSold.get(line.partId);
      if (!prev || day > prev) lastSold.set(line.partId, day);
    }
  }

  const stockAtEnd = parts.map((part) => {
    let qtyOnHand = part.stock[0]?.qty ?? 0;
    const later: { at: Date; apply: () => void }[] = [];
    for (const receipt of receipts) {
      if (nairobiToday(receipt.receivedAt) <= period.to) continue;
      const lineQty = receipt.lines.filter((line) => line.partId === part.id).reduce((sum, line) => sum + line.qty, 0);
      if (lineQty) later.push({ at: receipt.receivedAt, apply: () => { qtyOnHand -= lineQty; } });
    }
    for (const issue of soldIssues) {
      if (!issue.decidedAt || nairobiToday(issue.decidedAt) <= period.to) continue;
      const lineQty = issue.lines.filter((line) => line.partId === part.id).reduce((sum, line) => sum + line.qty, 0);
      if (!lineQty) continue;
      later.push({
        at: issue.decidedAt,
        apply: () => { qtyOnHand += issue.kind === "RETURN" ? -lineQty : lineQty; },
      });
    }
    for (const count of counts) {
      if (!count.decidedAt || nairobiToday(count.decidedAt) <= period.to) continue;
      const line = count.lines.find((item) => item.partId === part.id);
      if (!line) continue;
      later.push({ at: count.decidedAt, apply: () => { qtyOnHand = line.systemQty; } });
    }
    later.sort((a, b) => b.at.getTime() - a.at.getTime());
    for (const event of later) event.apply();
    const receiptsToEnd = receipts
      .filter((receipt) => nairobiToday(receipt.receivedAt) <= period.to)
      .flatMap((receipt) => receipt.lines.filter((line) => line.partId === part.id).map((line) => ({ qty: line.qty, unitCostKes: line.unitCostKes })));
    let histQty = 0;
    let histCost = part.costKes;
    for (const line of receiptsToEnd) {
      histCost = histQty + line.qty <= 0 ? line.unitCostKes : Math.round((histQty * histCost + line.qty * line.unitCostKes) / (histQty + line.qty));
      histQty += line.qty;
    }
    const unitCost = receiptsToEnd.length ? histCost : part.costKes;
    return { code: part.code, name: part.name, qty: Math.max(0, qtyOnHand), unitCostKes: unitCost, valueKes: Math.max(0, qtyOnHand) * unitCost };
  });
  const stockValueKes = stockAtEnd.reduce((sum, row) => sum + row.valueKes, 0);

  const aging = { notDue: 0, d1to7: 0, d8to30: 0, d30plus: 0 };
  const agingRows: { invoiceNo: string; customer: string; dueDate: string; balanceKes: number; bucket: string }[] = [];
  for (const issue of soldIssues) {
    if (issue.payMode !== "CREDIT" || issue.kind === "RETURN") continue;
    if (issue.kind === "SALE" && issue.invoiceStatus !== "INVOICED") continue;
    const total = lineSales(issue.lines);
    const balance = total - issue.paidKes;
    if (balance <= 0) continue;
    const due = issue.dueDate ? issue.dueDate.toISOString().slice(0, 10) : nairobiToday(spareSoldAt(issue) || new Date());
    const bucket = spareCreditAgingBucket(due, today);
    aging[bucket] += balance;
    agingRows.push({ invoiceNo: issue.invoiceNo || issue.plate, customer: issue.customer.name, dueDate: due, balanceKes: balance, bucket });
  }

  const slowMoving = parts.flatMap((part) => {
    const qtyOnHand = part.stock[0]?.qty ?? 0;
    const sold = lastSold.get(part.id) || null;
    if (!spareIsSlowMoving(sold, today, qtyOnHand)) return [];
    return [{ code: part.code, name: part.name, qty: qtyOnHand, lastSold: sold, ...(seeCost ? { costKes: part.costKes } : {}) }];
  });

  const topBySales = [...partsSales.values()].sort((a, b) => b.salesKes - a.salesKes).slice(0, 10);
  const topByQty = [...partsSales.values()].sort((a, b) => b.qty - a.qty || b.salesKes - a.salesKes).slice(0, 10);
  const profitKes = salesKes - costKes;

  return {
    period,
    seeCost,
    seeStockValue,
    seeProfit,
    seePurchases,
    salesKes,
    ...(seeCost ? { costKes, purchasesKes } : {}),
    ...(seeProfit ? { profitKes, marginPct: spareMarginPct(salesKes, profitKes) } : {}),
    ...(seeStockValue ? { stockValueKes } : {}),
    payments: pay,
    months: months.map((row) => ({
      month: row.month,
      salesKes: row.salesKes,
      ...(seeCost ? { costKes: row.costKes, purchasesKes: row.purchasesKes } : {}),
      ...(seeProfit ? { profitKes: row.profitKes, marginPct: spareMarginPct(row.salesKes, row.profitKes) } : {}),
      cashKes: row.cashKes,
      mpesaKes: row.mpesaKes,
      creditKes: row.creditKes,
    })),
    purchases: seePurchases ? purchaseRows : [],
    aging,
    agingRows,
    slowMoving,
    topBySales: topBySales.map((row) => ({
      code: row.code,
      name: row.name,
      qty: row.qty,
      salesKes: row.salesKes,
      ...(seeProfit ? { profitKes: row.profitKes } : {}),
    })),
    topByQty: topByQty.map((row) => ({
      code: row.code,
      name: row.name,
      qty: row.qty,
      salesKes: row.salesKes,
    })),
    topByProfit: seeProfit ? [...partsSales.values()].sort((a, b) => b.profitKes - a.profitKes).slice(0, 10) : [],
  };
}

export type SparesSummary = Awaited<ReturnType<typeof sparesSummary>>;

export async function spareFrequentRepeats(user: Principal, query: { from?: string; to?: string } = {}) {
  if (!canSeeSparesSummary(user)) throw new OfficeError("Frequent repeats is not on your account", 403);
  const settings = await readSpareRepeatSettings();
  const today = nairobiToday();
  const to = /^\d{4}-\d{2}-\d{2}$/.test(query.to || "") ? String(query.to) : today;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(query.from || "") ? String(query.from) : addDays(to, -(settings.warningDays - 1));
  const start = from <= to ? from : to;
  const end = from <= to ? to : from;
  const issues = await prisma.spareIssue.findMany({
    where: { status: "APPROVED", deletedAt: null, kind: { in: ["ISSUE", "SALE"] } },
    include: { lines: { include: { part: true } } },
    orderBy: { createdAt: "asc" },
  });
  const groups = new Map<string, { plate: string; code: string; name: string; dates: string[]; invoices: string[]; jobs: string[] }>();
  for (const issue of issues) {
    const sold = issue.invoicedAt || issue.decidedAt || issue.createdAt;
    const day = nairobiToday(sold);
    if (day < start || day > end) continue;
    if (issue.kind === "SALE" && issue.invoiceStatus !== "INVOICED") continue;
    for (const line of issue.lines) {
      const key = `${issue.plate}|${line.part.code}`;
      const row = groups.get(key) || { plate: issue.plate, code: line.part.code, name: line.part.name, dates: [], invoices: [], jobs: [] };
      row.dates.push(day);
      row.invoices.push(issue.invoiceNo || "—");
      row.jobs.push(issue.jobCardNo || "—");
      groups.set(key, row);
    }
  }
  const rows = [...groups.values()].flatMap((row) => {
    if (row.dates.length < 2) return [];
    const order = row.dates.map((day, index) => ({ day, invoice: row.invoices[index], job: row.jobs[index] })).sort((a, b) => a.day.localeCompare(b.day));
    let shortest = Number.POSITIVE_INFINITY;
    for (let i = 1; i < order.length; i += 1) {
      const gap = Math.round((Date.parse(`${order[i].day}T00:00:00.000Z`) - Date.parse(`${order[i - 1].day}T00:00:00.000Z`)) / 86_400_000);
      shortest = Math.min(shortest, Math.max(0, gap));
    }
    const last = order[order.length - 1];
    return [{
      plate: row.plate,
      code: row.code,
      name: row.name,
      count: row.dates.length,
      shortestDays: Number.isFinite(shortest) ? shortest : 0,
      lastDate: last.day,
      invoiceNo: last.invoice,
      jobCardNo: last.job,
    }];
  }).sort((a, b) => b.count - a.count || a.shortestDays - b.shortestDays || a.plate.localeCompare(b.plate));
  return { from: start, to: end, warningDays: settings.warningDays, rows };
}

export type SpareFrequentRepeats = Awaited<ReturnType<typeof spareFrequentRepeats>>;

