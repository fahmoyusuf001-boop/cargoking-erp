import { writeAudit } from "@/lib/audit";
import { isSuperAdmin } from "@/lib/account-guards";
import { canRequestSpareDelete, canSeeSpareCost, canSeeSpareProfit, type Principal } from "@/lib/permissions";
import {
  spareCountRecordLabel,
  spareIssueRecordLabel,
  spareOrderRecordLabel,
  sparePaymentRecordLabel,
  spareReceiptRecordLabel,
} from "@/lib/spares-records";
import { sparePendingPriceLabel } from "@/lib/spares";
import { prisma } from "@/lib/prisma";
import {
  SPARE_DELETE_WAITING,
  SPARE_INVOICE_PAYMENTS_BLOCK,
  SPARE_ORDER_RECEIPTS_BLOCK,
  SPARE_RECEIPT_STOCK_BLOCK,
  SPARE_RETURN_STOCK_BLOCK,
  isSpareDeleteEntity,
  spareDeleteReasonIssue,
  spareInvoiceHasRecordedPayments,
  spareStockAfterReceiptDelete,
  type SpareDeleteEntity,
} from "@/lib/spares-delete";
import { OfficeError } from "@/server/office-store";

const LIVE = { deletedAt: null } as const;

function text(input: Record<string, string>, key: string): string {
  return String(input[key] ?? "").trim();
}

function issueTotal(lines: { qty: number; unitPriceKes: number }[]): number {
  return lines.reduce((sum, line) => sum + line.qty * line.unitPriceKes, 0);
}

async function requesterName(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  return user?.name || "Unknown";
}

export async function pendingSpareDeleteIds(entity: SpareDeleteEntity, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await prisma.spareDeleteRequest.findMany({
    where: { entity, entityId: { in: ids }, status: "PENDING" },
    select: { entityId: true },
  });
  return new Set(rows.map((row) => row.entityId));
}

async function loadLabel(entity: SpareDeleteEntity, entityId: string): Promise<string> {
  if (entity === "PART" || entity === "PRICE") {
    const part = await prisma.sparePart.findUnique({ where: { id: entityId } });
    if (!part || part.deletedAt) throw new OfficeError("Part not found", 404);
    if (entity === "PRICE" && part.pendingSellPriceKes == null) throw new OfficeError("No price proposal is waiting");
    return entity === "PRICE" ? `Price proposal ${part.code} → ${part.pendingSellPriceKes}` : `${part.code} · ${part.name}`;
  }
  if (entity === "SUPPLIER") {
    const row = await prisma.spareSupplier.findUnique({ where: { id: entityId } });
    if (!row || row.deletedAt) throw new OfficeError("Supplier not found", 404);
    return row.name;
  }
  if (entity === "CUSTOMER") {
    const row = await prisma.spareCustomer.findUnique({ where: { id: entityId } });
    if (!row || row.deletedAt) throw new OfficeError("Customer not found", 404);
    return row.name;
  }
  if (entity === "ORDER") {
    const row = await prisma.sparePurchaseOrder.findUnique({ where: { id: entityId }, include: { supplier: true, lines: { include: { part: true } } } });
    if (!row || row.deletedAt) throw new OfficeError("Purchase order not found", 404);
    return `${row.supplier.name} · ${row.lines.map((line) => line.part.code).join(", ")}`;
  }
  if (entity === "RECEIPT") {
    const row = await prisma.spareReceipt.findUnique({ where: { id: entityId }, include: { order: { include: { supplier: true } } } });
    if (!row || row.deletedAt) throw new OfficeError("Receipt not found", 404);
    return `Receipt ${row.invoiceNumber} · ${row.order.supplier.name}`;
  }
  if (entity === "PAYMENT") {
    const row = await prisma.sparePayment.findUnique({ where: { id: entityId }, include: { customer: true, supplier: true } });
    if (!row || row.deletedAt) throw new OfficeError("Payment not found", 404);
    return `Payment KES ${row.amountKes} · ${row.customer?.name || row.supplier?.name || "—"}`;
  }
  if (entity === "COUNT") {
    const row = await prisma.spareStockCount.findUnique({ where: { id: entityId } });
    if (!row || row.deletedAt) throw new OfficeError("Stock count not found", 404);
    return `Stock count ${row.status}`;
  }
  const issue = await prisma.spareIssue.findUnique({ where: { id: entityId }, include: { customer: true } });
  if (!issue || issue.deletedAt) throw new OfficeError("Record not found", 404);
  if (entity === "INVOICE" && issue.invoiceStatus !== "INVOICED") throw new OfficeError("That sale has no invoice yet");
  if (entity === "RETURN" && issue.kind !== "RETURN") throw new OfficeError("That record is not a return");
  if (entity === "ISSUE" && issue.kind === "RETURN") throw new OfficeError("Use a return delete for this record");
  return `${issue.kind} ${issue.invoiceNo || issue.plate} · ${issue.customer.name}`;
}

async function assertCanApply(entity: SpareDeleteEntity, entityId: string) {
  if (entity === "INVOICE" || entity === "ISSUE") {
    const issue = await prisma.spareIssue.findUnique({ where: { id: entityId }, include: { lines: true } });
    if (!issue || issue.deletedAt) throw new OfficeError("Record not found", 404);
    if (spareInvoiceHasRecordedPayments(issue)) throw new OfficeError(SPARE_INVOICE_PAYMENTS_BLOCK);
  }
  if (entity === "ORDER") {
    const receipts = await prisma.spareReceipt.count({ where: { orderId: entityId, deletedAt: null } });
    if (receipts) throw new OfficeError(SPARE_ORDER_RECEIPTS_BLOCK);
  }
  if (entity === "RECEIPT") {
    const receipt = await prisma.spareReceipt.findUnique({ where: { id: entityId }, include: { lines: { } } });
    if (!receipt || receipt.deletedAt) throw new OfficeError("Receipt not found", 404);
    for (const line of receipt.lines) {
      const stock = await prisma.spareStock.findUnique({ where: { storeId_partId: { storeId: receipt.storeId, partId: line.partId } } });
      const check = spareStockAfterReceiptDelete(stock?.qty ?? 0, line.qty);
      if (!check.ok) throw new OfficeError(SPARE_RECEIPT_STOCK_BLOCK);
    }
  }
  if (entity === "RETURN") {
    const issue = await prisma.spareIssue.findUnique({ where: { id: entityId }, include: { lines: true } });
    if (!issue || issue.deletedAt) throw new OfficeError("Return not found", 404);
    if (issue.status === "APPROVED") {
      for (const line of issue.lines) {
        const stock = await prisma.spareStock.findUnique({ where: { storeId_partId: { storeId: issue.storeId, partId: line.partId } } });
        if ((stock?.qty ?? 0) < line.qty) throw new OfficeError(SPARE_RETURN_STOCK_BLOCK);
      }
    }
  }
}

export async function requestSpareDelete(actor: Principal, input: Record<string, string>) {
  if (!canRequestSpareDelete(actor)) throw new OfficeError("Only a Spares manager or admin can request a delete", 403);
  const entity = text(input, "entity").toUpperCase();
  const entityId = text(input, "entityId");
  if (!isSpareDeleteEntity(entity) || !entityId) throw new OfficeError("Choose a spares record to delete");
  const reason = text(input, "reason");
  const missing = spareDeleteReasonIssue(reason);
  if (missing) throw new OfficeError(missing);
  const label = await loadLabel(entity, entityId);
  await assertCanApply(entity, entityId);
  const waiting = await prisma.spareDeleteRequest.findFirst({ where: { entity, entityId, status: "PENDING" }, select: { id: true } });
  if (waiting) throw new OfficeError("A delete request is already waiting");
  const saved = await prisma.spareDeleteRequest.create({
    data: { entity, entityId, label, reason, requestedById: actor.id },
  });
  await writeAudit({
    userId: actor.id,
    action: "CREATE",
    entity: "SpareDeleteRequest",
    entityId: saved.id,
    summary: `Spares delete requested for ${label}. Reason: ${reason}`,
    after: { entity, entityId, reason },
    moneyRecord: true,
  });
  return saved;
}

async function reverseReceipt(receiptId: string, actorId: string) {
  const receipt = await prisma.spareReceipt.findUnique({
    where: { id: receiptId },
    include: { lines: true, order: true },
  });
  if (!receipt || receipt.deletedAt) throw new OfficeError("Receipt not found", 404);
  await prisma.$transaction(async (tx) => {
    let owed = 0;
    for (const line of receipt.lines) {
      const stock = await tx.spareStock.findUnique({ where: { storeId_partId: { storeId: receipt.storeId, partId: line.partId } } });
      const check = spareStockAfterReceiptDelete(stock?.qty ?? 0, line.qty);
      if (!check.ok) throw new OfficeError(SPARE_RECEIPT_STOCK_BLOCK);
      if (stock) await tx.spareStock.update({ where: { id: stock.id }, data: { qty: check.nextQty } });
      const orderLine = await tx.sparePurchaseLine.findFirst({ where: { orderId: receipt.orderId, partId: line.partId } });
      if (orderLine) {
        await tx.sparePurchaseLine.update({
          where: { id: orderLine.id },
          data: { qtyReceived: Math.max(0, orderLine.qtyReceived - line.qty) },
        });
      }
      owed += line.qty * line.unitCostKes;
    }
    await tx.spareSupplier.update({ where: { id: receipt.order.supplierId }, data: { balanceKes: { decrement: owed } } });
    const fresh = await tx.sparePurchaseLine.findMany({ where: { orderId: receipt.orderId } });
    const done = fresh.every((line) => line.qtyReceived >= line.qtyOrdered);
    const any = fresh.some((line) => line.qtyReceived > 0);
    await tx.sparePurchaseOrder.update({ where: { id: receipt.orderId }, data: { status: done ? "RECEIVED" : any ? "PARTIAL" : "ORDERED" } });
    await tx.spareReceipt.update({ where: { id: receipt.id }, data: { deletedAt: new Date(), deletedById: actorId } });
  });
}

async function reverseIssue(issueId: string, actorId: string) {
  const issue = await prisma.spareIssue.findUnique({ where: { id: issueId }, include: { lines: true } });
  if (!issue || issue.deletedAt) throw new OfficeError("Record not found", 404);
  if (spareInvoiceHasRecordedPayments(issue)) throw new OfficeError(SPARE_INVOICE_PAYMENTS_BLOCK);
  await prisma.$transaction(async (tx) => {
    if (issue.status === "APPROVED") {
      let total = 0;
      for (const line of issue.lines) {
        const stock = await tx.spareStock.findUnique({ where: { storeId_partId: { storeId: issue.storeId, partId: line.partId } } });
        const onHand = stock?.qty ?? 0;
        if (issue.kind === "RETURN") {
          if (onHand < line.qty) throw new OfficeError(SPARE_RETURN_STOCK_BLOCK);
          const nextQty = onHand - line.qty;
          if (stock) await tx.spareStock.update({ where: { id: stock.id }, data: { qty: nextQty } });
        } else {
          const nextQty = onHand + line.qty;
          if (stock) await tx.spareStock.update({ where: { id: stock.id }, data: { qty: nextQty } });
          else await tx.spareStock.create({ data: { storeId: issue.storeId, partId: line.partId, qty: nextQty } });
        }
        total += line.qty * (line.unitPriceKes || 0);
      }
      if (issue.kind !== "SALE" && issue.payMode === "CREDIT") {
        const delta = issue.kind === "RETURN" ? total : -total;
        await tx.spareCustomer.update({ where: { id: issue.customerId }, data: { balanceKes: { increment: delta } } });
      }
      if (issue.kind === "SALE" && issue.invoiceStatus === "INVOICED" && issue.payMode === "CREDIT") {
        await tx.spareCustomer.update({ where: { id: issue.customerId }, data: { balanceKes: { decrement: total } } });
      }
    }
    await tx.spareIssue.update({ where: { id: issue.id }, data: { deletedAt: new Date(), deletedById: actorId } });
  });
}

async function reversePayment(paymentId: string, actorId: string) {
  const payment = await prisma.sparePayment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.deletedAt) throw new OfficeError("Payment not found", 404);
  await prisma.$transaction(async (tx) => {
    if (payment.customerId) {
      await tx.spareCustomer.update({ where: { id: payment.customerId }, data: { balanceKes: { increment: payment.amountKes } } });
      const invoices = await tx.spareIssue.findMany({
        where: { customerId: payment.customerId, kind: "SALE", payMode: "CREDIT", invoiceStatus: "INVOICED", deletedAt: null, paidKes: { gt: 0 } },
        orderBy: { dueDate: "desc" },
      });
      let left = payment.amountKes;
      for (const invoice of invoices) {
        if (left <= 0) break;
        const take = Math.min(invoice.paidKes, left);
        await tx.spareIssue.update({ where: { id: invoice.id }, data: { paidKes: { decrement: take } } });
        left -= take;
      }
    }
    if (payment.supplierId) {
      await tx.spareSupplier.update({ where: { id: payment.supplierId }, data: { balanceKes: { increment: payment.amountKes } } });
    }
    await tx.sparePayment.update({ where: { id: payment.id }, data: { deletedAt: new Date(), deletedById: actorId } });
  });
}

async function reverseCount(countId: string, actorId: string) {
  const count = await prisma.spareStockCount.findUnique({ where: { id: countId }, include: { lines: true } });
  if (!count || count.deletedAt) throw new OfficeError("Stock count not found", 404);
  await prisma.$transaction(async (tx) => {
    if (count.status === "APPROVED") {
      for (const line of count.lines) {
        await tx.spareStock.upsert({
          where: { storeId_partId: { storeId: count.storeId, partId: line.partId } },
          update: { qty: line.systemQty },
          create: { storeId: count.storeId, partId: line.partId, qty: line.systemQty },
        });
      }
    }
    await tx.spareStockCount.update({ where: { id: count.id }, data: { deletedAt: new Date(), deletedById: actorId } });
  });
}

async function applySpareDelete(actor: Principal, entity: SpareDeleteEntity, entityId: string) {
  await assertCanApply(entity, entityId);
  const now = new Date();
  if (entity === "PART") {
    await prisma.sparePart.update({ where: { id: entityId }, data: { deletedAt: now, deletedById: actor.id, active: false } });
    return;
  }
  if (entity === "PRICE") {
    await prisma.sparePart.update({ where: { id: entityId }, data: { pendingSellPriceKes: null, pendingPriceById: null, pendingPriceAt: null } });
    return;
  }
  if (entity === "SUPPLIER") {
    await prisma.spareSupplier.update({ where: { id: entityId }, data: { deletedAt: now, deletedById: actor.id } });
    return;
  }
  if (entity === "CUSTOMER") {
    await prisma.spareCustomer.update({ where: { id: entityId }, data: { deletedAt: now, deletedById: actor.id } });
    return;
  }
  if (entity === "ORDER") {
    await prisma.sparePurchaseOrder.update({ where: { id: entityId }, data: { deletedAt: now, deletedById: actor.id } });
    return;
  }
  if (entity === "RECEIPT") {
    await reverseReceipt(entityId, actor.id);
    return;
  }
  if (entity === "PAYMENT") {
    await reversePayment(entityId, actor.id);
    return;
  }
  if (entity === "COUNT") {
    await reverseCount(entityId, actor.id);
    return;
  }
  await reverseIssue(entityId, actor.id);
}

export async function decideSpareDelete(actor: Principal, input: Record<string, string>) {
  if (!isSuperAdmin(actor)) throw new OfficeError("Only a Super Admin can decide a delete request", 403);
  const requestId = text(input, "requestId");
  const decision = text(input, "decision").toUpperCase() === "REJECT" ? "REJECTED" : "APPROVED";
  const request = await prisma.spareDeleteRequest.findUnique({ where: { id: requestId } });
  if (!request || request.status !== "PENDING") throw new OfficeError("This delete request is not waiting", 404);
  if (!isSpareDeleteEntity(request.entity)) throw new OfficeError("This delete request cannot be applied", 400);
  if (decision === "APPROVED") {
    try {
      await applySpareDelete(actor, request.entity, request.entityId);
    } catch (error) {
      if (error instanceof OfficeError) throw error;
      throw error;
    }
  }
  const saved = await prisma.spareDeleteRequest.update({
    where: { id: request.id },
    data: {
      status: decision,
      decidedById: actor.id,
      decidedAt: new Date(),
      decisionNote: text(input, "decisionNote"),
    },
  });
  await writeAudit({
    userId: actor.id,
    action: decision === "APPROVED" ? "APPROVE" : "REJECT",
    entity: "SpareDeleteRequest",
    entityId: saved.id,
    summary: `Spares delete ${decision === "APPROVED" ? "approved" : "rejected"} for ${request.label || request.entity}. Reason: ${request.reason}`,
    before: { status: "PENDING" },
    after: { status: decision, decisionNote: saved.decisionNote },
    moneyRecord: true,
  });
  return saved;
}

export async function countPendingSpareDeletes(): Promise<number> {
  return prisma.spareDeleteRequest.count({ where: { status: "PENDING" } });
}

export async function listPendingSpareDeletes() {
  const rows = await prisma.spareDeleteRequest.findMany({
    where: { status: "PENDING" },
    orderBy: { requestedAt: "asc" },
  });
  const detailed = [];
  for (const row of rows) {
    detailed.push({
      id: row.id,
      entity: row.entity,
      entityId: row.entityId,
      label: row.label,
      reason: row.reason,
      requester: await requesterName(row.requestedById),
      requestedAt: row.requestedAt,
    });
  }
  return detailed;
}

export async function listSpareDeleteTargets(user: Principal) {
  if (!canRequestSpareDelete(user)) throw new OfficeError("Only a Spares manager or admin can request a delete", 403);
  const [parts, suppliers, customers, orders, receipts, issues, payments, counts, prices] = await Promise.all([
    prisma.sparePart.findMany({ where: LIVE, orderBy: { code: "asc" }, take: 80 }),
    prisma.spareSupplier.findMany({ where: LIVE, orderBy: { name: "asc" }, take: 40 }),
    prisma.spareCustomer.findMany({ where: LIVE, orderBy: { name: "asc" }, take: 40 }),
    prisma.sparePurchaseOrder.findMany({ where: LIVE, include: { supplier: true, lines: { include: { part: true } } }, orderBy: { createdAt: "desc" }, take: 40 }),
    prisma.spareReceipt.findMany({ where: LIVE, include: { order: { include: { supplier: true } }, lines: true }, orderBy: { receivedAt: "desc" }, take: 40 }),
    prisma.spareIssue.findMany({ where: LIVE, include: { customer: true, lines: { include: { part: true } } }, orderBy: { createdAt: "desc" }, take: 60 }),
    prisma.sparePayment.findMany({ where: LIVE, include: { customer: true, supplier: true }, orderBy: { recordedAt: "desc" }, take: 40 }),
    prisma.spareStockCount.findMany({ where: LIVE, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.sparePart.findMany({ where: { ...LIVE, pendingSellPriceKes: { not: null } }, orderBy: { code: "asc" } }),
  ]);
  const pending = await prisma.spareDeleteRequest.findMany({ where: { status: "PENDING" }, select: { entity: true, entityId: true } });
  const waiting = new Set(pending.map((row) => `${row.entity}:${row.entityId}`));
  const mark = (entity: SpareDeleteEntity, id: string) => waiting.has(`${entity}:${id}`);
  const seeCost = canSeeSpareCost(user);
  const receiptPartIds = [...new Set(receipts.flatMap((row) => row.lines.map((line) => line.partId)))];
  const receiptParts = receiptPartIds.length
    ? await prisma.sparePart.findMany({ where: { id: { in: receiptPartIds } }, select: { id: true, code: true, name: true } })
    : [];
  const receiptPart = new Map(receiptParts.map((part) => [part.id, part]));
  const orderLines = (lines: { qtyOrdered: number; unitCostKes: number; part: { code: string; name: string } }[]) =>
    lines.map((line) => ({ code: line.part.code, name: line.part.name, qty: line.qtyOrdered, unitCostKes: line.unitCostKes }));
  const issueLines = (lines: { qty: number; part: { code: string; name: string } }[]) =>
    lines.map((line) => ({ code: line.part.code, name: line.part.name, qty: line.qty }));
  return {
    waitingText: SPARE_DELETE_WAITING,
    parts: parts.map((row) => ({ id: row.id, label: `${row.code} · ${row.name}`, waiting: mark("PART", row.id) })),
    suppliers: suppliers.map((row) => ({ id: row.id, label: row.name, waiting: mark("SUPPLIER", row.id) })),
    customers: customers.map((row) => ({ id: row.id, label: row.name, waiting: mark("CUSTOMER", row.id) })),
    orders: orders.map((row) => ({
      id: row.id,
      label: spareOrderRecordLabel({ supplier: row.supplier.name, status: row.status, lines: orderLines(row.lines), createdAt: row.createdAt, seeCost }),
      waiting: mark("ORDER", row.id),
      editable: row.status === "ORDERED" || row.status === "PARTIAL",
    })),
    receipts: receipts.map((row) => ({
      id: row.id,
      label: spareReceiptRecordLabel({
        invoiceNumber: row.invoiceNumber,
        supplier: row.order.supplier.name,
        lines: row.lines.map((line) => ({ code: receiptPart.get(line.partId)?.code || "", name: receiptPart.get(line.partId)?.name || "Part", qty: line.qty })),
        receivedAt: row.receivedAt,
      }),
      waiting: mark("RECEIPT", row.id),
    })),
    issues: issues.filter((row) => row.kind !== "RETURN" && row.invoiceStatus !== "INVOICED").map((row) => ({
      id: row.id,
      label: spareIssueRecordLabel({ kind: row.kind, plate: row.plate, customer: row.customer.name, lines: issueLines(row.lines), createdAt: row.createdAt }),
      waiting: mark("ISSUE", row.id),
    })),
    invoices: issues.filter((row) => row.invoiceStatus === "INVOICED").map((row) => ({
      id: row.id,
      label: spareIssueRecordLabel({ kind: row.kind, plate: row.plate, customer: row.customer.name, lines: issueLines(row.lines), createdAt: row.invoicedAt || row.createdAt, invoiceNo: row.invoiceNo }),
      waiting: mark("INVOICE", row.id),
    })),
    returns: issues.filter((row) => row.kind === "RETURN").map((row) => ({
      id: row.id,
      label: spareIssueRecordLabel({ kind: "RETURN", plate: row.plate, customer: row.customer.name, lines: issueLines(row.lines), createdAt: row.createdAt }),
      waiting: mark("RETURN", row.id),
    })),
    payments: payments.map((row) => ({
      id: row.id,
      label: sparePaymentRecordLabel({ amountKes: row.amountKes, party: row.customer?.name || row.supplier?.name || "—", recordedAt: row.recordedAt }),
      waiting: mark("PAYMENT", row.id),
    })),
    counts: counts.map((row) => ({ id: row.id, label: spareCountRecordLabel({ status: row.status, createdAt: row.createdAt }), waiting: mark("COUNT", row.id) })),
    prices: prices.map((row) => ({
      id: row.id,
      label: `${row.code} · ${sparePendingPriceLabel(row.pendingSellPriceKes || 0, row.costKes, canSeeSpareProfit(user))}`,
      waiting: mark("PRICE", row.id),
    })),
  };
}

export { LIVE as SPARE_LIVE };
