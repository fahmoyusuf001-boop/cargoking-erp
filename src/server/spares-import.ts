import ExcelJS from "exceljs";
import { writeAudit } from "@/lib/audit";
import { canProposeSparePrice, type Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  nextSpareFitsCode,
  spareCategoryPrefixFromList,
  spareExactDisplayName,
  spareNamesSimilar,
  sparePartTypeAliases,
} from "@/lib/spares-catalog";
import {
  parseSpareImportAmount,
  spareImportAmountMode,
  spareImportDisplayName,
  spareImportFits,
  spareImportHeaderKey,
  type SpareImportAmountMode,
  type SpareImportDraft,
  type SpareImportPreviewRow,
} from "@/lib/spares-import";
import { spareImportValuesOnlyWorkbook } from "@/lib/spares-import-xlsx";
import { OfficeError } from "@/server/office-store";
import { ensureSparesStore } from "@/server/spares";
import { ensureSpareCatalog, findSparePartDuplicates } from "@/server/spares-catalog";

const SPARE_IMPORT_READ_ERROR = "Could not read that Excel file. Save it as .xlsx and try again.";

function cellText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "object" && value && "richText" in value) {
    return ((value as { richText: Array<{ text?: string }> }).richText || []).map((part) => part.text || "").join("");
  }
  if (typeof value === "object" && value && "text" in value) return String((value as { text: unknown }).text ?? "");
  if (typeof value === "object" && value && "result" in value) return String((value as { result: unknown }).result ?? "");
  return String(value);
}

async function loadSpareImportWorkbook(buffer: Buffer) {
  const book = new ExcelJS.Workbook();
  try {
    const valuesOnly = await spareImportValuesOnlyWorkbook(buffer);
    await book.xlsx.load(valuesOnly as never);
    return book;
  } catch {
    try {
      await book.xlsx.load(buffer as never);
      return book;
    } catch {
      throw new OfficeError(SPARE_IMPORT_READ_ERROR);
    }
  }
}

export async function readSpareImportWorkbook(buffer: Buffer): Promise<SpareImportDraft[]> {
  const book = await loadSpareImportWorkbook(buffer);
  const sheet = book.worksheets[0];
  if (!sheet) throw new OfficeError("The Excel file has no sheet");
  const headerRow = sheet.getRow(1);
  const headers: Array<keyof SpareImportDraft | null> = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, col) => {
    headers[col] = spareImportHeaderKey(cellText(cell.value));
  });
  if (!headers.includes("category") || !headers.includes("partType")) {
    throw new OfficeError("The first row must include Category and Part type");
  }
  const rows: SpareImportDraft[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const draft: SpareImportDraft = {
      rowNumber,
      code: "",
      category: "",
      fits: "",
      partType: "",
      position: "",
      makeModel: "",
      sizeSpec: "",
      unit: "",
      amount: "",
      alias: "",
    };
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      const key = headers[col];
      if (!key || key === "rowNumber") return;
      draft[key] = cellText(cell.value).trim();
    });
    if (!draft.category && !draft.partType && !draft.code && !draft.amount && !draft.alias) return;
    rows.push(draft);
  });
  if (!rows.length) throw new OfficeError("The Excel file has no part rows");
  return rows;
}

export async function previewSparePartImport(user: Principal, buffer: Buffer, amountModeInput: string) {
  if (!canProposeSparePrice(user)) throw new OfficeError("Only a Spares manager or admin can import parts", 403);
  await ensureSpareCatalog();
  const amountMode = spareImportAmountMode(amountModeInput);
  const drafts = await readSpareImportWorkbook(buffer);
  const categories = await prisma.spareCategory.findMany({ where: { active: true } });
  const existing = await prisma.sparePart.findMany({
    where: { deletedAt: null },
    select: { id: true, code: true, name: true },
  });
  const usedCodes = existing.map((row) => row.code);
  const usedNames = existing.map((row) => row.name);
  const preview: SpareImportPreviewRow[] = [];

  for (const draft of drafts) {
    const errors: string[] = [];
    const notes: string[] = [];
    const category = categories.find((item) => item.prefix.toLowerCase() === draft.category.trim().toLowerCase() || item.name.toLowerCase() === draft.category.trim().toLowerCase());
    if (!draft.category.trim()) errors.push("Enter the category prefix or name");
    else if (!category) errors.push(`Unknown category ${draft.category}`);
    if (!draft.partType.trim()) errors.push("Enter the part type");
    const fits = spareImportFits(draft.fits);
    if (draft.fits.trim() && !fits) errors.push("Fits must be P, T, or B");
    const fitsValue = fits || "BOTH";
    const amountKes = draft.amount.trim() ? parseSpareImportAmount(draft.amount) : null;
    if (draft.amount.trim() && amountKes == null) errors.push("Amount must be a whole number of shillings");
    const displayName = spareImportDisplayName(draft);
    let assignedCode = draft.code.trim().toUpperCase();
    if (!assignedCode && category) {
      assignedCode = nextSpareFitsCode(category.prefix, fitsValue, usedCodes);
    }
    const exactExisting = existing.find((part) => spareExactDisplayName(part.name, displayName))
      || usedNames.find((name) => spareExactDisplayName(name, displayName));
    const codeExisting = assignedCode ? existing.find((part) => part.code.toUpperCase() === assignedCode) : null;
    let skip = false;
    if (codeExisting || exactExisting) {
      const label = codeExisting ? `${codeExisting.code} ${codeExisting.name}` : typeof exactExisting === "string" ? exactExisting : `${exactExisting!.code} ${exactExisting!.name}`;
      notes.push(`Already exists: ${label}`);
      skip = true;
    } else if (displayName) {
      const similar = existing.find((part) => spareNamesSimilar(part.name, displayName));
      if (similar) notes.push(`Similar to ${similar.code} ${similar.name}`);
      const live = await findSparePartDuplicates({ name: displayName, oemNumbers: [] });
      for (const row of live.filter((item) => !item.exact)) {
        if (!notes.some((note) => note.includes(row.code))) notes.push(`Similar to ${row.code} ${row.name}`);
      }
    }
    if (!errors.length && !skip && assignedCode) usedCodes.push(assignedCode);
    if (!errors.length && !skip && displayName) usedNames.push(displayName);
    preview.push({
      ...draft,
      fitsValue,
      displayName,
      assignedCode,
      amountKes,
      errors,
      notes,
      skip: skip || errors.length > 0,
    });
  }

  return {
    amountMode,
    rows: preview,
    ready: preview.filter((row) => !row.skip).length,
    skipped: preview.filter((row) => row.skip).length,
  };
}

export async function importSpareParts(user: Principal, buffer: Buffer, amountModeInput: string) {
  const preview = await previewSparePartImport(user, buffer, amountModeInput);
  const amountMode: SpareImportAmountMode = preview.amountMode;
  const store = await ensureSparesStore();
  const categories = await prisma.spareCategory.findMany({ where: { active: true } });
  let created = 0;
  const alreadyExists = preview.rows.filter((row) => row.notes.some((note) => note.startsWith("Already exists"))).length;
  for (const row of preview.rows) {
    if (row.skip) continue;
    const category = categories.find((item) => item.prefix.toLowerCase() === row.category.trim().toLowerCase() || item.name.toLowerCase() === row.category.trim().toLowerCase());
    if (!category) continue;
    const existingType = await prisma.sparePartType.findFirst({
      where: { categoryId: category.id, name: { equals: row.partType.trim(), mode: "insensitive" } },
    });
    if (!existingType) {
      await prisma.sparePartType.create({ data: { categoryId: category.id, name: row.partType.trim() } });
    }
    const aliases = [...new Set([
      ...sparePartTypeAliases(spareCategoryPrefixFromList(category.name, categories), row.partType),
      ...row.alias.split(/[,;]/).map((item) => item.trim()).filter(Boolean),
    ])];
    const part = await prisma.sparePart.create({
      data: {
        code: row.assignedCode,
        name: row.displayName,
        category: category.name,
        categoryId: category.id,
        fits: row.fitsValue,
        partType: row.partType.trim(),
        position: row.position.trim(),
        makeModel: row.makeModel.trim(),
        sizeSpec: row.sizeSpec.trim(),
        aliases,
        unit: row.unit.trim() || "pcs",
        costKes: amountMode === "COST" && row.amountKes != null ? row.amountKes : 0,
        sellPriceKes: 0,
        pendingSellPriceKes: amountMode === "SELL" && row.amountKes != null ? row.amountKes : null,
        pendingPriceById: amountMode === "SELL" && row.amountKes != null ? user.id : null,
        pendingPriceAt: amountMode === "SELL" && row.amountKes != null ? new Date() : null,
      },
    });
    await prisma.spareStock.create({ data: { storeId: store.id, partId: part.id, qty: 0 } });
    created += 1;
  }
  const summary = `${created} new part${created === 1 ? "" : "s"}, ${alreadyExists} already exists`;
  await writeAudit({
    userId: user.id,
    action: "CREATE",
    entity: "SparePart",
    entityId: "import",
    summary: `Imported spare parts from Excel. ${summary}. Amount treated as ${amountMode === "SELL" ? "selling price" : "buying cost"}.`,
    moneyRecord: true,
  });
  return { imported: created, skipped: preview.skipped, alreadyExists, amountMode, summary };
}

export async function spareImportTemplate(): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Parts");
  sheet.addRow(["Code", "Category", "Fits", "Part type", "Position", "Make/model", "Spec", "Unit", "Amount (KES)", "As written on list"]);
  sheet.addRow(["", "FLT", "B", "Air cleaner", "", "Mercedes Actros", "", "pcs", 1800, ""]);
  sheet.addRow(["", "BRK", "T", "Brake lining", "Rear", "BPW axle", "220 mm", "set", 4200, ""]);
  const out = await book.xlsx.writeBuffer();
  return Buffer.from(out);
}
