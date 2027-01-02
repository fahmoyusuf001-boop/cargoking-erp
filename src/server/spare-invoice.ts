import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import ExcelJS from "exceljs";
import { writeAudit } from "@/lib/audit";
import { canApproveSpares, canReceiveSpares, type Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { matchSpareInvoiceLines, parseSpareInvoiceText, type SpareInvoiceMatch } from "@/lib/spare-invoice";
import { spareCategoryPrefixFromList, spareDisplayName, spareFitsFromInput } from "@/lib/spares-catalog";
import { spareImportValuesOnlyWorkbook } from "@/lib/spares-import-xlsx";
import { OfficeError } from "@/server/office-store";
import { ensureSparesStore } from "@/server/spares";
import { ensureSpareCatalog } from "@/server/spares-catalog";

const run = promisify(execFile);
const PHOTO_UNREAD = "This photo could not be read. Upload a text PDF, Excel, or CSV invoice.";

export function canUploadSpareInvoice(user: Principal | null | undefined): boolean {
  return canReceiveSpares(user) || canApproveSpares(user);
}

async function ocrPhoto(buffer: Buffer): Promise<string> {
  const langPath = path.join(process.cwd(), "tessdata");
  if (!existsSync(path.join(langPath, "eng.traineddata.gz")) && !existsSync(path.join(langPath, "eng.traineddata"))) return "";
  try {
    const { createWorker } = await import("tesseract.js");
    const worker = await createWorker("eng", 1, {
      langPath,
      gzip: existsSync(path.join(langPath, "eng.traineddata.gz")),
      cachePath: tmpdir(),
      logger: () => undefined,
    });
    try {
      const result = await worker.recognize(buffer);
      return result.data.text || "";
    } finally {
      await worker.terminate();
    }
  } catch (error) {
    console.info("spare invoice photo OCR failed", error instanceof Error ? error.message : error);
    return "";
  }
}

async function textFromUpload(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  const buffer = Buffer.from(await file.arrayBuffer());
  if (/\.(png|jpe?g|webp|gif)$/i.test(name) || file.type.startsWith("image/")) {
    const text = await ocrPhoto(buffer);
    if (!parseSpareInvoiceText(text).lines.length) throw new OfficeError(PHOTO_UNREAD);
    return text;
  }
  if (name.endsWith(".csv") || name.endsWith(".txt")) return buffer.toString("utf8");
  if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
    try {
      const clean = name.endsWith(".xlsx") ? await spareImportValuesOnlyWorkbook(buffer) : buffer;
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(clean as never);
      const sheet = book.worksheets[0];
      if (!sheet) throw new OfficeError("The Excel file has no sheet");
      const rows: string[] = [];
      sheet.eachRow((row) => {
        const cells: string[] = [];
        row.eachCell({ includeEmpty: true }, (cell) => cells.push(String(cell.text || cell.value || "").trim()));
        rows.push(cells.filter(Boolean).join("  "));
      });
      return rows.join("\n");
    } catch (error) {
      if (error instanceof OfficeError) throw error;
      throw new OfficeError("That Excel invoice could not be read. Upload a text PDF, Excel, or CSV invoice.");
    }
  }
  if (name.endsWith(".pdf")) {
    const dir = await mkdtemp(path.join(tmpdir(), "spare-invoice-"));
    const target = path.join(dir, "invoice.pdf");
    try {
      await writeFile(target, buffer);
      const { stdout } = await run("pdftotext", ["-layout", target, "-"], { timeout: 20000, maxBuffer: 4_000_000 });
      if (stdout.trim()) return stdout;
      throw new OfficeError("This PDF has no readable text. Upload a text PDF, Excel, or CSV invoice.");
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
  throw new OfficeError("Upload a text PDF, Excel, or CSV supplier invoice.");
}

async function catalogueParts() {
  const parts = await prisma.sparePart.findMany({
    where: { deletedAt: null },
    select: { id: true, code: true, name: true, aliases: true, category: true, fits: true, unit: true, costKes: true },
    orderBy: { code: "asc" },
  });
  const receipts = await prisma.spareReceiptLine.findMany({
    where: { receipt: { deletedAt: null } },
    select: { partId: true, unitCostKes: true, receipt: { select: { receivedAt: true } } },
    orderBy: { receipt: { receivedAt: "desc" } },
  });
  const lastPo = new Map<string, number>();
  for (const row of receipts) {
    if (!lastPo.has(row.partId)) lastPo.set(row.partId, row.unitCostKes);
  }
  return parts.map((part) => ({ ...part, lastPoCostKes: lastPo.get(part.id) || 0 }));
}

export async function previewSpareInvoice(user: Principal, file: File) {
  if (!canUploadSpareInvoice(user)) throw new OfficeError("Only a receiving clerk, Spares manager, or admin can upload a supplier invoice", 403);
  await ensureSpareCatalog();
  const text = await textFromUpload(file);
  const parsed = parseSpareInvoiceText(text);
  if (!parsed.lines.length) throw new OfficeError("No invoice lines with item, qty, rate, and value were found");
  const parts = await catalogueParts();
  const matches = matchSpareInvoiceLines(parsed.lines, parts, parts.map((part) => part.code));
  const lineTotal = parsed.lines.reduce((sum, line) => sum + line.valueKes, 0);
  return {
    supplier: parsed.supplier,
    lines: matches,
    parts: parts.map((part) => ({ id: part.id, code: part.code, name: part.name, category: part.category, fits: part.fits, unit: part.unit })),
    lineTotal,
    totalKes: parsed.totalKes,
    totalOk: parsed.totalKes == null || Math.abs(parsed.totalKes - lineTotal) <= 1,
    canConfirm: canApproveSpares(user),
  };
}

export async function confirmSpareInvoice(user: Principal, input: { supplier: string; lines: SpareInvoiceMatch[] }) {
  if (!canApproveSpares(user)) throw new OfficeError("Only the Spares manager or an admin can confirm a supplier invoice", 403);
  const supplierName = input.supplier.trim() || "Supplier";
  const lines = input.lines.filter((line) => !line.skip);
  if (!lines.length) throw new OfficeError("Keep at least one invoice line");
  for (const line of lines) {
    if (!(line.qty > 0) || !(line.rateKes > 0)) throw new OfficeError("Each kept line needs a quantity and rate");
    if (!line.qtyRateOk) throw new OfficeError(`Qty × rate does not match the value on ${line.description}. Skip that line or upload a corrected invoice.`);
  }
  await ensureSpareCatalog();
  const store = await ensureSparesStore();
  const categories = await prisma.spareCategory.findMany();
  return prisma.$transaction(async (tx) => {
    const supplier = (await tx.spareSupplier.findFirst({ where: { name: supplierName, deletedAt: null } }))
      || await tx.spareSupplier.create({ data: { name: supplierName } });
    const orderLines: { partId: string; qtyOrdered: number; unitCostKes: number }[] = [];
    for (const line of lines) {
      let part = line.partId ? await tx.sparePart.findUnique({ where: { id: line.partId } }) : null;
      if (line.partId && (!part || part.deletedAt)) throw new OfficeError(`The matched part for ${line.description} is no longer in the catalogue`);
      if (!part) {
        const code = line.code.trim().toUpperCase();
        if (!code) throw new OfficeError(`Enter a code for ${line.description}`);
        const taken = await tx.sparePart.findUnique({ where: { code } });
        if (taken) throw new OfficeError(`Code ${code} is already used`);
        const prefix = spareCategoryPrefixFromList(line.category, categories);
        const category = categories.find((item) => item.prefix === prefix);
        const fits = spareFitsFromInput(line.fits) || "BOTH";
        const name = line.name.trim() || spareDisplayName({ partType: line.description });
        part = await tx.sparePart.create({
          data: {
            code,
            name,
            category: category?.name || line.category || "General",
            categoryId: category?.id,
            fits,
            partType: name.split(" – ")[0] || name,
            unit: line.unit.trim() || "pcs",
            costKes: Math.round(line.rateKes),
            sellPriceKes: 0,
            aliases: line.description.trim() && line.description.trim() !== name ? [line.description.trim()] : [],
          },
        });
        await tx.spareStock.create({ data: { storeId: store.id, partId: part.id, qty: 0 } });
        await writeAudit({
          userId: user.id,
          action: "CREATE",
          entity: "SparePart",
          entityId: part.id,
          summary: `${user.name} created ${part.code} from supplier invoice ${supplierName} at cost ${part.costKes}`,
          after: { code: part.code, name: part.name, costKes: part.costKes, sellPriceKes: 0, alias: line.description },
          moneyRecord: true,
        }, tx);
      } else if (line.description.trim() && !part.aliases.some((alias) => alias.toLowerCase() === line.description.trim().toLowerCase()) && part.name.toLowerCase() !== line.description.trim().toLowerCase()) {
        part = await tx.sparePart.update({ where: { id: part.id }, data: { aliases: [...part.aliases, line.description.trim()] } });
        await writeAudit({
          userId: user.id,
          action: "UPDATE",
          entity: "SparePart",
          entityId: part.id,
          summary: `${user.name} saved invoice wording ${line.description.trim()} on ${part.code}`,
        }, tx);
      }
      orderLines.push({ partId: part.id, qtyOrdered: Math.round(line.qty), unitCostKes: Math.round(line.rateKes) });
    }
    const order = await tx.sparePurchaseOrder.create({
      data: {
        storeId: store.id,
        supplierId: supplier.id,
        notes: "Draft from supplier invoice. Ready for Receive.",
        createdById: user.id,
        lines: { create: orderLines },
      },
    });
    await writeAudit({
      userId: user.id,
      action: "CREATE",
      entity: "SparePurchaseOrder",
      entityId: order.id,
      summary: `${user.name} confirmed supplier invoice ${supplierName} and created draft purchase order ${order.id}`,
      after: { supplier: supplierName, lines: orderLines.length, status: order.status },
      moneyRecord: true,
    }, tx);
    return order;
  });
}
