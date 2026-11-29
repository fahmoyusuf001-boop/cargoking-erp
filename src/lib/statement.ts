import { isoDate } from "./dates";
import { roundMoney } from "./money";

export type Cell = string | number | Date | null | undefined;

export type LineStatus = "PRICED" | "UNPRICED" | "TO_CONFIRM" | "PAID_NOTE" | "NA" | "SEPARATE";

export type StatementSubrow = {
  label: string;
  amount: number | null;
  status: LineStatus;
  note?: string;
};

export type StatementLine = {
  consignee: string;
  entryNumber: string;
  blNumber: string;
  description: string;
  containerQty: string;
  amount: number | null;
  status: LineStatus;
  subrows: StatementSubrow[];
};

export type ParsedStatement = {
  title: string | null;
  lines: StatementLine[];
  sheetTotal: number | null;
};

export type StatementCheck = {
  code: string;
  blNumber?: string;
  message: string;
  blocking: boolean;
};

function normHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function asText(cell: Cell): string {
  if (cell == null) return "";
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  return String(cell).trim();
}

export function parseAmountCell(cell: Cell): { amount: number | null; status: LineStatus } {
  if (cell == null || cell === "") return { amount: null, status: "UNPRICED" };
  if (typeof cell === "number" && Number.isFinite(cell)) return { amount: roundMoney(cell), status: "PRICED" };
  const text = asText(cell);
  if (!text) return { amount: null, status: "UNPRICED" };
  const upper = text.toUpperCase().replace(/\s+/g, " ").trim();
  if (upper === "PAID") return { amount: null, status: "PAID_NOTE" };
  if (["TO CONFIRM", "ANZAL", "ANZAL/CONFIRM", "CONFIRM"].includes(upper)) {
    return { amount: null, status: "TO_CONFIRM" };
  }
  if (["SEPARATE", "LIST", "BILLED SEPARATELY"].includes(upper)) return { amount: null, status: "SEPARATE" };
  if (["NO", "N/A", "NA", "NOT APPLICABLE"].includes(upper)) return { amount: null, status: "NA" };
  const numeric = Number(upper.replace(/,/g, ""));
  if (Number.isFinite(numeric) && upper.match(/^-?[\d,]+(\.\d+)?$/)) {
    return { amount: roundMoney(numeric), status: "PRICED" };
  }
  return { amount: null, status: "UNPRICED" };
}

function findHeader(rows: Cell[][]): { index: number; cols: Record<string, number> } | null {
  for (let i = 0; i < rows.length; i++) {
    const cells = rows[i].map((cell) => normHeader(asText(cell)));
    const at = (...names: string[]) => cells.findIndex((cell) => names.includes(cell));
    const consignee = at("consignee", "consignee name", "consginee name", "consginee");
    const entry = at("entry", "entry number", "entry no");
    const bl = at("bl", "bl number", "bl no");
    const description = at("description", "goods");
    const size = at("cntr size", "container size", "size");
    const amount = at("amount");
    if (bl >= 0 && amount >= 0) {
      return {
        index: i,
        cols: {
          consignee: consignee >= 0 ? consignee : 0,
          entry: entry >= 0 ? entry : 1,
          bl,
          description: description >= 0 ? description : 3,
          size: size >= 0 ? size : 4,
          amount,
        },
      };
    }
  }
  return null;
}

export function parseStatementMatrix(rows: Cell[][]): ParsedStatement {
  const header = findHeader(rows);
  const cols = header?.cols ?? { consignee: 0, entry: 1, bl: 2, description: 3, size: 4, amount: 5 };
  const start = header ? header.index + 1 : 0;
  let title: string | null = null;
  for (let i = 0; i < (header ? header.index : rows.length); i++) {
    const hit = rows[i].map(asText).find((cell) => /statement from/i.test(cell));
    if (hit) title = hit;
  }
  const lines: StatementLine[] = [];
  let sheetTotal: number | null = null;
  for (let i = start; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const sizeText = asText(row[cols.size]);
    const amountCell = row[cols.amount];
    if (/total will be/i.test(sizeText) || /total will be/i.test(asText(row[cols.description]))) {
      const parsed = parseAmountCell(amountCell);
      if (parsed.amount != null) sheetTotal = parsed.amount;
      continue;
    }
    const blNumber = asText(row[cols.bl]);
    const consignee = asText(row[cols.consignee]);
    if (blNumber) {
      const parsed = parseAmountCell(amountCell);
      lines.push({
        consignee,
        entryNumber: asText(row[cols.entry]),
        blNumber,
        description: asText(row[cols.description]),
        containerQty: sizeText,
        amount: parsed.amount,
        status: parsed.status,
        subrows: [],
      });
      continue;
    }
    if (!sizeText && (amountCell == null || amountCell === "")) continue;
    const current = lines[lines.length - 1];
    if (!current) continue;
    const parsed = parseAmountCell(amountCell);
    current.subrows.push({
      label: sizeText || asText(row[cols.description]) || "Line",
      amount: parsed.amount,
      status: parsed.status,
      note: asText(row[cols.description]) || undefined,
    });
  }
  return { title, lines, sheetTotal };
}

export function statementTotal(lines: StatementLine[]): number {
  let total = 0;
  for (const line of lines) {
    if (line.amount != null && line.status !== "SEPARATE" && line.status !== "NA") total += line.amount;
    for (const sub of line.subrows) {
      if (sub.amount != null && sub.status !== "SEPARATE" && sub.status !== "NA") total += sub.amount;
    }
  }
  return roundMoney(total);
}

export function countContainers(qty: string): number {
  let total = 0;
  for (const part of qty.toUpperCase().split(/[,+/]/)) {
    const match = part.match(/(\d+)\s*X\s*(\d+)/);
    if (match) total += Number(match[1]);
  }
  return total;
}

export function checkStatement(input: {
  lines: StatementLine[];
  sheetTotal?: number | null;
  previous?: { consignee: string; containerQty: string; commodity: string; amount: number }[];
  rateCard?: { consignee: string; commodity: string; containerSize: string; amount: number }[];
  registered?: string[];
  outsideTrips?: { blNumber: string; destination: string; covered: boolean }[];
  addons?: { consignee: string; name: string }[];
  priceApproved?: string[];
}): StatementCheck[] {
  const checks: StatementCheck[] = [];
  const counts = new Map<string, number>();
  for (const line of input.lines) counts.set(line.blNumber, (counts.get(line.blNumber) ?? 0) + 1);
  for (const [blNumber, count] of counts) {
    if (count > 1) {
      checks.push({
        code: "DUPLICATE_BL",
        blNumber,
        message: `${blNumber} is on this statement ${count} times`,
        blocking: true,
      });
    }
  }

  const onStatement = new Set(input.lines.map((line) => line.blNumber));
  for (const blNumber of input.registered ?? []) {
    if (!onStatement.has(blNumber)) {
      checks.push({
        code: "UNBILLED_REGISTERED",
        blNumber,
        message: `${blNumber} is registered but not on the statement`,
        blocking: true,
      });
    }
  }
  for (const line of input.lines) {
    if (input.registered && !input.registered.includes(line.blNumber)) {
      checks.push({
        code: "BILLED_NOT_REGISTERED",
        blNumber: line.blNumber,
        message: `${line.blNumber} is billed but not on the registered list`,
        blocking: true,
      });
    }
  }

  const approved = new Set(input.priceApproved ?? []);
  for (const line of input.lines) {
    if (lineUnpriced(line)) {
      checks.push({
        code: "UNPRICED",
        blNumber: line.blNumber,
        message: `${line.blNumber} has an unpriced or to-confirm amount`,
        blocking: true,
      });
    }
    const previous = (input.previous ?? []).find(
      (row) =>
        row.consignee.toLowerCase() === line.consignee.toLowerCase() &&
        row.containerQty.toUpperCase() === line.containerQty.toUpperCase() &&
        row.commodity.toLowerCase() === line.description.toLowerCase(),
    );
    if (previous && line.amount != null && previous.amount !== line.amount && !approved.has(line.blNumber)) {
      checks.push({
        code: "PRICE_CHANGE",
        blNumber: line.blNumber,
        message: `${line.consignee} / ${line.containerQty} changed from ${previous.amount} to ${line.amount}`,
        blocking: true,
      });
    }
    const expected = expectedFromRateCard(line, input.rateCard ?? []);
    if (expected != null && line.amount != null && expected !== line.amount && !approved.has(line.blNumber)) {
      checks.push({
        code: "RATE_CARD",
        blNumber: line.blNumber,
        message: `${line.blNumber} is ${line.amount} but the rate card totals ${expected}`,
        blocking: true,
      });
    }
  }

  for (const trip of input.outsideTrips ?? []) {
    if (trip.covered) continue;
    const line = input.lines.find((row) => row.blNumber === trip.blNumber);
    if (!line) continue;
    const destination = trip.destination.toUpperCase();
    const coveredOnSheet = line?.subrows.some((sub) => {
      const label = sub.label.toUpperCase();
      return label === destination || label.includes("EXTRA");
    });
    if (!coveredOnSheet) {
      checks.push({
        code: "MISSING_OUTSIDE_NAIROBI",
        blNumber: trip.blNumber,
        message: `${trip.blNumber} goes to ${trip.destination} but the outside-Nairobi charge is missing`,
        blocking: true,
      });
    }
  }

  for (const addon of input.addons ?? []) {
    const rows = input.lines.filter((line) => line.consignee.toLowerCase() === addon.consignee.toLowerCase());
    if (rows.length === 0) continue;
    const present = rows.some((line) => line.subrows.some((sub) => sub.label.toLowerCase() === addon.name.toLowerCase()));
    if (!present) {
      checks.push({
        code: "MISSING_ADDON",
        blNumber: rows[0]?.blNumber,
        message: `${addon.consignee} is missing the ${addon.name} add-on`,
        blocking: true,
      });
    }
  }

  if (input.sheetTotal != null && input.sheetTotal !== statementTotal(input.lines)) {
    checks.push({
      code: "TOTAL_MISMATCH",
      message: `Sheet total ${input.sheetTotal} does not match the calculated ${statementTotal(input.lines)}`,
      blocking: true,
    });
  }
  return checks;
}

function lineUnpriced(line: StatementLine): boolean {
  const bad = (status: LineStatus, amount: number | null) =>
    amount == null && (status === "UNPRICED" || status === "TO_CONFIRM" || status === "PAID_NOTE");
  const loose = line.containerQty.toUpperCase() === "LOOSE";
  if (!loose && bad(line.status, line.amount)) return true;
  if (loose && line.amount == null && line.subrows.every((sub) => sub.amount == null)) return true;
  return line.subrows.some((sub) => bad(sub.status, sub.amount));
}

function expectedFromRateCard(
  line: StatementLine,
  cards: { consignee: string; commodity: string; containerSize: string; amount: number }[],
): number | null {
  if (cards.length === 0 || !line.containerQty || line.containerQty.toUpperCase() === "LOOSE") return null;
  let total = 0;
  let matched = false;
  for (const part of line.containerQty.toUpperCase().split(/[,+/]/)) {
    const match = part.match(/(\d+)\s*X\s*(\d+)/);
    if (!match) continue;
    const card = cards.find(
      (row) =>
        row.consignee.toLowerCase() === line.consignee.toLowerCase() &&
        row.commodity.toLowerCase() === line.description.toLowerCase() &&
        row.containerSize === match[2],
    );
    if (!card) return null;
    matched = true;
    total += Number(match[1]) * card.amount;
  }
  return matched ? roundMoney(total) : null;
}

export type BillableBl = {
  blNumber: string;
  consignee: string;
  entryNumber: string;
  description: string;
  cargoType: "CONTAINERISED" | "LOOSE" | "MIXED";
  containerQty: string;
  looseNote?: string;
  allInAmount: number | null;
  subrows: { label: string; amount: number | null }[];
};

export type StatementModel = {
  title: string;
  clientName: string;
  columns: string[];
  lines: {
    consignee: string;
    entryNumber: string;
    blNumber: string;
    description: string;
    containerQty: string;
    amount: number | null;
    subrows: { label: string; amount: number | null }[];
  }[];
  total: number;
  payments: { label: string; amount: number }[];
  balance: number | null;
  demo: boolean;
};

export function renderStatement(input: {
  title: string;
  clientName: string;
  bls: BillableBl[];
  payments?: { label: string; amount: number }[];
  showPayments?: boolean;
}): StatementModel {
  const lines = input.bls.map((bl) => ({
    consignee: bl.consignee,
    entryNumber: bl.entryNumber,
    blNumber: bl.blNumber,
    description: bl.looseNote ? `${bl.description}` : bl.description,
    containerQty: bl.containerQty,
    amount: bl.cargoType === "LOOSE" ? null : bl.allInAmount,
    subrows: [
      ...(bl.looseNote ? [{ label: bl.looseNote, amount: null }] : []),
      ...bl.subrows,
    ],
  }));
  const asLines: StatementLine[] = lines.map((line) => ({
    ...line,
    status: line.amount == null ? "UNPRICED" : "PRICED",
    subrows: line.subrows.map((sub) => ({
      label: sub.label,
      amount: sub.amount,
      status: sub.amount == null ? "NA" : "PRICED",
    })),
  }));
  const total = statementTotal(asLines);
  const payments = input.showPayments === false ? [] : input.payments ?? [];
  const paid = roundMoney(payments.reduce((sum, row) => sum + row.amount, 0));
  return {
    title: input.title,
    clientName: input.clientName,
    columns: ["CONSIGNEE NAME", "ENTRY NUMBER", "BL NUMBER", "DESCRIPTION", "CNTR SIZE", "AMOUNT"],
    lines,
    total,
    payments,
    balance: input.showPayments === false ? null : roundMoney(total - paid),
    demo: true,
  };
}

export function statementDiff(before: StatementModel, after: StatementModel): string[] {
  const changes: string[] = [];
  const previous = new Map(before.lines.map((line) => [line.blNumber, line]));
  const next = new Map(after.lines.map((line) => [line.blNumber, line]));
  for (const [blNumber, line] of next) {
    const old = previous.get(blNumber);
    if (!old) {
      changes.push(`${blNumber} added`);
      continue;
    }
    if (old.amount !== line.amount) changes.push(`${blNumber} amount ${old.amount ?? "blank"} → ${line.amount ?? "blank"}`);
    const oldSubs = old.subrows.map((sub) => `${sub.label}:${sub.amount ?? ""}`).join("|");
    const newSubs = line.subrows.map((sub) => `${sub.label}:${sub.amount ?? ""}`).join("|");
    if (oldSubs !== newSubs) changes.push(`${blNumber} charge lines changed`);
  }
  for (const blNumber of previous.keys()) {
    if (!next.has(blNumber)) changes.push(`${blNumber} removed`);
  }
  if (before.total !== after.total) changes.push(`TOTAL WILL BE ${before.total} → ${after.total}`);
  return changes;
}

export type BlListRow = {
  blNumber: string;
  client: string;
  consignee: string;
  cargoType: "CONTAINERISED" | "LOOSE" | "MIXED";
  containerNumber?: string;
  size?: string;
  containerType?: string;
  seal?: string;
  eta?: string;
  description?: string;
  shippingLine?: string;
  entryNumber?: string;
  pieces?: number;
  weightKg?: number;
  cbm?: number;
  packageType?: string;
};

export function parseBlMatrix(rows: Cell[][]): BlListRow[] {
  if (rows.length === 0) return [];
  const header = rows[0].map((cell) => normHeader(asText(cell)));
  const col = (...names: string[]) => header.findIndex((cell) => names.includes(cell));
  const blCol = col("bl number", "bl");
  if (blCol < 0) return [];
  const take = (row: Cell[], names: string[]) => {
    const index = col(...names);
    return index < 0 ? "" : asText(row[index]);
  };
  const parsed: BlListRow[] = [];
  for (const row of rows.slice(1)) {
    const blNumber = asText(row[blCol]);
    if (!blNumber) continue;
    const cargoRaw = take(row, ["cargo type", "cargo"]).toLowerCase();
    const cargoType: BlListRow["cargoType"] = cargoRaw.includes("mix")
      ? "MIXED"
      : cargoRaw.includes("loose") || cargoRaw.includes("break")
        ? "LOOSE"
        : "CONTAINERISED";
    const pieces = take(row, ["pieces", "pkgs"]);
    const weight = take(row, ["weight", "kg", "tonnes"]);
    const cbm = take(row, ["cbm"]);
    parsed.push({
      blNumber,
      client: take(row, ["client"]),
      consignee: take(row, ["consignee"]),
      cargoType,
      containerNumber: take(row, ["container number", "container"]) || undefined,
      size: take(row, ["cntr size", "size"]) || undefined,
      containerType: take(row, ["container type", "type"]) || undefined,
      seal: take(row, ["seal"]) || undefined,
      eta: isoDate(take(row, ["eta"])) ?? undefined,
      description: take(row, ["description", "goods"]) || undefined,
      shippingLine: take(row, ["shipping line", "line"]) || undefined,
      entryNumber: take(row, ["entry number", "entry"]) || undefined,
      pieces: pieces ? Number(pieces) : undefined,
      weightKg: weight ? Number(String(weight).replace(/,/g, "")) : undefined,
      cbm: cbm ? Number(cbm) : undefined,
      packageType: take(row, ["package"]) || undefined,
    });
  }
  return parsed;
}
