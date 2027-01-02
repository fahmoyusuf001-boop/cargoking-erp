export const SPARE_DELETE_ENTITIES = [
  "PART",
  "SUPPLIER",
  "CUSTOMER",
  "ORDER",
  "RECEIPT",
  "ISSUE",
  "INVOICE",
  "PAYMENT",
  "COUNT",
  "RETURN",
  "PRICE",
] as const;

export type SpareDeleteEntity = (typeof SPARE_DELETE_ENTITIES)[number];

export const SPARE_DELETE_WAITING = "Delete requested, waiting for Super Admin";
export const SPARE_DELETE_REASON_REQUIRED = "Enter a reason for this delete request";
export const SPARE_INVOICE_PAYMENTS_BLOCK = "This invoice has payments recorded. Delete those payments first.";
export const SPARE_RECEIPT_STOCK_BLOCK = "Deleting this receipt would make stock negative.";
export const SPARE_RETURN_STOCK_BLOCK = "Deleting this return would make stock negative.";
export const SPARE_ORDER_RECEIPTS_BLOCK = "This purchase order has receipts. Delete those receipts first.";

export function isSpareDeleteEntity(value: string): value is SpareDeleteEntity {
  return (SPARE_DELETE_ENTITIES as readonly string[]).includes(value);
}

export function spareDeleteReasonIssue(reason: string): string | null {
  return reason.trim() ? null : SPARE_DELETE_REASON_REQUIRED;
}

export function spareStockAfterReceiptDelete(onHand: number, receivedQty: number): { ok: boolean; nextQty: number } {
  const nextQty = onHand - receivedQty;
  return { ok: nextQty >= 0, nextQty };
}

export function spareInvoiceHasRecordedPayments(input: { payMode: string; invoiceStatus: string; paidKes: number }): boolean {
  return input.invoiceStatus === "INVOICED" && input.payMode === "CREDIT" && input.paidKes > 0;
}
