import { NextResponse } from "next/server";
import { writeAudit } from "@/lib/audit";
import { relativeRedirect } from "@/lib/http";
import { comparisonsFromCsv, comparisonsFromImport } from "@/lib/acd-compare";
import { canImportPreviousValues } from "@/lib/permissions";
import { browserImportOriginAllowed, isValidPreviousValuesSyncKey } from "@/lib/previous-sync-key";
import { getCurrentUser } from "@/lib/session";
import { saveComparisons } from "@/server/acd-compare";
import { guardFormPost } from "@/server/form-submit-guard";

async function authorize(req: Request) {
  if (isValidPreviousValuesSyncKey(req)) return { sync: true as const, user: null };
  const user = await getCurrentUser();
  if (!user || !canImportPreviousValues(user)) return null;
  if (!browserImportOriginAllowed(req)) return null;
  return { sync: false as const, user };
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
  let inputs = [];
  if (type.includes("application/json")) {
    inputs = comparisonsFromImport(await req.json());
  } else {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "Choose a CSV or JSON file" }, { status: 400 });
    const text = await file.text();
    inputs = file.name.toLowerCase().endsWith(".json") || text.trim().startsWith("{") || text.trim().startsWith("[")
      ? comparisonsFromImport(JSON.parse(text))
      : comparisonsFromCsv(text);
  }
  if (!inputs.length) {
    if (type.includes("application/json") || auth.sync) return NextResponse.json({ error: "No comparison rows found" }, { status: 400 });
    return relativeRedirect("/customs/previous-values?tab=compare&error=No%20comparison%20rows%20found", 303);
  }
  const result = await saveComparisons(inputs);
  try {
    await writeAudit({
      userId: auth.sync ? null : auth.user?.id ?? null,
      action: "IMPORT",
      entity: "AcdComparison",
      module: null,
      summary: `${auth.sync ? "Automated Sync" : "Admin"} imported ${result.saved} ACD comparisons`,
    });
  } catch (error) {
    console.warn("Comparison import audit failed.", error instanceof Error ? error.message : error);
  }
  if (type.includes("application/json") || auth.sync) {
    return NextResponse.json({
      ok: true,
      ...result,
      imported: result.saved,
      created: result.saved,
      skippedDuplicates: result.skippedDuplicate,
      importedBy: auth.sync ? "Automated Sync" : auth.user?.name || "",
    });
  }
  const skipped = result.skippedMismatch + result.skippedDuplicate;
  const message = skipped ? `${result.saved} comparisons imported, ${skipped} skipped` : `${result.saved} comparisons imported`;
  return relativeRedirect(`/customs/previous-values?tab=compare&ok=${encodeURIComponent(message)}`, 303);
}
