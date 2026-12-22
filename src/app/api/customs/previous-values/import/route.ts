import { NextResponse } from "next/server";
import { relativeRedirect } from "@/lib/http";
import { canImportPreviousValues } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { rowsFromJson } from "@/lib/previous-capture";
import { rowsFromCsv, savePreviousRows } from "@/server/previous-values";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canImportPreviousValues(user)) return NextResponse.json({ error: "Only an admin can import previous values" }, { status: 403 });
  const type = req.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    const rows = rowsFromJson(await req.json());
    if (!rows.length) return NextResponse.json({ error: "No structured rows found" }, { status: 400 });
    const result = await savePreviousRows(rows);
    return NextResponse.json({ ok: true, count: result.saved, skippedMismatch: result.skippedMismatch, skippedDuplicate: result.skippedDuplicate });
  }
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return relativeRedirect("/customs/previous-values?error=Choose%20a%20CSV%20file", 303);
  const text = await file.text();
  const rows = rowsFromCsv(text);
  if (!rows.length) return relativeRedirect("/customs/previous-values?error=No%20rows%20found%20in%20that%20CSV", 303);
  const result = await savePreviousRows(rows);
  const tab = rows[0].kind === "IDF" ? "&tab=idf" : "";
  const skipped = result.skippedMismatch + result.skippedDuplicate;
  const message = skipped ? `${result.saved} rows imported, ${skipped} skipped` : `${result.saved} rows imported`;
  return relativeRedirect(`/customs/previous-values?ok=${encodeURIComponent(message)}${tab}`, 303);
}
