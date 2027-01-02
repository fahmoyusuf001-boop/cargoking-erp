/** Parse a packing list for the ACD planner. Uses the existing Excel/PDF readers. Does not save. */

import { execFile } from "node:child_process";
import { mkdtemp, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import ExcelJS from "exceljs";
import { linesFromSheet } from "./packing";

const run = promisify(execFile);

export type ImportedPackingLine = {
  desc: string;
  hs: string;
  qty: number;
  gw: number;
  cbm: number;
  fob: number;
  duty: number;
};

const ALLOWED = /\.(xlsx|xls|xlsm|et|pdf)$/i;

export function packingFileAllowed(name: string) {
  return ALLOWED.test(name);
}

async function fromPython(filePath: string) {
  const script = path.join(process.cwd(), "scripts/read-packing-list.py");
  const { stdout } = await run("python3", [script, filePath], { timeout: 30000, maxBuffer: 8_000_000 });
  const parsed = JSON.parse(stdout.trim().split("\n").pop() || "{}") as { error?: string; lines?: ImportedPackingLine[]; notes?: string[]; file?: string };
  if (parsed.error) throw new Error(parsed.error);
  if (!parsed.lines?.length) throw new Error("No packing-list lines were found");
  return { lines: parsed.lines, notes: parsed.notes || [], file: parsed.file || path.basename(filePath) };
}

async function fromExcelJs(buffer: Buffer, fileName: string) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = book.worksheets[0];
  const rows = (sheet?.getSheetValues() || []).filter(Array.isArray).map((row) => (row as unknown[]).slice(1));
  const lines = linesFromSheet(rows).map((line) => ({ ...line, duty: line.duty || 0 }));
  if (!lines.length) throw new Error("No description and weight columns were found");
  return { lines, notes: ["Read with the Excel packing-list reader"], file: fileName };
}

export async function importPackingListUpload(file: File) {
  if (!packingFileAllowed(file.name)) throw new Error("Upload an Excel packing list (.xlsx, .xls) or a PDF");
  const buffer = Buffer.from(await file.arrayBuffer());
  const dir = await mkdtemp(path.join(tmpdir(), "acd-pl-"));
  const target = path.join(dir, file.name.replace(/[^\w.\-]+/g, "_") || "packing-list.xlsx");
  await writeFile(target, buffer);
  try {
    try {
      return await fromPython(target);
    } catch (error) {
      if (/\.xlsx$/i.test(file.name)) return await fromExcelJs(buffer, file.name);
      throw error instanceof Error ? error : new Error("Could not read this packing list");
    }
  } finally {
    await unlink(target).catch(() => undefined);
  }
}
