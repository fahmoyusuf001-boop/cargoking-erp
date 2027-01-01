import { writeAudit } from "@/lib/audit";
import { isSuperAdmin } from "@/lib/account-guards";
import {
  canApproveSparePrice,
  canApproveSpares,
  canProposeSparePrice,
  canReceiveSpares,
  canSeeSpareCost,
  canSeeSpareProfit,
  canSeeSpareStockValue,
  canSeeSpares,
  canUseSparesAccounts,
  isAdmin,
  type Principal,
} from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  nextSpareCode,
  normalizeSparePlate,
  SPARE_CATEGORIES,
  spareDueDate,
  spareInvoiceOverdue,
  spareIssueIsDuplicate,
  SPARES_STORE_LOCATION,
  SPARES_STORE_NAME,
  weightedSpareCost,
} from "@/lib/spares";
import { nairobiToday } from "@/lib/dates";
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

async function audit(user: Principal, action: string, entity: string, entityId: string, summary: string, before?: unknown, after?: unknown) {
  await writeAudit({ userId: user.id, action, entity, entityId, summary, before, after, moneyRecord: true });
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
  const needle = query.trim().toLowerCase();
  const parts = await prisma.sparePart.findMany({
    where: { active: true },
    include: { stock: { where: { storeId: store.id } } },
    orderBy: { code: "asc" },
  });
  const visible = parts.filter((part) => !needle || `${part.code} ${part.name} ${part.category}`.toLowerCase().includes(needle));
  const pendingIssues = canApproveSpares(user) ? await prisma.spareIssue.count({ where: { status: "PENDING" } }) : 0;
  const pendingCounts = canApproveSpares(user) ? await prisma.spareStockCount.count({ where: { status: "PENDING" } }) : 0;
  const pendingPrices = canApproveSparePrice(user) ? await prisma.sparePart.count({ where: { pendingSellPriceKes: { not: null } } }) : 0;
  return {
    store,
    seeCost,
    seeProfit,
    pendingIssues,
    pendingCounts,
    pendingPrices,
    lowStock: visible.filter((part) => (part.stock[0]?.qty ?? 0) <= part.reorderLevel).length,
    parts: visible.map((part) => ({
      id: part.id,
      code: part.code,
      name: part.name,
      category: part.category,
      unit: part.unit,
      reorderLevel: part.reorderLevel,
      qty: part.stock[0]?.qty ?? 0,
      sellPriceKes: part.sellPriceKes,
      ...(seeCost ? { costKes: part.costKes } : {}),
      ...(seeProfit ? { marginKes: part.sellPriceKes - part.costKes } : {}),
    })),
  };
}

export async function saveSparePart(user: Principal, input: { category: string; name: string; unit: string; reorderLevel: string; barcode?: string; code?: string }) {
  if (!canProposeSparePrice(user)) throw new OfficeError("Only a Spares manager or admin can add a part", 403);
  const name = input.name.trim();
  const category = input.category.trim() || "General";
  if (!name) throw new OfficeError("Enter the part name");
  const codes = (await prisma.sparePart.findMany({ select: { code: true } })).map((row) => row.code);
  const code = (input.code || "").trim().toUpperCase() || nextSpareCode(category, codes);
  if (await prisma.sparePart.findUnique({ where: { code } })) throw new OfficeError("That part code is already used");
  const part = await prisma.sparePart.create({
    data: {
      code,
      name,
      category,
      unit: input.unit.trim() || "pcs",
      reorderLevel: Math.max(0, Math.round(Number(input.reorderLevel) || 0)),
      barcode: (input.barcode || "").trim() || null,
    },
  });
  const store = await ensureSparesStore();
  await prisma.spareStock.create({ data: { storeId: store.id, partId: part.id, qty: 0 } });
  await audit(user, "CREATE", "SparePart", part.id, `Added part ${part.code} ${part.name}`, undefined, { code: part.code, name: part.name });
  return part;
}

export async function suggestSpareCode(category: string) {
  const codes = (await prisma.sparePart.findMany({ select: { code: true } })).map((row) => row.code);
  return nextSpareCode(category, codes);
}

export async function createSpareOrder(user: Principal, input: { supplierName: string; partId: string; qty: string; unitCostKes: string; notes?: string }) {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can raise a purchase order", 403);
  const store = await ensureSparesStore();
  const supplierName = input.supplierName.trim();
  if (!supplierName) throw new OfficeError("Enter the supplier");
  const part = await prisma.sparePart.findUnique({ where: { id: input.partId } });
  if (!part) throw new OfficeError("Choose a part");
  const supplier = (await prisma.spareSupplier.findFirst({ where: { name: supplierName } }))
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

export async function listOpenSpareOrders(user: Principal) {
  if (!canReceiveSpares(user) && !canUseSparesAccounts(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  const seeCost = canSeeSpareCost(user) || canUseSparesAccounts(user);
  const orders = await prisma.sparePurchaseOrder.findMany({
    where: { status: { in: ["ORDERED", "PARTIAL"] } },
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
      qtyOrdered: line.qtyOrdered,
      qtyReceived: line.qtyReceived,
      ...(seeCost ? { unitCostKes: line.unitCostKes } : {}),
    })),
  }));
}

export async function receiveSpareOrder(user: Principal, input: { orderId: string; invoiceNumber: string; lines: { lineId: string; qty: string }[]; photo?: { bytes: Buffer; mime: string; name: string } | null }) {
  if (!canReceiveSpares(user)) throw new OfficeError("You cannot receive stock", 403);
  const invoiceNumber = input.invoiceNumber.trim();
  if (!invoiceNumber) throw new OfficeError("Enter the supplier invoice number");
  if (input.photo && input.photo.bytes.length > 2_000_000) throw new OfficeError("Invoice photo must be under 2 MB");
  const order = await prisma.sparePurchaseOrder.findUnique({ where: { id: input.orderId }, include: { lines: true, supplier: true } });
  if (!order) throw new OfficeError("Purchase order not found", 404);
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
      await tx.sparePart.update({ where: { id: part.id }, data: { costKes: weightedSpareCost(stock.qty, part.costKes, line.qty, line.unitCostKes) } });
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
}

export async function requestSpareIssue(user: Principal, input: {
  customerId: string;
  truckId?: string;
  plate: string;
  jobCardNo?: string;
  kind: string;
  payMode: string;
  lines: { partId: string; qty: string }[];
}) {
  if (!canReceiveSpares(user)) throw new OfficeError("You cannot raise an issue or sale", 403);
  const store = await ensureSparesStore();
  const customer = await prisma.spareCustomer.findUnique({ where: { id: input.customerId } });
  if (!customer) throw new OfficeError("Choose a customer");
  let plate = normalizeSparePlate(input.plate);
  let truckId = (input.truckId || "").trim() || null;
  if (truckId) {
    const truck = await prisma.truck.findUnique({ where: { id: truckId } });
    if (!truck) throw new OfficeError("Choose a truck");
    plate = normalizeSparePlate(truck.registration);
  }
  if (!plate) throw new OfficeError("Enter the truck plate");
  const kind = input.kind === "RETURN" ? "RETURN" : input.kind === "SALE" ? "SALE" : "ISSUE";
  const payMode = kind === "SALE" ? "UNSET" : input.payMode === "CASH" || input.payMode === "MPESA" ? input.payMode : "CREDIT";
  const lines = input.lines.map((line) => ({ partId: line.partId, qty: qty(line.qty) })).filter((line) => line.partId);
  if (!lines.length) throw new OfficeError("Add at least one part");
  const recent = await prisma.spareIssue.findMany({
    where: { status: "APPROVED", kind: { in: ["ISSUE", "SALE"] } },
    include: { lines: true },
    orderBy: { decidedAt: "desc" },
    take: 200,
  });
  const history = recent.flatMap((issue) => issue.lines.map((line) => ({ plate: issue.plate, partId: line.partId, at: issue.decidedAt || issue.createdAt, status: issue.status })));
  const duplicateHold = kind !== "RETURN" && lines.some((line) => spareIssueIsDuplicate(history, plate, line.partId));
  const issue = await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: customer.id,
      truckId,
      plate,
      jobCardNo: (input.jobCardNo || "").trim() || null,
      kind,
      payMode,
      duplicateHold,
      requestedById: user.id,
      lines: { create: lines.map((line) => ({ partId: line.partId, qty: line.qty })) },
    },
  });
  await audit(user, "CREATE", "SpareIssue", issue.id, `${kind} request for ${plate}${duplicateHold ? " · repeat within 7 days" : ""}`);
  return { issue, duplicateHold };
}

export async function decideSpareIssue(user: Principal, issueId: string, decision: "approve" | "reject", duplicateOk: boolean, note = "") {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can approve this", 403);
  const issue = await prisma.spareIssue.findUnique({ where: { id: issueId }, include: { lines: { include: { part: true } }, customer: true } });
  if (!issue || issue.status !== "PENDING") throw new OfficeError("That request is no longer waiting");
  if (decision === "reject") {
    await prisma.spareIssue.update({ where: { id: issue.id }, data: { status: "REJECTED", decidedById: user.id, decidedAt: new Date(), decisionNote: note.trim() || null } });
    await audit(user, "REJECT", "SpareIssue", issue.id, `Rejected ${issue.kind} for ${issue.plate}`);
    return;
  }
  if (issue.duplicateHold && !duplicateOk) throw new OfficeError("This part was issued to the same truck within 7 days. A manager must confirm the repeat.");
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
      total += line.qty * line.part.sellPriceKes;
    }
    if (issue.kind !== "SALE" && issue.payMode === "CREDIT") {
      const delta = issue.kind === "RETURN" ? -total : total;
      await tx.spareCustomer.update({ where: { id: issue.customerId }, data: { balanceKes: { increment: delta } } });
    }
    await tx.spareIssue.update({
      where: { id: issue.id },
      data: {
        status: "APPROVED",
        decidedById: user.id,
        decidedAt: new Date(),
        duplicateOk: issue.duplicateHold ? true : issue.duplicateOk,
        decisionNote: note.trim() || null,
        invoiceStatus: issue.kind === "SALE" ? "AWAITING_PAYMENT" : issue.invoiceStatus,
      },
    });
    await writeAudit({ userId: user.id, action: "APPROVE", entity: "SpareIssue", entityId: issue.id, summary: `Approved ${issue.kind} for ${issue.plate}`, moneyRecord: true }, tx);
  });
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
  if (!count || count.status !== "PENDING") throw new OfficeError("That count is no longer waiting");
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

export async function proposeSparePrice(user: Principal, partId: string, sellPriceKes: string) {
  if (!canProposeSparePrice(user)) throw new OfficeError("Only a Spares manager can propose a price", 403);
  const price = money(sellPriceKes);
  if (price < 0) throw new OfficeError("Price cannot be negative");
  const part = await prisma.sparePart.findUnique({ where: { id: partId } });
  if (!part) throw new OfficeError("Part not found", 404);
  await prisma.sparePart.update({ where: { id: part.id }, data: { pendingSellPriceKes: price, pendingPriceById: user.id, pendingPriceAt: new Date() } });
  await audit(user, "UPDATE", "SparePart", part.id, `Proposed price ${price} for ${part.code}`, { sellPriceKes: part.sellPriceKes }, { pendingSellPriceKes: price });
}

export async function decideSparePrice(user: Principal, partId: string, decision: "approve" | "reject") {
  if (!canApproveSparePrice(user)) throw new OfficeError("Only an admin can approve a price", 403);
  const part = await prisma.sparePart.findUnique({ where: { id: partId } });
  if (!part || part.pendingSellPriceKes == null) throw new OfficeError("No price is waiting");
  if (decision === "reject") {
    await prisma.sparePart.update({ where: { id: part.id }, data: { pendingSellPriceKes: null, pendingPriceById: null, pendingPriceAt: null } });
    await audit(user, "REJECT", "SparePart", part.id, `Rejected price for ${part.code}`);
    return;
  }
  await prisma.sparePart.update({
    where: { id: part.id },
    data: { sellPriceKes: part.pendingSellPriceKes, pendingSellPriceKes: null, pendingPriceById: null, pendingPriceAt: null },
  });
  await audit(user, "APPROVE", "SparePart", part.id, `Approved price ${part.pendingSellPriceKes} for ${part.code}`, { sellPriceKes: part.sellPriceKes }, { sellPriceKes: part.pendingSellPriceKes });
}

function issueTotal(lines: { qty: number; unitPriceKes: number }[]): number {
  return lines.reduce((sum, line) => sum + line.qty * line.unitPriceKes, 0);
}

async function applyCustomerPayment(customerId: string, amount: number, invoiceId?: string) {
  const open = await prisma.spareIssue.findMany({
    where: {
      customerId,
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
    where: { kind: "SALE", status: "APPROVED" },
    include: { customer: true, lines: true },
    orderBy: { decidedAt: "desc" },
    take: 40,
  });
  const today = nairobiToday();
  return rows.map((row) => {
    const totalKes = issueTotal(row.lines);
    return {
      id: row.id,
      plate: row.plate,
      customer: row.customer.name,
      invoiceStatus: row.invoiceStatus,
      payMode: row.payMode,
      invoiceNo: row.invoiceNo,
      totalKes,
      dueDate: row.dueDate,
      overdue: spareInvoiceOverdue({ payMode: row.payMode, invoiceStatus: row.invoiceStatus, dueDate: row.dueDate, paidKes: row.paidKes, totalKes }, today),
    };
  });
}

export async function saleInvoiceDraft(user: Principal, id: string) {
  if (!canReceiveSpares(user) && !canApproveSpares(user)) throw new OfficeError("You cannot open this sale", 403);
  const issue = await prisma.spareIssue.findUnique({ where: { id }, include: { customer: true, lines: { include: { part: true } } } });
  if (!issue || issue.kind !== "SALE" || issue.status !== "APPROVED") throw new OfficeError("This sale is not approved yet", 404);
  return issue;
}

export async function chooseSalePayment(user: Principal, input: { issueId: string; payMode: string; mpesaCode?: string; creditTerm?: string; customDate?: string }) {
  if (!canReceiveSpares(user)) throw new OfficeError("Only the clerk generates the invoice", 403);
  const issue = await prisma.spareIssue.findUnique({ where: { id: input.issueId }, include: { lines: true } });
  if (!issue || issue.kind !== "SALE" || issue.status !== "APPROVED") throw new OfficeError("Approve the sale before the invoice");
  if (issue.invoiceStatus === "INVOICED") throw new OfficeError("This invoice is already issued");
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
    await prisma.spareIssue.update({
      where: { id: issue.id },
      data: {
        payMode: "CREDIT",
        invoiceStatus: "CREDIT_PENDING",
        creditTerm: input.creditTerm || "",
        dueDate: new Date(`${due}T12:00:00.000Z`),
        creditRequestedById: user.id,
        mpesaCode: null,
      },
    });
    await audit(user, "UPDATE", "SpareIssue", issue.id, `Credit requested for sale ${issue.plate}, due ${due}`);
    return { creditPending: true };
  }
  const invoiceNo = `AYG-${nairobiToday().replace(/-/g, "")}-${issue.id.slice(-4).toUpperCase()}`;
  await prisma.spareIssue.update({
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
  await audit(user, "UPDATE", "SpareIssue", issue.id, `Invoice ${invoiceNo} ${payMode} for ${issue.plate}`);
  return { creditPending: false };
}

export async function decideSaleCredit(user: Principal, issueId: string, decision: "approve" | "reject", creditTerm?: string, customDate?: string) {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can approve credit", 403);
  const issue = await prisma.spareIssue.findUnique({ where: { id: issueId }, include: { lines: true } });
  if (!issue || issue.invoiceStatus !== "CREDIT_PENDING") throw new OfficeError("No credit is waiting");
  if (issue.creditRequestedById === user.id) throw new OfficeError("The clerk who asked for credit cannot approve it");
  if (decision === "reject") {
    await prisma.spareIssue.update({ where: { id: issue.id }, data: { invoiceStatus: "AWAITING_PAYMENT", payMode: "UNSET", creditTerm: null, dueDate: null, creditRequestedById: null } });
    await audit(user, "REJECT", "SpareIssue", issue.id, `Rejected credit for ${issue.plate}`);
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
  const total = issueTotal(issue.lines);
  const invoiceNo = issue.invoiceNo || `AYG-${nairobiToday().replace(/-/g, "")}-${issue.id.slice(-4).toUpperCase()}`;
  await prisma.$transaction(async (tx) => {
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
    await writeAudit({ userId: user.id, action: "APPROVE", entity: "SpareIssue", entityId: issue.id, summary: `Approved credit for ${issue.plate}, due ${due}`, moneyRecord: true }, tx);
  });
}

export async function listOverdueSpareInvoices(user: Principal) {
  if (!canApproveSpares(user) && !canUseSparesAccounts(user)) throw new OfficeError("Not allowed", 403);
  const today = nairobiToday();
  const rows = await prisma.spareIssue.findMany({
    where: { kind: "SALE", payMode: "CREDIT", invoiceStatus: "INVOICED" },
    include: { customer: true, lines: true },
    orderBy: { dueDate: "asc" },
  });
  return rows.flatMap((row) => {
    const totalKes = issueTotal(row.lines);
    if (!spareInvoiceOverdue({ payMode: row.payMode, invoiceStatus: row.invoiceStatus, dueDate: row.dueDate, paidKes: row.paidKes, totalKes }, today)) return [];
    return [{ id: row.id, invoiceNo: row.invoiceNo, customer: row.customer.name, plate: row.plate, dueDate: row.dueDate, balanceKes: totalKes - row.paidKes }];
  });
}

export async function listPendingSaleCredit(user: Principal) {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can approve credit", 403);
  const rows = await prisma.spareIssue.findMany({
    where: { kind: "SALE", invoiceStatus: "CREDIT_PENDING" },
    include: { customer: true, lines: { include: { part: true } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((row) => ({
    id: row.id,
    plate: row.plate,
    customer: row.customer.name,
    creditTerm: row.creditTerm,
    dueDate: row.dueDate,
    totalKes: issueTotal(row.lines),
    lines: row.lines.map((line) => `${line.part.code} x${line.qty}`).join(", "),
  }));
}

export async function recordSparePayment(user: Principal, input: { customerId?: string; supplierId?: string; invoiceId?: string; amountKes: string; method: string; reference?: string }) {
  if (!canUseSparesAccounts(user)) throw new OfficeError("Only Accounts or an admin can record a payment", 403);
  const amount = money(input.amountKes);
  if (amount <= 0) throw new OfficeError("Enter a payment amount");
  const method = input.method === "MPESA" || input.method === "BANK" ? input.method : "CASH";
  if (input.customerId) {
    const customer = await prisma.spareCustomer.findUnique({ where: { id: input.customerId } });
    if (!customer) throw new OfficeError("Choose a customer");
    await prisma.spareCustomer.update({ where: { id: customer.id }, data: { balanceKes: { decrement: amount } } });
    await applyCustomerPayment(customer.id, amount, input.invoiceId);
    const payment = await prisma.sparePayment.create({ data: { customerId: customer.id, amountKes: amount, method, reference: (input.reference || "").trim() || null, recordedById: user.id } });
    await audit(user, "CREATE", "SparePayment", payment.id, `Customer payment ${amount} from ${customer.name}`);
    return;
  }
  if (input.supplierId) {
    const supplier = await prisma.spareSupplier.findUnique({ where: { id: input.supplierId } });
    if (!supplier) throw new OfficeError("Choose a supplier");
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
    prisma.spareCustomer.findMany({ orderBy: { name: "asc" } }),
    prisma.spareSupplier.findMany({ orderBy: { name: "asc" } }),
    prisma.spareReceipt.findMany({ include: { order: { include: { supplier: true } }, lines: true }, orderBy: { receivedAt: "desc" }, take: 30 }),
    prisma.sparePayment.findMany({ orderBy: { recordedAt: "desc" }, take: 40 }),
  ]);
  const today = new Date();
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  const todays = payments.filter((row) => row.recordedAt >= start);
  const cashIssues = await prisma.spareIssue.findMany({
    where: { status: "APPROVED", payMode: { in: ["CASH", "MPESA"] }, decidedAt: { gte: start } },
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
    cashToday: cash,
    mpesaToday: mpesa,
  };
}

export async function sparesReports(user: Principal) {
  if (!canSeeSpares(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  const seeCost = canSeeSpareCost(user) || canUseSparesAccounts(user);
  const seeProfit = canSeeSpareProfit(user);
  const issues = await prisma.spareIssue.findMany({
    where: { status: "APPROVED" },
    include: { lines: { include: { part: true } }, customer: true },
  });
  const trucks = new Map<string, { plate: string; spendKes: number; costKes: number }>();
  const parts = new Map<string, { code: string; name: string; qty: number; salesKes: number; costKes: number }>();
  for (const issue of issues) {
    const sign = issue.kind === "RETURN" ? -1 : 1;
    const truck = trucks.get(issue.plate) || { plate: issue.plate, spendKes: 0, costKes: 0 };
    for (const line of issue.lines) {
      truck.spendKes += sign * line.qty * line.unitPriceKes;
      truck.costKes += sign * line.qty * line.unitCostKes;
      const part = parts.get(line.partId) || { code: line.part.code, name: line.part.name, qty: 0, salesKes: 0, costKes: 0 };
      part.qty += sign * line.qty;
      part.salesKes += sign * line.qty * line.unitPriceKes;
      part.costKes += sign * line.qty * line.unitCostKes;
      parts.set(line.partId, part);
    }
    trucks.set(issue.plate, truck);
  }
  const store = await ensureSparesStore();
  const stock = await prisma.sparePart.findMany({ include: { stock: { where: { storeId: store.id } } }, orderBy: { code: "asc" } });
  const stockValue = stock.reduce((sum, part) => sum + (part.stock[0]?.qty ?? 0) * part.costKes, 0);
  const month = new Date();
  const monthStart = new Date(month.getFullYear(), month.getMonth(), 1);
  const monthIssues = issues.filter((issue) => (issue.decidedAt || issue.createdAt) >= monthStart);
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
    lowStock: stock.filter((part) => (part.stock[0]?.qty ?? 0) <= part.reorderLevel).map((part) => ({
      code: part.code,
      name: part.name,
      qty: part.stock[0]?.qty ?? 0,
      reorderLevel: part.reorderLevel,
    })),
    seeStockValue: canSeeSpareStockValue(user),
    stockValueKes: canSeeSpareStockValue(user) ? stockValue : null,
    profit: seeProfit ? [...profitByPart.values()].sort((a, b) => b.profitKes - a.profitKes) : [],
  };
}

export async function spareStatement(user: Principal, customerId: string) {
  if (!canSeeSpares(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  const customer = await prisma.spareCustomer.findUnique({ where: { id: customerId } });
  if (!customer) throw new OfficeError("Customer not found", 404);
  const issues = await prisma.spareIssue.findMany({
    where: { customerId, status: "APPROVED" },
    include: { lines: { include: { part: true } } },
    orderBy: { decidedAt: "asc" },
  });
  const payments = await prisma.sparePayment.findMany({ where: { customerId }, orderBy: { recordedAt: "asc" } });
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
  const [issues, counts] = await Promise.all([
    prisma.spareIssue.findMany({ where: { status: "PENDING" }, include: { customer: true, lines: { include: { part: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.spareStockCount.findMany({ where: { status: "PENDING" }, include: { lines: { include: { part: true } } }, orderBy: { createdAt: "asc" } }),
  ]);
  return {
    issues: issues.map((issue) => ({
      id: issue.id,
      kind: issue.kind,
      plate: issue.plate,
      customer: issue.customer.name,
      jobCardNo: issue.jobCardNo,
      payMode: issue.payMode,
      duplicateHold: issue.duplicateHold,
      lines: issue.lines.map((line) => ({
        code: line.part.code,
        name: line.part.name,
        qty: line.qty,
        sellPriceKes: line.part.sellPriceKes,
        ...(seeCost ? { costKes: line.part.costKes } : {}),
      })),
    })),
    counts: counts.map((count) => ({
      id: count.id,
      lines: count.lines.map((line) => ({ code: line.part.code, name: line.part.name, systemQty: line.systemQty, countedQty: line.countedQty, gap: line.countedQty - line.systemQty })),
    })),
  };
}

export async function listSparePrices(user: Principal) {
  if (!canProposeSparePrice(user) && !canApproveSparePrice(user)) throw new OfficeError("Price changes are for the Spares manager and admin", 403);
  const seeCost = canSeeSpareCost(user);
  const parts = await prisma.sparePart.findMany({ where: { active: true }, orderBy: { code: "asc" } });
  return parts.map((part) => ({
    id: part.id,
    code: part.code,
    name: part.name,
    sellPriceKes: part.sellPriceKes,
    pendingSellPriceKes: part.pendingSellPriceKes,
    ...(seeCost ? { costKes: part.costKes } : {}),
    ...(canSeeSpareProfit(user) ? { marginKes: part.sellPriceKes - part.costKes } : {}),
  }));
}

export async function spareLookups() {
  const store = await ensureSparesStore();
  const [customers, trucks, parts] = await Promise.all([
    prisma.spareCustomer.findMany({ orderBy: { name: "asc" } }),
    prisma.truck.findMany({ select: { id: true, registration: true }, orderBy: { registration: "asc" }, take: 300 }),
    prisma.sparePart.findMany({ where: { active: true }, include: { stock: { where: { storeId: store.id } } }, orderBy: { code: "asc" } }),
  ]);
  return {
    customers,
    trucks,
    categories: SPARE_CATEGORIES,
    parts: parts.map((part) => ({ id: part.id, code: part.code, name: part.name, qty: part.stock[0]?.qty ?? 0, sellPriceKes: part.sellPriceKes, unit: part.unit })),
  };
}

export async function spareReceiptPhoto(user: Principal, id: string) {
  if (!canUseSparesAccounts(user) && !canApproveSpares(user)) throw new OfficeError("Not allowed", 403);
  const receipt = await prisma.spareReceipt.findUnique({ where: { id } });
  if (!receipt?.invoiceBytes) throw new OfficeError("No invoice photo", 404);
  return receipt;
}

export async function spareIssueReceipt(user: Principal, id: string) {
  if (!canSeeSpares(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  const issue = await prisma.spareIssue.findUnique({ where: { id }, include: { customer: true, lines: { include: { part: true } }, store: true } });
  if (!issue || issue.status !== "APPROVED") throw new OfficeError("Receipt is ready after approval", 404);
  if (issue.kind === "SALE" && issue.invoiceStatus !== "INVOICED") throw new OfficeError("Generate the invoice after payment or credit approval", 404);
  return issue;
}
