import { NextResponse } from "next/server";
import { writeAudit } from "@/lib/audit";
import { relativeRedirect } from "@/lib/http";
import { canImportPreviousValues } from "@/lib/permissions";
import { browserImportOriginAllowed, isValidPreviousValuesSyncKey } from "@/lib/previous-sync-key";
import { getCurrentUser } from "@/lib/session";
import { rowsFromJson } from "@/lib/previous-capture";
import { rowsFromCsv, savePreviousRows } from "@/server/previous-values";
import { guardFormPost } from "@/server/form-submit-guard";

async function authorize(req: Request) {
  if (isValidPreviousValuesSyncKey(req)) return { sync: true as const, user: null };
  const user = await getCurrentUser();
  if (!user) return null;
  if (!canImportPreviousValues(user)) return null;
  if (!browserImportOriginAllowed(req)) return null;
  return { sync: false as const, user };
}

async function noteImport(sync: boolean, userId: string | null, saved: number) {
  try {
    await writeAudit({
      userId: sync ? null : userId,
      action: "IMPORT",
      entity: "PreviousValue",
      module: null,
      summary: `${sync ? "Automated Sync" : "Admin"} imported ${saved} previous value rows`,
    });
  } catch (error) {
    console.warn("Previous values import audit failed.", error instanceof Error ? error.message : error);
  }
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const auth = await authorize(req);
  if (!auth) {
    const user = await getCurrentUser();
    return NextResponse.json({ error: user ? "Only an admin can import previous values" : "Sign in or send a valid sync key" }, { status: user ? 403 : 401 });
  }
  const type = req.headers.get("content-type") || "";
  const keepExisting = auth.sync;
  if (type.includes("application/json")) {
    const rows = rowsFromJson(await req.json());
    if (!rows.length) return NextResponse.json({ error: "No structured rows found" }, { status: 400 });
    const result = await savePreviousRows(rows, { keepExisting });
    await noteImport(auth.sync, auth.user?.id ?? null, result.saved);
    return NextResponse.json({ ok: true, count: result.saved, skippedMismatch: result.skippedMismatch, skippedDuplicate: result.skippedDuplicate, importedBy: auth.sync ? "Automated Sync" : auth.user?.name || "" });
  }
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) {
    if (auth.sync) return NextResponse.json({ error: "Choose a CSV file" }, { status: 400 });
    return relativeRedirect("/customs/previous-values?error=Choose%20a%20CSV%20file", 303);
  }
  const text = await file.text();
  const rows = rowsFromCsv(text);
  if (!rows.length) {
    if (auth.sync) return NextResponse.json({ error: "No rows found in that CSV" }, { status: 400 });
    return relativeRedirect("/customs/previous-values?error=No%20rows%20found%20in%20that%20CSV", 303);
  }
  const result = await savePreviousRows(rows, { keepExisting });
  await noteImport(auth.sync, auth.user?.id ?? null, result.saved);
  if (auth.sync) return NextResponse.json({ ok: true, count: result.saved, skippedMismatch: result.skippedMismatch, skippedDuplicate: result.skippedDuplicate, importedBy: "Automated Sync" });
  const tab = rows[0].kind === "IDF" ? "&tab=idf" : "";
  const skipped = result.skippedMismatch + result.skippedDuplicate;
  const message = skipped ? `${result.saved} rows imported, ${skipped} skipped` : `${result.saved} rows imported`;
  return relativeRedirect(`/customs/previous-values?ok=${encodeURIComponent(message)}${tab}`, 303);
}
