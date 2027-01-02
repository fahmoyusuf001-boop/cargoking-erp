const NAIROBI = "Africa/Nairobi";

export type SpareRecordLine = {
  code: string;
  name: string;
  qty: number;
  unitCostKes?: number | null;
};

export function spareRecordWhen(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: NAIROBI,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || "";
  return `${part("day")} ${part("month")} ${part("hour")}:${part("minute")}`;
}

function money(value: number): string {
  return Math.round(value).toLocaleString("en-KE");
}

export function spareRecordLines(lines: SpareRecordLine[], seeCost: boolean): string {
  return lines.map((line) => {
    const qty = Math.round(line.qty).toLocaleString("en-KE");
    const cost = seeCost && line.unitCostKes != null ? ` @ ${money(line.unitCostKes)}` : "";
    return `${line.code} ${line.name} × ${qty}${cost}`;
  }).join("; ");
}

export function spareOrderRecordLabel(input: {
  supplier: string;
  status: string;
  lines: SpareRecordLine[];
  createdAt: Date | string;
  seeCost: boolean;
}): string {
  const items = spareRecordLines(input.lines, input.seeCost);
  return [input.supplier, input.status, items, spareRecordWhen(input.createdAt)].filter(Boolean).join(" · ");
}

export function spareReceiptRecordLabel(input: {
  invoiceNumber: string;
  supplier: string;
  lines: SpareRecordLine[];
  receivedAt: Date | string;
}): string {
  const items = input.lines.map((line) => `${line.code} ${line.name} × ${Math.round(line.qty).toLocaleString("en-KE")}`).join("; ");
  return [input.invoiceNumber, input.supplier, items, spareRecordWhen(input.receivedAt)].filter(Boolean).join(" · ");
}

export function spareIssueRecordLabel(input: {
  kind: string;
  plate: string;
  customer: string;
  lines: SpareRecordLine[];
  createdAt: Date | string;
  invoiceNo?: string | null;
}): string {
  const who = [input.invoiceNo || input.kind, input.plate, input.customer].filter(Boolean).join(" ");
  const items = spareRecordLines(input.lines, false);
  return [who, items, spareRecordWhen(input.createdAt)].filter(Boolean).join(" · ");
}

export function sparePaymentRecordLabel(input: {
  amountKes: number;
  party: string;
  recordedAt: Date | string;
}): string {
  return [`KES ${money(input.amountKes)}`, input.party, spareRecordWhen(input.recordedAt)].filter(Boolean).join(" · ");
}

export function spareCountRecordLabel(input: { status: string; createdAt: Date | string }): string {
  return [`Count ${input.status}`, spareRecordWhen(input.createdAt)].filter(Boolean).join(" · ");
}

export function spareRecordMatches(label: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return label.toLowerCase().includes(needle);
}
