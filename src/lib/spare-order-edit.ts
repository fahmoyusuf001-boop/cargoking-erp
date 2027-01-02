export type SpareOrderEditLine = {
  id: string;
  qtyOrdered: number;
  qtyReceived: number;
  unitCostKes: number;
};

export function spareOrderStillOpen(status: string, lines: { qtyOrdered: number; qtyReceived: number }[]): boolean {
  if (status !== "ORDERED" && status !== "PARTIAL") return false;
  return lines.some((line) => line.qtyReceived < line.qtyOrdered);
}

export function spareOrderLineLocked(line: { qtyOrdered: number; qtyReceived: number }): boolean {
  return line.qtyReceived > 0 && line.qtyReceived >= line.qtyOrdered;
}

export function spareOrderEditIssue(input: {
  supplier: string;
  lines: SpareOrderEditLine[];
  next: { id: string; qtyOrdered: string; unitCostKes: string }[];
}): string | null {
  if (!input.supplier.trim()) return "Enter the supplier";
  for (const line of input.lines) {
    if (spareOrderLineLocked(line)) continue;
    const asked = input.next.find((row) => row.id === line.id);
    if (!asked) return "Each open line needs a quantity and unit cost";
    const qty = Math.round(Number(asked.qtyOrdered));
    const cost = Math.round(Number(asked.unitCostKes));
    if (!Number.isFinite(qty) || qty <= 0) return "Enter a quantity greater than zero";
    if (qty < line.qtyReceived) return `Quantity cannot go below the ${line.qtyReceived} already received`;
    if (!Number.isFinite(cost) || cost < 0) return "Enter a unit cost in shillings";
  }
  return null;
}
