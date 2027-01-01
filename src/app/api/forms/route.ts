import { isoDate } from "@/lib/dates";
import { respond } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import {
  AppError,
  addContainer,
  addFacilitation,
  addHold,
  addLoose,
  addNote,
  addSupplierBill,
  addTrip,
  addTruck,
  applyClientDeposit,
  clearHold,
  createBl,
  importBlRows,
  importStatementRows,
  issueInvoice,
  lockStatement,
  markChargePaid,
  recordDeposit,
  recordReceipt,
  saveCustoms,
  saveGuarantee,
  saveSettings,
  saveStatement,
  saveUserRoles,
  waiveItem,
} from "@/server/mutations";
import ExcelJS from "exceljs";
import type { Cell } from "@/lib/statement";
import { guardFormPost } from "@/server/form-submit-guard";

async function sheetRows(file: File): Promise<Cell[][]> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(await file.arrayBuffer()) as unknown as ArrayBuffer);
  const sheet = book.worksheets[0];
  const rows: Cell[][] = [];
  sheet.eachRow((row) => {
    const values = row.values as Cell[];
    rows.push(values.slice(1).map((value) => {
      if (value instanceof Date) return isoDate(value);
      if (value && typeof value === "object" && "text" in value) return String((value as { text: string }).text);
      return value as Cell;
    }));
  });
  return rows;
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const form = await req.formData();
  const fields: Record<string, string> = {};
  const roles: string[] = [];
  for (const [key, value] of form.entries()) {
    if (typeof value !== "string") continue;
    if (key === "role") roles.push(value);
    else fields[key] = value;
  }
  const action = fields._action || "";
  const back = fields._back || "/";
  try {
    if (action === "create-bl") {
      const bl = await createBl(user, fields);
      return respond(req, 200, "BL opened", `/bls/${bl.id}`);
    }
    if (action === "add-container") await addContainer(user, fields.blId, fields);
    else if (action === "add-loose") await addLoose(user, fields.blId, fields);
    else if (action === "save-customs") await saveCustoms(user, fields.blId, fields);
    else if (action === "add-hold") await addHold(user, fields.blId, fields);
    else if (action === "clear-hold") await clearHold(user, fields.holdId, fields.note || "");
    else if (action === "pay-charge") await markChargePaid(user, fields.chargeId, fields);
    else if (action === "add-trip") await addTrip(user, fields.blId, fields);
    else if (action === "save-guarantee") await saveGuarantee(user, fields.blId, fields);
    else if (action === "add-facilitation") await addFacilitation(user, fields.blId, fields);
    else if (action === "add-note") await addNote(user, fields.blId, fields.body || "");
    else if (action === "waive") await waiveItem(user, fields.blId, fields.itemKey, fields.reason || "");
    else if (action === "invoice") await issueInvoice(user, fields.blId);
    else if (action === "deposit") await recordDeposit(user, fields);
    else if (action === "receipt") await recordReceipt(user, fields);
    else if (action === "apply-deposit") await applyClientDeposit(user, fields.invoiceId);
    else if (action === "add-truck") await addTruck(user, fields);
    else if (action === "add-supplier") await addSupplierBill(user, fields);
    else if (action === "save-roles") {
      await saveUserRoles(user, fields.userId, roles);
    } else if (action === "save-settings") {
      const { getSettings } = await import("@/server/queries");
      const current = await getSettings();
      await saveSettings(user, {
        ...current,
        freeDaysDefault: fields.freeDaysDefault ? Number(fields.freeDaysDefault) : current.freeDaysDefault,
        fxRate: fields.fxRate ? Number(fields.fxRate) : current.fxRate,
        tax: {
          ...current.tax,
          vatRate: fields.vatRate ? Number(fields.vatRate) : current.tax.vatRate,
          idfRate: fields.idfRate ? Number(fields.idfRate) : current.tax.idfRate,
          rdlRate: fields.rdlRate ? Number(fields.rdlRate) : current.tax.rdlRate,
          vatBase: fields.vatBase === "CIF_ONLY" || fields.vatBase === "CIF_DUTY_EXCISE" ? fields.vatBase : current.tax.vatBase,
        },
      });
    } else if (action === "lock-statement") {
      await lockStatement(user, fields.statementId, fields.reason, Number(fields.blocking || 0));
    } else if (action === "build-statement") {
      const bls = JSON.parse(fields.bls || "[]");
      const saved = await saveStatement(user, fields, bls);
      return respond(req, 200, "Statement draft saved", `/accounts/statements/${saved.id}`);
    } else if (action === "import-bls" || action === "import-statement") {
      const file = form.get("file");
      if (!(file instanceof File)) throw new AppError("Choose a workbook");
      const rows = await sheetRows(file);
      if (action === "import-bls") {
        const result = await importBlRows(user, rows, fields.confirm === "yes");
        return respond(req, 200, fields.confirm === "yes" ? `Imported ${result.written} rows` : `Preview ${result.preview.length} rows`, back);
      }
      await importStatementRows(user, rows, fields.clientId, fields.confirm === "yes");
      return respond(req, 200, "Statement import saved", "/accounts/statements");
    } else throw new AppError("Unknown action");
    return respond(req, 200, "Saved", back);
  } catch (error) {
    if (error instanceof AppError) return respond(req, error.status, error.message, back);
    if (error instanceof SyntaxError) return respond(req, 400, "Could not read that file", back);
    throw error;
  }
}
