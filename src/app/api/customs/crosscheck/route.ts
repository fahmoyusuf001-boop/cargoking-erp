import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { linesFromSheet } from "@/lib/duty/packing";
import { crossCheckLines } from "@/lib/duty/crosscheck";
import { DEFAULT_DUTY_PARAMS } from "@/lib/duty/engine";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a duty sheet" }, { status: 400 });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const sheet = book.worksheets[0];
  const rows = (sheet?.getSheetValues() || []).filter(Array.isArray).map((row) => (row as unknown[]).slice(1));
  const imported = linesFromSheet(rows);
  const check = crossCheckLines({ ...DEFAULT_DUTY_PARAMS, fx: Number(form.get("fx")) || 130, freight: Number(form.get("freight")) || 0 }, imported);
  try {
    const { rowsFromCrossCheck } = await import("@/lib/previous-capture");
    const { rememberPreviousRows } = await import("@/server/previous-values");
    await rememberPreviousRows(rowsFromCrossCheck({
      file: file.name,
      sheet_total: check.sheetTotal,
      lines: check.lines.map((line, index) => ({
        no: index + 1,
        desc: line.desc,
        hs: line.hs,
        inputs: { desc: line.desc, hs: line.hs, qty: line.qty, gw: line.gw, fob: line.fob, duty: line.duty, exc_rate: line.excRate },
      })),
    }));
  } catch (error) {
    console.warn("Previous values auto-save failed.", error instanceof Error ? error.message : error);
  }
  return NextResponse.json({ check });
}
