import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { linesFromSheet } from "@/lib/duty/packing";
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
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose an Excel packing list" }, { status: 400 });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const sheet = book.worksheets[0];
  const rows = (sheet?.getSheetValues() || []).filter(Array.isArray).map((row) => (row as unknown[]).slice(1));
  const lines = linesFromSheet(rows);
  if (!lines.length) return NextResponse.json({ error: "No description and weight columns were found" }, { status: 400 });
  return NextResponse.json({ lines });
}
